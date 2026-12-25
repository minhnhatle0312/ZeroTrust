const {test}=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,sign}=require('node:crypto');
const {openStore}=require('./store');
const {createDeviceRegistry}=require('./devices');
const qrModule=require('./attendance-qr');
const {qrMessage}=qrModule;

function fixture(lanCidr){
 const store=openStore(':memory:');
 store.run("INSERT INTO staff(id,username,name,team,role) VALUES('employee','employee','Employee','A','employee')");
 store.run("INSERT INTO staff(id,username,name,team,role) VALUES('admin','admin','Admin','A','admin')");
 store.tx(()=>{
  require('./devices').installSchema(store.db);
  require('./device-enrollment-schema').installSchema(store.db);
  qrModule.installSchema(store.db);
  require('./device-policy').installSchema(store.db);
 });
 const device=createDeviceRegistry(store).create('employee',{label:'Synthetic device'});
 const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const jwk=pair.publicKey.export({format:'jwk'});
 store.tx(()=>{
  store.run(`INSERT INTO device_enrollments(id,device_id,owner_staff_id,device_version,reference_hash,issued_at,expires_at,state)
   VALUES('enrollment',?,'employee',1,?,1000,2000,'used')`,device.id,'a'.repeat(64));
  store.run(`INSERT INTO device_credentials(id,device_id,enrollment_id,thumbprint,public_jwk,linked_at)
   VALUES('credential',?,'enrollment',?,?,1000)`,device.id,'synthetic-thumbprint',JSON.stringify(jwk));
 });
 let time=Date.now();
 const location={latitude:10,longitude:106,accuracy:5,timestamp:time};
 store.tx(()=>{
  require('./device-policy').saveIdentity(store,'employee',device.id,{appIdKind:'android_id',appId:'1234567890abcdef',identityConsent:true},new Date(time).toISOString());
  require('./device-policy').selectPrimary(store,'employee',device.id,null,new Date(time).toISOString(),(s,c)=>{throw Object.assign(Error(c),{code:c});});
 });
 const req={
  staff:{id:'employee',username:'employee',disabled:0,governance_state:'active',role:'employee',mfa_required:0,revoked_before:0},
  claims:{sid:'synthetic-session',sub:'identity',iss:'issuer',iat:1,exp:Math.floor((time+300000)/1000)},
  principal:{},ip:'127.0.0.1',body:{location},
  get(name){return name==='user-agent'?'synthetic-agent':'';},
  app:{locals:{identityBindings:{unchanged(){return {staff:req.staff};}}}},
 };
 const service=qrModule.attendanceQr({store,policy:{issuer:'issuer',lanCidr},reject:(status,code,message)=>{
  throw Object.assign(Error(message),{status,code});
 },now:()=>new Date(time)});
 const admin={...req,staff:{...req.staff,id:'admin',username:'admin',role:'admin'},
   get ip(){return req.ip},app:{locals:{identityBindings:{unchanged(){return {staff:admin.staff};}}}}};
 return {admin,store,req,service,pair,jwk,device,setTime(value){time=value;}};
}

test('QR rotation invalidates the previous code and expiry does not revive it',t=>{
 const f=fixture();t.after(()=>f.store.db.close());
 const first=f.store.tx(()=>f.service.issue(f.admin,'check-in'));
 const second=f.store.tx(()=>f.service.issue(f.admin,'check-in'));
 assert.equal(f.service.status(f.admin,first.token,true).state,'rotated');
 assert.equal(f.service.status(f.admin,second.token,true).state,'open');
 f.setTime(second.expiresAt+1);
 assert.equal(f.service.status(f.admin,second.token,true).state,'expired');
});

test('a successfully verified QR is one-use and remains bound to its owner device',t=>{
 const f=fixture();t.after(()=>f.store.db.close());
 const issued=f.store.tx(()=>f.service.issue(f.admin,'check-in'));
 const location=f.req.body.location;
 const signature=sign('sha256',Buffer.from(qrMessage(issued.token,'employee','check-in','credential',location)),
  {key:f.pair.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
 f.req.body.signature=signature;
 const result=f.store.tx(()=>f.service.consume(f.req,issued.token,'credential',location));
 assert.equal(result.decision,'within');
 assert.throws(()=>f.store.tx(()=>f.service.consume(f.req,issued.token,'credential',location)),
  {code:'QR_DUPLICATE'});
 assert.equal(f.service.status(f.admin,issued.token,true).state,'used');
});

function signed(f,issued,location=f.req.body.location){
 f.req.body.signature=sign('sha256',Buffer.from(qrMessage(issued.token,'employee','check-in','credential',location)),
 {key:f.pair.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
 return ()=>f.store.tx(()=>f.service.consume(f.req,issued.token,'credential',location));
}
test('secondary device denied even with valid signing key',t=>{
 const f=fixture();t.after(()=>f.store.db.close());
 const issued=f.store.tx(()=>f.service.issue(f.admin,'check-in'));
 f.store.run('DELETE FROM attendance_primary_devices');
 assert.throws(signed(f,issued),{code:'ATTENDANCE_PRIMARY_REQUIRED'});
 assert.equal(f.service.status(f.admin,issued.token,true).state,'open');
});
test('altered signed location is rejected',t=>{
 const f=fixture();t.after(()=>f.store.db.close());const issued=f.store.tx(()=>f.service.issue(f.admin,'check-in'));
 signed(f,issued);const changed={...f.req.body.location,latitude:11};
 assert.throws(()=>f.store.tx(()=>f.service.consume(f.req,issued.token,'credential',changed)),{code:'ATTENDANCE_QR_INVALID'});
});
test('distance no longer gates a valid primary-device QR signature',t=>{
 const f=fixture();t.after(()=>f.store.db.close());const issued=f.store.tx(()=>f.service.issue(f.admin,'check-in'));
 const result=signed(f,issued,{...f.req.body.location,latitude:11})();assert.equal(result.decision,'within');
 assert.equal(f.service.history()[0].warning,'Khác vị trí phát mã');
 assert.equal(f.store.one('SELECT count(*) n FROM alerts').n,1);
 assert.equal(f.service.status(f.admin,issued.token,true).state,'used');
});
test('poor GPS accuracy no longer requires manual review',t=>{
 const f=fixture();t.after(()=>f.store.db.close());const issued=f.store.tx(()=>f.service.issue(f.admin,'check-in'));
 assert.equal(signed(f,issued,{...f.req.body.location,accuracy:150})().decision,'within');
});
test('network change compares actual attendance audit events and alerts without blocking QR',t=>{
 const f=fixture();t.after(()=>f.store.db.close());
 f.store.run(`INSERT INTO events(request_id,time,actor_id,username,method,path,status,decision,reason,ip_address)
 VALUES('synthetic-request','2026-12-01T00:00:00Z','employee','employee','POST','/api/attendance/qr/scan/check-in',201,'ALLOW','CHECK_IN','192.0.2.10')`);
 const issued=f.store.tx(()=>f.service.issue(f.admin,'check-in'));
 const result=signed(f,issued)();
 assert.equal(result.ipAnomaly,true);assert.equal(result.decision,'within');
 assert.equal(f.service.status(f.admin,issued.token,true).state,'used');
 assert.equal(f.store.one('SELECT count(*) n FROM alerts').n,1);
});
test('stale position no longer prevents issuing QR',t=>{
 const f=fixture();t.after(()=>f.store.db.close());f.req.body.location.timestamp-=31000;
 assert.ok(f.store.tx(()=>f.service.issue(f.admin,'check-in')).token);
});
test('changing employee primary preserves admin QR and rejects stale selection',t=>{
 const f=fixture();t.after(()=>f.store.db.close());const issued=f.store.tx(()=>f.service.issue(f.admin,'check-in'));
 const policy=require('./device-policy'),reject=(s,c)=>{throw Object.assign(Error(c),{code:c});};
 assert.throws(()=>f.store.tx(()=>policy.selectPrimary(f.store,'employee',f.device.id,null,new Date().toISOString(),reject)),{code:'DEVICE_PRIMARY_CONFLICT'});
 f.store.tx(()=>policy.selectPrimary(f.store,'employee',f.device.id,f.device.id,new Date().toISOString(),reject));
 assert.equal(f.service.status(f.admin,issued.token,true).state,'open');
});
test('identity needs consent, stores hash and rejects duplicate active identity',t=>{
 const f=fixture();t.after(()=>f.store.db.close());const policy=require('./device-policy');
 assert.throws(()=>policy.identity({appIdKind:'android_id',appId:'1234567890abcdef'}),{code:'DEVICE_IDENTITY_CONSENT_REQUIRED'});
 assert.throws(()=>policy.identity({appIdKind:'toString',appId:'x',identityConsent:true}),{code:'INVALID_DEVICE_IDENTITY'});
 const row=f.store.one('SELECT * FROM device_profiles WHERE device_id=?',f.device.id);
 assert.equal(row.app_id_hash.length,64);assert.equal(row.app_id_suffix,'cdef');assert.ok(!JSON.stringify(row).includes('1234567890abcdef'));
 const second=createDeviceRegistry(f.store).create('employee',{label:'Other'});
 assert.throws(()=>f.store.tx(()=>policy.saveIdentity(f.store,'employee',second.id,{appIdKind:'android_id',appId:'1234567890abcdef',identityConsent:true},new Date().toISOString())),{code:'DEVICE_IDENTITY_DUPLICATE'});
 const registry=createDeviceRegistry(f.store);
 f.store.tx(()=>registry.revoke('employee',f.device.id,{version:registry.get('employee',f.device.id).version}));
 assert.doesNotThrow(()=>f.store.tx(()=>policy.saveIdentity(f.store,'employee',second.id,{appIdKind:'android_id',appId:'1234567890abcdef',identityConsent:true},new Date().toISOString())));
});

test('two nearby devices can scan with no GPS and distinct LAN addresses',t=>{
 const f=fixture();t.after(()=>f.store.db.close());
 f.req.ip='192.168.1.11';f.req.body.location=null;
 const issued=f.store.tx(()=>f.service.issue(f.admin,'check-in'));
 assert.equal(issued.locationRequired,false);
 f.req.ip='192.168.1.12';
 assert.equal(f.service.status(f.admin,issued.token).locationRequired,false);
 const result=signed(f,issued,null)();
 assert.equal(f.service.history()[0].distance,null);
 assert.equal(f.service.history()[0].locationResult,'unavailable');
 assert.equal(f.service.history()[0].warning,'');
 assert.equal(result.networkRelation,'different_ip');
 assert.deepEqual(result.reviewReasons,[]);
 assert.equal(f.service.status(f.admin,issued.token,true).state,'used');
});

for(const [issuer,scanner,expected] of [
 ['192.168.4.5','::ffff:192.168.5.11',false],
 ['192.168.4.5','192.168.6.2',true],
 ['192.168.6.2','192.168.4.9',true]
])test('QR network alert with /23 for '+issuer+' and '+scanner,t=>{
 const f=fixture('192.168.4.0/23');t.after(()=>f.store.db.close());
 f.store.run(`INSERT INTO events(request_id,time,actor_id,username,method,path,status,decision,reason,ip_address)
 VALUES('sample','2026-12-01T00:00:00Z','employee','employee','POST','/api/attendance/qr/scan/check-in',201,'ALLOW','CHECK_IN','192.168.4.20')`);
 f.req.ip=issuer;
 const issued=f.store.tx(()=>f.service.issue(f.admin,'check-in'));
 f.req.ip=scanner;
 assert.equal(signed(f,issued,null)().ipAnomaly,expected);
 assert.equal(f.store.one('SELECT count(*) n FROM alerts').n,Number(expected));
});

test('LAN with missing Admin GPS reports scanner accuracy independently of distance',t=>{
 const f=fixture('192.168.4.0/24');t.after(()=>f.store.db.close());
 f.req.ip='192.168.4.2';
 f.admin.body={location:null};
 const issued=f.store.tx(()=>f.service.issue(f.admin,'check-in'));
 f.req.ip='192.168.4.8';
 signed(f,issued,{...f.req.body.location,accuracy:12.7})();
 const row=f.service.history()[0];
 assert.equal(row.distance,null);assert.equal(row.accuracy,12.7);
 assert.equal(row.warning,'');assert.equal(row.locationResult,'unavailable');
 assert.equal(row.issuerAccuracy,null);assert.equal(row.sameLan,1);
 assert.equal(f.store.one('SELECT COUNT(*) n FROM alerts').n,0);
});

for(const [latitude,result] of [[10.00043,'uncertain'],[10.01,'outside']]){
 test('LAN does not override GPS evidence: '+result,t=>{
  const f=fixture('192.168.4.0/24');t.after(()=>f.store.db.close());
  f.req.ip='192.168.4.2';
  f.admin.body={location:{...f.req.body.location,accuracy:108}};
  const issued=f.store.tx(()=>f.service.issue(f.admin,'check-in'));
  f.req.ip='192.168.4.8';
  signed(f,issued,{...f.req.body.location,latitude,accuracy:10.3})();
  const row=f.service.history()[0];
  assert.equal(row.sameLan,1);assert.equal(row.issuerAccuracy,108);
  assert.equal(row.locationResult,result);
  if(result==='uncertain')assert.equal(row.distance,48);
  assert.equal(row.warning,result==='outside'?'Khác vị trí phát mã':'');
  assert.equal(f.store.one('SELECT count(*) n FROM alerts').n,Number(result==='outside'));
 });
}

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const tls = require('node:tls');
const {randomUUID} = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');
const {publicFixture,writeEnv} = require('../tests/fixtures/qr-lan.cjs');
const {backendProfile,prepareLan,openLanStore,verifyReadOnly,verifyBeforeWrite} = require('./qr-lan-startup');
const {openStore} = require('./store');
const {contract} = require('../deploy/qr-lan/profile.cjs');

const owner = randomUUID(), other = randomUUID(), device = randomUUID();
function configuration(t) {
  const f = publicFixture();
  const at = leaf => path.join(f.root,leaf);
  fs.mkdirSync(at('backend'));
  fs.writeFileSync(at('backend/attendance-site.json'),JSON.stringify({latitude:10,longitude:106,uncertainty:1}));
  fs.mkdirSync(at('tls'));
  const ca = at('tls/iam-loopback-ca.pem');
  const pem = tls.rootCertificates[0]; // Public fixture only. Never install it.
  fs.writeFileSync(ca,pem);
  t.mock.method(tls,'getCACertificates',()=>[pem]);
  f.inherited.NODE_EXTRA_CA_CERTS = ca;
  const env = {
    PORT:'33001',KEYCLOAK_ISSUER:f.manifest.publicIssuer,KEYCLOAK_INTERNAL_ISSUER:contract.transportIssuer,
    NODE_EXTRA_CA_CERTS:ca,KEYCLOAK_ADMIN_CLIENT_ID:'qr-lan-control',KEYCLOAK_ADMIN_CLIENT_SECRET:'synthetic-control',
    API_AUDIENCE:'employee-api',FRONTEND_ORIGIN:f.manifest.webOrigin,UNIFIED_FRONTEND_ORIGIN:f.manifest.webOrigin,
    SECURITY_FRONTEND_ORIGIN:f.manifest.webOrigin,ATTENDANCE_DB:at('backend/attendance.sqlite'),STAFF_FILE:at('backend/staff.json'),
    AUDIT_SERVICE_URL:'http://127.0.0.1:38090',AUDIT_SERVICE_TOKEN:'synthetic-audit',
    DIRECTORY_COMPONENT_ID:'',DIRECTORY_SYNC_ENABLED:'false',AUDIT_RETENTION_DAYS:'0',
  };
  writeEnv(at('backend.env'),env);
  return {...f,at,env};
}

function database(file,manifest,copy=false) {
  const store=openStore(file);
  try {
    require('./employee-profiles').installSchema(store.db);
    require('./avatars').installSchema(store.db);
    require('./central-audit').installAuditSchema(store);
    store.tx(()=>{
      require('./devices').installSchema(store.db);
      require('./device-enrollment-schema').installSchema(store.db);
      if(!copy)require('./attendance-proof').installSchema(store.db);
    });
    if(copy){
      store.db.exec('CREATE TABLE copy_dev_identity(project,realm,deployment_id)');
      store.run('INSERT INTO copy_dev_identity VALUES(?,?,?)','zt-copy-dev','company-iam-copy-dev',randomUUID());
    } else {
      store.db.exec('CREATE TABLE qr_lan_identity(project TEXT,realm TEXT,deployment_id TEXT,issuer TEXT)');
      store.run('INSERT INTO qr_lan_identity VALUES(?,?,?,?)',manifest.project,manifest.realm,manifest.deploymentId,manifest.publicIssuer);
    }
    store.run("UPDATE audit_meta SET value=? WHERE key='instance'",manifest.auditInstance);
    for(const [id,name] of [[owner,'fixture-owner'],[other,'fixture-other']]){
      store.run("INSERT INTO staff(id,username,name,team,role) VALUES(?,?,?,'lab','employee')",id,name,name);
    }
    store.run('INSERT INTO devices(id,owner_staff_id,label) VALUES(?,?,?)',device,owner,copy?'copy fixture':'lan fixture');
  } finally {store.db.close();}
}

function fakeDiscovery(t,issuer) {
  const original=globalThis.fetch;
  t.mock.method(globalThis,'fetch',(url,options)=>{
    if (url !== contract.transportIssuer+'/.well-known/openid-configuration') return original(url,options);
    assert.equal(options.redirect,'error');
    return Response.json({issuer,jwks_uri:issuer+'/protocol/openid-connect/certs',token_endpoint:issuer+'/protocol/openid-connect/token'});
  });
}
const identity = {async bootstrapIdentity(username){
  return {username,id:username==='fixture-owner'?owner:other,enabled:true,federated:false,roles:['employee']};
}};

for(const [name,edit] of Object.entries({
  'missing issuer':f=>delete f.env.KEYCLOAK_ISSUER,
  'copy public issuer':f=>f.env.KEYCLOAK_ISSUER='http://localhost:18080/realms/company-iam-copy-dev',
  'copy transport':f=>f.env.KEYCLOAK_INTERNAL_ISSUER='http://127.0.0.1:18080/realms/company-iam-copy-dev',
  'foreign DB path':f=>f.env.ATTENDANCE_DB=path.join(path.dirname(f.root),'copy-dev','attendance.sqlite'),
  'wrong CORS':f=>f.env.SECURITY_FRONTEND_ORIGIN='*',
  'ambient external env':f=>f.inherited.IAM_BACKEND_ENV='copy-dev.env',
  'periodic sync enabled':f=>f.env.DIRECTORY_SYNC_ENABLED='true',
  'provider present':f=>f.env.DIRECTORY_COMPONENT_ID='fixture-provider',
  'audit destination':f=>f.env.AUDIT_SERVICE_URL='http://127.0.0.1:18090',
  'TLS off':f=>f.inherited.NODE_TLS_REJECT_UNAUTHORIZED='0',
  'missing secret':f=>delete f.env.AUDIT_SERVICE_TOKEN,
  'missing designated CA':f=>delete f.inherited.NODE_EXTRA_CA_CERTS,
  'different launcher CA':f=>f.inherited.NODE_EXTRA_CA_CERTS=f.at('other.pem'),
})) test('LAN rejects '+name+' before creating a database',t=>{
  const f=configuration(t);
  edit(f);
  writeEnv(f.at('backend.env'),f.env);
  assert.throws(()=>backendProfile(f.root,f.inherited),/QR_LAN_INVALID/);
  assert.equal(fs.existsSync(f.at('backend/attendance.sqlite')),false);
});

test('configured CA must be loaded at process launch, equivalent Windows separators are accepted',t=>{
  const f=configuration(t);
  f.inherited.NODE_EXTRA_CA_CERTS=f.env.NODE_EXTRA_CA_CERTS.split(path.sep).join('/');
  backendProfile(f.root,f.inherited);
  t.mock.method(tls,'getCACertificates',()=>[]);
  assert.throws(()=>backendProfile(f.root,f.inherited),/LOADED_CA/);
});

for(const [name,sql] of Object.entries({
  'marker missing':'DROP TABLE qr_lan_identity',
  'copy marker present':'CREATE TABLE copy_dev_identity(project,realm,deployment_id)',
  'different deployment':"UPDATE qr_lan_identity SET deployment_id='different'",
  'wrong marker issuer':"UPDATE qr_lan_identity SET issuer='different'",
  'different audit instance':"UPDATE audit_meta SET value='different' WHERE key='instance'",
  'enrollment schema incomplete':'DROP TABLE device_challenges',
  'proof schema missing':'DROP TABLE attendance_proofs',
  'proof schema altered':'ALTER TABLE attendance_proofs ADD COLUMN unexpected TEXT',
  'foreign staff':"UPDATE staff SET identity_source='ldap'",
  'foreign binding batch':null,
})) test('read-only startup rejects '+name,t=>{
  const f=configuration(t);
  const p=backendProfile(f.root,f.inherited);
  database(p.databasePath,f.manifest);
  const db=new DatabaseSync(p.databasePath);
  try{
    if(sql)db.exec(sql);
    else{
      require('./identity-bindings').installSchema(db);
      db.prepare('INSERT INTO identity_link_batches VALUES(?,?,?,?,?)').run('other','a'.repeat(64),'b'.repeat(64),'2026-01-01T00:00:00Z','foreign');
    }
  }finally{db.close();}
  const before=fs.readFileSync(p.databasePath);
  assert.throws(()=>verifyReadOnly(p));
  assert.deepEqual(fs.readFileSync(p.databasePath),before);
});

test('LAN requires a valid private site file and detects a change before first write',t=>{
  const f=configuration(t),file=f.at('backend/attendance-site.json'),p=backendProfile(f.root,f.inherited);
  database(p.databasePath,f.manifest);
  fs.writeFileSync(file,JSON.stringify({latitude:11,longitude:106,uncertainty:1}));
  assert.throws(()=>verifyReadOnly(p),/ATTENDANCE_SITE_CHANGED/);
  for(const raw of ['{','{}','{"latitude":11,"longitude":181,"uncertainty":1}']){
    fs.writeFileSync(file,raw);assert.throws(()=>backendProfile(f.root,f.inherited),/ATTENDANCE_SITE/);
  }
  fs.unlinkSync(file);assert.throws(()=>backendProfile(f.root,f.inherited),/PATH/);
});

test('missing DB, recovery markers, unexpected seed and changed manifest are rejected',t=>{
  const f=configuration(t),p=backendProfile(f.root,f.inherited);
  assert.throws(()=>verifyReadOnly(p));
  assert.equal(fs.existsSync(p.databasePath),false);
  database(p.databasePath,f.manifest);
  verifyReadOnly(p);
  for(const file of [p.staffFile,p.staffFile+'.reconcile-pending.json',p.databasePath+'.identity-links-pending.json']){
    fs.writeFileSync(file,'{}');
    assert.throws(()=>verifyReadOnly(p),/SEED_OR_RECOVERY/);
    fs.unlinkSync(file);
  }
  fs.writeFileSync(f.at('manifest.json'),JSON.stringify({...f.manifest,deploymentId:randomUUID()}));
  assert.throws(()=>verifyReadOnly(p),/MANIFEST_CHANGED/);
});

test('SQLite existing-only open cannot create a file after a stale existence check',t=>{
  const {root}=publicFixture(), file=path.join(root,'disappeared.sqlite');
  const exists=fs.existsSync;
  let stale=true;
  t.mock.method(fs,'existsSync',p=>{
    if(p===file && stale){stale=false;return true;}
    return exists(p);
  });
  assert.throws(()=>openStore(file,{initialize:false,existingOnly:true}),{code:'ERR_SQLITE_ERROR'});
  assert.equal(exists(file),false);
});

test('mismatched discovery stops before service authentication',async t=>{
  const f=configuration(t),p=backendProfile(f.root,f.inherited);
  database(p.databasePath,f.manifest);
  fakeDiscovery(t,'https://other.fixture.home.arpa/realms/company-iam-copy-dev');
  await assert.rejects(prepareLan(p,{bootstrapIdentity:()=>assert.fail()}),/DISCOVERY/);
});

test('a DB hard link or sidecar hard link fails isolation',t=>{
  const f=configuration(t),p=backendProfile(f.root,f.inherited);
  const source=f.at('independent.sqlite');
  database(source,f.manifest);
  fs.linkSync(source,p.databasePath);
  assert.throws(()=>verifyReadOnly(p),/INVALID_PATH/);
  fs.unlinkSync(p.databasePath);
  fs.copyFileSync(source,p.databasePath);
  fs.linkSync(source,p.databasePath+'-wal');
  assert.throws(()=>verifyReadOnly(p),/INVALID_PATH/);
});

test('LAN entry check-bootstrap uses only its pinned files and own discovery/admin transport',async t=>{
  const f=configuration(t),p=backendProfile(f.root,f.inherited);
  database(p.databasePath,f.manifest);
  const before=fs.readFileSync(p.databasePath);
  const moduleProfile=require('../deploy/qr-lan/profile.cjs');
  const originalRuntimeRoot = moduleProfile.runtimeRoot;
  Object.defineProperty(moduleProfile, 'runtimeRoot', {value:f.root, configurable:true});
  t.after(() => Object.defineProperty(moduleProfile, 'runtimeRoot', {value:originalRuntimeRoot, configurable:true}));
  for(const [name,value] of Object.entries(f.inherited)){
    const old=process.env[name];
    process.env[name]=value;
    t.after(()=>{if(old===undefined)delete process.env[name];else process.env[name]=old;});
  }
  t.after(()=>{delete require.cache[require.resolve('./start-qr-lan')];});
  const seen=[];
  t.mock.method(globalThis,'fetch',(input,opts)=>{
    const url=new URL(input);
    assert.equal(url.origin,'https://127.0.0.1:38080');
    assert.equal(opts.redirect,'error');
    seen.push(url.pathname);
    const issuer=f.manifest.publicIssuer;
    if(url.pathname.endsWith('/openid-configuration'))return Response.json({issuer,jwks_uri:issuer+'/protocol/openid-connect/certs',token_endpoint:issuer+'/protocol/openid-connect/token'});
    if(url.pathname.endsWith('/token'))return Response.json({access_token:'fixture-only',expires_in:50});
    if(url.pathname.endsWith('/users')){
      const username=url.searchParams.get('username');
      return Response.json([{id:username==='fixture-owner'?owner:other,username,enabled:true}]);
    }
    if(url.pathname.endsWith('/composite'))return Response.json([{name:'employee'}]);
    assert.fail('Unexpected transport endpoint');
  });
  await require('./start-qr-lan').startLan({checkOnly:true});
  assert.ok(seen[0].endsWith('/openid-configuration'));
  assert.equal(seen.filter(p=>p.endsWith('/users')).length,2);
  assert.deepEqual(fs.readFileSync(p.databasePath),before);
});

test('IAM role, enabled state and UUID drift block an existing initialized DB',async t=>{
  const f=configuration(t),p=backendProfile(f.root,f.inherited);
  database(p.databasePath,f.manifest);
  fakeDiscovery(t,f.manifest.publicIssuer);
  for(const change of [{roles:['admin']},{enabled:false},{id:randomUUID()},{federated:true}]){
    await assert.rejects(prepareLan(p,{async bootstrapIdentity(name){return {...await identity.bootstrapIdentity(name),...change};}}),/BOOTSTRAP_/);
  }
});

test('handle/marker rechecked before first mutation, rejects swapped deployment and changed staff',async t=>{
  const f=configuration(t),p=backendProfile(f.root,f.inherited);
  database(p.databasePath,f.manifest);
  fakeDiscovery(t,f.manifest.publicIssuer);
  const plan=await prepareLan(p,identity);
  const store=openLanStore(p,plan);
  try{
    for(const change of ["UPDATE qr_lan_identity SET deployment_id='other'","UPDATE staff SET team='changed'"]){
      assert.throws(()=>store.tx(()=>{store.run(change);verifyBeforeWrite(store,p,plan);}),/QR_LAN_INVALID/);
      verifyBeforeWrite(store,p,plan);
    }
  }finally{store.db.close();}
});

test('signed LAN JWT, exact CORS, disk avatar and device/QR API isolate two stores with identical resource IDs',async t=>{
  const f=configuration(t),p=backendProfile(f.root,f.inherited);
  database(p.databasePath,f.manifest);
  const copyFile=f.at('copy-fixture.sqlite');
  database(copyFile,{...f.manifest,auditInstance:randomUUID()},true);
  const before=fs.readFileSync(copyFile);
  fakeDiscovery(t,p.manifest.publicIssuer);
  const plan=await prepareLan(p,identity);
  const store=openLanStore(p,plan);
  const jose=await import('jose');
  const keys=await jose.generateKeyPair('RS256');
  const issuer=p.manifest.publicIssuer;
  const verify=await require('./auth').createVerifier({jwks:keys.publicKey,issuer,clients:{'employee-portal':'employee-api'}});
  assert.throws(()=>require('./app').createApp({store,verify,issuer,identity:{}}),/QR_LAN_ATTENDANCE_POLICY_REQUIRED/);
  const app=require('./app').createApp({store,verify,issuer,identity:{},origin:[p.manifest.webOrigin],avatarDatabase:p.databasePath,attendancePolicy:p.attendancePolicy});
  const server=app.listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  async function call(sub,route,method='GET',body,iss=issuer,origin=p.manifest.webOrigin) {
    const token=await new jose.SignJWT({azp:'employee-portal',sid:'fixture-session',realm_access:{roles:['employee']}})
      .setProtectedHeader({alg:'RS256'}).setIssuedAt().setExpirationTime('2m').setAudience('employee-api').setIssuer(iss).setSubject(sub).sign(keys.privateKey);
    const res=await fetch('http://127.0.0.1:'+server.address().port+route,{method,headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:res.status,body:await res.json()};
  }
  try{
    const avatar='/api/me/avatar', devices='/api/me/devices', target=devices+'/'+device;
    assert.equal((await call(owner,'/api/attendance/check-in','POST',{})).status,403);
    for(const route of ['/api/attendance/challenge','/api/attendance/check-in','/api/attendance/check-out']){
      assert.equal((await call(owner,route,'POST',{},'http://localhost:18080/realms/company-iam-copy-dev')).status,401);
      assert.equal((await call(owner,route,'POST',{},issuer,'http://localhost:15175')).status,403);
    }
    assert.equal((await call(owner,avatar,'GET',undefined,'http://localhost:18080/realms/company-iam-copy-dev')).status,401);
    assert.equal((await call(owner,avatar,'GET',undefined,issuer,'http://localhost:15175')).status,403);
    const image=require('../tests/fixtures/avatar-png.cjs').png().toString('base64');
    assert.equal((await call(owner,avatar,'POST',{revision:0,image})).status,200);
    assert.equal((await call(owner,avatar)).body.revision,1);
    assert.equal((await call(other,avatar)).body.image,null);
    assert.equal((await call(other,avatar,'POST',{revision:0,image,owner_staff_id:owner})).status,400);
    assert.equal((await call(owner,target)).body.device.label,'lan fixture');
    assert.equal((await call(other,target)).status,404);
    const issued=await call(owner,target+'/enrollments','POST',{version:1});
    assert.equal(issued.status,201);
    const {reference}=issued.body;
    const flow='/api/me/device-enrollments';
    const subtle=require('node:crypto').webcrypto.subtle;
    const key=await subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
    const publicKey=await subtle.exportKey('jwk',key.publicKey);
    const proof=await call(owner,flow+'/challenge','POST',{reference,publicKey});
    assert.equal(proof.status,201);
    const {challenge}=proof.body;
    const signature=Buffer.from(await subtle.sign({name:'ECDSA',hash:'SHA-256'},key.privateKey,
      Buffer.from('ZeroTrust/device-enrollment/v1:'+challenge))).toString('base64url');
    const completed=await call(owner,flow+'/complete','POST',{reference,challenge,signature});
    assert.equal(completed.body.deviceStatus,'linked');
    assert.equal((await call(owner,target)).body.device.status,'linked');
    const location={latitude:10.000001,longitude:106,accuracy:2,timestamp:Date.now()};
    const ask=await call(owner,'/api/attendance/challenge','POST',{credentialId:completed.body.credentialId,action:'check-in',location});
    assert.equal(ask.status,201);
    const clockProof={challenge:ask.body.challenge,signature:Buffer.from(await subtle.sign({name:'ECDSA',hash:'SHA-256'},key.privateKey,
      Buffer.from(ask.body.messageToSign))).toString('base64url')};
    assert.equal((await call(other,'/api/attendance/check-in','POST',clockProof)).status,403);
    const clocked=await call(owner,'/api/attendance/check-in','POST',clockProof);
    assert.equal(clocked.status,201);assert.equal(clocked.body.record.user_id,owner);
    assert.equal((await call(owner,'/api/attendance/check-in','POST',clockProof)).status,403);
    const outbox=store.all('SELECT payload FROM audit_outbox').map(r=>r.payload).join('\n');
    assert.ok(outbox.includes(clocked.body.requestId));
    for(const privateValue of [clockProof.challenge,clockProof.signature,String(location.latitude)])assert.ok(!outbox.includes(privateValue));
    assert.equal((await call(owner,target+'/revoke','POST',{version:completed.body.version})).body.device.status,'revoked');
    assert.deepEqual(fs.readFileSync(copyFile),before);
    assert.ok(store.one('SELECT COUNT(*) n FROM audit_outbox').n>0);
  }finally{await new Promise(r=>server.close(r));store.db.close();}
});

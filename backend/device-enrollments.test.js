const {test} = require('node:test');
const assert = require('node:assert/strict');
const {webcrypto, randomUUID, randomBytes, generateKeyPairSync} = require('node:crypto');
const {fixture} = require('../tests/fixtures/profile-http.cjs');
const devices = require('./devices');
const schema = require('./device-enrollment-schema');
const {createEnrollments} = require('./device-enrollments');
const {digest} = require('./device-credentials');
const base = '/api/me/devices', flow = '/api/me/device-enrollments';
const issuer = 'https://fixture.invalid/realms/devices';
const jwtKeys = generateKeyPairSync('rsa',{modulusLength:2048});
async function phoneKey() {
  const pair = await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  return {
    privateKey:pair.privateKey,
    publicKey:await webcrypto.subtle.exportKey('jwk',pair.publicKey),
    async signMessage(message) {
      return Buffer.from(await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,Buffer.from(message))).toString('base64url');
    },
    async sign(challenge) {
      const bytes = await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,
        Buffer.from('ZeroTrust/device-enrollment/v1:'+challenge));
      return Buffer.from(bytes).toString('base64url');
    },
  };
}
async function setup(t,attendancePolicy) {
  let time = Date.now();
  const {SignJWT} = await import('jose');
  const verify = await require('./auth').createVerifier({issuer,jwks:jwtKeys.publicKey,clients:{'employee-portal':'employee-api'}});
  const f = await fixture(true,{verify,attendancePolicy,now:()=>new Date(time),checkSession:async claims=>claims.sid!=='ended'});
  t.after(()=>f.close());
  f.store.tx(()=>{
    devices.installSchema(f.store.db);schema.installSchema(f.store.db);
    require('./attendance-qr').installSchema(f.store.db);
    require('./device-policy').installSchema(f.store.db);
    if(attendancePolicy)require('./attendance-proof').installSchema(f.store.db);
  });
  async function call(path,body,{owner='employee',sid='phone',claims={},method='POST',key=jwtKeys.privateKey}={}) {
    if(method==='POST'&&path===base&&body)body={appIdKind:'web_installation',appId:randomUUID(),identityConsent:true,...body};
    if(method==='POST'&&path===flow+'/complete'&&body)body={...body,identity:{appIdKind:'android_id',appId:'1234567890abcdef',identityConsent:true}};
    const now = Math.floor(Date.now()/1000);
    const token = await new SignJWT({iss:issuer,sub:owner,sid,iat:now,exp:now+900,azp:'employee-portal',aud:'employee-api',
      realm_access:{roles:[owner]},...claims}).setProtectedHeader({alg:'RS256'}).sign(key);
    const response = await fetch(f.baseUrl+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,body:await response.json()};
  }
  const device = (await call(base,{label:'Fixture phone'})).body.device;
  const item = base+'/'+device.id;
  const issue = () => call(item+'/enrollments',{version:1},{sid:'desktop'});
  const qr = await issue();
  assert.equal(qr.status,201);
  const {reference} = qr.body;
  const phone = await phoneKey();
  const ask = (ref=reference,opts) => call(flow+'/challenge',{reference:ref,publicKey:phone.publicKey},opts);
  async function proof(ref=reference) {
    const response = await ask(ref);
    assert.equal(response.status,201);
    const {challenge} = response.body;
    return {reference:ref,challenge,signature:await phone.sign(challenge)};
  }
  const complete = (body,opt) => call(flow+'/complete',body,opt);
  const read = () => call(item,undefined,{method:'GET'});
  return {...f,call,device,item,issue,reference,qr:qr.body,phone,ask,proof,complete,read,clock:()=>time,advance:ms=>{time+=ms;}};
}

const punchPolicy = {issuer,deploymentId:'fixture-deployment',site:{latitude:10,longitude:106,uncertainty:1}};
test('QR across two sessions records once without GPS or distance gating, even with a site configured',async t=>{
  for(const sample of [null,{latitude:10,longitude:106,accuracy:500,timestamp:1},{latitude:50,longitude:10,accuracy:5,timestamp:1}])await t.test(sample===null?'no location':sample.accuracy===500?'poor accuracy':'far away',async t=>{
    const f=await setup(t,punchPolicy);
    const linked=await f.complete(await f.proof());assert.equal(linked.status,200);
    const credentialId=linked.body.credentialId;
    assert.equal((await f.call(f.item+'/primary',{previousPrimaryId:null})).status,200);
    assert.equal((await f.call('/api/attendance/qr',{action:'check-in'})).status,403);
    assert.equal((await f.call('/api/attendance/qr/monitor',{})).status,403);
    const admin={owner:'admin',sid:'desktop'};
    const issued=await f.call('/api/attendance/qr',{action:'check-in',location:sample},admin);
    assert.equal(issued.status,201);assert.equal(issued.body.locationRequired,false);
    const token=issued.body.token,location=sample;
    const signature=await f.phone.signMessage(require('./attendance-qr').qrMessage(token,'employee','check-in',credentialId,location));
    const body={token,signature,credentialId,location};
    const result=await f.call('/api/attendance/qr/scan/check-in',body,{sid:'phone'});
    assert.equal(result.status,201);assert.ok(result.body.record);
    assert.equal(f.store.one('SELECT count(*) n FROM attendance').n,1);
    assert.equal((await f.call('/api/attendance/qr/scan/check-in',body)).status,409);
    const monitor=await f.call('/api/attendance/qr/monitor',{token},admin);
    assert.equal(monitor.body.qr.state,'used');
    assert.equal(monitor.body.scans[1].username,'employee');
    assert.match(monitor.body.scans[0].warning,/trùng/);
    const replay=await f.call('/api/attendance/qr/status',{token},{owner:'manager'});
    assert.equal(replay.status,409);
    const unknown=await f.call('/api/attendance/qr/status',{token},{owner:'missing',claims:{realm_access:{roles:['employee']}}});
    assert.equal(unknown.status,404);
    assert.equal(unknown.body.message,'Not Found');
    for(const action of ['check-in','check-out']){
      const fresh=await f.call('/api/attendance/qr',{action},admin);
      const next=fresh.body.token;
      const signature=await f.phone.signMessage(require('./attendance-qr').qrMessage(next,'employee',action,credentialId,location));
      const scan=await f.call('/api/attendance/qr/scan/'+action,{token:next,signature,credentialId,location});
      if(action==='check-in'){
        assert.equal(scan.status,409);
        assert.equal(scan.body.code,'QR_DUPLICATE');
        assert.equal((await f.call('/api/attendance/qr/status',{token:next})).body.qr.state,'open');
      }else assert.ok(scan.body.record?.check_out);
    }
    assert.equal(f.store.one('SELECT count(*) n FROM attendance').n,1);
  });
});
test('device API limits active registrations to three and restores capacity after revocation',async t=>{
 const f=await setup(t);
 assert.equal((await f.call(base,{label:'Second'})).status,201);
 assert.equal((await f.call(base,{label:'Third'})).status,201);
 assert.equal((await f.call(base,{label:'Fourth'})).body.code,'DEVICE_LIMIT');
 assert.equal((await f.call(f.item+'/revoke',{version:1})).status,200);
 assert.equal((await f.call(base,{label:'Replacement'})).status,201);
});
test('primary selection requires linked key and denies selecting another owner device',async t=>{
 const f=await setup(t);
 assert.equal((await f.call(f.item+'/primary',{previousPrimaryId:null})).body.code,'DEVICE_PRIMARY_NOT_READY');
 assert.equal((await f.complete(await f.proof())).status,200);
 assert.equal((await f.call(f.item+'/primary',{previousPrimaryId:null},{owner:'manager'})).body.code,'DEVICE_PRIMARY_NOT_READY');
 assert.equal((await f.call(f.item+'/primary',{previousPrimaryId:null})).status,200);
 const response=await f.call(base,undefined,{method:'GET'});
 assert.equal(response.body.devices[0].attendance_role,'primary');
});
test('attendance schema is explicit, transactional, idempotent and preserves enrolled devices',async t=>{
  const f=await setup(t), proofSchema=require('./attendance-proof');
  await f.complete(await f.proof());
  const before=f.store.all('SELECT * FROM device_credentials');
  assert.throws(()=>proofSchema.installSchema(f.store.db),/TRANSACTION_REQUIRED/);
  assert.throws(()=>f.store.tx(()=>{proofSchema.installSchema(f.store.db);throw Error('fixture abort');}),/fixture abort/);
  assert.equal(proofSchema.installed(f.store.db),false);
  f.store.tx(()=>{proofSchema.installSchema(f.store.db);proofSchema.installSchema(f.store.db);});
  assert.equal(proofSchema.installed(f.store.db),true);
  assert.deepEqual(f.store.all('SELECT * FROM device_credentials'),before);
  assert.equal(f.store.one('PRAGMA integrity_check').integrity_check,'ok');assert.deepEqual(f.store.all('PRAGMA foreign_key_check'),[]);
});
async function attendanceSetup(t) {
  const f=await setup(t,punchPolicy);
  const linked=await f.complete(await f.proof());
  assert.equal(linked.status,200);
  assert.equal((await f.call(f.item+'/primary',{previousPrimaryId:null})).status,200);
  const credentialId=linked.body.credentialId;
  async function issue(action='check-in',location=null) {
    const body={credentialId,action};
    if(location!==null)body.location=location;
    const issued=await f.call('/api/attendance/challenge',body);
    assert.equal(issued.status,201);
    return {challenge:issued.body.challenge,signature:await f.phone.signMessage(issued.body.messageToSign)};
  }
  return {...f,credentialId,issuePunch:issue,punch:(proof,options,action='check-in')=>f.call('/api/attendance/'+action,proof,options)};
}
test('attendance requires a separate signature bound to action, owner and live session',async t=>{
  const f=await attendanceSetup(t), body=await f.issuePunch();
  for(const response of [await f.punch({}),await f.punch(body,{owner:'admin'}),await f.punch(body,{sid:'other'}),
    await f.punch(body,{},'check-out'),await f.punch({...body,signature:await f.phone.sign(body.challenge)})])assert.equal(response.status,403);
  assert.equal(f.store.one('SELECT count(*) AS n FROM attendance').n,0);
  const result=await f.punch(body);
  assert.equal(result.status,202);assert.equal(result.body.outcome,'MANUAL_REVIEW');
  assert.equal((await f.punch(body)).status,403);
  assert.equal(f.store.one("SELECT request_id FROM events WHERE reason='CHECK_IN_MANUAL_REVIEW'").request_id,result.body.requestId);
});
test('attendance refuses expired challenges and revoked credentials or devices mid-flow',async t=>{
  for(const kind of ['expired','key','device'])await t.test(kind,async t=>{
    const f=await attendanceSetup(t), body=await f.issuePunch();
    if(kind==='expired')f.advance(60001);
    else {
      const url=kind==='device'?f.item+'/revoke':f.item+'/credentials/'+f.credentialId+'/revoke';
      assert.equal((await f.call(url,{version:2})).status,200);
    }
    assert.equal((await f.punch(body)).status,403);
    assert.equal(f.store.one('SELECT count(*) AS n FROM attendance').n,0);
  });
});

test('signed attendance commits once per action, ties sanitized review and audit to the owner',async t=>{
  const f=await attendanceSetup(t);
  const sample={latitude:10.000001,longitude:106,accuracy:2,timestamp:f.clock()};
  const body=await f.issuePunch('check-in',sample);
  const responses=await Promise.all([f.punch(body),f.punch(body)]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[201,403]);
  const out=await f.issuePunch('check-out',sample);
  assert.equal((await f.punch(out,{},'check-out')).status,200);
  assert.ok(f.store.one('SELECT check_out FROM attendance WHERE user_id=?','employee').check_out);
  const events=f.store.all("SELECT * FROM events WHERE reason IN ('CHECK_IN','CHECK_OUT')");
  assert.equal(events.length,2);assert.ok(events.every(e=>e.target===f.device.id));
  assert.ok(!JSON.stringify(events).includes(String(sample.latitude)));
});
test('failed attendance audit rolls back clock and challenge consumption',async t=>{
  const f=await attendanceSetup(t);
  const proof=await f.issuePunch('check-in',{latitude:10,longitude:106,accuracy:2,timestamp:f.clock()});
  f.store.db.exec("CREATE TEMP TRIGGER fixture_audit_failure BEFORE INSERT ON events WHEN NEW.reason='CHECK_IN' BEGIN SELECT RAISE(ABORT,'fixture'); END");
  assert.equal((await f.punch(proof)).status,503);
  assert.equal(f.store.one('SELECT count(*) AS n FROM attendance').n,0);
  assert.equal(f.store.one('SELECT count(*) AS n FROM attendance_proofs').n,1);
  f.store.db.exec('DROP TRIGGER fixture_audit_failure');
  assert.equal((await f.punch(proof)).status,201);
});
test('GPS uses uncertainty, age and the server site; no raw sample is retained',async t=>{
  const f=await attendanceSetup(t), {assessLocation,validateSite}=require('./attendance-location');
  const time=f.clock(),site=validateSite(punchPolicy.site);
  const measure=(meters,accuracy,age=0)=>({latitude:site.latitude+meters/6371008.8*180/Math.PI,
    longitude:site.longitude,accuracy,timestamp:time-age});
  for(const [meters,accuracy,age,expected] of [[0,2,0,'within'],[0,9,0,'within'],[4,3,0,'within'],[8,6,0,'uncertain'],
    [10,1,0,'uncertain'],[20,1,0,'outside'],[0,50,0,'uncertain'],[0,1,31000,'stale'],[0,1,-3000,'stale']]){
    assert.equal(assessLocation(site,measure(meters,accuracy,age),time,assert.fail).decision,expected);
  }
  const outside=measure(50,5), proof=await f.issuePunch('check-in',outside);
  const accepted=await f.punch(proof);
  assert.equal(accepted.status,202);assert.equal(accepted.body.locationResult,'outside');
  assert.equal(f.store.one('SELECT COUNT(*) n FROM attendance').n,0);
  const stored=f.store.all('SELECT * FROM attendance_proofs');
  assert.equal(stored.length,0);assert.equal(f.store.one("SELECT COUNT(*) n FROM events WHERE reason='CHECK_IN_MANUAL_REVIEW'").n,1);
  assert.ok(!JSON.stringify([stored,f.store.all('SELECT * FROM events')]).includes(String(outside.latitude)));
  const bad=await f.call('/api/attendance/challenge',{credentialId:f.credentialId,action:'check-in',location:{...outside,latitude:91}});
  assert.equal(bad.status,400);
});
test('challenge cannot outlive the GPS evidence or the JWT',async t=>{
  const f=await attendanceSetup(t);
  const proof=await f.issuePunch('check-in',{latitude:10,longitude:106,accuracy:2,timestamp:f.clock()-25000});
  f.advance(5001);assert.equal((await f.punch(proof)).status,403);
  const exp=Math.floor(f.clock()/1000)+3;
  const result=await f.call('/api/attendance/challenge',{credentialId:f.credentialId,action:'check-in'},{claims:{exp}});
  assert.equal(result.body.expiresAt,exp*1000);
});
test('Unified signs its real enrollment key, asks for one location only on consent and recovers a manual receipt',async t=>{
  const f=await attendanceSetup(t), {signedPunch}=await import('../web-unified/src/attendance-proof.mjs');
  let reads=0, permission=false;
  const args={owner:'employee',currentSession:()=>'fixture-session',now:f.clock, action:'check-in',
    keys:{list:async()=>[{owner:'employee',deviceId:f.device.id,credentialId:f.credentialId,privateKey:f.phone.privateKey}]},
    getLocation:()=>({getCurrentPosition(ok,deny){
      reads++;if(!permission)return deny();
      ok({coords:{latitude:10,longitude:106,accuracy:2},timestamp:f.clock()});
    }}),
    api:async(path,method='GET',body)=>{
      const result=await f.call(path,body,{method});assert.ok(result.status<300);return result.body;
    }};
  const review=await signedPunch({...args,shareLocation:false});
  assert.equal(reads,0);assert.equal(review.outcome,'MANUAL_REVIEW');
  assert.equal((await args.api('/api/attendance')).latestReview.receipt,review.requestId);
  assert.equal((await f.call('/api/attendance',undefined,{method:'GET',owner:'admin'})).body.latestReview,null);
  assert.equal((await signedPunch({...args,shareLocation:true})).outcome,'MANUAL_REVIEW');
  permission=true;assert.ok((await signedPunch({...args,shareLocation:true})).record.check_in);assert.equal(reads,2);
  await assert.rejects(signedPunch({...args,owner:'admin'}),/Chưa tìm thấy khóa/);
});
test('Unified phone controller pairs with the real Express fixture and rejects a different owner, stale QR and replay',async t=>{
  const previousBridge=globalThis.NhipNative;
  globalThis.NhipNative={getIdentity:async()=>JSON.stringify({kind:'android_id',id:'1234567890abcdef',model:'Synthetic phone'})};
  t.after(()=>{if(previousBridge===undefined)delete globalThis.NhipNative;else globalThis.NhipNative=previousBridge;});
  const f=await setup(t),{inspectScan,linkPhone}=await import('../web-unified/src/device-enrollment.mjs');
  const tabKeys=new Map();
  const keys={
    async add(r){assert.ok(!tabKeys.has(r.id));tabKeys.set(r.id,structuredClone(r));},
    async get(id){return structuredClone(tabKeys.get(id));},async put(r){tabKeys.set(r.id,structuredClone(r));},
    async remove(id){tabKeys.delete(id);},
  };
  let owner='admin';
  async function api(path,method,body){
    const result=await f.call(path,body,{owner,method,sid:'phone'});
    if(result.status>=400)throw Object.assign(Error('Fixture API denied'),{code:result.body.code,status:result.status});
    return result.body;
  }
  const args={api,keys,owner:'employee',session:'phone',current:()=>'phone',scan:{reference:f.reference,deadline:f.qr.expiresAt}};
  await assert.rejects(()=>inspectScan(args),{code:'ENROLLMENT_UNAVAILABLE'});
  owner='employee';
  const fresh=(await f.issue()).body;
  await assert.rejects(()=>inspectScan(args),{code:'ENROLLMENT_UNAVAILABLE'});
  args.scan={reference:fresh.reference,deadline:fresh.expiresAt};args.info=await inspectScan(args);
  const result=await linkPhone(args);assert.equal(result.deviceStatus,'linked');
  assert.equal((await f.read()).body.device.credential_id,result.credentialId);
  await assert.rejects(()=>inspectScan(args),{code:'ENROLLMENT_UNAVAILABLE'});
  assert.equal(tabKeys.size,1);
});

test('opaque QR, same owner across two sessions, successful link, audit and lost-response readback', async t => {
  const f = await setup(t);
  const {reference} = f;
  assert.equal(Buffer.from(reference,'base64url').length,32);
  assert.ok(f.qr.enrollmentPath==='/enroll#r='+reference);
  const issued = f.store.one('SELECT * FROM device_enrollments');
  assert.equal(issued.expires_at-issued.issued_at,180000);
  assert.ok(issued.reference_hash===digest(Buffer.from(reference,'base64url')));
  assert.equal((await f.call(flow+'/inspect',{reference})).body.deviceId,f.device.id);
  const proof = await f.proof();
  const challenge = f.store.one('SELECT * FROM device_challenges');
  assert.equal(challenge.expires_at-challenge.issued_at,60000);
  const done = await f.complete(proof);
  assert.equal(done.status,200);
  assert.deepEqual([done.body.status,done.body.deviceStatus],['ALLOW','linked']);
  const read = (await f.read()).body.device;
  assert.deepEqual([read.status,read.version,read.credential_id],['linked',2,done.body.credentialId]);
  assert.ok(read.last_seen_at);
  assert.equal((await f.call(base,undefined,{method:'GET'})).body.devices[0].status,'linked');
  const again = await f.complete(proof);
  assert.equal(again.status,404);
  assert.equal((await f.call(f.item+'/enrollments',{version:2})).body.code,'DEVICE_ALREADY_LINKED');
  for(const path of [flow+'/'+reference,base+'/'+reference+'/enrollments',f.item+'/credentials/'+proof.signature+'/revoke']) {
    assert.equal((await f.call(path,{version:2})).status,404);
  }
  for (const reason of ['DEVICE_ENROLLMENT_ISSUED','DEVICE_ENROLLMENT_COMPLETED']) {
    const e = f.store.one("SELECT * FROM events WHERE reason=? AND decision='ALLOW'",reason);
    assert.deepEqual([e.target,e.actor_id],[f.device.id,'employee']);
    assert.ok(f.store.one("SELECT 1 FROM audit_outbox WHERE source='events' AND event_key=?",String(e.id)));
  }
  const stored = JSON.stringify(['events','audit_outbox','device_enrollments','device_challenges','device_credentials']
    .map(table => f.store.all('SELECT * FROM '+table)));
  for (const secret of [reference,proof.signature,proof.challenge]) assert.ok(!stored.includes(secret));
});

test('QR expiry and challenge expiry use exclusive server deadlines, capped by remaining QR lifetime', async t => {
  const f = await setup(t);
  const proof = await f.proof();
  f.advance(60000);
  assert.equal((await f.complete(proof)).body.code,'CHALLENGE_UNAVAILABLE');
  f.advance(100000);
  const renewed = await f.ask();
  assert.equal(renewed.status,201);
  assert.equal(renewed.body.expiresAt,f.qr.expiresAt);
  f.advance(20000);
  assert.equal((await f.ask()).body.code,'ENROLLMENT_UNAVAILABLE');
  assert.equal((await f.call(flow+'/inspect',{reference:f.reference})).status,404);
  assert.equal(f.store.one('SELECT count(*) n FROM device_credentials').n,0);
});

test('reissuing a QR cancels the previous open proof and leaves only one open enrollment', async t => {
  const f = await setup(t), old = await f.proof();
  const fresh = await f.issue();
  assert.equal(fresh.status,201);
  assert.ok(f.reference!==fresh.body.reference);
  assert.equal((await f.complete(old)).status,404);
  assert.equal((await f.ask()).status,404);
  assert.equal(f.store.one("SELECT count(*) n FROM device_enrollments WHERE state='open'").n,1);
  assert.equal(f.store.one('SELECT state FROM device_challenges').state,'cancelled');
  assert.equal((await f.complete(await f.proof(fresh.body.reference))).status,200);
});

test('foreign owners, ended sessions, wrong session and invalid JWT cannot use the QR', async t => {
  const f = await setup(t), body = {reference:f.reference};
  assert.equal((await f.call(f.item+'/enrollments',{version:1},{owner:'admin'})).status,404);
  for (const path of ['/inspect','/challenge']) {
    const input = path==='/inspect'?body:{...body,publicKey:f.phone.publicKey};
    assert.equal((await f.call(flow+path,input,{owner:'admin'})).status,404);
  }
  const otherKeys=generateKeyPairSync('rsa',{modulusLength:2048});
  for (const opts of [{key:otherKeys.privateKey},{claims:{iss:'https://invalid.example'}},{claims:{aud:'wrong'}},
    {claims:{exp:1}},{sid:'ended'}]) assert.equal((await f.call(flow+'/inspect',body,opts)).status,401);
  const proof=await f.proof();
  assert.equal((await f.complete(proof,{owner:'admin'})).status,404);
  assert.equal((await f.complete(proof,{sid:'different'})).body.code,'CHALLENGE_UNAVAILABLE');
  assert.equal((await f.complete(proof,{sid:'ended'})).status,401);
  assert.equal((await f.complete(proof)).status,200);
});

test('a challenge binds one key, reference and session; invalid proofs do not link a device',async t=>{
  const f=await setup(t), other=await phoneKey();
  assert.equal((await f.call(flow+'/challenge',{reference:f.reference,publicKey:{...f.phone.publicKey,d:'fixture'}})).status,400);
  const proof=await f.proof();
  assert.equal((await f.call(flow+'/challenge',{reference:f.reference,publicKey:other.publicKey})).body.code,'CHALLENGE_IN_PROGRESS');
  assert.equal((await f.complete({...proof,publicKey:other.publicKey})).status,400);
  assert.equal((await f.complete({...proof,signature:await other.sign(proof.challenge)})).status,403);
  assert.equal((await f.complete({...proof,challenge:randomBytes(32).toString('base64url')})).status,409);
  const second=(await f.call(base,{label:'Second'})).body.device;
  const qr=await f.call(base+'/'+second.id+'/enrollments',{version:1});
  assert.equal((await f.complete({...proof,reference:qr.body.reference})).status,409);
  assert.equal((await f.read()).body.device.status,'pending');
  assert.equal((await f.complete(proof)).status,200);
});

test('device revocation during enrollment cancels challenges and invalidates the reference', async t => {
  const f=await setup(t), proof=await f.proof();
  assert.equal((await f.call(f.item+'/revoke',{version:1})).status,200);
  assert.equal((await f.complete(proof)).status,404);
  assert.equal((await f.read()).body.device.status,'revoked');
  assert.equal(f.store.one('SELECT state FROM device_enrollments').state,'cancelled');
  assert.equal(f.store.one('SELECT state FROM device_challenges').state,'cancelled');
});

test('revoking a key preserves its tombstone, rejects reuse, and permits only a fresh key after re-enrollment',async t=>{
  const f=await setup(t), done=await f.complete(await f.proof());
  const path=f.item+'/credentials/'+done.body.credentialId+'/revoke';
  assert.equal((await f.call(path,{version:2},{owner:'auditor'})).status,404);
  assert.equal((await f.call(path,{version:1})).status,409);
  const revoked=await f.call(path,{version:2});
  assert.equal(revoked.status,200);
  assert.equal((await f.read()).body.device.status,'pending');
  const qr=await f.call(f.item+'/enrollments',{version:3});
  assert.equal((await f.ask(qr.body.reference)).body.code,'DEVICE_KEY_UNAVAILABLE');
  const newKey=await phoneKey(), ref=qr.body.reference;
  const next=await f.call(flow+'/challenge',{reference:ref,publicKey:newKey.publicKey});
  assert.equal(next.status,201);
  const linked=await f.complete({reference:ref,challenge:next.body.challenge,signature:await newKey.sign(next.body.challenge)});
  assert.equal(linked.status,200);
  assert.equal((await f.call(f.item+'/revoke',{version:4})).status,200);
  assert.equal(f.store.one('SELECT count(*) n FROM device_credentials WHERE revoked_at IS NULL').n,0);
  assert.equal(f.store.one('SELECT count(*) n FROM device_credentials').n,2);
});

test('audit failure rolls issuance, completion and both revocation operations back',async t=>{
  const f=await setup(t);
  function block(reason) {
    f.store.db.exec(`CREATE TRIGGER fixture_outage BEFORE INSERT ON audit_outbox
      WHEN json_extract(NEW.payload,'$.action')='${reason}' AND json_extract(NEW.payload,'$.decision')='ALLOW'
      BEGIN SELECT RAISE(ABORT,'fixture outage'); END`);
  }
  const restore=()=>f.store.db.exec('DROP TRIGGER fixture_outage');
  block('DEVICE_ENROLLMENT_ISSUED');
  assert.equal((await f.issue()).status,503);
  restore();
  const proof=await f.proof();
  block('DEVICE_ENROLLMENT_COMPLETED');
  assert.equal((await f.complete(proof)).status,503);
  assert.equal(f.store.one('SELECT state FROM device_challenges').state,'open');
  assert.equal(f.store.one('SELECT count(*) n FROM device_credentials').n,0);
  restore();
  const done=await f.complete(proof);
  assert.equal(done.status,200);
  for(const [reason,path] of [['DEVICE_CREDENTIAL_REVOKED',f.item+'/credentials/'+done.body.credentialId+'/revoke'],
    ['DEVICE_REVOKED',f.item+'/revoke']]) {
    block(reason);
    assert.equal((await f.call(path,{version:2})).status,503);
    restore();
    assert.equal((await f.read()).body.device.status,'linked');
    assert.equal(f.store.one('SELECT revoked_at FROM device_credentials').revoked_at,null);
  }
});

test('two simultaneous HTTP completions commit one key and one successful audit',async t=>{
  const f=await setup(t), proof=await f.proof();
  const results=await Promise.all([f.complete(proof),f.complete(proof)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,404]);
  assert.equal(f.store.one('SELECT count(*) n FROM device_credentials').n,1);
  assert.equal(f.store.one("SELECT count(*) n FROM events WHERE reason='DEVICE_ENROLLMENT_COMPLETED' AND decision='ALLOW'").n,1);
});

test('two independent worker connections contend for the same committed SQLite challenge', {timeout:20000}, async t=>{
  const {Worker}=require('node:worker_threads'), {once}=require('node:events');
  const {openStore}=require('./store'), {join}=require('node:path');
  const file=join(process.env.IAM_TEST_ROOT || require('node:os').tmpdir(),'race-'+randomUUID()+'.sqlite');
  const store=openStore(file);
  t.after(()=>store.db.close());
  store.tx(()=>{devices.installSchema(store.db);schema.installSchema(store.db);});
  require('./central-audit').installAuditSchema(store);
  store.run("INSERT INTO staff(id,username,name,team,role) VALUES('fixture','fixture','Fixture','A','employee')");
  const owner='fixture', session=digest('worker session'), phone=await phoneKey();
  const device=devices.createDeviceRegistry(store).create(owner,{label:'Shared'});
  const service=createEnrollments(store);
  const {reference}=store.tx(()=>service.issue(owner,device.id,1));
  const {challenge}=store.tx(()=>service.challenge(owner,session,reference,phone.publicKey));
  const args=[owner,session,reference,challenge,await phone.sign(challenge)];
  const workers=Array.from({length:2},()=>new Worker(require.resolve('../tests/fixtures/device-complete-worker.cjs'),
    {workerData:{file,args,requestId:randomUUID()}}));
  t.after(()=>Promise.all(workers.map(w=>w.terminate())));
  const ready=await Promise.all(workers.map(w=>once(w,'message')));
  assert.deepEqual(ready,[['ready'],['ready']]);
  const results=workers.map(w=>once(w,'message'));
  for(const worker of workers) worker.postMessage('complete');
  assert.deepEqual((await Promise.all(results)).flat().sort(),['ENROLLMENT_UNAVAILABLE','linked']);
  assert.equal(store.one('SELECT count(*) n FROM device_credentials').n,1);
  assert.equal(store.one("SELECT count(*) n FROM device_challenges WHERE state='used'").n,1);
  assert.equal(store.one("SELECT count(*) n FROM events WHERE reason='DEVICE_ENROLLMENT_COMPLETED'").n,1);
  assert.equal(store.one("SELECT count(*) n FROM audit_outbox WHERE source='events'").n,1);
  assert.deepEqual(store.all('PRAGMA foreign_key_check'),[]);
});

test('device version change invalidates an outstanding signed challenge', async t=>{
  const f=await setup(t), proof=await f.proof();
  assert.equal((await f.call(f.item,{version:1,label:'Different'},{method:'PATCH'})).status,200);
  assert.equal((await f.complete(proof)).body.code,'DEVICE_VERSION_CONFLICT');
  assert.equal((await f.read()).body.device.status,'pending');
});

test('a deployed 6A.2 schema can serve the registry; enrollment requests never install missing tables',async t=>{
  const f=await fixture();
  t.after(()=>f.close());
  f.store.tx(()=>devices.installSchema(f.store.db));
  const d=devices.createDeviceRegistry(f.store).create('employee',{label:'Pre-migration'});
  const before=f.store.one('PRAGMA schema_version');
  const token=Buffer.from(JSON.stringify({sub:'employee',sid:'fixture',iat:1,exp:2000000000,
    azp:'employee-portal',realm_access:{roles:['employee']}})).toString('base64url');
  const r=await fetch(f.baseUrl+base+'/'+d.id+'/enrollments',{method:'POST',headers:{Authorization:'Bearer '+token,
    'Content-Type':'application/json'},body:JSON.stringify({version:1})});
  assert.equal(r.status,503);
  assert.equal((await r.json()).code,'ENROLLMENT_SCHEMA_PENDING');
  assert.deepEqual(f.store.one('PRAGMA schema_version'),before);
  assert.equal((await f.request('employee',base)).status,200);
});

test('supplement QR records current proof separately and requires approval for past attendance',async t=>{
 const f=await setup(t,punchPolicy);
 const credentialId=(await f.complete(await f.proof())).body.credentialId;
 assert.equal((await f.call(f.item+'/primary',{previousPrimaryId:null})).status,200);
 const admin={owner:'admin',sid:'desktop'};
 const day=n=>new Date(f.clock()+25200000-n*86400000).toISOString().slice(0,10);
 const issue=n=>f.call('/api/attendance/qr',{action:'check-in',supplementDay:day(n)},admin);
 for(const n of [0,-1,32])assert.equal((await issue(n)).status,400);
 const make=async()=>{
  const issued=await issue(1);assert.equal(issued.status,201);
  const token=issued.body.token;
  const status=await f.call('/api/attendance/qr/status',{token});
  assert.equal(status.body.qr.action,'supplement/'+day(1));
  const signature=await f.phone.signMessage(require('./attendance-qr').qrMessage(token,'employee',status.body.qr.action,credentialId,null));
  return {token,credentialId,signature,location:null};
 };
 const scan='/api/attendance/qr/scan/supplement';
 const body=await make();
 assert.equal((await f.call('/api/attendance/qr/scan/check-in',body)).status,409);
 assert.equal((await f.call(scan,body)).status,201);
 assert.equal((await f.call(scan,body)).status,409);
 assert.equal((await f.call(scan,await make())).status,409);
 const report=()=>f.call('/api/team/attendance?from='+day(1),undefined,{owner:'manager',method:'GET'});
 const before=(await report()).body;
 assert.equal(before.records.length,0);assert.equal(before.scans.length,0);
 assert.equal(before.supplements[0].scanned,f.clock());
 const request=await f.call('/api/corrections',{day:day(1),checkIn:'08:00',checkOut:'17:00',reason:'Bổ sung ngày hôm qua'});
 assert.equal(request.status,201);
 const review=await f.call('/api/corrections/'+request.body.id,{decision:'approved',note:'Đã kiểm tra thông tin'},{owner:'manager',method:'PATCH'});
 assert.equal(review.status,200);
 const after=(await report()).body;
 assert.equal(after.records.length,1);assert.equal(after.records[0].day,day(1));
 assert.equal(after.corrections[0].status,'approved');
});

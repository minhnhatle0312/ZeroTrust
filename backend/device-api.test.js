const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { fixture } = require('../tests/fixtures/profile-http.cjs');
const { installSchema } = require('./devices');
const { apiPolicyMap } = require('./api-policy-map');

const base = '/api/me/devices';
const roles = ['employee','manager','admin','auditor'];
async function setup(t, {install = true, verify} = {}) {
  const f = await fixture(true, {verify});
  t.after(() => f.close());
  if (install) f.store.tx(() => installSchema(f.store.db));
  const call = (actor, method, path = base, body) => f.request(actor, path, method, body, 'employee-portal');
  return {...f, call};
}

test('all four roles can use each registered method on their own devices', async t => {
  const { call, app } = await setup(t);
  const registryPaths = [base, base+'/:id', base+'/:id/revoke'];
  const routes = apiPolicyMap(app).filter(r => registryPaths.includes(r.path));
  assert.deepEqual(routes.map(r => r.method+' '+r.path).sort(),
    ['GET '+base,'GET '+base+'/:id','PATCH '+base+'/:id','POST '+base,'POST '+base+'/:id/revoke'].sort());
  for (const r of routes) {
    assert.deepEqual(r.roles, roles);
    assert.ok(r.authenticated && r.explicitRoleGuard);
  }
  for (const role of roles) {
    const created = await call(role, 'POST', base, {label:'My phone'});
    assert.equal(created.status, 201);
    const device = created.body.device, path = base+'/'+device.id;
    assert.equal(device.owner_staff_id, role);
    assert.equal(device.status, 'pending');
    assert.deepEqual((await call(role,'GET')).body.devices, [device]);
    assert.deepEqual((await call(role,'GET',path)).body.device, device);
    const rename = await call(role, 'PATCH', path, {label:'Renamed',version:1});
    assert.equal(rename.status, 200);
    assert.equal(rename.body.device.version, 2);
    const revoke = await call(role, 'POST', path+'/revoke', {version:2});
    assert.equal(revoke.status, 200);
    assert.equal(revoke.body.device.status, 'revoked');
    assert.equal(revoke.body.device.version, 3);
    assert.equal(revoke.body.device.last_seen_at, null);
  }
});

test('each role gets identical missing and foreign device responses for object operations', async t => {
  const { call } = await setup(t);
  for (const owner of roles) {
    const { device } = (await call(owner, 'POST', base, {label:'Private'})).body;
    for (const other of roles.filter(r => r !== owner)) {
      for (const id of [device.id, randomUUID()]) {
        const path = base+'/'+id;
        for (const result of [await call(other,'GET',path),
          await call(other,'PATCH',path,{label:'Other',version:1}),
          await call(other,'POST',path+'/revoke',{version:1})]) {
          assert.equal(result.status, 404);
          assert.equal(result.body.code, 'DEVICE_NOT_FOUND');
          assert.equal(result.body.device, undefined);
        }
      }
      assert.ok((await call(other,'GET')).body.devices.every(d => d.owner_staff_id === other));
    }
    assert.deepEqual((await call(owner,'GET',base+'/'+device.id)).body.device, device);
  }
});

test('self-reported Android, iOS and desktop metadata round-trip without recognition or last-seen updates', async t => {
  const { call } = await setup(t);
  for (const [platform, device_type, device_model, os_version] of [
    ['android','mobile','Pixel fixture','15'], ['ios','mobile','iPhone fixture','18.1'],
    ['ios','tablet','iPad fixture','18.1'], ['windows','desktop',null,null],
    ['macos','desktop',null,null], ['linux','desktop',null,null], ['unknown','unknown',null,null],
  ]) {
    const meta = {platform, device_type, device_model, os_version};
    const created = await call('employee','POST',base,{label:'Reported',...meta});
    assert.equal(created.status, 201);
    const d = created.body.device;
    for (const [k,v] of Object.entries(meta)) assert.equal(d[k],v);
    assert.equal(d.status, 'pending');
    assert.equal(d.last_seen_at, null);
    assert.deepEqual((await call('employee','GET',base+'/'+d.id)).body.device,d);
  }
  const { device } = (await call('employee','POST',base,{label:'Unknown'})).body;
  assert.deepEqual([device.platform,device.device_type,device.device_model,device.os_version,device.last_seen_at],
    ['unknown','unknown',null,null,null]);
});

test('mass assignment, invalid metadata and invalid expected versions leave the record untouched', async t => {
  const { call } = await setup(t);
  const { device } = (await call('employee','POST',base,{label:'Phone'})).body;
  const path = base+'/'+device.id;
  for (const extra of [{owner_staff_id:'admin'},{status:'KNOWN'},{status:'TRUSTED'},{id:randomUUID()},
    {last_seen_at:device.created_at},{created_at:device.created_at},{revoked_at:device.created_at},
    {trusted:true},{mac:'fixture'},{ip:'fixture'},{gps:{}},JSON.parse('{"__proto__":{"status":"TRUSTED"}}')]) {
    assert.equal((await call('employee','POST',base,{label:'Forged',...extra})).status, 400);
    assert.equal((await call('employee','PATCH',path,{label:'Forged',version:1,...extra})).status, 400);
    assert.equal((await call('employee','POST',path+'/revoke',{version:1,...extra})).status, 400);
  }
  for (const extra of [{version:1},{platform:null},{platform:'chrome'},{device_type:'phone'},
    {device_model:'a'.repeat(101)},{os_version:'line\nbreak'},{device_model:{model:'name'}}]) {
    assert.equal((await call('employee','POST',base,{label:'Bad',...extra})).status, 400);
  }
  for (const body of [{label:'Bad'},{label:'Bad',version:'1'},{label:'Bad',version:-1},{label:'Bad',version:1,platform:'ios'}]) {
    assert.equal((await call('employee','PATCH',path,body)).status, 400);
  }
  assert.equal((await call('employee','GET',base+'?owner_staff_id=admin')).status, 400);
  assert.deepEqual((await call('employee','GET')).body.devices, [device]);
});

test('concurrent rename and stale versions cannot overwrite or restore a revoked device', async t => {
  const { call } = await setup(t);
  const { device } = (await call('employee','POST',base,{label:'Phone'})).body;
  const path = base+'/'+device.id;
  const results = await Promise.all(['A','B'].map(label => call('employee','PATCH',path,{label,version:1})));
  assert.deepEqual(results.map(r => r.status).sort(), [200,409]);
  assert.equal(results.find(r => r.status===409).body.code,'DEVICE_VERSION_CONFLICT');
  assert.equal((await call('employee','POST',path+'/revoke',{version:1})).body.code,'DEVICE_VERSION_CONFLICT');
  const revoked = (await call('employee','POST',path+'/revoke',{version:2})).body.device;
  for (const r of [await call('employee','PATCH',path,{label:'Restore',version:3}),
    await call('employee','POST',path+'/revoke',{version:3})]) {
    assert.equal(r.status,409);
    assert.equal(r.body.code,'DEVICE_REVOKED');
  }
  assert.deepEqual((await call('employee','GET',path)).body.device,revoked);
});

test('local audit and outbox commit with each mutation and omit self-reported values', async t => {
  const { call, store } = await setup(t);
  const marker = 'private-fixture-description';
  const created = await call('employee','POST',base,{label:marker,device_model:marker});
  const id = created.body.device.id, path=base+'/'+id;
  const renamed = await call('employee','PATCH',path,{label:'New '+marker,version:1});
  const revoked = await call('employee','POST',path+'/revoke',{version:2});
  for (const [reason,result] of [['DEVICE_CREATED',created],['DEVICE_RENAMED',renamed],['DEVICE_REVOKED',revoked]]) {
    const event = store.one('SELECT * FROM events WHERE request_id=?',result.body.requestId);
    assert.deepEqual([event.reason,event.decision,event.actor_id,event.target],[reason,'ALLOW','employee',id]);
    const rows = store.all("SELECT payload FROM audit_outbox WHERE source='events' AND event_key=?", String(event.id));
    assert.equal(rows.length,1);
    assert.equal(JSON.parse(rows[0].payload).action,reason);
    assert.ok(!JSON.stringify([event,rows]).includes(marker));
  }
});

test('outbox insert failure rolls back create, rename and revoke, including the local ALLOW event', async t => {
  const { call, store } = await setup(t);
  const { device } = (await call('employee','POST',base,{label:'Keep'})).body;
  const path = base+'/'+device.id;
  store.db.exec(`CREATE TRIGGER fixture_audit_failure BEFORE INSERT ON audit_outbox
    WHEN json_extract(NEW.payload,'$.decision')='ALLOW' AND json_extract(NEW.payload,'$.action') IN
      ('DEVICE_CREATED','DEVICE_RENAMED','DEVICE_REVOKED')
    BEGIN SELECT RAISE(ABORT,'fixture audit unavailable'); END`);
  for (const [method,url,body] of [['POST',base,{label:'Extra'}],['PATCH',path,{label:'Other',version:1}],
    ['POST',path+'/revoke',{version:1}]]) {
    const result = await call('employee',method,url,body);
    assert.equal(result.status,503);
    assert.deepEqual(store.all('SELECT decision FROM events WHERE request_id=?',result.body.requestId).map(e=>e.decision),['DENY']);
    assert.deepEqual((await call('employee','GET')).body.devices,[device]);
  }
});

test('old or missing schema fails closed for devices without running DDL or blocking profile', async t => {
  const { call, store } = await setup(t,{install:false});
  for (const mode of ['absent','6A.1','incompatible']) {
    if (mode === '6A.1') store.db.exec(require('node:fs').readFileSync(require.resolve('../tests/fixtures/devices-6a1.sql'),'utf8'));
    if (mode === 'incompatible') store.db.exec('DROP INDEX devices_owner_status');
    const before = store.one('PRAGMA schema_version');
    for (const result of [await call('employee','GET'),await call('employee','POST',base,{label:'Hold'})]) {
      assert.equal(result.status,503);
      assert.equal(result.body.code,mode==='incompatible'?'DEVICE_SCHEMA_MISMATCH':'DEVICE_SCHEMA_PENDING');
    }
    assert.deepEqual(store.one('PRAGMA schema_version'),before);
    assert.equal((await call('employee','GET','/api/profile')).status,200);
  }
});

test('production JWT verification admits an owner, rejects a role mismatch and preserves client scope', async t => {
  const {generateKeyPair,SignJWT} = await import('jose');
  const keys = await generateKeyPair('RS256');
  const issuer = 'https://fixture.invalid/realms/copy-dev';
  const verify = await require('./auth').createVerifier({issuer,jwks:keys.publicKey});
  const { baseUrl } = await setup(t,{verify});
  const now = Math.floor(Date.now()/1000);
  const claims = {sub:'employee',iat:now,exp:now+300,iss:issuer,aud:'employee-api',
    azp:'employee-portal',sid:'fixture',realm_access:{roles:['employee']}};
  for (const [patch,status] of [[{},201],[{realm_access:{roles:['admin']}},403],
    [{sub:'admin',azp:'security-dashboard',aud:'security-api',realm_access:{roles:['admin']}},403]]) {
    const token = await new SignJWT({...claims,...patch}).setProtectedHeader({alg:'RS256'}).sign(keys.privateKey);
    const r = await fetch(baseUrl+base,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({label:'Fixture'})});
    assert.equal(r.status,status);
  }
});

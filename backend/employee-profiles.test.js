const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fixture}=require('../tests/fixtures/profile-http.cjs');
test('Concurrent profile edits cannot overwrite the accepted version',async()=>{
 const f=await fixture();try{
  const version=(await f.request('employee','/api/me/profile')).body.profile.version;
  const results=await Promise.all(['11111111','22222222'].map(phone=>f.request('employee','/api/me/profile','PATCH',{phone,version})));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 }finally{await f.close();}
});
function scenario(name,fn,migrate=true){test(name,async()=>{const f=await fixture(migrate);try{await fn(f);}finally{await f.close();}});}
for(const role of ['employee','manager','admin','auditor']) {
  scenario(`${role}: own profile fields editable but identity and authority are immutable`,async f=>{
    const value={preferredName:'Fixture Nickname',phone:'+84 123456789',address:'Fixture Street',birthDate:'2000-02-29',emergencyContact:'Fixture Contact'};
    assert.equal((await f.request(role,'/api/me/profile','PATCH',value)).status,200);
    const profile=(await f.request(role,'/api/me/profile')).body.profile;
    for(const key of Object.keys(value))assert.equal(profile[key],value[key]);
    assert.equal(profile.department,'Fixture Team');
    for(const key of ['id','staff_id','role','email','name','department','team','jobTitle','identity_source','avatar'])
      assert.equal((await f.request(role,'/api/me/profile','PATCH',{[key]:'injected'})).status,400);
  });
}
for(const role of ['employee','manager','auditor']) {
  scenario(`${role}: cannot read or edit another employee via admin path`,async f=>{
    for(const method of ['GET','PATCH'])assert.equal((await f.request(role,'/api/admin/users/employee/profile',method,method==='PATCH'?{phone:'12345678'}:undefined)).status,403);
    assert.equal(f.store.one('SELECT COUNT(*) AS n FROM employee_profiles').n,0);
    assert.equal(f.store.one("SELECT COUNT(*) AS n FROM events WHERE decision='DENY'").n,2);
  });
}
scenario('Admin controls job title; canonical identity stays unchanged and audit excludes personal values',async f=>{
  const before=f.store.one('SELECT * FROM staff WHERE id=?','employee');
  assert.equal((await f.request('admin','/api/admin/users/employee/profile','PATCH',{jobTitle:'Fixture Engineer',address:'PRIVATE_FIXTURE_ADDRESS'})).status,200);
  assert.equal((await f.request('employee','/api/me/profile')).body.profile.jobTitle,'Fixture Engineer');
  assert.deepEqual(f.store.one('SELECT * FROM staff WHERE id=?','employee'),before);
  assert.ok(!JSON.stringify(f.store.all('SELECT * FROM events')).includes('PRIVATE_FIXTURE_ADDRESS'));
  assert.equal(f.store.one("SELECT target FROM events WHERE reason='EMPLOYEE_PROFILE_TARGET'").target,'employee');
});
scenario('Invalid dates, controls, types, oversized and empty updates leave profile unchanged',async f=>{
  for(const body of [{},{birthDate:'2026-02-30'},{birthDate:'2099-01-01'},{phone:'javascript:alert(1)'},{address:'line\nline'},{address:'x'.repeat(301)},{preferredName:null},[]])
    assert.equal((await f.request('employee','/api/me/profile','PATCH',body)).status,400);
  assert.equal(f.store.one('SELECT COUNT(*) AS n FROM employee_profiles').n,0);
});
scenario('Query identity injection cannot change target; clearing optional fields is supported',async f=>{
  assert.equal((await f.request('employee','/api/me/profile?id=manager','PATCH',{phone:'12345678'})).status,200);
  assert.equal((await f.request('manager','/api/me/profile')).body.profile.phone,'');
  assert.equal((await f.request('employee','/api/me/profile','PATCH',{phone:''})).status,200);
});
scenario('Missing schema returns 503 and legacy profile remains compatible without auto migration',async f=>{
  assert.equal((await f.request('employee','/api/me/profile')).status,503);
  assert.equal((await f.request('employee','/api/profile')).status,200);
  assert.equal(f.store.one("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name='employee_profiles'").n,0);
},false);
scenario('Audit failure rolls back profile changes',async f=>{
  const original=f.store.event;
  f.store.event=(req,status,reason,...rest)=>{if(reason==='EMPLOYEE_PROFILE_UPDATED')throw Error('fixture audit failure');return original(req,status,reason,...rest);};
  assert.equal((await f.request('employee','/api/me/profile','PATCH',{phone:'12345678'})).status,503);
  assert.equal(f.store.one('SELECT COUNT(*) AS n FROM employee_profiles').n,0);
});
scenario('Missing targets and lifecycle-held accounts cannot be edited',async f=>{
  assert.equal((await f.request('admin','/api/admin/users/missing/profile','PATCH',{jobTitle:'Fixture'})).status,404);
  f.store.run("UPDATE staff SET governance_state='offboarded' WHERE id='employee'");
  assert.equal((await f.request('admin','/api/admin/users/employee/profile','PATCH',{jobTitle:'Fixture'})).status,409);
});

scenario('Web B admin and auditor can use own profile; auditor cannot read other profiles',async f=>{
 for(const role of ['admin','auditor'])assert.equal((await f.request(role,'/api/me/profile','GET',undefined,'security-dashboard')).status,200);
 assert.equal((await f.request('auditor','/api/admin/users/employee/profile','GET',undefined,'security-dashboard')).status,403);
});

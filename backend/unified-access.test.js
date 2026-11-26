const {test}=require('node:test'),assert=require('node:assert/strict');
const {fixture}=require('../tests/fixtures/profile-http.cjs');
for(const role of ['employee','manager','admin','auditor'])test(`unified employee-portal token: ${role} retains Backend boundaries`,async()=>{
 const f=await fixture();try{
  const request=(path,method='GET',body)=>f.request(role,path,method,body,'employee-portal');
  assert.equal((await request('/api/profile')).status,200);
  assert.equal((await request('/api/attendance')).status,200);
  assert.equal((await request('/api/security')).status,['admin','auditor'].includes(role)?200:403);
  assert.equal((await request('/api/admin/users')).status,role==='admin'?200:403);
  assert.equal((await request('/api/team')).status,['admin','manager'].includes(role)?200:403);
  if(role!=='admin')assert.equal((await request('/api/admin/users/employee/profile','PATCH',{jobTitle:'forged'})).status,403);
  if(role==='auditor')assert.equal((await request('/api/security/directory/sync','POST',{mode:'full',note:'forged request'})).status,403);
 }finally{await f.close();}
});

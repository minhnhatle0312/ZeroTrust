const {test}=require('node:test'),assert=require('node:assert/strict');
const {fixture}=require('../tests/fixtures/profile-http.cjs');
test('date filters preserve self scope, month and inclusive boundaries',async()=>{
 const f=await fixture();try{
  for(const day of ['2026-11-01','2026-11-02','2026-11-03'])f.store.run('INSERT INTO attendance(id,user_id,day,check_in,updated_at) VALUES(?,?,?,?,?)',day,'employee',day,day+'T01:00:00Z',day+'T01:00:00Z');
  const r=await f.request('employee','/api/attendance?month=2026-11&from=2026-11-02&to=2026-11-02');
  assert.equal(r.status,200);assert.deepEqual(r.body.records.map(r=>r.day),['2026-11-02']);
  assert.equal((await f.request('employee','/api/attendance?userId=manager')).status,403);
  for(const q of ['from=2026-02-30','from=2026-11-03&to=2026-11-01','from=2026-11-01&from=2026-11-02'])
   assert.equal((await f.request('employee','/api/attendance?'+q)).status,400);
 }finally{await f.close();}
});
test('manager employee filter cannot cross teams; auditor cannot query team',async()=>{
 const f=await fixture();try{
  f.store.run("UPDATE staff SET team='Other' WHERE id='admin'");
  assert.equal((await f.request('manager','/api/team?userId=admin')).status,403);
  assert.equal((await f.request('manager','/api/team?userId=employee')).status,200);
  assert.equal((await f.request('auditor','/api/team?userId=employee')).status,403);
  assert.equal((await f.request('admin','/api/team?userId=employee')).status,200);
 }finally{await f.close();}
});

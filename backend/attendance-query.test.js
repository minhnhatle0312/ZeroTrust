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

test('management roster includes no-punch staff and only scoped QR events within Vietnam date',async t=>{
 const f=await fixture();t.after(()=>f.close());
 const path='/api/team/attendance?from=2026-11-19&to=2026-11-20';
 for(const role of ['employee','auditor'])assert.equal((await f.request(role,path)).status,403);
 f.store.run("UPDATE staff SET team='Other' WHERE id='admin'");
 for(const id of ['employee','admin']){
  for(const [i,time] of ['2026-11-18T16:59:59.000Z','2026-11-18T17:00:01.000Z'].entries())
   f.store.run(`INSERT INTO events(request_id,time,actor_id,username,method,path,status,decision,reason)
    VALUES(?,?,?,?,'POST','/api/attendance/qr/scan/check-in',201,'ALLOW','CHECK_IN')`,id+i,time,id,id);
 }
 const report=await f.request('manager',path);
 assert.equal(report.status,200);
 assert.equal(report.body.members.length,3);
 assert.equal(report.body.scans.length,1);
 assert.equal(report.body.scans[0].user_id,'employee');
 assert.equal(report.body.scans[0].day,'2026-11-19');
 assert.equal((await f.request('admin',path)).body.scans.length,2);
 for(const query of ['from=2026-11-21','from=2026-10-01&to=2026-11-20','from=2026-02-30'])
  assert.equal((await f.request('admin','/api/team/attendance?'+query)).status,400);
});

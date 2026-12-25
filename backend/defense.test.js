const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fixture}=require('../tests/fixtures/profile-http.cjs');
const {analyze,remaining,overview,integrity}=require('./defense');
const now=Date.now(),time=i=>new Date(now+i).toISOString();
const login=(i,type='LOGIN_ERROR')=>({type,time:time(i),client_id:'app',user_id:'member',username:'private-member',ip_address:'192.0.2.1'});
const api=i=>({time:time(i),actor_id:'member',session_ref:'private-ref',ip_address:'192.0.2.'+(i+1),decision:'ALLOW',status:200});
const hits=(events,auth)=>analyze(events,auth).filter(r=>r.groups).map(r=>r.code);
async function start(t,options={}){
 const f=await fixture(true,{now:()=>new Date(),...options});t.after(()=>f.close());return f;
}
test('security endpoints require a security role',async t=>{
 const f=await start(t);
 for(const path of ['/api/security/defense','/api/security/defense/integrity']){
  for(const role of ['employee','manager'])assert.equal((await f.request(role,path)).status,403);
  for(const role of ['admin','auditor'])assert.equal((await f.request(role,path)).status,200);
 }
});
test('separate identities behind the same IP, without disclosing names or IP',()=>{
 const rows=Array.from({length:5},(_,i)=>({...login(i),username:'private-member'+i}));
 assert.deepEqual(hits([],rows.slice(1)),[]);
 assert.deepEqual(hits([],rows),['MULTI_ACCOUNT']);
 assert.deepEqual(hits([],rows.map(r=>({...r,ip_address:null}))),[]);
 assert.doesNotMatch(JSON.stringify(analyze([],rows)),/private-member|192\.0\.2/);
});
test('successful login only correlates with earlier failures on the same account and client',()=>{
 const rows=[login(1),login(2),login(3)],ok=login(4,'LOGIN');
 assert.deepEqual(hits([],[...rows,ok]),['LOGIN_RECOVERY']);
 for(const change of [{client_id:'other'},{user_id:null},{user_id:'other'},{time:time(3)}])
  assert.deepEqual(hits([],[...rows,{...ok,...change}]),[]);
 assert.deepEqual(hits([],[login(0,'LOGIN'),...rows]),[]);
});
test('session address changes are advisory, distinct and only from allowed events',()=>{
 const rows=[api(1),api(2),api(3)];
 assert.deepEqual(hits(rows,[]),['SESSION_NETWORK']);
 for(const change of [{decision:'DENY'},{actor_id:'other'},{session_ref:null},{ip_address:api(2).ip_address}])
  assert.deepEqual(hits([rows[0],rows[1],{...rows[2],...change}],[]),[]);
 assert.doesNotMatch(JSON.stringify(analyze(rows,[])),/private-ref|192\.0\.2/);
});
test('repeated terminated sessions require two observations in the same session',()=>{
 const e={...api(1),status:401,decision:'DENY',reason:'SSO_SESSION_ENDED'};
 assert.deepEqual(hits([e,e],[]),['REVOKED_REUSE']);
 assert.deepEqual(hits([e,{...e,session_ref:'second'}],[]),[]);
});
test('only a matched session receives a temporary write restriction, reads still work',async t=>{
 let sid='one';
 const f=await start(t,{verify:async()=>({sub:'admin',sid,iat:Math.floor(Date.now()/1000),realm_access:{roles:['admin']}})});
 const path='/api/admin/users/admin/actions',body={action:'disable',note:'Isolated regression only'};
 for(let n=0;n<5;n++){
   const r=await f.request('admin',path,'POST',body);
   assert.equal(r.body.code,'PROTECTED_ADMIN');
 }
 const r=await f.request('admin',path,'POST',body);
 assert.equal(r.status,429);assert.equal(r.body.code,'RISK_WRITE_PAUSED');
 for(const [url,method] of [['/api/SECURITY/alerts/1','PATCH'],['/api/governance/requests/1/decision','POST']])
  assert.equal((await f.request('admin',url,method,{})).status,429);
 assert.equal((await f.request('admin','/api/profile')).status,200);
 const report=await f.request('admin','/api/security/defense');
 assert.deepEqual(report.body.rules.filter(r=>r.groups).map(r=>r.code),['ACCESS_BURST','WRITE_PAUSED']);
 assert.equal(f.store.one('SELECT disabled FROM staff WHERE id=?','admin').disabled,0);
 assert.equal(f.store.one('SELECT COUNT(*) n FROM actions').n,0);
 assert.ok(f.store.one("SELECT 1 FROM alert_evidence a JOIN events e ON a.event_id=CAST(e.id AS TEXT) WHERE e.reason='RISK_WRITE_PAUSED'"));
 assert.equal(remaining(f.store,'admin','one',Date.now()+300000),0);
 assert.equal(remaining(f.store,'employee','one',Date.now()),0);
 sid='two';assert.equal((await f.request('admin',path,'POST',body)).body.code,'PROTECTED_ADMIN');
});
test('excludes events outside the time window and reports sample truncation',async t=>{
 const {store}=await start(t);
 const insert=store.db.prepare('INSERT INTO identity_events(id,time,type,username,ip_address) VALUES(?,?,?,?,?)');
 store.tx(()=>{for(let i=0;i<3001;i++)insert.run(String(i),time(-1),'LOGIN_ERROR','member','192.0.2.1');});
 for(const offset of [-300000,1])insert.run(String(offset)+'x',time(offset),'LOGIN_ERROR','a','192.0.2.1');
 const result=overview(store,now);
 assert.deepEqual(result.identity,{sample:3000,limited:true});
 assert.equal(overview(store,now+300001).identity.sample,0);
 assert.equal(overview(store,now-300000).identity.sample,1);
});
test('integrity reports no coverage and verifies an anchored suffix of 500 entries',async t=>{
 const {store}=await start(t);
 assert.equal(integrity(store,now).state,'uncovered');
 store.tx(()=>{for(let n=1;n<=503;n++)store.event({requestId:String(n),method:'GET',originalUrl:'/api/profile'},200,'AUTHORIZED');});
 const result=integrity(store,now);
 assert.equal(result.state,'consistent');assert.equal(result.checked,500);assert.equal(result.earlier,true);
 store.run("UPDATE events SET status=403 WHERE id=7");
 assert.equal(integrity(store,now).state,'mismatch');
 assert.equal(integrity(store,now).atId,7);
});
test('a missing interior link is not a clean result',async t=>{
 const f=await start(t);
 for(let n=0;n<3;n++)await f.request('auditor','/api/profile');
 f.store.run('DELETE FROM audit_integrity WHERE event_id=2');
 assert.equal(integrity(f.store,now).state,'gap');
});
test('same valid assignment is paused, then accepted after the rolling window',async t=>{
 const f=await start(t,{verify:async()=>({sub:'admin',sid:'test-assignment',iat:Math.floor(Date.now()/1000),realm_access:{roles:['admin']}})});
 const failed={action:'disable',note:'Fixture case only'};
 for(let n=0;n<5;n++)assert.equal((await f.request('admin','/api/admin/users/admin/actions','POST',failed)).status,403);
 const task={kind:'incident',referenceId:f.store.one('SELECT id FROM alerts LIMIT 1').id,
   ownerId:'auditor',note:'Review the fixture result',dueAt:new Date(Date.now()+3600000).toISOString()};
 const submit=()=>f.request('admin','/api/security/control/tasks','POST',task);
 assert.equal((await submit()).status,429);
 assert.equal(f.store.one('SELECT COUNT(*) n FROM governance_tasks').n,0);
 // Age only the synthetic denial events. The 429 remains inside the window.
 f.store.run('UPDATE events SET time=? WHERE status=403',new Date(Date.now()-301000).toISOString());
 assert.equal((await submit()).status,201);
 assert.equal(f.store.one('SELECT COUNT(*) n FROM governance_tasks').n,1);
});

const {test}=require('node:test'),assert=require('node:assert/strict');
const {openStore}=require('./store'),{createApp}=require('./app');
const control=require('./governance-control'),integrity=require('./audit-integrity');
async function fixture(){
 const store=openStore(':memory:');
 for(const [id,role] of [['a','admin'],['b','admin'],['e','employee'],['u','auditor']])store.run('INSERT INTO staff(id,username,name,team,role) VALUES(?,?,?,?,?)',id,'synthetic-'+id,id,'fixture',role);
 const identity={async accountAuthority(id){return {id,providerId:null,roles:[store.one('SELECT role FROM staff WHERE id=?',id).role]};},async events(){return [];}};
 const app=createApp({store,identity,rateLimit:10000,verify:async id=>({sub:id,iat:Math.floor(Date.now()/1000)-1,auth_time:Math.floor(Date.now()/1000),amr:['pwd','otp'],realm_access:{roles:[store.one('SELECT role FROM staff WHERE id=?',id).role]}})});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 async function req(id,path,body,key){const r=await fetch('http://127.0.0.1:'+server.address().port+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+id,'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,body:await r.json()};}
 return {store,req,async close(){await new Promise(r=>server.close(r));store.db.close();}};
}
function scenario(name,fn){test(name,async()=>{const f=await fixture();try{await fn(f);}finally{await f.close();}});}
scenario('control denies employees; independent mandates restrict scope and expiry',async f=>{
 assert.equal((await f.req('e','/api/security/control')).status,403);
 const created=await f.req('a','/api/security/control/mandates',{userId:'a',scopes:['directory'],expiresAt:new Date(Date.now()+3600000).toISOString(),note:'Synthetic administration task'});assert.equal(created.status,201);
 assert.equal((await f.req('a','/api/security/control/mandates/'+created.body.id,{decision:'approve'})).status,403);
 assert.equal((await f.req('b','/api/security/control/mandates/'+created.body.id,{decision:'approve'})).status,200);
 assert.equal((await f.req('a','/api/admin/users',{username:'never-created'})).body.code,'ADMIN_SCOPE_REQUIRED');
 const req={method:'POST',staff:{id:'a',role:'admin'},claims:{amr:['otp'],auth_time:Math.floor(Date.now()/1000)},originalUrl:'/api/security/directory/sync'};
 const reject=(_s,code)=>{throw Error(code);};
 assert.doesNotThrow(()=>control.enforceScope(f.store,req,reject,()=>new Date()));
 assert.throws(()=>control.enforceScope(f.store,req,reject,()=>new Date(Date.now()+7200000)),/ADMIN_SCOPE_REQUIRED/);
});
scenario('conflicting duties cannot be approved and mutation receipts reject duplicates',async f=>{
 const key='12345678-1234-1234-1234-123456789abc';
 const body={userId:'a',scopes:['personnel','access'],expiresAt:new Date(Date.now()+3600000).toISOString(),note:'Synthetic conflicting duties'};
 const r=await f.req('a','/api/security/control/mandates',body,key);assert.equal(r.status,201);
 assert.equal((await f.req('a','/api/security/control/mandates',body,key)).body.code,'MUTATION_ALREADY_RECEIVED');
 assert.equal((await f.req('b','/api/security/control/mandates/'+r.body.id,{decision:'approve'})).body.code,'CONFLICTING_DUTIES');
 assert.equal(f.store.one('SELECT COUNT(*) AS n FROM admin_mandates').n,1);
});
scenario('review tasks require completed findings; reminders deduplicate; stale versions rejected',async f=>{
 f.store.run("INSERT INTO access_reviews VALUES('review','a',?,'Synthetic review',1,1)",new Date().toISOString());
 f.store.run("INSERT INTO access_review_items(id,review_id,user_id,finding,snapshot_json) VALUES('finding','review','e','PRIVILEGED_ROLE','{}')");
 const r=await f.req('a','/api/security/control/tasks',{kind:'review',referenceId:'review',ownerId:'u',dueAt:new Date(Date.now()+3600000).toISOString(),note:'Synthetic assigned review'});assert.equal(r.status,201);
 assert.equal((await f.req('u','/api/security/control/tasks/'+r.body.id,{state:'closed',version:1,note:'Synthetic closure attempt'})).body.code,'REVIEW_INCOMPLETE');
 f.store.run("UPDATE access_review_items SET recommendation='keep' WHERE id='finding'");
 assert.equal((await f.req('u','/api/security/control/tasks/'+r.body.id,{state:'closed',version:1,note:'Synthetic completed review'})).status,200);
 assert.equal((await f.req('u','/api/security/control/tasks/'+r.body.id,{state:'open',version:1,note:'Synthetic stale version'})).body.code,'TASK_CONFLICT');
 f.store.run("UPDATE governance_tasks SET state='open',due_at='2000-01-01T00:00:00.000Z'");
 control.remindOverdue(f.store);control.remindOverdue(f.store);assert.equal(f.store.one('SELECT COUNT(*) AS n FROM governance_reminders').n,1);
});
scenario('audit chain detects event tampering',async f=>{
 await f.req('a','/api/security/control');assert.ok(integrity.verify(f.store).count>0);
 f.store.run("UPDATE events SET reason='TAMPERED' WHERE id=(SELECT MIN(id) FROM events)");
 assert.throws(()=>integrity.verify(f.store),/AUDIT_INTEGRITY_MISMATCH/);
});

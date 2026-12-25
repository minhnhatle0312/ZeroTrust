// Isolated synthetic identities and in-memory SQLite only. No live Keycloak.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {openStore}=require('./store'),{createApp}=require('./app');
const {policy}=require('./security-response');
async function fixture({offline=false}={}){
 const store=openStore(':memory:'),calls=[];
 for(const [id,role] of [['a','admin'],['e','employee'],['x','employee'],['m','manager'],['u','auditor']])store.run('INSERT INTO staff(id,username,name,team,role) VALUES(?,?,?,?,?)',id,'synthetic-'+id,id,'fixture',role);
 const identity={async accountAuthority(id){return {id,providerId:null,roles:[store.one('SELECT role FROM staff WHERE id=?',id).role]};},async remediate(id,action){calls.push({id,action});if(offline)throw Error('synthetic offline');},async events(){return [];}};
 const app=createApp({store,identity,rateLimit:10000,verify:async id=>({sub:id,iat:Math.floor(Date.now()/1000)-10,realm_access:{roles:[store.one('SELECT role FROM staff WHERE id=?',id)?.role]}})});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 async function req(id,url,method='GET',body){const response=await fetch('http://127.0.0.1:'+server.address().port+url,{method,headers:{Authorization:'Bearer '+id,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,body:await response.json()};}
 async function incident(){await req('e','/api/admin');return store.one("SELECT * FROM alerts WHERE actor_id='e'");}
 const payload=row=>({action:'revoke',note:'Synthetic response with independently inspected evidence.',incidentId:row.id,incidentVersion:row.version,policyVersion:policy.version,policyAccepted:true});
 return {store,calls,req,incident,payload,async close(){await new Promise(r=>server.close(r));store.db.close();}};
}
function scenario(name,run,options){test(name,async()=>{const f=await fixture(options);try{await run(f);}finally{await f.close();}});}
scenario('manual device containment revokes only target devices, cancels keys and retains containment if IAM fails',async f=>{
 const devices=require('./devices');devices.installSchema(f.store.db);f.store.tx(()=>require('./device-enrollment-schema').installSchema(f.store.db));
 const registry=devices.createDeviceRegistry(f.store),own=registry.create('e',{label:'Synthetic laptop'}),other=registry.create('x',{label:'Other laptop'});
 const row=await f.incident(),r=await f.req('a','/api/admin/users/e/actions','POST',{...f.payload(row),action:'revoke-devices'});
 assert.equal(r.status,202);assert.equal(registry.get('e',own.id).status,'revoked');assert.equal(registry.get('x',other.id).status,'pending');
 assert.deepEqual(f.calls,[{id:'e',action:'revoke'}]);assert.ok(r.body.actionId);
 assert.equal(f.store.one("SELECT state FROM actions WHERE id=?",r.body.actionId).state,'partial');
}, {offline:true});
scenario('live feed: denial produces high alert with linked evidence; repeated denial increases count',async f=>{
 const row=await f.incident();let response=await f.req('a','/api/security/live-alerts');
 assert.equal(response.status,200);assert.equal(response.body.items[0].severity,'high');assert.equal(response.body.items[0].count,1);
 assert.ok(f.store.one('SELECT * FROM alert_evidence WHERE alert_id=?',row.id));
 await f.req('e','/api/admin');response=await f.req('a','/api/security/live-alerts');assert.equal(response.body.items[0].count,2);
 assert.equal(response.body.policy.version,policy.version);assert.ok(!JSON.stringify(response.body).includes('session_ref'));
});
scenario('live feed: employee/manager denied; auditor reads but cannot respond',async f=>{
 const row=await f.incident();for(const role of ['e','m'])assert.equal((await f.req(role,'/api/security/live-alerts')).status,403);
 assert.equal((await f.req('u','/api/security/live-alerts')).status,200);
 assert.equal((await f.req('u','/api/admin/users/e/actions','POST',f.payload(row))).status,403);assert.equal(f.calls.length,0);
});
scenario('manual response: consent, incident target and version are required before any effects',async f=>{
 const row=await f.incident(),body=f.payload(row);
 for(const modified of [{...body,policyAccepted:false},{...body,policyVersion:'old'},{...body,incidentVersion:999}])assert.ok((await f.req('a','/api/admin/users/e/actions','POST',modified)).status>=400);
 assert.equal((await f.req('a','/api/admin/users/x/actions','POST',body)).status,404);
 assert.equal(f.calls.length,0);assert.equal(f.store.one('SELECT count(*) AS n FROM actions').n,0);
 assert.equal(f.store.one("SELECT revoked_before FROM staff WHERE id='e'").revoked_before,0);
});
scenario('manual response: action linked atomically with review history; stale retry cannot execute twice',async f=>{
 const row=await f.incident(),body=f.payload(row),r=await f.req('a','/api/admin/users/e/actions','POST',body);
 assert.equal(r.status,200);assert.ok(r.body.actionId);assert.equal(r.body.incidentVersion,row.version+1);
 const incident=f.store.one('SELECT * FROM alerts WHERE id=?',row.id);
 assert.equal(incident.status,'reviewing');assert.deepEqual(JSON.parse(incident.investigation_json).actionRefs,['action:'+r.body.actionId]);
 assert.match(f.store.one('SELECT note FROM alert_history WHERE alert_id=?',row.id).note,/ZT-RESP-2/);
 assert.equal((await f.req('a','/api/admin/users/e/actions','POST',body)).status,409);assert.equal(f.calls.length,1);
});
scenario('manual response: Keycloak failure stays partial and local containment is retained',async f=>{
 const row=await f.incident(),body={...f.payload(row),action:'disable'},r=await f.req('a','/api/admin/users/e/actions','POST',body);
 assert.equal(r.status,202);assert.equal(r.body.status,'PARTIAL');assert.equal(f.store.one("SELECT disabled FROM staff WHERE id='e'").disabled,1);
 assert.equal(f.store.one('SELECT status FROM alerts WHERE id=?',row.id).status,'reviewing');
 assert.equal(f.store.one('SELECT state FROM actions WHERE id=?',r.body.actionId).state,'partial');
}, {offline:true});
scenario('manual response: protected admin remains protected and closure needs evidence',async f=>{
 const row=await f.incident();assert.equal((await f.req('a','/api/admin/users/a/actions','POST',f.payload(row))).body.code,'PROTECTED_ADMIN');
 const r=await f.req('a','/api/security/alerts/'+row.id,'PATCH',{version:row.version,status:'resolved',note:'Synthetic closure without independent verification.'});
 assert.equal(r.body.code,'VERIFICATION_REQUIRED');assert.equal(f.calls.length,0);
});
scenario('manual response: closed incident and secret-bearing notes do not run containment',async f=>{
 const row=await f.incident(),body=f.payload(row);
 assert.ok((await f.req('a','/api/admin/users/e/actions','POST',{...body,note:'Authorization: Bearer synthetic-credential-value'})).status>=400);
 f.store.run("UPDATE alerts SET status='resolved' WHERE id=?",row.id);
 assert.equal((await f.req('a','/api/admin/users/e/actions','POST',body)).body.code,'INCIDENT_CLOSED');assert.equal(f.calls.length,0);
});
scenario('manual response: missing source evidence does not allow account actions',async f=>{
 const row=await f.incident();
 f.store.run("UPDATE alert_evidence SET event_id='nonexistent-source' WHERE alert_id=?",row.id);
 const result=await f.req('a','/api/admin/users/e/actions','POST',f.payload(row));
 assert.equal(result.body.code,'EVIDENCE_REQUIRED');assert.equal(f.calls.length,0);
 assert.equal(f.store.one('SELECT count(*) AS n FROM actions').n,0);
});

scenario('reading an alert changes only this viewer unread total and preserves incident',async f=>{
 await f.incident();
 const path='/api/security/live-alerts';
 const before=(await f.req('a',path)).body;
 assert.equal(before.unread,1);
 const id=before.items[0].notificationId;
 assert.equal((await f.req('a','/api/notifications/'+id+'/read','PATCH',{})).status,200);
 const after=(await f.req('a',path)).body;
 assert.equal(after.unread,0);assert.equal(after.total,1);
 assert.equal((await f.req('u',path)).body.unread,1);
});

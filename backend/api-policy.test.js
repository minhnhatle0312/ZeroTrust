const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fixture}=require('../tests/fixtures/profile-http.cjs');
const {apiPolicyMap}=require('./api-policy-map');

function endpoints(app){
 return app.router.stack.filter(layer=>layer.route).flatMap(({route})=>
  Object.keys(route.methods).map(method=>({method:method.toUpperCase(),path:route.path,
   roles:route.stack.map(layer=>layer.handle.allowedRoles).filter(Boolean)})));
}
const example=path=>path.replace(/:[A-Za-z0-9_]+/g,'fixture-missing');

test('production JWT verifier rejects wrong issuer/audience/signature/expiry on every API method',async t=>{
 const {generateKeyPair,SignJWT}=await import('jose');
 const {createVerifier}=require('./auth');
 const key=await generateKeyPair('RS256'),other=await generateKeyPair('RS256');
 const issuer='https://fixture.invalid/realms/copy-dev',now=Math.floor(Date.now()/1000);
 const verify=await createVerifier({issuer,jwks:key.publicKey,clients:{'employee-portal':'employee-api'}});
 const claims={sub:'employee',iat:now,exp:now+300,iss:issuer,aud:'employee-api',azp:'employee-portal',sid:'fixture-session',realm_access:{roles:['employee']}};
 const sign=(patch={},privateKey=key.privateKey)=>new SignJWT({...claims,...patch}).setProtectedHeader({alg:'RS256'}).sign(privateKey);
 const invalid=await Promise.all([sign({iss:'https://untrusted.invalid'}),sign({aud:'other-api'}),sign({},other.privateKey),sign({exp:now-1})]);
 const f=await fixture(true,{verify});try{
  const valid=await sign();
  assert.equal((await fetch(f.baseUrl+'/api/profile',{headers:{Authorization:'Bearer '+valid}})).status,200);
  let checks=0;
  for(const route of endpoints(f.app).filter(r=>r.path.startsWith('/api/')))for(const token of invalid){
   const response=await fetch(f.baseUrl+example(route.path),{method:route.method,headers:{Authorization:'Bearer '+token}});
   assert.equal(response.status,401,route.method+' '+route.path);checks++;
   assert.equal((await response.json()).code,'INVALID_TOKEN');
  }
  t.diagnostic('Production cryptographic denial checks: '+checks);
 }finally{await f.close();}
});

test('every registered API method rejects a missing or malformed bearer before business handlers',async t=>{
 const f=await fixture();try{
  const routes=endpoints(f.app).filter(r=>r.path.startsWith('/api/'));
  assert.equal(apiPolicyMap(f.app).filter(r=>r.authenticated).length,routes.length);
  assert.ok(routes.length>50);
  for(const route of routes)for(const authorization of [undefined,'Bearer invalid-token']){
   const response=await fetch(f.baseUrl+example(route.path),{method:route.method,headers:authorization?{Authorization:authorization}:{}});
   assert.equal(response.status,401,route.method+' '+route.path);
   const body=await response.json();assert.equal(body.status,'DENY');
  }
  t.diagnostic('Authenticated endpoint/method pairs checked: '+routes.length);
 }finally{await f.close();}
});

test('every declared role guard rejects direct requests from all excluded roles',async t=>{
 const f=await fixture();try{
  let checks=0;
  for(const route of endpoints(f.app).filter(r=>r.path.startsWith('/api/')&&r.roles.length)){
   for(const role of ['employee','manager','admin','auditor']){
    if(route.roles.every(allowed=>allowed.includes(role)))continue;
    const response=await f.request(role,example(route.path),route.method,undefined,'employee-portal');
    assert.equal(response.status,403,role+' '+route.method+' '+route.path);checks++;
   }
  }
  t.diagnostic('Denied role/method combinations checked: '+checks);
 }finally{await f.close();}
});

test('public endpoints are explicit; unsupported API methods cannot execute a GET handler',async()=>{
 const f=await fixture();try{
  assert.deepEqual(endpoints(f.app).filter(r=>!r.path.startsWith('/api/')).map(r=>r.method+' '+r.path).sort(),['GET /health','GET /ready']);
  assert.equal((await fetch(f.baseUrl+'/health')).status,200);
  const token=Buffer.from(JSON.stringify({sub:'employee',iat:2000000000,realm_access:{roles:['employee']}})).toString('base64url');
  for(const method of ['HEAD','PUT','DELETE']){
   const response=await fetch(f.baseUrl+'/api/profile',{method,headers:{Authorization:'Bearer '+token}});
   assert.equal(response.status,404,method);
  }
  assert.equal((await fetch(f.baseUrl+'/api/profile',{method:'OPTIONS',headers:{Origin:'https://untrusted.invalid'}})).status,403);
 }finally{await f.close();}
});

test('denied requests never audit success or retain body, query, bearer or cookie secrets',async()=>{
 const f=await fixture();try{
  const sentinel='synthetic-sensitive-marker';
  const response=await fetch(f.baseUrl+'/api/admin/users?access_token='+sentinel,{method:'POST',headers:{Authorization:'Bearer '+sentinel,Cookie:'session='+sentinel,'Content-Type':'application/json'},body:JSON.stringify({password:sentinel})});
  assert.equal(response.status,401);
  const events=f.store.all('SELECT * FROM events');assert.ok(events.length);
  assert.ok(events.every(e=>e.decision==='DENY'));
  assert.ok(!JSON.stringify(events).includes(sentinel));
 }finally{await f.close();}
});

test('failed business mutations audit DENY without an additional success event or data write',async()=>{
 const f=await fixture();try{
  assert.equal((await f.request('employee','/api/attendance/check-in','POST',{})).status,201);
  assert.equal((await f.request('employee','/api/attendance/check-in','POST',{})).status,409);
  const events=f.store.all("SELECT status,decision FROM events WHERE path='/api/attendance/check-in' ORDER BY id");
  assert.deepEqual(events.map(e=>[e.status,e.decision]),[[201,'ALLOW'],[409,'DENY']]);
  assert.equal(f.store.one('SELECT COUNT(*) AS n FROM attendance').n,1);
 }finally{await f.close();}
});

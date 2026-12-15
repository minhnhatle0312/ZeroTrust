const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fixture}=require('../tests/fixtures/profile-http.cjs');
const {png}=require('../tests/fixtures/avatar-png.cjs');
const {normalizePng}=require('./avatar-png');
const {installSchema}=require('./avatars');
const image=png().toString('base64');
test('RGB image and every standard scanline filter are accepted',()=>{
 for(let filter=0;filter<5;filter++)assert.ok(normalizePng(png({filter}).toString('base64')).length>0);
 assert.ok(normalizePng(png({color:2,pixels:Buffer.from([0,255,0,0])}).toString('base64')).length>0);
});
function scenario(name,fn){test(name,async()=>{const f=await fixture();installSchema(f.store.db);try{await fn(f);}finally{await f.close();}});}
test('PNG normalization strips metadata and retains valid pixels',()=>{
 const clean=normalizePng(png({extra:'tEXt'}).toString('base64'));
 assert.ok(!clean.includes(Buffer.from('private metadata')));assert.deepEqual(normalizePng(clean.toString('base64')),clean);
});
test('reject SVG, JPEG, corrupt CRC, oversize, animation, invalid filters, truncation, trailing bytes and decompression bomb',()=>{
 const corrupt=png();corrupt[29]^=1;
 for(const file of [Buffer.from('<svg/>'),Buffer.from([255,216,255]),corrupt,Buffer.alloc(262145),png({extra:'acTL'}),png({filter:5}),png().subarray(0,-1),Buffer.concat([png(),Buffer.from('trailer')]),png({width:513}),png({pixels:Buffer.alloc(1048576)})])
  assert.throws(()=>normalizePng(file.toString('base64')),e=>e.code==='INVALID_AVATAR');
 for(const input of [null,123,'!not-base64!'])assert.throws(()=>normalizePng(input));
});
for(const role of ['employee','manager','admin','auditor'])scenario(`${role}: upload, read, replace and delete only own avatar`,async f=>{
 assert.equal((await f.request(role,'/api/me/avatar')).body.revision,0);
 assert.equal((await f.request(role,'/api/me/avatar','POST',{revision:0,image})).status,200);
 assert.equal((await f.request(role,'/api/me/avatar','POST',{revision:1,image})).status,200);
 assert.equal(f.store.one('SELECT COUNT(*) AS n FROM employee_avatars').n,1);
 assert.equal((await f.request(role,'/api/me/avatar','DELETE',{revision:2})).status,200);
 assert.equal(f.store.one('SELECT image FROM employee_avatars').image,null);
 assert.ok(!JSON.stringify(f.store.all('SELECT * FROM events')).includes(image));
});
scenario('IDOR fields and filesystem paths rejected; query cannot select another user',async f=>{
 for(const field of ['id','userId','path','filename','mime'])assert.equal((await f.request('employee','/api/me/avatar','POST',{revision:0,image,[field]:'../manager'})).status,400);
 assert.equal((await f.request('employee','/api/me/avatar?id=manager','POST',{revision:0,image})).status,200);
 assert.equal((await f.request('manager','/api/me/avatar')).body.image,null);
 assert.equal((await f.request('employee','/api/admin/users/manager/avatar','POST',{revision:0,image})).status,404);
});
scenario('stale version conflicts and delete cannot reset upload quota',async f=>{
 for(let revision=0;revision<5;revision++)assert.equal((await f.request('employee','/api/me/avatar','POST',{revision,image})).status,200);
 assert.equal((await f.request('employee','/api/me/avatar','POST',{revision:0,image})).status,409);
 assert.equal((await f.request('employee','/api/me/avatar','DELETE',{revision:5})).status,200);
 assert.equal((await f.request('employee','/api/me/avatar','POST',{revision:6,image})).status,429);
});
scenario('storage or audit failure rolls back replacement',async f=>{
 await f.request('employee','/api/me/avatar','POST',{revision:0,image});
 const original=f.store.run;
 f.store.run=(sql,...args)=>{if(sql.includes('INSERT INTO employee_avatars'))throw Error('fixture storage outage');return original(sql,...args);};
 assert.equal((await f.request('employee','/api/me/avatar','DELETE',{revision:1})).status,503);
 f.store.run=original;
 const event=f.store.event;f.store.event=(req,status,reason,...args)=>{if(reason==='AVATAR_DELETED')throw Error('fixture audit outage');return event(req,status,reason,...args);};
 assert.equal((await f.request('employee','/api/me/avatar','DELETE',{revision:1})).status,503);
 assert.equal(f.store.one('SELECT revision FROM employee_avatars').revision,1);
});
test('missing avatar migration fails closed without changing schema',async()=>{const f=await fixture();try{assert.equal((await f.request('employee','/api/me/avatar')).status,503);}finally{await f.close();}});
scenario('avatar refuses non-isolated database metadata without opening its path',async f=>{
 const one=f.store.one;
 f.store.one=(sql,...args)=>sql.includes('pragma_database_list')?{file:'D:/ZeroTrust/backend/data/live.sqlite'}:one(sql,...args);
 const result=await f.request('employee','/api/me/avatar','POST',{revision:0,image});
 assert.equal(result.status,503);assert.equal(result.body.code,'AVATAR_STORAGE_NOT_ISOLATED');
 assert.equal(one('SELECT COUNT(*) AS n FROM employee_avatars').n,0);
});
scenario('oversized JSON and unknown users cannot upload',async f=>{
 assert.equal((await f.request('employee','/api/me/avatar','POST',{revision:0,image:'A'.repeat(370000)})).status,413);
 assert.equal((await f.request('unregistered','/api/me/avatar','POST',{revision:0,image})).status,403);
});

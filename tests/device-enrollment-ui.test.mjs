import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {captureScan,scanInTab,clearScan,mobileOrigin,qrFor,inspectScan,linkPhone,readLinkState,deviceMessage,sessionIdentity,states} from '../web-unified/src/device-enrollment.mjs';
import {deviceKeyStore} from '../web-unified/src/device-key-store.mjs';
import {navigation,resolveRoute,safeReturnRoute} from '../web-unified/src/routes.mjs';
import {createAuthController,rememberSection,takeSection} from '../shared/auth-controller.mjs';
const origin='https://device.example.test',ref='A'.repeat(43),nonce='B'.repeat(42)+'A';
const previousStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
before(()=>{const values=new Map();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}});});
after(()=>{if(previousStorage)Object.defineProperty(globalThis,'localStorage',previousStorage);else delete globalThis.localStorage;});
const settings={publicOrigin:origin,currentOrigin:origin,identityUrl:'https://iam.example.test',apiUrl:'/api'};
function tab(hash='#r='+ref){
 const data=new Map(),win={location:{pathname:'/enroll',origin,search:'',hash},
   sessionStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}};
 win.history={replaceState:(_s,_title,url)=>{const u=new URL(url,origin);Object.assign(win.location,{pathname:u.pathname,hash:u.hash,search:u.search});}};
 return win;
}
for(const role of ['admin','manager','employee','auditor'])test('personal registry and hidden enrollment route for '+role,()=>{
 assert.ok(navigation(role).some(x=>x.id==='work/devices'));
 assert.ok(resolveRoute('#/work/enroll',role).allowed);
 assert.ok(!navigation(role).some(x=>x.id==='work/enroll'));
 assert.equal(resolveRoute('#/work/devices','unknown').allowed,false);
 assert.deepEqual(Object.values(states),['PENDING','LINKED','REVOKED']);
});
test('phone gate requires coordinated trusted HTTPS endpoints and exact configured origin',()=>{
 assert.equal(mobileOrigin(settings),origin);
 for(const invalid of ['', 'http://device.example.test','https://127.0.1.1','https://[::1]','https://localhost','https://app.localhost','https://0.0.0.0','https://user@site.test','https://site.test/?x','https://site.test/#x','https://site.test/path']){
   assert.equal(mobileOrigin({...settings,publicOrigin:invalid,currentOrigin:invalid}),null);
 }
 for(const diff of [{identityUrl:'http://localhost:18080'},{apiUrl:'http://localhost:13001'},{currentOrigin:'https://other.example.test'}])
   assert.equal(mobileOrigin({...settings,...diff}),null);
});
test('scan is scrubbed before mocked Keycloak check-sso/login and restored using only the approved route',async()=>{
 const win=tab();assert.ok(captureScan(win,origin,1000));
 assert.equal(win.location.hash,'');assert.equal(win.location.pathname,'/');
 const storage=win.sessionStorage,redirectUri=origin+'/';let initialized=false,login=false;
 rememberSection(storage,'nhip-return-section-A',win.location.hash,safeReturnRoute);
 const controller=createAuthController({redirectUri,checkIdentity:async()=>{},probe:async()=>({role:'employee'}),keycloak:{
   init:async opts=>{initialized=true;assert.equal(opts.pkceMethod,'S256');assert.equal(win.location.hash,'');return false;},
   login:async opts=>{login=true;assert.deepEqual(opts,{redirectUri});},
 }});
 await controller.start();await controller.login();controller.dispose();
 assert.ok(initialized&&login);
 // Simulate the new document opened at the already registered callback.
 const afterLogin=createAuthController({redirectUri,app:'A',probe:async()=>({role:'employee'}),
   keycloak:{authenticated:true,init:async()=>true},
   notify:state=>{if(state.status==='ready')win.history.replaceState(null,'','/'+takeSection(storage,'nhip-return-section-A',safeReturnRoute));}});
 await afterLogin.start();assert.equal(afterLogin.state.status,'ready');afterLogin.dispose();
 assert.equal(win.location.hash,'#/work/enroll');
 assert.equal(scanInTab(storage,1001).reference,ref);
 assert.equal(scanInTab(storage,181000),null);
});
test('invalid, conflicting and unconfigured scans discard a previous scan; callback is untouched',()=>{
 for(const [hash,search,allowed] of [['#r='+ref+'&x=1','',origin],['#r='+ref,'?r=x',origin],['#r='+ref,'',null]]){
   const win=tab();captureScan(win,origin,1);
   Object.assign(win.location,{pathname:'/enroll',hash,search});captureScan(win,allowed,2);
   assert.equal(scanInTab(win.sessionStorage,3),null);assert.equal(win.location.search,'');
 }
 const win=tab('#state=opaque');win.location.pathname='/';assert.equal(captureScan(win,origin,2),null);assert.equal(win.location.hash,'#state=opaque');
 const blocked=tab();Object.defineProperty(blocked,'sessionStorage',{get(){throw Error();}});assert.equal(captureScan(blocked,origin,2),'unavailable');assert.equal(blocked.location.hash,'');
});
test('QR renders locally as a reproducible module matrix and rejects a substituted path or expired response',()=>{
 const result={deviceId:'d',expiresAt:180000,reference:ref,enrollmentPath:'/enroll#r='+ref};
 const qr=qrFor(result,origin,'d',1);
 assert.deepEqual(Object.keys(qr).sort(),['deviceId','expiresAt','modules']);
 assert.ok(qr.modules.every(row=>row.length===qr.modules.length&&row.every(v=>typeof v==='boolean')));
 const digest=createHash('sha256').update(qr.modules.map(r=>r.map(Number).join('')).join('\n')).digest('hex');
 // From the unmodified qrcode-terminal 0.12.0 byte-mode encoder, ECC M.
 assert.equal(digest,'9d8e9baa18fa8b1291d9b0a108ba30deaf8cf2532b7147bae2c36a10106cb6f7');
 for(const diff of [{enrollmentPath:'https://unrelated.test'},{expiresAt:1},{deviceId:'x'},{reference:'invalid'}])
   assert.throws(()=>qrFor({...result,...diff},origin,'d',1));
});
function fakeIDB({abort=false}={}){
 const rows=new Map();
 return {rows,open(){
   const request={};queueMicrotask(()=>{
     request.result={close(){},transaction(){
       const tx={objectStore(){function start(op,key,value){
         const r={};queueMicrotask(()=>{if(abort){tx.onabort();return;}
           if(op==='get')r.result=structuredClone(rows.get(key));
           else if(op==='delete')rows.delete(key);
           else if(op==='add'&&rows.has(key)){tx.onabort();return;}
           else rows.set(key,structuredClone(value));
           tx.oncomplete();
         });return r;
       }return {add:r=>start('add',r.id,r),put:r=>start('put',r.id,r),get:id=>start('get',id),delete:id=>start('delete',id)};}};
       return tx;
     }};request.onsuccess();
   });return request;
 }};
}
function fixture(){
 const db=fakeIDB(),keys=deviceKeyStore(db),time=1000;
 const f={db,keys,owner:'owner',session:'session',current:()=>f.session,now:()=>time,
   scan:{reference:ref,deadline:181000},info:{deviceId:'d',label:'Phone',expiresAt:181000},calls:[]};
 f.api=async(path,method,body)=>{
   const action=path.split('/').pop();f.calls.push(action);assert.equal(method,'POST');assert.equal(body.reference,ref);
   if(action==='inspect')return f.info;
   if(action==='challenge'){assert.equal(body.publicKey.d,undefined);f.publicKey=body.publicKey;return {challenge:nonce,expiresAt:61000,deviceId:'d'};}
   assert.equal(action,'complete');
   const pk=await webcrypto.subtle.importKey('jwk',f.publicKey,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
   assert.ok(await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},pk,Buffer.from(body.signature,'base64url'),Buffer.from('ZeroTrust/device-enrollment/v1:'+nonce)));
   return {deviceId:'d',deviceStatus:'linked',credentialId:'key'};
 };
 return f;
}
test('real Web Crypto signs with the non-extractable key read back from the simulated IndexedDB transaction',async()=>{
 const f=fixture();assert.equal((await inspectScan(f)).label,'Phone');assert.equal((await linkPhone(f)).credentialId,'key');
 const [saved]=f.db.rows.values();assert.equal(saved.credentialId,'key');assert.equal(saved.owner,'owner');
 assert.equal(saved.privateKey.extractable,false);await assert.rejects(()=>webcrypto.subtle.exportKey('jwk',saved.privateKey));
 assert.deepEqual(f.calls,['inspect','challenge','complete']);
});
test('storage abort or missing key fails before the challenge',async()=>{
 for(const keys of [deviceKeyStore(null),deviceKeyStore(fakeIDB({abort:true})),{add:async()=>{},get:async()=>null,remove:async()=>{}}]){
   const f=fixture();await assert.rejects(()=>linkPhone({...f,keys}),{code:'DEVICE_KEY_STORAGE'});assert.deepEqual(f.calls,[]);
 }
});
test('changed session, expired challenge or different device stops before completion',async()=>{
 for(const issue of ['session','expired','wrong device']){
   const f=fixture(),api=f.api;let current='session';f.current=()=>current;
   f.api=async(...args)=>{const reply=await api(...args);if(issue==='session')current='other';
     if(issue==='expired')reply.expiresAt=999;if(issue==='wrong device')reply.deviceId='other';return reply;};
   await assert.rejects(()=>linkPhone(f));assert.deepEqual(f.calls,['challenge']);assert.equal(f.db.rows.size,0);
 }
 assert.equal(sessionIdentity({sub:'s',iss:origin}),null);
});
test('lost completion response preserves its own key and never repeats complete',async()=>{
 const f=fixture(),api=f.api;f.api=async(...args)=>{const result=await api(...args);if(result.credentialId)throw Error('synthetic outage');return result;};
 await assert.rejects(()=>linkPhone(f),{code:'DEVICE_OUTCOME_UNKNOWN'});assert.equal(f.db.rows.size,1);
 assert.equal([...f.db.rows.values()][0].credentialId,null);assert.deepEqual(f.calls,['challenge','complete']);
});
test('ambiguous submission is reconciled only by an owner-scoped GET and an exact device match',async()=>{
 const paths=[];
 const result=await readLinkState(async path=>{paths.push(path);return {device:{id:'device',status:'linked'}};},'device');
 assert.equal(result,'LINKED');assert.deepEqual(paths,['/api/me/devices/device']);
 assert.equal(await readLinkState(async()=>({device:{id:'other',status:'linked'}}),'device'),null);
 await assert.rejects(()=>readLinkState(async()=>{throw Error('denied');},'device'));
});
test('untrusted error text never reaches device UI; cleanup only removes the matching scan',()=>{
 assert.ok(!deviceMessage({message:ref}).includes(ref));
 const win=tab();captureScan(win,origin,1);clearScan(win.sessionStorage,nonce);
 assert.ok(scanInTab(win.sessionStorage,2));clearScan(win.sessionStorage,ref);assert.equal(scanInTab(win.sessionStorage,2),null);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {relatedAccount,verifiedIncidentAccount} from '../web-unified/src/security-data.mjs';
import {navigation,resolveRoute,safeReturnRoute,notificationRoute,readNotification} from '../web-unified/src/routes.mjs';
import {rememberSection,takeSection} from '../shared/auth-controller.mjs';
import {identityInstance} from '../shared/identity-instance.mjs';
import origin from '../backend/unified-origin.js';
import {createRequire} from 'node:module';
import {dependencyAliases,modules} from '../web-unified/dependencies.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

test('production and fixture aliases resolve one React dispatcher and renderer',()=>{
 const require=createRequire(import.meta.url);
 assert.equal(require(dependencyAliases.react),require(path.join(modules,'react')));
 assert.equal(require.resolve(dependencyAliases['react-dom']+'/client'),require.resolve(path.join(modules,'react-dom/client')));
 assert.equal(require.resolve(dependencyAliases.react+'/jsx-runtime'),require.resolve(path.join(modules,'react/jsx-runtime')));
 assert.equal(require.resolve(dependencyAliases['keycloak-js']),require.resolve(path.join(modules,'keycloak-js/lib/keycloak.js')));
});

test('production source graph has no legacy application imports and one identity entrypoint',()=>{
 const root=fileURLToPath(new URL('../',import.meta.url)),seen=new Set();
 function visit(file){
  if(seen.has(file))return;seen.add(file);
  assert.ok(!/[\\/]web-[ab][\\/]src[\\/]/.test(file),file);
  const source=fs.readFileSync(file,'utf8');
  for(const match of source.matchAll(/(?:from\s*|import\s*(?:\(\s*)?|@import\s*)['"](\.[^'"]+)['"]/g)){
   let target=path.resolve(path.dirname(file),match[1]);
   if(!path.extname(target))target=['.jsx','.js','.mjs'].map(ext=>target+ext).find(fs.existsSync);
   assert.ok(target&&fs.existsSync(target),'Missing dependency: '+match[1]);visit(target);
  }
 }
 visit(path.join(root,'web-unified/src/main.jsx'));
 assert.equal([...seen].filter(file=>file.endsWith(path.sep+'keycloak.js')).length,1);
 assert.equal([...seen].filter(file=>file.endsWith(path.sep+'auth.jsx')).length,1);
 assert.ok(seen.has(path.join(root,'web-unified/src/Security.jsx')));
 assert.ok(seen.has(path.join(root,'web-unified/src/Workspace.jsx')));
});

test('unknown identities and non-admin direct administration routes stay denied',()=>{
 for(const role of [undefined,null,'unknown']){
  assert.deepEqual(navigation(role),[]);
  for(const route of ['work/overview','work/attendance','work/users','security/events','security/accounts'])assert.equal(resolveRoute('#/'+route,role).allowed,false);
 }
 for(const role of ['employee','manager','auditor'])for(const route of ['work/users','security/accounts','security/access-approvals'])assert.equal(resolveRoute('#/'+route,role).allowed,false);
});
for(const role of ['admin','auditor','employee','manager'])test('lifecycle notification and direct return respect current role: '+role,async()=>{
 const allowed=['admin','auditor'].includes(role);
 for(const area of ['work','security']){
   const log=[];
   const api=async(path,method='GET')=>{log.push([path,method]);return {role};};
   const run=()=>readNotification(api,{id:'note1',section:'governance'},area,route=>log.push(route));
   if(allowed){await run();assert.deepEqual(log,[['/api/profile','GET'],['/api/notifications/note1/read','PATCH'],'security/governance']);}
   else {await assert.rejects(run);assert.deepEqual(log,[['/api/profile','GET']]);}
 }
 assert.equal(resolveRoute('#/security/governance',role).allowed,allowed);
 assert.equal(safeReturnRoute('#/security/governance'),true);
});
test('expired sessions, invalid destinations and failed notification writes do not navigate',async()=>{
 const calls=[];
 const navigate=()=>assert.fail('unexpected navigation');
 await assert.rejects(()=>readNotification(async path=>{calls.push(path);throw Error('401');},{id:'n',section:'governance'},'work',navigate));
 const api=async path=>{calls.push(path);return {role:'admin'};};
 for(const section of ['unknown','//outside','security/governance',null]){
   await assert.rejects(()=>readNotification(api,{id:'n',section},'work',navigate));
 }
 assert.ok(calls.every(path=>path==='/api/profile'));
 await assert.rejects(()=>readNotification(async path=>{if(path==='/api/profile')return {role:'admin'};throw Error('403');},{id:'n',section:'governance'},'work',navigate));
});
test('all 29 historical Web A/B pages retain their four-role route and refresh permissions',()=>{
 const snapshot=JSON.parse(fs.readFileSync(new URL('../docs/interaction-inventory-phase5b.json',import.meta.url),'utf8'));
 assert.equal(snapshot.pages.length,29);
 let allowed=0,denied=0;
 for(const page of snapshot.pages){
   const [source,section]=page.id.split(':');
   const route=source==='A'?'work/'+section:'security/'+section;
   for(const role of ['employee','manager','admin','auditor']){
     const resolved=resolveRoute('#/'+route,role);
     assert.equal(resolved.allowed,page.roles.includes(role),page.id+' '+role);
     if(resolved.allowed){allowed++;assert.ok(safeReturnRoute('#/'+resolved.route));}else denied++;
   }
 }
 assert.deepEqual([allowed,denied],[69,47]);
});
test('ordinary notification destinations preserve work and security behavior',()=>{
 for(const [area,section,role,expected] of [
   ['work','alerts','admin','security/overview'],['work','requests','employee','work/requests'],
   ['security','alerts','auditor','security/alerts'],['security','access','auditor','work/access'],
   ['security','approvals','admin','security/access-approvals'],['security','team','auditor',null]
 ])assert.equal(notificationRoute(area,section,role),expected);
});
test('incident account shortcut requires administrator, explicit subject and fresh authorized account',async()=>{
 const user={id:'owner',username:'lookalike',role:'employee',governanceState:'active'};
 const users=[user],admin={role:'admin',id:'operator'};
 for(const role of ['employee','manager','auditor']){
   await assert.rejects(()=>verifiedIncidentAccount(()=>assert.fail('unexpected API read'),{id:'operator',role},user.id,users));
   assert.equal(relatedAccount({role},user.id,users),null);
 }
 for(const id of [admin.id,null,'lookalike','missing'])assert.equal(relatedAccount(admin,id,users),null);
 for(const local of [{...user,role:'admin'},{...user,governanceState:'hold'},{...user,id:'another'},null]){
   await assert.rejects(()=>verifiedIncidentAccount(async()=>({local}),admin,user.id,users));
 }
 await assert.rejects(()=>verifiedIncidentAccount(async()=>{throw Error('403');},admin,user.id,users));
 const result=await verifiedIncidentAccount(async path=>{assert.equal(path,'/api/admin/users/owner/reconciliation');return {local:{...user,name:'current field'}};},admin,user.id,users);
 assert.equal(result.name,'current field');
});
test('one identity adapter per issuer/client, no parallel authentication on area switch',()=>{
 let count=0;class Fake{constructor(){count++;}}
 const config={url:'http://fixture',realm:'test',clientId:'employee-portal'};
 assert.equal(identityInstance(Fake,config),identityInstance(Fake,{...config}));assert.equal(count,1);
 assert.notEqual(identityInstance(Fake,config),identityInstance(Fake,{...config,realm:'other'}));
});
for(const role of ['employee','manager','admin','auditor'])test(`${role}: role navigation and direct route gates`,()=>{
 assert.ok(resolveRoute('#/work/profile',role).allowed);
 assert.equal(resolveRoute('#/work/team',role).allowed,['manager','admin'].includes(role));
 assert.equal(resolveRoute('#/work/users',role).allowed,role==='admin');
 assert.equal(resolveRoute('#/security/detection',role).allowed,['admin','auditor'].includes(role));
 assert.equal(resolveRoute('#/security/accounts',role).allowed,role==='admin');
 for(const item of navigation(role))assert.ok(resolveRoute('#/'+item.id,role).allowed);
});
test('incident links retain valid SQLite and central IDs, reject injected/unknown routes',()=>{
 for(const role of ['admin','auditor']){
  assert.ok(resolveRoute('#/security/incident/sqlite/fixture-123',role).allowed);
  assert.ok(resolveRoute('#/security/incident/audit/'+'a'.repeat(64),role).allowed);
 }
 for(const route of ['security/incident/audit/invalid','security/incident/sqlite/%2Fadmin','security/unknown','//evil.test'])assert.equal(resolveRoute('#/'+route,'admin').allowed,false);
 assert.equal(resolveRoute('#/security/incident/sqlite/test','employee').allowed,false);
 assert.equal(navigation('unknown').length,0);
});
test('unified CORS is opt-in, exact copy-dev issuer and origin only',()=>{
 assert.deepEqual(origin.unifiedOrigin({}),[]);
 assert.deepEqual(origin.unifiedOrigin({KEYCLOAK_ISSUER:'http://localhost:18080/realms/company-iam-copy-dev',UNIFIED_FRONTEND_ORIGIN:'http://localhost:15175'}),['http://localhost:15175']);
 for(const value of ['*','http://localhost:5173','https://attacker.test'])assert.throws(()=>origin.unifiedOrigin({UNIFIED_FRONTEND_ORIGIN:value}));
 assert.throws(()=>origin.unifiedOrigin({KEYCLOAK_ISSUER:'http://localhost:8080/realms/company-iam',UNIFIED_FRONTEND_ORIGIN:'http://localhost:15175'}));
});

test('production deployment admits only Unified origin and employee-portal client',()=>{
 const env={KEYCLOAK_ISSUER:'http://localhost:18080/realms/company-iam-copy-dev',UNIFIED_FRONTEND_ORIGIN:'http://localhost:15175',FRONTEND_ORIGIN:'http://localhost:15175',API_AUDIENCE:'employee-api'};
 assert.deepEqual(origin.unifiedDeployment(env),{origins:['http://localhost:15175'],clients:{'employee-portal':'employee-api'}});
 for(const patch of [{UNIFIED_FRONTEND_ORIGIN:''},{FRONTEND_ORIGIN:'http://localhost:15173'},{SECURITY_FRONTEND_ORIGIN:'http://localhost:15174'},{API_AUDIENCE:'security-api'}])assert.throws(()=>origin.unifiedDeployment({...env,...patch}));
});
test('unified return route survives login without storing OAuth fragments',()=>{
 const data=new Map(),storage={setItem:(k,v)=>data.set(k,v),getItem:k=>data.get(k),removeItem:k=>data.delete(k)};
 const hash='#/security/incident/audit/'+'a'.repeat(64);
 rememberSection(storage,'return',hash,safeReturnRoute);assert.equal(takeSection(storage,'return',safeReturnRoute),hash);
 for(const bad of ['#access_token=secret','#/work/profile?code=secret','https://evil.test','#/security/incident/sqlite/%2Fsecret']){
  rememberSection(storage,'return',bad,safeReturnRoute);assert.equal(data.size,0);
 }
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {profileBody,profileError,profileProblem,saveProfile} from '../shared/employee-profile.mjs';
import {avatarPreview} from '../shared/avatar.mjs';
import fixture from './fixtures/avatar-png.cjs';
test('client rejects invalid dates, phones and controls while preserving optional empty fields',()=>{
 const now=new Date('2026-11-20');
 assert.equal(profileProblem({},false,now),'');
 for(const form of [{birthDate:'2026-02-30'},{birthDate:'2999-01-01'},{phone:'abc'},{address:'x'.repeat(301)},{preferredName:'a\u0000b'}])assert.ok(profileProblem(form,false,now));
});
test('avatar preview validates bytes and dimensions, ignoring misleading filenames/MIME',async()=>{
 const bytes=fixture.png();
 const file={name:'../arbitrary.svg',type:'image/svg+xml',size:bytes.length,arrayBuffer:async()=>Uint8Array.from(bytes).buffer};
 assert.ok((await avatarPreview(file)).startsWith('data:image/png;base64,'));
 for(const bytes of [Buffer.from('<svg/>'),fixture.png({width:513}),Buffer.alloc(262145)])
  await assert.rejects(avatarPreview({size:bytes.length,arrayBuffer:async()=>Uint8Array.from(bytes).buffer}));
});
test('self form cannot send administrative or identity fields',()=>{
 const form={name:'fake',role:'admin',department:'other',jobTitle:'CEO',phone:' 12345678 ',version:'revision'};
 const body=profileBody(form);assert.equal(body.phone,'12345678');
 for(const key of ['name','role','department','jobTitle'])assert.ok(!(key in body));
 assert.equal(profileBody(form,true).jobTitle,'CEO');
});
test('failed saves retain form including version and never retry a mutation',async()=>{
 for(const status of [401,403,409,503]){
  const form={phone:'12345678',version:'old'},before=structuredClone(form);let calls=0;
  await assert.rejects(saveProfile(async()=>{calls++;throw Object.assign(Error('fixture'),{status});},'/api/me/profile',form));
  assert.deepEqual(form,before);assert.equal(calls,1);assert.ok(profileError({status}).length>10);
 }
});
test('successful save uses returned server version',async()=>{
 const saved=await saveProfile(async(path,method,body)=>{assert.equal(method,'PATCH');assert.equal(body.version,'old');return {profile:{version:'new'}};},'/api/me/profile',{version:'old'});
 assert.equal(saved.version,'new');
});

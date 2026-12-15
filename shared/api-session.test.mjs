import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from './api.mjs';
import {monitorSession} from './sso.js';

test('a transient business API failure does not revoke the authenticated workspace shell',async t=>{
  const previousFetch=globalThis.fetch,previousWindow=globalThis.window,events=[];
  globalThis.window={dispatchEvent:event=>events.push(event.detail)};
  const keycloak={authenticated:true,token:'fixture-only',updateToken:async()=>false};
  globalThis.fetch=async()=>{throw Error('fixture network interruption');};
  t.after(()=>{globalThis.fetch=previousFetch;globalThis.window=previousWindow;});
  const api=createApi(keycloak);
  await assert.rejects(api('/api/me/avatar'),{code:'BACKEND_UNAVAILABLE'});
  assert.deepEqual(events,[]);
});

test('a business API 503 remains local to that operation',async t=>{
  const previousFetch=globalThis.fetch,previousWindow=globalThis.window,events=[];
  globalThis.window={dispatchEvent:event=>events.push(event.detail)};
  const keycloak={authenticated:true,token:'fixture-only',updateToken:async()=>false};
  globalThis.fetch=async()=>({ok:false,status:503,headers:{get:()=>null},json:async()=>({code:'IDENTITY_UNAVAILABLE',message:'fixture'})});
  t.after(()=>{globalThis.fetch=previousFetch;globalThis.window=previousWindow;});
  await assert.rejects(createApi(keycloak)('/api/me/avatar'),{code:'IDENTITY_UNAVAILABLE'});
  assert.deepEqual(events,[]);
});

test('session monitor tolerates one transient check failure and recovers on success',async t=>{
  const previousFetch=globalThis.fetch,previousWindow=globalThis.window,previousDocument=globalThis.document;
  const events=[],listeners=new Map();let calls=0,stop;
  globalThis.window={dispatchEvent:event=>events.push(event.detail),addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
  globalThis.document={visibilityState:'visible',addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
  globalThis.fetch=async()=>{calls++;if(calls===1)throw Error('fixture interruption');return {ok:true,status:200};};
  const keycloak={authenticated:true,token:'fixture-only',updateToken:async()=>false,clearToken(){throw Error('unexpected token clear');}};
  t.after(()=>{stop?.();globalThis.fetch=previousFetch;globalThis.window=previousWindow;globalThis.document=previousDocument;});
  stop=monitorSession({keycloak,apiUrl:'http://fixture',interval:60000});
  await listeners.get('focus')();
  assert.deepEqual(events,[]);
  await listeners.get('focus')();
  assert.deepEqual(events,[{state:'available'}]);
});

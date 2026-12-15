import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from './api.mjs';
test('security toast receives only safe metadata, never sensitive response or request data',async t=>{
 const originalFetch=globalThis.fetch,originalDispatch=globalThis.dispatchEvent,events=[];
 globalThis.dispatchEvent=e=>events.push(e);
 globalThis.fetch=async()=>({ok:false,status:403,headers:{get:()=>null},json:async()=>({code:'INSUFFICIENT_ROLE',message:'private response content',requestId:'00000000-0000-0000-0000-000000000000',secret:'never-publish'})});
 t.after(()=>{globalThis.fetch=originalFetch;globalThis.dispatchEvent=originalDispatch;});
 const api=createApi({authenticated:true,token:'synthetic-token',updateToken:async()=>false});
 await assert.rejects(api('/api/example?private=value','POST',{sensitive:'request-data'}));
 assert.equal(events.length,1);assert.equal(events[0].type,'iam:api-error');
 assert.deepEqual(events[0].detail,{status:403,code:'INSUFFICIENT_ROLE',requestId:'00000000-0000-0000-0000-000000000000'});
 events.length=0;await assert.rejects(api('/api/security/live-alerts'));assert.equal(events.length,0);
});

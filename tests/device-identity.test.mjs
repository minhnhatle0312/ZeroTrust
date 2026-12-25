import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {secureDeviceId,appIdentity,currentPosition,bestPosition} from '../web-unified/src/device-identity.mjs';
import {deviceMessage} from '../web-unified/src/device-enrollment.mjs';
test('GPS refinement waits for a better fix and stops its watch',async()=>{
  let deliver,stopped=0;
  const pending=new Promise((ok,no)=>bestPosition({watchPosition(cb){deliver=cb;return 7;},clearWatch(id){assert.equal(id,7);stopped++;}},ok,no,{waitMs:100,now:()=>1000}));
  deliver({coords:{accuracy:500},timestamp:1000});
  deliver({coords:{accuracy:5},timestamp:1000});
  assert.equal((await pending).coords.accuracy,5);assert.equal(stopped,1);
});
test('GPS deadline returns best available fix without pretending precision',async()=>{
  let stopped=0;
  const result=await new Promise((ok,no)=>bestPosition({watchPosition(cb){cb({coords:{accuracy:250},timestamp:1000});return 1;},clearWatch(){stopped++;}},ok,no,{waitMs:5,now:()=>1000}));
  assert.equal(result.coords.accuracy,250);assert.equal(stopped,1);
});
test('location distinguishes denied permission, timeout and unavailable GPS',async()=>{
  for(const [code,expected] of [[1,'LOCATION_DENIED'],[2,'LOCATION_UNAVAILABLE'],[3,'LOCATION_TIMEOUT']]){
    await assert.rejects(()=>currentPosition({getCurrentPosition:(_ok,error)=>error({code})}),{code:expected});
  }
  const p=await currentPosition({getCurrentPosition:ok=>ok({coords:{latitude:1,longitude:2,accuracy:3},timestamp:123.4})});
  assert.deepEqual(p,{latitude:1,longitude:2,accuracy:3,timestamp:123});
});

test('UUID fallback uses cryptographic random bytes and RFC version/variant',()=>{
  const crypto={getRandomValues:bytes=>webcrypto.getRandomValues(bytes)};
  const ids=Array.from({length:50},()=>secureDeviceId(crypto));
  assert.equal(new Set(ids).size,50);
  for(const id of ids)assert.match(id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.throws(()=>secureDeviceId({}),{code:'DEVICE_SECURE_CONTEXT_REQUIRED'});
});
test('web identity persists, repairs malformed UUID and reports blocked storage',async()=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  let value='-'.repeat(36);
  try{
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>value,setItem:(_key,id)=>{value=id;}}});
    const first=await appIdentity();
    assert.equal(first.appIdKind,'web_installation');
    assert.equal((await appIdentity()).appId,first.appId);
    assert.notEqual(first.appId,'-'.repeat(36));
    Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('private details');}});
    await assert.rejects(()=>appIdentity(),{code:'DEVICE_IDENTITY_STORAGE'});
  }finally{if(original)Object.defineProperty(globalThis,'localStorage',original);else delete globalThis.localStorage;}
});
test('device feedback shows safe correlation identifiers without raw error content',()=>{
  const requestId='11111111-2222-4333-8444-555555555555';
  const message=deviceMessage({code:'INVALID_DEVICE_FIELDS',requestId,message:'secret-payload'});
  assert.ok(message.includes('INVALID_DEVICE_FIELDS'));
  assert.ok(message.includes(requestId));
  assert.ok(!message.includes('secret-payload'));
  const unsafe=deviceMessage({code:'<script>secret</script>',requestId:'secret',message:'secret'});
  assert.ok(!unsafe.includes('secret'));
});

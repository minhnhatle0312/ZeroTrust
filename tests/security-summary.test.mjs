import test from 'node:test'
import assert from 'node:assert/strict'
import {summarize} from '../web-unified/src/security-summary.mjs'

test('empty sources are independent',()=>{
  assert.deepEqual(summarize([],[],20),{decisions:[0,0,0],levels:[0,0,0,0,0],total:0})
})
test('unknown categories never turn into successful requests or low risk',()=>{
  const result=summarize(['ALLOW','DENY',null].map(decision=>({decision})),
    ['critical','high','medium','low','unknown'].map(severity=>({severity})),20)
  assert.deepEqual(result,{decisions:[1,1,1],levels:[1,1,1,1,1],total:3})
})
test('limit each ordered source before aggregation',()=>{
  const items=Array.from({length:101},(_,i)=>({decision:i<20?'DENY':'ALLOW',severity:i<50?'high':'medium'}))
  for(const limit of [20,50,100]){
    const result=summarize(items,items,limit)
    assert.deepEqual(result.decisions,[limit-20,20,0])
    assert.equal(result.levels[1],Math.min(limit,50))
    assert.equal(result.total,limit)
  }
})

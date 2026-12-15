import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureAttendanceScan,readAttendanceScan,clearAttendanceScan,scanOutcome} from './attendance-scan.mjs';
const token='a'.repeat(43);
test('manual review reports source accuracy and actionable reasons, ignoring unknown text',()=>{
 const result=scanOutcome({outcome:'MANUAL_REVIEW',reviewReasons:['PROXIMITY_UNCERTAIN','secret'],locationDiagnostics:{issuerAccuracyMeters:500,scannerAccuracyMeters:5,distanceMeters:0}});
 assert.ok(result.message.includes('500 m'));assert.ok(result.message.includes('Sai số vị trí'));assert.ok(!result.message.includes('secret'));
 assert.equal(result.state,'review');
});
test('manual review and ambiguous replies never claim recorded attendance',()=>{
 assert.equal(scanOutcome({outcome:'MANUAL_REVIEW',requestId:'fixture'}).state,'review');
 assert.equal(scanOutcome({}).state,'error');
 assert.equal(scanOutcome({record:{id:'fixture'}}).state,'done');
});
function fixture(path='/attendance-scan',hash='#q='+token,search=''){
  const values=new Map();
  const sessionStorage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const win={sessionStorage,location:{pathname:path,hash,search},history:{replaceState(_a,_b,url){win.location={pathname:url,hash:'',search:''};}}};
  return win;
}
test('QR survives root OIDC callback in the same tab without leaking into URL',()=>{
  const win=fixture();const scan=captureAttendanceScan(win,1000);
  assert.equal(win.location.pathname,'/');assert.equal(win.location.hash,'');
  assert.deepEqual(captureAttendanceScan(win,2000),scan);
  clearAttendanceScan(win.sessionStorage);assert.equal(readAttendanceScan(win.sessionStorage,2000),null);
});
test('expired or invalid QR cannot be restored',()=>{
  const win=fixture();captureAttendanceScan(win,1000);
  assert.equal(readAttendanceScan(win.sessionStorage,61000),null);
  for(const [hash,search] of [['#q=bad',''],['#q='+token+'&q='+token,''],['#q='+token,'?extra=1']])
    assert.deepEqual(captureAttendanceScan(fixture('/attendance-scan',hash,search),1000),{error:true});
});
test('unavailable tab storage gives a recoverable error',()=>{
  const win=fixture();Object.defineProperty(win,'sessionStorage',{get(){throw Error('denied');}});
  assert.deepEqual(captureAttendanceScan(win,1000),{error:true});
});

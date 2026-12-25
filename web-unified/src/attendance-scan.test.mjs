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

test('legacy distance review never claims that attendance was recorded',()=>{
 const r=scanOutcome({outcome:'MANUAL_REVIEW',reviewReasons:['DEVICES_TOO_FAR']});
 assert.equal(r.state,'review');
 assert.match(r.message,/quy tắc khoảng cách cũ/);
 assert.match(r.message,/Chưa ghi giờ công/);
});
test('legacy GPS requirement stops before signing',async()=>{
 const {confirmAttendanceQr}=await import('./attendance-confirm.mjs');
 const api=async path=>path==='/api/profile'?{id:'person'}:{qr:{state:'open',action:'check-in',expires:Date.now()+60000,locationRequired:true}};
 await assert.rejects(confirmAttendanceQr({api,token,owner:'person',currentSession:()=>1}),{code:'QR_POLICY_MISMATCH'});
});

test('local rehearsal covers all 24 combinations of code, session, device and network',async()=>{
 const {simulateScan}=await import('./rehearsal.mjs');
 for(const session of [true,false])for(const primary of [true,false])
 for(const network of [true,false])for(const code of ['open','used','expired']){
  const result=simulateScan({session,primary,network,code});
  assert.equal(result.allowed,session&&primary&&code==='open');
  assert.equal(result.reason.includes('cảnh báo'),result.allowed&&network);
 }
});

test('QR uses only this account’s primary key and explains a changed browser origin',async()=>{
  const {attendanceKey}=await import('./attendance-confirm.mjs');
  const devices=['primary','secondary'].map((role,id)=>({id,label:'Phone '+id,attendance_role:role,status:'linked',credential_id:'key'+id}));
  const local=(id,owner='person')=>({deviceId:id,owner,credentialId:'key'+id,privateKey:{type:'private',extractable:false}});
  const select=(...rows)=>attendanceKey('person',devices,{list:async()=>rows});
  await assert.rejects(select(),/chưa có khóa/);
  await assert.rejects(select(local(0,'other')),/chưa có khóa/);
  await assert.rejects(select(local(1)),/đã liên kết với “Phone 1”/);
  await assert.rejects(select({...local(0),credentialId:'old'}),/chưa có khóa/);
  assert.equal((await select(local(1),local(0))).deviceId,0);
});

test('browser positioning retries with network positioning but respects a denied permission',async()=>{
 const {scanLocation}=await import('./attendance-confirm.mjs');
 const attempts=[];
 const geo={getCurrentPosition(success,error,options){
   attempts.push(options.enableHighAccuracy);
   if(options.enableHighAccuracy)error({code:3});
   else success({coords:{latitude:1,longitude:2,accuracy:13},timestamp:123});
 }};
 const sample=await scanLocation(undefined,geo);
 assert.equal(sample.accuracy,13);assert.deepEqual(attempts,[true,false]);
 let reason='',count=0;
 const denied=await scanLocation(msg=>reason=msg,{getCurrentPosition(ok,fail){count++;fail({code:1});}});
 assert.equal(denied,null);assert.equal(count,1);assert.match(reason,/bị chặn/);
});

test('Admin requests a fresh position and allows time for desktop location service',async()=>{
 const {scanLocation}=await import('./attendance-confirm.mjs');
 const options=[];
 const geo={getCurrentPosition(ok,fail,opt){
   options.push(opt);
   if(options.length===1)return fail({code:3});
   ok({coords:{latitude:10,longitude:106,accuracy:17},timestamp:Date.now()});
 }};
 const sample=await scanLocation(undefined,geo,true);
 assert.equal(sample.accuracy,17);
 assert.ok(options[0].timeout>=10000);
 assert.equal(options[1].enableHighAccuracy,false);
 assert.ok(options.every(o=>o.maximumAge===0));
});

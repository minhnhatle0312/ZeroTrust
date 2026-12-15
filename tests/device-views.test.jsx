import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DeviceRow,PhoneEnrollment} from '../web-unified/src/Devices.jsx';
import AttendanceLocation from '../web-unified/src/AttendanceLocation.jsx';
test('attendance consent starts unchecked and shows the signed manual receipt without claiming a clock-in',()=>{
  const html=renderToStaticMarkup(<AttendanceLocation checked={false} onChange={()=>{}} review={{action:'check-in',receipt:'fixture-receipt'}}/>);
  assert.match(html,/type="checkbox"/);assert.doesNotMatch(html,/checked=""/);
  assert.match(html,/xác minh thủ công/);assert.match(html,/fixture-receipt/);
});
const device={id:'fixture',label:'Téléphone <fixture>',created_at:'2026-11-22T01:00:00Z',platform:'ios'};
function row(status,options={}){
 return renderToStaticMarkup(<DeviceRow d={{...device,status,credential_id:status==='linked'?'synthetic-key':null}} canIssue {...options}/>);
}
test('pending card shows escaped label, platform, date, QR, rename and revoke',()=>{
 const page=row('pending');for(const term of ['PENDING','&lt;fixture&gt;','iOS','2026','Cấp mã QR','Đổi tên','Thu hồi thiết bị'])assert.ok(page.includes(term));
 assert.doesNotMatch(page,/TRUSTED|Thu hồi khóa/);
});
test('offline LAN configuration disables issuance without hiding ordinary management',()=>{
 const page=row('pending',{canIssue:false});
 assert.match(page,/<button[^>]*disabled=""[^>]*>Cấp mã QR/);
 assert.match(page,/Đổi tên/);
});
test('linked card has key revocation but cannot issue another QR',()=>{
 const page=row('linked');assert.match(page,/LINKED/);assert.match(page,/Thu hồi khóa/);assert.doesNotMatch(page,/Cấp mã QR|TRUSTED/);
});
test('revoked card has no action buttons or recovery path',()=>{
 const page=row('revoked');assert.match(page,/REVOKED/);assert.doesNotMatch(page,/<button|TRUSTED/);
});
test('scan page without mobile TLS configuration gives a specific status and no signing action',()=>{
 const page=renderToStaticMarkup(<PhoneEnrollment profile={{id:'owner'}} currentSession={()=>null}/>);
 assert.match(page,/NOT CONFIGURED/);assert.doesNotMatch(page,/Xác nhận liên kết/);
});

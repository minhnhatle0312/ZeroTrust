import {test} from 'node:test';
import assert from 'node:assert/strict';
import {roster} from './attendance-report.mjs';

test('report separates active, departed, missing, corrections and actual scans',()=>{
 const date='2026-11-20',past='2026-11-19',start=date+'T01:00:00Z';
 const data={from:past,to:date,today:date,members:['a','b','c'].map(id=>({id,active:1})),
 records:[{user_id:'a',day:date,check_in:start},{user_id:'b',day:date,check_in:start,check_out:date+'T02:00:00Z'}],
 sessions:[{user_id:'a',day:date,check_in:start,check_out:date+'T02:00:00Z'},{user_id:'a',day:date,check_in:date+'T03:00:00Z'}],
 scans:[{user_id:'a',day:date,time:start,reason:'CHECK_IN'}],corrections:[{user_id:'b',day:date,status:'approved'}],
 supplements:[{user_id:'c',day:past,scanned:Date.parse(start)}]};
 const rows=roster(data);
 assert.equal(rows.length,6);assert.equal(rows[0].status,'Đang có mặt');
 assert.match(rows[0].hours,/10:00:00/);assert.equal(rows[0].scanned,true);
 assert.equal(rows[1].status,'Đã ra');assert.equal(rows[1].scanned,false);
 assert.equal(rows[2].status,'Chưa chấm công');
 assert.equal(rows[5].status,'Không có công');assert.match(rows[5].evidence,/20.11.2026/);
});

test('roster navigation restricted to admin and manager',async()=>{
 const {resolveRoute}=await import('./routes.mjs');
 for(const role of ['admin','manager','employee','auditor']){
  assert.equal(resolveRoute('#/work/roster',role).allowed,['admin','manager'].includes(role));
 }
});

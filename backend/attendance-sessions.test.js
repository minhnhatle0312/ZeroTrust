const {test}=require('node:test');
const assert=require('node:assert/strict');
const {openStore}=require('./store');
const sessions=require('./attendance-sessions');

function fixture(){
 const store=openStore(':memory:');
 store.run("INSERT INTO staff(id,username,name,team,role) VALUES('employee','employee','Employee','A','employee')");
 return store;
}
const reject=(status,code,message)=>{throw Object.assign(Error(message),{status,code});};

test('session schema backfills legacy attendance and allows alternating in/out sessions',t=>{
 const store=fixture();t.after(()=>store.db.close());
 store.run(`INSERT INTO attendance(id,user_id,day,check_in,check_out,late_minutes,updated_at)
  VALUES('legacy','employee','2025-01-02','2025-01-02T08:00:00.000Z','2025-01-02T12:00:00.000Z',0,'2025-01-02T12:00:00.000Z')`);
 store.tx(()=>sessions.installSchema(store.db));
 assert.equal(sessions.forDay(store,'employee','2025-01-02').length,1);
 assert.equal(sessions.nextAction(store,'employee','2025-01-02'),'check-in');
 store.tx(()=>sessions.recordPunch(store,{userId:'employee',day:'2025-01-02',action:'check-in',
  stamp:'2025-01-02T13:00:00.000Z',lateMinutes:0,reject}));
 assert.equal(sessions.nextAction(store,'employee','2025-01-02'),'check-out');
 assert.throws(()=>store.tx(()=>sessions.recordPunch(store,{userId:'employee',day:'2025-01-02',action:'check-in',
  stamp:'2025-01-02T14:00:00.000Z',lateMinutes:0,reject})),{code:'ALREADY_CHECKED_IN'});
 store.tx(()=>sessions.recordPunch(store,{userId:'employee',day:'2025-01-02',action:'check-out',
  stamp:'2025-01-02T17:00:00.000Z',lateMinutes:0,reject}));
 assert.equal(sessions.nextAction(store,'employee','2025-01-02'),'check-in');
 assert.equal(store.one('SELECT COUNT(*) AS n FROM attendance_sessions WHERE user_id=? AND day=?','employee','2025-01-02').n,2);
 const summary=store.one('SELECT check_in,check_out FROM attendance WHERE user_id=? AND day=?','employee','2025-01-02');
 assert.deepEqual({...summary},{check_in:'2025-01-02T08:00:00.000Z',check_out:'2025-01-02T17:00:00.000Z'});
});

test('open session prevents another entry and rejects a backward server timestamp',t=>{
 const store=fixture();t.after(()=>store.db.close());
 store.tx(()=>sessions.installSchema(store.db));
 store.tx(()=>sessions.recordPunch(store,{userId:'employee',day:'2025-01-02',action:'check-in',
  stamp:'2025-01-02T09:00:00.000Z',lateMinutes:60,reject}));
 assert.equal(sessions.nextAction(store,'employee','2025-01-02'),'check-out');
 assert.throws(()=>store.tx(()=>sessions.recordPunch(store,{userId:'employee',day:'2025-01-02',action:'check-out',
  stamp:'2025-01-02T08:59:00.000Z',lateMinutes:60,reject})),{code:'CLOCK_ERROR'});
});

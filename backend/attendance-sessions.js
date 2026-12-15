const table='attendance_sessions';
const ddl=`CREATE TABLE attendance_sessions (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES staff(id), day TEXT NOT NULL CHECK(length(day)=10),
 check_in TEXT NOT NULL, check_out TEXT, late_minutes INTEGER NOT NULL DEFAULT 0 CHECK(late_minutes>=0),
 updated_at TEXT NOT NULL, CHECK(check_out IS NULL OR check_out>=check_in)
) STRICT`;

function installed(db) {
 const row=db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name=?").get(table);
 if(!row)return false;
 if(row.sql!==ddl)throw Error('ATTENDANCE_SESSIONS_SCHEMA_MISMATCH');
 const index=db.prepare("SELECT sql FROM sqlite_schema WHERE type='index' AND name='attendance_sessions_user_day'").get();
 if(index?.sql!=='CREATE INDEX attendance_sessions_user_day ON attendance_sessions(user_id,day,check_in)')throw Error('ATTENDANCE_SESSIONS_SCHEMA_MISMATCH');
 return true;
}

function installSchema(db) {
 if(!db.isTransaction)throw Error('ATTENDANCE_SESSIONS_TRANSACTION_REQUIRED');
 if(!installed(db)){
  db.exec(ddl);
  db.exec('CREATE INDEX attendance_sessions_user_day ON attendance_sessions(user_id,day,check_in)');
 }
 const attendance=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='attendance'").get();
 if(attendance)db.exec(`INSERT OR IGNORE INTO attendance_sessions(id,user_id,day,check_in,check_out,late_minutes,updated_at)
  SELECT id,user_id,day,check_in,check_out,late_minutes,updated_at FROM attendance`);
}

function forDay(store,userId,day) {
 return store.all('SELECT * FROM attendance_sessions WHERE user_id=? AND day=? ORDER BY check_in,id',userId,day);
}

function nextAction(store,userId,day) {
 return store.one('SELECT id FROM attendance_sessions WHERE user_id=? AND day=? AND check_out IS NULL ORDER BY check_in DESC,id DESC LIMIT 1',userId,day)
  ?'check-out':'check-in';
}

function syncDailySummary(store,userId,day,updatedAt) {
 const rows=forDay(store,userId,day);
 if(!rows.length)return null;
 const first=rows[0],open=rows.some(row=>row.check_out===null);
 const lastClosed=[...rows].reverse().find(row=>row.check_out!==null);
 store.run(`INSERT INTO attendance(id,user_id,day,check_in,check_out,late_minutes,updated_at) VALUES(?,?,?,?,?,?,?)
  ON CONFLICT(user_id,day) DO UPDATE SET check_in=excluded.check_in,check_out=excluded.check_out,
  late_minutes=excluded.late_minutes,updated_at=excluded.updated_at`,
  first.id,userId,day,first.check_in,open?null:lastClosed?.check_out??null,first.late_minutes,updatedAt);
 return store.one('SELECT * FROM attendance WHERE user_id=? AND day=?',userId,day);
}

function recordPunch(store,{userId,day,action,stamp,lateMinutes,reject}) {
 const expected=nextAction(store,userId,day);
 if(action!==expected)reject(409,action==='check-in'?'ALREADY_CHECKED_IN':'NO_CHECK_IN',
  action==='check-in'?'Bạn cần chấm công ra trước khi bắt đầu lượt mới.':'Bạn chưa có lượt chấm công vào đang mở.');
 if(action==='check-in'){
  store.run('INSERT INTO attendance_sessions(id,user_id,day,check_in,late_minutes,updated_at) VALUES(?,?,?,?,?,?)',
   require('node:crypto').randomUUID(),userId,day,stamp,lateMinutes,stamp);
 }else{
  const open=store.one('SELECT id,check_in FROM attendance_sessions WHERE user_id=? AND day=? AND check_out IS NULL ORDER BY check_in DESC,id DESC LIMIT 1',userId,day);
  if(!open||stamp<open.check_in)reject(409,'CLOCK_ERROR','Giờ máy chủ không hợp lệ.');
  store.run('UPDATE attendance_sessions SET check_out=?,updated_at=? WHERE id=? AND check_out IS NULL',stamp,stamp,open.id);
 }
 syncDailySummary(store,userId,day,stamp);
 return store.one('SELECT * FROM attendance_sessions WHERE user_id=? AND day=? ORDER BY check_in DESC,id DESC LIMIT 1',userId,day);
}

module.exports={installed,installSchema,forDay,nextAction,syncDailySummary,recordPunch};

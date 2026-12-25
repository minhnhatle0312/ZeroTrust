const {attendanceRange}=require('./attendance-query');

function registerAttendanceReport(app,{store,roles,send,reject,now,localDay,multiAttendance}){
  app.get('/api/team/attendance',roles('manager','admin'),(req,res)=>{
    const stamp=now(),today=localDay(stamp);
    const {from=today,to=from}=attendanceRange(req.query,reject);
    if(to>today||from>to||Date.parse(to)-Date.parse(from)>30*86400000)
      reject(400,'INVALID_DATE_RANGE','Chọn tối đa 31 ngày, không vượt quá hôm nay.');
    const scoped=!req.roles.includes('admin');
    const filter=scoped?' AND s.team=?':'',args=scoped?[req.staff.team]:[];
    const members=store.all(`SELECT s.id,s.username,s.name,s.team,s.role,
       (s.disabled=0 AND s.governance_state='active' AND (s.identity_source<>'ldap' OR s.directory_status='active')) AS active
       FROM staff s WHERE 1=1 ${filter} ORDER BY s.team,s.name,s.username`,...args);
    const range=(table,columns)=>store.all(`SELECT a.user_id,a.day,${columns}
       FROM ${table} a JOIN staff s ON s.id=a.user_id
       WHERE a.day BETWEEN ? AND ? ${filter} ORDER BY a.day,a.user_id,a.check_in`,from,to,...args);
    const records=range('attendance','a.check_in,a.check_out,a.late_minutes');
    const sessions=multiAttendance?range('attendance_sessions','a.check_in,a.check_out'):[];
    const corrections=range('corrections','a.status,a.created_at');
    const start=new Date(from+'T00:00:00+07:00').toISOString();
    const end=new Date(Date.parse(to+'T00:00:00+07:00')+86400000).toISOString();
    const scans=store.all(`SELECT e.actor_id AS user_id,e.time,e.reason
      FROM events e JOIN staff s ON s.id=e.actor_id WHERE e.time>=? AND e.time<?
      AND e.reason IN ('CHECK_IN','CHECK_OUT') AND e.path IN
      ('/api/attendance/qr/scan/check-in','/api/attendance/qr/scan/check-out')
      AND e.status IN (200,201) ${filter} ORDER BY e.time,e.id`,start,end,...args)
      .map(e=>({...e,day:localDay(new Date(e.time))}));
    const supplements=store.one("SELECT 1 FROM sqlite_master WHERE name='attendance_supplements'")
      ?store.all(`SELECT a.user_id,a.day,a.scanned FROM attendance_supplements a JOIN staff s ON s.id=a.user_id
        WHERE a.day BETWEEN ? AND ? ${filter}`,from,to,...args):[];
    send(req,res,200,{today,from,to,serverTime:stamp.toISOString(),members,records,sessions,scans,corrections,supplements});
  });
}
module.exports={registerAttendanceReport};

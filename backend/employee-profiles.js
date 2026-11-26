const {createHash}=require('node:crypto');
const profileVersion=row=>createHash('sha256').update(JSON.stringify(row||null)).digest('hex');
// Explicit migration only: never install schema during application startup.
function installSchema(db) {
  db.exec(`CREATE TABLE employee_profiles (
    staff_id TEXT PRIMARY KEY REFERENCES staff(id),
    preferred_name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '', birth_date TEXT NOT NULL DEFAULT '',
    emergency_contact TEXT NOT NULL DEFAULT '', job_title TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL);
  `);
}

function registerEmployeeProfiles(app,{store,roles,send,mutate,fields,reject,validDay,now}) {
  const personal=['preferredName','phone','address','birthDate','emergencyContact'];
  const columns={preferredName:'preferred_name',phone:'phone',address:'address',
    birthDate:'birth_date',emergencyContact:'emergency_contact',jobTitle:'job_title'};
  const limits={preferredName:100,phone:32,address:300,birthDate:10,emergencyContact:200,jobTitle:100};
  function ready() {
    if(!store.one("SELECT name FROM sqlite_schema WHERE type='table' AND name='employee_profiles'"))
      reject(503,'PROFILE_SCHEMA_PENDING','Hồ sơ mở rộng đang chờ migration được phê duyệt.');
  }
  function target(req,admin) {
    const user=admin?store.one('SELECT * FROM staff WHERE id=?',req.params.id):req.staff;
    if(!user)reject(404,'NOT_FOUND','Không tìm thấy hồ sơ.');
    return user;
  }
  function view(user) {
    const row=store.one('SELECT * FROM employee_profiles WHERE staff_id=?',user.id);
    return {id:user.id,name:user.name,email:user.email,department:user.team,
      ...Object.fromEntries(Object.entries(columns).map(([key,column])=>[key,row?.[column]||''])),
      updatedAt:row?.updated_at||null,version:profileVersion(row)};
  }
  function read(admin) {return (req,res)=>{
    ready();send(req,res,200,{profile:view(target(req,admin))},'EMPLOYEE_PROFILE_READ');
  };}
  function update(admin) {return (req,res)=>{
    fields(req.body,admin?[...personal,'jobTitle','version']:[...personal,'version']);
    const entries=Object.entries(req.body).filter(([key])=>key!=='version');
    if(!entries.length)reject(400,'INVALID_PROFILE','Cần ít nhất một trường cập nhật.');
    const values={};
    for(const [key,value] of entries) {
      if(typeof value!=='string'||value.length>limits[key]||/[\u0000-\u001f\u007f]/.test(value))
        reject(400,'INVALID_PROFILE','Trường hồ sơ không hợp lệ.');
      const normalized=value.trim();
      if(key==='birthDate'&&normalized&&(!validDay(normalized)||normalized>now().toISOString().slice(0,10)))
        reject(400,'INVALID_PROFILE','Ngày sinh không hợp lệ.');
      if(key==='phone'&&normalized&&!/^\+?[0-9 ()-]{6,32}$/.test(normalized))
        reject(400,'INVALID_PROFILE','Số liên hệ không hợp lệ.');
      values[columns[key]]=normalized;
    }
    ready();const user=target(req,admin);
    if(user.governance_state!=='active')reject(409,'GOVERNANCE_HOLD','Hồ sơ đang xử lý vòng đời.');
    mutate(req,res,'EMPLOYEE_PROFILE_UPDATED',()=>{
      if(req.body.version!==undefined&&req.body.version!==view(user).version)
        reject(409,'PROFILE_CONFLICT','Hồ sơ đã thay đổi. Tải lại để đối chiếu trước khi lưu.');
      store.run('INSERT OR IGNORE INTO employee_profiles(staff_id,updated_at) VALUES(?,?)',user.id,now().toISOString());
      const keys=Object.keys(values);
      store.run('UPDATE employee_profiles SET '+keys.map(k=>k+'=?').join(',')+',updated_at=? WHERE staff_id=?',
        ...keys.map(k=>values[k]),now().toISOString(),user.id);
      // No personal field values are included in audit events.
      store.event(req,200,'EMPLOYEE_PROFILE_TARGET',user.id);
      return {profile:view(user)};
    });
  };}
  app.get('/api/me/profile',read(false));
  app.patch('/api/me/profile',update(false));
  app.get('/api/admin/users/:id/profile',roles('admin'),read(true));
  app.patch('/api/admin/users/:id/profile',roles('admin'),update(true));
}
module.exports={installSchema,registerEmployeeProfiles};

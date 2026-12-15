const {createHash}=require('node:crypto');
const tables={
 device_profiles:`CREATE TABLE device_profiles (
 device_id TEXT PRIMARY KEY REFERENCES devices(id), app_id_kind TEXT NOT NULL,
 app_id_hash TEXT NOT NULL, app_id_suffix TEXT NOT NULL, phone_label TEXT NOT NULL,
 consent_at TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT`,
 attendance_primary_devices:`CREATE TABLE attendance_primary_devices (
 owner TEXT PRIMARY KEY REFERENCES staff(id), device_id TEXT UNIQUE NOT NULL REFERENCES devices(id),
 changed_at TEXT NOT NULL
) STRICT`,
 attendance_qr_context:`CREATE TABLE attendance_qr_context (
 challenge_hash TEXT PRIMARY KEY REFERENCES attendance_qr_challenges(hash) ON DELETE CASCADE,
 issuer_ip TEXT NOT NULL, latitude REAL, longitude REAL, accuracy REAL, captured_at INTEGER
) STRICT`,
};
function installed(db){
 const rows=Object.entries(tables).map(([name,sql])=>({sql,found:db.prepare('SELECT sql FROM sqlite_schema WHERE type=\'table\' AND name=?').get(name)}));
 if(rows.every(r=>!r.found))return false;
 if(rows.some(r=>!r.found||r.sql!==r.found.sql))throw Error('DEVICE_POLICY_SCHEMA_MISMATCH');
 return true;
}
function installSchema(db){
 if(!db.isTransaction)throw Error('DEVICE_POLICY_TRANSACTION_REQUIRED');
 if(!installed(db))for(const sql of Object.values(tables))db.exec(sql);
}
function fail(code){throw Object.assign(Error(code),{code});}
function identity(input){
 if(!input||typeof input!=='object'||Array.isArray(input))fail('INVALID_DEVICE_IDENTITY');
 if(input.identityConsent!==true)fail('DEVICE_IDENTITY_CONSENT_REQUIRED');
 const {appIdKind,appId,phoneLabel=''}=input;
 const patterns={android_id:/^[a-f0-9]{16}$/i,idfv:/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i,web_installation:/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i};
 if(!Object.hasOwn(patterns,appIdKind)||typeof appId!=='string'||!patterns[appIdKind].test(appId)||typeof phoneLabel!=='string'||phoneLabel.length>100||/[\u0000-\u001f\u007f]/.test(phoneLabel))fail('INVALID_DEVICE_IDENTITY');
 return {kind:appIdKind,hash:createHash('sha256').update(appIdKind+':'+appId.toLowerCase()).digest('hex'),suffix:appId.slice(-4),phone:phoneLabel.trim()};
}
function saveIdentity(store,owner,id,input,stamp){
 const data=identity(input);
 if(store.one(`SELECT 1 FROM device_profiles p JOIN devices d ON d.id=p.device_id WHERE d.owner_staff_id=?
 AND d.status!='revoked' AND p.app_id_hash=? AND d.id<>?`,owner,data.hash,id))fail('DEVICE_IDENTITY_DUPLICATE');
 store.run(`INSERT INTO device_profiles VALUES(?,?,?,?,?,?,?) ON CONFLICT(device_id) DO UPDATE SET
 app_id_kind=excluded.app_id_kind,app_id_hash=excluded.app_id_hash,app_id_suffix=excluded.app_id_suffix,
 phone_label=excluded.phone_label,consent_at=excluded.consent_at,updated_at=excluded.updated_at`,id,data.kind,data.hash,data.suffix,data.phone,stamp,stamp);
}
function decorate(store,owner,devices){
 if(!installed(store.db))return devices.map(d=>({...d,attendance_role:'unconfigured'}));
 const primary=store.one('SELECT device_id FROM attendance_primary_devices WHERE owner=?',owner)?.device_id;
 return devices.map(d=>{
  const p=store.one('SELECT app_id_kind,app_id_suffix,phone_label,consent_at FROM device_profiles WHERE device_id=?',d.id);
  return {...d,identity:p||null,attendance_role:d.id===primary&&d.status!=='revoked'?'primary':'secondary'};
 });
}
function requirePrimary(store,owner,deviceId,reject){
 if(!installed(store.db))reject(503,'DEVICE_POLICY_PENDING','Cấu hình thiết bị chính đang chờ cập nhật.');
 if(!store.one(`SELECT 1 FROM attendance_primary_devices p JOIN devices d ON d.id=p.device_id
 JOIN device_profiles i ON i.device_id=d.id WHERE p.owner=? AND d.owner_staff_id=? AND p.device_id=? AND d.status='pending'`,owner,owner,deviceId))
  reject(403,'ATTENDANCE_PRIMARY_REQUIRED','Chỉ thiết bị chính đã liên kết mới được chấm công. Thiết bị phụ chỉ xem lịch và bảng công.');
}
function selectPrimary(store,owner,id,previous,stamp,reject){
 if(!store.db.isTransaction)throw Error('DEVICE_POLICY_TRANSACTION_REQUIRED');
 if(!installed(store.db))reject(503,'DEVICE_POLICY_PENDING','Cấu hình thiết bị đang chờ cập nhật.');
 const current=store.one('SELECT device_id FROM attendance_primary_devices WHERE owner=?',owner)?.device_id||null;
 if(previous!==current)reject(409,'DEVICE_PRIMARY_CONFLICT','Thiết bị chính vừa thay đổi. Hãy tải lại danh sách.');
 if(!store.one(`SELECT 1 FROM devices d JOIN device_profiles p ON p.device_id=d.id
 JOIN device_credentials k ON k.device_id=d.id AND k.revoked_at IS NULL
 WHERE d.id=? AND d.owner_staff_id=? AND d.status='pending'`,id,owner))
  reject(409,'DEVICE_PRIMARY_NOT_READY','Thiết bị cần khai báo định danh và liên kết khóa trước khi chọn làm thiết bị chính.');
 store.run('INSERT INTO attendance_primary_devices VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET device_id=excluded.device_id,changed_at=excluded.changed_at',owner,id,stamp);
 store.run("UPDATE attendance_qr_challenges SET state='rotated' WHERE owner=? AND state='open'",owner);
 if(store.one("SELECT 1 FROM sqlite_schema WHERE name='attendance_proofs' AND type='table'"))store.run('DELETE FROM attendance_proofs WHERE owner=?',owner);
 return {primaryDeviceId:id};
}
module.exports={installed,installSchema,identity,saveIdentity,decorate,requirePrimary,selectPrimary};

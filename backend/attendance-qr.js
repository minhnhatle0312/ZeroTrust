const { randomBytes, verify } = require('node:crypto');
const { digest, decode, publicCredential } = require('./device-credentials');

const table = 'attendance_qr_challenges';
const ddl = `CREATE TABLE attendance_qr_challenges (
  hash TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES staff(id), session TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('check-in','check-out')),
  issued INTEGER NOT NULL, expires INTEGER NOT NULL CHECK(expires > issued AND expires <= issued + 60000),
  state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','used','review','rotated')),
  credential_id TEXT, decision TEXT, ip_address TEXT, user_agent TEXT, scanned_at INTEGER
) STRICT`;

function installed(db) {
  const row = db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name=?").get(table);
  if (!row) return false;
  if (row.sql !== ddl) throw Error('ATTENDANCE_QR_SCHEMA_MISMATCH');
  return true;
}

function installSchema(db) {
  if (!db.isTransaction) throw Error('ATTENDANCE_QR_TRANSACTION_REQUIRED');
  if (!installed(db)) db.exec(ddl);
}

function qrMessage(token, owner, action, credentialId, location) {
  return 'ZeroTrust/attendance-qr/v1:' + JSON.stringify([token, owner, action, credentialId, location]);
}

function attendanceQr({ store, policy, reject, now }) {
  // The launcher passes the same subnet as the LAN gateway. Never infer a /24 from client input.
  const {BlockList,isIPv4}=require('node:net');
  const lan=new BlockList();
  if(policy.lanCidr){
    const [network,bits]=policy.lanCidr.split('/');
    if(!isIPv4(network)||!Number.isInteger(Number(bits))||Number(bits)<16||Number(bits)>32)
      throw Error('QR_LAN_CIDR_INVALID');
    lan.addSubnet(network,Number(bits),'ipv4');
  }
  const ipv4=ip=>String(ip||'').replace(/^::ffff:/i,'');
  const local=ip=>isIPv4(ipv4(ip))&&lan.check(ipv4(ip),'ipv4');
  function session(req, time) {
    const claims = req.claims || {};
    if (!claims.sid || typeof claims.sid !== 'string' || !claims.sub ||
        claims.iss !== policy.issuer || !Number.isInteger(claims.exp) || claims.exp * 1000 <= time) {
      reject(403, 'ATTENDANCE_QR_INVALID', 'Phiên xác thực không hợp lệ.');
    }
    const { staff } = req.app.locals.identityBindings.unchanged(req.principal);
    if (staff.id !== req.staff.id || staff.disabled || staff.governance_state !== 'active' ||
        staff.role !== req.staff.role || staff.mfa_required !== req.staff.mfa_required ||
        claims.iat <= staff.revoked_before) {
      reject(403, 'ATTENDANCE_QR_INVALID', 'Trạng thái tài khoản hoặc phiên đã thay đổi.');
    }
    if (staff.mfa_required && !(Array.isArray(claims.amr) && claims.amr.includes('otp')) && claims.acr !== '2') {
      reject(403, 'MFA_REQUIRED', 'Cần xác minh MFA trước khi chấm công.');
    }
    return digest(JSON.stringify([claims.iss, claims.sub, claims.sid]));
  }

  const {sampleStatus,distanceMeters}=require('./attendance-location');
  function fresh(sample,time){
    return sampleStatus(sample,time,reject) ? null : sample;
  }

  function history(){
    if(!store.one("SELECT 1 FROM sqlite_schema WHERE name='attendance_qr_log'"))return [];
    if(!store.one("SELECT 1 FROM sqlite_schema WHERE name='attendance_qr_position'"))
      return store.all('SELECT * FROM attendance_qr_log ORDER BY id DESC LIMIT 100');
    return store.all(`SELECT l.*,p.same_lan AS sameLan,p.issuer_accuracy AS issuerAccuracy,p.result AS locationResult
      FROM attendance_qr_log l LEFT JOIN attendance_qr_position p ON p.scan=l.id ORDER BY l.id DESC LIMIT 100`);
  }

  function log(req,action,time,device,point,distance,warning){
    store.db.exec(`CREATE TABLE IF NOT EXISTS attendance_qr_log(
      id INTEGER PRIMARY KEY, username TEXT, name TEXT, team TEXT, action TEXT, scanned INTEGER,
      device TEXT, agent TEXT, ip TEXT, latitude REAL, longitude REAL, accuracy REAL, distance INTEGER, warning TEXT
    ) STRICT`);
    return store.run('INSERT INTO attendance_qr_log VALUES(NULL,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      req.staff.username,req.staff.name||'',req.staff.team||'',action,time,device||'',
      String(req.get('user-agent')||'').slice(0,300),req.ip||'',point?.latitude??null,
      point?.longitude??null,point?.accuracy??null,distance,warning);
  }

  function duplicate(req){
    const time=now().getTime(),warning='Quét trùng hoặc dùng chung QR';
    log(req,req.qrAction,time,req.qrDevice,null,null,warning);
    store.alert({actorId:req.staff.id,username:req.staff.username,kind:warning,severity:'high',time:new Date(time).toISOString()});
  }

  function issue(req, action) {
    if(req.staff.role!=='admin')reject(403,'INSUFFICIENT_ROLE','Chỉ Admin được tạo QR chấm công.');
    if (!store.db.isTransaction) throw Error('ATTENDANCE_QR_TRANSACTION_REQUIRED');
    if (!require('./device-policy').installed(store.db)) reject(503,'DEVICE_POLICY_PENDING','Cấu hình thiết bị đang chờ cập nhật.');
    if (!['check-in', 'check-out'].includes(action)) reject(400, 'INVALID_ACTION', 'Thao tác chấm công không hợp lệ.');
    const issued = now().getTime();
    const site=fresh(req.body.location,issued);
    const expires = Math.min(issued + 60000, req.claims.exp * 1000);
    if (expires <= issued) reject(403, 'ATTENDANCE_QR_INVALID', 'Phiên đã hết hạn.');
    const token = randomBytes(32).toString('base64url');
    store.run('DELETE FROM attendance_qr_challenges WHERE expires<=?', issued-60000);
    store.run("UPDATE attendance_qr_challenges SET state='rotated' WHERE owner=? AND state='open'", req.staff.id);
    store.run('INSERT INTO attendance_qr_challenges(hash,owner,session,action,issued,expires) VALUES(?,?,?,?,?,?)',
      digest(token), req.staff.id, session(req, issued), action, issued, expires);
    store.run('INSERT INTO attendance_qr_context VALUES(?,?,?,?,?,?)',digest(token),req.ip||'',site?.latitude??null,site?.longitude??null,site?.accuracy??null,site?.timestamp??null);
    if(req.body.supplementDay){
      store.db.exec(`CREATE TABLE IF NOT EXISTS attendance_supplement_codes(
        hash TEXT PRIMARY KEY REFERENCES attendance_qr_challenges(hash) ON DELETE CASCADE,day TEXT NOT NULL
      ) STRICT`);
      store.run('INSERT INTO attendance_supplement_codes VALUES(?,?)',digest(token),req.body.supplementDay);
    }
    return { token, action, site, supplementDay:req.body.supplementDay, expiresAt: expires, locationRequired:false };
  }

  function consume(req, token, credentialId, location) {
    if (!store.db.isTransaction) throw Error('ATTENDANCE_QR_TRANSACTION_REQUIRED');
    const time = now().getTime();
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) reject(403, 'ATTENDANCE_QR_INVALID', 'Mã QR không hợp lệ.');
    session(req, time);
    const row = lookup(token,time);
    req.qrAction=row.action;
    if(row.state==='used')reject(409,'QR_DUPLICATE','Mã QR đã được quét. Không thể dùng chung mã.');
    if(row.state!=='open'||row.expires<=time)reject(403,'ATTENDANCE_QR_INVALID','Mã đã hết hạn hoặc đã đổi.');
    const key = store.one(`SELECT k.id,k.public_jwk,k.device_id,d.label FROM device_credentials k
      JOIN devices d ON d.id=k.device_id WHERE k.id=? AND d.owner_staff_id=? AND d.status='pending' AND k.revoked_at IS NULL`, credentialId, req.staff.id);
    if (!key) reject(403, 'ATTENDANCE_QR_DEVICE_INVALID', 'Thiết bị chưa được liên kết hoặc đã bị thu hồi.');
    require('./device-policy').requirePrimary(store,req.staff.id,key.device_id,reject);
    let signature;
    try { signature = decode(req.body.signature, 64, 'INVALID_SIGNATURE'); } catch { reject(403, 'ATTENDANCE_QR_INVALID', 'Chữ ký thiết bị không hợp lệ.'); }
    const message = qrMessage(token, req.staff.id, row.action, key.id, location);
    if (!verify('sha256', Buffer.from(message), {key: publicCredential(JSON.parse(key.public_jwk)).key, dsaEncoding:'ieee-p1363'}, signature)) {
      reject(403, 'ATTENDANCE_QR_INVALID', 'Không xác minh được chữ ký thiết bị.');
    }
    const context=store.one('SELECT * FROM attendance_qr_context WHERE challenge_hash=?',digest(token));
    if(!context)reject(403,'ATTENDANCE_QR_INVALID','Mã QR thiếu thông tin phát hành. Hãy tạo mã mới.');
    // Same IP/SSID is only a network hint, never proof of physical proximity.
    const networkRelation=context.issuer_ip===req.ip?'same_ip':'different_ip';
    const previous = store.one("SELECT ip_address FROM events WHERE actor_id=? AND ip_address IS NOT NULL AND path IN ('/api/attendance/qr/scan/check-in','/api/attendance/qr/scan/check-out') AND reason IN ('CHECK_IN','CHECK_OUT','CHECK_IN_MANUAL_REVIEW','CHECK_OUT_MANUAL_REVIEW') ORDER BY id DESC LIMIT 1", req.staff.id);
    const changed=previous?.ip_address && req.ip && ipv4(previous.ip_address)!==ipv4(req.ip);
    // A signed scan from the configured LAN can follow DHCP renewal or a planned network move.
    // Both origin addresses must be inside that LAN. Audit events still carry each actual IP.
    const ipAnomaly=Boolean(changed && !(local(context.issuer_ip)&&local(req.ip)));
    // Network changes remain an alert signal, not a location gate.
    const decision='within';
    const scanned = now().getTime();
    if(scanned>=row.expires)reject(403,'ATTENDANCE_QR_INVALID','Mã QR vừa hết hạn.');
    if (store.run('UPDATE attendance_qr_challenges SET state=?,credential_id=?,decision=?,ip_address=?,user_agent=?,scanned_at=? WHERE hash=? AND state=\'open\'',
      'used', key.id, decision, req.ip || '', String(req.get('user-agent') || '').slice(0, 300), scanned, digest(token)).changes !== 1) {
      reject(409, 'ATTENDANCE_QR_INVALID', 'Mã QR vừa được thiết bị khác sử dụng.');
    }
    req.qrDevice=key.label;
    const point=fresh(location,scanned);
    const distance=point&&context.latitude!=null ? distanceMeters(context,point) : null;
    const outside=distance!=null && distance>10+point.accuracy+context.accuracy;
    const sameLan=local(context.issuer_ip)&&local(req.ip);
    // Network membership and physical proximity are independent observations.
    const locationResult=distance==null?'unavailable':outside?'outside':
      distance+point.accuracy+context.accuracy<=10?'within':'uncertain';
    const warning=outside?'Khác vị trí phát mã':'';
    if(row.supplementDay){
      store.db.exec(`CREATE TABLE IF NOT EXISTS attendance_supplements(
        user_id TEXT REFERENCES staff(id),day TEXT,scanned INTEGER NOT NULL,PRIMARY KEY(user_id,day)
      ) STRICT`);
      if(!store.run('INSERT OR IGNORE INTO attendance_supplements VALUES(?,?,?)',req.staff.id,row.supplementDay,scanned).changes)
        reject(409,'QR_DUPLICATE','Bạn đã quét bổ sung ngày này. Mở Đơn điều chỉnh để gửi hoặc kiểm tra đơn.');
    }
    const scan=log(req,row.action,scanned,key.label,point,distance==null?null:Math.round(distance),warning);
    store.db.exec(`CREATE TABLE IF NOT EXISTS attendance_qr_position(
      scan INTEGER PRIMARY KEY REFERENCES attendance_qr_log(id) ON DELETE CASCADE,
      same_lan INTEGER NOT NULL,issuer_accuracy REAL,result TEXT NOT NULL
    ) STRICT`);
    store.run('INSERT INTO attendance_qr_position VALUES(?,?,?,?)',scan.lastInsertRowid,Number(sameLan),context.accuracy,locationResult);
    if(outside)store.alert({actorId:req.staff.id,username:req.staff.username,kind:warning,severity:'high',time:new Date(scanned).toISOString()});
    if (ipAnomaly) store.alert({actorId:req.staff.id,username:req.staff.username,kind:'Địa chỉ mạng bất thường khi quét QR chấm công',severity:'high',time:new Date(scanned).toISOString()});

    return { action: row.action, supplementDay:row.supplementDay, deviceId: key.device_id, decision, reviewReasons:[],locationDiagnostics:{sameLan,locationResult},ipAnomaly, networkRelation,distanceMeters:distance,ipAddress: req.ip || '', scannedAt: scanned };
  }

  function lookup(token,time){
    if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))reject(400,'ATTENDANCE_QR_INVALID','QR không hợp lệ.');
    const row=store.one(`SELECT q.action,q.issued,q.expires,q.state,q.owner,q.session
      FROM attendance_qr_challenges q JOIN staff s ON s.id=q.owner
      WHERE q.hash=? AND q.issued<=? AND s.role='admin' AND s.disabled=0 AND s.governance_state='active'
      AND q.issued>coalesce(s.revoked_before,0)*1000`,digest(token),time);
    if(!row)reject(404,'ATTENDANCE_QR_INVALID','Không tìm thấy mã QR.');
    if(store.one("SELECT 1 FROM sqlite_master WHERE name='attendance_supplement_codes'")){
      const code=store.one('SELECT day FROM attendance_supplement_codes WHERE hash=?',digest(token));
      if(code){row.supplementDay=code.day;row.action='supplement/'+code.day;}
    }
    return row;
  }

  function status(req, token, monitor=false) {
    const time=now().getTime(),sid=session(req,time);
    const {owner,session:issuer,...row}=lookup(token,time);
    if(monitor&&(req.staff.role!=='admin'||req.staff.id!==owner||sid!==issuer))
      reject(403,'INSUFFICIENT_ROLE','Phiên phát mã đã thay đổi.');
    if(!monitor&&row.state==='used'){
      req.qrAction=row.action;
      reject(409,'QR_DUPLICATE','Mã QR đã được quét. Không thể dùng chung mã.');
    }
    return {...row,locationRequired:false,state:row.state==='open'&&row.expires<=time?'expired':row.state};
  }

  return { issue, consume, status, history, duplicate };
}

module.exports = { installed, installSchema, attendanceQr, qrMessage };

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

  function issue(req, action) {
    if (!store.db.isTransaction) throw Error('ATTENDANCE_QR_TRANSACTION_REQUIRED');
    if (!require('./device-policy').installed(store.db)) reject(503,'DEVICE_POLICY_PENDING','Cấu hình thiết bị đang chờ cập nhật.');
    if (!['check-in', 'check-out'].includes(action)) reject(400, 'INVALID_ACTION', 'Thao tác chấm công không hợp lệ.');
    const issued = now().getTime();
    // QR possession + primary-device signature; location restriction disabled by request.
    const expires = Math.min(issued + 60000, req.claims.exp * 1000);
    if (expires <= issued) reject(403, 'ATTENDANCE_QR_INVALID', 'Phiên đã hết hạn.');
    const token = randomBytes(32).toString('base64url');
    store.run('DELETE FROM attendance_qr_challenges WHERE expires<=?', issued);
    store.run("UPDATE attendance_qr_challenges SET state='rotated' WHERE owner=? AND state='open'", req.staff.id);
    store.run('INSERT INTO attendance_qr_challenges(hash,owner,session,action,issued,expires) VALUES(?,?,?,?,?,?)',
      digest(token), req.staff.id, session(req, issued), action, issued, expires);
    store.run('INSERT INTO attendance_qr_context VALUES(?,?,?,?,?,?)',digest(token),req.ip||'',null,null,null,null);
    return { token, action, expiresAt: expires, locationRequired:false };
  }

  function consume(req, token, credentialId, location) {
    if (!store.db.isTransaction) throw Error('ATTENDANCE_QR_TRANSACTION_REQUIRED');
    const time = now().getTime();
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) reject(403, 'ATTENDANCE_QR_INVALID', 'Mã QR không hợp lệ.');
    session(req, time);
    const row = store.one('SELECT * FROM attendance_qr_challenges WHERE hash=? AND owner=? AND state=\'open\' AND issued<=? AND expires>?',
      digest(token), req.staff.id, time, time);
    if (!row) reject(403, 'ATTENDANCE_QR_INVALID', 'Mã QR đã hết hạn, đã dùng hoặc thuộc phiên khác.');
    const key = store.one(`SELECT k.id,k.public_jwk,k.device_id FROM device_credentials k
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
    const ipAnomaly = !!(previous?.ip_address && req.ip && previous.ip_address !== req.ip);
    // Network changes remain an alert signal, not a location gate.
    const decision='within',reviewReasons=[],locationDiagnostics=null;
    const scanned = now().getTime();
    if (store.run('UPDATE attendance_qr_challenges SET state=?,credential_id=?,decision=?,ip_address=?,user_agent=?,scanned_at=? WHERE hash=? AND state=\'open\'',
      decision === 'within' ? 'used' : 'review', key.id, decision, req.ip || '', String(req.get('user-agent') || '').slice(0, 300), scanned, digest(token)).changes !== 1) {
      reject(409, 'ATTENDANCE_QR_INVALID', 'Mã QR vừa được thiết bị khác sử dụng.');
    }
    if (decision === 'within') {
      store.run("UPDATE attendance_qr_challenges SET state='rotated' WHERE owner=? AND state='open'", req.staff.id);
    }
    if (ipAnomaly) store.alert({actorId:req.staff.id,username:req.staff.username,kind:'Địa chỉ mạng bất thường khi quét QR chấm công',severity:'high',time:new Date(scanned).toISOString()});
    if(decision!=='within')store.alert({actorId:req.staff.id,username:req.staff.username,kind:'Vị trí QR cần đối chiếu: '+decision,severity:'high',time:new Date(scanned).toISOString()});
    return { action: row.action, deviceId: key.device_id, decision, reviewReasons,locationDiagnostics,ipAnomaly, networkRelation,distanceMeters:null,ipAddress: req.ip || '', scannedAt: scanned };
  }

  function status(req, token) {
    session(req, now().getTime());
    const row = store.one('SELECT action,issued,expires,state,decision,scanned_at FROM attendance_qr_challenges WHERE hash=? AND owner=?', digest(token), req.staff.id);
    if (!row) reject(404, 'ATTENDANCE_QR_INVALID', 'Không tìm thấy mã QR.');
    return { ...row, state: row.state === 'open' && row.expires <= now().getTime() ? 'expired' : row.state };
  }

  return { issue, consume, status };
}

module.exports = { installed, installSchema, attendanceQr, qrMessage };

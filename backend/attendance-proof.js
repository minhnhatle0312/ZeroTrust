const {randomBytes, verify} = require('node:crypto');
const {decode, digest, publicCredential} = require('./device-credentials');

const table = 'attendance_proofs';
const ddl = `CREATE TABLE attendance_proofs (
  hash TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES staff(id), credential_id TEXT NOT NULL REFERENCES device_credentials(id),
  session TEXT NOT NULL, action TEXT NOT NULL CHECK(action IN ('check-in','check-out')),
  decision TEXT NOT NULL CHECK(decision IN ('within','outside','uncertain','stale','unavailable')), issued INTEGER NOT NULL,
  expires INTEGER NOT NULL CHECK(expires > issued AND expires <= issued + 60000)
) STRICT`;

function installed(db) {
  const rows = db.prepare('SELECT sql FROM sqlite_schema WHERE tbl_name=? COLLATE NOCASE AND sql IS NOT NULL').all(table);
  if (!rows.length) return false;
  if (rows.length !== 1 || rows[0].sql !== ddl) throw Error('ATTENDANCE_PROOF_SCHEMA_MISMATCH');
  return true;
}
function installSchema(db) {
  if (!db.isTransaction) throw Error('ATTENDANCE_PROOF_TRANSACTION_REQUIRED');
  if (!installed(db)) db.exec(ddl);
  require('./attendance-qr').installSchema(db);
}

function attendanceProof({store, policy, reject, now}) {
  const scope = digest(JSON.stringify([policy.issuer,policy.deploymentId]));
  // Keep the server-side site configuration out of the public signing message.
  const lookupHash = nonce => digest(JSON.stringify([scope,policy.site,nonce]));
  function unavailable() { reject(403,'ATTENDANCE_PROOF_INVALID','Không xác minh được khóa hoặc thử thách cho lượt chấm công này.'); }
  function session(req, time) {
    const {sid, sub, iss, exp, iat} = req.claims;
    if (!sid || typeof sid !== 'string' || !sub || iss !== policy.issuer || !Number.isInteger(exp) || exp*1000 <= time) unavailable();
    const {staff} = req.app.locals.identityBindings.unchanged(req.principal);
    if (staff.id !== req.staff.id || staff.disabled || staff.governance_state !== 'active' ||
        staff.role !== req.staff.role || staff.mfa_required !== req.staff.mfa_required || iat <= staff.revoked_before) unavailable();
    if (staff.mfa_required && !(Array.isArray(req.claims.amr) && req.claims.amr.includes('otp')) && req.claims.acr !== '2') unavailable();
    return digest(JSON.stringify([iss,sub,sid]));
  }
  function activeKey(owner, id) {
    if (typeof id !== 'string') unavailable();
    const key = store.one(`SELECT k.id,k.public_jwk,k.device_id FROM device_credentials k JOIN devices d ON d.id=k.device_id
      WHERE k.id=? AND d.owner_staff_id=? AND d.status='pending' AND k.revoked_at IS NULL`,id,owner);
    // Registry exposes a pending device with a live credential as LINKED.
    if (!key) unavailable();
    require('./device-policy').requirePrimary(store,owner,key.device_id,reject);
    return key;
  }
  function message(nonce, row, key) {
    return 'ZeroTrust/attendance/v1:' + JSON.stringify([scope,row.owner,row.session,key.device_id,key.id,
      row.action,row.decision,row.issued,row.expires,nonce]);
  }
  function issue(req, assessment) {
    if (!store.db.isTransaction) throw Error('ATTENDANCE_PROOF_TRANSACTION_REQUIRED');
    const {credentialId,action} = req.body;
    if (!['check-in','check-out'].includes(action)) reject(400,'INVALID_ACTION','Thao tác chấm công không hợp lệ.');
    const owner = req.staff.id, issued = now().getTime(), key = activeKey(owner,credentialId);
    const expires = Math.min(issued+60000, req.claims.exp*1000, assessment.validUntil);
    const row = {owner,session:session(req,issued),action,decision:assessment.decision,issued,expires};
    if (!(expires > issued)) unavailable();
    const nonce = randomBytes(32).toString('base64url');
    store.run('DELETE FROM attendance_proofs WHERE expires<=?',issued);
    store.run('INSERT INTO attendance_proofs(hash,owner,credential_id,session,action,decision,issued,expires) VALUES(?,?,?,?,?,?,?,?)',
      lookupHash(nonce),owner,key.id,row.session,action,row.decision,issued,expires);
    return {challenge:nonce,messageToSign:message(nonce,row,key),expiresAt:expires,deviceId:key.device_id,credentialId:key.id};
  }
  function consume(req, action) {
    if (!store.db.isTransaction) throw Error('ATTENDANCE_PROOF_TRANSACTION_REQUIRED');
    const {challenge,signature} = req.body;
    const time = now().getTime(), current = session(req,time);
    if (typeof challenge !== 'string' || !/^[\w-]{43}$/.test(challenge)) unavailable();
    const row = store.one(`SELECT * FROM attendance_proofs WHERE hash=? AND owner=? AND session=? AND action=?
      AND issued<=? AND expires>?`,lookupHash(challenge),req.staff.id,current,action,time,time);
    if (!row) unavailable();
    const key = activeKey(row.owner,row.credential_id);
    let sig;
    try { sig = decode(signature,64,'INVALID_SIGNATURE'); } catch { unavailable(); }
    if (!verify('sha256',Buffer.from(message(challenge,row,key)),{
      key:publicCredential(JSON.parse(key.public_jwk)).key,dsaEncoding:'ieee-p1363'},sig)) unavailable();
    const finished = now().getTime();
    if (finished < row.issued || finished >= row.expires) unavailable();
    store.run('DELETE FROM attendance_proofs WHERE hash=?',row.hash);
    return {deviceId:key.device_id,decision:row.decision};
  }
  return {issue,consume};
}
module.exports = {installed,installSchema,attendanceProof};

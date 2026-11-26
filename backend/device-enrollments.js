const { randomBytes, randomUUID } = require('node:crypto');
const { installed } = require('./device-enrollment-schema');
const { fail, digest, decode, publicCredential, verifyProof, assertUnusedKey, cancelEnrollments } = require('./device-credentials');

const referenceLifetime = 180000;
const challengeLifetime = 60000;

function tokenHash(token, error) {
  return digest(decode(token, 32, error));
}
function expectedVersion(version) {
  if (!Number.isSafeInteger(version) || version < 1) fail('INVALID_DEVICE_VERSION');
}

function createEnrollments(store, now = Date.now) {
  function ready(write) {
    if (write && !store.db.isTransaction) throw Error('ENROLLMENT_TRANSACTION_REQUIRED');
    if (!installed(store.db)) fail('ENROLLMENT_SCHEMA_PENDING');
  }
  function pendingDevice(owner, id, version) {
    const d = store.one('SELECT * FROM devices WHERE owner_staff_id=? AND id=?', owner, id);
    if (!d) fail('DEVICE_NOT_FOUND');
    if (d.status === 'revoked') fail('DEVICE_REVOKED');
    if (d.version !== version) fail('DEVICE_VERSION_CONFLICT');
    if (store.one('SELECT 1 FROM device_credentials WHERE device_id=? AND revoked_at IS NULL', id)) fail('DEVICE_ALREADY_LINKED');
    return d;
  }
  function open(owner, reference, time) {
    const row = store.one(`SELECT * FROM device_enrollments WHERE owner_staff_id=? AND reference_hash=?
      AND state='open' AND issued_at<=? AND expires_at>?`, owner, tokenHash(reference,'ENROLLMENT_UNAVAILABLE'), time, time);
    if (!row) fail('ENROLLMENT_UNAVAILABLE');
    const device = pendingDevice(owner, row.device_id, row.device_version);
    return {row, device};
  }
  function issue(owner, deviceId, version) {
    ready(true);
    expectedVersion(version);
    pendingDevice(owner, deviceId, version);
    const time = now(), expiresAt = time + referenceLifetime;
    const bytes = randomBytes(32), reference = bytes.toString('base64url');
    cancelEnrollments(store, deviceId);
    store.run(`INSERT INTO device_enrollments(id,device_id,owner_staff_id,device_version,reference_hash,issued_at,expires_at)
      VALUES(?,?,?,?,?,?,?)`, randomUUID(), deviceId, owner, version, digest(bytes), time, expiresAt);
    return {deviceId, reference, enrollmentPath:'/enroll#r=' + reference, expiresAt};
  }
  function inspect(owner, reference) {
    ready(false);
    const {row,device} = open(owner, reference, now());
    return {deviceId:device.id, label:device.label, version:device.version, expiresAt:row.expires_at};
  }
  function challenge(owner, session, reference, publicKey) {
    ready(true);
    const time = now(), {row} = open(owner, reference, time);
    const cred = publicCredential(publicKey);
    assertUnusedKey(store, cred.thumbprint);
    store.run("UPDATE device_challenges SET state='cancelled' WHERE enrollment_id=? AND state='open' AND expires_at<=?",row.id,time);
    if (store.one("SELECT 1 FROM device_challenges WHERE enrollment_id=? AND state='open'",row.id)) fail('CHALLENGE_IN_PROGRESS');
    const bytes = randomBytes(32), expiresAt = Math.min(time + challengeLifetime, row.expires_at);
    store.run(`INSERT INTO device_challenges(hash,enrollment_id,session_hash,public_jwk,issued_at,expires_at)
      VALUES(?,?,?,?,?,?)`, digest(bytes), row.id, session, cred.json, time, expiresAt);
    return {deviceId:row.device_id, challenge:bytes.toString('base64url'), expiresAt};
  }
  function complete(owner, session, reference, nonce, signature) {
    ready(true);
    const time = now(), {row} = open(owner, reference, time);
    const hash = tokenHash(nonce, 'CHALLENGE_UNAVAILABLE');
    const proof = store.one(`SELECT * FROM device_challenges WHERE hash=? AND enrollment_id=? AND session_hash=?
      AND state='open' AND issued_at<=? AND expires_at>?`, hash, row.id, session, time, time);
    if (!proof) fail('CHALLENGE_UNAVAILABLE');
    const cred = publicCredential(JSON.parse(proof.public_jwk));
    assertUnusedKey(store, cred.thumbprint);
    verifyProof(cred, nonce, signature);

    // The caller holds BEGIN IMMEDIATE across all identity/key checks, consumption, device update and audit.
    const linkedAt = now();
    if (store.run(`UPDATE device_challenges SET state='used' WHERE hash=? AND state='open'
        AND issued_at<=? AND expires_at>?`, hash, linkedAt, linkedAt).changes !== 1) fail('CHALLENGE_UNAVAILABLE');
    if (store.run(`UPDATE device_enrollments SET state='used' WHERE id=? AND state='open'
        AND issued_at<=? AND expires_at>?`, row.id, linkedAt, linkedAt).changes !== 1) fail('ENROLLMENT_UNAVAILABLE');
    const keyId = randomUUID(), stamp = new Date(linkedAt).toISOString();
    store.run(`INSERT INTO device_credentials(id,device_id,enrollment_id,thumbprint,public_jwk,linked_at)
      VALUES(?,?,?,?,?,?)`, keyId, row.device_id, row.id, cred.thumbprint, cred.json, linkedAt);
    if (store.run(`UPDATE devices SET last_seen_at=?,updated_at=max(updated_at,?),version=version+1
      WHERE id=? AND owner_staff_id=? AND status='pending' AND version=?`, stamp, stamp, row.device_id, owner, row.device_version).changes !== 1) fail('DEVICE_VERSION_CONFLICT');
    return {deviceId:row.device_id, credentialId:keyId, deviceStatus:'linked', version:row.device_version+1};
  }
  function revokeKey(owner, deviceId, keyId, version) {
    ready(true);
    expectedVersion(version);
    const device = store.one('SELECT status,version FROM devices WHERE owner_staff_id=? AND id=?', owner, deviceId);
    if (!device) fail('DEVICE_NOT_FOUND');
    if (device.status === 'revoked') fail('DEVICE_REVOKED');
    if (device.version !== version) fail('DEVICE_VERSION_CONFLICT');
    const time = now();
    if (store.run('UPDATE device_credentials SET revoked_at=? WHERE device_id=? AND id=? AND revoked_at IS NULL',
      time, deviceId, keyId).changes !== 1) fail('CREDENTIAL_UNAVAILABLE');
    cancelEnrollments(store, deviceId);
    store.run('UPDATE devices SET version=version+1,updated_at=max(updated_at,?) WHERE id=? AND owner_staff_id=?',
      new Date(time).toISOString(), deviceId, owner);
    return {deviceId, credentialId:keyId, credentialStatus:'revoked', deviceStatus:'pending', version:version+1};
  }
  return {issue, inspect, challenge, complete, revokeKey};
}

module.exports = { createEnrollments };

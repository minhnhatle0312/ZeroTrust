const { createHash, createPublicKey, verify } = require('node:crypto');

function fail(code) {
  throw Object.assign(new Error(code), {code});
}
function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}
function decode(value, size, code) {
  if (typeof value !== 'string' || value.length !== Math.ceil(size * 4 / 3)) fail(code);
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== size || bytes.toString('base64url') !== value) fail(code);
  return bytes;
}

function publicCredential(jwk) {
  const invalid = 'INVALID_DEVICE_PUBLIC_KEY';
  if (!jwk || typeof jwk !== 'object' || jwk.kty !== 'EC' || jwk.crv !== 'P-256'
      || Object.keys(jwk).some(k => !['crv','kty','x','y','alg','ext','key_ops','use'].includes(k))
      || (jwk.alg !== undefined && jwk.alg !== 'ES256') || (jwk.use !== undefined && jwk.use !== 'sig')
      || (jwk.ext !== undefined && typeof jwk.ext !== 'boolean')
      || (jwk.key_ops !== undefined && !(Array.isArray(jwk.key_ops) && jwk.key_ops.length === 1 && jwk.key_ops[0] === 'verify'))) fail(invalid);
  decode(jwk.x, 32, invalid);
  decode(jwk.y, 32, invalid);
  // RFC 7638 member order. Ignore optional Web Crypto export metadata for key identity.
  const publicKey = {crv:'P-256', kty:'EC', x:jwk.x, y:jwk.y};
  let key;
  try { key = createPublicKey({key:publicKey, format:'jwk'}); } catch { fail(invalid); }
  const json = JSON.stringify(publicKey);
  return {key, json, thumbprint:createHash('sha256').update(json).digest('base64url')};
}

// Web Crypto ECDSA/SHA-256: sign UTF-8 domain separator + canonical base64url nonce.
function verifyProof(credential, challenge, signature) {
  const bytes = decode(signature, 64, 'INVALID_DEVICE_PROOF');
  const message = Buffer.from('ZeroTrust/device-enrollment/v1:' + challenge, 'utf8');
  if (!verify('sha256', message, {key:credential.key, dsaEncoding:'ieee-p1363'}, bytes)) fail('INVALID_DEVICE_PROOF');
}

function assertUnusedKey(store, thumbprint) {
  if (store.one('SELECT 1 FROM device_credentials WHERE thumbprint=?', thumbprint)) fail('DEVICE_KEY_UNAVAILABLE');
}

function cancelEnrollments(store, deviceId) {
  store.run(`UPDATE device_challenges SET state='cancelled' WHERE state='open' AND enrollment_id IN
    (SELECT id FROM device_enrollments WHERE device_id=? AND state='open')`, deviceId);
  store.run("UPDATE device_enrollments SET state='cancelled' WHERE device_id=? AND state='open'", deviceId);
}

function revokeDeviceKeys(store, deviceId, time) {
  cancelEnrollments(store, deviceId);
  store.run('UPDATE device_credentials SET revoked_at=? WHERE device_id=? AND revoked_at IS NULL', time, deviceId);
}

module.exports = { fail, digest, decode, publicCredential, verifyProof, assertUnusedKey, cancelEnrollments, revokeDeviceKeys };

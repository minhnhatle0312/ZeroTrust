const {test} = require('node:test');
const assert = require('node:assert/strict');
const {webcrypto, randomBytes} = require('node:crypto');
const {publicCredential, verifyProof} = require('./device-credentials');

async function keyPair() {
  return webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
}

test('non-extractable Web Crypto private key produces a verifiable raw ES256 proof', async () => {
  const keys = await keyPair();
  const jwk = await webcrypto.subtle.exportKey('jwk',keys.publicKey);
  const cred = publicCredential(jwk), nonce = randomBytes(32).toString('base64url');
  const signed = await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'}, keys.privateKey,
    Buffer.from('ZeroTrust/device-enrollment/v1:'+nonce));
  const signature = Buffer.from(signed).toString('base64url');
  verifyProof(cred,nonce,signature);
  assert.equal(cred.thumbprint,publicCredential(JSON.parse(cred.json)).thumbprint);
  assert.throws(() => verifyProof(cred,randomBytes(32).toString('base64url'),signature),{code:'INVALID_DEVICE_PROOF'});
  const other = publicCredential(await webcrypto.subtle.exportKey('jwk',(await keyPair()).publicKey));
  assert.throws(() => verifyProof(other,nonce,signature),{code:'INVALID_DEVICE_PROOF'});
  assert.throws(() => verifyProof(cred,nonce,signature+'='),{code:'INVALID_DEVICE_PROOF'});
});

test('reject private material, mismatched usage/curve, invalid coordinates and non-canonical encoding',async () => {
  const jwk = await webcrypto.subtle.exportKey('jwk',(await keyPair()).publicKey);
  const zero = Buffer.alloc(32).toString('base64url');
  for (const change of [{d:'fixture'},{kty:'RSA'},{crv:'P-384'},{alg:'none'},{use:'enc'},
    {key_ops:['sign']},{x:jwk.x+'='},{y:1},{x:zero,y:zero},{unrecognized:true}]) {
    assert.throws(() => publicCredential({...jwk,...change}),{code:'INVALID_DEVICE_PUBLIC_KEY'});
  }
});

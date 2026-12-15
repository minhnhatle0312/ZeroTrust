const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

function writeEnv(file, fields) {
  fs.writeFileSync(file, Object.entries(fields).map(([k,v]) => k+'='+v).join('\n')+'\n');
}

function publicFixture() {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(process.env.IAM_TEST_ROOT),'qr-lan-'));
  const realm = 'company-iam-qr-lan';
  const webOrigin = 'https://web.fixture.home.arpa';
  const iam = 'https://iam.fixture.home.arpa';
  const manifest = {profile:'qr-lan',project:'zt-qr-lan',realm,webOrigin,publicIssuer:iam+'/realms/'+realm,
    redirectUri:webOrigin+'/',runtimeRoot:root,deploymentId:randomUUID(),auditInstance:randomUUID()};
  const web = {VITE_KEYCLOAK_URL:iam,VITE_KEYCLOAK_REALM:realm,VITE_KEYCLOAK_CLIENT_ID:'employee-portal',
    VITE_DEVICE_ENROLLMENT_ORIGIN:webOrigin,VITE_API_URL:''};
  fs.writeFileSync(path.join(root,'manifest.json'),JSON.stringify(manifest));
  writeEnv(path.join(root,'web-unified.env'),web);
  return {root,manifest,web,inherited:{ZT_APP_PROFILE:'qr-lan'}};
}

module.exports = {publicFixture,writeEnv};

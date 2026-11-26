const {runtimeRoot, contract} = require('../deploy/qr-lan/profile.cjs');
const {backendProfile, prepareLan, openLanStore, verifyBeforeWrite} = require('./qr-lan-startup');
const {keycloakAdmin} = require('./keycloak-admin');
const {serve, directorySettings} = require('./server');

async function startLan({checkOnly = process.argv.includes('--check-bootstrap')} = {}) {
  const profile = backendProfile(runtimeRoot, process.env);
  const {env,manifest} = profile;
  const internalIssuer = contract.transportIssuer;
  const identity = keycloakAdmin({issuer:internalIssuer, clientId:contract.backendClientId,
    clientSecret:env.KEYCLOAK_ADMIN_CLIENT_SECRET, redirect:'error'});
  const plan = await prepareLan(profile, identity);
  if (checkOnly) { console.log('QR_LAN_BOOTSTRAP_PASS'); return; }
  const store = openLanStore(profile, plan);
  try {
    return await serve({env,store,identity,internalIssuer,issuer:manifest.publicIssuer,
      deployment:{origins:[manifest.webOrigin], clients:{[contract.client.clientId]:contract.client.audience}},
      schedule:directorySettings(env), avatarDatabase:profile.databasePath, attendancePolicy:profile.attendancePolicy,
      beforeWrite:() => verifyBeforeWrite(store, profile, plan)});
  } catch (error) { store.db.close(); throw error; }
}

if (require.main === module) startLan().catch(error => {
  const code = error.message.split(':')[0];
  console.error(/^(QR_LAN_|BOOTSTRAP_)[A-Z_0-9]+$/.test(code) ? code : 'QR_LAN_STARTUP_FAILED');
  process.exitCode = 1;
});
module.exports = {startLan};

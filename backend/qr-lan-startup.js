const path = require('node:path');
const fs = require('node:fs');
const {DatabaseSync} = require('node:sqlite');
const {X509Certificate} = require('node:crypto');
const tls = require('node:tls');
const {isDeepStrictEqual} = require('node:util');
const {readProfile, readEnvironment, checkEnvironment, checkedPath, requireMatch, contract} = require('../deploy/qr-lan/profile.cjs');
const {preflight, openVerifiedStore} = require('./bootstrap');
const {validateBaseSchema} = require('./copy-dev-startup');

function expectedPath(value, expected) {
  requireMatch(typeof value === 'string' && path.isAbsolute(value) && path.normalize(value) === expected, 'STORAGE_PATH');
  return value;
}

function readSite(root) {
  const file=path.join(root,'backend/attendance-site.json');
  checkedPath(file);
  let site;
  try { site=JSON.parse(fs.readFileSync(file,'utf8')); } catch { throw Error('QR_LAN_INVALID_ATTENDANCE_SITE'); }
  return require('./attendance-location').validateSite(site);
}

function backendProfile(root, inherited) {
  const {manifest, webOrigin} = readProfile(root, inherited);
  const env = readEnvironment(path.join(root,'backend.env'));
  const databasePath = path.join(root,'backend/attendance.sqlite');
  const staffFile = path.join(root,'backend/staff.json');
  const ca = path.join(root,'tls/iam-loopback-ca.pem');
  const launcher = {...inherited};
  for (const [key,file] of Object.entries({ATTENDANCE_DB:databasePath, STAFF_FILE:staffFile, NODE_EXTRA_CA_CERTS:ca})) {
    if (Object.hasOwn(launcher,key)) {
      expectedPath(launcher[key],file);
      launcher[key]=env[key]; // Join-Path and rendered env files can use different separators.
    }
  }
  for (const key of ['AUDIT_SERVICE_TOKEN','KEYCLOAK_ADMIN_CLIENT_SECRET']) {
    requireMatch(env[key]?.trim() && !env[key].includes('${'), key);
  }
  checkEnvironment(env, {
    PORT:'33001', KEYCLOAK_ISSUER:manifest.publicIssuer, KEYCLOAK_INTERNAL_ISSUER:contract.transportIssuer,
    KEYCLOAK_ADMIN_CLIENT_ID:contract.backendClientId, KEYCLOAK_ADMIN_CLIENT_SECRET:env.KEYCLOAK_ADMIN_CLIENT_SECRET,
    API_AUDIENCE:contract.client.audience, FRONTEND_ORIGIN:webOrigin, UNIFIED_FRONTEND_ORIGIN:webOrigin,
    SECURITY_FRONTEND_ORIGIN:webOrigin, ATTENDANCE_DB:expectedPath(env.ATTENDANCE_DB, databasePath),
    STAFF_FILE:expectedPath(env.STAFF_FILE, staffFile), NODE_EXTRA_CA_CERTS:expectedPath(env.NODE_EXTRA_CA_CERTS, ca),
    AUDIT_SERVICE_URL:'http://127.0.0.1:38090', AUDIT_SERVICE_TOKEN:env.AUDIT_SERVICE_TOKEN,
    DIRECTORY_COMPONENT_ID:'', DIRECTORY_SYNC_ENABLED:'false', AUDIT_RETENTION_DAYS:'0',
  }, launcher);
  expectedPath(inherited.NODE_EXTRA_CA_CERTS, ca);
  requireMatch(inherited.NODE_TLS_REJECT_UNAUTHORIZED !== '0', 'TLS');
  checkedPath(ca);
  const cert = new X509Certificate(fs.readFileSync(ca));
  const loaded = tls.getCACertificates('extra');
  requireMatch(cert.ca && loaded.length === 1 &&
    new X509Certificate(loaded[0]).fingerprint256 === cert.fingerprint256, 'LOADED_CA');
  const attendancePolicy={issuer:manifest.publicIssuer,deploymentId:manifest.deploymentId,site:readSite(root)};
  return {root, manifest, env, databasePath, staffFile, inherited, attendancePolicy};
}

function checkFiles(profile) {
  const {root, manifest, databasePath, staffFile, inherited} = profile;
  requireMatch(isDeepStrictEqual(readProfile(root, inherited).manifest, manifest), 'MANIFEST_CHANGED');
  requireMatch(isDeepStrictEqual(readSite(root),profile.attendancePolicy.site),'ATTENDANCE_SITE_CHANGED');
  checkedPath(databasePath);
  for (const ext of ['-wal','-shm','-journal']) checkedPath(databasePath + ext, {optional:true});
  for (const file of [staffFile,staffFile+'.reconcile-pending.json',databasePath+'.identity-links-pending.json']) {
    requireMatch(!checkedPath(file, {optional:true}), 'SEED_OR_RECOVERY');
  }
}

function validateHandle(db, profile) {
  const {manifest, databasePath} = profile;
  const main = db.prepare("SELECT file FROM pragma_database_list WHERE name='main'").get();
  requireMatch(main?.file && path.resolve(main.file) === databasePath, 'DATABASE_FILE');
  const markers = db.prepare("SELECT type,name FROM sqlite_schema WHERE lower(name) IN ('copy_dev_identity','qr_lan_identity')").all();
  requireMatch(markers.length === 1 && markers[0].type === 'table' && markers[0].name === 'qr_lan_identity', 'DATABASE_MARKER');
  const rows = db.prepare('SELECT project,realm,deployment_id,issuer FROM qr_lan_identity').all();
  requireMatch(rows.length === 1 && rows[0].project === manifest.project && rows[0].realm === manifest.realm &&
    rows[0].deployment_id === manifest.deploymentId && rows[0].issuer === manifest.publicIssuer, 'DATABASE_IDENTITY');
  validateBaseSchema(db);
  requireMatch(db.prepare("SELECT value FROM audit_meta WHERE key='instance'").get()?.value === manifest.auditInstance, 'AUDIT_INSTANCE');
  requireMatch(require('./devices').schemaVersion(db) === 2 && require('./device-enrollment-schema').installed(db), 'DEVICE_SCHEMA');
  requireMatch(require('./attendance-proof').installed(db), 'ATTENDANCE_SCHEMA');
  requireMatch(!db.prepare("SELECT 1 FROM staff WHERE identity_source IS NOT 'local' OR directory_provider_id IS NOT NULL OR role NOT IN ('admin','employee','manager','auditor') LIMIT 1").get(), 'STAFF_SOURCE');
  const bindings = require('./identity-bindings');
  const reader = {all:(sql,...args)=>db.prepare(sql).all(...args),one:(sql,...args)=>db.prepare(sql).get(...args)};
  bindings.validateStoredBindings(reader);
  if (bindings.presence(reader)) {
    requireMatch(!reader.one('SELECT 1 FROM staff_identity_bindings LIMIT 1') &&
      !reader.one('SELECT 1 FROM identity_link_batches LIMIT 1'), 'EXTERNAL_BINDINGS');
  }
  requireMatch(db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok' &&
    !db.prepare('PRAGMA foreign_key_check').get(), 'DATABASE_INTEGRITY');
}

function verifyReadOnly(profile) {
  checkFiles(profile);
  const db = new DatabaseSync(profile.databasePath, {readOnly:true});
  try { validateHandle(db, profile); } finally { db.close(); }
}

async function prepareLan(profile, identity) {
  verifyReadOnly(profile);
  // Verify the transport serves the approved public realm before sending service credentials.
  const {publicIssuer} = profile.manifest;
  const res = await fetch(contract.transportIssuer + '/.well-known/openid-configuration', {
    redirect:'error', signal:AbortSignal.timeout(8000),
  });
  requireMatch(res.ok, 'DISCOVERY');
  const doc = await res.json();
  requireMatch(doc.issuer === publicIssuer && doc.jwks_uri === publicIssuer + '/protocol/openid-connect/certs' &&
    doc.token_endpoint === publicIssuer + '/protocol/openid-connect/token', 'DISCOVERY');
  const plan = await preflight({...profile, identity, localOnly:true});
  verifyReadOnly(profile);
  return plan;
}

function verifyBeforeWrite(store, profile, plan) {
  checkFiles(profile);
  validateHandle(store.db, profile);
  requireMatch(isDeepStrictEqual(store.all('SELECT * FROM staff ORDER BY id'), plan.rows), 'STAFF_CHANGED');
}

function openLanStore(profile, plan) {
  checkFiles(profile);
  return openVerifiedStore(plan, {
    initialize:false,
    validateHandle:store=>verifyBeforeWrite(store,profile,plan),
  });
}

module.exports = {backendProfile, prepareLan, verifyReadOnly, verifyBeforeWrite, openLanStore};

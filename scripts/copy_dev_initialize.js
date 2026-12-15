#!/usr/bin/env node
// Explicit Copy-Dev fresh-database provisioning. --plan never opens SQLite for writing.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const workspace = path.resolve(__dirname, '..');
const copyRoot = path.join(workspace, '.local', 'copy-dev');
const approvalFile = path.join(workspace, '.runtime', 'copy-dev-approvals', 'admin01-local-test.json');

function fail(code) { throw Object.assign(new Error(code), { code }); }
function within(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}
function assertSafePath(target, root, { allowMissing = false } = {}) {
  const absolute = path.resolve(target), base = path.resolve(root);
  if (!within(base, absolute)) fail('PATH_NOT_COPY_DEV');
  let cursor = absolute;
  while (within(base, cursor)) {
    if (fs.existsSync(cursor)) {
      const stat = fs.lstatSync(cursor);
      if (stat.isSymbolicLink() || fs.realpathSync(cursor) !== cursor) fail('REDIRECTED_PATH');
    } else if (!allowMissing) fail('ARTIFACT_MISSING');
    cursor = path.dirname(cursor);
  }
  if (cursor !== base || !fs.existsSync(base) || fs.realpathSync(base) !== base || fs.lstatSync(base).isSymbolicLink()) {
    fail('COPY_DEV_ROOT_INVALID');
  }
  if (!allowMissing && !fs.statSync(absolute).isFile()) fail('NOT_A_FILE');
  return absolute;
}
function readJson(file, code) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch { fail(code); }
}
function readApproval() {
  if (!fs.existsSync(approvalFile)) return null;
  assertSafePath(approvalFile, path.join(workspace, '.runtime'));
  return readJson(approvalFile, 'ADMIN01_APPROVAL_INVALID');
}
function parseArgs(argv) {
  const modes = argv.filter(arg => arg === '--plan' || arg === '--apply');
  if (argv.includes('--help')) return { help: true };
  if (modes.length !== 1 || argv.some(arg => !['--plan', '--apply', '--approve-admin01-local-test'].includes(arg))) {
    fail('USE_EXPLICIT_PLAN_OR_APPLY');
  }
  return { mode: modes[0] === '--plan' ? 'plan' : 'apply', approveAdmin01LocalTest: argv.includes('--approve-admin01-local-test') };
}
function loadInputs() {
  const { checkedFile } = require('../backend/copy-dev-migrate');
  const pinFile = checkedFile(path.join(copyRoot, 'prepared-files.json'));
  const pins = readJson(pinFile, 'PREPARED_FILE_HASHES_INVALID');
  function pinned(relative, code) {
    const file = checkedFile(path.join(copyRoot, ...relative.split('/')));
    const expectedHash = pins[relative];
    const actualHash = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    if (typeof expectedHash !== 'string' || !/^[a-f0-9]{64}$/i.test(expectedHash) || actualHash !== expectedHash.toLowerCase()) {
      fail('PREPARED_ARTIFACT_HASH_MISMATCH');
    }
    return file;
  }
  const manifest = readJson(pinned('manifest.json'), 'COPY_DEV_MANIFEST_INVALID');
  const proposed = readJson(pinned('backend/proposed-staff.json'), 'PROPOSED_STAFF_INVALID');
  const realm = readJson(pinned('keycloak/realm.json'), 'REALM_ARTIFACT_INVALID');
  const envFile = pinned('backend.env');
  const dotenvPath = require.resolve('dotenv', { paths: [path.join(workspace, 'backend')] });
  const env = require(dotenvPath).parse(fs.readFileSync(envFile, 'utf8'));
  const contractPath = assertSafePath(path.join(workspace, 'deploy', 'copy-dev', 'identity.contract.json'), workspace);
  const contract = readJson(contractPath,
    'IDENTITY_CONTRACT_INVALID');
  if (manifest.project !== 'zt-copy-dev' || manifest.realm !== 'company-iam-copy-dev' ||
      manifest.state !== 'prepared-not-provisioned' || manifest.identityVerified !== false ||
      realm.realm !== manifest.realm || !Array.isArray(proposed) || !Array.isArray(realm.users)) {
    fail('COPY_DEV_ARTIFACT_STATE_INVALID');
  }
  const client = contract.clients?.find(item => item.clientId === 'employee-portal');
  const origin = client?.webOrigins?.length === 1 ? client.webOrigins[0] : '';
  const databasePath = path.resolve(env.ATTENDANCE_DB || '');
  const staffPath = path.resolve(env.STAFF_FILE || '');
  const expectedDatabase = path.join(copyRoot, 'backend', 'attendance.sqlite');
  const expectedStaff = path.join(copyRoot, 'backend', 'staff.json');
  if (!client || env.KEYCLOAK_ISSUER !== contract.publicIssuer ||
      env.KEYCLOAK_INTERNAL_ISSUER !== contract.transportIssuer ||
      env.KEYCLOAK_ADMIN_CLIENT_ID !== 'copy-dev-control' || env.API_AUDIENCE !== client.audience ||
      env.FRONTEND_ORIGIN !== origin || env.SECURITY_FRONTEND_ORIGIN !== origin ||
      env.UNIFIED_FRONTEND_ORIGIN !== origin || databasePath !== expectedDatabase || staffPath !== expectedStaff ||
      env.DIRECTORY_SYNC_ENABLED !== 'false' || env.PORT !== '13001' ||
      (env.ZT_APP_PROFILE !== undefined && env.ZT_APP_PROFILE !== 'copy-dev')) {
    fail('COPY_DEV_BACKEND_ENV_MISMATCH');
  }
  const identity = require('../backend/keycloak-admin').keycloakAdmin({
    issuer: env.KEYCLOAK_INTERNAL_ISSUER,
    clientId: env.KEYCLOAK_ADMIN_CLIENT_ID,
    clientSecret: env.KEYCLOAK_ADMIN_CLIENT_SECRET,
    redirect: 'error',
  });
  return {
    manifest, staff: proposed,
    accounts: realm.users.map(user => ({
      id: user.id, username: user.username, role: Array.isArray(user.realmRoles) && user.realmRoles.length === 1 ? user.realmRoles[0] : null,
      enabled: user.enabled,
      roles: user.realmRoles, requiredActions: user.requiredActions,
    })),
    env, identity: { issuer: env.KEYCLOAK_INTERNAL_ISSUER, bootstrapIdentity: identity.bootstrapIdentity },
    databasePath: expectedDatabase,
  };
}
function assertTargetAbsent(target) {
  assertSafePath(target, copyRoot, { allowMissing: true });
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    if (fs.existsSync(target + suffix)) fail('DATABASE_ALREADY_EXISTS_NO_MIGRATION');
  }
}
function visiblePlan(verifiedPlan) {
  return {
    project: verifiedPlan.manifest.project,
    realm: verifiedPlan.manifest.realm,
    deploymentId: verifiedPlan.manifest.deploymentId,
    accounts: verifiedPlan.verified.map(user => ({
      username: user.username, id: user.id, role: user.role,
      artifactEnabled: user.artifactEnabled, keycloakEnabled: user.observedEnabled,
      localDisabled: user.disabled, exception: user.exception,
    })),
  };
}
function assertNoRedirectedParents(target) {
  let cursor = path.dirname(target);
  while (within(copyRoot, cursor)) {
    if (fs.existsSync(cursor)) {
      const stat = fs.lstatSync(cursor);
      if (stat.isSymbolicLink() || fs.realpathSync(cursor) !== cursor) fail('REDIRECTED_PATH');
    }
    cursor = path.dirname(cursor);
  }
  if (cursor !== copyRoot || fs.lstatSync(copyRoot).isSymbolicLink() || fs.realpathSync(copyRoot) !== copyRoot) {
    fail('COPY_DEV_ROOT_INVALID');
  }
}
const PROVISION_SIDECAR_SUFFIXES = ['-wal', '-shm', '-journal'];
const PROVISION_SUFFIXES = [...PROVISION_SIDECAR_SUFFIXES, ''];
const PROVISION_TEMP_BASENAME = /^\.attendance\.sqlite\.provision-\d+-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function provisionTemporaryFiles(temporary) {
  const absolute = path.resolve(temporary);
  if (!PROVISION_TEMP_BASENAME.test(path.basename(absolute))) fail('PROVISION_TEMP_PATH_INVALID');
  return PROVISION_SUFFIXES.map(suffix => absolute + suffix);
}
function safeFilesystemReason(error) {
  if (typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code)) return error.code;
  if (typeof error?.name === 'string' && /^[A-Za-z0-9]+Error$/.test(error.name)) return error.name.toUpperCase();
  return 'UNCLASSIFIED_FILESYSTEM_ERROR';
}
function provisionPathExists(fileSystem, file) {
  try { fileSystem.lstatSync(file); return true; }
  catch (error) { if (error?.code === 'ENOENT') return false; throw error; }
}
function cleanupFailure(files) {
  return Object.assign(new Error('PROVISION_TEMP_CLEANUP_INCOMPLETE'), {
    code: 'PROVISION_TEMP_CLEANUP_REQUIRED', cleanupFailures: files,
  });
}
function removeOwnTemporaryFiles(temporary, { fileSystem = fs } = {}) {
  const files = provisionTemporaryFiles(temporary);
  const unlinkReasons = new Map();
  const sidecars = files.slice(0, PROVISION_SIDECAR_SUFFIXES.length);
  const main = files[files.length - 1];
  // Remove sidecars first so an unresolved WAL is never orphaned from its main file.
  for (const file of sidecars) {
    try {
      if (provisionPathExists(fileSystem, file)) fileSystem.unlinkSync(file);
    } catch (error) {
      if (error?.code !== 'ENOENT') unlinkReasons.set(file, safeFilesystemReason(error));
    }
  }
  const remaining = [];
  for (const file of sidecars) {
    try {
      if (provisionPathExists(fileSystem, file)) {
        remaining.push({ file, reason: unlinkReasons.get(file) || 'UNLINK_DID_NOT_REMOVE_FILE' });
      }
    } catch (error) {
      remaining.push({ file, reason: `VERIFY_${safeFilesystemReason(error)}` });
    }
  }
  if (remaining.length) {
    // Keep the temporary main alongside an unresolved sidecar for safe review/recovery.
    try {
      if (provisionPathExists(fileSystem, main)) remaining.push({ file: main, reason: 'RETAINED_FOR_SIDECAR_RECOVERY' });
    } catch (error) {
      remaining.push({ file: main, reason: `VERIFY_${safeFilesystemReason(error)}` });
    }
  } else {
    try {
      if (provisionPathExists(fileSystem, main)) fileSystem.unlinkSync(main);
    } catch (error) {
      if (error?.code !== 'ENOENT') unlinkReasons.set(main, safeFilesystemReason(error));
    }
    try {
      if (provisionPathExists(fileSystem, main)) remaining.push({ file: main, reason: unlinkReasons.get(main) || 'UNLINK_DID_NOT_REMOVE_FILE' });
    } catch (error) {
      remaining.push({ file: main, reason: `VERIFY_${safeFilesystemReason(error)}` });
    }
  }
  if (remaining.length) throw cleanupFailure(remaining);
  return { remaining: [] };
}
function appendDiagnostic(error, key, value) {
  const current = Array.isArray(error[key]) ? error[key] : [];
  current.push(value);
  error[key] = current;
}
function verifyReadOnlyDatabase(filename, manifest) {
  const db = new DatabaseSync(filename, { readOnly: true });
  try {
    require('../backend/copy-dev-startup').validateExisting(db, manifest);
    if (require('../backend/devices').schemaVersion(db) !== 2 ||
        !require('../backend/device-enrollment-schema').installed(db) ||
        db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
        db.prepare('PRAGMA foreign_key_check').all().length) fail('COPY_DEV_DATABASE_POSTCHECK_FAILED');
  } finally { db.close(); }
}
async function applyNewDatabase(inputs, firstPlan, options, dependencies = {}) {
  const fileSystem = dependencies.fileSystem || fs;
  const assertAbsent = dependencies.assertTargetAbsent || assertTargetAbsent;
  const assertParents = dependencies.assertNoRedirectedParents || assertNoRedirectedParents;
  const openStore = dependencies.openStore || (filename => require('../backend/store').openStore(filename));
  const verifyIdentities = dependencies.verifyCopyDevIdentities ||
    (args => require('../backend/copy-dev-initialize').verifyCopyDevIdentities(args));
  const sameIdentitySnapshot = dependencies.sameIdentitySnapshot ||
    ((a, b) => require('../backend/copy-dev-initialize').sameIdentitySnapshot(a, b));
  const writeDatabase = dependencies.writeCopyDevDatabase ||
    (args => require('../backend/copy-dev-initialize').writeCopyDevDatabase(args));
  const verifyDatabase = dependencies.verifyReadOnlyDatabase || verifyReadOnlyDatabase;
  const publishLink = dependencies.link || ((source, destination) => fileSystem.linkSync(source, destination));
  const cleanupTemporary = dependencies.cleanupTemporaryFiles ||
    (filename => removeOwnTemporaryFiles(filename, { fileSystem }));
  const target = inputs.databasePath;
  assertAbsent(target);
  assertParents(target);
  if (!fs.existsSync(path.dirname(target)) || !fs.statSync(path.dirname(target)).isDirectory()) {
    fail('DATABASE_PARENT_MISSING');
  }
  assertParents(target);
  const temporary = path.join(path.dirname(target), `.attendance.sqlite.provision-${process.pid}-${randomUUID()}`);
  assertAbsent(temporary);
  let store, published = false;
  let result, primaryError = null, closeError = null, cleanupError = null;
  try {
    store = openStore(temporary);
    // Re-read all six IAM identities immediately before the only transaction.
    const beforeWrite = await verifyIdentities({
      ...inputs, admin01Approval: inputs.admin01Approval,
      approveAdmin01LocalTest: options.approveAdmin01LocalTest,
    });
    if (!sameIdentitySnapshot(firstPlan, beforeWrite)) {
      fail('COPY_DEV_IDENTITY_CHANGED_DURING_PROVISION');
    }
    result = writeDatabase({
      store, manifest: inputs.manifest, staff: inputs.staff, accounts: inputs.accounts,
      verifiedPlan: beforeWrite,
    });
    const readyToClose = store; store = null;
    readyToClose.db.close();
    if (['-wal', '-shm', '-journal'].some(suffix => provisionPathExists(fileSystem, temporary + suffix))) {
      fail('TEMP_DATABASE_NOT_CHECKPOINTED');
    }
    verifyDatabase(temporary, inputs.manifest);
    const beforePublish = await verifyIdentities({
      ...inputs, admin01Approval: inputs.admin01Approval,
      approveAdmin01LocalTest: options.approveAdmin01LocalTest,
    });
    if (!sameIdentitySnapshot(beforeWrite, beforePublish)) {
      fail('COPY_DEV_IDENTITY_CHANGED_DURING_PROVISION');
    }
    assertAbsent(target);
    // Hard-link publication is atomic and fails if another process creates the target.
    publishLink(temporary, target);
    published = true;
    verifyDatabase(target, inputs.manifest);
  } catch (error) {
    primaryError = error instanceof Error ? error : Object.assign(new Error('PROVISION_OPERATION_FAILED'), { code: 'PROVISION_OPERATION_FAILED' });
  }
  if (store) {
    const toClose = store; store = null;
    try { toClose.db.close(); } catch (error) { closeError = error; }
  }
  try { cleanupTemporary(temporary); }
  catch (error) {
    cleanupError = error;
    if (!Array.isArray(cleanupError.cleanupFailures)) {
      cleanupError.cleanupFailures = [{ file: temporary, reason: safeFilesystemReason(error) }];
    }
  }

  if (!primaryError && closeError) primaryError = closeError;
  else if (primaryError && closeError) {
    appendDiagnostic(primaryError, 'suppressedErrors', { stage: 'close-temporary-database', reason: safeFilesystemReason(closeError) });
  }
  if (primaryError) {
    primaryError.provisionPublished = published;
    if (cleanupError) {
      primaryError.cleanupCode = cleanupError.code;
      primaryError.cleanupFailures = cleanupError.cleanupFailures;
    }
    throw primaryError;
  }
  if (cleanupError) {
    cleanupError.cleanupCode = cleanupError.code;
    cleanupError.code = published ? 'PROVISIONED_TEMP_LINK_CLEANUP_REQUIRED' : 'PROVISION_TEMP_CLEANUP_REQUIRED';
    cleanupError.provisionPublished = published;
    throw cleanupError;
  }
  return { ...result, database: target, status: 'PROVISIONED' };
}
const PUBLIC_FAILURE_CODES = new Set([
  'USE_EXPLICIT_PLAN_OR_APPLY', 'INVALID_COPY_DEV_MANIFEST', 'INVALID_SYNTHETIC_SEED',
  'INVALID_IDENTITY_ARTIFACT', 'IDENTITY_ARTIFACT_STATUS_MISMATCH', 'IDENTITY_ARTIFACT_MISMATCH',
  'COPY_DEV_IDENTITY_ENDPOINT_REQUIRED', 'COPY_DEV_IDENTITY_UNAVAILABLE', 'COPY_DEV_IDENTITY_UNVERIFIED',
  'COPY_DEV_IDENTITY_STATUS_MISMATCH', 'ADMIN01_LOCAL_TEST_APPROVAL_REQUIRED', 'ADMIN01_APPROVAL_INVALID',
  'ADMIN01_APPROVAL_EXPIRED_OR_INVALID', 'DATABASE_ALREADY_EXISTS_NO_MIGRATION', 'COPY_DEV_IDENTITY_CHANGED_DURING_PROVISION',
  'PREPARED_ARTIFACT_HASH_MISMATCH', 'PREPARED_FILE_HASHES_INVALID', 'COPY_DEV_MANIFEST_INVALID',
  'PROPOSED_STAFF_INVALID', 'REALM_ARTIFACT_INVALID', 'IDENTITY_CONTRACT_INVALID',
  'COPY_DEV_ARTIFACT_STATE_INVALID', 'COPY_DEV_BACKEND_ENV_MISMATCH', 'COPY_DEV_ROOT_INVALID',
  'PATH_NOT_COPY_DEV', 'REDIRECTED_PATH', 'ARTIFACT_MISSING', 'NOT_A_FILE',
  'TEMP_DATABASE_NOT_CHECKPOINTED', 'COPY_DEV_DATABASE_POSTCHECK_FAILED',
  'COPY_DEV_IDENTITY_PLAN_REQUIRED', 'COPY_DEV_ALREADY_INITIALIZED', 'DATABASE_NOT_EMPTY',
  'DATABASE_IDENTITY_UNKNOWN', 'DATABASE_IDENTITY_MISMATCH', 'INVALID_COPY_DEV_MANIFEST',
  'COPY_DEV_SCHEMA_INCOMPLETE', 'COPY_DEV_STAFF_POSTCHECK_FAILED', 'COPY_DEV_DATABASE_INTEGRITY_FAILED',
  'DATABASE_PARENT_MISSING', 'PROVISIONED_TEMP_LINK_CLEANUP_REQUIRED', 'PROVISION_TEMP_CLEANUP_REQUIRED',
  'PROVISION_TEMP_PATH_INVALID',
]);
function failureReport(error) {
  const report = { status: 'BLOCKED', code: PUBLIC_FAILURE_CODES.has(error?.code) ? error.code : 'COPY_DEV_INITIALIZATION_FAILED' };
  if (typeof error?.provisionPublished === 'boolean') report.provisionPublished = error.provisionPublished;
  if (['PROVISION_TEMP_CLEANUP_REQUIRED', 'PROVISIONED_TEMP_LINK_CLEANUP_REQUIRED'].includes(error?.cleanupCode)) report.cleanupCode = error.cleanupCode;
  if (Array.isArray(error?.cleanupFailures) && error.cleanupFailures.length) report.cleanupFailures = error.cleanupFailures;
  if (Array.isArray(error?.suppressedErrors) && error.suppressedErrors.length) report.suppressedErrors = error.suppressedErrors;
  return report;
}
async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    console.log('Usage: node scripts/copy_dev_initialize.js --plan [--approve-admin01-local-test]');
    console.log('   or: node scripts/copy_dev_initialize.js --apply [--approve-admin01-local-test]');
    return;
  }
  const inputs = loadInputs();
  assertTargetAbsent(inputs.databasePath);
  inputs.admin01Approval = readApproval();
  const initializer = require('../backend/copy-dev-initialize');
  const plan = await initializer.verifyCopyDevIdentities({
    ...inputs, approveAdmin01LocalTest: options.approveAdmin01LocalTest,
  });
  if (options.mode === 'plan') {
    console.log(JSON.stringify({ mode: 'PLAN_ONLY', database: 'ABSENT', ...visiblePlan(plan) }, null, 2));
    return;
  }
  const result = await applyNewDatabase(inputs, plan, options);
  console.log(JSON.stringify({ mode: 'APPLY', ...result }, null, 2));
}

if (require.main === module) {
  main().catch(error => {
    console.error(JSON.stringify(failureReport(error)));
    process.exitCode = 1;
  });
}

module.exports = { parseArgs, loadInputs, assertTargetAbsent, visiblePlan, verifyReadOnlyDatabase,
  removeOwnTemporaryFiles, applyNewDatabase, failureReport };

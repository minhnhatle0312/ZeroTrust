// Copy-Dev fresh-database initializer. It never migrates an existing database.
const expectedUsers = require('../keycloak/lab-config.json').users;
const EXPECTED_ISSUER = 'http://127.0.0.1:18080/realms/company-iam-copy-dev';
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const verifiedPlans = new WeakSet();

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

const IDENTITY_FAILURE_GROUPS = new Set([
  'TOKEN_REQUEST_FAILED', 'USER_LOOKUP_FAILED', 'USER_NOT_UNIQUE',
  'INVALID_ENABLED_FIELD', 'ROLE_MAPPING_FAILED',
]);
function identityDiagnostic(username, error) {
  const category = IDENTITY_FAILURE_GROUPS.has(error?.code) ? error.code : 'USER_LOOKUP_FAILED';
  const candidateStatus = error?.httpStatus ?? error?.status;
  const httpStatus = Number.isInteger(candidateStatus) && candidateStatus >= 100 && candidateStatus <= 599
    ? candidateStatus : null;
  return { event: 'COPY_DEV_IDENTITY_DIAGNOSTIC', username, category, httpStatus };
}

function validateManifest(manifest) {
  if (manifest?.project !== 'zt-copy-dev' || manifest?.realm !== 'company-iam-copy-dev' ||
      !UUID.test(manifest.deploymentId || '')) fail('INVALID_COPY_DEV_MANIFEST');
}

function mapRows({ manifest, staff, accounts }) {
  validateManifest(manifest);
  if (!Array.isArray(staff) || staff.length !== expectedUsers.length ||
      !Array.isArray(accounts) || accounts.length !== expectedUsers.length) fail('INVALID_SYNTHETIC_SEED');

  const staffByName = new Map(), accountsByName = new Map();
  for (const row of staff) {
    if (!row || Object.keys(row).some(key => !['id', 'username', 'name', 'team', 'role'].includes(key)) ||
        !expectedUsers.some(user => user.username === row.username && user.role === row.role) ||
        !UUID.test(row.id || '') || !['name', 'team'].every(key => typeof row[key] === 'string' &&
          row[key].trim().length >= 2 && row[key].length <= 100) || staffByName.has(row.username)) {
      fail('INVALID_SYNTHETIC_SEED');
    }
    staffByName.set(row.username, row);
  }
  for (const account of accounts) {
    if (!account || !expectedUsers.some(user => user.username === account.username && user.role === account.role) ||
        !UUID.test(account.id || '') || typeof account.enabled !== 'boolean' ||
        !Array.isArray(account.requiredActions) ||
        !['UPDATE_PASSWORD', 'CONFIGURE_TOTP'].every(action => account.requiredActions.includes(action)) ||
        !Array.isArray(account.roles) || account.roles.length !== 1 ||
        account.roles[0] !== expectedUsers.find(user => user.username === account.username)?.role ||
        accountsByName.has(account.username)) fail('INVALID_IDENTITY_ARTIFACT');
    // This initializer implements the reviewed Copy-Dev artifact as prepared: all six disabled.
    if (account.enabled !== false) fail('IDENTITY_ARTIFACT_STATUS_MISMATCH');
    accountsByName.set(account.username, account);
  }

  return expectedUsers.map(expected => {
    const row = staffByName.get(expected.username), account = accountsByName.get(expected.username);
    if (!row || !account || row.id !== account.id || row.role !== account.role) fail('IDENTITY_ARTIFACT_MISMATCH');
    return { ...row, artifactEnabled: account.enabled, requiredActions: [...account.requiredActions] };
  });
}

function validateAdmin01Approval(approval, { manifest, account, remote, now }) {
  const keys = ['project', 'realm', 'deploymentId', 'username', 'iamId', 'artifactEnabled',
    'observedEnabled', 'localEnabled', 'approvedBy', 'approvalId', 'approvedAt', 'expiresAt'];
  if (!approval || Object.keys(approval).some(key => !keys.includes(key)) ||
      keys.some(key => !Object.hasOwn(approval, key)) ||
      approval.project !== manifest.project || approval.realm !== manifest.realm ||
      approval.deploymentId !== manifest.deploymentId || approval.username !== 'admin01' ||
      approval.iamId !== account.id || remote.id !== account.id ||
      approval.artifactEnabled !== false || approval.observedEnabled !== true ||
      approval.localEnabled !== true || typeof approval.approvedBy !== 'string' ||
      approval.approvedBy.trim().length < 2 || approval.approvedBy.length > 100 ||
      typeof approval.approvalId !== 'string' || !/^[A-Za-z0-9._:-]{4,100}$/.test(approval.approvalId)) {
    fail('ADMIN01_APPROVAL_INVALID');
  }
  const approvedAt = Date.parse(approval.approvedAt), expiresAt = Date.parse(approval.expiresAt);
  if (!Number.isFinite(approvedAt) || !Number.isFinite(expiresAt) ||
      approvedAt > now + 120000 || expiresAt <= now || expiresAt <= approvedAt ||
      expiresAt - approvedAt > 24 * 60 * 60 * 1000) fail('ADMIN01_APPROVAL_EXPIRED_OR_INVALID');
}

async function verifyCopyDevIdentities({ manifest, staff, accounts, identity,
  admin01Approval = null, approveAdmin01LocalTest = false, now = Date.now() }) {
  const mapped = mapRows({ manifest, staff, accounts });
  if (identity?.issuer !== EXPECTED_ISSUER || typeof identity?.bootstrapIdentity !== 'function') {
    fail('COPY_DEV_IDENTITY_ENDPOINT_REQUIRED');
  }
  const verified = [];
  for (const account of mapped) {
    let remote;
    try { remote = await identity.bootstrapIdentity(account.username); }
    catch (error) {
      const diagnostic = identityDiagnostic(account.username, error);
      // Emit only the fixed category, synthetic username and numeric status.
      // Never include an exception message, response body, token or credential.
      try { process.stderr.write(JSON.stringify(diagnostic) + '\n'); } catch { /* Keep the generic fail-closed error. */ }
      throw Object.assign(new Error('COPY_DEV_IDENTITY_UNAVAILABLE'), {
        code: 'COPY_DEV_IDENTITY_UNAVAILABLE', diagnostic,
      });
    }
    if (!remote || remote.id !== account.id || remote.username !== account.username ||
        remote.federated !== false || typeof remote.enabled !== 'boolean' ||
        !Array.isArray(remote.roles) || remote.roles.length !== 1 || remote.roles[0] !== account.role) {
      fail('COPY_DEV_IDENTITY_UNVERIFIED');
    }

    let localEnabled = account.artifactEnabled;
    let exception = null;
    if (remote.enabled !== account.artifactEnabled) {
      // The sole exception is an explicit, short-lived, operator-approved local test
      // for admin01. It does not write to or change the Keycloak account or artifact.
      if (account.username !== 'admin01' || account.artifactEnabled !== false || remote.enabled !== true) {
        fail('COPY_DEV_IDENTITY_STATUS_MISMATCH');
      }
      if (!approveAdmin01LocalTest) fail('ADMIN01_LOCAL_TEST_APPROVAL_REQUIRED');
      validateAdmin01Approval(admin01Approval, { manifest, account, remote, now });
      localEnabled = true;
      exception = 'ADMIN01_LOCAL_TEST_ONLY';
    }
    verified.push({
      id: account.id, username: account.username, role: account.role,
      artifactEnabled: account.artifactEnabled, observedEnabled: remote.enabled,
      localEnabled, disabled: localEnabled ? 0 : 1, exception,
      federated: remote.federated, roles: [...remote.roles], requiredActions: account.requiredActions,
    });
  }
  const plan = Object.freeze({
    manifest: Object.freeze({ project: manifest.project, realm: manifest.realm, deploymentId: manifest.deploymentId }),
    verified: Object.freeze(verified.map(user => Object.freeze({
      ...user, roles: Object.freeze([...user.roles]), requiredActions: Object.freeze([...user.requiredActions]),
    }))),
    verifiedAt: now,
  });
  verifiedPlans.add(plan);
  return plan;
}

function sameIdentitySnapshot(left, right) {
  return JSON.stringify(left.verified.map(({ id, username, role, artifactEnabled, observedEnabled,
    localEnabled, exception, federated, roles }) => ({ id, username, role, artifactEnabled,
    observedEnabled, localEnabled, exception, federated, roles }))) ===
    JSON.stringify(right.verified.map(({ id, username, role, artifactEnabled, observedEnabled,
      localEnabled, exception, federated, roles }) => ({ id, username, role, artifactEnabled,
      observedEnabled, localEnabled, exception, federated, roles })));
}

function assertFresh(store) {
  const file = store.one("SELECT file FROM pragma_database_list WHERE name='main'")?.file;
  if (file) require('./copy-dev-migrate').checkedFile(file);
  else if (file !== '') fail('DATABASE_IDENTITY_UNKNOWN');
  const tables = store.all("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'");
  if (tables.some(({ name }) => ['copy_dev_identity', 'employee_profiles', 'employee_avatars', 'devices',
    'device_enrollments', 'device_challenges', 'device_credentials', 'attendance_sessions',
    'attendance_qr_challenges'].includes(name))) fail('COPY_DEV_ALREADY_INITIALIZED');
  for (const { name } of tables) {
    if (name !== 'incident_migrations' && store.one('SELECT 1 AS present FROM "' + name.replaceAll('"', '""') + '" LIMIT 1')) {
      fail('DATABASE_NOT_EMPTY');
    }
  }
}

function validateCompletedDatabase(store, manifest, expected) {
  require('./copy-dev-startup').validateExisting(store.db, manifest);
  if (require('./devices').schemaVersion(store.db) !== 2 || !require('./device-enrollment-schema').installed(store.db)) {
    fail('COPY_DEV_SCHEMA_INCOMPLETE');
  }
  const rows = store.all('SELECT id,username,role,disabled,mfa_required FROM staff ORDER BY username');
  const wanted = [...expected].sort((a, b) => a.username.localeCompare(b.username));
  if (rows.length !== wanted.length || wanted.some((user, index) => {
    const row = rows[index];
    return row.id !== user.id || row.username !== user.username || row.role !== user.role ||
      row.disabled !== user.disabled || row.mfa_required !== 1;
  })) fail('COPY_DEV_STAFF_POSTCHECK_FAILED');
  if (store.all('PRAGMA foreign_key_check').length ||
      store.one('PRAGMA integrity_check')?.integrity_check !== 'ok') fail('COPY_DEV_DATABASE_INTEGRITY_FAILED');
}

function writeCopyDevDatabase({ store, manifest, staff, accounts, verifiedPlan }) {
  const mapped = mapRows({ manifest, staff, accounts });
  if (!verifiedPlan || !verifiedPlans.has(verifiedPlan) || Date.now() - verifiedPlan.verifiedAt > 120000 ||
      verifiedPlan.manifest.deploymentId !== manifest.deploymentId ||
      verifiedPlan.verified.length !== mapped.length ||
      mapped.some(user => !verifiedPlan.verified.some(remote => remote.id === user.id &&
        remote.username === user.username && remote.role === user.role && remote.artifactEnabled === user.artifactEnabled))) {
    fail('COPY_DEV_IDENTITY_PLAN_REQUIRED');
  }
  assertFresh(store);
  return store.tx(() => {
    assertFresh(store); // A concurrent writer must not turn this into an in-place migration.
    store.db.exec(`CREATE TABLE copy_dev_identity(
      project TEXT NOT NULL, realm TEXT NOT NULL, deployment_id TEXT NOT NULL PRIMARY KEY
    )`);
    store.run('INSERT INTO copy_dev_identity(project,realm,deployment_id) VALUES(?,?,?)',
      manifest.project, manifest.realm, manifest.deploymentId);
    for (const user of verifiedPlan.verified) {
      const profile = mapped.find(row => row.username === user.username);
      store.run('INSERT INTO staff(id,username,name,team,role,disabled,mfa_required) VALUES(?,?,?,?,?,?,1)',
        profile.id, profile.username, profile.name, profile.team, profile.role, user.disabled);
    }
    require('./employee-profiles').installSchema(store.db);
    require('./avatars').installSchema(store.db);
    require('./devices').installSchema(store.db);
    require('./device-enrollment-schema').installSchema(store.db);
    require('./attendance-sessions').installSchema(store.db);
    require('./attendance-qr').installSchema(store.db);
    require('./device-policy').installSchema(store.db);
    require('./central-audit').installAuditSchema({ ...store, tx: fn => fn() });
    validateCompletedDatabase(store, manifest, verifiedPlan.verified);
    return {
      status: 'PASS', seeded: verifiedPlan.verified.length,
      disabled: verifiedPlan.verified.filter(user => user.disabled === 1).length,
      localAdminException: verifiedPlan.verified.some(user => user.exception === 'ADMIN01_LOCAL_TEST_ONLY'),
    };
  });
}

async function initializeCopyStore(options) {
  const verifiedPlan = options.verifiedPlan || await verifyCopyDevIdentities(options);
  return writeCopyDevDatabase({ ...options, verifiedPlan });
}

module.exports = {
  EXPECTED_ISSUER, validateAdmin01Approval, verifyCopyDevIdentities,
  identityDiagnostic, sameIdentitySnapshot, assertFresh, validateCompletedDatabase,
  writeCopyDevDatabase, initializeCopyStore,
};

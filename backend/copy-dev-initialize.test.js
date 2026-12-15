const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { openStore } = require('./store');
const { initializeCopyStore, verifyCopyDevIdentities } = require('./copy-dev-initialize');

const EXPECTED_ISSUER = 'http://127.0.0.1:18080/realms/company-iam-copy-dev';
function fixture() {
  const store = openStore(':memory:');
  const names = require('../keycloak/lab-config.json').users;
  const realmUsers = names.map(user => ({
    id: randomUUID(), username: user.username, role: user.role,
    name: `Synthetic ${user.username}`, team: 'Synthetic Team',
  }));
  const staff = realmUsers.map(({ id, username, role, name, team }) => ({ id, username, role, name, team }));
  const accounts = realmUsers.map(user => ({
    id: user.id, username: user.username, role: user.role, enabled: false, roles: [user.role],
    requiredActions: ['UPDATE_PASSWORD', 'CONFIGURE_TOTP'],
  }));
  const manifest = { project: 'zt-copy-dev', realm: 'company-iam-copy-dev', deploymentId: randomUUID(),
    state: 'prepared-not-provisioned', identityVerified: false };
  const remote = new Map(accounts.map(account => [account.username, {
    id: account.id, username: account.username, enabled: false, federated: false, roles: [...account.roles],
  }]));
  const calls = [];
  const identity = {
    issuer: EXPECTED_ISSUER,
    async bootstrapIdentity(username) {
      calls.push(username);
      const value = remote.get(username);
      if (value instanceof Error) throw value;
      return value && { ...value, roles: [...value.roles] };
    },
  };
  return { store, staff, accounts, manifest, identity, remote, calls };
}
function approval(f, now = Date.now()) {
  const admin = f.accounts.find(user => user.username === 'admin01');
  return {
    project: f.manifest.project, realm: f.manifest.realm, deploymentId: f.manifest.deploymentId,
    username: 'admin01', iamId: admin.id, artifactEnabled: false, observedEnabled: true, localEnabled: true,
    approvedBy: 'copy-dev-operator', approvalId: 'TEST-APPROVAL-01',
    approvedAt: new Date(now - 60_000).toISOString(), expiresAt: new Date(now + 60 * 60_000).toISOString(),
  };
}
function withAdminMismatch(f) {
  const user = f.remote.get('admin01');
  f.remote.set('admin01', { ...user, enabled: true });
}
function rows(f) { return f.store.all('SELECT id,username,role,disabled,mfa_required FROM staff ORDER BY username'); }

test('read-only identity plan and CLI mode parsing never initialize the database', async t => {
  const f = fixture(); t.after(() => f.store.db.close());
  const beforeSchema = f.store.all('SELECT type,name,sql FROM sqlite_schema ORDER BY type,name');
  const beforeChanges = f.store.one('SELECT total_changes() AS n').n;
  const plan = await verifyCopyDevIdentities(f);
  assert.equal(plan.verified.length, 6);
  assert.equal(f.store.one('SELECT total_changes() AS n').n, beforeChanges);
  assert.deepEqual(f.store.all('SELECT type,name,sql FROM sqlite_schema ORDER BY type,name'), beforeSchema);
  assert.equal(f.store.one("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name='copy_dev_identity'").n, 0);
  const cli = require('../scripts/copy_dev_initialize');
  assert.deepEqual(cli.parseArgs(['--plan']), { mode: 'plan', approveAdmin01LocalTest: false });
  assert.deepEqual(cli.parseArgs(['--apply', '--approve-admin01-local-test']),
    { mode: 'apply', approveAdmin01LocalTest: true });
  assert.throws(() => cli.parseArgs(['--plan', '--apply']), { code: 'USE_EXPLICIT_PLAN_OR_APPLY' });
});

test('fresh fixture provisions six artifact-matching disabled accounts and full runtime schema', async t => {
  const f = fixture(); t.after(() => f.store.db.close());
  const result = await initializeCopyStore(f);
  assert.deepEqual(result, { status: 'PASS', seeded: 6, disabled: 6, localAdminException: false });
  assert.equal(f.manifest.identityVerified, false);
  assert.equal(f.store.one('SELECT COUNT(*) AS n FROM copy_dev_identity').n, 1);
  assert.deepEqual({ ...f.store.one('SELECT project,realm,deployment_id FROM copy_dev_identity') }, {
    project: f.manifest.project, realm: f.manifest.realm, deployment_id: f.manifest.deploymentId,
  });
  assert.equal(rows(f).length, 6);
  assert.ok(rows(f).every(user => user.disabled === 1 && user.mfa_required === 1));
  require('./copy-dev-startup').validateExisting(f.store.db, f.manifest);
  assert.equal(require('./devices').schemaVersion(f.store.db), 2);
  assert.equal(require('./device-enrollment-schema').installed(f.store.db), true);
  assert.equal(require('./attendance-sessions').installed(f.store.db), true);
  assert.equal(require('./attendance-qr').installed(f.store.db), true);
  for (const table of ['employee_profiles', 'employee_avatars', 'devices', 'device_enrollments',
    'device_challenges', 'device_credentials', 'audit_meta', 'audit_outbox', 'audit_delivery',
    'attendance_sessions', 'attendance_qr_challenges', 'collector_state', 'collector_gaps', 'directory_sync_jobs']) {
    assert.ok(f.store.one("SELECT name FROM sqlite_schema WHERE type='table' AND name=?", table), table);
  }
  for (const name of ['keycloak', 'keycloak-admin']) {
    assert.ok(f.store.one('SELECT name FROM collector_state WHERE name=?', name));
  }
  for (const table of ['events', 'identity_events']) {
    assert.ok(f.store.one("SELECT name FROM sqlite_schema WHERE type='trigger' AND name=?", `audit_${table}_insert`));
  }
  assert.equal(f.store.one('PRAGMA integrity_check').integrity_check, 'ok');
  assert.deepEqual(f.store.all('PRAGMA foreign_key_check'), []);
  assert.equal(f.calls.length, 6);
  assert.ok(f.calls.every(name => !name.includes('ldap')));
});

test('a repeated initializer refuses the existing marker and preserves all fixture data', async t => {
  const f = fixture(); t.after(() => f.store.db.close());
  await initializeCopyStore(f);
  const beforeRows = rows(f), beforeMarker = f.store.all('SELECT * FROM copy_dev_identity').map(row => ({ ...row }));
  const beforeSchema = f.store.all('SELECT type,name,sql FROM sqlite_schema ORDER BY type,name');
  await assert.rejects(initializeCopyStore(f), { code: 'COPY_DEV_ALREADY_INITIALIZED' });
  assert.deepEqual(rows(f), beforeRows);
  assert.deepEqual(f.store.all('SELECT * FROM copy_dev_identity').map(row => ({ ...row })), beforeMarker);
  assert.deepEqual(f.store.all('SELECT type,name,sql FROM sqlite_schema ORDER BY type,name'), beforeSchema);
});

test('ID, username, role, federation and non-admin enabled mismatch fail closed before seed', async t => {
  for (const [name, change] of [
    ['id', user => ({ ...user, id: randomUUID() })],
    ['username', user => ({ ...user, username: 'different-user' })],
    ['role', user => ({ ...user, roles: ['admin'] })],
    ['federated', user => ({ ...user, federated: true })],
    ['enabled', user => ({ ...user, enabled: true })],
    ['missing enabled', user => { const { enabled, ...rest } = user; return rest; }],
  ]) {
    const f = fixture(); t.after(() => f.store.db.close());
    const account = f.accounts.find(user => user.username === (name === 'enabled' || name === 'missing enabled' ? 'employee01' : 'manager01'));
    f.remote.set(account.username, change(f.remote.get(account.username)));
    await assert.rejects(verifyCopyDevIdentities(f), error => [
      'COPY_DEV_IDENTITY_UNVERIFIED', 'COPY_DEV_IDENTITY_STATUS_MISMATCH',
    ].includes(error.code), name);
    assert.equal(f.store.one('SELECT COUNT(*) AS n FROM staff').n, 0, name);
    assert.equal(f.store.one("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name='copy_dev_identity'").n, 0, name);
  }
});

test('identity outage, wrong issuer and malformed artifact fail before any database row', async t => {
  for (const mode of ['outage', 'issuer', 'role artifact', 'enabled artifact']) {
    const f = fixture(); t.after(() => f.store.db.close());
    if (mode === 'outage') f.remote.set('employee01', Error('synthetic outage'));
    if (mode === 'issuer') f.identity.issuer = 'http://localhost:8080/realms/company-iam';
    if (mode === 'role artifact') f.accounts[0].roles = ['employee', 'admin'];
    if (mode === 'enabled artifact') f.accounts[0].enabled = true;
    await assert.rejects(verifyCopyDevIdentities(f));
    assert.equal(f.store.one('SELECT COUNT(*) AS n FROM staff').n, 0, mode);
    assert.equal(f.store.one("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name='copy_dev_identity'").n, 0, mode);
  }
});

test('identity diagnostics report only the approved failure group, username and HTTP status', async t => {
  const cases = [
    ['TOKEN_REQUEST_FAILED', 401],
    ['USER_LOOKUP_FAILED', 403],
    ['USER_NOT_UNIQUE', 200],
    ['INVALID_ENABLED_FIELD', 200],
    ['ROLE_MAPPING_FAILED', 500],
  ];
  const originalWrite = process.stderr.write;
  let output = '';
  process.stderr.write = function (chunk, ...args) { output += String(chunk); return true; };
  try {
    for (const [category, httpStatus] of cases) {
      const f = fixture(); t.after(() => f.store.db.close());
      const unsafeDetails = 'client_secret=fixture-secret access_token=fixture-token raw response body';
      f.remote.set('employee01', Object.assign(new Error(unsafeDetails), {
        code: category, httpStatus,
      }));
      const before = output.length;
      await assert.rejects(verifyCopyDevIdentities(f), error =>
        error.code === 'COPY_DEV_IDENTITY_UNAVAILABLE' &&
        error.diagnostic?.category === category &&
        error.diagnostic?.username === 'employee01' &&
        error.diagnostic?.httpStatus === httpStatus &&
        error.message === 'COPY_DEV_IDENTITY_UNAVAILABLE');
      const line = output.slice(before).trim();
      assert.deepEqual(JSON.parse(line), {
        event: 'COPY_DEV_IDENTITY_DIAGNOSTIC', username: 'employee01', category, httpStatus,
      });
      assert.equal(line.includes(unsafeDetails), false);
      assert.equal(line.includes('fixture-secret'), false);
      assert.equal(line.includes('fixture-token'), false);
      assert.equal(f.store.one('SELECT COUNT(*) AS n FROM staff').n, 0);
      assert.equal(f.store.one("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name='copy_dev_identity'").n, 0);
    }
  } finally {
    process.stderr.write = originalWrite;
  }
});

test('admin01 enabled mismatch requires a separate exact approval and explicit CLI consent', async t => {
  const f = fixture(); t.after(() => f.store.db.close()); withAdminMismatch(f);
  await assert.rejects(verifyCopyDevIdentities(f), { code: 'ADMIN01_LOCAL_TEST_APPROVAL_REQUIRED' });
  await assert.rejects(verifyCopyDevIdentities({ ...f, admin01Approval: approval(f), approveAdmin01LocalTest: true,
    identity: { ...f.identity, issuer: 'http://localhost:8080/realms/company-iam' } }));
  const plan = await verifyCopyDevIdentities({ ...f, admin01Approval: approval(f), approveAdmin01LocalTest: true });
  const result = require('./copy-dev-initialize').writeCopyDevDatabase({
    store: f.store, manifest: f.manifest, staff: f.staff, accounts: f.accounts, verifiedPlan: plan,
  });
  assert.deepEqual(result, { status: 'PASS', seeded: 6, disabled: 5, localAdminException: true });
  assert.equal(f.store.one("SELECT disabled FROM staff WHERE username='admin01'").disabled, 0);
  assert.equal(f.store.one("SELECT COUNT(*) AS n FROM staff WHERE username<>'admin01' AND disabled=0").n, 0);
  assert.equal(f.remote.get('admin01').enabled, true); // No Keycloak writes.
  assert.equal(f.manifest.identityVerified, false); // No manifest mutation.
});

test('admin exception cannot target another account, another ID/deployment or expired approval', async t => {
  const f = fixture(); t.after(() => f.store.db.close()); withAdminMismatch(f);
  const now = Date.now(), base = approval(f, now);
  const candidates = [
    { ...base, username: 'manager01' },
    { ...base, iamId: randomUUID() },
    { ...base, deploymentId: randomUUID() },
    { ...base, observedEnabled: false },
    { ...base, localEnabled: false },
    { ...base, expiresAt: new Date(now - 1000).toISOString() },
    { ...base, unexpected: 'not allowed' },
  ];
  for (const admin01Approval of candidates) {
    await assert.rejects(verifyCopyDevIdentities({ ...f, admin01Approval, approveAdmin01LocalTest: true }),
      error => ['ADMIN01_APPROVAL_INVALID', 'ADMIN01_APPROVAL_EXPIRED_OR_INVALID'].includes(error.code));
    assert.equal(f.store.one('SELECT COUNT(*) AS n FROM staff').n, 0);
  }
});

test('a valid JWT with admin role cannot access API as a disabled local account', async t => {
  const f = fixture(); t.after(() => f.store.db.close()); await initializeCopyStore(f);
  let accountChecks = 0;
  const app = require('./app').createApp({
    store: f.store, issuer: 'https://copy-dev.example/realms/company-iam-copy-dev',
    origin: 'http://localhost:15175',
    verify: async () => ({ sub: f.staff[0].id, preferred_username: f.staff[0].username,
      realm_access: { roles: ['admin'] }, iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 60, iss: 'https://copy-dev.example/realms/company-iam-copy-dev',
      aud: 'employee-api', azp: 'employee-portal', sid: 'synthetic' }),
    identity: {}, checkAccount: async () => { accountChecks++; return { enabled: true, required: false, configured: true, requiredActions: [] }; },
  });
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/profile`, {
    headers: { Authorization: 'Bearer synthetic-test-token' },
  });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, 'ACCOUNT_DISABLED');
  assert.equal(accountChecks, 0);
});

test('Copy-Dev attendance requires a one-use QR and issues only the next in/out action', async t => {
  const f = fixture(); t.after(() => f.store.db.close()); await initializeCopyStore(f);
  const employee = f.staff.find(user => user.role === 'employee');
  f.store.run('UPDATE staff SET disabled=0,mfa_required=0 WHERE id=?', employee.id);
  const issuer = EXPECTED_ISSUER;
  const app = require('./app').createApp({
    store: f.store, issuer, origin: 'http://localhost:15175',
    attendanceQrPolicy: { profile: 'copy-dev', issuer, deploymentId: f.manifest.deploymentId, multiPunch: true },
    verify: async () => ({ sub: employee.id, preferred_username: employee.username,
      realm_access: { roles: ['employee'] }, iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 60, iss: issuer, aud: 'employee-api',
      azp: 'employee-portal', sid: 'synthetic-attendance-session' }),
    identity: {},
  });
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const call = (path, body = {}) => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method: 'POST', headers: { Authorization: 'Bearer synthetic-test-token', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const direct = await call('/api/attendance/check-in');
  assert.equal(direct.status, 403);
  assert.equal((await direct.json()).code, 'QR_REQUIRED');
  const wrongSequence = await call('/api/attendance/qr', { action: 'check-out' });
  assert.equal(wrongSequence.status, 409);
  assert.equal((await wrongSequence.json()).code, 'INVALID_ATTENDANCE_SEQUENCE');
  const issued = await call('/api/attendance/qr', { action: 'check-in' });
  assert.equal(issued.status, 201);
  const qr = await issued.json();
  assert.equal(qr.action, 'check-in');
  assert.equal(qr.expiresAt - Date.now() <= 60_000, true);
  assert.equal(typeof qr.token, 'string');
});

test('schema installer failure rolls back marker and all staff inserts', async t => {
  const f = fixture(); t.after(() => f.store.db.close());
  const avatars = require('./avatars'), original = avatars.installSchema;
  avatars.installSchema = () => { throw Error('synthetic schema fault'); };
  try { await assert.rejects(initializeCopyStore(f)); }
  finally { avatars.installSchema = original; }
  assert.equal(f.store.one('SELECT COUNT(*) AS n FROM staff').n, 0);
  assert.equal(f.store.one("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name='copy_dev_identity'").n, 0);
  assert.equal(f.store.one('PRAGMA integrity_check').integrity_check, 'ok');
  assert.deepEqual(f.store.all('PRAGMA foreign_key_check'), []);
});

test('pre-existing fixture rows are never treated as a migration target', async t => {
  const f = fixture(); t.after(() => f.store.db.close());
  f.store.run("INSERT INTO staff(id,username,name,team,role) VALUES('fixture-existing','existing','Existing','Fixture','employee')");
  const before = rows(f);
  await assert.rejects(initializeCopyStore(f), { code: 'DATABASE_NOT_EMPTY' });
  assert.deepEqual(rows(f), before);
});

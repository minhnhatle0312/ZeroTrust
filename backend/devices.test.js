const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { openStore } = require('./store');
const { installSchema, createDeviceRegistry } = require('./devices');

function fixture(t, file = ':memory:') {
  const store = openStore(file);
  t.after(() => store.db.close());
  store.tx(() => installSchema(store.db));
  for (const id of ['alice', 'bob']) {
    store.run("INSERT INTO staff(id,username,name,team,role) VALUES (?,?,?,'fixture','employee')", id, id, id);
  }
  return { store, registry: createDeviceRegistry(store) };
}

test('create generates independent UUIDs, server defaults and a normalized label', t => {
  const { registry } = fixture(t);
  const first = registry.create('alice', {label:'  Điện thoại  '});
  const second = registry.create('alice', {label:first.label});
  assert.match(first.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(first.id, second.id);
  assert.equal(first.owner_staff_id, 'alice');
  assert.equal(first.label, 'Điện thoại');
  assert.equal(first.status, 'pending');
  assert.equal(first.version, 1);
  assert.equal(first.revoked_at, null);
  assert.equal(first.created_at, new Date(first.created_at).toISOString());
  assert.equal(first.updated_at, first.created_at);
  assert.deepEqual(registry.get('alice', first.id), first);
});

test('input cannot supply owner, trust state or other server fields', t => {
  const { registry } = fixture(t);
  const row = registry.create('alice', {label:'First'});
  for (const [key, value] of Object.entries({owner_staff_id:'bob', status:'approved', id:randomUUID(),
    created_at:'yesterday', updated_at:'today', revoked_at:null})) {
    assert.throws(() => registry.create('alice', {label:'Other', [key]:value}), {code:'INVALID_DEVICE_FIELDS'});
    assert.throws(() => registry.rename('alice', row.id, {version:1, label:'Other', [key]:value}), {code:'INVALID_DEVICE_FIELDS'});
    assert.throws(() => registry.revoke('alice', row.id, {version:1, [key]:value}), {code:'INVALID_DEVICE_FIELDS'});
  }
  assert.throws(() => registry.create('alice', {label:'Other', version:9}), {code:'INVALID_DEVICE_FIELDS'});
  assert.deepEqual(registry.list('alice'), [row]);
});

test('owner scope applies to reads, lists, renames, revocation and conflicts', t => {
  const { registry } = fixture(t);
  const row = registry.create('alice', {label:'Private'});
  const other = registry.create('bob', {label:'Other'});
  assert.deepEqual(registry.list('bob'), [other]);
  for (const id of [row.id, randomUUID()]) {
    assert.throws(() => registry.get('bob', id), {code:'DEVICE_NOT_FOUND'});
    assert.throws(() => registry.rename('bob', id, {version:1, label:'Changed'}), {code:'DEVICE_NOT_FOUND'});
    assert.throws(() => registry.revoke('bob', id, {version:99}), {code:'DEVICE_NOT_FOUND'});
  }
  assert.deepEqual(registry.get('alice', row.id), row);
  registry.revoke('alice', row.id, {version:1});
  assert.throws(() => registry.revoke('bob', row.id, {version:2}), {code:'DEVICE_NOT_FOUND'});
});

test('labels and expected versions are validated before mutation', t => {
  const { registry } = fixture(t);
  const row = registry.create('alice', {label:'📱'.repeat(100)});
  for (const label of ['', '  ', null, 12, 'a\u0000b', 'x\ny', '📱'.repeat(101)]) {
    assert.throws(() => registry.create('alice', {label}), {code:'INVALID_DEVICE_LABEL'});
    assert.throws(() => registry.rename('alice', row.id, {label, version:1}), {code:'INVALID_DEVICE_LABEL'});
  }
  for (const version of [0, -1, 1.5, '1', null, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => registry.revoke('alice', row.id, {version}), {code:'INVALID_DEVICE_VERSION'});
  }
  assert.deepEqual(registry.list('alice'), [row]);
});

test('revocation is terminal; timestamps and version advance on successful changes only', t => {
  const { registry } = fixture(t);
  const row = registry.create('alice', {label:'Old'});
  const renamed = registry.rename('alice', row.id, {label:'New', version:1});
  assert.equal(renamed.version, 2);
  assert.equal(renamed.label, 'New');
  assert.equal(renamed.created_at, row.created_at);
  assert.ok(renamed.updated_at >= row.updated_at);
  assert.throws(() => registry.revoke('alice', row.id, {version:1}), {code:'DEVICE_VERSION_CONFLICT'});
  const revoked = registry.revoke('alice', row.id, {version:2});
  assert.equal(revoked.status, 'revoked');
  assert.equal(revoked.version, 3);
  assert.equal(revoked.revoked_at, revoked.updated_at);
  assert.ok(revoked.updated_at >= renamed.updated_at);
  assert.throws(() => registry.rename('alice', row.id, {label:'After', version:3}), {code:'DEVICE_REVOKED'});
  assert.throws(() => registry.revoke('alice', row.id, {version:3}), {code:'DEVICE_REVOKED'});
  assert.deepEqual(registry.get('alice', row.id), revoked);
});

test('database itself enforces UUID, label, status, version, timestamps, and foreign key', t => {
  const { store, registry } = fixture(t);
  assert.throws(() => registry.create('missing', {label:'Phone'}), /FOREIGN KEY/);
  const row = registry.create('alice', {label:'Phone'});
  assert.throws(() => store.run("DELETE FROM staff WHERE id='alice'"), /FOREIGN KEY/);
  for (const [field, value] of [['id','fake'], ['id',row.id.replace(/.$/, '-')], ['label','  '], ['label','a\tb'],
    ['label','x'.repeat(101)], ['status','approved'], ['status','revoked'], ['revoked_at',row.updated_at],
    ['version',0], ['version',1.5], ['updated_at','yesterday'], ['updated_at','2001-01-01T00:00:00.000Z']]) {
    assert.throws(() => store.run('UPDATE devices SET ' + field + ' = ? WHERE id = ?', value, row.id),
      /constraint|cannot store/i, field);
  }
  assert.deepEqual(registry.get('alice', row.id), row);
  assert.equal(store.one('PRAGMA integrity_check').integrity_check, 'ok');
  assert.deepEqual(store.all('PRAGMA foreign_key_check'), []);
});

test('a statement failure after its write rolls registry data and trigger side effects back', t => {
  const { store, registry } = fixture(t);
  const row = registry.create('alice', {label:'Before'});
  store.db.exec(`CREATE TABLE fixture_attempts(id TEXT);
    CREATE TRIGGER fixture_failure AFTER UPDATE ON devices BEGIN
      INSERT INTO fixture_attempts VALUES(NEW.id);
      SELECT RAISE(FAIL, 'fixture-after-write');
    END`);
  assert.throws(() => registry.rename('alice', row.id, {label:'After', version:1}), /fixture-after-write/);
  assert.deepEqual(registry.get('alice', row.id), row);
  assert.equal(store.one('SELECT count(*) AS n FROM fixture_attempts').n, 0);
  store.db.exec('DROP TRIGGER fixture_failure');
  assert.equal(registry.revoke('alice', row.id, {version:1}).version, 2);
});

test('two connections cannot overwrite or revoke from a stale read', t => {
  const file = join(process.env.IAM_TEST_ROOT || tmpdir(), 'devices-' + randomUUID() + '.sqlite');
  const { registry } = fixture(t, file);
  const otherStore = openStore(file, {initialize:false});
  t.after(() => otherStore.db.close());
  const other = createDeviceRegistry(otherStore);
  const row = registry.create('alice', {label:'First'});
  const stale = other.get('alice', row.id);
  const newest = registry.rename('alice', row.id, {label:'Winner', version:row.version});
  assert.throws(() => other.rename('alice', row.id, {label:'Stale', version:stale.version}), {code:'DEVICE_VERSION_CONFLICT'});
  assert.throws(() => other.revoke('alice', row.id, {version:stale.version}), {code:'DEVICE_VERSION_CONFLICT'});
  assert.deepEqual(other.get('alice', row.id), newest);
});

test('registry writes can commit or roll back together with an enclosing transaction', t => {
  const { store, registry } = fixture(t);
  assert.throws(() => store.tx(() => {
    const row = registry.create('alice', {label:'Before'});
    registry.rename('alice', row.id, {label:'After', version:1});
    registry.revoke('alice', row.id, {version:2});
    throw Error('fixture outer failure');
  }), /fixture outer failure/);
  assert.deepEqual(registry.list('alice'), []);
  store.tx(() => {
    const row = registry.create('alice', {label:'Keep'});
    assert.throws(() => registry.rename('alice', row.id, {label:'Stale', version:9}), {code:'DEVICE_VERSION_CONFLICT'});
    registry.rename('alice', row.id, {label:'Committed', version:1});
  });
  assert.equal(registry.list('alice')[0].label, 'Committed');
});

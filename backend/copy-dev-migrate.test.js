const {test}=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {migrate,checkedFile}=require('./copy-dev-migrate');
const manifest={project:'zt-copy-dev',realm:'company-iam-copy-dev',deploymentId:'12345678-1234-1234-1234-123456789abc'};
function fixture(){const db=new DatabaseSync(':memory:');db.exec("PRAGMA foreign_keys=ON; CREATE TABLE staff(id TEXT PRIMARY KEY); INSERT INTO staff VALUES('synthetic'); CREATE TABLE copy_dev_identity(project TEXT,realm TEXT,deployment_id TEXT)");db.prepare('INSERT INTO copy_dev_identity VALUES(?,?,?)').run(manifest.project,manifest.realm,manifest.deploymentId);return db;}
test('identified fixture migration is idempotent and preserves staff',()=>{const db=fixture();try{assert.deepEqual(migrate(db,manifest).applied,['governance_control','audit_integrity','employee_profiles','employee_avatars','attendance_sessions','attendance_qr_challenges','devices','device_enrollments','device_challenges','device_credentials','device_policy']);assert.deepEqual(migrate(db,manifest).applied,[]);assert.equal(db.prepare('SELECT id FROM staff').get().id,'synthetic');}finally{db.close();}});
test('missing, duplicate and mismatched identities cannot migrate',()=>{for(const mode of ['missing','duplicate','mismatch']){const db=fixture();try{db.exec(mode==='missing'?'DROP TABLE copy_dev_identity':mode==='duplicate'?'INSERT INTO copy_dev_identity SELECT * FROM copy_dev_identity':"UPDATE copy_dev_identity SET realm='company-iam'");assert.throws(()=>migrate(db,manifest));assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name='employee_profiles'").get().n,0);}finally{db.close();}}});
test('partial malformed schema rolls back new tables',()=>{const db=fixture();try{db.exec('CREATE TABLE employee_avatars(staff_id TEXT)');assert.throws(()=>migrate(db,manifest),e=>e.code==='PROFILE_SCHEMA_MISMATCH');assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name='employee_profiles'").get().n,0);}finally{db.close();}});
test('foreign project and original paths rejected',()=>{const db=fixture();try{assert.throws(()=>migrate(db,{...manifest,project:'original'}));for(const file of ['D:/ZeroTrust/backend/data/attendance.sqlite','D:/ZeroTrust - Copy/backend/data/attendance.sqlite'])assert.throws(()=>checkedFile(file),e=>e.code==='PATH_NOT_COPY_DEV');}finally{db.close();}});

test('explicit device migration preserves populated legacy tables and repeats without writes', t => {
  const store = require('./store').openStore(':memory:');
  t.after(() => store.db.close());
  const { db } = store;
  db.exec('CREATE TABLE copy_dev_identity(project TEXT,realm TEXT,deployment_id TEXT)');
  store.run('INSERT INTO copy_dev_identity VALUES(?,?,?)', manifest.project, manifest.realm, manifest.deploymentId);
  require('./employee-profiles').installSchema(db);
  require('./avatars').installSchema(db);
  require('./central-audit').installAuditSchema(store);
  db.exec(`INSERT INTO staff(id,username,name,team,role) VALUES ('old','old','Fixture','A','employee');
    INSERT INTO attendance(id,user_id,day,check_in,updated_at) VALUES ('a','old','2020-01-01','08:00','08:00');
    INSERT INTO corrections(id,user_id,day,check_in,check_out,reason,created_at)
      VALUES ('c','old','2020-01-01','08:00','17:00','fixture','2020-01-01');
    INSERT INTO events(request_id,time,actor_id,username,method,path,status,decision,reason)
      VALUES ('r','2020-01-01','old','old','GET','/api/profile',200,'ALLOW','AUTHORIZED')`);

  const tables = store.all("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name");
  const legacyRows = () => tables.map(({ name }) => store.all('SELECT * FROM "' + name + '" ORDER BY rowid'));
  const before = legacyRows();
  assert.deepEqual(migrate(db, manifest).applied, ['attendance_sessions','attendance_qr_challenges',
    'devices','device_enrollments','device_challenges','device_credentials','device_policy']);
  assert.deepEqual(legacyRows(), before);
  const registry = require('./devices').createDeviceRegistry(store);
  const row = registry.create('old', {label:'Fixture phone'});
  const revision = store.one('PRAGMA schema_version');
  const changes = store.one('SELECT total_changes() AS n');
  assert.deepEqual(migrate(db, manifest).applied, []);
  assert.deepEqual(store.one('PRAGMA schema_version'), revision);
  assert.deepEqual(store.one('SELECT total_changes() AS n'), changes);
  assert.deepEqual(registry.get('old', row.id), row);
  assert.deepEqual(legacyRows(), before);
  assert.equal(store.one('PRAGMA integrity_check').integrity_check, 'ok');
  assert.deepEqual(store.all('PRAGMA foreign_key_check'), []);
});

test('wrong deployment ID blocks device migration before DDL', t => {
  const db = fixture();
  t.after(() => db.close());
  const schema = () => db.prepare('SELECT * FROM sqlite_schema ORDER BY name').all();
  const before = schema();
  assert.throws(() => migrate(db, {...manifest, deploymentId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'}),
    {code:'DATABASE_IDENTITY_MISMATCH'});
  assert.deepEqual(schema(), before);
});

test('an incompatible staff primary key fails before installing the registry', t => {
  const db = fixture();
  t.after(() => db.close());
  db.exec('DROP TABLE staff; CREATE TABLE staff(id INTEGER PRIMARY KEY); INSERT INTO staff VALUES(123)');
  assert.throws(() => migrate(db, manifest), {code:'DEVICE_OWNER_SCHEMA_MISMATCH'});
  assert.equal(db.prepare('SELECT id FROM staff').get().id, 123);
  assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name='devices'").get(), undefined);
});

function legacyDevices(db) {
  // A frozen fixture independent of the current installer.
  db.exec(require('node:fs').readFileSync(require.resolve('../tests/fixtures/devices-6a1.sql'), 'utf8'));
  const insert = db.prepare('INSERT INTO devices(id,owner_staff_id,label) VALUES(?,?,?)');
  for (const label of ['active fixture', 'retired fixture']) {
    insert.run(require('node:crypto').randomUUID(), 'synthetic', label);
  }
  db.exec("UPDATE devices SET status='revoked', revoked_at=updated_at, version=4 WHERE label='retired fixture'");
}

test('6A.1 fixture upgrades in place with preserved identities, versions and timestamps', t => {
  const db = fixture();
  t.after(() => db.close());
  legacyDevices(db);
  const before = db.prepare('SELECT * FROM devices ORDER BY id').all();
  assert.throws(() => migrate(db, {...manifest, deploymentId:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'}),
    {code:'DATABASE_IDENTITY_MISMATCH'});
  assert.deepEqual(db.prepare('SELECT * FROM devices ORDER BY id').all(), before);
  migrate(db, manifest);
  const after = db.prepare('SELECT * FROM devices ORDER BY id').all().map(row => ({...row}));
  assert.deepEqual(after, before.map(row => ({...row, platform:'unknown', device_type:'unknown',
    device_model:null, os_version:null, last_seen_at:null})));
  const revision = db.prepare('PRAGMA schema_version').get();
  const changes = db.prepare('SELECT total_changes() AS n').get();
  assert.deepEqual(migrate(db, manifest).applied, []);
  assert.deepEqual(db.prepare('PRAGMA schema_version').get(), revision);
  assert.deepEqual(db.prepare('SELECT total_changes() AS n').get(), changes);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  for (const [field, value] of [['platform','other'],['device_type','phone'],['device_model','a\nb'],
    ['os_version','x'.repeat(41)],['last_seen_at','invalid']]) {
    assert.throws(() => db.prepare('UPDATE devices SET '+field+'=?').run(value), /constraint/i);
  }
});

test('failed FK postcheck rolls all additive columns back to the populated 6A.1 schema', t => {
  const db = fixture();
  t.after(() => db.close());
  legacyDevices(db);
  db.exec("PRAGMA foreign_keys=OFF; CREATE TABLE dirty(owner TEXT REFERENCES staff(id)); INSERT INTO dirty VALUES('missing'); PRAGMA foreign_keys=ON");
  const before = db.prepare('SELECT * FROM devices ORDER BY id').all();
  assert.throws(() => migrate(db, manifest), {code:'FOREIGN_KEY_CHECK_FAILED'});
  assert.deepEqual(db.prepare('SELECT * FROM devices ORDER BY id').all(), before);
  assert.equal(require('./devices').schemaVersion(db), 1);
});

test('incompatible device schema aborts the whole migration and preserves the conflicting object', t => {
  for (const mode of ['partial table', 'missing index', 'wrong index', 'weak check', 'view', 'unexpected trigger']) {
    const db = fixture();
    t.after(() => db.close());
    if (mode === 'partial table') db.exec("CREATE TABLE devices(id TEXT); INSERT INTO devices VALUES('legacy')");
    else if (mode === 'view') db.exec('CREATE VIEW devices AS SELECT id FROM staff');
    else {
      require('./devices').installSchema(db);
      if (mode === 'unexpected trigger') db.exec('CREATE TRIGGER drift AFTER INSERT ON devices BEGIN DELETE FROM devices; END');
      else if (mode === 'weak check') {
        const sql = db.prepare("SELECT sql FROM sqlite_schema WHERE name='devices'").get().sql;
        db.exec('DROP TABLE devices');
        db.exec(sql.replace("status IN ('pending', 'revoked')", '1'));
        db.exec('CREATE INDEX devices_owner_status ON devices(owner_staff_id, status)');
      } else {
        db.exec('DROP INDEX devices_owner_status');
        if (mode === 'wrong index') db.exec('CREATE INDEX devices_owner_status ON devices(status)');
      }
    }
    const snapshot = () => db.prepare('SELECT * FROM sqlite_schema ORDER BY name').all();
    const before = snapshot();
    assert.throws(() => migrate(db, manifest), {code:'DEVICE_SCHEMA_MISMATCH'}, mode);
    assert.deepEqual(snapshot(), before, mode);
    if (mode === 'partial table') assert.equal(db.prepare('SELECT id FROM devices').get().id, 'legacy');
  }
});

test('populated 6A.2 migrates to enrollment tables without DML or modifying the device schema', t => {
  const db=fixture();
  t.after(()=>db.close());
  require('./devices').installSchema(db);
  db.prepare("INSERT INTO devices(id,owner_staff_id,label,platform) VALUES(?,'synthetic','Fixture','ios')").run(require('node:crypto').randomUUID());
  const snapshot=()=>db.prepare('SELECT * FROM devices').all();
  const devicesBefore=snapshot(), changes=db.prepare('SELECT total_changes() n').get();
  migrate(db,manifest);
  assert.deepEqual(snapshot(),devicesBefore);
  assert.ok(require('./device-enrollment-schema').installed(db));
  const revision=db.prepare('PRAGMA schema_version').get();
  assert.deepEqual(migrate(db,manifest).applied,[]);
  assert.deepEqual(db.prepare('PRAGMA schema_version').get(),revision);
  assert.deepEqual(db.prepare('SELECT total_changes() n').get(),changes);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('partial or drifted enrollment schema blocks migration and rolls back earlier DDL', t => {
  for(const mode of ['partial','altered']) {
    const db=fixture();
    t.after(()=>db.close());
    if(mode==='partial') db.exec('CREATE TABLE device_challenges(id TEXT)');
    else {
      migrate(db,manifest);
      db.exec('DROP INDEX device_credentials_active; CREATE INDEX device_credentials_active ON device_credentials(device_id)');
    }
    const snapshot=()=>db.prepare('SELECT * FROM sqlite_schema ORDER BY name').all(), before=snapshot();
    assert.throws(()=>migrate(db,manifest),{code:'ENROLLMENT_SCHEMA_MISMATCH'});
    assert.deepEqual(snapshot(),before);
  }
});

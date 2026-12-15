const {test}=require('node:test'),assert=require('node:assert/strict');
const {openStore}=require('./store');
const {validateExisting,verifyCopyDatabase}=require('./copy-dev-startup');
const manifest={project:'zt-copy-dev',realm:'company-iam-copy-dev',deploymentId:'12345678-1234-1234-1234-123456789abc'};
function fixture(){
 const store=openStore(':memory:');
 require('./employee-profiles').installSchema(store.db);require('./avatars').installSchema(store.db);
 store.tx(()=>{require('./attendance-sessions').installSchema(store.db);require('./attendance-qr').installSchema(store.db);});
 require('./central-audit').installAuditSchema(store);
 store.db.exec('CREATE TABLE copy_dev_identity(project TEXT,realm TEXT,deployment_id TEXT)');
 store.run('INSERT INTO copy_dev_identity VALUES(?,?,?)',manifest.project,manifest.realm,manifest.deploymentId);
 store.run("INSERT INTO staff(id,username,name,team,role) VALUES('fixture','fixture','Synthetic','A','employee')");
 return store;
}
test('startup store mode creates no schema or seed in an empty fixture',()=>{
 const store=openStore(':memory:',{initialize:false});try{
  assert.equal(store.all("SELECT name FROM sqlite_schema WHERE type='table'").length,0);
  assert.throws(()=>validateExisting(store.db,manifest),/DATABASE_IDENTITY_MISSING/);
  assert.equal(store.all("SELECT name FROM sqlite_schema WHERE type='table'").length,0);
 }finally{store.db.close();}
});
test('startup validation preserves prepared schema and staff without migration',()=>{
 const store=fixture();try{
  const before=JSON.stringify(store.all('SELECT * FROM sqlite_schema ORDER BY name'));
  validateExisting(store.db,manifest);
  assert.equal(JSON.stringify(store.all('SELECT * FROM sqlite_schema ORDER BY name')),before);
  assert.equal(store.one('SELECT COUNT(*) AS n FROM staff').n,1);
 }finally{store.db.close();}
});
test('startup refuses missing schema and wrong deployment without repairing data',()=>{
 const store=fixture();try{
  assert.throws(()=>validateExisting(store.db,{...manifest,deploymentId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'}),/DATABASE_IDENTITY_MISMATCH/);
  store.db.exec('DROP TABLE employee_avatars');
  assert.throws(()=>validateExisting(store.db,manifest),/COPY_DEV_SCHEMA_REQUIRED/);
  assert.equal(store.one("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name='employee_avatars'").n,0);
 }finally{store.db.close();}
});
test('startup rejects missing/original/legacy paths before opening a file',()=>{
 for(const ATTENDANCE_DB of [undefined,'D:/ZeroTrust/backend/data/attendance.sqlite','D:/ZeroTrust - Copy/backend/data/attendance.sqlite'])assert.throws(()=>verifyCopyDatabase({ATTENDANCE_DB}),/COPY_DEV_DATABASE_PATH_REQUIRED/);
});
test('creating production API services on prepared schema performs no migration or seed writes',()=>{
 const store=fixture();try{
  store.schemaInitializationAllowed=false;
  const before=store.one('SELECT total_changes() AS n').n;
  const schema=JSON.stringify(store.all('SELECT * FROM sqlite_schema ORDER BY name'));
  require('./app').createApp({store,identity:{},verify:async()=>{throw Error('No requests in startup fixture');}});
  assert.equal(store.one('SELECT total_changes() AS n').n,before);
  assert.equal(JSON.stringify(store.all('SELECT * FROM sqlite_schema ORDER BY name')),schema);
 }finally{store.db.close();}
});
test('explicit audit migration is identity-checked and idempotent on an independent fixture',()=>{
 const store=openStore(':memory:');try{
  store.db.exec('CREATE TABLE copy_dev_identity(project TEXT,realm TEXT,deployment_id TEXT)');
  store.run('INSERT INTO copy_dev_identity VALUES(?,?,?)',manifest.project,manifest.realm,manifest.deploymentId);
  const {migrateAudit}=require('./copy-dev-migrate');
  assert.throws(()=>migrateAudit(store,{...manifest,project:'original'}),/INVALID_COPY_DEV_MANIFEST/);
  migrateAudit(store,manifest);
  const instance=store.one("SELECT value FROM audit_meta WHERE key='instance'").value;
  migrateAudit(store,manifest);
  assert.equal(store.one("SELECT value FROM audit_meta WHERE key='instance'").value,instance);
  assert.equal(store.one('SELECT COUNT(*) AS n FROM collector_state').n,2);
 }finally{store.db.close();}
});
test('explicit audit migration rolls back schema changes if source schema is incomplete',()=>{
 const store=openStore(':memory:',{initialize:false});try{
  store.db.exec('CREATE TABLE copy_dev_identity(project TEXT,realm TEXT,deployment_id TEXT)');
  store.run('INSERT INTO copy_dev_identity VALUES(?,?,?)',manifest.project,manifest.realm,manifest.deploymentId);
  assert.throws(()=>require('./copy-dev-migrate').migrateAudit(store,manifest));
  assert.equal(store.one("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name='audit_meta'").n,0);
 }finally{store.db.close();}
});

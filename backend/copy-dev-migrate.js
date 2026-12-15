// Explicit migration for an identified copy-dev database; never called by startup.
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const PROJECT='zt-copy-dev',REALM='company-iam-copy-dev';
function fail(code){throw Object.assign(Error(code),{code});}
function validateIdentity(db,manifest){
 if(!manifest||manifest.project!==PROJECT||manifest.realm!==REALM||
   !/^[a-f0-9-]{36}$/.test(manifest.deploymentId||''))fail('INVALID_COPY_DEV_MANIFEST');
 const exists=db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='copy_dev_identity'").get();
 if(!exists)fail('DATABASE_IDENTITY_MISSING');
 const rows=db.prepare('SELECT project,realm,deployment_id FROM copy_dev_identity').all();
 if(rows.length!==1||rows[0].project!==PROJECT||rows[0].realm!==REALM||rows[0].deployment_id!==manifest.deploymentId)fail('DATABASE_IDENTITY_MISMATCH');
}
function migrate(db,manifest){
 validateIdentity(db,manifest);
 db.exec('BEGIN IMMEDIATE');
 try{
  validateIdentity(db,manifest);
  const tables=db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(r=>r.name);
  if(!tables.includes('staff'))fail('STAFF_SCHEMA_MISSING');
  const applied=[];
  const hadControl=tables.includes('governance_tasks'),hadIntegrity=tables.includes('audit_integrity');
  require('./governance-control').installSchema(db);if(!hadControl)applied.push('governance_control');
  require('./audit-integrity').installSchema(db);if(!hadIntegrity)applied.push('audit_integrity');
  for(const [table,module] of [['employee_profiles','./employee-profiles'],['employee_avatars','./avatars']]){
   if(!tables.includes(table)){require(module).installSchema(db);applied.push(table);}
  }
  const attendanceSessions=require('./attendance-sessions');
  const sessionsInstalled=attendanceSessions.installed(db);
  attendanceSessions.installSchema(db);
  if(!sessionsInstalled)applied.push('attendance_sessions');
  if(!require('./attendance-qr').installed(db)){
   require('./attendance-qr').installSchema(db);applied.push('attendance_qr_challenges');
  }
  const expected={employee_profiles:['staff_id','preferred_name','phone','address','birth_date','emergency_contact','job_title','updated_at'],
   employee_avatars:['staff_id','image','revision','window_start','uploads','updated_at']};
  for(const [table,columns] of Object.entries(expected)){
   const found=db.prepare('PRAGMA table_info('+table+')').all();
   if(found.length!==columns.length||columns.some(c=>!found.some(f=>f.name===c))||!found.some(f=>f.name==='staff_id'&&f.pk===1))fail('PROFILE_SCHEMA_MISMATCH');
   for(const column of found){
    const type=column.name==='image'?'BLOB':['revision','window_start','uploads'].includes(column.name)?'INTEGER':'TEXT';
    if(column.type.toUpperCase()!==type||(!['staff_id','image'].includes(column.name)&&column.notnull!==1))fail('PROFILE_SCHEMA_MISMATCH');
   }
   if(!db.prepare('PRAGMA foreign_key_list('+table+')').all().some(f=>f.table==='staff'&&f.from==='staff_id'&&f.to==='id'))fail('PROFILE_SCHEMA_MISMATCH');
   if(table==='employee_avatars'&&!db.prepare('SELECT sql FROM sqlite_schema WHERE name=?').get(table).sql.toLowerCase().replace(/\s/g,'').includes('check(imageisnullorlength(image)<=262144)'))fail('PROFILE_SCHEMA_MISMATCH');
  }
  if(require('./devices').installSchema(db))applied.push('devices');
  if(require('./device-enrollment-schema').installSchema(db))applied.push('device_enrollments','device_challenges','device_credentials');
  if(!require('./device-policy').installed(db)){require('./device-policy').installSchema(db);applied.push('device_policy');}
  if(db.prepare('PRAGMA foreign_key_check').all().length)fail('FOREIGN_KEY_CHECK_FAILED');
  db.exec('COMMIT');return {status:'PASS',applied};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
function checkedFile(file){
 const root=path.resolve('D:/IAM-ZeroTrust/.local/copy-dev');
 const target=path.resolve(file),relative=path.relative(root,target);
 if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))fail('PATH_NOT_COPY_DEV');
 for(let item=target;;item=path.dirname(item)){
  const stat=fs.lstatSync(item);
  if(stat.isSymbolicLink()||fs.realpathSync(item)!==item)fail('REDIRECTED_PATH');
  if(item===path.dirname(root))break;
 }
 if(!fs.statSync(target).isFile())fail('NOT_A_FILE');return target;
}
function migrateAudit(store,manifest){
 validateIdentity(store.db,manifest);
 return store.tx(()=>{
  validateIdentity(store.db,manifest);
  require('./central-audit').installAuditSchema({...store,tx:fn=>fn()});
  return {status:'PASS',schema:'audit-projection-2'};
 });
}
function main(){
 if(process.argv.slice(2).join(' ')!=='apply')fail('USE_EXPLICIT_APPLY');
 const root='D:/IAM-ZeroTrust/.local/copy-dev';
 const manifest=JSON.parse(fs.readFileSync(checkedFile(root+'/manifest.json'),'utf8'));
 const filename=checkedFile(root+'/backend/attendance.sqlite');
 // Verify read-only before opening for writing; verify again inside the transaction.
 const reader=new DatabaseSync(filename,{readOnly:true});
 try{validateIdentity(reader,manifest);}finally{reader.close();}
 const db=new DatabaseSync(filename);try{db.exec('PRAGMA foreign_keys=ON');console.log(JSON.stringify(migrate(db,manifest)));}finally{db.close();}
}
if(require.main===module){try{main();}catch(error){console.error(JSON.stringify({status:'BLOCKED',code:['INVALID_COPY_DEV_MANIFEST','DATABASE_IDENTITY_MISSING','DATABASE_IDENTITY_MISMATCH','PATH_NOT_COPY_DEV','REDIRECTED_PATH','PROFILE_SCHEMA_MISMATCH','DEVICE_SCHEMA_MISMATCH','ENROLLMENT_SCHEMA_MISMATCH','DEVICE_OWNER_SCHEMA_MISMATCH','STAFF_SCHEMA_MISSING','FOREIGN_KEY_CHECK_FAILED','USE_EXPLICIT_APPLY'].includes(error.code)?error.code:'MIGRATION_UNAVAILABLE'}));process.exitCode=1;}}
module.exports={migrate,migrateAudit,validateIdentity,checkedFile};

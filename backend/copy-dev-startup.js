// Verify an existing database read-only. No initialization, seed or migration here.
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {checkedFile,validateIdentity}=require('./copy-dev-migrate');
function validateExisting(db,manifest){
 validateIdentity(db,manifest);
 validateBaseSchema(db);
 if(!require('./attendance-sessions').installed(db)||!require('./attendance-qr').installed(db))throw Error('COPY_DEV_ATTENDANCE_SCHEMA_REQUIRED');
}
function validateBaseSchema(db){
 for(const [table,columns] of Object.entries({
  staff:['id','username','role','team','governance_state','identity_source','mfa_required'],
  attendance:['id','user_id','day'],corrections:['id','user_id','status'],events:['id','decision'],
  actions:['id','state'],employee_profiles:['staff_id','updated_at'],employee_avatars:['staff_id','revision','image'],
  audit_meta:['key','value'],audit_outbox:['seq','payload'],audit_delivery:['id'],collector_state:['name'],
 })){
  const found=db.prepare('PRAGMA table_info('+table+')').all();
  if(columns.some(name=>!found.some(c=>c.name===name)))throw Error('COPY_DEV_SCHEMA_REQUIRED');
 }
 if(!db.prepare('SELECT 1 FROM staff LIMIT 1').get())throw Error('COPY_DEV_INITIALIZATION_REQUIRED');
 if(db.prepare("SELECT value FROM audit_meta WHERE key='projection_version'").get()?.value!=='2'||!db.prepare("SELECT value FROM audit_meta WHERE key='instance'").get()?.value)throw Error('AUDIT_SCHEMA_REQUIRED');
 for(const table of ['events','identity_events'])if(!db.prepare("SELECT name FROM sqlite_schema WHERE type='trigger' AND name=?").get('audit_'+table+'_insert'))throw Error('AUDIT_SCHEMA_REQUIRED');
 for(const name of ['keycloak','keycloak-admin'])if(!db.prepare('SELECT name FROM collector_state WHERE name=?').get(name))throw Error('COLLECTOR_SCHEMA_REQUIRED');
}
function verifyCopyDatabase(env){
 const root=path.resolve(__dirname,'../.local/copy-dev');
 const databasePath=path.join(root,'backend/attendance.sqlite');
 if(!env.ATTENDANCE_DB||path.resolve(env.ATTENDANCE_DB)!==databasePath)throw Error('COPY_DEV_DATABASE_PATH_REQUIRED');
 const manifest=JSON.parse(fs.readFileSync(checkedFile(path.join(root,'manifest.json')),'utf8'));
 checkedFile(databasePath);
 const db=new DatabaseSync(databasePath,{readOnly:true});
 try{validateExisting(db,manifest);}finally{db.close();}
 return {databasePath,manifest};
}
module.exports={verifyCopyDatabase,validateExisting,validateBaseSchema};

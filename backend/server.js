const path = require('node:path');
const { preflight, openVerifiedStore } = require('./bootstrap');
const { createApp } = require('./app');
const { keycloakAdmin } = require('./keycloak-admin');
const { createVerifier, sessionChecker, accountChecker } = require('./auth');
const { directoryScheduleEnabled, startDirectorySchedule } = require('./directory-schedule');
function requireCopyProfile(){
  if (process.env.ZT_APP_PROFILE !== undefined && process.env.ZT_APP_PROFILE !== 'copy-dev') throw Error('COPY_DEV_PROFILE_REQUIRED');
}
async function start({checkOnly=process.argv.includes('--check-bootstrap')}={}) {
  requireCopyProfile();
  const issuer = (process.env.KEYCLOAK_ISSUER || '').replace(/\/$/, '');
  const deployment=require('./unified-origin').unifiedDeployment(process.env);
  const database=require('./copy-dev-startup').verifyCopyDatabase(process.env);
  const audience = process.env.API_AUDIENCE;
  if (!issuer || !audience || !process.env.FRONTEND_ORIGIN) throw new Error('Missing backend environment configuration');
  const schedule = directorySettings(process.env);
  const staffFile = path.resolve(__dirname,'../.local/copy-dev/backend/staff.json');
  if(!process.env.STAFF_FILE||path.resolve(process.env.STAFF_FILE)!==staffFile)throw Error('COPY_DEV_STAFF_PATH_REQUIRED');
  if(require('node:fs').existsSync(staffFile))require('./copy-dev-migrate').checkedFile(staffFile);
  const internalIssuer=process.env.KEYCLOAK_INTERNAL_ISSUER;
  if(internalIssuer!=='http://127.0.0.1:18080/realms/company-iam-copy-dev')throw Error('COPY_DEV_INTERNAL_ISSUER_REQUIRED');
  const identity=keycloakAdmin({issuer:internalIssuer,clientId:process.env.KEYCLOAK_ADMIN_CLIENT_ID || 'attendance-control',clientSecret:process.env.KEYCLOAK_ADMIN_CLIENT_SECRET});
  const plan=await preflight({databasePath:database.databasePath,staffFile,identity});
  if(checkOnly){console.log('Bootstrap identity check passed; no database writes.');return;}
  require('./copy-dev-startup').verifyCopyDatabase(process.env);
  const store=openVerifiedStore(plan,{initialize:false});
  try{require('./copy-dev-startup').validateExisting(store.db,database.manifest);}catch(error){store.db.close();throw error;}
  const attendanceQrPolicy={profile:'copy-dev',issuer,deploymentId:database.manifest.deploymentId,multiPunch:true,
    lanCidr:process.env.COPY_DEV_LAN_ORIGIN?process.env.NHIP_QR_LAN_CIDR:undefined};
  return serve({env:process.env,store,deployment,issuer,internalIssuer,identity,schedule,attendanceQrPolicy});
}

function directorySettings(env) {
  const directoryInterval=Number(env.DIRECTORY_SYNC_INTERVAL_SECONDS || 300);
  if(!Number.isInteger(directoryInterval)||directoryInterval<60||directoryInterval>86400)throw Error('DIRECTORY_SYNC_INTERVAL_SECONDS must be 60–86400');
  const directoryPeriodicEnabled=directoryScheduleEnabled(env.DIRECTORY_SYNC_ENABLED);
  return {directoryInterval,directoryPeriodicEnabled};
}

async function serve({env,store,deployment,issuer,internalIssuer,identity,schedule,avatarDatabase,attendancePolicy,attendanceQrPolicy,beforeWrite}) {
  const {directoryInterval,directoryPeriodicEnabled}=schedule;
  const { createRemoteJWKSet } = await import('jose');
  const jwks = createRemoteJWKSet(new URL(`${internalIssuer}/protocol/openid-connect/certs`));
  const recoverActions=()=>store.run("UPDATE actions SET state='partial',message='Backend restarted before remote confirmation; retry the action.' WHERE state='pending'");
  if(beforeWrite)store.tx(()=>{beforeWrite();recoverActions();});
  else recoverActions();
  const app = createApp({ store, avatarDatabase, attendancePolicy, attendanceQrPolicy, origin: deployment.origins,
    verify: await createVerifier({issuer,jwks,clients:deployment.clients}),
    issuer,identity,checkSession:sessionChecker(identity,{ttl:0}),checkAccount:accountChecker(identity,{ttl:0}),
    directoryOptions:{providerId:env.DIRECTORY_COMPONENT_ID || '',intervalSeconds:directoryInterval},
    centralAuditOptions:{url:env.AUDIT_SERVICE_URL || '',token:env.AUDIT_SERVICE_TOKEN || ''},
    collectorOptions:{sourceRetentionDays:Number(env.KEYCLOAK_EVENTS_RETENTION_DAYS || 7)},
  });
  const server = app.listen(Number(env.PORT || 3001),'127.0.0.1',()=>console.log(`Attendance API: http://localhost:${env.PORT || 3001}`));
  const collect=()=>app.locals.identityCollector.collect().catch(()=>console.error('Identity event collection unavailable; will retry.'));
  const central=()=>{app.locals.centralAudit.deliver().catch(()=>console.error('Audit outbox unavailable.'));app.locals.centralAudit.adminCollector.collect().catch(()=>console.error('Admin event collector unavailable; retry retained.'));};
  central();const centralTimer=setInterval(central,30000);centralTimer.unref();
  collect();const collectorTimer=setInterval(collect,30000);collectorTimer.unref();
  const directoryTimer=startDirectorySchedule(app.locals.directory,{enabled:directoryPeriodicEnabled,intervalSeconds:directoryInterval});
  console.log('Periodic LDAP sync: '+(directoryPeriodicEnabled?'enabled':'disabled (runtime)'));
  function retention(){
    const days=Number(env.AUDIT_RETENTION_DAYS || 0);
    if(!Number.isInteger(days)||days<1||days>3650)return;
    const cutoff=new Date(Date.now()-days*86400000).toISOString();
    try{require('./retention').pruneAudit(store,cutoff);}catch{console.error('Audit retention unavailable; existing records preserved by transaction.');}
  }
  const retentionTimer=setInterval(retention,86400000);retentionTimer.unref();
  const governanceTimer=setInterval(()=>{try{require('./governance-control').remindOverdue(store);}catch{console.error('GOVERNANCE_REMINDER_UNAVAILABLE');}},60000);governanceTimer.unref();
  const close=()=>{clearInterval(governanceTimer);clearInterval(centralTimer);clearInterval(collectorTimer);clearInterval(retentionTimer);clearInterval(directoryTimer);server.close(()=>{store.db.close();process.exit(0);});};
  process.on('SIGINT',close);process.on('SIGTERM',close);
}
if(require.main===module){
  async function main(){
    requireCopyProfile();
    require('dotenv').config({path:process.env.IAM_BACKEND_ENV || path.join(__dirname,'.env')});
    await start();
  }
  main().catch(e=>{console.error('Attendance API startup failed:',e.message);process.exitCode=1;});
}
module.exports={start,serve,directorySettings};

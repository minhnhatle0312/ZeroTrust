// Restricted to a newly created, explicitly approved machine-2 lab.
const fs=require('node:fs'),path=require('node:path');
const init=require('../backend/copy-dev-initialize');
const provision=require('./copy_dev_initialize');
const dir=path.resolve(__dirname,'../.local/copy-dev');
const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
async function main(){
 const manifest=read('manifest.json'), lab=read('machine2.json');
 if(lab.id!==manifest.deploymentId||lab.state!=='creating'||process.env.M2_CONFIRM!==lab.id)throw Error();
 const env=require('../backend/node_modules/dotenv').parse(fs.readFileSync(path.join(dir,'backend.env')));
 const issuer=init.EXPECTED_ISSUER;
 if(env.KEYCLOAK_INTERNAL_ISSUER!==issuer)throw Error();
 const {bootstrapIdentity}=require('../backend/keycloak-admin').keycloakAdmin({issuer,clientId:'copy-dev-control',clientSecret:env.KEYCLOAK_ADMIN_CLIENT_SECRET,redirect:'error'});
 const accounts=read('keycloak/realm.json').users.map(u=>({id:u.id,username:u.username,role:u.realmRoles[0],roles:u.realmRoles,requiredActions:u.requiredActions,enabled:u.enabled}));
 const inputs={manifest,staff:read('backend/proposed-staff.json'),accounts,identity:{issuer,bootstrapIdentity},
   databasePath:path.join(dir,'backend/attendance.sqlite'),admin01Approval:read('machine2-approval.json')};
 provision.assertTargetAbsent(inputs.databasePath);
 const options={approveAdmin01LocalTest:true};
 const plan=await init.verifyCopyDevIdentities({...inputs,...options});
 await provision.applyNewDatabase(inputs,plan,options);
}
main().catch(e=>{console.error('M2_INIT_BLOCKED',/^[A-Z0-9_]+$/.test(e.code||'')?e.code:'CHECK_LOCAL_SETUP');process.exitCode=1});


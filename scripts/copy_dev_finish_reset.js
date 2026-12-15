// Complete only the explicitly requested, freshly rebuilt Copy-Dev deployment.
const fs=require('node:fs'),path=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const root=path.resolve(__dirname,'..'),target=path.join(root,'.local/copy-dev');
const hash=x=>createHash('sha256').update(x).digest('hex');
const fail=code=>{throw Error(code);};
async function main(){
 const receipt=path.resolve(process.argv[2]||'');
 const base=path.join(root,'.local/copy-dev-backups')+path.sep;
 if(!receipt.startsWith(base)||path.basename(receipt)!=='reset-state.json'||fs.realpathSync(receipt)!==receipt)fail('INVALID_RECEIPT');
 const folder=path.dirname(receipt),state=JSON.parse(fs.readFileSync(receipt));
 if(state.project!=='zt-copy-dev'||state.stage!=='accounts-configured')fail('RESET_STATE_INVALID');
 const env=require('../backend/node_modules/dotenv').parse(fs.readFileSync(path.join(target,'backend.env')));
 const proof=JSON.parse(fs.readFileSync(path.join(folder,'directory-evidence.json')));
 const identity=require('../backend/keycloak-admin').keycloakAdmin({issuer:env.KEYCLOAK_INTERNAL_ISSUER,
   clientId:env.KEYCLOAK_ADMIN_CLIENT_ID,clientSecret:env.KEYCLOAK_ADMIN_CLIENT_SECRET});
 const expected=JSON.parse(fs.readFileSync(path.join(target,'backend/proposed-staff.json')));
 for(const user of expected){
   const actual=await identity.bootstrapIdentity(user.username);
   if(actual.id!==user.id||!actual.enabled||actual.federated||actual.roles.length!==1||actual.roles[0]!==user.role)fail('LOCAL_IDENTITY_MISMATCH');
 }
 const provider=await identity.directoryProvider(proof.providerId);
 if(!provider.enabled||provider.editMode!=='READ_ONLY'||provider.cachePolicy!=='NO_CACHE')fail('DIRECTORY_POLICY_MISMATCH');
 const paths=require('../directory/directory-config.json').mappings;
 const observed=[];
 for(const row of proof.users){
   const actual=await identity.directoryUser(row.id,paths.map(m=>m.keycloakPath));
   const mapped=paths.filter(m=>actual.groups.some(g=>g.path===m.keycloakPath&&g.roles.includes(m.role)));
   if(actual.username!==row.username||actual.entryUuid!==row.entryUuid||actual.providerId!==proof.providerId||
      !actual.enabled||!actual.mfaRequired||actual.sourceStatus!=='active'||actual.directRoles.length||mapped.length!==1)fail('LDAP_IDENTITY_MISMATCH');
   observed.push({...actual,role:mapped[0].role});
 }
 const dbPath=path.join(target,'backend/attendance.sqlite');
 const store=require('../backend/store').openStore(dbPath,{initialize:false});
 try{
   const manifest=JSON.parse(fs.readFileSync(path.join(target,'manifest.json')));
   require('../backend/copy-dev-startup').validateExisting(store.db,manifest);
   if(store.one('SELECT COUNT(*) AS n FROM staff').n!==6||store.one('SELECT COUNT(*) AS n FROM attendance').n!==0)fail('NOT_FRESH_DATABASE');
   const binding=require('../backend/identity-bindings');
   store.tx(()=>{
     if(!binding.presence(store))binding.installSchema(store.db);
     const batch=randomUUID(),stamp=new Date().toISOString(),seconds=Math.floor(Date.now()/1000);
     store.run('INSERT INTO identity_link_batches(id,plan_hash,manifest_hash,verified_at,evidence_ref) VALUES(?,?,?,?,?)',
       batch,hash(JSON.stringify(observed)),hash(JSON.stringify(manifest)),stamp,'copy-dev-reset:'+batch);
     for(const user of expected)store.run('UPDATE staff SET disabled=0,mfa_required=1,email=? WHERE id=?',user.username+'@copy-dev.invalid',user.id);
     for(const user of observed){
       store.run(`INSERT INTO staff(id,username,name,email,team,role,disabled,mfa_required,identity_source,directory_provider_id,directory_status,directory_groups,directory_synced_at)
         VALUES(?,?,?,?,?,?,0,1,'ldap',?,'active',?,?)`,user.id,user.username,user.name,user.email,user.team,user.role,proof.providerId,JSON.stringify(user.groups.map(g=>g.path)),stamp);
       store.run(`INSERT INTO staff_identity_bindings(issuer,subject,staff_id,provider_id,source_instance,entry_uuid,state,valid_from,batch_id)
         VALUES(?,?,?,?,?,?,'active',?,?)`,env.KEYCLOAK_ISSUER,user.id,user.id,proof.providerId,manifest.deploymentId,user.entryUuid,seconds,batch);
     }
     binding.validateStoredBindings(store);
   });
   const bindings=binding.createIdentityBindings({store,issuer:env.KEYCLOAK_ISSUER,providerId:proof.providerId});
   const directory=require('../backend/directory').createDirectory({store,identity,bindings,issuer:env.KEYCLOAK_ISSUER,providerId:proof.providerId});
   const job=directory.queue({note:'Dong bo sau reset Copy-Dev theo yeu cau nguoi dung.'});
   let result;
   for(let attempt=0;attempt<120;attempt++){
     await new Promise(r=>setTimeout(r,500));result=store.one('SELECT * FROM directory_sync_jobs WHERE id=?',job.id);
     if(!['pending','running'].includes(result.state))break;
   }
   if(result?.state!=='synced'||result.error_count)fail('DIRECTORY_SYNC_NOT_COMPLETE');
   env.DIRECTORY_COMPONENT_ID=proof.providerId;env.DIRECTORY_SYNC_ENABLED='true';
   fs.writeFileSync(path.join(folder,'backend-runtime.env'),Object.entries(env).map(([k,v])=>k+'='+v).join('\n')+'\n',{flag:'wx'});
   state.stage='complete';fs.writeFileSync(receipt,JSON.stringify(state));
   console.log('RESET_COMPLETE: local=6 ldap=3 directory=SYNCED MFA=required');
 }finally{store.db.close();}
}
main().catch(()=>{console.error('RESET_FINISH_BLOCKED');process.exitCode=1;});

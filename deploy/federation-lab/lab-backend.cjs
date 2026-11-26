'use strict';
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {backend,base,issuer,callback,check,credentials,proof,jose}=require('./common.cjs');
async function main(){
  const s=credentials();
  const identity=backend('./keycloak-admin').keycloakAdmin({issuer,clientId:'lab-control',clientSecret:s.control});
  for(const u of s.staff){
    const actual=await identity.bootstrapIdentity(u.username);
    check(actual.id===u.id && actual.enabled && !actual.federated && actual.roles.length===1 &&
      actual.roles[0]===u.role,'LAB_LOCAL_IDENTITY');
  }
  const file=path.join(base,'state','attendance.sqlite');
  const existing=fs.existsSync(file);
  if(existing){
    check(fs.realpathSync(file)===file,'LAB_SQLITE_PATH');
    const reader=new DatabaseSync(file,{readOnly:true});
    try{check(reader.prepare('SELECT instance FROM lab_identity').get()?.instance===s.instance,'LAB_DB_IDENTITY');}
    finally{reader.close();}
  }else{fs.closeSync(fs.openSync(file,'wx'));}
  const store=backend('./store').openStore(file);
  if(!existing)store.tx(()=>{
    store.db.exec('CREATE TABLE lab_identity(instance TEXT PRIMARY KEY)');
    store.run('INSERT INTO lab_identity VALUES(?)',s.instance);
    for(const u of s.staff)store.run('INSERT INTO staff(id,username,name,team,role,mfa_required) VALUES(?,?,?,?,?,1)',
      u.id,u.username,'Lab '+u.role,'Lab Team',u.role);
    backend('./employee-profiles').installSchema(store.db);
    backend('./avatars').installSchema(store.db);
  });
  const {createVerifier,sessionChecker,accountChecker}=backend('./auth');
  const jwks=(await jose()).createRemoteJWKSet(new URL(issuer+'/protocol/openid-connect/certs'));
  const app=backend('./app').createApp({store,identity,issuer,origin:new URL(callback).origin,
    verify:await createVerifier({issuer,jwks,clients:{'employee-portal':'employee-api'}}),
    checkAccount:accountChecker(identity,{ttl:0}),checkSession:sessionChecker(identity,{ttl:0}),
    directoryOptions:{providerId:s.provider},centralAuditOptions:{url:'http://127.0.0.1:28090',token:s.AUDIT_SERVICE_TOKEN}});
  const server=http.createServer((req,res)=>{
    const nonce=/^\/lab-proof\/([a-f0-9]{48})$/.exec(req.url);
    if(nonce){res.end(proof(s,nonce[1]));return;}
    app(req,res);
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(23001,'127.0.0.1',resolve));
  console.log('LAB_BACKEND_LISTENING');
  const timer=setInterval(async()=>{
    try{await app.locals.identityCollector.collect();await app.locals.centralAudit.deliver();}
    catch{console.error('LAB_AUDIT_RETRY');}
  },5000);
  function close(){clearInterval(timer);server.close(()=>{store.db.close();process.exit(0);});}
  process.once('SIGINT',close);process.once('SIGTERM',close);
}
main().catch(e=>{console.error('BLOCKED',e.labCode||'LAB_BACKEND_START');process.exitCode=2;});

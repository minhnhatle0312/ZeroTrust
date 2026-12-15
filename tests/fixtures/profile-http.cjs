const {openStore}=require('../../backend/store');
const {createApp}=require('../../backend/app');
const {installSchema}=require('../../backend/employee-profiles');
const NOW=new Date('2026-11-20T12:00:00Z');
async function fixture(migrate=true,{verify,now=()=>NOW,checkSession,attendancePolicy}={}) {
  const store=openStore(':memory:');
  if(migrate)installSchema(store.db);
  for(const role of ['employee','manager','admin','auditor'])
    store.run('INSERT INTO staff(id,username,name,team,role) VALUES(?,?,?,?,?)',role,role,'Fixture Person','Fixture Team',role);
  const app=createApp({store,now,checkSession,attendancePolicy,identity:{async accountAuthority(id){return {id,providerId:null,roles:[id]};}},rateLimit:10000,
    verify:verify||(async token=>JSON.parse(Buffer.from(token,'base64url').toString()))});
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  async function request(role,path,method='GET',body,azp) {
    const token=Buffer.from(JSON.stringify({sub:role,azp,iat:NOW.getTime()/1000+1,realm_access:{roles:[role]}})).toString('base64url');
    const response=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method,
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,body:await response.json()};
  }
  return {store,app,baseUrl:`http://127.0.0.1:${server.address().port}`,request,async close(){await new Promise(resolve=>server.close(resolve));store.db.close();}};
}
module.exports={fixture};

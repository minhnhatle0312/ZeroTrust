function unifiedOrigin(env){
 const origin=env.UNIFIED_FRONTEND_ORIGIN;
 if(!origin)return [];
 if(env.COPY_DEV_LAN_ORIGIN){
  const value=env.COPY_DEV_LAN_ORIGIN;
  if(!/^https:\/\/(?:\d{1,3}\.){3}\d{1,3}:15443$/.test(value))throw Error('COPY_DEV_LAN_ORIGIN_INVALID');
  const u=new URL(value),p=u.hostname.split('.').map(Number);
  if(u.origin!==value||p.some(n=>n>255)||!(p[0]===10||p[0]===172&&p[1]>=16&&p[1]<=31||p[0]===192&&p[1]===168)||origin!==value||env.KEYCLOAK_ISSUER!==value+'/realms/company-iam-copy-dev')throw Error('COPY_DEV_LAN_ORIGIN_INVALID');
  return [origin];
 }
 const issuers=['http://localhost:18080/realms/company-iam-copy-dev','http://localhost:15175/realms/company-iam-copy-dev'];
 if(origin!=='http://localhost:15175'||!issuers.includes(env.KEYCLOAK_ISSUER))throw Error('UNIFIED_ORIGIN_REQUIRES_COPY_DEV');
 return [origin];
}
function unifiedDeployment(env){
 const origins=unifiedOrigin(env);
 if(origins.length!==1||env.FRONTEND_ORIGIN!==origins[0]||env.API_AUDIENCE!=='employee-api')throw Error('UNIFIED_DEPLOYMENT_REQUIRED');
 if(env.SECURITY_FRONTEND_ORIGIN&&env.SECURITY_FRONTEND_ORIGIN!==origins[0])throw Error('LEGACY_FRONTEND_ORIGIN_DENIED');
 return {origins,clients:{'employee-portal':'employee-api'}};
}
module.exports={unifiedOrigin,unifiedDeployment};

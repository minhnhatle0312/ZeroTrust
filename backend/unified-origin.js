function unifiedOrigin(env){
 const origin=env.UNIFIED_FRONTEND_ORIGIN;
 if(!origin)return [];
 if(origin!=='http://localhost:15175'||env.KEYCLOAK_ISSUER!=='http://localhost:18080/realms/company-iam-copy-dev')throw Error('UNIFIED_ORIGIN_REQUIRES_COPY_DEV');
 return [origin];
}
function unifiedDeployment(env){
 const origins=unifiedOrigin(env);
 if(origins.length!==1||env.FRONTEND_ORIGIN!==origins[0]||env.API_AUDIENCE!=='employee-api')throw Error('UNIFIED_DEPLOYMENT_REQUIRED');
 if(env.SECURITY_FRONTEND_ORIGIN&&env.SECURITY_FRONTEND_ORIGIN!==origins[0])throw Error('LEGACY_FRONTEND_ORIGIN_DENIED');
 return {origins,clients:{'employee-portal':'employee-api'}};
}
module.exports={unifiedOrigin,unifiedDeployment};

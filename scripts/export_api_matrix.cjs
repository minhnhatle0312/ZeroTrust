// Offline metadata only; the isolated preloader must be supplied by the caller.
const fs=require('node:fs'),path=require('node:path');
const {fixture}=require('../tests/fixtures/profile-http.cjs');
const {apiPolicyMap}=require('../backend/api-policy-map');
if(!process.env.IAM_TEST_ROOT)throw Error('Isolated test root required');
function scope(route){
 const p=route.path;
 if(!route.authenticated)return 'Public health/readiness; no business records';
 if(p.startsWith('/api/me/device-enrollments/')||p.endsWith('/:id/enrollments')||p.endsWith('/credentials/:keyId/revoke'))return 'Authenticated owner only; one-use enrollment and session-bound P-256 proof; revocation requires current version';
 if(p==='/api/me/devices'||p.startsWith('/api/me/devices/'))return 'Own devices via authenticated staff ID, including Admin and Auditor; mutations cannot assign owner or trust; rename/revoke require current version';
 if(p.startsWith('/api/me/')||p==='/api/profile'||p.startsWith('/api/attendance'))return 'Authenticated staff only; identity comes from verified claims/binding, never client userId';
 if(p==='/api/team')return 'Manager: own team; Admin: all teams; userId filter must be in scope';
 if(p.startsWith('/api/corrections'))return route.method==='PATCH'?'Manager own team/Admin; no self-review; pending state required':'Own requests only; cancel requires owner and pending state';
 if(p.startsWith('/api/notifications'))return 'Notification visibility by owner/role/team; read markers belong to authenticated staff';
 if(p.startsWith('/api/admin/users'))return 'Admin; handler-specific protected target, identity binding, version and MFA requirements';
 if(p.startsWith('/api/governance/'))return 'Approver scope and separation of duties; state/version checks in governance handler';
 if(p.startsWith('/api/access/'))return 'Effective grant and resource policy; authenticated identity only';
 if(p.startsWith('/api/security/'))return 'Declared monitoring/admin roles; handler-specific record/version/workflow checks; Auditor writes only where explicitly granted';
 return 'Declared role; see registered handler for data scope';
}
(async()=>{
 const f=await fixture();try{
  const rows=apiPolicyMap(f.app).map(route=>({...route,scope:scope(route),
   authenticationFailure:route.authenticated?401:null,
   excludedRoleStatus:route.explicitRoleGuard?403:null,
   audit:route.authenticated?'ALLOW via send/mutate on success; DENY via error handler; no bearer/body/query secrets':'No business audit',
   businessStatuses:'Success and 400/403/404/409/429/503 depend on handler, valid fixture and service state; not blanket ALLOW coverage'}));
  fs.writeFileSync(path.join(process.env.IAM_TEST_ROOT,'api-security-matrix.json'),JSON.stringify(rows,null,2)+'\n');
  console.log('API matrix: '+rows.filter(r=>r.authenticated).length+' protected pairs; '+rows.filter(r=>!r.authenticated).length+' public GET routes');
 }finally{await f.close();}
})().catch(error=>{console.error('Offline API matrix generation failed:',error.stack);process.exitCode=1;});

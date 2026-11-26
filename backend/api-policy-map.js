// Read the registered Express routes. This is documentation/test metadata,
// never a replacement for the handlers' authorization and object checks.
function apiPolicyMap(app){
 return app.router.stack.filter(layer=>layer.route).flatMap(({route})=>{
  const guards=route.stack.map(layer=>layer.handle.allowedRoles).filter(Boolean);
  const roles=['employee','manager','admin','auditor'].filter(role=>guards.every(list=>list.includes(role)));
  return Object.keys(route.methods).map(method=>({method:method.toUpperCase(),path:route.path,
   authenticated:route.path.startsWith('/api/'),roles,explicitRoleGuard:guards.length>0}));
 });
}
module.exports={apiPolicyMap};

// A successful read is specific to one subject and one operation. Never cache it
// or infer effective roles from the request, username or local staff record.
function denied(code, status) {
  throw Object.assign(new Error(code), {code, status});
}

async function remoteAuthority(identity, principal) {
  let state;
  try { state = await identity.accountAuthority(principal.subject); }
  catch(error) {
    const status=error?.status||error?.httpStatus;
    denied(status===401||status===403?'IDENTITY_ADMIN_PERMISSION_MISSING':'IDENTITY_UNAVAILABLE',503);
  }
  if (!state || state.id !== principal.subject || !Array.isArray(state.roles) ||
      !state.roles.every(role => typeof role === 'string' && role.trim() !== '')) {
    denied('IDENTITY_UNAVAILABLE', 503);
  }
  if (state.providerId !== principal.providerId ||
      (principal.providerId && state.entryUuid !== principal.entryUuid)) {
    denied('IDENTITY_LINK_CONFLICT', 403);
  }
  return state.roles;
}

async function requireRemoteNonAdmin(identity, principal) {
  const roles = await remoteAuthority(identity, principal);
  if (roles.includes('admin')) denied('PROTECTED_ADMIN', 403);
  return roles;
}

async function managementTarget(identity, bindings, id) {
  const {staff, principal} = bindings.forStaff(id);
  if (staff.role === 'admin') denied('PROTECTED_ADMIN', 403);
  const roles = await requireRemoteNonAdmin(identity, principal);
  const current = bindings.unchanged(principal).staff;
  if (current.role === 'admin') denied('PROTECTED_ADMIN', 403);
  return {staff: current, roles, principal};
}

module.exports = {managementTarget, requireRemoteNonAdmin, remoteAuthority};

// Display a short entry URL only. OIDC state/nonce/PKCE and the form action stay
// untouched: Keycloak still validates the original authentication request.
// Reloading /login deliberately restarts admission through the application.
if(window.location.pathname.startsWith('/realms/company-iam-copy-dev/')){
  window.history.replaceState(window.history.state,'','/login');
}

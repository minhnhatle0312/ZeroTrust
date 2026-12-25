package vn.nhip;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.*;
import org.keycloak.authentication.*;
import org.keycloak.credential.CredentialModel;
import org.keycloak.models.*;
import org.keycloak.sessions.CommonClientSessionModel.ExecutionStatus;
import org.keycloak.util.JsonSerialization;

/** Server-side browser credentials: never accept a user attribute as device proof. */
final class BrowserTrust implements Authenticator {
    static final String TYPE="nhip-trusted-browser", COOKIE="__Host-nhip_browser";
    static final int TTL=30*24*60*60;
    private final boolean register;
    BrowserTrust(boolean register){this.register=register;}
    static String digest(String value) throws Exception {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(
            MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    }
    static boolean equal(String a,String b){
        return a!=null && b!=null && MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8),b.getBytes(StandardCharsets.UTF_8));
    }
    static String factors(UserModel user) throws Exception {
        var values=user.credentialManager().getStoredCredentialsStream()
            .filter(c->"password".equals(c.getType())||"otp".equals(c.getType()))
            .sorted(Comparator.comparing(CredentialModel::getId))
            .map(c->c.getId()+":"+c.getCredentialData()+":"+c.getSecretData()).toList();
        return digest(String.join("|",values));
    }
    static boolean successful(AuthenticationFlowContext c,String provider){
        return c.getAuthenticationSession().getExecutionStatus().entrySet().stream().anyMatch(e->{
            var execution=c.getRealm().getAuthenticationExecutionById(e.getKey());
            return e.getValue()==ExecutionStatus.SUCCESS && execution!=null && provider.equals(execution.getAuthenticator());
        });
    }
    static boolean eligible(AuthenticationFlowContext c){
        return "company-iam-copy-dev".equals(c.getRealm().getName())
            && "employee-portal".equals(c.getAuthenticationSession().getClient().getClientId())
            && "https".equals(c.getUriInfo().getBaseUri().getScheme())
            && c.getUser()!=null && c.getUser().isEnabled()
            && !"false".equals(c.getUser().getFirstAttribute("nhip.browser.remember.enabled"))
            && c.getUser().credentialManager().isConfiguredFor("otp")
            && c.getUser().getRequiredActionsStream().findAny().isEmpty()
            && successful(c,"auth-username-password-form");
    }
    @SuppressWarnings("unchecked")
    boolean valid(AuthenticationFlowContext c) throws Exception {
        var cookie=c.getHttpRequest().getHttpHeaders().getCookies().get(COOKIE);
        if(cookie==null||cookie.getValue().length()>200)return false;
        String[] parts=cookie.getValue().split("\\.");
        if(parts.length!=2||!parts[0].matches("[a-zA-Z0-9-]{1,80}")||!parts[1].matches("[a-zA-Z0-9_-]{43}"))return false;
        var stored=c.getUser().credentialManager().getStoredCredentialById(parts[0]);
        if(stored==null||!TYPE.equals(stored.getType()))return false;
        Map<String,Object> data=JsonSerialization.readValue(stored.getCredentialData(),Map.class);
        Map<String,Object> secret=JsonSerialization.readValue(stored.getSecretData(),Map.class);
        long now=System.currentTimeMillis()/1000;
        long expires=((Number)data.get("expires")).longValue();
        return expires>now && expires<=now+TTL
            && equal((String)data.get("origin"),c.getUriInfo().getBaseUri().getAuthority())
            && equal((String)secret.get("factors"),factors(c.getUser()))
            && equal((String)secret.get("hash"),digest(parts[1]));
    }
    void remember(AuthenticationFlowContext c) throws Exception {
        if(!successful(c,"auth-otp-form") || !"on".equals(c.getHttpRequest().getDecodedFormParameters().getFirst("nhipRememberBrowser")))return;
        var manager=c.getUser().credentialManager();
        var previous=manager.getStoredCredentialsByTypeStream(TYPE)
            .sorted(Comparator.comparing(x->Optional.ofNullable(x.getCreatedDate()).orElse(0L))).toList();
        // Bound per-account storage and allow deterministic removal in IAM admin.
        for(int i=0;i<=previous.size()-10;i++)manager.removeStoredCredentialById(previous.get(i).getId());
        byte[] random=new byte[32];new SecureRandom().nextBytes(random);
        String proof=Base64.getUrlEncoder().withoutPadding().encodeToString(random);
        var credential=new CredentialModel();
        credential.setType(TYPE);credential.setCreatedDate(System.currentTimeMillis());
        credential.setUserLabel("Nhip remembered browser (30 days)");
        credential.setCredentialData(JsonSerialization.writeValueAsString(Map.of(
            "expires",System.currentTimeMillis()/1000+TTL,"origin",c.getUriInfo().getBaseUri().getAuthority())));
        credential.setSecretData(JsonSerialization.writeValueAsString(Map.of("hash",digest(proof),"factors",factors(c.getUser()))));
        var saved=manager.createStoredCredential(credential);
        c.getSession().getContext().getHttpResponse().addHeader("Set-Cookie",COOKIE+"="+saved.getId()+"."+proof
            +"; Path=/; Max-Age="+TTL+"; Secure; HttpOnly; SameSite=Lax");
        c.getEvent().detail("nhip_browser_registered","true");
    }
    public void authenticate(AuthenticationFlowContext c){
        try{
            if(register){if(eligible(c))remember(c);c.success();return;}
            if(eligible(c)&&valid(c)){
                c.getEvent().detail("nhip_browser_verified","true");c.success(TYPE);
            }else c.attempted();
        }catch(Exception ignored){
            // Malformed/expired proof must fall through to OTP, never bypass it.
            if(register)c.failure(AuthenticationFlowError.INTERNAL_ERROR);else c.attempted();
        }
    }
    public void action(AuthenticationFlowContext c){authenticate(c);}
    public boolean requiresUser(){return true;}
    public boolean configuredFor(KeycloakSession s,RealmModel r,UserModel u){
        // The REQUIRED writer is not a credential challenge. Let first-login
        // users reach UPDATE_PASSWORD / CONFIGURE_TOTP; eligible() and remember()
        // still prevent issuing trust until a successful OTP with explicit consent.
        return register || u.credentialManager().isConfiguredFor("otp");
    }
    public void setRequiredActions(KeycloakSession s,RealmModel r,UserModel u){}
    public void close(){}
}

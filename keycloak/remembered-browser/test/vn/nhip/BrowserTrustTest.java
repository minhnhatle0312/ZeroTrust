package vn.nhip;
import java.lang.reflect.*;
import java.net.URI;
import java.util.*;
import java.util.function.BiFunction;
import jakarta.ws.rs.core.*;
import org.keycloak.authentication.*;
import org.keycloak.credential.CredentialModel;
import org.keycloak.http.HttpRequest;
import org.keycloak.models.*;
import org.keycloak.util.JsonSerialization;

/** Isolated synthetic credentials only; no network, users or running realm. */
public class BrowserTrustTest {
    @SuppressWarnings("unchecked")
    static <T>T proxy(Class<T> type,BiFunction<String,Object[],Object> fn){
        return (T)Proxy.newProxyInstance(type.getClassLoader(),new Class[]{type},(p,m,a)->fn.apply(m.getName(),a));
    }
    static void check(boolean result,String label){if(!result)throw new AssertionError(label);}
    public static void main(String[] args)throws Exception{
        var otp=new CredentialModel();otp.setId("fixture-otp");otp.setType("otp");otp.setSecretData("synthetic-factor");
        var browser=new CredentialModel();browser.setId("fixture-browser");browser.setType(BrowserTrust.TYPE);
        String proof=Base64.getUrlEncoder().withoutPadding().encodeToString(new byte[32]);
        var state=new HashMap<String,Object>();state.put("exists",true);state.put("cookie",browser.getId()+"."+proof);
        var manager=proxy(SubjectCredentialManager.class,(name,a)->switch(name){
            case "isConfiguredFor" -> Boolean.TRUE.equals(state.get("otpConfigured"));
            case "createStoredCredential" -> throw new AssertionError("must not issue trust before OTP");
            case "getStoredCredentialById" -> Boolean.TRUE.equals(state.get("exists"))&&browser.getId().equals(a[0])?browser:null;
            case "getStoredCredentialsStream" -> List.of(otp).stream();
            default -> null;
        });
        var user=proxy(UserModel.class,(name,a)->switch(name){
            case "credentialManager" -> manager;
            case "isEnabled" -> true;
            case "getRequiredActionsStream" -> List.of("CONFIGURE_TOTP","UPDATE_PASSWORD").stream();
            default -> null;
        });
        var realm=proxy(RealmModel.class,(name,a)->name.equals("getName")?"company-iam-copy-dev":null);
        var client=proxy(ClientModel.class,(name,a)->name.equals("getClientId")?"employee-portal":null);
        var session=proxy(org.keycloak.sessions.AuthenticationSessionModel.class,(name,a)->name.equals("getClient")?client:null);
        var headers=proxy(HttpHeaders.class,(name,a)->name.equals("getCookies")?
            Map.of(BrowserTrust.COOKIE,new Cookie(BrowserTrust.COOKIE,(String)state.get("cookie"))):null);
        var request=proxy(HttpRequest.class,(name,a)->name.equals("getHttpHeaders")?headers:null);
        var uri=proxy(UriInfo.class,(name,a)->name.equals("getBaseUri")?URI.create("https://fixture.test/"):null);
        var context=proxy(AuthenticationFlowContext.class,(name,a)->switch(name){
            case "getRealm" -> realm;case "getAuthenticationSession" -> session;
            case "success" -> {state.put("writerSuccess",true);yield null;}
            case "getHttpRequest" -> request;case "getUser" -> user;case "getUriInfo" -> uri;default -> null;
        });
        long expires=System.currentTimeMillis()/1000+3600;
        browser.setCredentialData(JsonSerialization.writeValueAsString(Map.of("expires",expires,"origin","fixture.test")));
        browser.setSecretData(JsonSerialization.writeValueAsString(Map.of("hash",BrowserTrust.digest(proof),"factors",BrowserTrust.factors(user))));
        var verifier=new BrowserTrust(false);
        var writer=new BrowserTrust(true);
        check(writer.configuredFor(null,realm,user),"required writer allows OTP enrollment");
        check(!verifier.configuredFor(null,realm,user),"verifier still requires configured OTP");
        writer.authenticate(context);
        check(Boolean.TRUE.equals(state.remove("writerSuccess")),"first-login writer continues without issuing trust");
        state.put("otpConfigured",true);
        check(verifier.configuredFor(null,realm,user),"OTP-configured verifier available");
        writer.authenticate(context);
        check(Boolean.TRUE.equals(state.remove("writerSuccess")),"pending required actions never issue trust");
        check(verifier.valid(context),"valid proof");
        state.put("exists",false);check(!verifier.valid(context),"revoked or other account");state.put("exists",true);
        state.put("cookie",browser.getId()+"."+"B".repeat(43));check(!verifier.valid(context),"forged proof");
        state.put("cookie",browser.getId()+"."+proof);
        otp.setSecretData("changed-factor");check(!verifier.valid(context),"OTP reset invalidates trust");otp.setSecretData("synthetic-factor");
        browser.setCredentialData(JsonSerialization.writeValueAsString(Map.of("expires",expires,"origin","other.test")));
        check(!verifier.valid(context),"wrong origin");
        browser.setCredentialData(JsonSerialization.writeValueAsString(Map.of("expires",1,"origin","fixture.test")));
        check(!verifier.valid(context),"expired trust");
        state.put("cookie","broken");check(!verifier.valid(context),"malformed proof");
        check(!BrowserTrust.equal(null,"x"),"missing hash");
        System.out.println("BROWSER_TRUST_CHECKS_PASS: 13 isolated cases");
    }
}

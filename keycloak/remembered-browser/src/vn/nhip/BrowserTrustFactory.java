package vn.nhip;
import java.util.List;
import org.keycloak.Config;
import org.keycloak.authentication.*;
import org.keycloak.models.*;
import org.keycloak.provider.ProviderConfigProperty;

public class BrowserTrustFactory implements AuthenticatorFactory {
    public String getId(){return "nhip-browser-trust";}
    public String getDisplayType(){return "Nhip - verify remembered browser";}
    public String getReferenceCategory(){return BrowserTrust.TYPE;}
    public String getHelpText(){return "Validate a revocable browser credential after password; otherwise use OTP.";}
    public boolean isConfigurable(){return true;}
    public boolean isUserSetupAllowed(){return false;}
    public AuthenticationExecutionModel.Requirement[] getRequirementChoices(){return new AuthenticationExecutionModel.Requirement[]{AuthenticationExecutionModel.Requirement.ALTERNATIVE,AuthenticationExecutionModel.Requirement.DISABLED};}
    public List<ProviderConfigProperty> getConfigProperties(){return List.of();}
    public Authenticator create(KeycloakSession session){return new BrowserTrust(false);}
    public void init(Config.Scope config){}
    public void postInit(KeycloakSessionFactory factory){}
    public void close(){}
}

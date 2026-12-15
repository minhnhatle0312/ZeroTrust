package vn.nhip;
import org.keycloak.authentication.Authenticator;
import org.keycloak.models.*;
public class BrowserRememberFactory extends BrowserTrustFactory {
    public String getId(){return "nhip-browser-remember";}
    public String getDisplayType(){return "Nhip - remember browser after OTP";}
    public String getHelpText(){return "Issue a browser credential only after successful password + OTP and explicit consent.";}
    public String getReferenceCategory(){return null;}
    public boolean isConfigurable(){return false;}
    public AuthenticationExecutionModel.Requirement[] getRequirementChoices(){return new AuthenticationExecutionModel.Requirement[]{AuthenticationExecutionModel.Requirement.REQUIRED,AuthenticationExecutionModel.Requirement.DISABLED};}
    public Authenticator create(KeycloakSession session){return new BrowserTrust(true);}
}

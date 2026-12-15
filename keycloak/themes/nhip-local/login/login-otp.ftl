<#import "template.ftl" as layout>
<@layout.registrationLayout displayMessage=!messagesPerField.existsError('totp'); section>
  <#if section="header">Xác thực đăng nhập
  <#elseif section="form">
    <form id="kc-otp-login-form" action="${url.loginAction}" method="post">
      <#if otpLogin.userOtpCredentials?size gt 1>
        <label for="selectedCredentialId">Thiết bị OTP</label>
        <select id="selectedCredentialId" name="selectedCredentialId">
          <#list otpLogin.userOtpCredentials as credential>
            <option value="${credential.id}" <#if credential.id == otpLogin.selectedCredentialId>selected</#if>>${credential.userLabel!"OTP"}</option>
          </#list>
        </select>
      </#if>
      <div class="${properties.kcFormGroupClass!}">
        <label for="otp">Mã xác thực một lần</label>
        <input id="otp" name="otp" class="${properties.kcInputClass!}" type="text" inputmode="numeric" autocomplete="one-time-code" autofocus required />
        <#if messagesPerField.existsError('totp')>
          <p role="alert">${kcSanitize(messagesPerField.get('totp'))?no_esc}</p>
        </#if>
      </div>
      <p><label><input type="checkbox" name="nhipRememberBrowser" value="on" /> Ghi nhớ trình duyệt này trong 30 ngày</label></p>
      <p>Chỉ chọn trên máy cá nhân. Lần sau trên trình duyệt này bạn chỉ cần mật khẩu. Admin có thể thu hồi quyền ghi nhớ.</p>
      <input id="kc-login" name="login" type="submit" value="Đăng nhập" class="${properties.kcButtonClass!} ${properties.kcButtonPrimaryClass!} ${properties.kcButtonBlockClass!} ${properties.kcButtonLargeClass!}" />
    </form>
  </#if>
</@layout.registrationLayout>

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
      <#if url.loginAction?starts_with("https://") && client.clientId == "employee-portal" && realm.name == "company-iam-copy-dev">
        <label class="nhip-remember">
          <input type="checkbox" name="nhipRememberBrowser" value="on" />
          <span>Ghi nhớ trình duyệt này trong 30 ngày
            <small>Chỉ chọn trên máy cá nhân. Dùng lại đúng địa chỉ HTTPS và trình duyệt này để giảm số lần nhập mã. Bạn vẫn cần mật khẩu.</small>
          </span>
        </label>
        <details class="nhip-otp-help"><summary>Vì sao tôi vẫn cần nhập mã?</summary>
          <p>Kiểm tra mục Thiết bị của tôi → Ghi nhớ đăng nhập. Cửa sổ riêng tư, đổi địa chỉ máy chủ, thay đổi bảo mật hoặc thu hồi ghi nhớ có thể khiến bạn cần xác thực lại.</p>
        </details>
      </#if>
      <input id="kc-login" name="login" type="submit" value="Đăng nhập" class="${properties.kcButtonClass!} ${properties.kcButtonPrimaryClass!} ${properties.kcButtonBlockClass!} ${properties.kcButtonLargeClass!}" />
    </form>
  </#if>
</@layout.registrationLayout>

# Thiết bị chính, định danh ứng dụng và luồng bảo mật

Cập nhật: 05/12/2026. Tài liệu mô tả mã nguồn đã bổ sung, không phải biên bản nghiệm thu trên điện thoại thật. Đợt này chưa triển khai migration hoặc cấu hình Keycloak vào môi trường đang chạy và không chạy kiểm thử.

## 1. Quy tắc sử dụng

- Mỗi tài khoản đăng ký tối đa 3 thiết bị chưa thu hồi. Chỉ một thiết bị chính có quyền ký chấm công; thiết bị phụ không được dùng API chấm công thay thiết bị chính.
- Trên chính điện thoại/ứng dụng cần sử dụng: vào **Thiết bị của tôi → Đăng ký**, đồng ý lưu định danh, chọn **Liên kết trình duyệt này**, rồi **Chọn làm thiết bị chính**.
- Nếu liên kết bằng QR hiển thị trên máy khác, định danh được cập nhật từ thiết bị thực sự ký hoàn tất liên kết, trong cùng transaction với khóa. Không lấy định danh máy hiển thị QR làm định danh điện thoại.
- Đổi thiết bị chính làm mất hiệu lực các QR và bằng chứng chấm công còn chờ của tài khoản. Hai yêu cầu đổi đồng thời có trạng thái cũ khác nhau sẽ nhận lỗi xung đột, cần tải lại danh sách.
- Thiết bị cũ chưa có định danh cần khai báo trên đúng trình duyệt giữ khóa, rồi chọn thiết bị chính. Không tự nâng tất cả thiết bị cũ thành thiết bị chính.
- Khi mất điện thoại, admin có thể thu hồi thiết bị và phiên trong màn hình xử lý sự cố; người dùng cũng có thể thu hồi thiết bị của mình.

Giới hạn này áp dụng thiết bị chấm công đã đăng ký, không phải giới hạn tuyệt đối số trình duyệt có thể đăng nhập để xem dữ liệu. Quyền xem/sửa nghiệp vụ vẫn do RBAC quyết định.

## 2. Định danh và sự đồng ý

| Môi trường | Định danh | Dữ liệu lưu phía server |
|---|---|---|
| Ứng dụng Android | `Settings.Secure.ANDROID_ID` | Loại ID, SHA-256, 4 ký tự cuối, mô tả máy, thời điểm đồng ý |
| Ứng dụng iOS | `UIDevice.identifierForVendor` | Như Android |
| Trình duyệt thông thường | UUID riêng cho bản cài/trình duyệt | Gắn nhãn `web_installation`, không gọi là Android ID/IDFV |

App ID không phải bí mật, không tự chứng minh quyền sở hữu thiết bị và không phải chứng thực phần cứng. API vẫn yêu cầu JWT hợp lệ, chủ sở hữu đúng và chữ ký từ khóa P-256 đã liên kết. Metadata gửi từ client có thể bị giả; hiện chưa tích hợp Play Integrity/App Attest hoặc khóa phần cứng.

ANDROID_ID trên Android 8+ phụ thuộc khóa ký ứng dụng, người dùng và thiết bị; có thể đổi khi reset hoặc thay khóa ký. Xem [tài liệu Android](https://developer.android.com/reference/android/provider/Settings.Secure#ANDROID_ID). IDFV có phạm vi nhà cung cấp và không nên coi là mã phần cứng vĩnh viễn; xem [tài liệu Apple](https://developer.apple.com/documentation/uikit/uidevice/identifierforvendor).

Ứng dụng không xin quyền đọc MAC/IMEI. Việc đọc App ID khác với quyền Vị trí: chấm công vẫn cần người dùng cho phép vị trí. Người dùng đồng ý lưu thông tin định danh ngay trong luồng đăng ký/liên kết; từ chối thì không tạo được thiết bị chấm công.

## 3. QR, vị trí và mạng

Máy phát QR gửi tọa độ, sai số và thời gian lấy vị trí. Thiết bị chính gửi mẫu vị trí mới cùng chữ ký chứa mã QR, chủ sở hữu, hành động và mã khóa. Server kiểm tra mẫu mới trong 30 giây, QR một lần tối đa 60 giây và khóa chưa bị thu hồi.

Ngưỡng đối chiếu hiện tại là 100 m, có tính tổng sai số hai mẫu: chỉ tự chấp nhận khi khoảng cách cộng sai số không quá ngưỡng. Ngoài ngưỡng hoặc sai số chưa đủ kết luận chuyển sang luồng cần xem xét thủ công. Nếu đã cấu hình khu vực văn phòng, điều kiện khu vực vẫn phải thỏa mãn. IP thay đổi bất thường cũng đưa vào xem xét.

IP giống nhau chỉ được ghi nhận là dấu hiệu mạng. NAT, VPN và mạng di động khiến IP không thể chứng minh hai máy cùng Wi-Fi. Bản hiện tại chưa thu SSID và chưa tích hợp Bluetooth Beacon; không kết luận khoảng cách từ MAC/SSID. GPS do client cung cấp cũng không phải bằng chứng chống giả mạo tuyệt đối.

Khi phát và xác nhận mã trên cùng thiết bị, so sánh hai mẫu chỉ thể hiện tính nhất quán của vị trí. Muốn bắt buộc có mặt tại văn phòng phải cấu hình khu vực văn phòng hoặc bổ sung nguồn chứng thực tại chỗ; không dùng riêng khoảng cách tới chính thiết bị làm bằng chứng có mặt.

Ứng dụng Android hiện hỗ trợ nút **xác nhận QR bằng khóa thiết bị** theo lựa chọn trước đó. Chưa có bộ quét camera native. Mở QR bằng camera hệ điều hành có thể đưa sang trình duyệt khác, nơi không có khóa của ứng dụng; không xem đó là cùng bản cài.

## 4. Đăng nhập, ghi nhớ và đường dẫn

```mermaid
flowchart LR
  U[Web hoặc ứng dụng] --> G[Gateway cùng origin HTTPS]
  G --> K[Keycloak: mật khẩu và OTP hoặc ghi nhớ hợp lệ]
  K --> O[OIDC Authorization Code + PKCE]
  O --> A[API xác minh JWT và phiên]
  A --> R[RBAC, chủ sở hữu, trạng thái LDAP]
  R --> D[Khóa thiết bị chính và QR một lần]
  R --> E[Audit và cảnh báo khi bị chặn]
```

Phiên 1 giờ và ghi nhớ 30 ngày là hai cấu hình khác nhau. Ghi nhớ cho phép bỏ OTP ở lần đăng nhập sau trên trình duyệt đã xác minh, vẫn phải nhập mật khẩu. Thu hồi phiên, khóa tài khoản hoặc thay đổi bảo mật có thể buộc đăng nhập lại sớm hơn một giờ.

Trong **Thiết bị của tôi → Ghi nhớ đăng nhập**, người dùng bật/tắt cho phép ghi nhớ 30 ngày. Tắt sẽ thu hồi mọi ghi nhớ; bật lại chưa tự cấp ghi nhớ, cần xác thực OTP và chọn ghi nhớ ở lần tiếp theo. Không cho người dùng tự vô hiệu hóa MFA toàn tài khoản bằng công tắc này.

Theme Keycloak rút gọn thanh địa chỉ thành `/login` bằng History API. Request OIDC, form action, state, nonce và PKCE vẫn giữ nguyên. Đây là thay đổi cách hiển thị, không biến URL OIDC thành bí mật; tải lại trang có thể khởi động lại luồng đăng nhập. Truy cập từ máy phụ vẫn dùng HTTPS, không đổi sang HTTP để rút ngắn.

## 5. Vị trí đọc mã nguồn

| Thành phần | File và điểm cần đọc |
|---|---|
| Gateway và origin | `scripts/copy_dev_gateway.mjs`, `backend/unified-origin.js` |
| OIDC/refresh token ở giao diện | `shared/sso.js`, `shared/auth-controller.mjs`, `shared/api.mjs` |
| JWT, RBAC, xử lý lỗi API | `backend/app.js`; lần theo middleware xác thực và `reject` |
| Trạng thái danh tính/LDAP | `backend/identity-bindings.js`, `backend/directory.js` |
| Ghi nhớ đã xác minh | `keycloak/remembered-browser/src/vn/nhip/`; verifier kiểm tra bằng chứng, writer cấp sau OTP |
| Công tắc ghi nhớ | `backend/week5.js`: GET/PUT `/api/me/remembered-browsers`; `backend/keycloak-admin.js`: `browserPreference`, `setBrowserPreference` |
| Thuộc tính được bảo vệ | `scripts/copy_dev_browser_preference.py`; thuộc tính Keycloak chỉ admin/service được ghi, API cho sửa chính chủ |
| Thiết bị chính và App ID | `backend/device-policy.js`: `identity`, `saveIdentity`, `selectPrimary`, `requirePrimary` |
| API đăng ký/liên kết | `backend/device-api.js`, `backend/device-enrollments.js` |
| Kiểm tra QR | `backend/attendance-qr.js`: `issue`, `consume`; đường bằng chứng cũ cũng kiểm tra thiết bị chính trong `attendance-proof.js` |
| Native bridge | `mobile/android/src/vn/nhip/workspace/MainActivity.java`, `mobile/ios/NhipWebView.swift`, `web-unified/src/device-identity.mjs` |
| Giao diện thiết bị | `web-unified/src/Devices.jsx`, `device-enrollment.mjs`, `attendance-confirm.mjs` |
| Thu thập sự kiện IAM | `backend/identity-events.js`; sự kiện Keycloak đi qua collector, không phải đọc DOM trang đăng nhập |
| Audit trung tâm | `backend/central-audit.js`; phân biệt audit local và nguồn trung tâm |
| Quy tắc cảnh báo/điều khoản | `backend/security-response.js`: `rules`, `incidentForResponse`, `registerSecurityResponse` |
| Thông báo góc trên | `web-unified/src/SecurityLive.jsx` và `security-live.css` |
| Màu admin/employee, sáng tối | `shared/Appearance.jsx`, `shared/appearance.css`, chèn trong `shared/ui.jsx` |

## 6. Bị chặn và xử lý thủ công

Ví dụ thiết bị phụ gọi chấm công: server trả `403 ATTENDANCE_PRIMARY_REQUIRED`, không ghi lượt công, quy tắc cảnh báo phân loại mức cao. Lỗi mã/chữ ký QR, quyền chức năng, truy cập khác nhóm, phiên thu hồi và lỗi đồng bộ LDAP có quy tắc tương ứng. App ID sai định dạng là lỗi nhập liệu, không tự coi là tấn công.

Admin/auditor đang mở hệ thống đọc cảnh báo qua `/api/security/live-alerts`, chu kỳ bình thường khoảng 3 giây. Đây là polling, không phải WebSocket hay thông báo đẩy khi ứng dụng đã đóng. Thông báo đỏ góc trên giúp mở sự cố và đối chiếu bằng chứng.

Admin có thể tiếp nhận điều tra, thu hồi phiên, khóa tài khoản, yêu cầu MFA hoặc thu hồi thiết bị. Trước khi xử lý phải xác nhận điều khoản và nhập lý do; server đối chiếu đối tượng, phiên bản sự cố và bằng chứng. Không cho dùng luồng này xử lý chính mình hoặc admin được bảo vệ. Kết quả PARTIAL cần đối soát IAM, không được báo là đã bảo vệ hoàn toàn. Auditor chỉ xem theo quyền hiện có.

## 7. Cài ứng dụng và cập nhật có kiểm soát

Android: bản APK nội bộ nằm tại `.runtime/mobile-android/nhip-android.apk`. Sao chép riêng APK sang điện thoại, cài đặt, mở Nhịp và chọn địa chỉ `https://IP-MAY-CHINH:15443`. Hai thiết bị cần kết nối được tới nhau qua LAN/hotspot; mạng cô lập client có thể chặn truy cập. APK chứa CA công khai của dự án; không bỏ qua lỗi TLS. Khi CA đổi, cần đóng gói lại APK. Giữ khóa ký nội bộ để các bản cập nhật có cùng danh tính ứng dụng; không chia sẻ thư mục `.local`.

iOS: hiện có mã nguồn SwiftUI, chưa có IPA. Trên macOS/Xcode tạo iOS App SwiftUI tên Nhịp, bundle `vn.nhip.workspace`, deployment target iOS 15 trở lên; thêm `NhipApp.swift` và `NhipWebView.swift`, bỏ file App mặc định trùng `@main`. Chép ba khóa mô tả quyền/tên hiển thị từ `mobile/ios/Info.plist` vào target Info, chọn signing team. Cài và tin cậy CA công khai trên iPhone trước khi kết nối. Chưa biên dịch hoặc nghiệm thu iOS trong môi trường Windows này.

Trước khi cập nhật hệ thống đang chạy: dừng đúng tiến trình Copy-Dev, sao lưu SQLite nhất quán và cấu hình IAM, sau đó mới áp dụng migration `backend/copy-dev-migrate.js apply`. Migration bổ sung bảng, không reset dữ liệu. Đăng ký thuộc tính ghi nhớ bằng `scripts/copy_dev_browser_preference.py --apply`, đóng gói provider và khởi động lại Keycloak Copy-Dev để nạp provider/theme. Cập nhật backend và frontend cùng đợt vì payload hoàn tất liên kết nay có trường `identity`; người dùng tải lại trang trước khi liên kết tiếp. Những thao tác ghi/triển khai này chưa được chạy trong đợt này.

## 8. Trạng thái xác minh

Đã biên dịch frontend vào thư mục riêng; APK Android đã đóng gói/ký nội bộ, provider Java biên dịch và cú pháp Node/Python hợp lệ. Không coi build thành công là bằng chứng nghiệp vụ chạy đúng. Chưa kiểm thử đăng nhập, QR, GPS, quyền ứng dụng, cảnh báo hai máy hoặc iOS thật. Kịch bản tổng thể nằm trong `docs/HUONG_DAN_KIEM_THU_BAO_MAT_VA_PHAN_QUYEN.md`.

## 9. Kịch bản nghiệm thu bổ sung — chưa thực hiện

Chỉ thực hiện khi được phép kiểm thử, trên tài khoản và dữ liệu dành riêng cho nghiệm thu. Ảnh bằng chứng che định danh cá nhân; không chụp OTP, token, cookie hoặc mật khẩu. Với mỗi ca ghi phiên bản build, thời điểm, kết quả thực tế và đường dẫn ảnh; không tự điền PASS từ kết quả kỳ vọng.

| Ca | Thao tác | Kết quả kỳ vọng và bằng chứng |
|---|---|---|
| DT-01 | Đăng ký trên Android, đồng ý thông tin, liên kết tại chỗ | Loại `android_id`, chỉ hiện đuôi ID; máy có khóa ở trạng thái LINKED |
| DT-02 | Tạo QR liên kết ở máy tính, hoàn tất trên trình duyệt điện thoại | Metadata sau hoàn tất thuộc trình duyệt điện thoại; không còn UUID máy tính |
| DT-03 | Chọn A làm chính, thử xác nhận trên B là phụ; kiểm tra API trực tiếp bằng tài khoản nghiệm thu | Server trả 403 `ATTENDANCE_PRIMARY_REQUIRED`; không có lượt công; admin thấy cảnh báo mức cao |
| DT-04 | Đăng ký thiết bị thứ tư khi đã có ba thiết bị chưa thu hồi | 409 `DEVICE_LIMIT`; số thiết bị không tăng |
| DT-05 | Hai phiên cùng đọc thiết bị chính A; một phiên đổi B rồi phiên kia đổi C với trạng thái A | Lần sau nhận 409; chỉ một thiết bị chính; QR cũ không dùng lại được |
| DT-06 | Admin thu hồi thiết bị của tài khoản nghiệm thu, rồi thử QR cũ | Khóa/QR không còn hiệu lực; ghi nhận hành động và lý do xử lý |
| DT-07 | Từ chối vị trí hoặc gửi mẫu cũ; sau đó dùng mẫu có sai số lớn | Không tự ghi công; lỗi vị trí hoặc kết quả cần xem xét phù hợp |
| DT-08 | Hai máy cùng NAT nhưng vị trí ngoài ngưỡng; hai máy gần nhau nhưng IP khác | Cùng IP không tự được chấp nhận; khác IP không tự chứng minh xa; đối chiếu GPS và quy tắc bất thường |
| DT-09 | Tắt ghi nhớ rồi đăng xuất/đăng nhập lại | Mọi trust bị thu hồi; yêu cầu OTP; bật lại chưa tự cấp trust |
| DT-10 | Đã OTP và chọn ghi nhớ; đăng xuất/đăng nhập lại trên cùng bản cài | Cần mật khẩu; OTP được bỏ qua chỉ khi trust hợp lệ và chính sách cho phép |
| DT-11 | Cài lại/xóa dữ liệu ứng dụng hoặc thay origin | Có thể mất khóa/trust; không tự được nâng thành thiết bị chính chỉ nhờ App ID |
| DT-12 | Admin mở hệ thống, thiết bị phụ tạo lỗi chấm công | Thông báo góc trên theo chu kỳ polling; mở được sự cố/bằng chứng; xử lý cần điều khoản và lý do |
| DT-13 | Chọn sáng/tối/tự động, đổi giữa admin và employee, tải lại | Lưu lựa chọn, màu vai trò khác nhau, chữ/QR vẫn đọc được trên màn hình nhỏ |
| DT-14 | Mở login, nhập sai rồi đúng mật khẩu/OTP; tải lại `/login` | Thanh địa chỉ ngắn; PKCE/state vẫn hợp lệ; tải lại có thể khởi động lại đăng nhập nhưng không bỏ xác thực |

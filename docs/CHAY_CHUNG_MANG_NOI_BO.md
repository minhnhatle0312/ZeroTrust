# Chạy Nhịp trên một máy chính, nhiều máy truy cập

Docker và dữ liệu chỉ nằm trên máy chính `D:\IAM-ZeroTrust`. Máy phụ dùng Chrome/Edge,
không cần Docker, Node hoặc bản sao database. Mỗi người đăng nhập bằng tài khoản của mình.

`localhost` của máy phụ là máy phụ, không phải máy chính. Mọi máy, kể cả máy chủ, dùng
cùng địa chỉ **https://IP-MAY-CHINH:15443** được in sau lệnh bật. Không nhập HTTP hoặc bỏ
qua cảnh báo chứng chỉ. IP được lấy từ card mạng, không dùng một IP cố định cho mọi mạng.
Riêng trên máy chính có thể mở **http://localhost:15175**: đây là lối tắt chuyển sang
địa chỉ HTTPS chính thức, không phải một hệ thống dữ liệu riêng.

## 1. Bật máy chính

Mở Docker Desktop, đợi Engine hoạt động. Trong PowerShell:

```powershell
cd D:\IAM-ZeroTrust
powershell -NoProfile -File scripts/start_shared.ps1 -InterfaceAlias "Wi-Fi" -TrustCertificate
```

Lệnh khởi động các container Copy-Dev có sẵn, chờ IAM, build giao diện và bật Backend/gateway
ẩn. Không reset DB/volume, không tạo lại tài khoản. `-TrustCertificate` cài CA của dự án
vào kho Root của người dùng Windows đang chạy lệnh; chỉ cần khi chưa tin CA này.

Nếu IP/subnet đã thay đổi, chạy:

```powershell
powershell -NoProfile -File scripts/start_shared.ps1 -InterfaceAlias "Wi-Fi" -ChangeNetwork -TrustCertificate
```

Lệnh chuyển mạng sao lưu trước khi cập nhật issuer liên kết, callback, origin và chứng chỉ máy chủ.
CA giữ nguyên; người dùng cần đăng nhập lại. Lịch sử và quyền người dùng giữ nguyên.
Không chạy đồng thời hai launcher hoặc sửa cấu hình trong lúc đang xử lý chấm công.
Tên card có thể là `Ethernet`; dùng `Get-NetIPAddress -AddressFamily IPv4` để xem.

## 2. Mở cổng cho máy phụ

### Áp dụng trải nghiệm đăng nhập 1 giờ (một lần)

Khi Docker đã chạy, khởi động bằng:

```powershell
powershell -NoProfile -File scripts/start_shared.ps1 -InterfaceAlias "Wi-Fi" -ApplySessionPolicy
```

Nếu đổi mạng, thêm `-ChangeNetwork`. Cờ `-ApplySessionPolicy` cập nhật riêng Copy-Dev:
ghi nhớ mức xác thực 60 phút, phiên idle/tối đa 60 phút. Access token vẫn ngắn hạn
và được làm mới ngầm. Sau 1 giờ cần đăng nhập lại; không kéo dài phiên vô hạn khi có
polling. Khóa tài khoản/thu hồi phiên/thay đổi bảo mật vẫn có hiệu lực ngay.

Từ bản 05/12/2026, màn hình OTP có **Ghi nhớ trình duyệt này trong 30 ngày**. Chỉ chọn
trên máy cá nhân. Lần đầu vẫn cần mật khẩu + OTP; lần sau trên cùng trình duyệt chỉ
cần mật khẩu. Đây là credential trình duyệt riêng do Keycloak xác minh, không phải
bỏ MFA theo IP hoặc bật cờ trên tài khoản. Cookie Secure/HttpOnly/SameSite, giới hạn
theo tài khoản và origin; server chỉ lưu hash. Đổi OTP/mật khẩu cục bộ hoặc admin thu
hồi phiên/khóa tài khoản làm mất hiệu lực ghi nhớ. Trình duyệt mới, ẩn danh, xóa cookie,
đổi địa chỉ IP máy chủ hoặc quá 30 ngày cần OTP. Dùng Thiết bị của tôi → Bỏ ghi nhớ
trên mọi trình duyệt để thu hồi. Khôi phục MFA cho người khác vẫn yêu cầu OTP thật.

Provider nguồn tại keycloak/remembered-browser; biên dịch bằng JDK 21+ và thư viện
Keycloak 26.8.0 đang chạy: `powershell -NoProfile -File scripts/build_remembered_browser.ps1`.
Launcher tự dựng provider nếu artifact thiếu và giữ mount qua đổi mạng. Khi cài mới
tính năng trên một bản Copy-Dev khác, sau khởi động chạy
`python scripts/copy_dev_remembered_browser.py --apply` để thêm hai execution vào flow.
Không dùng realm/tài khoản đang vận hành làm fixture kiểm thử.

Các lần khởi động sau không cần cờ này. Script lưu riêng các giá trị chính sách phiên cũ
trong thư mục backup có ACL, không xuất credentials hoặc realm/client thô. Nếu cập nhật
bị gián đoạn, script báo lỗi và có thể chạy lại; không tự rollback các AMR bị IAM che giá trị.


Mở **PowerShell → Run as administrator**, chạy:

```powershell
cd D:\IAM-ZeroTrust
powershell -NoProfile -File scripts/open_shared_firewall.ps1 -InterfaceAlias "Wi-Fi"
```

Chỉ mở TCP15443, đúng IP, card, chương trình Node và subnet hiện tại. Không mở cổng DB,
LDAP, Backend hoặc quản trị Keycloak ra LAN. Rule dùng được cả Windows network profile
Public/Private; chỉ mở trên mạng bạn chủ động chọn để chia sẻ. Gateway còn kiểm tra subnet,
Host và Origin. Sau chuyển mạng cần chạy lại lệnh này; rule cũ không tự mở sang mạng mới.

## 3. Chuẩn bị máy phụ

1. Kết nối cùng mạng với máy chính.
2. Chép duy nhất `deploy/copy-dev-lan/ca.crt` sang máy phụ qua kênh tin cậy.
   Không chép thư mục `.local`, file `*-key.pem`, `.env` hay database.
3. Trên Windows mở `ca.crt` → Install Certificate → Current User → Place all certificates
   in the following store → Trusted Root Certification Authorities. Đối chiếu fingerprint
   SHA256 của file với máy chính trước khi tin cậy. Có thể dùng `certutil -hashfile ca.crt SHA256`.
4. Khởi động lại trình duyệt, mở đúng địa chỉ in trên máy chính. Với Android/iOS,
   cài CA theo cơ chế chứng chỉ người dùng của thiết bị; iOS còn cần bật tin cậy SSL cho CA.
5. Đăng nhập, hoàn tất OTP. Vào **Thiết bị của tôi**, đăng ký và liên kết trình duyệt
   trên chính máy đang dùng, rồi mở Chấm công. Không sao chép khóa thiết bị giữa các máy.

CA công khai không chứa khóa bí mật nhưng việc tin CA cho phép máy chủ cấp chứng chỉ:
chỉ cài CA đúng dự án. Không tắt xác minh TLS hoặc dùng chế độ bỏ qua lỗi chứng chỉ.

## 4. Wi-Fi, dây LAN và dữ liệu di động

| Cách nối | Cách sử dụng |
|---|---|
| Hai máy cùng Wi-Fi/router | Chọn card Wi-Fi của máy chủ; mở địa chỉ máy chủ |
| Hai máy dùng dây LAN | Chọn Ethernet; cùng subnet hoặc mạng được quản trị định tuyến |
| Điện thoại phát hotspot bằng 4G/5G | Cho cả hai máy nối vào hotspot đó; chạy lại với ChangeNetwork |
| Máy chính phát Windows Mobile Hotspot | Chọn card của hotspot có IPv4 riêng, không chọn nhầm card Internet upstream |
| Hai máy dùng hai đường 4G/5G riêng | Không phải cùng LAN; chưa hỗ trợ bằng bộ lệnh này |

Không bảo đảm chạy trên mọi mạng: Wi-Fi khách, AP isolation hoặc hotspot chặn client-to-client
có thể ngăn hai máy nhìn thấy nhau. Cần cho phép các thiết bị nội bộ liên lạc hoặc đổi mạng.
Không cần Internet công khai để chuyển dữ liệu trong LAN, nhưng máy chính phải đang bật,
không ngủ và chạy Docker. Không cấu hình port-forward, UPnP hoặc tunnel Internet trong lượt này.

## 5. Tắt và xử lý lỗi khởi động

```powershell
powershell -NoProfile -File scripts/stop_shared.ps1
# Đóng truy cập LAN trong PowerShell Administrator:
powershell -NoProfile -File scripts/open_shared_firewall.ps1 -Close
```

Lệnh tắt chỉ dừng đúng Node PID kèm thời điểm tạo đã lưu; không dừng nhầm PID được tái sử dụng.
Docker và dữ liệu được giữ lại. Không dùng `docker compose down -v` hoặc setup/reset để sửa lỗi.

- Docker API unavailable: mở Docker Desktop trên máy chính trước.
- Backend 502: IAM/Backend chưa sẵn sàng; xem mã lỗi đã lọc. Không chia sẻ log thô.
- Chứng chỉ không hợp lệ: kiểm CA đã tin, đúng IP, ngày giờ và hạn chứng chỉ. Chứng chỉ máy chủ
  có hạn tối đa 90 ngày; chạy lại luồng chuyển mạng để cấp lại bằng CA còn hạn. CA có hạn một năm;
  thay CA cần phân phối và tin cậy lại, không tự động thay CA đã hết hạn.
- Không truy cập từ máy phụ: mở rule đúng card bằng quyền Administrator, kiểm client isolation.
- Đổi mạng: dùng ChangeNetwork; không chỉ đổi URL hoặc sửa frontend bỏ qua kiểm issuer.

## 6. Phạm vi và nguồn kỹ thuật

Đây là chế độ LAN dùng dữ liệu Copy-Dev hiện có, khác profile `qr-lan` tách realm trước đây.
JWT/RBAC/OTP/PKCE và chữ ký thiết bị vẫn được giữ. Cùng Wi-Fi không tự chứng minh người dùng
có mặt tại công ty và không thay thế chính sách chống chấm công hộ.

Theo yêu cầu mới, chưa chạy kiểm thử nghiệp vụ/hai máy trong lượt hoàn thiện bộ khởi động.
Việc tiến trình đã khởi động không phải bằng chứng chấm công đầu-cuối đạt.

HTTPS cần cho Web Crypto: [MDN SubtleCrypto](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto).
Gateway ghi đè proxy headers và chỉ public các endpoint cần thiết:
[Keycloak reverse proxy](https://www.keycloak.org/server/reverseproxy).

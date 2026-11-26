# Kế hoạch 6B.2E.2E — Nghiệm thu HTTPS LAN, QR và chấm công bằng khóa thiết bị

**Trạng thái: đề xuất, chờ phê duyệt.** Hai build Vite và các trình duyệt fixture đã PASS trên Windows ngoài sandbox. Có thể chuyển sang duyệt một đợt thử LAN bằng tài khoản tổng hợp. Nghiệm thu QR trên điện thoại, ký từng lượt chấm công và đánh giá bán kính 10 m là ba kết quả độc lập. [Bằng chứng Windows](KET_QUA_6B_2E_2D_WINDOWS_VALIDATION.md)

| Hạng mục | Nền tảng hiện có | Bằng chứng còn cần |
|---|---|---|
| HTTPS LAN và OIDC | Profile QR-LAN có build riêng, callback HTTPS cố định và kiểm manifest/SQLite khi khởi động. | DNS, chuỗi TLS, thiết bị truy cập đúng instance, Code + PKCE S256 và phiên Keycloak thật. |
| QR và quyền sở hữu | Backend dùng tham chiếu ngẫu nhiên 32 byte, chỉ lưu hash, TTL 180 giây. Challenge tối đa 60 giây. Hoàn tất liên kết đòi đúng chủ, đúng phiên và chữ ký P-256. Hai browser mô phỏng đã đọc lại khóa không xuất được sau reload. | Camera, chuyển sang trình duyệt, lưu khóa, thu hồi và audit qua mạng thật trên Android/iPhone. |
| Chấm công | Check-in/out dùng `req.staff.id`, giờ máy chủ và giới hạn trường trong body. Audit có IP theo request ID. | Hiện chưa có bằng chứng sở hữu khóa mới cho mỗi lần chấm, luồng xin vị trí hay tính khoảng cách 10 m. |

Nguồn đối chiếu là [cấu hình và ranh giới mạng](../deploy/qr-lan/README.md), [enrollment Backend](../backend/device-enrollments.js), [khóa trình duyệt](../web-unified/src/device-enrollment.mjs), [route chấm công](../backend/app.js) và [sự kiện audit](../backend/store.js).

## 1. HTTPS LAN và phiên đăng nhập

1. Người vận hành chốt hai FQDN Web/IAM, IPv4 của laptop, Wi-Fi/VLAN, CIDR cho phép, chuỗi chứng chỉ có SAN và phương án tin cậy trên Windows, Android, iPhone. Duyệt riêng thay đổi DNS, firewall, TLS, khởi động Caddy/Compose và provision IAM thử.
2. Dùng project `zt-qr-lan`, realm `company-iam-qr-lan`, manifest, SQLite, IAM DB, Audit DB, volume, khóa ký và tài khoản tổng hợp riêng. Giữ độc lập cặp issuer/subject và các binding LDAP của Copy-Dev. Caddy chỉ lắng nghe trên IP Wi-Fi được duyệt ở cổng 443. API cùng origin Web, Backend chỉ nghe loopback. Chỉ công bố các đường OIDC cần thiết của IAM qua proxy.
3. Trước khi bật truy cập, xác minh đúng deployment, sao lưu dữ liệu thử và xác định cách thu hẹp hoặc đóng truy cập. Sau khi được duyệt, kiểm tra TLS ở cả hai chặng, đúng DNS/issuer/callback, subnet ngoài bị từ chối, hai cơ sở dữ liệu tách biệt và Copy-Dev vẫn hoạt động. Trên từng điện thoại kiểm tra secure context, đăng nhập Code + PKCE S256, hết phiên và đăng xuất. Backend phải từ chối JWT sai chữ ký RS256, issuer hoặc audience dự kiến, hoặc hết hạn.

**Điểm dừng.** Nếu một máy yêu cầu bỏ qua cảnh báo TLS, callback đi sai profile hoặc đường từ mạng ngoài vẫn truy cập được, dừng trước thử QR. [Runbook DNS, TLS và rollback](../deploy/qr-lan/README.md)

## 2. Nghiệm thu QR trên Android Chrome và iPhone Safari

Với hai chủ sở hữu tổng hợp A/B, cấp QR cho thiết bị của A. Trên từng điện thoại, quét bằng camera, mở đúng HTTPS, đăng nhập A, xác nhận và kiểm trạng thái `PENDING → LINKED`. Đọc lại khóa trong IndexedDB sau đóng/mở trình duyệt và kiểm bằng thao tác ký trên dữ liệu thử. Liên kết chỉ chứng minh phiên đăng nhập có quyền sử dụng khóa tại thời điểm thử; `TRUSTED` cần quy trình phê duyệt riêng. Khóa trình duyệt không cung cấp chứng thực phần cứng.

Kiểm riêng B quét QR của A, QR hết hạn, QR cũ sau cấp lại, QR đã dùng, đổi phiên giữa challenge và complete, mất phản hồi, thu hồi khi đang liên kết, mất khóa và thu hồi credential. Kiểm kết quả trong thiết bị và audit theo request ID; với yêu cầu bị từ chối không được phát sinh liên kết. Thu hồi quyền sử dụng khóa lúc enrollment chưa chứng minh chấm công bằng JWT hiện tại sẽ bị từ chối.

## 3. Thiết kế bằng chứng khóa tại từng lần chấm công

**Khả thi về kỹ thuật, cần phê duyệt trước khi viết mã.** Tận dụng khóa công khai đã liên kết và luồng ghi chấm công hiện có. Backend cấp challenge mới cho một lượt vào hoặc ra sau khi xác thực JWT, quyền chấm công, chủ thiết bị và credential còn hiệu lực. Đề xuất nonce ngẫu nhiên dùng một lần, TTL tối đa 60 giây. Dữ liệu ký có định dạng và phiên bản cố định, ràng buộc deployment/issuer, chủ thể, phiên, thiết bị, khóa, loại thao tác, điểm chấm và hạn dùng. Dùng miền chữ ký riêng cho chấm công để chữ ký enrollment không thể dùng lại.

Khi hoàn tất, Backend kiểm chữ ký P-256 theo khóa đã lưu; trong cùng giao dịch kiểm lại hạn, phiên, quyền sở hữu, trạng thái khóa/thiết bị và điều kiện ca làm. Tiêu thụ nonce, ghi công với giờ máy chủ và ghi audit cùng commit. Nếu chính sách vị trí được duyệt, ràng buộc kết quả đánh giá với chính lượt chấm. Chính sách bắt buộc chữ ký phải áp dụng ở mọi đường ghi chấm công tương ứng của profile LAN, kể cả hai route hiện có. Cần duyệt riêng tác động tương thích; giữ hành vi Copy-Dev.

Điều kiện đạt trên fixture: chấp nhận chữ ký hợp lệ; từ chối sai chủ/phiên/khóa, đổi vào thành ra, challenge hết hạn, chữ ký dùng lại, gọi trực tiếp thiếu proof và revoke giữa hai bước. Hai lần gửi đồng thời chỉ tạo một bản ghi. Lỗi ghi audit phải rollback; mất mạng sau commit phải cho phép tra kết quả trước khi thử lại. Rủi ro còn lại gồm mất dữ liệu trình duyệt hoặc mã độc chạy cùng origin có thể yêu cầu ký. Cần quy trình thu hồi và liên kết lại với xác thực chủ sở hữu. [API chấm công hiện tại](../backend/app.js) · [Xử lý credential P-256](../backend/device-credentials.js)

## 4. Đánh giá bán kính 10 mét

GPS trên điện thoại trong nhà chưa đủ căn cứ để quyết định người dùng hiện diện trong vòng 10 m. Trình duyệt cần quyền vị trí; lựa chọn độ chính xác cao chỉ là yêu cầu gửi tới thiết bị. Vật cản và phản xạ tín hiệu làm tăng sai số. Chữ ký P-256 chứng minh quyền dùng khóa; tọa độ do client gửi vẫn cần đánh giá riêng. [W3C Geolocation](https://www.w3.org/TR/geolocation/) · [GPS.gov về độ chính xác](https://www.gps.gov/gps-accuracy)

- Chỉ sau khi duyệt mục đích, người tham gia và thời gian lưu, xin quyền khi người dùng bấm chấm công và lấy một mẫu mới. Không thu nền. Đề xuất xử lý tọa độ tạm thời, chỉ lưu quyết định, nhóm sai số và mã chính sách. Không đưa tọa độ thô, QR, token, challenge hoặc chữ ký vào log. IP audit dùng để đối soát đường mạng.
- Trên máy chủ, gọi `d` là khoảng cách đến điểm chuẩn, `a` là sai số máy báo và `b` là sai số điểm chuẩn. Với mẫu đủ mới, hợp lệ, `d + a + b ≤ 10 m` là tín hiệu phù hợp; `d − a − b > 10 m` là tín hiệu ngoài phạm vi. Nếu khoảng sai số cắt biên, thiếu quyền, mẫu cũ hoặc timeout, trả “chưa đủ bằng chứng” và cho phép yêu cầu rà soát. Ví dụ `d=8 m, a=6 m` không đủ kết luận ngay cả khi `b=0`.
- Đo tại các điểm tham chiếu đã khảo sát trong nhà và ngoài trời, gồm điểm sát hai phía của biên 10 m. Trên mỗi hệ điều hành, tổng hợp số lần nhận nhầm, từ chối nhầm và chưa đủ bằng chứng. Người phụ trách nghiệp vụ phê duyệt ngưỡng chấp nhận, phương thức bổ trợ độc lập hoặc quy trình rà soát trước thử nghiệm. **NO-GO cho quy tắc tự động quyết định chấm công chỉ dựa vào GPS 10 m.**

## Quyết định và phương án dừng

| Phê duyệt cần có | Điều kiện chuyển bước |
|---|---|
| Hạ tầng và phạm vi thử | Quản trị mạng/IAM duyệt VLAN, DNS, TLS, firewall, instance riêng, backup và hai máy thử. Sau khi xác minh cách ly mới cho phép thử đăng nhập và QR. |
| Chính sách khóa thiết bị | Chủ nghiệp vụ duyệt chấm vào/ra bắt buộc proof, xử lý mất khóa, mất mạng và con đường rà soát. Chỉ viết mã sau phê duyệt; fixture phải đạt trước thử trên LAN. |
| Vị trí và quyền riêng tư | Duyệt điểm chuẩn, quyền truy cập, thời hạn xóa, tiêu chí sai số, phương án khiếu nại. GPS có thể dừng thử riêng dù HTTPS/QR đã đạt. |
| Kết thúc thử | Lưu kết quả theo nền tảng, ca thử và request ID đã lọc. Nếu lỗi cách ly, TLS hoặc audit, dừng nhận yêu cầu LAN và đóng ingress theo runbook. Giữ dữ liệu thử và audit để đối soát trước khi quyết định phục hồi. |

**Quyết định hiện tại:** GO cho rà soát kế hoạch. HTTPS LAN, OIDC/QR trên điện thoại thật, chữ ký từng lượt chấm và vị trí 10 m đều chưa nghiệm thu. Chưa có phê duyệt triển khai 6B.2E.2E.

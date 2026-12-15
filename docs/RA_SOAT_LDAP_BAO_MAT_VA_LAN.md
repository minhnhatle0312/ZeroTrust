# Rà soát nghiệp vụ LDAP, ứng phó bảo mật và chia sẻ LAN — 03/12/2026

## Kết luận phạm vi

Các luồng có nền tảng kiểm soát quyền và danh tính; chưa đủ bằng chứng để kết luận toàn bộ
LDAP/chấm công nhiều máy đã nghiệm thu. Theo chỉ thị mới, lượt hoàn thiện triển khai không
chạy kiểm thử. Trạng thái tiến trình, lịch sử đồng bộ đã lưu và kiểm thử fixture trước đó
là ba loại bằng chứng khác nhau, không thay thế đăng nhập/chấm công trên máy phụ.

## Luồng LDAP và ranh giới nghiệp vụ

1. Keycloak xác thực với LDAP; ứng dụng xác minh JWT, phiên và quyền hiệu lực.
2. Liên kết danh tính phải khớp issuer, provider, subject và LDAP entry UUID đã xác minh.
   Không tự ghép tài khoản theo tên/email và không tạo tài khoản mới qua lượt đồng bộ thông thường.
3. LDAP quản lý thông tin danh tính và nhóm nguồn. Hồ sơ liên hệ mở rộng/ảnh thuộc ứng dụng.
   READ_ONLY không có nghĩa không được lưu ảnh, mà là không ghi ngược danh tính vào LDAP.
4. Đồng bộ full/changed đều đối chiếu nhóm của các user trong phạm vi quét. Đổi nhóm tại nguồn
   chưa tự động cho phép nâng quyền đã phê duyệt; xung đột cần quy trình quản trị.
5. Đổi trạng thái hoặc quyền thu hồi phiên và giữ chặn nếu chưa xác nhận IAM. Khóa riêng của
   ứng dụng không bị đồng bộ xóa. Không coi lỗi đọc nguồn là danh sách rỗng để xóa hàng loạt.
6. Khi LDAP ngừng hoạt động, yêu cầu không được coi là đã xác minh. Mất dịch vụ có thể làm
   người dùng LDAP không truy cập được; đây là điều cần thể hiện rõ với người vận hành.

## Điểm đã bổ sung trong đợt này

| Điểm thiếu | Thay đổi |
|---|---|
| Keycloak đã tắt tài khoản nhưng nguồn ghi active | Trạng thái tổng hợp kiểm thêm enabled của IAM |
| Đồng bộ failed/partial chỉ nằm trong lịch sử | Phát sự kiện có bằng chứng nguồn, đưa vào cảnh báo high cho admin |
| Ứng phó mới thu hồi phiên nhưng thiết bị vẫn liên kết | Thêm thu hồi thiết bị chấm công và phiên ngay trong sự cố |
| Chưa rõ tác động thu hồi thiết bị | Điều khoản ZT-RESP-2, lý do, kiểm bằng chứng và lịch sử action |
| Chưa có đường chạy nhiều máy thực tế | Gateway HTTPS, CA nội bộ, một máy Docker, launcher và rule firewall theo interface/subnet |
| Chuyển Wi-Fi làm sai issuer/callback/chứng chỉ | Lệnh ChangeNetwork cập nhật đồng bộ, sao lưu và giữ CA |

Thu hồi thiết bị áp dụng đúng tài khoản đích, không áp dụng cho bản thân/admin được bảo vệ;
thu hồi khóa và hủy liên kết đang chờ trong transaction cùng containment/action. IAM lỗi
vẫn giữ biện pháp cục bộ và báo PARTIAL. Không tự xóa dữ liệu hoặc tự đóng sự cố.

Mở lại tài khoản LDAP vẫn cần nguồn active và mapping hợp lệ. Trường hợp đã bị admin khóa
ở ứng dụng, IAM cũng tắt nên luồng mở lại cho phép đối chiếu khóa cục bộ; không cho phép
dùng luồng này vượt qua trạng thái disabled thực sự của nguồn LDAP.

## Thao tác quản trị nên thực hiện

- Đồng bộ LDAP: chọn full/changed, ghi lý do, theo dõi kết quả đến khi kết thúc; đọc các
  cảnh báo chưa liên kết/xung đột và bằng chứng trước khi xử lý.
- Khi báo vượt quyền: kiểm HTTP/code/requestId, đúng tài khoản và thời điểm. Một lần từ chối
  không đủ kết luận cố tình tấn công. Tiếp nhận điều tra rồi chọn biện pháp phù hợp.
- Nghi lộ phiên: thu hồi phiên. Nghi thiết bị chấm công bị dùng trái phép: thu hồi thiết bị
  và phiên. Cần cô lập tài khoản: khóa tài khoản. Không vô hiệu hóa bảo vệ admin để xử lý nhanh.
- Nếu PARTIAL: kiểm IAM và lịch sử hành động trước khi thử lại; không ghi nhận đã khắc phục
  chỉ vì đã bấm nút. Kiểm chứng độc lập trước đóng sự cố.
- Khi ngừng chia sẻ: đóng rule LAN; không mở cổng DB/LDAP/IAM admin ra mạng.

## Các phần còn cần nghiệm thu/phát triển tiếp

- Đăng nhập LDAP/OTP thật, khóa nguồn, mất nguồn, thay đổi nhóm, mở lại và đồng bộ định kỳ
  trên môi trường đang chạy. Không dùng lịch sử synced để khẳng định kết nối hiện tại.
- Hai thiết bị thật: TLS tin cậy, đăng ký khóa riêng, xác nhận QR, ghi công đúng người,
  chặn dùng lại mã/chữ ký và đối chiếu bảng công.
- Quy trình cấp mới LDAP đã có liên kết được phê duyệt: không thêm tự động theo tên cho tiện.
- Feed cảnh báo đang polling SQLite; cần hợp nhất nguồn PostgreSQL/Python và cơ chế phát lại
  trước khi hứa không bỏ sót cảnh báo khi số lượng lớn.
- Chưa thêm phân công/SLA, phê duyệt hai người hoặc tự động khóa IP; đây là đề xuất,
  không phải chức năng đã hoàn thành. Chặn IP sau proxy phải có chuỗi proxy tin cậy rõ ràng.
- Cùng mạng không chứng minh vị trí làm việc. Chia sẻ 4G/5G qua hotspot chỉ là đường mạng,
  không tự mở rộng chính sách chấm công hoặc cho phép chấm công hộ.

Hướng dẫn vận hành: [Chạy chung mạng nội bộ](CHAY_CHUNG_MANG_NOI_BO.md).

# Phòng vệ theo phiên trên Nhịp Security

Mở [localhost](http://localhost:15175), đăng nhập bằng tài khoản admin hoặc auditor. Nhấn **Ctrl + K**, nhập **phong ve theo phien**, nhấn Enter. Màn hình dùng dữ liệu của phiên được cấp quyền. Các vai trò nhân viên và quản lý không được đọc hai API bên dưới.

## Khi trình bày trước giảng viên

1. Bấm **Phân tích lại**, chỉ ra giờ kết thúc cửa sổ và số sự kiện mỗi nguồn. Mỗi truy vấn lấy tối đa 3.000 dòng mới nhất trong 5 phút theo đồng hồ máy chủ. Nếu có nhiều dòng hơn, trang hiện cảnh báo giới hạn. Cửa sổ có thể không có sự kiện đăng nhập nếu người dùng đã vào hệ thống từ trước.
2. Mở **Đối chiếu và xử lý**. Giải thích điều kiện, nguồn và hướng xác minh. Mỗi quy tắc hiển thị tối đa 10 nhóm gần nhất, gồm mốc đầu, cuối và số lượt. Nút mở nhật ký dẫn tới trang tra cứu chung. Dùng khoảng giờ để đối chiếu. Các trang chi tiết có thể chứa thông tin nhận diện, cần kiểm tra trước khi chia sẻ màn hình.
3. Bật **Chỉ hiện quy tắc có tín hiệu** để lọc. Không kết luận an toàn chỉ từ việc không có tín hiệu. Cùng một sự kiện có thể góp phần vào nhiều quy tắc.
4. Bấm **Kiểm tra toàn vẹn**. Đọc số bản ghi đã đối chiếu và giới hạn của kết quả. Không sửa dữ liệu thật để minh họa sai lệch.
5. Với phần chặn ghi, dùng ca đối chứng cô lập trong backend/defense.test.js. Không gây từ chối quyền hàng loạt trên tài khoản vận hành để tạo hình minh họa.

## Sáu tín hiệu được đối chiếu

| Quy tắc | Điều kiện trong 5 phút | Cần kiểm tra thêm |
| --- | --- | --- |
| MULTI_ACCOUNT | Cùng IP ghi nhận lỗi đăng nhập cho ít nhất 5 tên tài khoản | Mạng dùng chung hoặc proxy có thể gom nhiều người vào cùng địa chỉ. |
| LOGIN_RECOVERY | Ít nhất 3 lần lỗi rồi thành công với cùng mã người dùng và ứng dụng | Người dùng có thể đã gõ nhầm. Sự kiện thiếu định danh không được ghép. |
| SESSION_NETWORK | Ít nhất 3 IP trong các yêu cầu được phép của cùng người và phiên | Kiểm tra VPN, proxy, chuyển Wi-Fi hoặc mạng di động. |
| ACCESS_BURST | Ít nhất 5 phản hồi 403 thuộc nhóm từ chối quyền của cùng người và phiên | Kiểm tra thay đổi phân quyền, lỗi điều hướng và nhóm nghiệp vụ. |
| REVOKED_REUSE | Ít nhất 2 phản hồi 401 do thu hồi hoặc kết thúc SSO của cùng người và phiên | Có thể do tab cũ vẫn gọi API. |
| WRITE_PAUSED | Có phản hồi 429 với mã RISK_WRITE_PAUSED | Đã có thao tác ghi bị hạn chế. Tín hiệu này có thể vẫn còn sau khi giới hạn hết hiệu lực. |

## Từ phát hiện đến ngăn chặn

Máy chủ nhận yêu cầu qua backend/app.js và thực hiện xác minh hiện có. Trong backend/defense.js, writeGuard chạy trước bước ghi nhận yêu cầu chống lặp. Máy chủ tìm lần từ chối thứ năm tính từ mới nhất của đúng người và phiên trong 300 giây. Chỉ tính HTTP 403 thuộc INSUFFICIENT_ROLE, CROSS_TEAM, NOT_OWNER, ADMIN_SCOPE_REQUIRED, DASHBOARD_ACCESS_DENIED, CLIENT_SCOPE_DENIED, PROTECTED_ADMIN và SELF_APPROVAL.

Nếu đủ ngưỡng, các thao tác ghi dưới /api/admin, /api/security và /api/governance nhận 429 cùng Retry-After. Giới hạn áp dụng cho yêu cầu mới, không hủy giao dịch đã bắt đầu. Yêu cầu bị chặn không tự kéo dài thời hạn. Phép đọc vẫn phải qua RBAC. Các phiên khác không bị khóa theo. Tín hiệu thay đổi IP hoặc lỗi đăng nhập không tự khóa tài khoản. Ngưỡng 5 lần trong 5 phút là lựa chọn ban đầu của đồ án, cần hiệu chỉnh theo lưu lượng thật và tỷ lệ cảnh báo nhầm.

Khi bị chặn, cơ chế ghi sự kiện sẵn có tạo cảnh báo mức cao qua backend/security-response.js, liên kết với bằng chứng. Năm quy tắc hành vi được tổng hợp khi đọc, không phải năm tiến trình nền tự tạo hồ sơ mới. Không dùng số nhóm trên màn hình để suy ra số sự cố đã xác nhận.

## API và nơi triển khai

| Thành phần | Chức năng |
| --- | --- |
| GET /api/security/defense | Đọc events và identity_events trong SQLite nghiệp vụ, trả thống kê và mốc thời gian, không trả tên, IP, nội dung yêu cầu hoặc mã phiên. |
| GET /api/security/defense/integrity | Đối chiếu nội dung, liên kết trước và chuỗi SHA-256 trên tối đa 500 sự kiện cuối trong khoảng có liên kết. |
| web-unified/src/Defense.jsx | Lọc quy tắc, xem hướng xác minh, mở nhật ký và đọc kết quả kiểm tra. |
| scripts/unified_headers.mjs và scripts/copy_dev_gateway.mjs | Giới hạn nguồn script và kết nối của giao diện tĩnh về cùng origin, cấm nhúng trang vào khung, giới hạn quyền trình duyệt. Camera và vị trí vẫn được cho phép cùng origin. Keycloak quản lý chính sách trang đăng nhập riêng. |

Kiểm tra toàn vẹn có các trạng thái consistent, mismatch, gap, unavailable và uncovered. Kết quả khớp chỉ áp dụng cho đoạn vừa kiểm tra. Dữ liệu trước liên kết đầu tiên có thể chưa được bảo vệ. Mốc nằm cùng kho nên không thể xác minh độc lập việc xóa cả bản ghi lẫn liên kết tương ứng ở cuối chuỗi hoặc viết lại toàn bộ chuỗi. Đây là kiểm tra SQLite cục bộ, không xác nhận kho Audit PostgreSQL.

## Phạm vi xác minh

- [Kết quả Node](../word/minh_chung/tong_ket/phong-ve-phien.txt) gồm 152 ca cô lập. Các lượt đối chiếu trên từng API nằm bên trong bộ kiểm thử, không cộng vào 152.
- tests/unified-browser.cjs kiểm tra bốn vai trò trên Chrome với dữ liệu mô phỏng, gồm lọc, mở hướng dẫn, cảnh báo sai lệch, màn hình hẹp và quyền camera, vị trí, micrô.
- Kiểm tra thật ngày 20/12 xác nhận HTTPS, màn hình đăng nhập, issuer, bản build, header và trạng thái sẵn sàng. Chưa sử dụng tài khoản thật để nghiệm thu các quy tắc. Không tự kích hoạt kịch bản ghi trên môi trường vận hành.

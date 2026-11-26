# Quyết định và vấn đề cần xác nhận

## D/E/F/G — hồ sơ và avatar (20/11/2026)

- Được phép triển khai source UI/avatar/HR theo chỉ thị mới; không cần hỏi lại quyền sửa workspace. Build/browser hiện bị sandbox chặn subprocess; không tự nâng quyền, chờ môi trường được người dùng cho phép.
- Tái sử dụng AccountsPanel/DataTable và EmployeeDialog: lọc/tìm/phân trang phía client theo API danh sách hiện có, không tạo API danh sách trùng. Team là phòng ban; chức vụ riêng jobTitle không thay role. Manager/Auditor không có quyền HR của Admin.
- Form mới gửi version; API giữ tương thích client cũ không gửi version. Form quản trị cũ bị chặn trước remote write; hồ sơ cá nhân kiểm version trong transaction. Không lưu bản nháp chứa thông tin riêng tư vào localStorage.
- Avatar chỉ owner, không có API sửa ảnh người khác kể cả Admin. PNG RGB/RGBA 8-bit không xen kẽ, ≤512×512/256 KiB; xác minh signature/CRC/chunk/filter, giải nén giới hạn và tái nén, bỏ metadata. Chưa nhận JPEG/SVG/GIF/APNG.
- Ảnh là BLOB một hàng/người trong database copy-dev, không nhận tên/path từ client; thay/xóa cùng transaction audit, giữ quota 5 upload/giờ qua lần xóa. Migration tường minh; storage guard từ chối file ngoài vùng copy-dev. Không cleanup filesystem hoặc VACUUM tự động.
- Dùng thiết kế PNG giới hạn theo [đặc tả W3C](https://www.w3.org/TR/png-3/); không thêm dependency native trong đợt sandbox. Browser/build và tích hợp thực vẫn cần nghiệm thu trước đưa vào vận hành.

## Quyết định source A/B/C — 20/11/2026

- Hồ sơ mở rộng dùng employee_profiles, migration tường minh; startup không tự tạo bảng. API mới 503 nếu chưa migrate; API cũ giữ nguyên.
- department đọc từ staff.team; Admin cập nhật qua luồng tài khoản hiện có. Không tạo nguồn phòng ban thứ hai. LDAP giữ READ_ONLY.
- Các vai trò tự sửa thông tin liên hệ; chỉ Admin sửa jobTitle/hồ sơ người khác. Manager/Auditor không mặc định được đọc thông tin riêng tư nhân viên khác.
- Kiểm tra trùng không phải bằng chứng liên kết danh tính. Giữ binding issuer/subject/provider/entryUUID; email trùng chặn để đối chiếu thủ công.
- Avatar và UI sửa hồ sơ chưa triển khai. TLS LDAP, federation/import và migration thật còn chờ phê duyệt.
- Chi tiết bằng chứng: [A_B_C_RESULTS.md](A_B_C_RESULTS.md).

## Chỉ thị phiên tự động mới

Đã được phép sửa source/test/migration chưa áp dụng và tự chuyển nhóm A (cô lập), B (LDAP/danh tính), C (hồ sơ) khi test đạt. Không cần hỏi lại quyền triển khai source. “C” mới là hồ sơ nhân viên, không phải QR/GPS bị hoãn trong kế hoạch cũ. Vẫn không Docker/provision/IAM thật/migration dữ liệu hiện có, không escalation/commit/push.

Fixture identity được tạo hoàn toàn mới trong bộ nhớ; tài khoản disabled, chưa có TLS/runtime activation. Không tin UUID đề xuất trước đối chiếu realm sau import. Không lưu secret ra log hoặc dùng dữ liệu thật để làm fixture.

Ngày 20/11/2026. Quyền A0.1 đã cho tạo cấu hình riêng và kiểm tĩnh/đọc metadata, **chưa cho provision hoặc chạy môi trường**. Không kiểm kê lại repository, không sửa nghiệp vụ. Kết quả: [A0_1_RESULTS.md](A0_1_RESULTS.md).

## Quyết định A0.1 đã chốt và phần còn chờ

Đã chốt chung Docker Desktop, project zt-copy-dev, realm company-iam-copy-dev, cổng IAM 18080/Backend 13001/Web 15173–15174/Audit 18090 và bộ file riêng. Cổng hiện không có listener; chưa biết resource collisions vì Engine pipe thiếu. A0-01…A0-04 đã được duyệt trong phạm vi A0.1, không hỏi lại. Còn chờ review file, metadata sau khi operator tự mở Docker, và quyền tạo credential/fixture/realm/resources/start cụ thể; không tự chuyển A0.2. Giữ chưa gateway/LAN/LDAP sync.

## Đã xác định

| Mã | Quyết định / căn cứ |
|---|---|
| D01 | Bảo vệ tuyệt đối D:\ZeroTrust; A0.1 chỉ tạo bộ config/template/checker riêng và cập nhật context trong bản sao, giữ source nghiệp vụ và cấu hình cũ |
| D02 | Giữ công nghệ hiện có. Đây là hai SPA React/Vite + Express/SQLite, IAM Keycloak/PostgreSQL, LDAP và Audit Python/PostgreSQL riêng |
| D03 | Giữ JWT/RBAC/PKCE/MFA/owner/team/containment; không dùng quyền UI để thay kiểm soát Backend |
| D04 | Kế thừa identity bindings đã viết, không rekey LDAP hoặc fallback username. Theo lịch sử 18/11 source đã duyệt/test fixture, nhưng runner/apply/restart live chưa hoàn tất; đợt này không xác minh live |
| D05 | Không khởi động bản sao với env/cổng/project hiện tại. Cô lập phải đi trước chạy thử; không coi tên folder mới là môi trường mới |
| D06 | Tạm hoãn C hoàn toàn; test nền tảng bảo mật vẫn đi kèm mọi thay đổi A/B |
| D07 | Không chạy test ở Đợt 1: runner có thể ghi ngoài docs và PostgreSQL fixture có thao tác Docker, trái phạm vi hiện tại. Chỉ kiểm tra source test và tài liệu lịch sử |

## Cần người dùng phê duyệt trước giai đoạn sau

| Mã | Quyết định cần chốt | Phương án đề xuất / ảnh hưởng |
|---|---|---|
| P01 | Tạo config/checker A0.1 đã hoàn thành; provision/start còn chờ | Static PASS, metadata Docker chưa đủ; không chuyển A0.2 |
| P02 | Đã chốt chung Docker Desktop | Project/containers/volumes/networks/credential riêng; không dừng stack gốc để giải phóng tài nguyên |
| P03 | Đã chốt namespace/realm/năm cổng A0.1; chưa LAN | Loopback, cổng snapshot trống; phải kiểm lại trước start; không gateway hoặc publish LDAP/PG |
| P04 | Hợp đồng local/LDAP và enrollment mới | Giữ hai UUID qua binding; chốt ai xác minh entryUUID/provider/source interval, cách tạo staff+binding mới và xử lý duplicate. Thiếu proof phải chặn, không ghép theo username/email |
| P05 | Phạm vi sửa dữ liệu gốc về sau | Hiện không được phép. Nếu cần xử lý bốn LDAP trong báo cáo lịch sử, đó là đợt riêng với kiểm chứng nguồn/plan/backup/writer inventory và quyền apply riêng, không suy từ A của bản sao |
| P06 | Chính sách username/email | Username có phân biệt hoa/thường không; email có bắt buộc duy nhất giữa local/LDAP không; quy trình conflict/rename. Đề xuất phát hiện và chuyển review, không auto-merge |
| P07 | Hồ sơ HR và quyền sửa | Chốt name/email/phone/address/avatar/department/job title, trường tự sửa, trường admin và trường LDAP làm nguồn; không dùng role làm chức vụ |
| P08 | Tổ chức phòng ban | team đơn hiện tại hay department có danh mục/cấu trúc; một hay nhiều team, quản lý được giao phạm vi thế nào. Chọn tối thiểu cần thiết trước schema |
| P09 | Quyền Auditor | Giữ ngoại lệ ghi nhãn Detection/rà soát quyền như hiện tại hay chuyển read-only thực sự? Thay đổi phải đồng bộ API/UI/tests, không chỉ sửa mô tả |
| P10 | App hợp nhất và đăng nhập ở B | Chọn app đích/client/audience. Đề xuất redirect Code+PKCE + theme Keycloak; nếu bắt buộc không redirect cần review thiết kế và chờ quyết định, không dùng password grant |
| P11 | Tiêu chí nghiệm thu A/B | Duyệt suite cần chạy, môi trường fixture và tích hợp riêng; source PASS khác live PASS. Bổ sung CLI binding/projection xuyên subject trước use case liên quan |

## Chưa thể kết luận từ kiểm kê tĩnh

- Project name/container/volume/network IDs, process/task/port nào đang hoạt động; có thực sự chia sẻ dữ liệu với gốc hay chưa.
- Effective Keycloak realm/client/mapper/service-account permissions, duplicate-email policy, MFA/SSO thực và LDAP bind/sync hiện tại.
- Schema/rows/UUID/bindings đang có trong database hôm nay; tính toàn vẹn/backup hoặc dữ liệu lịch sử đã thay đổi sau 18/11.
- Phiên bản dependency thực cài, CVE status, hiệu năng/quy mô và độ phủ kiểm thử live. Không làm network/package audit ở đợt source-only này.

Không mở lại câu hỏi lịch sử đã được giải quyết như “source resolver có được viết chưa”: đã có trong repository. Vấn đề hiện tại là phần vận hành còn thiếu và quyền của đợt mới.

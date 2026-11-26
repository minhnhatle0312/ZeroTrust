# Kết quả phiên source A/B/C — 20/11/2026

Phạm vi: chỉ bản sao. Không provision, khởi động dịch vụ, kết nối IAM/LDAP thật, đọc/ghi database đang vận hành, commit hoặc push. Git index SHA256 vẫn là `48b842df01acf4a87224577da080b591899b1774f57a478833a9dfd0df528dce`.

## A — cấu hình và fixture

- `scripts/copy_dev_fixture.py`: hàm `build_bundle()` tạo realm với hai client PKCE S256, sáu UUID/tài khoản giả mới, đề xuất staff, LDIF ba tài khoản giả, cấu hình slapd và credential mới trong bộ nhớ. Không CLI export, không seed, không import và không gọi network.
- Tài khoản Keycloak bị vô hiệu hóa, không mật khẩu người dùng; LDAP không userPassword. Credentials quản trị/reader mới chỉ trả trong cấu trúc private, không log. Không dùng dữ liệu người thật.
- `tests/test_copy_dev.py`, `tests/test_copy_dev_fixture.py`, `tests/copy-dev-vite.test.mjs`: chống endpoint/cổng/mount/volume cũ, env kế thừa, xung đột IPv6, LDIF injection, weak grants và sai môi trường Vite.
- `python -I -B scripts/copy_dev.py check`: PASS source contracts, Compose resolve bằng credential giả trong bộ nhớ, bind readonly/no-autocreate, không external volume/container_name; năm cổng dự kiến rảnh tại lần kiểm tra này. Đây không phải bằng chứng Docker runtime đã sẵn sàng.
- Runtime vẫn NOT READY: cần TLS LDAP riêng, federation/service-account credentials riêng, import realm rồi xác minh UUID và phê duyệt kích hoạt. Bundle không phải gói provision tự động hoàn chỉnh.

## B — LDAP và danh tính

- `backend/identity-uniqueness.js`: kiểm tra username/email không phân biệt hoa thường theo SQLite `lower`, không tự liên kết khi trùng. Không thay đổi dữ liệu trùng sẵn có; cần đối chiếu thủ công. Unicode case-fold ngoài ASCII chưa được chuẩn hóa.
- `backend/operations.js`: kiểm tra trước remote và kiểm tra lại trước commit; nếu remote đã tạo nhưng local xung đột, dùng cơ chế containment hiện có. RBAC Admin và audit lỗi vẫn đi qua middleware hiện có.
- `backend/directory.js`: từ chối dữ liệu nhóm sai cấu trúc; chặn email trùng trước revoke và trong transaction sau await; log EMAIL_COLLISION không chứa thông tin cá nhân. Giữ issuer/subject/provider/entryUUID và bằng chứng binding hiện có.
- Mở rộng `backend/operations.test.js`, `backend/directory-errors.test.js`; dữ liệu email fixture nay riêng từng người, không làm yếu kiểm tra trùng.
- Không thêm kết nối LDAP trực tiếp: giữ adapter Keycloak federation đã có, kiểm chứng bằng test mock hiện có. Không tự đồng bộ hoặc tạo binding.

## C — API hồ sơ nhân viên

`backend/employee-profiles.js`, đăng ký trong `backend/app.js`:

| API | Quyền | Nội dung |
|---|---|---|
| GET/PATCH `/api/me/profile` | Tài khoản đã xác thực, hồ sơ của chính mình | preferredName, phone, address, birthDate, emergencyContact |
| GET/PATCH `/api/admin/users/:id/profile` | Admin | Trường cá nhân và jobTitle |

- name/email/department lấy từ staff hiện có; department chính là team. Thay đổi phòng ban, tên, email dùng PATCH `/api/admin/users/:id` hiện có (Admin, note bắt buộc, quy tắc LDAP read-only), không tạo nguồn dữ liệu cạnh tranh.
- Không cấp Manager quyền đọc liên hệ/ngày sinh của thành viên; Auditor chỉ được sửa hồ sơ cá nhân, không được truy cập hồ sơ người khác. Web B Admin/Auditor dùng được hồ sơ cá nhân với client scope kiểm soát tại Backend.
- Giới hạn trường, độ dài, ngày sinh, số điện thoại, ký tự điều khiển; audit không chứa giá trị hồ sơ. Ghi audit thất bại rollback transaction. API profile cũ giữ nguyên.
- `installSchema(db)` là migration tường minh tạo bảng employee_profiles; chỉ gọi trong fixture. Không đăng ký tự migration trong openStore/startup. API mới trả 503 PROFILE_SCHEMA_PENDING khi chưa có bảng.
- `backend/employee-profiles.test.js`: 14 ca cho bốn vai trò, IDOR, mass assignment, rollback, schema thiếu, vòng đời và Web B.
- Avatar chưa triển khai: phần giao diện đã kiểm tra hiển thị chữ cái; Backend chưa có pipeline lưu/upload và kiểm tra nội dung ảnh. Không nhận URL hoặc tệp tùy ý.

## Bằng chứng kiểm thử

| Bộ test | Pass | Fail |
|---|---:|---:|
| Python isolation + fixture | 13 | 0 |
| Vite config (mock filesystem) | 3 | 0 |
| operations | 26 | 0 |
| directory-errors | 10 | 0 |
| identity-bindings | 15 | 0 |
| identity-bindings.integration | 24 | 0 |
| security, attendance, corrections | 52 | 0 |
| employee-profiles | 14 | 0 |
| **Tổng** | **157** | **0** |

Chạy bằng `scripts/test_copy_dev_source.py` và hai lệnh test A ghi trên PROGRESS. Backend dùng SQLite bộ nhớ hoặc thư mục fixture riêng; IAM mock, HTTP loopback ngẫu nhiên của chính tiến trình. Preloader cấm dotenv, database ngoài fixture và network khác. Có test JWT thực trong bộ security; không phải kiểm thử tích hợp IAM/LDAP thật.

Runner tạo `.test-copy-source-<uuid>` trong bản sao và giữ fixture, không xóa đệ quy. Lần đầu runner dùng tempfile hệ thống gặp PermissionDenied cleanup; đã chuyển fixture vào workspace, không nâng quyền hoặc thay ACL. Có thể còn thư mục tạm của các lần đầu. Không coi lỗi cleanup là lỗi nghiệp vụ đã sửa; không tự dọn thư mục bị chặn.

## Cần phê duyệt trước chạy thực tế

1. TLS/credential mới, federation mapper/service account và kích hoạt tài khoản giả; xác minh ID sau import.
2. Provision tài nguyên project zt-copy-dev và khởi động môi trường riêng sau kiểm tra lại cổng/Docker metadata.
3. Áp dụng migration employee_profiles vào database copy-dev mới; không áp dụng vào database hiện có.
4. Kiểm thử tích hợp IAM/LDAP/Audit thật chỉ trên môi trường copy-dev đã xác minh. UI chỉnh sửa hồ sơ và pipeline avatar chưa nằm trong phần API đã bàn giao.

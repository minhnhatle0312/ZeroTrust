# Ma trận chức năng

Ngày 20/11/2026. Đánh giá source, không phải nghiệm thu live. “Chưa có” = không tìm thấy triển khai trong UI/API/schema liên quan đã kiểm tra; không suy từ tên file.

| Chức năng | Trạng thái | Bằng chứng và giới hạn |
|---|---|---|
| Admin tạo nhân viên | Đã có | operations.js POST /api/admin/users → Keycloak createUser → INSERT staff; hỗ trợ employee/manager/auditor, không cấp admin qua UI |
| Admin sửa tài khoản | Đã có | PATCH user, actions revoke/disable/enable/require-mfa, reset-password, session revoke; bảo vệ admin và chính người thao tác |
| Quản lý Manager/Employee/Auditor | Đã có | allowedRoles, updateUser realm role; token role phải khớp local role. Chưa có danh mục role tùy biến |
| Trạng thái tài khoản | Đã có | disabled, revoked_before, mfa_required, governance_state, directory_status; đối chiếu enabled/required actions/session Keycloak |
| Phòng ban/nhóm | Chưa hoàn chỉnh | staff.team là TEXT; LDAP group mappings cố định trong JSON. Chưa thấy bảng/API CRUD department, hierarchy hoặc nhiều team mỗi nhân viên |
| Chức vụ | Chưa có | Schema/profile DTO không có job title/position độc lập; role bảo mật không thay chức vụ |
| Liên kết local–Keycloak | Đã có, gắn ID | Bootstrap kiểm ID; tài khoản local dùng staff.id=Keycloak sub. Ledger đối soát lịch sử chỉ làm ngữ cảnh, không auth fallback |
| Liên kết LDAP–Keycloak–local | Chưa hoàn chỉnh vận hành | identity-bindings.js có resolver/facade và tests; không auto-install schema, không migration runner production/API ghi binding; không biết dữ liệu thật hôm nay |
| Nhập LDAP mới | Chưa hoàn chỉnh | directory.apply yêu cầu binding đã xác minh, không INSERT staff tự động; cần workflow enrollment/binding được duyệt |
| Username trùng | Đã có guard | UNIQUE staff.username, kiểm COLLATE NOCASE ở create/LDAP/workflow, nhận conflict Keycloak; chưa là công cụ phát hiện/gộp trùng toàn hệ thống |
| UUID/binding trùng | Đã có guard | PK staff.id, PK issuer+subject, unique active staff/entry và assertAvailable; không tự rekey hoặc merge |
| Email trùng | Chưa hoàn chỉnh | Có validate định dạng và trường email, không UNIQUE email/đối soát email toàn hệ thống trong SQLite. Chính sách duplicate email hiệu lực tại Keycloak chưa đọc live |
| Hồ sơ cơ bản | Đã có | id, username, name, email, team, role và trạng thái; /api/profile; PersonalProfile và EmployeeDialog |
| Hồ sơ cá nhân đầy đủ | Chưa hoàn chỉnh | Chưa thấy ngày sinh, địa chỉ, điện thoại, liên hệ khẩn cấp; chỉ email cho thông tin liên hệ |
| Ảnh đại diện | Chưa có upload | UI dùng chữ đầu tên trong shell-avatar; không có endpoint upload/storage/schema ảnh |
| Nhân viên tự sửa hồ sơ | Chưa có | /api/profile chỉ GET; PATCH hồ sơ qua admin; LDAP chỉ sửa tại nguồn/qua quy trình phù hợp |
| OIDC Code + PKCE | Đã có | auth-controller standard/S256, Keycloak JS, JWT verifier; lab-config có direct grants/implicit=false. Effective config live chưa xác minh |
| SSO/logout/refresh | Đã có | AuthGate, monitorSession, account/session cache, /api/me/sessions; browser thật chưa chạy |
| MFA | Đã có cơ chế | Kiểm mfa_required, remote configured/required actions; recovery TOTP, điều hướng Keycloak enrollment. Không khẳng định mọi login đều đã đạt MFA/step-up thực tế |
| RBAC Backend | Đã có | app.js roles/scope, client scope, owner/team, self-approval guard; governance và incident có guard riêng |
| Audit truy cập trái phép | Đã có | store.event lưu DENY và một số reason tạo alert/evidence; collector login và central outbox |
| Check-in/check-out | Đã có | Giờ server, ngày UTC+7, unique user/day, chống check-in/out lặp; chưa hỗ trợ nhiều ca/ca qua đêm |
| Đơn điều chỉnh | Đã có | Tạo/xem/rút pending, 31 ngày gần nhất, giờ cùng ngày; không phải hệ thống nghỉ phép/tăng ca tổng quát |
| Duyệt đơn | Đã có | Manager cùng team/Admin; không tự duyệt; approved cập nhật attendance trong transaction |
| Đơn nghỉ phép/tăng ca/công tác | Chưa có | Không có model/routes tương ứng trong inventory nghiệp vụ |
| Báo cáo/bảng công/CSV | Đã có cơ bản | AttendanceTable/TeamWorkspace/ExportButton, API tháng, workspace insights; analytics audit/security. Chưa có payroll hoặc báo cáo HR tùy biến |
| Dashboard theo vai trò | Đã có | App A/B và shared panels; hai giao diện responsive còn tách app/client/build |
| Quản trị vòng đời | Đã có, còn giới hạn LDAP | Join/change/leave có approval/version/history/containment; LDAP source_write cần CLI, CLI legacy bị chặn khi schema binding tồn tại |
| Cấp quyền có hạn | Đã có | access_requests, manager/admin approval, tài nguyên catalog giới hạn; không thay realm role hoặc cấp quyền Web B |
| Rà soát quyền | Đã có | access_reviews/items, snapshot và khuyến nghị; admin/auditor được ghi review theo source |
| Audit tập trung | Đã có | SQLite outbox → PostgreSQL Audit; API qua Backend/service token; chưa kiểm chứng độ trễ/replay với môi trường thật hôm nay |
| Cảnh báo/Detection | Đã có | Rules, baseline, labels, evaluations; notify trong ứng dụng. Chưa thấy tích hợp email/SMS/webhook cảnh báo vận hành |
| Điều tra sự cố | Đã có | Local + Audit, evidence/timeline/history/version, assessment/recommendation/actionRefs/verification; admin ghi, auditor đọc incident |
| Điều tra xuyên UUID LDAP | Chưa hoàn chỉnh | Alias history phục vụ ngữ cảnh; incident raw-ID guard vẫn giữ; PostgreSQL identity projection chưa triển khai |
| Hợp nhất Web A/B | Chưa có | Chia shared component, nhưng vẫn hai entry point, hai clients, hai app |
| QR/thiết bị/GPS/IP/MAC/BLE cho chấm công | Tạm hoãn C | IP có trong audit, không tương đương xác minh vị trí/thiết bị chấm công. Không thiết kế hoặc triển khai C trong đợt này |

## Phân biệt bằng chứng kiểm thử

- Đợt kiểm kê này: chỉ đọc source, cấu hình và tài liệu; **không chạy test, không build, không truy vấn DB/IAM, không chứng nhận tích hợp**.
- Lịch sử 18/11: `../TRIEN_KHAI_IDENTITY_BINDINGS.md` ghi 343/343 PASS, SQLite/HTTP/JWT trên fixture, IAM giả. Không coi đây là 343 test vừa chạy hoặc bằng chứng Keycloak/TOTP/LDAP/PostgreSQL thật.
- Lịch sử 09/11: `../BAO_CAO_NGHIEM_THU_ZERO_TRUST.md` ghi 286 test cô lập và 236 kiểm tra browser mocked. Không cộng các mốc để tạo tổng PASS mới.
- Source hiện có test RBAC/IDOR/JWT/session/MFA, binding/provider/retired/conflict, audit retention/evidence, workflow, UI logic và browser giả lập. PostgreSQL fixture tests có guard và thao tác schema riêng; runner chuẩn bị fixture vẫn tạo Docker nên bị cấm ở đợt này.
- Cần nghiệm thu riêng: SSO hai app thật, TOTP, LDAPS end-to-end, workflow nguồn LDAP với binding, PostgreSQL projection xuyên subject, responsive/accessibility thực tế và đồng bộ khi lỗi một phần.

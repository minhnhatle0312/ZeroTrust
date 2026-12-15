# Kế hoạch nâng cấp — chờ phê duyệt

Ngày 20/11/2026. Chỉ là kế hoạch; không có thay đổi nghiệp vụ hay hạ tầng trong Đợt 1. Giữ React/Vite, Express/Node, Python, Keycloak, LDAP và các kho hiện tại cho đến khi có lý do kỹ thuật được duyệt để đổi.

**A0.1 đã tạo/kiểm bộ file riêng:** xem [A0_1_RESULTS.md](A0_1_RESULTS.md). Giữ config cũ và code nghiệp vụ; launcher mới chỉ check, không start/provision. Static/cổng PASS, Docker metadata UNKNOWN do thiếu Engine pipe. Chờ người dùng review, metadata mới và quyền A0.2; không sửa server/bootstrap/common hoặc chạy runner tuần cũ.

## A — Nền tảng

| Nhóm / thứ tự | Kết quả cần đạt | Nhóm file dự kiến; chỉ sửa khi được duyệt | Điều kiện nghiệm thu |
|---|---|---|---|
| A0. Cô lập trước mọi chạy thử | Bộ cấu hình/launcher riêng, chặn default endpoint và path cũ | Dự kiến tạo docker-compose.copy-dev.yml, deploy/copy-dev templates, web-*/vite.copy-dev.config.js và launcher/preflight mới; env/data giả dưới .local/copy-dev. Giữ config hiện tại và code nghiệp vụ | Manifest trong A0_ISOLATION_PLAN, env inheritance/envDir được kiểm soát; review file trước Docker/provision, rồi review startup writes trước Backend; chưa sync LDAP |
| A1. Chuẩn hóa hợp đồng danh tính | Rõ local staff ID, remote subject, issuer/provider/source/entryUUID, sở hữu dữ liệu và quyền thay đổi | backend/identity-bindings.js, bootstrap.js, auth.js, app.js, historical-identity.js; docs thiết kế hiện hữu và context | Giữ UUID/history, retired/wrong issuer/provider/duplicate/unproven fail closed; tận dụng source bindings đã có, không viết lại |
| A2. Hoàn thiện LDAP/binding trên fixture | Enrollment/binding có proof; quy trình migration production được review nhưng chưa apply; công cụ nguồn tương thích | backend/directory.js, directory-schedule.js, keycloak-admin.js, governance.js; scripts/identity_binding_guard.py, directory_user.py, process_governance.py, restore_week5.py, restore_week6.py; runner binding mới nếu được duyệt; tests binding/design | Trường hợp mới/cũ/missing/conflict/partial, source receipt, preserved FK/JSON/outbox; backup/marker/recovery rehearsal trên dữ liệu giả. Không chạy reconcile demo/MFA cũ để sửa LDAP |
| A3. Tài khoản và chất lượng dữ liệu | Tạo/sửa/status/role nhất quán, duplicate username/email/UUID và lỗi một phần được xử lý rõ | backend/operations.js, week5.js, keycloak-admin.js, governance.js, store.js; shared/operations.jsx, admin.jsx, governance.jsx; tests operations/security | Policy email/username được chốt, unique/race tests, account protected, LDAP read-only; không tăng quyền service account thật để làm test đạt |
| A4. Hồ sơ, phòng ban/chức vụ | Phân biệt hồ sơ HR với auth role; tự sửa/admin sửa theo từng trường; avatar nếu được chọn | Schema/migration riêng được duyệt; backend/app.js/operations.js hoặc module profile mới nhỏ; shared/operations.jsx; Web A panels; tests owner/profile | Chốt trường/nguồn dữ liệu trước schema; test owner/IDOR, field allowlist, validation, file upload nếu có, hồi quy LDAP. Không tái cấu trúc đại trà |
| A5. Đối chiếu audit liên quan danh tính | Không mất raw subject, liên kết lịch sử có provenance; giải quyết giới hạn incident xuyên subject | backend/central-audit.js, identity-events.js, incidents.js; audit/schema.sql, service.py, incidents.py, detection.py; tests incident/retention/binding | Kiểm cả actor và target, interval/retired, không falsely verified; chưa coi A hoàn tất vận hành nếu phần này cần cho use case mà vẫn thiếu |

A1–A2 cần kế thừa `../THIET_KE_LIEN_KET_DANH_TINH_LDAP.md` và `../TRIEN_KHAI_IDENTITY_BINDINGS.md`. Theo tài liệu 18/11, source bindings đã được duyệt và viết; **chưa có quyền migration thật trong đợt hiện tại**, không quay lại kết luận “chưa triển khai resolver”. Việc dữ liệu gốc có cần sửa sau này là phạm vi riêng, không nằm trong A của bản sao nếu chưa được yêu cầu.

## B — Hợp nhất hệ thống

1. Chốt một app/shell responsive dùng các module đã có; chuyển từng nhóm màn hình và route, không rewrite đồng loạt.
2. Chốt client/audience cho app hợp nhất trong realm cô lập; cập nhật auth-controller, keycloak config và Backend client allowlist cùng tests. Menu theo Admin/Manager/Employee/Auditor, quyền vẫn kiểm ở Backend.
3. Dùng redirect Code+PKCE đến Keycloak với theme đồng bộ thương hiệu. Nếu yêu cầu “không chuyển hướng”, trình bày phương án và chờ quyết định; không chuyển sang password grant hoặc thu password trực tiếp trong React. BFF chỉ đánh giá nếu có nhu cầu kiến trúc rõ ràng, không mặc định thêm.
4. Giữ deep link incident, draft/version conflict, owner/team, SSO/logout, role change/revocation và khả năng responsive/accessibility. Nghiệm thu đầy đủ trước bỏ entry point cũ.

File trọng tâm: `web-a/src/{main,App,WorkspacePanels}.jsx`, `web-b/src/{main,App,IncidentWorkspace,IncidentEditor}.jsx`, shared auth/UI/panels, `backend/auth.js`, `app.js`, cấu hình client và bộ test browser/API. Lựa chọn app đích cần người dùng duyệt.

## C — Tạm hoãn

QR động, xác minh thiết bị, MFA chấm công, GPS/IP/MAC/BLE không được thiết kế chi tiết hoặc triển khai. Audit đang ghi IP không đồng nghĩa C đã có.

## D — Bảo mật, kiểm thử và bàn giao

- Chuẩn hóa audit/alert policy, retention, delivery/reconciliation, phân biệt trạng thái incident thực và khuyến nghị.
- Hoàn thiện ma trận RBAC/IDOR/client scope, tích hợp Keycloak–LDAP–SQLite–PostgreSQL trong môi trường riêng, browser/TOTP thật và hồi quy.
- Gom danh sách suite hiện tại rõ ràng: runner phase6/package test hiện không bao phủ tự động mọi suite binding mới. Không tự động thu gom test live theo glob.
- Bàn giao runbook và bằng chứng, phân loại mocked/fixture/live; chỉ publish/deploy sau chỉ thị riêng. Test bảo mật nền tảng chạy ngay trong A/B khi thay đổi, không dồn tới D.

## Cách chia việc để tiết kiệm token và tránh sửa rộng

1. Mỗi phiên đọc PROGRESS/DECISIONS và một tài liệu chuyên đề; xem Git delta, chỉ mở file/symbol tương ứng trong PROJECT_MAP. Không quét repository lại.
2. Mỗi lát cắt gồm một hợp đồng API/dữ liệu, module backend, UI nếu cần và test hành vi liên quan; hoàn thành nghiệm thu lát cắt trước mở nhóm khác.
3. Tách UI/nghiệp vụ/auth/phân quyền/data khi phải sửa vùng đó; tên rõ, tái dùng helpers, tránh hardcode. Không refactor module tốt chỉ để đồng bộ phong cách.
4. Chạy suite hẹp thích hợp sau thay đổi, broaden khi có rủi ro xuyên module hoặc trước mốc nghiệm thu; không chạy lại suite đã đạt nếu không có delta/rủi ro mới.
5. Cập nhật các tài liệu context bị ảnh hưởng bằng trạng thái, file/symbol, test evidence và quyết định; không chép source/log/raw response. Chỉ cập nhật PROJECT_CONTEXT gốc khi phạm vi mới cho phép ghi ngoài codex-context.
6. Mỗi bước chốt điểm dừng rõ: source/fixture đạt không cấp quyền tạo hạ tầng, migration, restart/sync hoặc triển khai thật.

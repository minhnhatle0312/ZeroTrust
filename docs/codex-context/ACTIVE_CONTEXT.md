# ACTIVE CONTEXT — ZeroTrust Unified copy-dev

Cập nhật 20/11/2026, A0.2 offline/runtime preflight. Đọc checkpoint trước source.

## A0.2 — trạng thái mới nhất, DỪNG trước Docker write
- Được phép chuẩn bị offline/runtime sau isolation PASS; chưa được phép Docker write,
  IAM/LDAP live, activate accounts, migration/seed runtime hoặc khởi chạy Backend/Unified.
- Người dùng xác nhận Engine29.9.1, original projects đang chạy, Unified browser/build PASS.
- Lượt này: static contracts, Compose resolve giả, inherited-env và ports18080/13001/18090/15175 PASS.
- Docker metadata trong sandbox ACCESS_DENIED. Không escalation/lặp lệnh không đổi điều kiện.
- .local/copy-dev và .runtime/copy-dev chưa tồn tại; chưa tạo credentials/CA/SQLite runtime.
- scripts/copy_dev_prepare.py: preflight trước ghi, Git ignore/private ACL trước secret;
  repeat prepare chỉ verify sealed output và trả ALREADY_PREPARED, không ghi đè.
- scripts/copy_dev_runtime.py check: Engine/resources/ports, ACL/path/hash, env/credential,
  realm/users/federation/LDIF hash, TLS hostname/keypair, resolved Compose env runtime.
- Seal chỉ chống đổi artifact ngoài ý muốn; không phải chữ ký chống owner sửa cả seal.
- Incomplete/changed runtime hoặc resource copy-dev đã tồn tại đều BLOCKED, không cleanup/reuse.
- Database fixture7 startup+4 initialize+4 migrate PASS; runtime DB chờ observed IAM IDs,
  không dùng fixture/mock để đóng dấu identityVerified hoặc seed staff runtime.
- Copy-dev Python29 PASS; Backend regression289 PASS; frontend78 PASS, tất cả0 FAIL.
- Browser/Unified browser/build: PASS do người dùng xác nhận; lượt này không đổi frontend,
  không chạy lại subprocess browser/build đã biết bị sandbox chặn.
- directory/audit .dockerignore thêm env/key/DB/backup/credential exclusions.
- Runbook và lệnh Docker up CHỜ PHÊ DUYỆT: deploy/copy-dev/README.md.
- Ngoài sandbox: copy_dev.py check --metadata → copy_dev_prepare.py prepare →
  copy_dev_runtime.py check; cả ba không Docker write. Chỉ lên A0.2.3 sau phê duyệt riêng.

## An toàn và phạm vi
- Workspace D:\ZeroTrust - Copy; tuyệt đối không tác động D:\ZeroTrust.
- Chỉ source/config/test offline; không Docker, IAM/LDAP thật, seed/migration thật.
- Không commit/push/reset/index hoặc escalation. Không in secret, cookie, token.
- Index SHA256 giữ nguyên: 48b842df01acf4a87224577da080b591899b1774f57a478833a9dfd0df528dce.
- Không kiểm kê repo lại; đọc module liên quan. Không ghi đè staged/uncommitted work.
- GPS/MAC/BLE/QR/thiết bị và live deployment vẫn tạm hoãn.

## Kiến trúc một website
- Production: web-unified tại http://localhost:15175; Backend Express5/SQLite tại13001.
- web-unified/src/main.jsx: một AuthGate; keycloak.js: một adapter Code+PKCE S256.
- Keycloak copy realm company-iam-copy-dev, issuer localhost18080; client employee-portal.
- Không còn production import từ web-a/src hoặc web-b/src (graph traversal test PASS).
- Workspace.jsx/Security.jsx là module cùng app; routes.mjs quản lý #/work và #/security.
- App.jsx lấy role Backend; SectionContext/FrameContext cấp router/sidebar chung.
- React19/Vite6; web-unified có package.json/package-lock.json riêng.
- dependencies.mjs cung cấp singleton aliases cho Vite và browser fixture.
- Checkout offline còn dùng toolchain đã cài ở web-a/node_modules nếu Unified chưa npm ci.
  Không phải dependency source A/B; môi trường build mới chạy npm ci trong web-unified.
- Vite không đọc .env thật; build/cache trong .runtime/copy-dev, chặn path redirect.
- server.fs chỉ cho Unified/shared/toolchain, không phục vụ source A/B.
- Web A/B giữ compatibility re-export/CSS import để test cũ dùng, không có logic copy trùng.
- npm dev/build/preview A/B bị chặn bằng scripts/legacy_frontend.cjs.
- tests/copy-dev-build.mjs chỉ build Unified; chưa xóa các config legacy dùng đối chiếu.

## Module và nghiệp vụ giữ lại
- web-unified/src/Workspace.jsx, AdminHome.jsx, WorkspacePanels.jsx, workspace.mjs:
  chấm công, lịch sử/thống kê, lọc ngày/tháng/người, đơn điều chỉnh/rút/duyệt/từ chối.
- web-unified/src/Security.jsx, IncidentWorkspace.jsx, IncidentEditor.jsx,
  security-data.mjs/incident-editor.mjs: giám sát, directory, audit, detection, sự cố.
- shared/icons.jsx là nguồn icon chung; CSS nghiệp vụ chuyển sang web-unified/src.
- shared/admin.jsx/operations.jsx/EmployeeProfile.jsx/AvatarEditor.jsx: HR/profile/avatar.
- Employee sửa contact của mình; Admin thêm jobTitle; department=staff.team theo Admin flow.
- LDAP READ_ONLY; identity-bindings.js không ghép danh tính theo username/email.
- Avatar PNG owner-only, RGB/RGBA8,512x512/256KiB; CRC/size/decompression validation,
  bỏ metadata; SQLite BLOB/version/quota5 upload/giờ, không ghi đường dẫn do client cung cấp.
- Manager team scope, no self-review; Auditor không có HR Admin/đóng sự cố.
- Auditor vẫn có các quyền ghi review/label được guard hiện có cấp rõ; không mở thêm quyền.
- Không thay kiến trúc nghiệp vụ đang đạt test; no password login thay Keycloak.

## HTTP/API security
- backend/app.js: JWT trước business handler; roles + scope + binding/session/account checks.
- Production server.js dùng unifiedDeployment(): chỉ origin15175 và employee-portal/employee-api.
- Cấu hình origin legacy hoặc issuer không phải copy-dev bị từ chối trước startup.
- backend/auth.js: RS256/issuer/audience/expiry/nbf/azp/sid; thêm nonempty sub,
  iat nguyên và không ở tương lai. Không tin role/userId từ client body/query.
- app.js chặn HEAD tự chạy GET handler; PUT/DELETE không đăng ký vẫn404.
- OPTIONS allowlist giữ riêng; public GET /health,/ready không trả dữ liệu nghiệp vụ.
- roles middleware cung cấp metadata allowedRoles cho test, không thay kiểm tra quyền thật.
- backend/api-policy-map.js lấy ma trận trực tiếp từ Express routes, không endpoint giả.
- backend/api-policy.test.js:96 cặp API protected;192 missing/malformed-token checks;
  384 checks với JWT sai issuer/audience/signature/expiry qua verifier production;
  175 tổ hợp excluded-role/method trả403; public/unsupported method/audit tests.
- Có kiểm tra valid JWT ALLOW, mutation201/duplicate409, chỉ một business write,
  không thêm ALLOW khi thất bại; không lưu body/query/bearer/cookie secret trong audit.
- Không coi deny matrix là valid-business-ALLOW coverage đầy đủ cho mọi endpoint.
  Các luồng ALLOW/IDOR/validation/concurrency có fixture regression riêng bên dưới.
- Ma trận `docs/codex-context/API_SECURITY_MATRIX.json` có 106 cặp method/path cần xác thực và 2 GET công khai. Năm POST mới của 6B.2A phục vụ cấp QR, xem phiên liên kết, cấp thử thách, hoàn tất và thu hồi khóa.
- scripts/export_api_matrix.cjs xuất metadata qua runner --matrix-only. Helper dùng
  tempfile gặp EPERM; runner chuẩn os.mkdir chạy được, không đổi ACL/nâng quyền.

## Copy-dev và database
- docker-compose.copy-dev.yml tài nguyên project zt-copy-dev độc lập, chưa chạy.
- IAM18080/Backend13001/Audit18090/Unified15175; preflight không còn cần15173/15174.
- deploy/copy-dev/identity.contract.json chỉ public client employee-portal redirect15175.
- copy_dev_fixture.py/build_bundle() mặc định Unified; copy_dev_prepare.py chỉ sinh env
  web-unified; backend origins15175. Service client copy-dev-control vẫn riêng, không login UI.
- copy_dev_health.py chỉ kiểm tra website Unified. Các template cũ không được deploy mặc định.
- scripts chỉ chuẩn bị, không gọi provision; credentials giả sinh mới; provider LDAP disabled.
- copy-dev-migrate.js: kiểm marker/deployment identity/path/schema, transaction/rollback/idempotent.
- copy-dev-initialize.js chỉ DB mới rỗng + đối soát IAM ID trước ghi; không tự chạy startup.
- copy-dev-startup.js kiểm read-only marker/path/schema/audit triggers trước kết nối IAM;
  kiểm lại sau await. Server bỏ fallback data/staff/issuer; chỉ mở DB đã chuẩn bị.
- store.js/openVerifiedStore initialize:false: không CREATE/ALTER/seed hoặc migration.
- central-audit.installAuditSchema và copy-dev-migrate.migrateAudit là thao tác tường minh;
  initializeCopyStore cài audit trong transaction. Collector startup không insert metadata.
- Test tạo API trên schema đã chuẩn bị xác nhận schema và total_changes không đổi.
- Profiles/avatar migration tường minh; thiếu bảng503, không migration/seed dữ liệu vận hành.
- Chưa nghiệm thu IAM/LDAP federation/MFA/live DB/PostgreSQL/audit thật.

## Kiểm thử và giới hạn
- Frontend hiện tại78 PASS/0 FAIL (Unified12), JSX syntax PASS.
- Python copy-dev29 PASS/0 FAIL; không provision, fixture artifact riêng được giữ lại.
- Backend regression289 PASS/0 FAIL trong A0.2, bao gồm startup/migration7.
- api-policy6 PASS gồm cryptographic HTTP matrix; startup/migration schema7 PASS.
- Production source graph/alias/config import PASS; không coi syntax là build PASS.
- Người dùng xác nhận Unified browser PASS ngoài PowerShell ở source TRƯỚC lần di chuyển này.
- Browser cũ và build A/B/Unified trước đó PASS là lịch sử, không thay kết quả source mới.
- Browser/build sau hợp nhất: người dùng xác nhận PASS; subprocess sandbox vẫn BLOCKED.
- Không live service được khởi động. Không tuyên bố hoàn thành nghiệm thu offline.

## Lệnh và bước tiếp theo
- python -I -B scripts/test_copy_dev_source.py — Backend fixture regression.
- Runner hỗ trợ --suite <tên suite đã đăng ký> và --matrix-only; không nhận script tùy ý.
- python -I -B scripts/test_profile_upgrade.py --unit-only — frontend+JSX.
- python -I -B -m unittest discover -s tests -p test_copy_dev*.py -q — copy-dev fixture.
- Ngoài PowerShell sandbox: python -I -B scripts/test_profile_upgrade.py
  Chạy unit, browser cũ, Unified browser, build DUY NHẤT Unified với env cô lập.
- Chỉ browser: python -I -B scripts/test_profile_upgrade.py --unified-browser-only.
- Browser fixture có auth giả; không thay nghiệm thu OIDC/IAM thật. Không kết nối real API.
- Cần xác nhận build/browser SAU di chuyển; sau đó mới nghiệm thu tích hợp ở môi trường
  được người dùng cho phép. Chưa có quyền Docker/live migration từ phiên này.
- Không xóa .test-* hoặc legacy source hàng loạt; không bỏ test/security để đạt PASS.

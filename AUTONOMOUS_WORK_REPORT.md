# Báo cáo tự chủ ZeroTrust Copy-Dev

**Ngày:** 26/11/2026

**Trạng thái:** Backend đang trả health/readiness; **NO-GO cho đăng nhập tài khoản, chấm công thật và điện thoại thật** cho tới khi xử lý xong các điểm chặn bên dưới.

## Tóm tắt

Đã sửa hai lỗi vận hành an toàn: integrity guard không còn nhầm SQLite runtime/WAL/SHM hợp lệ với artifact chuẩn bị; công cụ kiểm kê writer nay nhắm đúng database Copy-Dev. Cập nhật mới nhất gia cố cleanup vòng đời provision: thử đủ database tạm/WAL/SHM/journal, báo file còn lại và nguyên nhân, không báo provision thành công nếu cleanup thiếu. Các kiểm thử mới chỉ dùng fixture trong thư mục tạm; hai sidecar runtime hiện có không bị mở hoặc thay đổi.

Nguyên nhân `RUNTIME_ARTIFACT_SET_CHANGED` đã được xác định trong source: `verify_artifacts()` so toàn bộ file quan sát với `prepared-files.json`, vốn không có SQLite runtime, nên database và WAL/SHM bình thường cũng bị coi là file lạ. Source cũ từng chỉ unlink file main tạm sau publish; source trước bản vá mới cũng có nhánh `finally` chỉ retry file main nếu cleanup sidecar lỗi. Cả hai là cơ chế có thể để residue, nhưng inventory không chứng minh cơ chế nào tạo hai sidecar đang có hoặc process nào tạo chúng.

Kiểm tra HTTP chỉ đọc hiện tại cho thấy Backend `/health` và `/ready` trả 200, Unified `/` và `/index.html` trả 200, Keycloak OIDC discovery trả 200 với issuer Copy-Dev. Audit service cổng 18090 không truy cập được. Đây không xác nhận user có thể đăng nhập hoặc API nghiệp vụ có thể ghi an toàn.

## Kiến trúc và luồng hiện tại

- Unified React/Vite phục vụ cổng 15175; cấu hình hiện dùng loopback.
- Express Backend cổng 13001 đọc SQLite `.local/copy-dev/backend/attendance.sqlite`, xác minh JWT/issuer/audience/session và so role token với hồ sơ local.
- Keycloak ở cổng 18080, realm `company-iam-copy-dev`; Backend dùng service account để kiểm tra trạng thái bảo mật tài khoản.
- Audit trung tâm dự kiến ở cổng 18090; local outbox là một phần của SQLite.
- LDAP Federation provider dự kiến disabled; không kiểm tra hoặc thay đổi LDAP thật trong lượt này.
- Device Registry, API owner-only, QR single-use và WebCrypto P-256 đã có. Profile QR-LAN riêng đã có GPS geofence 10 m và chữ ký mới cho từng lần chấm công; cấu hình này chưa được bật trong Backend Copy-Dev.

Luồng bảo vệ hiện có: OIDC token → xác minh RS256/issuer/audience/expiry → resolve identity binding → kiểm trạng thái hồ sơ/Keycloak/session/role → kiểm owner/team ở route → giao dịch SQLite và audit. Backend Copy-Dev hiện vẫn áp dụng điều kiện MFA theo `staff.mfa_required`, thuộc tính bảo mật từ Keycloak và yêu cầu `acr`/`amr`; chưa chuyển được môi trường đang chạy sang password-only.

## Thay đổi trong lượt này

| Tệp | Thay đổi |
|---|---|
| `scripts/copy_dev_runtime.py` | Tách artifact đã niêm phong khỏi SQLite runtime; cho phép đúng DB và WAL/SHM; kiểm marker, schema API, audit/collector, integrity và FK bằng kết nối chỉ đọc; sidecar provision cũ tiếp tục bị chặn. |
| `scripts/copy_dev_initialize.js` | Cleanup chỉ nhận tên provision PID/UUID hợp lệ; dùng `lstatSync`, dọn sidecar trước và giữ main tạm nếu sidecar chưa sạch. Báo residue/reason, giữ lỗi gốc, chặn thành công nếu cleanup chưa hoàn tất. |
| `scripts/copy_dev_initialize.test.js` | 18 lifecycle cases trên thư mục tạm: success, lỗi trước/sau publish, writer exception, lỗi unlink từng loại, metadata access failure, cleanup lỗi gốc/gián đoạn, provision lặp, dữ liệu attendance fixture không đổi và JSON residue an toàn. |
| `scripts/inspect_sqlite_writers.py`, `tests/test_copy_dev_runtime.py`, `tests/test_writer_inventory.py` | Các thay đổi inventory/integrity trước đó tiếp tục giữ nguyên; lượt này không sửa hay chạy inventory runtime. |
| `deploy/copy-dev/README.md`, `docs/PROJECT_CONTEXT.md` | Runbook kiểm kê và checkpoint. |

Không thay đổi `D:\ZeroTrust`, Keycloak, tài khoản, role, LDAP, MFA, database vận hành, Docker volume, DNS, firewall hoặc seal. Không chạy migration/seed/apply và không restart dịch vụ.

## Bằng chứng runtime

| Thành phần | Kết quả lượt này |
|---|---|
| Backend `GET /health` | **PASS**, HTTP 200, service Workspace API |
| Backend `GET /ready` | **PASS**, HTTP 200, `ready` |
| Unified `GET /`, `/index.html` | **PASS**, HTTP 200 |
| Keycloak realm discovery | **PASS**, HTTP 200; issuer `http://localhost:18080/realms/company-iam-copy-dev` |
| Audit `:18090/health` | **BLOCKED**, cổng không truy cập được |
| PostgreSQL IAM/Audit, LDAP container health | **NOT VERIFIED**, Docker Engine không truy vấn được |
| Backend/Unified/Keycloak process PID | **BLOCKED**, CIM query bị PermissionDenied |
| User login, MFA, role và session | **NOT TESTED**, không thử đăng nhập hay gọi API nghiệp vụ |
| Điện thoại Android/iPhone thật | **NOT TESTED** |

SQLite hiện có DB, WAL/SHM và sidecar WAL/SHM của file `.attendance.sqlite.provision-*` nhưng không có file main provision tương ứng. WAL thay đổi kích thước giữa các lần quan sát. Đây có thể là residue từ lần initializer cũ chỉ unlink file main sau publish; nguồn gốc runtime cụ thể và tiến trình giữ handle **chưa xác minh**. `/ready` chỉ chứng minh truy vấn DB cơ bản và kiểm tra identity service hoạt động; không thay thế `integrity_check`, `foreign_key_check` hoặc kiểm kê writer.

Inventory đúng target: `.runtime/writer-inventory/20261126T073043Z-1cd201d2.json` → **BLOCKED_INVENTORY**; Administrator=false, Restart Manager startCode 29, process/service/task `PermissionDenied`, Docker query thất bại. Báo cáo trước `.runtime/writer-inventory/20261126T072811Z-9535e5bd.json` nhắm `backend/data/attendance.sqlite`, nên không phải bằng chứng cho Copy-Dev và không dùng để kết luận an toàn.

## Kiểm thử revision này

| Nhóm | Kết quả |
|---|---:|
| Backend fixture suites (`scripts/test_copy_dev_source.py`) | 404 PASS, 0 FAIL |
| Python Copy-Dev fixture | 93 PASS, 0 FAIL |
| Writer inventory fixture | 10 PASS, 0 FAIL |
| Provision cleanup fixture | 1 PASS, 0 FAIL |
| Web Unified/QR unit + JSX | 120 unit PASS; JSX syntax PASS |
| Device UI render fixture | 6 PASS |
| QR-LAN static fixture | 18 PASS; static configuration checks PASS |
| **Tổng test riêng biệt** | **652 PASS, 0 FAIL, 0 SKIP** |

Build Copy-Dev bị **BLOCKED** bởi `spawn EPERM (commonjs--resolver)`. Build QR-LAN bị **BLOCKED** bởi `spawn EPERM`. Unified Browser có 1 ca **BLOCKED** trước assertion do esbuild `spawn EPERM`; hai mobile browser fixture (Pixel 7 Chromium và iPhone 13 WebKit) đều **BLOCKED_BROWSER_SPAWN_EPERM**. Device UI render Node vẫn PASS. Kết quả build/browser Windows từ các đợt trước là bằng chứng lịch sử, không phải kiểm chứng revision này.

`python -I -B scripts/copy_dev.py check --metadata` xác nhận static contract và Compose resolve **PASS**, nhưng preflight **BLOCKED** do 13001/15175/18080 đang dùng và Docker metadata `ACCESS_DENIED`. Không tạo hoặc khởi động stack mới.

## Chức năng hiện có và giới hạn sử dụng thật

- **Tài khoản/RBAC:** Backend kiểm tra role, trạng thái disabled, identity, session và phạm vi team. Trạng thái mới nhất của sáu tài khoản không được đọc trong lượt này. Lịch sử dự án ghi admin01 từng lệch enabled so với artifact; cần kiểm tra lại bằng quyền đọc Administrator trước quyết định. Không tài khoản nào được bật/tắt.
- **MFA:** backend hiện yêu cầu MFA theo policy hiện tại; artifact từng đặt `UPDATE_PASSWORD` và `CONFIGURE_TOTP`. Password-only chưa được áp dụng hoặc xác nhận trên Keycloak thật. Thay đổi Backend đơn lẻ không thể bỏ required action ở Keycloak.
- **Thiết bị:** API tạo thiết bị tạo trạng thái pending; không tự chuyển trusted. QR enrollment dùng opaque reference ngắn hạn, challenge một lần và khóa P-256. QR điện thoại cần HTTPS origin; Copy-Dev hiện dùng localhost và QR origin runtime chưa cấu hình.
- **GPS/chấm công:** Copy-Dev đang giữ API attendance cũ, chưa buộc GPS hoặc chữ ký thiết bị trên từng lượt. GPS 10 m và attendance proof chỉ được nối trong profile QR-LAN tách biệt. Chưa có tọa độ cơ sở làm việc được người vận hành cung cấp; không tự đặt tọa độ.
- **Audit:** Backend readiness PASS nhưng Audit Service 18090 không phản hồi. Không gọi API nghiệp vụ vì có thể tạo audit event và ghi SQLite.
- **Clone độc lập:** static config pass; chưa thử fresh clone. Preflight không thể xác nhận Docker/resource vì cổng đang chiếm và Engine bị chặn.

## Cách kiểm tra và chạy sau khi được phép

Hiện Backend đã chạy và `/ready` trả 200; **không mở thêm instance**. Không khởi động lại cho tới khi xác định PID/writer và được người vận hành cho phép. Sau khi preflight dữ liệu đạt và chủ động khởi động một Backend mới, lệnh đúng profile là:

```powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
$env:IAM_BACKEND_ENV = (Join-Path $PWD '.local\copy-dev\backend.env')
node backend/server.js
```

Kiểm tra không ghi nghiệp vụ:

```powershell
Invoke-RestMethod http://127.0.0.1:13001/health
Invoke-RestMethod http://127.0.0.1:13001/ready
Invoke-WebRequest http://127.0.0.1:15175/ -UseBasicParsing
```

Chạy test fixture: `python -I -B scripts/test_copy_dev_source.py`, `python -I -B -m unittest discover -s tests -p 'test_copy_dev*.py'`, `python -I -B scripts/test_profile_upgrade.py --unit-only`. Build/browser ngoài sandbox hiện cần chạy trên Windows runner nơi subprocess được phép; không báo browser PASS nếu không chạy được.

## Điều kiện bàn giao

1. PowerShell Administrator chạy inventory mới cho đúng `.local/copy-dev/backend`; kiểm tra mọi file handle, service, task, container mount và PID. Không dừng writer chưa được xác định.
2. Khi không còn writer, đối soát sidecar provision, tạo bản sao nhất quán bằng SQLite Online Backup API với manifest SHA-256; chạy integrity/FK trên bản backup trước khi quyết định giữ hay dọn residue. Không sửa `prepared-files.json` để vượt guard.
3. Chạy lại preflight; kiểm tra marker/schema/integrity/FK và tài khoản Keycloak hiện tại. Chưa chạy migration trên DB vận hành.
4. Chốt chính sách MFA Copy-Dev và xử lý required actions ở realm/user theo phương án có kiểm soát; không bật tài khoản. Mỗi tài khoản chỉ được kích hoạt sau phê duyệt riêng.
5. Khởi động Audit Service và xác nhận collector/outbox; chỉ thử API nghiệp vụ trên DB thử nghiệm đã backup.
6. Muốn điện thoại thật: profile HTTPS LAN độc lập, DNS/TLS được điện thoại tin cậy, OIDC issuer/redirect nhất quán, site geofence được cung cấp an toàn, rồi nghiệm thu Android/iPhone thật.

**Kết luận:** Source/fixture cho Device Registry, QR, GPS attendance ở QR-LAN và RBAC hiện có; phần có thể kiểm thử cô lập đạt. Môi trường Copy-Dev đang có listener và readiness, nhưng trạng thái writer/DB integrity/account/MFA/Audit chưa đủ bằng chứng. **NO-GO** cho đăng nhập tài khoản thật, test chấm công thật hoặc nghiệm thu điện thoại cho tới khi các điều kiện trên PASS.

## Cập nhật 26/11/2026 — Provision cleanup lifecycle

**Source/test: PASS. Runtime cleanup: NOT PERFORMED.** `removeOwnTemporaryFiles()` chỉ nhận basename provision có PID/UUID, dùng `lstatSync` để không coi lỗi quyền là file vắng; dọn `-wal`, `-shm`, `-journal` trước và chỉ xóa tên database tạm khi sidecar đã sạch. Nếu sidecar còn hoặc không xác minh được, giữ main đi kèm để review/khôi phục và báo path cùng reason. `applyNewDatabase()` bắt lỗi lifecycle, đóng handle còn mở rồi cleanup; mã lỗi provision gốc, `cleanupCode` và danh sách residue được giữ riêng. Nếu publish đã xảy ra mà cleanup không hoàn tất, kết quả bị BLOCKED với `provisionPublished=true`, không trả `PROVISIONED`.

Kiểm thử chạy trực tiếp bằng fixture/thư mục tạm:

| Lệnh | Kết quả |
|---|---:|
| `node --check scripts/copy_dev_initialize.js` | PASS |
| `node --check scripts/copy_dev_initialize.test.js` | PASS |
| `node scripts/copy_dev_initialize.test.js` | 18 PASS, 0 FAIL, 0 SKIP |
| `node backend/copy-dev-initialize.test.js` | 11 PASS, 0 FAIL, 0 SKIP |
| `node backend/copy-dev-startup.test.js` | 7 PASS, 0 FAIL, 0 SKIP |
| `node backend/copy-dev-migrate.test.js` | 12 PASS, 0 FAIL, 0 SKIP |
| **Tổng test phân biệt** | **48 PASS, 0 FAIL, 0 SKIP** |

`node --test scripts/copy_dev_initialize.test.js` bị **BLOCKED** bởi Node test runner `spawn EPERM`; chạy file test trực tiếp đã thực thi đủ 18 ca và PASS. Đây không phải provision với Keycloak/SQLite Copy-Dev thật. Hai sidecar runtime không bị đọc, xóa hay đổi tên. Ngắt tiến trình đột ngột hoặc mất điện không thể được JavaScript bảo đảm chạy xử lý cleanup; residue vẫn bị integrity guard giữ ở trạng thái review, không tự dọn.

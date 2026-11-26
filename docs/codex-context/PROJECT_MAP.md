# Bản đồ ZeroTrust — kiểm kê Đợt 1

Ngày: 20/11/2026. Workspace duy nhất: `D:\ZeroTrust - Copy`. **Chỉ xác minh tĩnh từ source/cấu hình; không chạy ứng dụng, test hoặc truy vấn dữ liệu vận hành.** “Đã có” trong bộ tài liệu này nghĩa là có triển khai trong source, không phải đã nghiệm thu live.

## Cách tiếp quản

**A0.1 mới nhất:** bộ môi trường riêng ở `docker-compose.copy-dev.yml`, `deploy/copy-dev/` (README, env templates, identity contract, vite-config.mjs), `web-*/vite.copy-dev.config.js`; launcher chỉ đọc `scripts/copy_dev.py` với validate_templates/validate_source/validate_resolved/port_check/metadata_check. Chưa runtime/provision; xem `A0_1_RESULTS.md`. Không dùng runner tuần cũ cho copy-dev.

Đọc `PROGRESS.md` → `DECISIONS.md` → tài liệu chuyên đề cần dùng. Theo AGENTS gốc, đọc thêm `../PROJECT_CONTEXT.md`, nhưng ưu tiên mục mới nhất và đối chiếu phạm vi người dùng hiện tại. Không kiểm kê lại toàn repository. Tìm đúng symbol/file trong bảng dưới, kiểm tra Git delta rồi chỉ đọc phần cần sửa.

## Công nghệ xác minh

| Thành phần | Bằng chứng và phiên bản khai báo |
|---|---|
| Web A/B | JavaScript, JSX, React `^19.1.0`, React DOM `^19.1.0`, Vite `^6.3.5`, keycloak-js `^26.2.0`; package.json ở hai Web |
| Backend | Node.js CommonJS, Express `^5.1.0`, jose `^6.0.11`, dotenv `^16.5.0`; `backend/package.json`; SQLite qua `node:sqlite`, không ORM |
| IAM | Keycloak image `26.8.0`, PostgreSQL image `17`; `docker-compose.yml` |
| Audit | Python HTTP server chuẩn (`ThreadingHTTPServer`), psycopg binary `3.3.8`, PostgreSQL 17; image Python `3.12-slim` |
| LDAP | OpenLDAP/slapd trong image Debian `bookworm-slim`; phiên bản slapd thực tế chưa kiểm tra |
| Gateway | Node.js HTTP/HTTPS chuẩn; `network/gateway.js`, `security.js` |
| Test | node:test, Python unittest, Playwright khai báo `1.64.0`, fixture JWT/HTTP/SQLite; PostgreSQL fixture riêng |

Đây là phiên bản manifest/image, không phải kết quả đo phiên bản cài đặt. README yêu cầu Node 22.19+ và Python 3.11+; không gọi runtime để nghiệm thu yêu cầu này.

## Cây module và điểm vào

| Module / trạng thái | File và symbol cần mở | Chức năng, API và dữ liệu | Phụ thuộc chính |
|---|---|---|---|
| Web A — đã có | `web-a/src/main.jsx`, `App.jsx`; `WorkspacePanels.jsx`: AttendanceTable, MyRequests, TeamWorkspace; `workspace.mjs`: correctionProblem | Dashboard, chấm công, bảng công/CSV, đơn, nhóm; `/api/profile`, `/attendance`, `/corrections`, `/team` | shared, Backend; không nối DB trực tiếp |
| Web B — đã có | `web-b/src/main.jsx`, `App.jsx`; `IncidentWorkspace.jsx`: IncidentList/IncidentDetail; `IncidentEditor.jsx`; `security-data.mjs`, `incident-editor.mjs` | Audit, Detection, hai nguồn sự cố, điều tra; `/api/security/*`, `/api/admin/*` | shared, Backend, Audit qua Backend |
| UI dùng chung — đã có | `shared/ui.jsx`: Frame/DataTable/ExportButton; `admin.jsx`, `operations.jsx`, `week5.jsx`, `directory.jsx`, `governance.jsx`, `central-audit.jsx`, `detection.jsx` | Quản trị tài khoản, phiên, MFA, danh bạ, workflow, báo cáo; các API tương ứng | React, shared/data.mjs; không DB |
| Auth frontend — đã có | `shared/auth.jsx`: AuthGate; `auth-controller.mjs`: createAuthController; `api.mjs`: createApi; `sso.js`: monitorSession; `session.mjs`; `web-*/src/keycloak.js` | OIDC Code + PKCE S256; profile probe, refresh, theo dõi phiên, xử lý denied/outage | Keycloak JS, `/api/profile` |
| Khởi động Backend — đã có, có ghi | `backend/server.js`: start; `bootstrap.js`: readLocal/preflight/openVerifiedStore; `directory-schedule.js` | Nạp env, đối chiếu IAM trước mở DB, timers collector/outbox/LDAP/retention; `/health`, `/ready` | store, keycloak-admin, auth, app |
| API chính — đã có | `backend/app.js`: createApp, scope, staffView, localDay, lateMinutes | JWT → principal/staff → RBAC/owner/team → nghiệp vụ; attendance/corrections/actions/events | SQLite, IAM adapter, các register* |
| Tài khoản/vận hành — đã có | `backend/operations.js`: registerOperations/change; `week5.js`: registerWeek5/permissions/reconciliation | CRUD giới hạn tài khoản thường, session/MFA recovery, analytics, retry; `/api/admin/*`, `/api/me/*` | staff/actions/notifications, Keycloak Admin API |
| Danh tính — chưa hoàn chỉnh vận hành | `backend/identity-bindings.js`: installSchema, createIdentityBindings, resolve, forStaff, unchanged, localIdentity; `historical-identity.js` | `(issuer,subject)` → local staff; không API ghi binding, không runner production; lịch sử có namespace riêng | staff, hai bảng binding tường minh, provider/entryUUID |
| LDAP — chưa hoàn chỉnh vận hành | `backend/directory.js`: createDirectory, entry/apply/refresh/perform/queue; `keycloak-admin.js`: directoryProvider/directoryUser/syncDirectory | Đối chiếu provider, role nhóm, trạng thái nguồn; `/api/security/directory/*`; không auto-import LDAP thiếu binding | Keycloak federation, directory-config, staff/jobs/maintenance |
| Governance — đã có, LDAP còn giới hạn | `backend/governance.js`: registerGovernance/perform; `shared/governance.jsx` | Join/change/leave, duyệt và cấp quyền có hạn, rà soát; `/api/governance/*`, `/api/security/governance/*` | lifecycle*, access*, IAM, công cụ nguồn LDAP |
| Lưu trữ — đã có | `backend/store.js`: openStore, tx/event/alert/notify | Schema SQLite, migration additive, ghi audit/cảnh báo; không phải hàm mở chỉ đọc | node:sqlite; incidents.migrate |
| Sự cố cục bộ — đã có | `backend/incidents.js`: migrate/detail/validateUpdate/update/registerIncidents; `retention.js`: pruneAudit | `/api/security/alerts/*`; evidence/history/version/verification | alerts, events, identity_events, actions, policy JSON |
| Collector/outbox — đã có | `backend/identity-events.js`: createIdentityCollector/collect; `central-audit.js`: createCentralAudit/deliver/registerCentralAudit | Keycloak events/admin-events → SQLite outbox → `/ingest`; `/api/security/central/*` | SQLite checkpoints/triggers, IAM, Audit service |
| Audit/Detection — đã có | `audit/service.py`: dispatch/Handler/rules; `incidents.py`: detail/review; `detection.py`: classify/extract/metrics; `detection_api.py`: api/work | API nội bộ audit, incident, detection, retention; bảng trong `audit/schema.sql` | psycopg, PostgreSQL Audit; service bearer riêng |
| IAM/LDAP infra — đã có cấu hình | `docker-compose.yml`, `keycloak/lab-config.json`; `directory/compose.week6.yml`, `directory-config.json`, `slapd.conf.template`, `entrypoint.sh` | Realm/clients/roles; LDAPS reader READ_ONLY, LDAP group→role | PostgreSQL IAM, named volumes, CA bind mount |
| Audit/deploy infra — đã có cấu hình | `audit/compose.week8.yml`, `compose.recovery.yml`, `deploy/docker-compose.production-like.yml` | Audit DB/API; recovery và profile production-like riêng | Docker; chưa xác minh runtime hoặc cô lập thực tế |
| Gateway — đã có cấu hình | `network/gateway.js`: proxy/staticApp; `network/security.js`: proxyHeaders/requestPath/secureHeaders; `network/public/*` | `/a/`, `/b/`, `/api/*`, realm/resources qua HTTPS | build hai Web, Backend, Keycloak, cấu hình TLS cục bộ |

## Script: phân loại theo hành vi đã đọc

| Nhóm | File | Tác động / lưu ý |
|---|---|---|
| Provision/config | `scripts/init_env.py`, `setup_keycloak.py`, `setup_week2.py`, `setup_week3.py`, `setup_week5.py`, `setup_week6.py`, `setup_week7.py`, `bootstrap_profiles.py`, `prepare_week6.py`, `prepare_week8.py`, `configure_network.py` | Ghi env/config/seed/IAM hoặc chuẩn bị nguồn; không chạy trong đợt này |
| Startup | `run_week3.py`, `run_week5.py`, `run_week6.py`, `run_week7.py`, `run_week10.py` | Chuỗi runner gọi Docker/process ứng dụng; không phải kiểm tra chỉ đọc |
| Sửa/đối soát | `repair_security_dashboard.py`, `reconcile_staff_ids.py`, `reconcile_mfa_ids.py`, `rehearse_mfa_ids.py`; `backend/fix-admin01-*.js` | Có nhánh ghi IAM/SQLite/seed; helper “safe” mở openStore trước nhánh dry-run |
| Nguồn và lifecycle | `directory_user.py`, `process_governance.py`, `identity_binding_guard.py` | CLI nguồn LDAP/SQLite; guard schema mới chặn CLI legacy trước ghi, chưa hỗ trợ đầy đủ binding |
| Backup/restore | `backup_week5.py`, `backup_week6.py`, `backup_week10.py`, `restore_week5.py`, `restore_week6.py`, `restore_audit_week10.py` | Backup cũng tạo artifact/gọi dịch vụ; restore có ghi dữ liệu/Docker. Không chạy |
| Inspection/review | `inspect_keycloak.py`, `inspect_phase6.py`, `inspect_sqlite_writers.py`, `review_oidc.py`, `evaluate_detection.py`, `inventory_ui.cjs` | Đọc source từng công cụ trước dùng: có thể gọi IAM/Docker hoặc ghi artifact; tên inspect/review không cấp quyền chạy |
| Kiểm thử | `test_phase1.py` … `test_phase6.py`, `prepare_phase4_fixture.py`, `prepare_phase5b_fixture.py`, `prepare_phase6_fixture.py` | Runner cô lập có ghi `.runtime`; prepare PostgreSQL có tạo/dừng container fixture; đều chưa chạy |
| Đóng gói/tài liệu/Git | `package_week10.py`, `build_week10_documents.py`, `word/build_report.py`, `untrack_runtime.py` | Không thuộc nghiệp vụ; untrack --apply thay index, bị cấm trong đợt này |

## Bản đồ kiểm thử

- Backend: `security.test.js`, `sso.test.js`, `phase2.test.js`, `operations.test.js`, `week5-10.test.js`, `audit.test.js`, `incidents.test.js`, `retention.test.js`.
- Danh tính: `bootstrap.test.js`, `directory-errors.test.js`, `directory-schedule.test.js`, `identity-bindings.test.js`, `identity-bindings.integration.test.js`; `tests/fixtures/identity-binding-fixture.cjs`.
- UI thuần: `tests/{frontend,api-client,auth-controller,session-monitor,workspace,security-view,incident-editor}.test.mjs`; `inventory.test.cjs`, `isolation.test.cjs`.
- Browser giả lập: `auth-browser.cjs`, `workspace-browser.cjs`, `security-browser.cjs`, `incident-browser.cjs`; `tests/fixtures/workspace-server.cjs` giả IAM, `workspace-backend.cjs` chạy API trên fixture.
- Python: `test_{detection,incidents,oidc_review,security_dashboard_repair,bootstrap_profiles,staff_id_reconciliation,mfa_id_reconciliation,ldap_identity_design,identity_binding_guard,writer_inventory,packaging,phase4_safety}.py`.
- Live/khả năng ghi thật: `tests/*_live.py`, `week2_browser.py`, `week3_sso.py`, `frontend_ui.py`, `operations_ui.py`, `security_week9.py`, `release_ui.py`, `browser_evidence.py`. Không đưa vào chạy hàng loạt.
- `backend/package.json` chỉ gọi năm suite cũ; `test_phase6.py` kế thừa danh sách phase3, bổ sung incidents/retention nhưng chưa tự gom các suite identity-binding mới. Cần kế hoạch suite tường minh sau này; không đếm test bằng số lần xuất hiện chữ test trong source.

## Phạm vi đã bỏ qua

Dependencies, `.git` contents (ngoại trừ metadata status/index hash để bảo toàn), dist/build/coverage/cache, logs/tmp, runtime test output, backup/archive và tài liệu Office sinh tự động. Chỉ đọc metadata đường dẫn SQLite/seed, không mở nội dung dữ liệu. Cấu hình `.env`, `.env.local` và gateway được đọc có chọn lọc theo khóa không bí mật; không mở backup env, private keys hoặc certificate contents.

# Bản đồ API và dữ liệu

Ngày 20/11/2026. Trích từ đăng ký routes và SQL trong source, **không truy vấn schema/data thật**. Prefix `/api` mặc định yêu cầu JWT, account/session checks, role khớp staff và trạng thái cho phép. Mỗi request còn bị giới hạn theo client; xem SECURITY_RULES.md.

## API Express

Ký hiệu: `P` = người dùng đã được xác thực và nhận hồ sơ; `M` = Manager; `A` = Admin; `U` = Auditor. Quyền chi tiết không chỉ dựa vào role: owner/team/target/version vẫn được kiểm tra.

| File | Method + đường dẫn | Quyền / dữ liệu chính |
|---|---|---|
| app.js | GET `/health`, `/ready` | Public; readiness SQLite/Keycloak, không chứng minh Audit/LDAP toàn hệ thống |
| app.js | GET `/api/profile` | P; staffView, roles, lịch giờ công |
| app.js | GET `/api/attendance?month=` | P, bản thân; attendance; userId khác bị từ chối |
| app.js | POST `/api/attendance/check-in`, `/check-out` | P, bản thân; thời gian server, attendance |
| app.js | GET/POST `/api/corrections` | P, bản thân; corrections, notification cho người duyệt |
| operations.js | POST `/api/corrections/:id/cancel` | Owner; chỉ pending |
| app.js | PATCH `/api/corrections/:id` | M cùng nhóm/A; cấm tự duyệt, pending → approved/rejected; có thể cập nhật attendance |
| app.js | GET `/api/team?month=` | M cùng team/A toàn bộ; staff, attendance, pending corrections |
| app.js | GET `/api/manager`, `/api/admin`, `/api/audit` | M/A, A, A/U tương ứng; audit events có limit |
| app.js | GET `/api/security`, `/api/security/keycloak` | A/U; alerts/events/actions và policy/events IAM |
| app.js + operations.js | GET/POST `/api/admin/users`; GET/PATCH `/api/admin/users/:id` | A; staff, IAM, actions; tạo employee/manager/auditor; admin protected |
| app.js | POST `/api/admin/users/:id/actions` | A; revoke/disable/enable/require-mfa; actions, containment, IAM |
| operations.js | POST `/api/admin/users/:id/reset-password` | A; tài khoản local thường, IAM; LDAP từ chối |
| operations.js | GET `/api/me/sessions`; POST `/api/me/sessions/revoke` | P, phiên của chính mình; IAM |
| operations.js | GET `/api/admin/users/:id/sessions`; POST `/api/admin/users/:id/sessions/revoke` | A; kiểm session thuộc target, bảo vệ target khi ghi |
| operations.js | GET `/api/notifications`; POST `/api/notifications/read-all`; PATCH `/api/notifications/:id/read` | P; personal/security audience theo quyền; notifications/reads |
| operations.js | GET `/api/security/events`, `/events/:id`, `/login-events`, `/alert-list`, `/alerts/:id/context`, `/summary` | A/U; query/filter/page; events/identity_events/alerts/collector |
| operations.js | POST `/api/security/sync` | A; gọi collector Keycloak, ghi local/checkpoint/outbox |
| week5.js | GET `/api/me/security`, `/api/me/workspace` | P; trạng thái MFA/quyền và tổng quan công/đơn |
| week5.js | GET `/api/admin/users/:id/security`; POST `/api/admin/users/:id/mfa/recovery` | A; IAM và local containment; recovery không bỏ MFA |
| week5.js | GET `/api/security/health`, `/analytics`, `/access-matrix`, `/actions` | A/U; health/analytics/matrix/actions, có remote reads |
| week5.js | GET `/api/admin/users/:id/reconciliation`; POST `/api/admin/users/:id/actions/:actionId/retry` | A; đối chiếu desired/observed/version rồi retry, action_attempts |
| directory.js | GET `/api/security/directory`, `/directory/users`, `/directory/mappings`, `/directory/jobs` | A/U; provider, bindings/staff, cấu hình nhóm, jobs |
| directory.js | POST `/api/security/directory/sync` | A; queue full/changed sync, Keycloak user-storage sync và local updates |
| governance.js | GET `/api/me/access`; POST `/api/me/access/requests`, `/api/me/access/requests/:id/cancel` | P/owner; quyền thêm có thời hạn, không thay role |
| governance.js | GET `/api/governance/approvals`; POST `/api/governance/requests/:id/decision` | M/A; manager chỉ employee cùng team và team-report/team-export; cấm tự duyệt |
| governance.js | GET `/api/access/resources/:resource` | P và quyền tài nguyên/role/phạm vi tương ứng; dữ liệu báo cáo |
| governance.js | GET `/api/security/governance`, `/governance/workflows`, `/governance/workflows/:id`, `/governance/workflows/:id/observed` | A/U; lifecycle snapshots/history và quan sát IAM |
| governance.js | POST `/api/security/governance/workflows`, `/workflows/:id/decision`, `/workflows/:id/execute` (hai đường cuối cùng dưới `/api/security/governance`) | A; join/change/leave, optimistic version, hold, IAM/source workflow |
| governance.js | GET/POST `/api/security/governance/reviews`; GET `/reviews/:id`; POST `/review-items/:id`; GET `/matrix` (dưới cùng prefix governance) | A/U; access review snapshot/khuyến nghị, ma trận quyền |
| incidents.js | GET/PATCH `/api/security/alerts/:id` | GET A/U; PATCH A; alerts, alert_evidence/history, actions, events |
| central-audit.js | GET `/api/security/central/health`, `/events`, `/events/:id`, `/summary`, `/incidents`, `/incidents/:id`, `/operations` (cùng prefix central) | A/U; proxy Audit PostgreSQL; health còn có local delivery |
| central-audit.js | POST `/api/security/central/incidents/:id` | A; điều tra/verification/version, actor/requestId từ Backend |
| central-audit.js | GET `/api/security/central/detection/status`, `/results`, `/evaluations`, `/evaluations/:id` (cùng prefix detection) | A/U; detection results/metrics |
| central-audit.js | POST `/api/security/central/detection/run`, `/evaluate`, `/config` (cùng prefix detection) | A; queue/config/evaluation |
| central-audit.js | POST `/api/security/central/detection/labels/:id` | A/U; ngoại lệ ghi của Auditor, label/split/note/version |
| central-audit.js | POST `/api/security/central/settings`, `/retention`, `/retry`, `/backfill` (cùng prefix central) | A; settings/prune/delivery/backfill, có tác động dữ liệu |

Các đường dẫn rút gọn sau dấu phẩy dùng prefix ghi trong dòng; không phải routes ở root. Không có PATCH `/api/profile`, endpoint upload avatar, CRUD departments/job titles hoặc API ghi identity binding trong source đã kiểm tra.

## API nội bộ và nguồn danh tính

- Audit service chỉ nhận service bearer, không xác minh JWT người dùng; Backend là ranh giới RBAC. GET `/health`, `/events`, `/events/:id`, `/summary`, `/incidents`, `/incidents/:id`, `/operations`, `/detection/{status,results,evaluations}`, `/detection/evaluations/:id`. POST `/ingest`, `/settings`, `/retention`, `/incidents/:id`, `/detection/{run,config,evaluate}`, `/detection/labels/:id`.
- `backend/keycloak-admin.js` dùng realm Admin API: users/create/update, role mappings, sessions/logout, user security/TOTP recovery, components/provider, group/composite roles, user-storage sync, login/admin events. JWKS/discovery đi theo internal transport issuer; JWT so public issuer.
- LDAP được Backend đọc qua Keycloak, không có kết nối LDAP trực tiếp từ trình duyệt. Công cụ Python nguồn LDAP dùng Docker exec/LDAP tools và workflow/maintenance local; không thuộc API được phép tự chạy.

## SQLite — schema nguồn

Vị trí mặc định `backend/data/attendance.sqlite`; mở store bật FK/WAL. Tham số SQL dùng placeholders; transaction local qua `store.tx`. Không coi cột có hậu tố `_id` là FK nếu SQL không khai báo REFERENCES.

| Bảng/nhóm | Khóa, quan hệ và mục đích | Nguồn |
|---|---|---|
| staff | PK id; UNIQUE username; name/team/role/email, disabled/revoked_before/MFA, identity_source/provider/status/groups/synced_at, governance_state. Email không UNIQUE; team chưa là FK | store.js:11,26–38 |
| attendance | PK id; user_id FK staff; UNIQUE(user_id,day); giờ vào/ra, late_minutes | store.js:12 |
| corrections | PK id; user_id FK staff; reviewer_id là TEXT không khai báo FK trong CREATE; partial UNIQUE(user_id,day) khi pending | store.js:13–14 |
| notifications, notification_reads | notifications user_id là liên kết logic; reads PK(notification_id,user_id), FK notifications và staff | store.js:21–22 |
| events | PK integer; actor_id/target là tham chiếu logic; request/time/decision/reason/client/IP/role/session_ref băm; không lưu bearer | store.js:15,39,130 |
| identity_events | PK id nguồn; user_id giữ subject nguồn, client/IP/error/session_ref; không rewrite sang staff ID | store.js:23,40; identity-events.js |
| alerts | PK id; actor_id logic; kind/severity/status/count; version/investigation metadata/detected/observed timestamps bổ sung bởi migration | store.js; incidents.js:migrate |
| alert_evidence, alert_history | FK alert_id→alerts; evidence (source,event_id) là tham chiếu đa nguồn, không FK trực tiếp event; history giữ version/snapshot và actor | incidents.js:14–23 |
| incident_migrations | Version migration incident local | incidents.js:migrate |
| actions, action_attempts | actions actor_id/target_id logic; pending/partial/synced, desired_json/remote_state/attempts; attempts.action_id FK actions | store.js:17,41–44,56 |
| collector_state, collector_gaps | Checkpoint/page/window/retry/failure/gap; collector user events và admin events dùng state | store.js:46–55; identity-events.js |
| directory_sync_jobs | provider/mode/state/counts/message/remote_json; partial unique một job pending/running mỗi provider | store.js:65–72 |
| directory_maintenance | user_id PK/FK staff; writing/ready/released và timestamps | store.js:73–76 |
| lifecycle_workflows, lifecycle_history | Workflow kind/source/target/username, desired/before JSON, approval/state/step/version/source receipt; target/creator/reviewer liên kết logic; history.workflow_id FK workflows | store.js:78–90 |
| access_requests | user_id FK staff; resource/team/days/state/expiry/reviewer; partial unique user/resource khi pending/approved | store.js:91–97 |
| access_reviews, access_review_items | Snapshot/quyết định; items.review_id FK reviews; user/grant là logic | store.js:98–105 |
| audit_meta, audit_outbox, audit_delivery | Instance/projection version; outbox seq, UNIQUE(source,event_key), payload/delivered_at; delivery retry/health | central-audit.js:3–36 |
| staff_id_reconciliations | Ledger do script đối soát demo/MFA tạo; old_id PK, new_id UNIQUE/FK staff(id), provenance theo script, không auth fallback | scripts/reconcile_staff_ids.py; historical-identity.js |
| identity_link_batches | PK id; plan_hash/manifest_hash/verified_at/evidence_ref | identity-bindings.js:10–13; schema tường minh, chưa khẳng định tồn tại DB thật |
| staff_identity_bindings | PK(issuer,subject); staff_id FK staff; batch_id FK batches; provider/source_instance/entry_uuid; active/retired, valid_from/until; unique active staff và active entry theo issuer | identity-bindings.js:14–26; không auto-install |

Các quan hệ staff trực tiếp trong schema nền: attendance.user_id, corrections.user_id, notification_reads.user_id, directory_maintenance.user_id, access_requests.user_id; ledger đối soát bổ sung staff_id_reconciliations.new_id, bảng binding bổ sung staff_id khi được install. Cần dùng đúng schema fixture và kiểm kê đầy đủ trước bất kỳ migration được duyệt nào. Không dùng danh sách này thay PRAGMA foreign_key_list trên fixture/schema mục tiêu.

## PostgreSQL

| Kho | Bảng và quan hệ nguồn |
|---|---|
| Keycloak IAM | Schema do Keycloak quản lý trong DB keycloak; repository không định nghĩa schema nghiệp vụ trực tiếp và không cho phép sửa SQL IAM để quản lý nhân viên |
| Audit events/incidents | audit_events PK event_id; audit_incidents.event_id FK events ON DELETE SET NULL; incident_history.incident_id FK incidents; incident_evidence.incident_id FK incidents và event_id FK events SET NULL; event_ref vẫn giữ provenance |
| Audit cấu hình/vận hành | audit_settings, audit_operations, incident_migrations |
| Detection | detection_config/state/runs; detection_results.event_id FK events CASCADE và run_id FK runs; detection_labels.event_id FK events CASCADE; detection_evaluations lưu metrics |

Nguồn PostgreSQL Audit: `audit/schema.sql`, `audit/service.py`, `audit/incidents.py`, `audit/detection_api.py`. Retention phải giữ bằng chứng mà incident metadata/history tham chiếu; không chỉ dựa vào FK CASCADE/SET NULL.

## Bất biến liên kết dữ liệu

1. `req.staff.id` thuộc namespace local; `req.principal.subject` là ID từ issuer; không thay thế lẫn nhau khi gọi IAM hoặc ghi nghiệp vụ.
2. Lịch sử raw subject/user_id, events/alerts/actions/outbox và JSON references phải bảo toàn. Không chỉ cập nhật FK rồi coi migration đầy đủ.
3. Case-insensitive username guard và PK/unique binding phát hiện conflict, không chứng minh hai bản ghi là cùng người. Email cũng không đủ bằng chứng.
4. Outbox giữ payload chờ gửi; audit delivery có thể retry, không rewrite lịch sử để làm alias khớp. Các kho không có distributed transaction.
5. Schema trong repo có thể khác schema đang vận hành. Mọi kết luận về số hàng, UUID hoặc migration thực tế hiện tại đều chưa xác minh trong đợt này.

# Kiến trúc hiện tại và an toàn bản sao

Ngày 20/11/2026. Xác minh tĩnh; không biết container/process nào đang chạy. Chi tiết API và bảng: `API_DATABASE_MAP.md`.

**Cập nhật A0.1:** bộ cấu hình `zt-copy-dev` đã tạo theo phương án được duyệt, độc lập với cấu hình kế thừa bên dưới; xem [A0_1_RESULTS.md](A0_1_RESULTS.md). Compose resolve/path/issuer/CORS và năm cổng kiểm tra đạt; Docker Engine pipe thiếu nên chưa xác minh resource ownership/collision. Chưa provision/start, chưa LDAP host port/gateway. Cùng Docker Desktop là cô lập tài nguyên, không phải daemon riêng. Không dùng bảng cấu hình cũ bên dưới làm cấu hình chạy copy-dev.

## Luồng hệ thống đã có

```mermaid
flowchart LR
  A[Web A React] --> S[AuthGate và API client chung]
  B[Web B React] --> S
  S -->|Code + PKCE S256| K[Keycloak]
  S -->|Bearer access token| E[Express API]
  E -->|JWKS và Admin API| K
  K --> P[(PostgreSQL IAM)]
  K -->|LDAPS federation| L[(OpenLDAP)]
  E --> Q[(SQLite nghiệp vụ và audit local)]
  Q --> O[Audit outbox]
  O -->|HTTP ingest| U[Python Audit và Detection]
  U --> V[(PostgreSQL Audit)]
  E -->|API quản trị Audit| U
```

- Web A là Nhịp Workspace; Web B là Nhịp Security. Hai ứng dụng Vite/build riêng, cùng React/shared shell và auth. Có CSS responsive, chưa hợp nhất thành một ứng dụng.
- AuthGate kiểm tra SSO, xác minh `/api/profile` rồi mới hiển thị app. Mật khẩu/OTP đăng nhập người dùng nhập tại Keycloak. `shared/auth-controller.mjs` chọn standard flow/PKCE S256; API client refresh có kiểm soát, không tự replay mutation.
- Backend kiểm JWT/issuer/audience theo client, kiểm tài khoản/phiên và resolve danh tính; role token phải khớp role hồ sơ. Web B bị giới hạn route, không dùng token Web B cho chấm công.
- Local staff dùng ID Keycloak tương ứng. LDAP dùng binding `(issuer,subject)` → `staff.id`; provider/entryUUID phải khớp. Hai UUID được giữ riêng; không ghép theo username. Bảng binding có source nhưng không tự install khi mở DB.
- Attendance/corrections/notifications/governance lưu SQLite. PostgreSQL của Keycloak không chứa toàn bộ nghiệp vụ. Audit PostgreSQL là kho riêng, nhận outbox và chạy rules/Detection baseline, không phải mô hình ML đã huấn luyện.
- Collector lấy login/admin events; outbox có ID ổn định và cơ chế retry. Không có transaction phân tán SQLite–Keycloak–PostgreSQL: trạng thái partial/reconciliation và containment là có chủ đích.
- Incident local và incident Audit có API khác nhau, DTO chi tiết schemaVersion=1, history/version/evidence. Action thật khác đề xuất; đóng resolved phải có kiểm chứng độc lập. Projection liên kết LDAP xuyên subject sang PostgreSQL chưa hoàn chỉnh.
- Gateway tùy chọn phục vụ `/a/`, `/b/`, proxy API/realm; lọc forwarded headers và traversal. Profile production-like chỉ là cấu hình, chưa đủ bằng chứng production.

## Cấu hình và lưu trữ đã đọc

| Hạng mục | Giá trị/cơ chế trong bản sao |
|---|---|
| Compose gốc | Không có top-level `name`; có `container_name: iam-postgres`, `iam-keycloak`. Không thấy COMPOSE_PROJECT_NAME/FILE override trong process kiểm kê hoặc `.env` gốc. Không suy ra project runtime từ tên thư mục |
| Compose production-like | `name: nhip-week5-production-like`; không tự khác giữa hai bản sao nếu dùng nguyên cấu hình |
| PostgreSQL IAM | service `postgres:5432`, DB/user `keycloak` qua `.env`; KC_DB_URL dạng JDBC đến service. Không publish port PostgreSQL trong base compose |
| PostgreSQL Audit | service `audit-db`, DB/user `audit`, psycopg dùng PG* env. Không publish DB; API loopback `8090:8090` |
| Named volumes | `postgres_data`, `audit_data`, `ldap_week6_data`; production `week5_postgres`; recovery `recovered_audit`. Không thấy external volume hoặc tên volume global tường minh trong các compose đã đọc; tên thực phụ thuộc project |
| Bind mounts | `./directory/.local` → LDAP `/bootstrap:ro`; CA → Keycloak trust paths `:ro`. Đường dẫn tương đối cần resolve theo tập compose/project directory, không theo suy đoán thư mục overlay |
| Networks | `iam-network` bridge; audit-network internal và audit-api bridge; production identity bridge; recovery internal. Chưa kiểm tra network IDs runtime |
| Cổng | IAM 127.0.0.1:8080; Backend 127.0.0.1:3001; Web A/B 5173/5174; LDAP 127.0.0.1:1636→636; Audit 127.0.0.1:8090; production 8180 và 9100 |
| OIDC thực trong file env | `.env` public URL localhost:8080; `backend/.env` public issuer `http://localhost:8080/realms/company-iam`, transport issuer `http://127.0.0.1:8080/realms/company-iam`; hai `.env.local` Web cùng URL/realm này |
| Clients/audiences | employee-portal→employee-api; security-dashboard→security-api; CORS localhost:5173/5174 |
| LDAP source cấu hình | `ldaps://ldap:636`; base `dc=company,dc=local`, users `ou=people`, groups `ou=groups`; reader DN dưới ou=services. Mapper uid/entryUUID, ou→team, employeeType→status, businessCategory→MFA; group→employee/manager/auditor |
| LDAP runtime lựa chọn | backend/.env có DIRECTORY_COMPONENT_ID, interval=300; không đặt DIRECTORY_SYNC_ENABLED=false trong file. Source mặc định bật timer; không biết override của process thật |
| SQLite | backend/.env không override ATTENDANCE_DB/STAFF_FILE; mặc định resolve theo `__dirname` đến `backend/data/attendance.sqlite`, `backend/data/staff.json`. WAL/SHM đi kèm DB; không mở DB trong đợt này |
| Gateway cục bộ | `network/.local/config.json` tồn tại, bind `0.0.0.0:8443`, publicUrl là địa chỉ LAN; source mặc định proxy Backend 3001 và Keycloak 8080. Không khởi động |

Chỉ metadata đường dẫn cho workspace/docs/backend/data/directory/.local và các file đã kiểm tra cho thấy resolve trong bản sao, không phát hiện reparse tại các điểm kiểm tra. **Không phải kiểm toán mọi hardlink/junction, Docker mount hoặc tiến trình trên máy.** Không đọc/so sánh dữ liệu hay secret của `D:\ZeroTrust`.

## Rủi ro và bằng chứng

| Mã / mức | Bằng chứng | Khả năng ảnh hưởng dự án gốc |
|---|---|---|
| R01 — Cao | Các env Web/Backend cùng nhắm localhost 8080/3001/8090; scripts/common.py:9 hardcode IAM 127.0.0.1:8080; repair_security_dashboard.py cố định realm/client | Bản sao có thể gọi đúng IAM/API/Audit gốc nếu dịch vụ gốc đang chiếm endpoint. Thao tác user, session, sync, retention có thể ghi/xóa dữ liệu từ xa; chưa kiểm tra endpoint runtime |
| R02 — Cao có điều kiện | Named volumes phụ thuộc Compose project; project override có thể đến từ CLI; production-like có name cố định | Chạy compose/setup với project cũ có thể dùng lại DB/volume gốc. Chưa chứng minh đang dùng chung volume; đổi folder hoặc chỉ đổi cổng không đủ |
| R03 — Cao có điều kiện | openStore chạy DDL/migration; server xử lý pending, backfill/triggers, collector/outbox và LDAP; auth LDAP refresh có thể cập nhật hồ sơ/thu hồi phiên | Startup hoặc GET API không bảo đảm chỉ đọc. Khi endpoint/DB path trỏ sai sẽ ghi môi trường gốc; startup hiện chưa an toàn để chạy |
| R04 — Cao có điều kiện | ATTENDANCE_DB/STAFF_FILE/IAM_BACKEND_ENV, gateway config và CLI path có thể override; helpers sửa ID có SQL UPDATE | Path ngoài bản sao hoặc đường dẫn dùng chung có thể ghi dữ liệu gốc. Giá trị mặc định SQLite hiện trỏ bản sao, chưa thấy absolute data path gốc trong source đã tìm |
| R05 — Cao | backend/fix-admin01-safe.js:19 gọi openStore trước kiểm tra --apply tại dòng 46; fix-admin01-id.js cũng mở store và có UPDATE ID | Nhãn dry-run không ngăn migration của openStore. Không chạy cả hai helper, kể cả để “xem thử” |
| R06 — Trung bình | Hai container_name cố định; cổng 8080/3001/5173/5174/8090/1636; production project name cố định | Xung đột tên/cổng, compose thất bại hoặc thao tác nhầm stack; mức cao nếu kéo theo dùng dữ liệu chung như R02 |
| R07 — Trung bình | Gateway bind toàn interface, publicUrl LAN cũ, upstream mặc định localhost | Phục vụ/proxy nhầm hệ thống qua LAN; cần URL/TLS/origin riêng trước bật |
| R08 — Thấp, có thể nâng mức khi làm theo | README/CHAY_NHANH, hướng dẫn khởi động/kiểm thử/migration và comment fix-admin01-safe.js còn nhắc `D:\ZeroTrust` | Sao chép lệnh cd có thể thao tác vào dự án gốc. Reference trong test_writer_inventory.py là fixture, không phải cấu hình đang chạy |
| R09 — Thấp hiện tại | docs/PROJECT_CONTEXT.md là lịch sử gốc, ghi quyền vận hành của các phiên trước | Nếu hiểu nhầm thành quyền hiện hành sẽ vượt phạm vi; đợt này thay bằng chỉ đọc và tạo tài liệu |

**Đã dừng mọi nhánh thao tác có liên quan đến chạy ứng dụng, helper, Docker hoặc endpoint dùng chung; chỉ tiếp tục kiểm kê tĩnh an toàn.** Không thử kết nối để “xác nhận” vì API đọc vẫn có thể ghi audit/refresh.

## Phương án cô lập đề xuất — chưa thực hiện

1. Chọn VM/Docker context riêng để giảm nguy cơ nhầm endpoint. Nếu dùng chung Docker daemon, dùng project riêng tường minh, bỏ/đổi container_name, volume/network riêng; kiểm tra effective metadata có lọc bí mật trước khởi động.
2. Dùng cấu hình riêng của bản sao; không tái dùng credential/tài khoản/realm vận hành. Provision dữ liệu giả trong IAM/LDAP/PostgreSQL/SQLite mới sau phê duyệt; không clone DB vận hành làm fixture.
3. Chọn endpoint dự kiến khác toàn bộ: IAM 18080, Backend 13001, Web 15173/15174, Audit 18090, LDAPS 11636, gateway 18443. **Chưa kiểm tra các cổng này trống.** Khởi đầu bind loopback; chỉ mở LAN sau nghiệm thu TLS/origin.
4. Đồng bộ public issuer, internal transport, realm riêng, client redirect/logout origins, audiences, API URL/CORS và gateway upstream; giữ chuẩn PKCE/JWT. Chỉ realm mới được phép cấu hình, không sửa client/users/roles/MFA thật.
5. SQLite/seed/logs/test output đặt dưới bản sao với kiểm tra containment/reparse; từ chối path gốc và các default endpoint lab trong công cụ dành cho môi trường mới. Kiểm tra env override của process trước chạy.
6. Định danh provider/entryUUID và service account thuộc IAM/LDAP mới, không sao chép DIRECTORY_COMPONENT_ID. LDAP mới cần quy trình binding có bằng chứng, không auto-merge username.
7. Đổi endpoint hardcode của common.py và các caller theo phạm vi được duyệt; repair script chuyên biệt cho lab cũ phải bị chặn hoặc giữ ngoài workflow mới, không tự nới allowlist.
8. Chưa cho chạy setup/test live cho tới khi người dùng phê duyệt cô lập và phạm vi thao tác. Xác minh không mount/route tới gốc trước lần chạy đầu; không dừng stack gốc để giải phóng cổng.

# A0.1 — cấu hình riêng đã tạo, chưa provision/khởi động

Ngày 20/11/2026. Người dùng duyệt chung Docker Desktop, project `zt-copy-dev`, realm `company-iam-copy-dev` và năm cổng mới với điều kiện không xung đột. Chỉ tạo config/template/checker; không sửa code nghiệp vụ hoặc cấu hình/launcher cũ. Không kiểm kê lại repository.

## 1. File bàn giao

| File mới | Chức năng |
|---|---|
| `docker-compose.copy-dev.yml` | Năm services, volumes/networks/images riêng, ports loopback, restart=no; JSON-compatible YAML, Compose đã parse thành công |
| `deploy/copy-dev/compose.env.example` | Bốn credential variables mới, giá trị trống; không dùng credential thật |
| `deploy/copy-dev/backend.env.example` | Issuer/CORS/audiences, DB/seed path mới, Audit mới; provider trống, sync=false |
| `deploy/copy-dev/web-a.env.example`, `web-b.env.example` | URLs/realm/client riêng cho hai Web |
| `deploy/copy-dev/identity.contract.json` | Hợp đồng OIDC/PKCE/redirect/logout/LDAP mới; chưa tạo/import realm |
| `deploy/copy-dev/vite-config.mjs` | Guard root/path/inherited env, exact env contract, envDir/cache/build riêng; không side effect khởi động |
| `web-a/vite.copy-dev.config.js`, `web-b/vite.copy-dev.config.js` | Entry config Vite riêng, không sửa config/package scripts cũ |
| `scripts/copy_dev.py` | Launcher chỉ `check [--metadata]`; kiểm tĩnh/Compose resolve/ports/Docker metadata, không có lệnh ghi hoặc startup |
| `deploy/copy-dev/README.md` | Cách chạy checker và giới hạn quyền |

Tài liệu context thêm báo cáo này; cập nhật PROGRESS, A0_ISOLATION_PLAN, ARCHITECTURE, DECISIONS, IMPLEMENTATION_PLAN, PROJECT_MAP để phiên sau tìm đúng file, không dùng trạng thái “chưa tạo cấu hình” của lượt trước.

## 2. Đối chiếu tài nguyên

“Cũ” là cấu hình kế thừa đã xác minh trong bản sao, không phải metadata live của cây gốc. **Không truy cập `D:\ZeroTrust`.** Tên container/volume/network đích chỉ là khai báo/dự kiến; do Engine không truy cập được nên chưa thể kết luận chúng đã tồn tại hay chưa.

| Hạng mục | Cũ / nguy cơ dùng chung | Cấu hình bản sao mới |
|---|---|---|
| Project/container | Base không project name; iam-postgres/iam-keycloak cố định | zt-copy-dev; không container_name; dự kiến zt-copy-dev-{postgres,keycloak,ldap,audit-db,audit-service}-1, nhận diện theo labels |
| IAM volume | postgres_data theo project cũ | zt-copy-dev_iam_pg → /var/lib/postgresql/data |
| Audit volume | audit_data theo project cũ | zt-copy-dev_audit_pg → /var/lib/postgresql/data |
| LDAP volume | ldap_week6_data theo project cũ | zt-copy-dev_ldap_data → /var/lib/ldap |
| Networks | iam-network/audit-network/audit-api của project cũ | zt-copy-dev_iam-network; zt-copy-dev_audit-network internal; zt-copy-dev_audit-api; không external/host networking |
| Bind LDAP | directory/.local có thể chứa LDIF/key thật | .local/copy-dev/ldap/bootstrap → /bootstrap:ro; chưa tạo nguồn; create_host_path=false |
| Bind CA | directory/.local/ca.crt hiện có | CA mới từ bootstrap riêng → /opt/keycloak/conf/trust/copy-dev-ldap-ca.crt:ro; chưa tạo CA |
| PostgreSQL IAM | DB/user keycloak, service postgres | DB/user keycloak_copy_dev, instance/volume riêng; JDBC service postgres:5432 trong network mới |
| PostgreSQL Audit | DB/user audit, service audit-db | DB/user audit_copy_dev, instance/volume riêng; healthchecks dùng đúng DB/user mới |
| Realm | company-iam | company-iam-copy-dev trong contract; chưa provision |
| Client/audience | employee-portal/employee-api, security-dashboard/security-api | Giữ chuỗi định danh để tương thích Backend, nhưng phải tạo objects mới trong realm mới; không dùng client cũ |
| IAM | localhost:8080 | localhost:18080 public; transport 127.0.0.1:18080; realm mới |
| Backend/Web | 3001/5173/5174 | 13001/15173/15174, host loopback, Vite strictPort |
| Audit API | 127.0.0.1:8090 | 127.0.0.1:18090→8090 |
| LDAP/PostgreSQL host ports | LDAPS 1636; PG không publish | Không publish LDAP hoặc PostgreSQL; LDAPS chỉ ldaps://ldap:636 trong network mới |
| SQLite/seed | backend/data/attendance.sqlite và staff.json đã có | D:/ZeroTrust - Copy/.local/copy-dev/backend/{attendance.sqlite,staff.json}; chưa tạo |
| Credential/TLS | Env/CA/LDIF hiện có | Chỉ template trống; chờ sinh mới hoàn toàn, không copy |
| Build images | Image do runner cũ quản lý | zt-copy-dev-ldap:local và zt-copy-dev-audit:local, build contexts directory/audit của bản sao; chưa build |

## 3. Kiểm tra đã thực hiện

| Kiểm tra | Kết quả / giới hạn |
|---|---|
| Cổng 18080,13001,15173,15174,18090 | **PASS tại thời điểm kiểm tra**: Get-NetTCPConnection ngoài sandbox không có listener; checker netstat độc lập cũng không có listener IPv4/IPv6. Không bind cổng thử, không dừng process. Phải kiểm lại trước start |
| Docker context | desktop-linux, endpoint `npipe:////./pipe/dockerDesktopLinuxEngine`; chỉ đọc |
| Docker Engine/resources | **UNKNOWN/BLOCKED để tiếp tục vận hành**: pipe không tồn tại, cả kiểm tra ngoài sandbox. Chưa đọc được danh sách container/volume/network, chưa kết luận tài nguyên đích không xung đột. Không mở Docker Desktop |
| Compose CLI | Phiên bản được CLI báo 5.6.0; `compose config --format json` thành công không cần Engine, không up/down/build |
| Compose đã resolve | **PASS** project/service set, resource names, membership, mount source/target, build contexts, endpoints, ports; không external volume/network hoặc container_name. Credential kiểm tra giả chỉ ở bộ nhớ child process |
| Bind paths | **PASS phạm vi/path** dưới bản sao; read_only và create_host_path=false. Nguồn chưa có, không phải PASS nội dung CA/LDIF hoặc readiness |
| Env/issuer/redirect/CORS | **PASS cấu hình tĩnh**: public issuer localhost:18080/realms/company-iam-copy-dev; transport 127.0.0.1; hai origins 15173/15174; redirect/logout chính xác, Code+PKCE S256; password grant/implicit=false trong contract. Chưa kiểm effective realm |
| Env kế thừa | **PASS** không thấy biến override thuộc nhóm kiểm soát; checker chặn nhóm ảnh hưởng và chỉ báo tên; child env allowlist, compose env-file mới tường minh |
| Vite | Python check xác minh env templates; node --check PASS helper và hai config; envDir .local/copy-dev riêng, không nạp web-*/.env.local cũ. Cache/build ở .runtime/copy-dev để browser đọc artifact mà không mở cây secret .local. Chưa chạy Vite/build/frontend |
| Checker syntax | Python AST parse PASS; không tạo pycache, không import ứng dụng |
| Ca âm kiểm tra tĩnh | **14/14 bị từ chối**: container_name, external volume, project sai, bind ra ngoài, auto-create mount, public/old port, IAM host cũ, credential literal, service thừa, host networking, command lạ, build context ngoài, env_file thêm. Chỉ sửa object tổng hợp trong bộ nhớ |
| Giới hạn launcher/Vite | Launcher từ chối bốn action up/down/start/provision ngay khi parse, không gọi Docker cho chúng. Vite config từ chối mode sai, env chưa provision và biến VITE kế thừa; chỉ đánh giá config, không mở server |
| Startup/provision | **NOT PERFORMED**: không tạo .local/copy-dev, runtime env, DB/seed, CA/LDAP data, realm hoặc Docker resource; runtime_ready=false |

Hậu kiểm: **31 file cấu hình/source liên quan/index có sẵn giữ nguyên SHA-256**; không có tracked unstaged delta. Git staged counts vẫn 6.360 D / 50 M / 127 A; untracked 14 → 26, tương ứng 11 file bộ cấu hình/checker/README và báo cáo A0_1_RESULTS mới. Sáu tài liệu context có sẵn được cập nhật (chúng vốn untracked). Không tạo .local/copy-dev hoặc .runtime/copy-dev; không lỗi link/UTF-8/whitespace trong các file bàn giao. Không commit/push hoặc thay index.

Lần chạy checker cuối trả exit **2** vì docker_metadata=UNKNOWN/ENGINE_PIPE_MISSING, trong khi static_contracts/compose_resolved/ports/inherited_environment đều PASS. Đây là trạng thái chặn vận hành có chủ đích, không phải tuyên bố toàn bộ môi trường đã đạt.

Get-NetTCPConnection ban đầu trong sandbox trả CimException; đã kiểm lại ngoài sandbox bằng thao tác chỉ đọc được phép. Không ghi kết quả lỗi permission thành “cổng trống”. Docker pipe vẫn thiếu ngoài sandbox, không tìm cách bật Engine để làm check đạt.

## 4. Rủi ro còn lại

1. Chưa kiểm được xung đột/ownership của Docker resources vì Engine không sẵn sàng. Tên riêng và Compose PASS không thay metadata thực. Nếu tài nguyên đích đã có, checker dừng; không tự dùng lại/xóa.
2. Cổng rảnh là snapshot, có thể bị chiếm trước lúc start. Chưa kiểm bind thực; localhost/browser resolution/SSO chưa nghiệm thu.
3. Chưa có secret/CA/LDIF/realm/service account/seed mới, chưa kiểm quyền filesystem hoặc provenance dữ liệu provision. Cấu hình này **chưa chạy được và chưa READY FOR START**.
4. Common/setup/bootstrap_profiles/runner tuần cũ không hiểu đầy đủ A0; không dùng chúng để điền template hoặc provision. Launcher mới cố ý chưa có start/provision; A0.2 cần công cụ/quy trình riêng được duyệt.
5. Khởi động LDAP/Audit/PostgreSQL/Backend đã có ghi/init; không coi bật container là thao tác chỉ đọc. Chưa sync hoặc giải quyết identity binding của LDAP ở A0.1.
6. Chung Docker daemon là cô lập tài nguyên/config, không phải sandbox chống mọi thao tác quản trị trên daemon. Checker không ngăn người vận hành bỏ qua nó để gọi trực tiếp launcher cũ; quy trình phải chọn rõ file mới.

## 5. Điểm dừng và quyền tiếp theo

A0.1 hoàn thành bộ file và các kiểm tra tĩnh khả dụng; **metadata runtime chưa đủ, không được tự chuyển A0.2**. Người dùng review bộ file trước.

Sau khi operator chủ động mở Docker Desktop theo quyết định riêng: chạy lại checker metadata/cổng chỉ đọc. Việc mở Desktop có thể kích hoạt restart policy của stack cũ, agent không tự thực hiện.

Trước provision/start cần duyệt: (a) kết quả metadata mới không xung đột; (b) cách tạo secret/CA/LDAP fixture, realm/client/service-account tối thiểu và seed tương thích bootstrap; (c) danh sách cụ thể thao tác tạo tài nguyên/ghi dữ liệu giả; (d) launcher startup mới với preflight; (e) phạm vi smoke test trên instance mới. Không migration dữ liệu thật, không dùng lại account/UUID/seed gốc, không sync LDAP nếu chưa được duyệt riêng.

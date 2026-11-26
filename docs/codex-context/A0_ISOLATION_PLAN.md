# A0 — phương án cô lập để phê duyệt

Ngày 20/11/2026. **Phương án đã được duyệt cho A0.1, bộ cấu hình riêng đã tạo; chưa provision/khởi động.** Kết quả mới nhất ở [A0_1_RESULTS.md](A0_1_RESULTS.md). Nội dung bên dưới là cơ sở thiết kế; các câu “sau phê duyệt/chưa tạo” thuộc thời điểm lập phương án, được cập nhật bằng báo cáo A0.1. Không kiểm kê lại repository hoặc sửa nghiệp vụ.

## 1. Phạm vi và lựa chọn đề xuất

- Giữ nguyên `D:\ZeroTrust` và các cấu hình hiện tại trong bản sao. Tạo bộ cấu hình mới có tên rõ ràng sau phê duyệt, không merge các Compose tuần cũ.
- Đề xuất cụ thể để review: project **`zt-copy-dev`**, realm **`company-iam-copy-dev`**, Backend và Vite chạy trên host, năm service hạ tầng chạy trong Compose độc lập. Chỉ bind host loopback; gateway/LAN chưa dùng ở A0 đầu tiên.
- Nếu cần cách ly mạnh hơn ở mức máy, dùng VM/daemon riêng. **Chỉ đặt tên Docker context khác không đủ:** phải kiểm tra context thực sự trỏ daemon khác. Phương án chung daemon dưới đây cô lập tài nguyên/config, không phải ranh giới bảo mật tương đương VM.
- Ma trận localhost dưới đây dành cho Docker trên máy hiện tại. Nếu chọn VM/daemon từ xa, phải điều chỉnh nơi chạy Backend/Web, port forwarding và issuer/browser URL trước duyệt config; không giả định localhost của hai máy là cùng endpoint, không mount cây dự án gốc vào VM.
- Tạo toàn bộ database, realm, user, credential, LDAP CA/LDIF/provider và seed mới từ dữ liệu giả sau quyền provision riêng. Không sao chép DB/seed/outbox/LDAP bootstrap/backup từ bản gốc hoặc bản sao hiện có.
- Chưa xác minh cổng rảnh, tài nguyên đang chạy, tên project thực tế hay mount runtime. Bảng dưới là **định danh từ file và đích đề xuất**, không phải kết quả `docker inspect`.

## 2. Tài nguyên phải tách

Tên `<project>` hiện tại chưa xác minh; không suy rằng đổi tên folder đã đổi deployment đang tồn tại. Tên container đích là dự kiến theo Compose; labels project/service mới là tiêu chí nhận diện bắt buộc.

| Tài nguyên | Cấu hình hiện tại đã xác minh | Đích đề xuất |
|---|---|---|
| Compose | Base không name; production-like name `nhip-week5-production-like` | File độc lập `docker-compose.copy-dev.yml`, project `zt-copy-dev`; không extends/include base/overlays cũ |
| PostgreSQL IAM container | service postgres, container_name `iam-postgres` | service postgres, bỏ container_name; dự kiến `zt-copy-dev-postgres-1` |
| Keycloak container | service keycloak, container_name `iam-keycloak` | service keycloak; dự kiến `zt-copy-dev-keycloak-1` |
| LDAP container | service ldap, tên do Compose sinh | service ldap; dự kiến `zt-copy-dev-ldap-1` |
| Audit containers | services audit-db, audit-service, tên do Compose sinh | Dự kiến `zt-copy-dev-audit-db-1`, `zt-copy-dev-audit-service-1` |
| IAM volume | logical postgres_data → `/var/lib/postgresql/data` | logical iam_pg → `zt-copy-dev_iam_pg`, cùng target container; volume mới |
| Audit volume | logical audit_data → `/var/lib/postgresql/data` | logical audit_pg → `zt-copy-dev_audit_pg`, volume mới |
| LDAP volume | logical ldap_week6_data → `/var/lib/ldap` | logical ldap_data → `zt-copy-dev_ldap_data`, volume mới |
| IAM network | logical iam-network bridge, postgres/keycloak/ldap; alias ldap | `zt-copy-dev_iam-network`, chỉ ba service mới; alias ldap chỉ trong network mới |
| Audit private network | logical audit-network internal | `zt-copy-dev_audit-network`, internal, audit-db + audit-service mới |
| Audit API network | logical audit-api bridge | `zt-copy-dev_audit-api`, audit-service mới; không join mạng gốc |
| LDAP bind mount | `directory/.local` → `/bootstrap:ro` | `.local/copy-dev/ldap/bootstrap` → `/bootstrap:ro`, chỉ dữ liệu giả/tài liệu TLS mới |
| Keycloak CA bind | `directory/.local/ca.crt` → hai trust paths nếu merge base+LDAP overlay | Một CA mới `.local/copy-dev/ldap/bootstrap/ca.crt` → `/opt/keycloak/conf/trust/copy-dev-ldap-ca.crt:ro`; KC_TRUSTSTORE_PATHS trỏ đúng path này |
| SQLite/seed | backend/data/attendance.sqlite và staff.json hiện có trong bản sao | `.local/copy-dev/backend/attendance.sqlite` và `staff.json` mới; WAL/SHM cùng thư mục; không mở/copy DB cũ |
| Config/credential | .env, backend/.env, hai web/.env.local, audit/.local/compose.env; LDAP/network .local | `.local/copy-dev/` riêng, không nạp/fallback các file cũ |
| Production/recovery | week5_postgres/identity; recovered_audit/recovery; ports 8180/9100 | Ngoài A0; không merge/chạy/dùng lại. Recovery tương lai cần project/volume riêng khác cả zt-copy-dev |

Không khai báo `external: true`, không gắn volume/network cũ, không mount Docker socket/ổ D/cây dự án gốc. Nếu tài nguyên đích đã tồn tại, dừng kiểm tra ownership/provenance; không mặc định cho phép dùng lại hoặc xóa nó. Không dùng `--remove-orphans`, `down -v`, prune/reset để giải quyết xung đột.

Build context chỉ là `./audit` và `./directory` trong bản sao. `.dockerignore` hiện có loại `.local`; Dockerfile copy source cần thiết. Giữ giới hạn context, không chuyển sang toàn repository hoặc đưa env/CA key vào image. Bind paths phải canonicalize dưới đúng root bản sao, không reparse ra ngoài; đối chiếu effective paths trước chạy.

## 3. Cổng và endpoint

| Thành phần | Hiện tại | Đích đề xuất (chưa kiểm tra trống) |
|---|---|---|
| Keycloak HTTP | 127.0.0.1:8080→8080 | 127.0.0.1:18080→8080; browser `http://localhost:18080` |
| Backend | 127.0.0.1:3001 | 127.0.0.1:13001; browser `http://localhost:13001` |
| Web A/B | 127.0.0.1:5173/5174 | 127.0.0.1:15173/15174, strictPort; URLs localhost tương ứng |
| Audit API | 127.0.0.1:8090→8090 | 127.0.0.1:18090→8090; Backend `http://127.0.0.1:18090` |
| LDAPS host | 127.0.0.1:1636→636 | Đề xuất không publish ban đầu; nếu cần công cụ host thì 127.0.0.1:11636→636 sau duyệt |
| LDAPS nội bộ | ldaps://ldap:636 | Cùng chuỗi DNS nhưng chỉ resolve service LDAP mới trong iam-network mới; không nối LDAP gốc |
| PostgreSQL | 5432 nội bộ, không publish | Giữ 5432 trong từng service mới; không publish ra host |
| Gateway | 0.0.0.0:8443, URL LAN, upstream 3001/8080 | Chưa chạy ở A0. Nếu duyệt HTTPS sau: 127.0.0.1:18443, CA mới và upstream 13001/18080; review issuer/redirect lại trước dùng |

DB/user PostgreSQL IAM mới: **`keycloak_copy_dev`**; JDBC `jdbc:postgresql://postgres:5432/keycloak_copy_dev`. DB/user PostgreSQL Audit mới: **`audit_copy_dev`**; PGHOST `audit-db`, PGPORT 5432. Healthchecks phải dùng tên DB/user mới tương ứng, không giữ audit/audit hardcode của overlay cũ.

## 4. Hợp đồng cấu hình ứng dụng mới

| Nơi sử dụng | Giá trị đề xuất không bí mật |
|---|---|
| Compose Keycloak | KEYCLOAK_PUBLIC_URL / KC_HOSTNAME = `http://localhost:18080`; giữ image Keycloak 26.8.0, PostgreSQL 17, chỉ chế độ dev local |
| Backend env selector | IAM_BACKEND_ENV = đường dẫn tuyệt đối dưới bản sao đến `.local/copy-dev/backend.env`; selector đặt ở launcher, không trông chờ nạp từ chính file này |
| Backend identity | KEYCLOAK_ISSUER = `http://localhost:18080/realms/company-iam-copy-dev`; KEYCLOAK_INTERNAL_ISSUER = `http://127.0.0.1:18080/realms/company-iam-copy-dev` |
| Backend DB/seed | ATTENDANCE_DB và STAFF_FILE là absolute paths dưới `.local/copy-dev/backend/`; thiếu/ra ngoài phạm vi thì chặn launcher, không fallback backend/data |
| Backend network | PORT=13001; FRONTEND_ORIGIN=`http://localhost:15173`; SECURITY_FRONTEND_ORIGIN=`http://localhost:15174`; AUDIT_SERVICE_URL=`http://127.0.0.1:18090` |
| Backend audience | API_AUDIENCE=employee-api, SECURITY_API_AUDIENCE=security-api; giữ cặp client/audience trong source |
| Backend background jobs | DIRECTORY_SYNC_ENABLED=false; DIRECTORY_COMPONENT_ID để trống lúc đầu; AUDIT_RETENTION_DAYS=0. Collector/outbox vẫn có thể chạy khi start Backend, nên mọi endpoint phải được xác minh trước |
| Frontend cả hai | VITE_KEYCLOAK_URL=`http://localhost:18080`; VITE_KEYCLOAK_REALM=company-iam-copy-dev; VITE_API_URL=`http://localhost:13001` |
| Frontend client/chuyển app | Web A client employee-portal, Web B security-dashboard; VITE_SECURITY_URL=`http://localhost:15174/`, VITE_PORTAL_URL=`http://localhost:15173/` |
| Client mới trong realm mới | Public Code+PKCE S256; audience riêng như trên; redirect/logout URL chính xác `http://localhost:15173/` hoặc `http://localhost:15174/`; Web Origin không dấu `/` cuối; không wildcard/global origin |

Tên client/audience giống chuỗi trong code **không phải tái sử dụng client/realm cũ**: phải tạo objects mới trong realm mới với issuer khác. Không sửa employee-portal/security-dashboard của company-iam, không copy UUID/secret/service-account role grants từ realm vận hành. Service account mới cấp quyền tối thiểu dựa trên các lời gọi cần kiểm chứng, không mặc định realm-admin.

Vite cần **envDir riêng**, ví dụ `.local/copy-dev/web-a/` và `web-b/`, qua hai config Vite mới. Chỉ thêm `--mode copy-dev` không đủ chứng minh bỏ `.env.local` cũ. Config mới đặt root hiện có, envDir mới, host/port/strictPort và cache/build output riêng dưới `.local/copy-dev/`. Không dùng npm run dev cũ có port 5173/5174.

Launcher tương lai phải tạo child process với env được kiểm soát: kiểm các biến COMPOSE_*/DOCKER_*/IAM_*/KEYCLOAK_*/VITE_*/ATTENDANCE_DB/STAFF_FILE/PG* ảnh hưởng lựa chọn; không để env kế thừa ghi đè file mới ngoài ý muốn. Truyền rõ Docker context, project, project directory, compose file và env file mới. Không thay environment toàn máy hoặc shell người dùng. Không in effective env/Compose config chứa credential.

## 5. LDAP, dữ liệu giả và bí mật

- Đề xuất giữ cấu trúc DN `dc=company,dc=local`, ou=people/groups/services và mapping group giống schema ứng dụng **trong LDAP instance mới** để không đổi nghiệp vụ. DN cùng chuỗi không đồng nghĩa cùng directory. Nếu cần DN khác, phải duyệt thay đồng bộ directory-config/template/mapper, không sửa đơn lẻ.
- Sinh CA/server certificate mới cho tên DNS `ldap`; giữ xác minh TLS, không bỏ trust check. Tạo reader bind credential, LDAP admin credential, PostgreSQL credentials, Keycloak bootstrap/service credentials và Audit service token mới; không dùng mẫu mặc định hoặc giá trị copy. Audit service yêu cầu token đủ độ dài theo source.
- LDAP `/bootstrap` cần slapd.conf, bootstrap.ldif, server.crt/server.key/ca.crt mới; không mount directory/.local cũ dù readonly vì LDIF có thể nhập dữ liệu thật vào volume mới.
- **Startup là thao tác ghi:** PostgreSQL image init DB mới; LDAP entrypoint chạy slapadd khi chưa có data.mdb; Audit service chạy schema.sql; Backend có migration/seed/collector/outbox. Vì vậy duyệt file cấu hình không ngầm duyệt start container hoặc Backend.
- User thử phải được tạo mới với UUID từ realm mới, thông tin giả và quyền theo fixture đã review. Seed mới chỉ chứa ID của realm mới; không copy backend/data/staff.json. Bootstrap hiện có ràng buộc seed/demo, cần chuẩn bị fixture tương thích khi được duyệt provision, không nới bootstrap guard ở A0.
- Chưa cấu hình provider/sync cho Backend. Sau này provider mới, entryUUID mới và identity bindings cần quy trình được duyệt; tắt timer không ngăn manual sync/refresh khi provider đã được cấu hình. Việc LDAP chưa tích hợp ở A0 là chủ đích, không báo PASS LDAP.
- Bí mật tương lai chỉ ở thư mục riêng với ACL phù hợp; không đưa vào Git/tài liệu/log. `.gitignore` hiện bao phủ .local/.env; vẫn kiểm tra file được track trước khi tạo, vì ignore không bảo vệ file đã tracked. Không tạo secret trong lượt lập phương án này.

## 6. File cần chuẩn bị sau phê duyệt

| Nhóm | Đề xuất thay đổi | Cấu hình hiện tại |
|---|---|---|
| Compose | Tạo `docker-compose.copy-dev.yml` độc lập, volumes/networks riêng, không container_name cố định, không restart tự động lúc nghiệm thu đầu | Giữ nguyên base, LDAP/Audit overlays, production-like/recovery |
| Env | Tạo template không secret trong `deploy/copy-dev/`; env thực trong `.local/copy-dev/` sau quyền tạo credential | Không sửa .env, backend/.env, web-*/.env.local, audit/.local/compose.env |
| Vite | Tạo `web-a/vite.copy-dev.config.js`, `web-b/vite.copy-dev.config.js`, envDir/cache/output/port riêng | Không sửa App/auth/business hoặc package scripts hiện tại |
| Launcher/preflight | Công cụ mới chỉ dành copy-dev, có plan/check cấu hình tĩnh và guard path/endpoint; start tách riêng | Không sửa/ngầm gọi runner tuần cũ hoặc import module có top-level side effects |
| LDAP/provision | Template/config nguồn mới trong môi trường riêng; provisioning thiết kế sau quyền riêng | Không chạy prepare/setup tuần cũ; không sửa directory-config nghiệp vụ chỉ để đổi môi trường |
| Gateway | Chưa chuẩn bị runtime config ở A0 local đầu tiên | Giữ nguyên network/.local/config.json, không mở LAN |

Các script **không tương thích trực tiếp với A0 mới**, đã xác minh source: common.py hardcode 127.0.0.1:8080 và đọc .env gốc; configure_network.py ghi đè env và hardcode company-iam/cổng cũ; run_week3/run_week6 gọi Compose cũ rồi start ứng dụng; bootstrap_profiles.py đọc backend/.env và từ chối override IAM_BACKEND_ENV/ATTENDANCE_DB/STAFF_FILE; setup_week6.py dùng directory/.local rồi ghi provider vào backend/.env. Không chữa bằng cách bật cổng cũ hoặc đổi realm mới về realm gốc. Repair/reconcile/helpers lịch sử không thuộc workflow A0.

## 7. Kiểm tra an toàn sau khi được duyệt

**Mốc 1 — chỉ tạo file và kiểm tra tĩnh (quyền cần duyệt tiếp theo):**

1. Đối chiếu SHA/Git baseline, kiểm canonical paths/reparse, file đích chưa tồn tại; tạo đúng file đã duyệt, không đổi nghiệp vụ.
2. Kiểm template không secret; guard từ chối root gốc, các env/config/seed cũ, ports/endpoints cũ, external volume/network và context/project ngoài allowlist. Test guard chỉ bằng giá trị tổng hợp, không truy cập dữ liệu thật.
3. Nếu được phép chạy Compose ở chế độ đọc cấu hình: kiểm model đã resolve trong bộ nhớ, chỉ báo tên service/project, mount source/target, networks/volumes, port mappings và endpoints không bí mật; tuyệt đối không in raw config/--environment. Chưa up/build/run/start.
4. Nếu được phép đọc Docker runtime metadata: chỉ lấy IDs/labels/project ownership/mount/network/port; không lấy Config.Env/logs. Kiểm mọi đích là mới, không có resource cũ bị nhận lại. Kiểm cổng listen mà không dừng process để giải phóng cổng. Context riêng phải xác minh daemon đích riêng nếu chọn VM/daemon.

**Mốc 2 — tạo/chạy hạ tầng và provision dữ liệu giả (cần phạm vi cho phép rõ):**

5. Review danh sách thao tác ghi/init trước khi chạy; chỉ tạo tài nguyên đã duyệt. Không start LDAP/Audit/DB với giả định “chỉ bật container, chưa ghi”. Kiểm post-start labels/mounts/networks/ports đúng manifest, không nối stack gốc.
6. Tạo realm/credential/users/seed mới theo plan riêng; kiểm issuer/discovery/JWKS/client/redirect trước gọi API. Mọi probe/login tạo audit chỉ được thực hiện trên instance mới đã nhận diện; không probe cổng gốc.

**Mốc 3 — Backend/Web và tích hợp (duyệt sau khi mốc 2 đạt):**

7. Kiểm trước bootstrap/start: envDir và các process overrides đúng, DB/seed riêng, provider trống/timer false, Audit mới; giữ chặn nếu chưa có seed tương thích. Start mới là quyền ghi dữ liệu giả, không phải kiểm tra chỉ đọc.
8. Smoke test JWT/issuer/audience/RBAC/owner/team bằng tài khoản giả, xác nhận chỉ data/artifacts mới thay đổi. LDAP binding/sync, HTTPS/LAN và migration không tự được thêm vào nghiệm thu này.

Thiếu quyền metadata hoặc có xung đột: ghi UNKNOWN/BLOCKED và dừng nhánh liên quan, không suy ra môi trường an toàn từ lỗi permission hoặc kết quả rỗng. Chưa chạy bất kỳ mốc nào trong lượt này.

## 8. Trạng thái quyết định sau A0.1

| Mã | Lựa chọn đề xuất |
|---|---|
| A0-01 | Đã duyệt chung Docker Desktop với project riêng; context desktop-linux, không phải VM riêng |
| A0-02 | Đã duyệt project/realm/năm cổng; snapshot cổng không xung đột. DB/user/volumes/networks riêng đã khai báo; chưa tạo tài nguyên |
| A0-03 | Đã duyệt và tạo file riêng, không sửa nghiệp vụ/cấu hình cũ; chưa có dữ liệu giả/secret thật được provision |
| A0-04 | Đã duyệt check tĩnh, Compose resolve, đọc metadata/cổng. Static PASS; Engine pipe thiếu nên metadata resources UNKNOWN. Mốc 2–3 vẫn chưa được cấp |

Các quyết định HR/hợp nhất UI/đổi quyền Auditor ở A/B không phải điều kiện để hoàn thành phương án A0 và không được triển khai trong bước này.

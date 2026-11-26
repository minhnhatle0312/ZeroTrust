# QR LAN — mẫu triển khai trên laptop Windows

**Trạng thái 6B.2E.2A: chỉ có cấu hình mẫu.** Kiến trúc dùng Caddy và Express trên cùng host Windows. Caddy phục vụ bản build Web Unified LAN, chuyển `/api/*` tới Backend và chuyển các đường OIDC đến Keycloak riêng. Docker Compose quản lý Keycloak và hai PostgreSQL cùng Audit Service. Các đích loopback trong cấu hình là địa chỉ nội bộ có chủ đích. Hostname, interface Wi-Fi, subnet và chứng chỉ thực tế còn chờ người vận hành.

| Thành phần | Endpoint dự kiến | Ranh giới |
|---|---|---|
| Caddy trên Windows | Hai FQDN, một địa chỉ IPv4 LAN đã duyệt, TCP 443 | TLS theo SNI/Host, chỉ cho CIDR nguồn trực tiếp, còn lại 403 hoặc từ chối handshake. Tắt tự động cấp cert, HTTP redirect tự động và endpoint quản trị Caddy. |
| Unified và Express | Web root riêng, API cùng origin → `127.0.0.1:33001` | Chỉ `/`, `/enroll` và assets được phục vụ từ web root. `/api/*` giữ nguyên đường dẫn, JWT, RBAC và kiểm owner. |
| Keycloak 26.8.0 | Hostname HTTPS IAM LAN. Windows → `https://127.0.0.1:38080` → container 8443 | TLS ở cả hai chặng. Chỉ mở discovery, OIDC, login-actions của realm LAN và tài nguyên giao diện. Admin API chỉ dùng qua kênh nội bộ được duyệt. |
| Dữ liệu | SQLite/staff LAN dưới runtime root, IAM DB `qr_lan_iam`, Audit DB `qr_lan_audit`, Audit API loopback 38090 | Project `zt-qr-lan` tự định danh volume và network. Hai PostgreSQL không publish cổng host. Kiểm host/VM là ranh giới tin cậy vì API Backend và Audit dùng loopback nội bộ. |

## Đầu vào cần duyệt

`inputs.env.example` là danh mục giá trị để trống. `identity.contract.json` là hợp đồng kiểm tra, không phải realm export. Chỉ Compose tự nội suy các biểu thức `${…:?required}`. Proxy JSON, contract và hai env mẫu dùng `${QR_LAN_…}` để chỉ trường phải kết xuất **trước** khi sử dụng. Không nạp trực tiếp template vào Caddy, Vite hoặc Backend.

| Biến | Giá trị người vận hành cần cung cấp |
|---|---|
| `QR_LAN_WEB_FQDN`, `QR_LAN_IAM_FQDN` | Hai tên DNS khác nhau do đơn vị quản lý. Không nhập URL, port hoặc đường dẫn. Cả máy cấp QR và điện thoại mở đúng Web FQDN. |
| `QR_LAN_BIND_IPV4`, `QR_LAN_CLIENT_CIDR` | IPv4 riêng ổn định trên card thử nghiệm của laptop và CIDR LAN được phê duyệt. Thiết kế này dùng IPv4, không bind wildcard hay IPv6. Chọn dải nhỏ nhất đủ cho các máy thử. |
| `QR_LAN_PROXY_PEER` | Một địa chỉ nguồn thực tế mà Keycloak thấy sau Docker Desktop NAT. Cần đo trên deployment thử trước khi mở ingress. Kiểm riêng Caddy vẫn thấy IP nguồn của điện thoại để ACL có hiệu lực. |
| `QR_LAN_RUNTIME_ROOT` | Đường dẫn Windows tuyệt đối dùng dấu `/` đến cây mới `.local/qr-lan` trong bản Copy. Dùng `web/` cho **duy nhất** artifact public, `backend/` cho SQLite và staff, `tls/` cho vật liệu TLS. Manifest, backup, giá trị private nằm ngoài web root. Kiểm ACL, junction, symlink và đường dẫn thực trước khi ghi. |
| `QR_LAN_BOOTSTRAP_USER`, `QR_LAN_BOOTSTRAP_PASSWORD` | Danh tính quản trị bootstrap tạm của **instance LAN**. Khởi động lần đầu và xử lý vòng đời tài khoản này cần phê duyệt IAM riêng. |
| `QR_LAN_IAM_PG_BOOTSTRAP_PASSWORD`, `QR_LAN_AUDIT_PG_BOOTSTRAP_PASSWORD` | Bí mật bootstrap riêng của hai PostgreSQL. Chỉ cấp cho container DB tương ứng. |
| `QR_LAN_IAM_DB_PASSWORD`, `QR_LAN_AUDIT_DB_PASSWORD` | Bí mật của hai role ứng dụng LAN. Sau khi duyệt, khởi tạo hai DB trước, provision role ứng dụng với quyền DDL/DML cần cho schema của chính dịch vụ, không có SUPERUSER, CREATEDB hoặc CREATEROLE. Sau đó mới cho Keycloak/Audit khởi động. `pg_isready` chỉ xác nhận DB nhận kết nối. |
| `QR_LAN_AUDIT_TOKEN`, `QR_LAN_CONTROL_SECRET` | Bearer cho Audit LAN dài ít nhất 40 ký tự theo mã dịch vụ, và secret của service client `qr-lan-control`. Dùng đúng cặp consumer nội bộ, không đặt trong Web, mã nguồn hoặc lịch sử lệnh. |

Khi được duyệt, cần một bước kết xuất riêng đọc đầu vào công khai và nguồn secret theo đúng consumer. Render từng giá trị JSON dưới dạng chuỗi JSON hợp lệ, kiểm lại schema và từ chối placeholder còn sót. Web chỉ nhận các biến `VITE_` đã liệt kê. Trong template Compose, mật khẩu được truyền qua env của dịch vụ, người có quyền Docker có thể đọc được; giới hạn quyền Engine và tránh in Compose đã nội suy hoặc container inspect vào báo cáo.

## DNS và TLS

1. **Windows.** Chốt interface và VLAN cùng chủ quản mạng. Đề xuất DNS nội bộ trả về cùng IPv4 LAN cho cả hai FQDN, không có DNS public trỏ tới laptop, NAT WAN, UPnP hoặc tunnel. Trước triển khai cần kiểm TCP 443/33001/38080/38090 còn trống, DNS/split DNS, Wi-Fi client isolation và giới hạn ingress Windows chỉ tới IP/card/CIDR đã duyệt. Chặn kết nối từ mạng khách, Internet và các giao diện khác. Nếu thay Wi-Fi hoặc DHCP đổi IP, dừng thử cho đến khi DNS, bind và ACL được xác minh lại.
2. **TLS ngoài.** Một chứng chỉ edge có SAN cho hai FQDN, chain đủ intermediate, còn hạn, private key chỉ Caddy đọc. Đường dẫn mẫu dưới runtime root là `tls/edge-chain.pem` và `tls/edge-key.pem`. Dùng PKI doanh nghiệp được tin cậy hoặc CA công cộng cho miền do đơn vị sở hữu qua xác minh DNS. Không cần công khai cổng để xác minh bằng DNS.
3. **TLS nội bộ cho IAM.** Tách certificate/key của Keycloak khỏi edge và khỏi signing keys của realm. `tls/iam-loopback-chain.pem` cần IP SAN **127.0.0.1** cho upstream trên Windows, `tls/iam-loopback-key.pem` chỉ cấp cho Keycloak qua mount chỉ đọc. `tls/iam-loopback-ca.pem` là CA công khai để Caddy/Node xác minh TLS. Hai điện thoại chỉ cần tin chuỗi edge. Xác minh cả trường hợp hostname hoặc chain sai phải thất bại.
4. **Android Chrome.** Kiểm DNS thật trên Wi-Fi đã duyệt, kể cả cấu hình Private DNS. Nếu dùng CA nội bộ, phân phối CA công khai qua chính sách thiết bị được phê duyệt. Kiểm tra bằng Chrome thường cả hai HTTPS origin và `window.isSecureContext`. Cơ chế tin CA trong ứng dụng nhúng có thể khác Chrome.
5. **iPhone Safari.** Kiểm DNS Wi-Fi và chain ở cả hai hostname trong Safari thường. Nếu cài CA riêng thủ công, kiểm trạng thái tin cậy SSL trong Certificate Trust Settings theo chính sách thiết bị. Thử Camera mở đúng Safari, đăng nhập trong cùng tab. Không chấp nhận cảnh báo TLS để tiếp tục. [Hướng dẫn Apple](https://support.apple.com/en-us/102390)

## Điểm chặn của ứng dụng

Từ 6B.2E.2C, Copy-Dev giữ lệnh cũ. Hai entry LAN yêu cầu `ZT_APP_PROFILE=qr-lan` trong tiến trình và đọc file cố định từ `.local/qr-lan` trong bản Copy. Dùng `web-unified.env` đúng năm khóa trong mẫu Web và `backend.env` đúng các khóa trong mẫu Backend. Mỗi khóa xuất hiện trên một dòng. Giá trị phải được kết xuất đầy đủ từ đầu vào đã duyệt. `VITE_API_URL=` phải có mặt. Biến kế thừa cùng tên phải khớp. `IAM_BACKEND_ENV` trỏ một tệp khác sẽ bị từ chối.

Manifest công khai `manifest.json` cần các trường `profile` (`qr-lan`), `project` (`zt-qr-lan`), `realm` (`company-iam-qr-lan`), `runtimeRoot` (đường dẫn tuyệt đối), `deploymentId` và `auditInstance` (hai UUID cấp cho deployment và nguồn audit), `webOrigin`, `publicIssuer`, `redirectUri`. Trường cuối phải bằng `webOrigin + "/"`. Lưu manifest và env bên ngoài web root với ACL đã duyệt. Trong SQLite LAN đã được provision, bảng `qr_lan_identity` có đúng một hàng `project,realm,deployment_id,issuer` khớp manifest và `audit_meta.instance` khớp `auditInstance`. Staff local tổng hợp dùng UUID IAM LAN thật. Vị trí `backend/staff.json` được dành để phát hiện seed ngoài dự kiến và marker phục hồi, file seed phải vắng mặt. Profile không cài schema hoặc tạo marker.

Sau **phê duyệt triển khai riêng**, build Web bằng script `build:qr-lan` của package `web-unified`. Nếu checkout chỉ có toolchain đã khóa ở `web-a/node_modules`, gọi từ gốc `node web-a/node_modules/vite/bin/vite.js build --config web-unified/vite.qr-lan.config.mjs`. Đối chiếu `qr-lan-build.json` trong output với manifest đã duyệt trước khi phát hành artifact. Với Backend, launcher đặt `NODE_EXTRA_CA_CERTS` đến đúng `tls/iam-loopback-ca.pem` của LAN trước khi mở Node. Dùng một CA bổ sung duy nhất cho tiến trình. `node backend/start-qr-lan.js --check-bootstrap` kiểm SQLite và gọi IAM LAN để đối soát, cần duyệt truy cập IAM trước khi chạy. Entry chạy dịch vụ là `node backend/start-qr-lan.js`. Ghi nhận revision Caddy, digest image và nguồn build Audit trước nghiệm thu.

Các lệnh sau chỉ chạy fixture cục bộ, không cần manifest vận hành, Keycloak, CA riêng hoặc Docker.

~~~powershell
python -I -B scripts/test_copy_dev_source.py --suite qr-lan-startup
python -I -B scripts/test_profile_upgrade.py --unit-only
python -I -B scripts/test_profile_upgrade.py --build-only
python -I -B scripts/test_profile_upgrade.py --qr-lan-build-only
~~~

Public issuer dự kiến là `https://${QR_LAN_IAM_FQDN}/realms/company-iam-qr-lan` dù Admin API/JWKS có thể đi qua transport TLS loopback. Proxy giữ Host/Proto đúng và chỉ tin peer đã xác minh. Client public `employee-portal`, audience `employee-api`, redirect và post-logout đúng root Web, PKCE S256, JWT RS256. CORS cho đúng một origin. API base của Web là chuỗi rỗng vì helper ghép sẵn `/api/…`. IAM quản lý cookie SSO, Backend kiểm bearer, owner và phiên. [Keycloak TLS](https://www.keycloak.org/server/enabletls) · [Keycloak reverse proxy](https://www.keycloak.org/server/reverseproxy)

LDAP federation và sync mặc định tắt ở LAN. Staff tổng hợp phải khớp UUID được **IAM LAN** cấp sau khi provision. Không import export có user, dùng chung signing keys, dùng lại credential, volume, staff ID hoặc binding `(issuer, subject)` của Copy-Dev/Federation Lab. `identity.contract.json` không tự provision client, audience mapper, role hoặc user.

## Checklist triển khai

**Điểm chấm công cho đợt thử 6B.2E.2E.** Sau phê duyệt riêng, người vận hành cung cấp `backend/attendance-site.json` dưới runtime root QR-LAN, ngoài web root. Tệp JSON có đúng ba số hữu hạn: `latitude` (−90 đến 90), `longitude` (−180 đến 180), và `uncertainty` (sai số điểm chuẩn theo mét, từ 0 đến 10). Dùng điểm khảo sát đã duyệt. Backend kiểm đường dẫn, đọc lại cấu hình trước lần ghi đầu tiên và giữ chính sách cố định trong vòng đời tiến trình. Đổi điểm chuẩn cần kiểm tra và khởi động lại có kiểm soát. Điện thoại chỉ cần hai FQDN công khai nội bộ.

Schema riêng của LAN bổ sung bảng challenge tạm `attendance_proofs`. Khi chuẩn bị **SQLite thử mới** sau phê duyệt, bộ provision phải gọi `installSchema(db)` trong [module bằng chứng chấm công](../../backend/attendance-proof.js) trong transaction sau schema Device Registry/credentials. Entry khởi động chỉ kiểm tra schema trên database đã có. Thiếu bảng, sai schema hoặc thiếu điểm chấm sẽ dừng bootstrap. Chưa duyệt cập nhật database đang vận hành. Trước khi thử điện thoại, kiểm riêng CORS, callback HTTPS và lệnh chấm trực tiếp thiếu chữ ký phải bị từ chối.

Trên QR-LAN, `POST /api/attendance/challenge` nhận `action`, `credentialId` và mẫu `location` tùy chọn. Body check-in/out chỉ nhận `challenge` và `signature`. HTTP 202 với `outcome=MANUAL_REVIEW` có nghĩa đã nhận lượt ký để đối soát, chưa ghi giờ công. Chủ sở hữu xem mã gần nhất trong ngày tại trang chấm công; người có quyền audit tra request ID. Mọi điều chỉnh giờ công đi qua luồng đơn điều chỉnh và xét duyệt hiện có. Dùng tài khoản tổng hợp. Trước thử thực địa cần chốt thời hạn lưu audit và quy trình rà soát khi GPS không đủ bằng chứng.

- [ ] Phê duyệt người phụ trách, VLAN/CIDR, DNS/SAN, trust, runtime root, port, backup và rollback. Thu baseline chỉ đọc Copy-Dev và xác minh seal Federation Lab trước thao tác.
- [ ] Đối chiếu resolved project/network/volume, bind mount chỉ đọc cho IAM TLS, đường dẫn thật và app build. Không dùng `-p`, override, external volume hoặc env để chuyển sang project khác. Không lấy dữ liệu vận hành làm fixture.
- [ ] Sau phê duyệt riêng, cung cấp TLS/secret từ nguồn được kiểm soát, xác minh file và quyền đọc tối thiểu. Chốt revision Caddy được duyệt và native validation cấu hình đã render trước khi cho phép listener. Dùng DNS và TLS mặc định trên Windows và cả hai điện thoại.
- [ ] Chỉ sau khi duyệt provisioning, chuẩn bị schema/manifest và danh tính tổng hợp LAN, kiểm tài khoản bốn role và ít nhất hai owner. Keycloak bootstrap và Audit Service có thể ghi ngay lần khởi động đầu, Audit Service tự chạy schema SQL. Kiểm backup đọc được và chạy rehearsal phục hồi trên bản sao.
- [ ] Giữ ingress đóng tới khi Backend LAN qua bootstrap/health, session, CORS và audit; discovery/JWKS đúng realm, issuer, hostname và audience. Đối chiếu frontend/profile đúng origin, proxy từ chối host, path quản trị và nguồn ngoài CIDR. Không chia sẻ log chứa query, header xác thực, body, QR hoặc private key.

Kiểm tra tĩnh dưới đây chỉ đọc file trong checkout, không cần Docker Engine hay credentials.

~~~powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
python -I -B deploy/qr-lan/check_static.py
python -I -B deploy/qr-lan/test_static.py
docker compose --env-file deploy/qr-lan/inputs.env.example -f deploy/qr-lan/compose.yml config --no-interpolate --no-env-resolution --no-path-resolution --quiet
~~~

Khi có dữ liệu công khai đã duyệt, checker còn nhận `--public-inputs <duong-dan-json>`. JSON chỉ gồm sáu biến trong ba dòng đầu của bảng đầu vào và runtime root, cụ thể là WEB_FQDN, IAM_FQDN, BIND_IPV4, CLIENT_CIDR, PROXY_PEER, RUNTIME_ROOT với tiền tố `QR_LAN_`. Checker không đọc secret và không xác định được quyền sở hữu DNS, CIDR hay trạng thái firewall. [Docker Compose config](https://docs.docker.com/reference/cli/docker/compose/config/)

## Nghiệm thu

- [ ] Windows, Android Chrome và iPhone Safari phân giải đúng hai tên, tin TLS, chấp nhận discovery, login/logout Code + PKCE về đúng Web origin. Thử ngoài VLAN phải bị từ chối.
- [ ] Owner tạo PENDING, phát QR opaque 32 byte và quét trong cùng tab. Reference ở fragment được gỡ trước login. Kiểm 180 giây, cấp lại, single-use, sai owner, đổi phiên, replay và challenge tối đa 60 giây.
- [ ] Cả hai máy thật lưu được private CryptoKey P-256 non-extractable trong IndexedDB. Đóng/mở lại, chứng minh khóa bằng chữ ký của nonce thử. Kiểm LINKED, thu hồi credential về PENDING, thu hồi thiết bị sang REVOKED, giữ owner-only cho cả bốn role. IP, GPS, MAC không làm căn cứ Device Trust.
- [ ] Đối chiếu audit LAN, giao dịch không rõ khi mất phản hồi và baseline Copy-Dev sau thử. Trên Windows ngoài sandbox, Device Web của revision 2E đã đạt 8/8 (6 UI và 2 browser mô phỏng). Hai điện thoại vật lý cần biên bản riêng.

## Rollback

Nếu mới cấp hạ tầng, rút riêng vhost/rule/DNS LAN đã lưu baseline. Nếu đã có giao dịch, ngừng cấp QR, đóng ingress, giữ DB, volumes và audit, đối soát trạng thái trước khi thu hồi credential/thiết bị **thử** theo đúng owner. Dừng riêng stack LAN khi được duyệt, thu hồi trust CA chỉ dành cho thử nghiệm, kiểm lại Copy-Dev và seal Federation Lab. Phục hồi dữ liệu cần backup nhất quán, kiểm manifest/hash, rehearsal trên bản sao và phê duyệt riêng.

## GO/NO-GO

Hai build và bốn ca browser fixture của revision 2E đã PASS trên Windows ngoài sandbox. GO cho kiểm kê trước triển khai. NO-GO cho mở LAN khi chưa có phê duyệt và bằng chứng tại chỗ về mount/DB, DNS, TLS, Caddy, firewall, IAM và audit. [Các bước PowerShell, nghiệm thu hai điện thoại và rollback 2F](../../docs/KET_QUA_6B_2E_2F_NGHIEM_THU_HTTPS_LAN.md)

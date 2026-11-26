# 6B.2E.2A — Kết quả chuẩn bị HTTPS LAN

**PASS ở mức cấu hình mẫu và kiểm tra tĩnh. NO-GO cho triển khai hoặc nghiệm thu điện thoại thật.** Bộ mẫu dành cho laptop Windows trong Wi-Fi thử nghiệm, giữ nguyên cấu hình và dữ liệu Copy-Dev. [Runbook](../deploy/qr-lan/README.md) · [Thiết kế 6B.2E.1](KE_HOACH_6B_2E_HTTPS_LAN.md)

## Tệp và kiến trúc

| Tệp mới trong `deploy/qr-lan/` | Nội dung |
|---|---|
| [compose.yml](../deploy/qr-lan/compose.yml) | Project `zt-qr-lan`, Keycloak 26.8.0, PostgreSQL IAM, PostgreSQL Audit, Audit Service. PostgreSQL không publish cổng. Keycloak TLS và Audit chỉ publish loopback ở 38080/38090. Hai DB có volume, mạng, credential bootstrap riêng. |
| [proxy.json](../deploy/qr-lan/proxy.json) | Cấu hình JSON cho Caddy chạy trên Windows. Hai vhost dùng TCP 443 trên IPv4 LAN đã duyệt. Kiểm Host/SNI và CIDR nguồn, từ chối route còn lại. Web phục vụ bundle và chuyển `/api/*` đến loopback 33001. IAM có allowlist đường dẫn, upstream TLS xác minh IP SAN và CA riêng. |
| [identity.contract.json](../deploy/qr-lan/identity.contract.json) | Realm đề xuất `company-iam-qr-lan`, client public, PKCE S256, issuer HTTPS, redirect/post-logout chính xác và audience `employee-api`. Giữ owner/session, QR 32 byte dùng một lần, TTL 180 giây, challenge tối đa 60 giây và private CryptoKey P-256 non-extractable. LINKED không tự cấp TRUSTED. |
| [inputs.env.example](../deploy/qr-lan/inputs.env.example) | Danh mục 14 đầu vào để trống. Không tự tạo thông tin xác thực. |
| [web-unified.env.example](../deploy/qr-lan/web-unified.env.example), [backend.env.example](../deploy/qr-lan/backend.env.example) | Cấu hình cho hai profile ứng dụng tương lai. API cùng origin với Web. Backend tách issuer công khai, transport TLS nội bộ, SQLite, staff, Audit và service client. |
| [check_static.py](../deploy/qr-lan/check_static.py), [test_static.py](../deploy/qr-lan/test_static.py) | Checker Python chuẩn chỉ đọc template và khai báo cổng. Kiểm thử sửa bản sao trong bộ nhớ để chứng minh các trường hợp sai bị từ chối. |
| [README.md](../deploy/qr-lan/README.md) | Hướng dẫn DNS/TLS Windows, Android, iPhone, đầu vào cần duyệt, trình tự triển khai, kiểm thử, rollback và điểm dừng. |

Hai thay đổi tài liệu còn lại là báo cáo này và **một phần nối cuối** [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md). Phạm vi ghi gồm 9 tệp mới trong bộ mẫu, 1 báo cáo mới và 1 checkpoint bổ sung.

## Giá trị cần người vận hành cung cấp

- Hai FQDN, IPv4 Wi-Fi của laptop, CIDR được phép, IP nguồn proxy thực tế mà Keycloak nhìn thấy, cùng runtime root tuyệt đối dành riêng cho `.local/qr-lan`. Chỉ 443 trên interface LAN đã duyệt dự kiến nhận kết nối từ điện thoại.
- Danh tính và mật khẩu bootstrap Keycloak, hai mật khẩu quản trị PostgreSQL, hai mật khẩu role ứng dụng DB, bearer Audit và secret của service client. Mỗi giá trị có consumer xác định trong runbook. Compose truyền một số secret qua env của container, nên quyền Docker Engine thuộc ranh giới tin cậy.
- Chứng chỉ/chain và private key cho hai FQDN ở edge, chứng chỉ/chain và key riêng cho IAM loopback, CA công khai để Backend và proxy xác minh IAM. Tất cả đường dẫn vật liệu TLS nằm dưới placeholder runtime root. Việc cấp/cài/chấp thuận trust cần phê duyệt riêng.

## Bằng chứng kiểm tra

| Mục | Kết quả | Phạm vi |
|---|---|---|
| 1. Cú pháp | PASS tĩnh | Parse Compose theo cú pháp JSON hợp lệ của YAML, contract và proxy bằng JSON parser có phát hiện khóa trùng; parse ba env template và AST hai file Python. Docker Compose CLI 5.6.0 chấp nhận schema bằng `config --quiet`. Native validation bằng Caddy **NOT VERIFIED** vì không có executable trong PATH và chưa có cert. |
| 2. Biến bắt buộc | PASS | Checker đối chiếu danh mục 14 biến và vị trí tham chiếu. Compose chấp nhận nội suy sentinel tổng hợp chỉ trong tiến trình thử và trả exit 1 đúng dự kiến khi thiếu giá trị bắt buộc. |
| 3. Bí mật | PASS trong mẫu | Ô đầu vào trống. Các trường password/token/secret ở consumer trỏ đến biến bắt buộc hoặc placeholder. Hai mật khẩu quản trị PG tách khỏi credential ứng dụng. Không tạo key/CA, realm export hay DB thử. |
| 4. Cách ly | PASS tĩnh | Project, network, volume, bind mount, SQLite/staff, JDBC, Audit DB và issuer đều dành riêng cho LAN. Không có volume/network external, import realm hoặc LDAP service trong mẫu. Định danh runtime và quyền truy cập thực tế chưa kiểm. |
| 5. Cổng | PASS theo khai báo | 443, 33001, 38080, 38090 khác nhau và không giao các cổng đối chiếu trong repo, gồm Copy-Dev và Federation Lab. Tình trạng cổng trên laptop tại thời điểm triển khai **NOT VERIFIED**. |
| 6–8. Origin, OIDC và TLS | PASS tĩnh | Allowlist Web origin đơn, callback HTTPS chính xác, public issuer nhất quán, chữ ký RS256, PKCE S256. Keycloak tắt HTTP và có TLS riêng. Proxy xác minh TLS đến IAM, không có wildcard CORS hoặc tùy chọn bỏ kiểm TLS. Discovery, token, login và ingress thật **NOT VERIFIED**. |
| 9. Phạm vi | PASS | Dấu vân tay 392 tệp ngoài phạm vi theo tập đối chiếu, gồm mã ứng dụng, cấu hình đang bảo vệ, seal và Git index, cùng trạng thái Git ngoài phạm vi khớp baseline. Kiểm tra riêng phần nội dung cũ của PROJECT_CONTEXT theo byte. |
| 10. Hướng dẫn | PASS về nội dung | Runbook có đầu vào, DNS/TLS, điểm chặn ứng dụng, checklist, nghiệm thu, rollback, GO/NO-GO. Rollback chưa diễn tập. |

**17/17 unit test tĩnh PASS, 0 FAIL, 0 SKIP.** Có các ca thiếu biến, lẫn secret, external volume/network, trùng cổng, bind công khai, wildcard CORS/redirect, issuer lệch, bỏ xác minh TLS, route thiếu CIDR, mở Admin API, fallback cho phép và tự nâng TRUSTED. Ba phép Compose CLI (schema, thiếu biến, nội suy tổng hợp) đạt kỳ vọng. Đây là kiểm tra cấu hình. Kết quả Windows Device Web 7/7 từ 6B.2E.1 vẫn là browser fixture.

## Rủi ro còn lại và điều kiện quyết định

**GO để người vận hành rà soát 6B.2E.2B** khi chấp thuận topology, FQDN/CIDR, CA, quyền quản trị, cách cấp secret, vùng lưu trữ và kế hoạch khôi phục. Caddy phải được kiểm bằng binary/version được duyệt sau khi có bản render và vật liệu TLS. Cần xác minh hành vi NAT của Docker Desktop, SAN/chain trên ba nền tảng, quyền các role DB và khả năng phục hồi backup LAN.

**NO-GO cho startup.** Web và Backend hiện ghim Copy-Dev, nên cần phê duyệt riêng triển khai profile LAN có guard tương đương. Chỉ sau khi có profile, baseline Copy-Dev, kiểm đích ghi, cert/DNS/ingress hợp lệ và phê duyệt provisioning mới được xem xét chạy stack, cấp IAM thử và nghiệm thu trên máy thật. Dừng tại 6B.2E.2A.

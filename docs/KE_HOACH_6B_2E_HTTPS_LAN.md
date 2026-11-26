# 6B.2E.1 — Kế hoạch HTTPS LAN cho QR Enrollment

**Đề xuất giữ nguyên Copy-Dev và dành một deployment, một Keycloak và hai tên DNS riêng cho nghiệm thu.** Máy cấp QR và điện thoại dùng cùng origin Web HTTPS. Chỉ reverse proxy của deployment mới nhận kết nối từ mạng thử nghiệm. Thiết kế hoàn tất ngày 22/11/2026. Hạ tầng LAN và nghiệm thu máy thật đang chờ phê duyệt.

## 1. Hiện trạng có bằng chứng

| Thành phần | Kết quả kiểm tra |
|---|---|
| Docker | Template và artifact Compose cùng khai báo project `zt-copy-dev`. Keycloak 26.8.0 publish `127.0.0.1:18080 → 8080`, Audit publish `127.0.0.1:18090 → 8090`. Hai PostgreSQL và LDAP không publish cổng host. Ba mạng là `iam-network`, `audit-network`, `audit-api`. Web và Backend chạy ngoài năm container này. Federation Lab có phạm vi cổng riêng 23001, 25175, 28080, 28090. |
| Unified và OIDC | Vite bind `127.0.0.1:15175`. Build ấn định IAM `http://localhost:18080`, API `http://localhost:13001`, realm `company-iam-copy-dev` và client `employee-portal`. Cả `src/keycloak.js` và `src/main.jsx` đều kiểm tra cấu hình IAM. Client public trong artifact khớp contract về callback/post-logout `http://localhost:15175/`, web origin `http://localhost:15175` và PKCE S256. |
| Backend và issuer | Backend bind loopback, cổng Copy-Dev 13001. Public issuer là `http://localhost:18080/realms/company-iam-copy-dev`. Backend dùng transport `http://127.0.0.1:18080/realms/company-iam-copy-dev` cho Admin API/JWKS. Các giá trị port, origin, hai issuer trong env đã chuẩn bị khớp cấu hình nguồn. Guard còn ghim audience `employee-api`, manifest và đường dẫn SQLite/staff. Startup có thể xử lý action dang dở và giao audit, nên trỏ nhầm DB có thể gây ghi ngay khi khởi động. |
| CORS, cookie và phiên | Express từ chối Origin ngoài allowlist bằng 403, phản chiếu origin được phép, thêm `Vary: Origin` và cho preflight dùng `Authorization,Content-Type`. API nhận Bearer JWT, kiểm RS256, issuer, audience tương ứng `azp`, expiry, subject, phiên `sid`, trạng thái tài khoản và RBAC. Cookie SSO do Keycloak quản lý. SPA dùng adapter với `check-sso`, `checkLoginIframe:false` và refresh qua adapter. Tham chiếu QR ở sessionStorage của tab và private key ở IndexedDB của origin Web. |
| Runtime | Snapshot `netstat` trong sandbox không thấy listener ở 443, các cổng Copy-Dev/Federation Lab trên hoặc các cổng LAN ứng viên 33001/38080/38090. Truy vấn Docker Engine chỉ đọc theo nhãn Copy-Dev không lấy được trạng thái. Cần xác minh listener, health và xung đột cổng trên host đích ngay trước triển khai. |

[Compose](../docker-compose.copy-dev.yml) · [Hợp đồng IAM](../deploy/copy-dev/identity.contract.json) · [Cấu hình Vite](../web-unified/vite.config.mjs) · [Guard origin](../backend/unified-origin.js) · [Startup](../backend/server.js) · [CORS và xác thực API](../backend/app.js) · [Kiểm JWT và phiên](../backend/auth.js)

**Luồng hiện có.** Owner đăng ký thiết bị PENDING rồi gọi `POST /api/me/devices/:id/enrollments`. Backend sinh tham chiếu ngẫu nhiên 32 byte, chỉ lưu hash, hết hạn sau 180 giây và cấp lại sẽ hủy QR cũ. Web tạo QR cục bộ dạng `https://<web>/enroll#r=<tham-chiếu>` khi origin HTTPS được khai báo trùng origin đang mở và IAM/API hợp lệ. Khi quét, Web dùng `replaceState` gỡ fragment trước khi khởi tạo OIDC, giữ tham chiếu tạm trong cùng tab và quay về `#/work/enroll`. Backend quyết định hạn thực kể cả khi điện thoại vừa bắt đầu đếm ngược. [Luồng Web](../web-unified/src/device-enrollment.mjs) · [Điểm vào](../web-unified/src/main.jsx) · [Callback](../shared/auth.jsx)

Điện thoại gọi ba POST dưới `/api/me/device-enrollments/` gồm `inspect`, `challenge`, `complete`. Sau khi người dùng xác nhận, Web Crypto sinh ECDSA P-256, lưu private CryptoKey non-extractable vào IndexedDB, chờ commit, đọc lại để ký và chỉ xuất public JWK. Challenge có hạn tối đa 60 giây và không vượt hạn QR. Backend kiểm chủ từ `req.staff.id`, thiết bị, version, khóa, phiên và chữ ký. Giao dịch hoàn tất cập nhật credential và audit. LINKED phản ánh credential còn hiệu lực. Thu hồi khóa đưa thiết bị về PENDING. Thu hồi thiết bị đưa về REVOKED và hủy bằng chứng đang mở. [API](../backend/device-api.js) · [Enrollment](../backend/device-enrollments.js) · [Kho khóa](../web-unified/src/device-key-store.mjs)

**Bằng chứng Windows mới do người vận hành xác nhận.** Production build Unified PASS, Unified Browser PASS, React Device UI 5/5 PASS. Pixel 7 Chromium và iPhone 13 WebKit mô phỏng đều PASS. **Device Web 7/7** đã bao gồm 5 + 2 ca này. Kết quả BLOCKED của 6B.2D vẫn là lịch sử riêng của sandbox. Fixture di động có chặn request và cung cấp dữ liệu tổng hợp. Camera, DNS/TLS, OIDC thực và lưu khóa trên điện thoại vật lý còn **NOT VERIFIED**. Đợt này chỉ kiểm tra tĩnh và quan sát chỉ đọc. [Fixture di động](../tests/device-mobile-browser.cjs) · [6B.2B](KET_QUA_6B_2B_QR_WEB_UNIFIED.md) · [6B.2C](KHAO_SAT_6B_2C_HTTPS_LAN_VA_NGHIEM_THU_QR.md) · [6B.2D](KET_QUA_6B_2D_WINDOWS_BUILD_BROWSER.md)

## 2. Kiến trúc HTTPS LAN

Ưu tiên một máy hoặc VM có IP riêng trên VLAN thử nghiệm. Hai FQDN minh họa dưới đây cần thay bằng tên thuộc miền đơn vị quản lý. Proxy và Express chạy trên cùng host để upstream loopback trỏ đúng Backend. Các cổng nội bộ là đề xuất, chưa được giữ chỗ.

| Đường đi | Thiết kế |
|---|---|
| Windows, Android, iPhone → `https://web.qr.example.org` | DNS LAN trỏ tới IP riêng của proxy, TCP 443. Vhost phục vụ bản build Unified. `/` và `/enroll` trả app shell. `/api/…` chuyển nguyên đường dẫn tới Express, ví dụ `127.0.0.1:33001`. Quy tắc API chạy trước SPA fallback để lỗi API không thành HTML 200. |
| Trình duyệt → `https://iam.qr.example.org` | Vhost IAM riêng trên cùng IP và cổng. Keycloak có hostname HTTPS cố định, upstream ví dụ `127.0.0.1:38080`. Chỉ mở discovery, OIDC, login-actions và tài nguyên login cần thiết của realm LAN. Chặn Admin API, quản trị, metrics và realm ngoài phạm vi ở ingress. |
| Backend → IAM/Audit | Admin API và JWKS đi qua transport nội bộ ghim đúng instance/realm. JWT được kiểm bằng **public issuer HTTPS**. Audit LAN có thể publish loopback 38090. IAM PostgreSQL, Audit PostgreSQL và LDAP fixture nếu cần chỉ dùng mạng nội bộ riêng. |

**Lý do tách Keycloak.** Proxy đứng trước Copy-Dev vẫn để bundle và discovery trỏ tới localhost của từng điện thoại. Thêm redirect URI cũng không giải quyết được issuer. Nếu thay hostname hiện tại, token, phiên và tra cứu LDAP có thể mất hiệu lực. Khóa tra binding là `(issuer, subject)`, có kiểm provider và nguồn LDAP. Fixture 6B.2C đổi riêng issuer làm resolver nhìn thấy 0/4 liên kết active dù cả 4 bản ghi còn nguyên. Deployment mới tránh phải di chuyển hoặc chấp nhận đồng thời hai issuer. [Resolver](../backend/identity-bindings.js) · [OIDC Discovery](https://openid.net/specs/openid-connect-discovery-1_0.html#ProviderConfigurationValidation)

**DNS, TLS và biên mạng.** Cả hai FQDN phải phân giải tới IP riêng qua DNS mà ba máy thực sự dùng. Ưu tiên IP ổn định hoặc DHCP reservation. Chứng chỉ có SAN khớp tên, đủ intermediate, còn hạn và được tin cậy trên cả hai điện thoại. Dùng CA doanh nghiệp đã quản lý trust hoặc CA công cộng cấp cho miền sở hữu qua xác minh DNS, không cần publish dịch vụ lên Internet. Với CA nội bộ, chỉ phân phối chứng chỉ CA công khai theo chính sách thiết bị. Kiểm TLS mặc định trên cả hai hostname trong Chrome và Safari. [Trust CA trên iPhone](https://support.apple.com/en-us/102390)

Chỉ cho subnet thử nghiệm vào interface LAN đã duyệt trên 443, áp dụng cả IPv4 và IPv6. Không có port forwarding WAN hay tunnel công cộng. Proxy kiểm danh sách Host/SNI, ghi đè header chuyển tiếp từ client và gửi đúng scheme HTTPS. Keycloak chỉ tin header từ địa chỉ proxy đã xác minh. Express hiện dùng `trust proxy = loopback`, cần giữ upstream trong ranh giới host tin cậy. IP và header forwarded không tham gia chứng minh chủ thiết bị. [Hostname Keycloak](https://www.keycloak.org/server/hostname) · [Reverse proxy Keycloak](https://www.keycloak.org/server/reverseproxy)

## 3. Cấu hình cần tạo mới và phạm vi bảo vệ

Tên file dự kiến để rà soát riêng ở đợt sau gồm `deploy/qr-lan/compose.yml`, `identity.contract.json`, `web-unified.env.example`, `backend.env.example` và cấu hình hai virtual host trong cùng thư mục. Tách artifact đã build, DB, thông tin xác thực và backup vào vùng runtime/private đã duyệt cho LAN. Các file mẫu chỉ chứa tên biến và giá trị công khai.

| Hạng mục tương lai | Hợp đồng cần duyệt |
|---|---|
| Deployment | Project đề xuất `zt-qr-lan`, realm `company-iam-qr-lan`, manifest, thư mục mẫu và private/runtime/backup riêng. Kiểm tra Docker network, volumes, bind mounts, ports và tên DB không giao với Copy-Dev hoặc Federation Lab. Chặn startup nếu sai target hay đích Audit. |
| IAM LAN | Public client có thể dùng cùng tên logic `employee-portal`, audience `employee-api` trong realm mới. Issuer ví dụ `https://iam.qr.example.org/realms/company-iam-qr-lan`. Redirect và post-logout chính xác `https://web.qr.example.org/`, web origin `https://web.qr.example.org`. Chỉ Code + PKCE S256. Service account và khóa ký riêng, quyền tối thiểu. Giữ chính sách MFA được duyệt. |
| Web LAN | Profile build có contract riêng, cache/output riêng. `VITE_DEVICE_ENROLLMENT_ORIGIN` là origin Web LAN ở cả máy cấp và máy quét. API base dùng chuỗi rỗng vì helper đã ghép đường dẫn bắt đầu bằng `/api/`. Cần thay đổi hẹp, được duyệt riêng để Vite và cả hai guard Web nhận profile LAN đã xác minh và giữ kiểm tra hiện hành của Copy-Dev. [Guard Web](../web-unified/src/keycloak.js) · [API client](../shared/api.mjs) |
| Backend LAN | Allowlist đúng một origin Web, public issuer, transport và audience LAN. Profile riêng cho SQLite, staff, manifest, collector, audit outbox và upstream. Chỉ đặt env chưa đủ vì startup ghim đường dẫn `.local/copy-dev`. Chuẩn bị schema QR trên DB tổng hợp và đối chiếu đích ghi trước lần khởi động đầu. [Guard SQLite](../backend/copy-dev-startup.js) |
| Dữ liệu | IAM credentials, signing keys và UUID do IAM LAN cấp. Hồ sơ staff dựa trên danh tính LAN đã xác minh. Dùng SQLite và hai PostgreSQL mới, đủ bốn vai trò và ít nhất hai owner riêng. Có thể nghiệm thu QR bằng tài khoản local. Nếu cần kiểm LDAP, duyệt LDAP fixture, provider, entryUUID và bằng chứng binding LAN riêng. |
| Proxy/vận hành | Hồ sơ DNS/ingress, hai vhost, cert/chain, kế hoạch gia hạn và backup riêng. Web enrollment và API nhạy cảm dùng `no-store`, giữ `no-referrer`. Lọc Authorization, Cookie, query callback, body và nội dung QR khỏi log, analytics, HAR và cache. |

**Giữ nguyên** dự án gốc, Compose và các file env hiện tại, issuer/hostname/realm/client/redirect của Copy-Dev, LDAP, MFA, binding, SQLite, thiết bị, PostgreSQL, audit, volumes và toàn bộ Federation Lab gồm `.local/federation-lab/seal.json`. Không sao chép realm export có user/secret, credential, DB, staff, key hoặc dữ liệu binding sang LAN. Script `configure_network.py` tạo chứng chỉ và ghi vào env hệ cũ. Gateway cũ phục vụ `/a/`, `/b/` với upstream mặc định 3001/8080. Cả hai chỉ là tài liệu tham khảo cho thiết kế này. [Script mạng](../scripts/configure_network.py) · [Gateway cũ](../network/gateway.js)

## 4. Rủi ro và điểm dừng

| Rủi ro | Cách phát hiện và xử lý |
|---|---|
| Issuer, redirect, cookie hoặc session mismatch | Kiểm discovery, authorization/token/logout endpoints, issuer của verifier, callback từ root, deep link và QR. Dùng chuyển hướng cấp trang đến IAM, kiểm state/nonce và PKCE. Kiểm phạm vi, cờ bảo mật của cookie SSO và logout bằng kết quả đã lọc. Dừng nếu phải nới redirect, chép cookie, chấp nhận issuer thứ hai hoặc đưa QR reference vào callback. |
| CORS, mixed content hoặc thiếu secure context | Kiểm API cùng origin, phản hồi cho preflight hợp lệ, từ chối origin lạ, quyền đọc discovery từ Web, `window.isSecureContext` và `crypto.subtle`. Dừng khi có lỗi TLS, tải tài nguyên qua HTTP hoặc redirect tới loopback. |
| Mất CryptoKey hoặc tham chiếu tạm | Origin, profile trình duyệt và tab có phạm vi khác nhau. Webview, chế độ riêng tư, chính sách dọn storage hoặc xóa dữ liệu có thể làm mất khóa. Dùng cùng browser/tab cho OIDC. Mất tham chiếu thì quét lại mã còn hạn hoặc cấp mã mới. Mất khóa thì đọc trạng thái và thu hồi credential trước khi liên kết lại. Non-extractable chưa chứng minh khóa phần cứng hay trạng thái TRUSTED. [Web Crypto](https://www.w3.org/TR/webcrypto/) · [IndexedDB](https://www.w3.org/TR/IndexedDB-3/) |
| QR bị dùng lại hoặc mất mạng sau complete | Kiểm TTL phía server, QR cũ sau cấp lại và tính duy nhất của credential. Hai phiên desktop/điện thoại có thể khác. Phiên điện thoại tại challenge và complete phải khớp nhau. Nếu mất phản hồi cuối, GET trạng thái trước khi quyết định. Không tự phát lại chữ ký. |
| Truy cập chéo hoặc ghi nhầm môi trường | Kiểm owner tại API cho cả bốn role, kể cả Admin đối với thiết bị người khác. So sánh project, DB, volume, issuer, binding và audit đích. Dừng ingress LAN nếu phát hiện bất kỳ upstream hoặc dữ liệu nào thuộc Copy-Dev. |
| Đổi Wi-Fi, DNS hoặc IP | Thử mất mạng rồi quay lại VLAN, và thử từ mạng khách/di động. Ngoài VLAN phải mất truy cập. Nếu IP server đổi, cập nhật DNS có kiểm soát, giữ FQDN, issuer, cert và origin. Kiểm private DNS của điện thoại, client isolation và tuyến IPv6. IP mới của điện thoại không làm thay đổi owner hay mức tin cậy. |

## 5. Checklist nghiệm thu sau phê duyệt

Ghi phiên bản Windows, OS/browser của từng máy, thời điểm, mã kết quả và trạng thái PASS/FAIL/BLOCKED theo từng ca. Chỉ dùng dữ liệu tổng hợp. Không chụp mã QR còn hiệu lực hoặc lưu dữ liệu xác thực vào bằng chứng.

| # | Nơi kiểm | Tiêu chí PASS |
|---|---|---|
| 1 | Windows | Trước triển khai, lấy baseline chỉ đọc của Copy-Dev trên host có quyền, gồm project/volume, listener, health, discovery, callback, số liệu binding/thiết bị phù hợp và đích audit. Sau khi dựng LAN, Windows phân giải đúng hai tên, tin chuỗi TLS và mở được Unified LAN. |
| 2 | Android thật | Camera mở site trong Chrome thường. Web và IAM đều có TLS hợp lệ, không cảnh báo và trang enrollment ở secure context. |
| 3 | iPhone thật | Camera mở Safari thường. Kiểm cùng tiêu chí DNS/TLS/secure context và việc chuyển tab/trình duyệt khi quét. |
| 4 | Cả hai điện thoại | Đăng nhập Keycloak LAN theo chính sách đã duyệt, quay về callback root rồi đúng trang. Kiểm Code + S256, state/nonce của adapter, RS256, `iss`, `azp`, `aud`, expiry và phiên tại Backend. Logout/hết phiên làm API từ chối. Thử thêm deep link trong tab sạch. |
| 5 | Windows, owner A | Đăng ký thiết bị PENDING và phát QR từ origin LAN. UI hiển thị hạn 3 phút. QR chỉ có URL Web và tham chiếu trong fragment. |
| 6 | Cả hai điện thoại | Quét QR mới cho mỗi ca. Fragment được gỡ trước OIDC. Cùng tab về màn hình xác nhận đúng thiết bị. Kiểm callback, URL sau quay lại và log không có tham chiếu. |
| 7 | Cả hai điện thoại | Đúng owner xác nhận trên điện thoại. `inspect → challenge → complete` thành công đúng một lần. Backend trả LINKED, audit ghi nhận đúng actor và deployment. |
| 8 | Cả hai điện thoại | Đọc lại private CryptoKey P-256 cùng origin sau reload và đóng/mở browser. Kiểm `extractable=false`, ký nonce thử mới và verify bằng cùng public key. Chỉ ghi boolean, không xuất private material. |
| 9 | API và UI | PENDING → LINKED, không tự nâng lên TRUSTED. Thu hồi credential đưa về PENDING và khóa cũ bị từ chối. Thu hồi thiết bị đưa về REVOKED và hủy QR/challenge còn mở. |
| 10 | Fixture và LAN | QR quá 180 giây, đã dùng, bị cấp lại, sai chủ, hoặc thiết bị bị thu hồi đều bị từ chối. Challenge quá 60 giây, khác phiên và replay proof bị từ chối. Hai yêu cầu hoàn tất cạnh tranh chỉ ghi một credential và một sự kiện hoàn tất thành công. |
| 11 | Fixture HTTP và API LAN | Admin, Manager, Employee, Auditor chỉ quản lý thiết bị của mình. Tài khoản khác không đọc được detail hay thay đổi thiết bị qua inspect/challenge/complete/revoke. Từ chối trường owner/status tự khai và token sai issuer/audience. |
| 12 | Windows, cuối đợt | Lặp lại các phép đọc baseline Copy-Dev. Health, discovery, callback và khả năng phục vụ vẫn đạt. Không có user, binding, thiết bị, sự kiện thử hoặc mount LAN xuất hiện trong Copy-Dev. Đối chiếu theo ID/mốc thời gian để phân biệt hoạt động hợp lệ trong thời gian thử. Thiếu baseline hoặc quyền kiểm thì mục này vẫn BLOCKED. |

**Mức bằng chứng.** Unit và HTTP fixture bao phủ logic quyền, TTL, transaction và replay. Playwright Chromium/WebKit mô phỏng bao phủ UI và lưu khóa trong browser fixture. Chỉ phép thử với camera vật lý, trust store của từng điện thoại, đúng Keycloak/Backend/Audit LAN và bằng chứng server mới đóng được các ca tích hợp tương ứng.

## 6. Phê duyệt, GO/NO-GO và rollback

1. **GO để chuẩn bị** khi người vận hành duyệt host/VLAN, hai FQDN, CA và quy trình tin cậy, phạm vi ingress, project/realm, tài khoản tổng hợp, quyền tối thiểu và các cổng và dung lượng cần dành riêng. Duyệt riêng phần sửa guard/build profile của LAN, nơi giữ private key/backup, người chịu trách nhiệm rollback và cửa sổ nghiệm thu thiết bị.
2. **GO để chạy thử** khi đã có baseline Copy-Dev, preflight xác minh độc lập project/realm/DB/mount/upstream, backup LAN có manifest và thử đọc/phục hồi trên bản sao, build đúng profile, cert được cả hai điện thoại tin cậy, discovery và health đúng đích. Duyệt riêng thao tác provisioning IAM/DB thử và tạo, thu hồi credential trên LAN. Dữ liệu dùng chung, sai issuer/callback, fallback HTTP, truy cập được từ ngoài VLAN hoặc chưa chứng minh cách ly đều là **NO-GO**.
3. **Rollback.** Nếu mới cấu hình hạ tầng, rút vhost, rule truy cập và DNS dành riêng về baseline đã lưu. Nếu đã có giao dịch, dừng cấp QR và chặn ingress thử, bảo toàn SQLite, hai PostgreSQL và audit. Đối soát giao dịch chưa rõ, thu hồi thiết bị/credential thử theo quyền owner qua kênh nội bộ được duyệt. Dừng riêng dịch vụ LAN, rút trust CA nếu chỉ cài cho thử nghiệm, rồi lặp mục 12. Phục hồi DB cần xác minh backup/hash, thử trên bản sao và phê duyệt riêng. Không dùng rollback LAN để phục hồi hay xóa dữ liệu Copy-Dev.
4. **GO nghiệm thu** chỉ khi các ca bắt buộc đạt riêng trên Android Chrome và iPhone Safari thật, Audit nhận đúng sự kiện và Copy-Dev đạt hậu kiểm. Hiện tại **NO-GO cho nghiệm thu thiết bị thật**. Đợt 6B.2E.1 kết thúc tại tài liệu này.

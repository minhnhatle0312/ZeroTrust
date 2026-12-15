# 6B.2C — Khảo sát HTTPS LAN và nghiệm thu QR trên điện thoại

Ngày 22/11/2026. **NO-GO cho nghiệm thu điện thoại bằng cấu hình Copy-Dev hiện tại.** Đề xuất dùng một deployment nghiệm thu LAN độc lập để giữ nguyên issuer và dữ liệu Copy-Dev. Cả Android Chrome và iPhone Safari đều cần bằng chứng trên máy thật.

## 1. Bằng chứng hiện có

| Hạng mục | Kết quả | Bằng chứng và giới hạn |
|---|---|---|
| 6B.2B | PASS lịch sử | 386 Backend fixture, 94 Python, 100 Web unit, 5 render React. Tổng 585 PASS, 0 FAIL nghiệp vụ, 0 SKIP. IAM và IndexedDB có thành phần giả lập. |
| 6B.3A | PASS lịch sử | 471 PASS, 0 FAIL nghiệp vụ, 0 SKIP, 2 browser BLOCKED. Hai đợt có ca hồi quy trùng nhau. |
| Build Vite chuẩn và browser 6B.2B | BLOCKED | Báo cáo ghi Vite dừng tại `commonjs--resolver` với `PLUGIN_ERROR` bọc `spawn EPERM`. Bốn bài browser dừng trước assertion. Build được tính riêng. |
| Khởi chạy tiến trình con trong sandbox | Tái hiện | Node 24.22.0 và esbuild 0.25.12 trên Windows x64. Cùng tham số `--version`, cả hai nhận `EPERM` với `spawnSync` và `stdio=pipe`, cả hai trả mã 0 với `stdio=ignore`. Chưa có bằng chứng quy lỗi cho Defender, AppLocker hoặc một chính sách cụ thể. |
| Động cơ trình duyệt | BLOCKED | Hai runner cũ dừng khi esbuild khởi chạy service. Runner di động từng dựng được bundle bằng CLI nhưng Chrome bị chặn khi spawn. Cache Playwright của dự án chỉ có công cụ phụ trợ, thiếu WebKit. |
| Runtime Copy-Dev từ sandbox | NOT VERIFIED | Kết nối loopback đến 15175, 13001, 18080 và yêu cầu GET discovery đều hết thời gian chờ. Đây là giới hạn của phép đo hiện tại. Tại đường dẫn mà startup bắt buộc, `.local/copy-dev/backend/attendance.sqlite` và `staff.json` đều vắng mặt trong workspace quan sát được. Chưa có số lượng binding vận hành. |

[Báo cáo 6B.2B](KET_QUA_6B_2B_QR_WEB_UNIFIED.md) · [Báo cáo 6B.3A](KET_QUA_6B_3A_RBAC_WEB_UNIFIED.md) · [Đường dẫn SQLite của startup](../backend/copy-dev-startup.js) · [Runner browser di động](../tests/device-mobile-browser.cjs)

**Gỡ chặn build và browser.** Trên máy Windows kiểm thử được phép, dùng PowerShell thường, cùng checkout, Node và dependencies đã khóa. Chạy phép so sánh pipe trước. Nếu máy đó tạo được pipe, các lệnh tiếp theo kiểm tra riêng Web unit, build Vite chuẩn vào thư mục test mới, rồi Chrome và WebKit di động mô phỏng. Chỉ dùng môi trường đã được phép chạy các tiến trình này.

```powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
node -e "const {spawnSync}=require('node:child_process'); for(const stdio of ['pipe','ignore']) {const r=spawnSync(process.execPath,['--version'],{stdio}); console.log(stdio,r.error?.code??r.status)}"
python -I -B scripts/test_profile_upgrade.py --unit-only
@'
import os, subprocess, sys, tempfile
from pathlib import Path
folder = tempfile.mkdtemp(prefix='.test-build-6b2c-', dir=Path.cwd())
allowed = {'PATH', 'SYSTEMROOT', 'WINDIR', 'SYSTEMDRIVE', 'COMSPEC', 'PATHEXT'}
env = {k: v for k, v in os.environ.items() if k.upper() in allowed}
env.update(IAM_TEST_ROOT=folder, TEMP=folder, TMP=folder, NODE_ENV='test')
sys.exit(subprocess.call(['node', 'tests/copy-dev-build.mjs'], env=env))
'@ | python -I -B -
python -I -B scripts/test_device_web.py
```

Nếu thiếu WebKit, chuẩn bị đúng revision theo Playwright của dự án trong `.tools/browsers` trên máy kiểm thử được duyệt. Nếu lỗi pipe tái diễn ngoài sandbox, đối chiếu thời điểm và executable với nhật ký Code Integrity/AppLocker hoặc công cụ bảo vệ đang hoạt động. Có thể dùng Windows runner đã được tổ chức cho phép chạy Node, esbuild và trình duyệt có sandbox. Giữ chính sách Windows, firewall và kiểm tra TLS. Build CLI trực tiếp và render Node chỉ cung cấp bằng chứng cho các lớp tương ứng.

**Hai runner desktop cần xử lý riêng.** `profile-browser.cjs` và `unified-browser.cjs` bỏ trống tùy chọn `chromiumSandbox`. Driver Playwright đi kèm thêm cờ tắt sandbox khi giá trị này khác `true`. Runner di động đã đặt `chromiumSandbox:true` cho Chrome. Đề xuất phê duyệt bản sửa hai runner desktop để bật rõ tùy chọn, rồi chạy lại chúng trên Windows runner phù hợp. Phát hiện này độc lập với lỗi pipe đã tái hiện chỉ bằng Node. [Runner profile](../tests/profile-browser.cjs) · [Runner Unified](../tests/unified-browser.cjs) · [Driver Playwright của dự án](../.tools/playwright/driver/package/lib/coreBundle.js)

## 2. Những ràng buộc localhost quyết định thiết kế

| Thành phần | Cấu hình quan sát được | Hệ quả trên điện thoại |
|---|---|---|
| Unified | Vite lắng nghe `127.0.0.1:15175`. Bundle ấn định IAM `http://localhost:18080`, API `http://localhost:13001`. Hai điểm vào Web kiểm tra URL IAM, realm và client. | Trình duyệt trên điện thoại gọi loopback của chính điện thoại. Chỉ đặt biến origin QR hoặc đổi DNS của máy chủ là chưa đủ. |
| Backend | Cổng dự kiến 13001, bind `127.0.0.1`. Guard yêu cầu đúng Unified origin, issuer và audience `employee-api`. Admin API/JWKS dùng transport nội bộ riêng. Startup còn kiểm tra đường dẫn dữ liệu và manifest. | Cần một hồ sơ triển khai LAN có giá trị cụ thể và dữ liệu riêng. Public issuer và địa chỉ Backend dùng để kết nối nội bộ có nhiệm vụ khác nhau. |
| Keycloak | Compose đặt `KC_HOSTNAME=http://localhost:18080`, strict, cổng host chỉ trên loopback. Public issuer là `http://localhost:18080/realms/company-iam-copy-dev`. Contract và artifact cùng có callback `http://localhost:15175/`, origin `http://localhost:15175`, client public `employee-portal`, PKCE S256. Sáu user local trong **artifact** đều disabled. | Cần xác minh discovery, cấu hình client và tài khoản kiểm thử dùng được trên deployment đích. Artifact chưa chứng minh trạng thái IAM đang chạy. |
| QR | `mobileOrigin` kiểm tra origin HTTPS khai báo trùng origin đang mở Web và loại endpoint IAM/API loopback. Phép gọi trực tiếp hàm đã từ chối cả ba ca thiếu origin, IAM loopback, API loopback. Ca HTTPS hợp lệ với API cùng origin được chấp nhận. | Desktop cấp QR cũng phải mở Web tại origin HTTPS LAN. Điện thoại cần nhận cùng origin sau khi đăng nhập. |

[Hợp đồng danh tính](../deploy/copy-dev/identity.contract.json) · [Compose](../docker-compose.copy-dev.yml) · [Build Web](../web-unified/vite.config.mjs) · [Guard Backend](../backend/unified-origin.js) · [Khởi động Backend](../backend/server.js) · [Kiểm tra discovery](../shared/auth-controller.mjs) · [Xử lý QR](../web-unified/src/device-enrollment.mjs)

## 3. Phương án HTTPS LAN và ảnh hưởng của issuer

**Phương án đề xuất.** Dành hai tên DNS thuộc miền do đơn vị kiểm soát cho Web và IAM nghiệm thu. Máy cấp QR, Android và iPhone cùng phân giải chúng về reverse proxy trong mạng thử nghiệm. Chỉ mở HTTPS 443 từ subnet/VLAN thử nghiệm. Proxy phục vụ bản build Unified, trả app shell cho `/enroll` và callback `/`, chuyển tiếp `/api/…` nguyên đường dẫn đến Backend nội bộ. Frontend dùng base URL rỗng cho API cùng origin vì helper hiện nối trực tiếp với đường dẫn đã có `/api`. Tên IAM phục vụ các endpoint OIDC và tài nguyên giao diện cần thiết của realm thử. Giới hạn quyền truy cập Admin API ở lớp mạng/proxy. SQLite, PostgreSQL, cổng quản trị, Audit và LDAPS tiếp tục nằm trong mạng nội bộ.

Dùng hai chứng chỉ hoặc một chứng chỉ có SAN cho cả hai tên, đầy đủ intermediate và được cả hai điện thoại tin cậy. Có thể dùng CA công cộng cho tên miền sở hữu hoặc CA nội bộ được quản lý, phân phối riêng chứng chỉ CA công khai theo chính sách thiết bị. Với iPhone cài CA thủ công, kiểm tra trạng thái tin cậy TLS trong cài đặt. Thử cả hai hostname trên mỗi máy bằng xác minh TLS mặc định. Private key TLS ở proxy. Proxy chỉ tin chuỗi proxy được cấu hình và ghi đè header chuyển tiếp đến Keycloak. [Hostname của Keycloak](https://www.keycloak.org/server/hostname) · [Reverse proxy Keycloak](https://www.keycloak.org/server/reverseproxy) · [Tin cậy CA trên iPhone](https://support.apple.com/en-us/102390)

**Giữ issuer hiện tại bằng cách giữ nguyên deployment hiện tại.** Dành project, realm, issuer HTTPS, database, volumes, credentials và dữ liệu tổng hợp riêng cho đích nghiệm thu. Chọn issuer HTTPS ổn định ngay từ đầu. Với kiến trúc SPA hiện có, điện thoại không thể dùng trực tiếp issuer HTTP localhost của máy chủ qua mạng LAN. Split DNS cho tên mới, thêm redirect URI, đổi địa chỉ transport hoặc chỉ đặt proxy HTTPS phía trước đều không giải quyết được giá trị issuer và endpoint mà discovery công bố. OIDC kiểm tra issuer chính xác. [OIDC Discovery §4.3](https://openid.net/specs/openid-connect-discovery-1_0.html#ProviderConfigurationValidation) · [Quy tắc localhost](https://www.rfc-editor.org/rfc/rfc6761#section-6.3)

Trong hồ sơ deployment mới, khai báo nhất quán Web origin, enrollment origin, public issuer, realm, client, audience và địa chỉ nội bộ tin cậy cho Admin API/JWKS. Rà cả guard build, hai entrypoint Web, Backend, bootstrap và đường dẫn DB. Client public chỉ có callback HTTPS chính xác ở `/`, post-logout URI chính xác, origin CORS đúng Web, Authorization Code + PKCE S256. Giữ kiểm tra issuer, chữ ký, audience, client, expiry, RBAC và phiên. Không đưa QR reference vào redirect URI, state hoặc query. Giữ tham số OIDC cần thiết khi chuyển tiếp nhưng loại query, fragment, header nhạy cảm và request body khỏi log, analytics và bản ghi kiểm thử. [Khuyến nghị OAuth](https://www.rfc-editor.org/rfc/rfc9700) · [Helper API](../shared/api.mjs)

**Nếu cần đổi issuer của cùng Copy-Dev**, coi đây là thay đổi danh tính riêng. Khóa tra LDAP là `(issuer, subject)`. Resolver còn kiểm tra provider và bằng chứng liên kết. Phép thử SQLite **trong bộ nhớ** giữ nguyên subject, provider và toàn bộ bản ghi. Issuer cũ đọc được 4 liên kết active, issuer mới đọc được 0, cả 4 vẫn tồn tại. Đưa claim issuer cũ vào resolver cấu hình mới trả `IDENTITY_LINK_UNVERIFIED`. Các truy vấn ngược theo staff, lịch sử và lần đăng nhập gần nhất cũng dùng issuer. [Resolver và schema](../backend/identity-bindings.js) · [Fixture đã dùng](../tests/fixtures/identity-binding-fixture.cjs)

Trước một quyết định đổi issuer, kiểm kê riêng số binding active/retired, đối chiếu subject, provider, nguồn LDAP, entryUUID, staff ID và bằng chứng theo batch. Bảo toàn định danh staff, lịch sử, audit và ngữ nghĩa thời gian. Thử đối soát và phục hồi trên bản sao trước khi đề xuất thao tác dữ liệu. Phiên, token cũ và challenge gắn issuer/subject/sid cần được xử lý tại thời điểm chuyển. Ngừng cấp QR và để hết hạn các QR/challenge đang mở. Đổi Web origin còn chuyển sang vùng IndexedDB khác. Private key non-extractable ở origin cũ không thể xuất để chuyển sang origin mới, nên cần quy trình thu hồi và liên kết lại có kiểm soát. [Ràng buộc phiên của API](../backend/device-api.js) · [Web Crypto](https://www.w3.org/TR/webcrypto/) · [IndexedDB](https://www.w3.org/TR/IndexedDB-3/)

## 4. Trình tự triển khai và rollback cần phê duyệt

| Bước | Điều kiện để đi tiếp | Khi không đạt |
|---|---|---|
| 1. Sẵn sàng build | Build Vite chuẩn thành công, runner desktop và di động mô phỏng thực thi assertion, lưu kết quả từng engine. | Giữ BLOCKED ở phần chưa chạy. Xử lý môi trường kiểm thử trước khi phát hành bundle. |
| 2. Khoanh vùng LAN | Duyệt hai FQDN, DNS, proxy, chứng chỉ, dải nguồn và chủ sở hữu thay đổi. Xác minh project, cổng, volumes, DB và credentials riêng biệt. | Dừng trước provisioning. Nếu đã cấp cấu hình test, gỡ tuyến/rule/DNS dành riêng và gỡ trust của CA dành riêng cho đợt thử trên điện thoại theo quy trình thiết bị. |
| 3. Chuẩn bị deployment | Phê duyệt hồ sơ cấu hình, realm/client và tài khoản tổng hợp đủ vai trò. Kiểm tra schema thiết bị, startup, health, discovery và JWKS. Kiểm tra backup nhất quán, manifest/hash và khả năng đọc phục hồi trên bản sao. | Giữ nguyên Copy-Dev. Cô lập ingress test, giữ nguyên dữ liệu/bằng chứng để chẩn đoán. |
| 4. Chạy nghiệm thu | Máy cấp QR và hai điện thoại truy cập được cả hai hostname. Tất cả ca bắt buộc ở mục 5 đạt, có đối chiếu audit. | Dừng cấp QR, thu hồi khóa/thiết bị thử theo kết quả đã biết. Nếu mất phản hồi hoàn tất, đọc lại trạng thái trước khi thao tác tiếp. |
| 5. Quyết định tiếp theo | Ký kết quả riêng cho Chrome và Safari. Mọi đề xuất đổi issuer Copy-Dev cần plan, rehearsal, backup, điểm dừng và phê duyệt riêng. | Nếu đã có ghi mới sau chuyển đổi thật, cô lập ghi và đối soát trước khi chọn phục hồi. Tránh khôi phục nguyên DB cũ làm mất nghiệp vụ phát sinh. |

## 5. Phiếu nghiệm thu máy thật

Lặp lại trên **Android Chrome** và **iPhone Safari** ở chế độ thường. Ghi phiên bản OS/browser, kết quả từng bước, thời gian và mã sự kiện đã lọc. Chỉ dùng danh tính và hồ sơ thiết bị thử. Không chụp mã QR còn hiệu lực, lưu HAR, query callback, token, chữ ký, challenge hoặc private key.

| Ca | Bằng chứng PASS cần thu |
|---|---|
| TLS và OIDC | Camera hệ thống mở đúng site trong trình duyệt dự kiến. Trang ở secure context, không có cảnh báo chứng chỉ. QR fragment được gỡ trước khi chuyển sang Keycloak. Login trong cùng tab, quay về callback gốc và đúng màn xác nhận. Kiểm chứng Code + PKCE S256, state/nonce của adapter, issuer/audience/client, RS256 và expiry ở Backend bằng kết quả kiểm tra đã lọc. Logout và đăng nhập lại đúng tài khoản. |
| Ownership và vòng đời QR | Bốn vai trò chỉ quản lý thiết bị của mình. Tài khoản khác mở QR bị từ chối, không lộ hồ sơ. QR hết hạn sau 3 phút, cấp lại vô hiệu mã cũ, QR đã dùng bị từ chối. Chủ sở hữu cần xác nhận trên điện thoại. |
| Chứng minh khóa | Thiết bị từ PENDING sang LINKED sau một lần hoàn tất. Public JWK và chữ ký được Backend xác minh. Trong bộ kiểm thử trình duyệt, đọc lại CryptoKey sau reload và sau đóng/mở lại cùng origin, xác nhận `extractable=false`, ký nonce thử mới và xác minh bằng cùng public key. Lưu kết quả boolean. Liên kết này chưa chứng minh phần cứng hoặc trạng thái TRUSTED. |
| Phiên, lỗi và ghi đồng thời | Challenge có hạn tối đa 60 giây. Đổi phiên giữa challenge và complete, proof đã dùng và challenge hết hạn đều bị từ chối. Hai lượt hoàn tất đồng thời chỉ tạo một credential và một sự kiện thành công. Ngắt mạng sau gửi complete dẫn đến kiểm tra trạng thái bằng GET. Nếu không xác định được khóa tương ứng, thu hồi và liên kết lại có kiểm soát. |
| Thu hồi và audit | Thu hồi credential đang hoạt động đưa thiết bị về PENDING, khóa đó không thể tái sử dụng để liên kết. Thu hồi thiết bị đưa về REVOKED, hủy QR/challenge mở và thu hồi khóa. Đối chiếu trạng thái Backend và sự kiện cấp QR, liên kết, thu hồi đến audit đích. Phân biệt thu hồi credential thiết bị với logout tài khoản Keycloak. |

Chạy thêm một ca chuyển từ trình quét nhúng sang trình duyệt khác hoặc mất sessionStorage. Kết quả an toàn là yêu cầu quét lại khi mất tham chiếu. Kiểm tra khôi phục khi IndexedDB không khả dụng hoặc người dùng xóa dữ liệu **hồ sơ thử**. [Luồng điện thoại](../web-unified/src/device-enrollment.mjs) · [Lưu khóa](../web-unified/src/device-key-store.mjs) · [Vòng đời phía Backend](../backend/device-enrollments.js)

**Quyết định.** Phần khảo sát hoàn tất. Build Vite chính thức và browser còn BLOCKED theo bằng chứng hiện có. HTTPS LAN, OIDC trên điện thoại, khóa sau đóng/mở trình duyệt và revoke trên máy thật đều NOT VERIFIED. Cần duyệt riêng thay đổi hạ tầng/chứng chỉ, chuẩn bị deployment cùng danh tính tổng hợp và chạy các ca tạo/thu hồi trên dữ liệu thử. Việc chuyển issuer hoặc di chuyển binding của Copy-Dev thuộc một quyết định độc lập.

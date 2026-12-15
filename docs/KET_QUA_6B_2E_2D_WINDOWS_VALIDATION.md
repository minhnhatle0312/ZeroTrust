# 6B.2E.2D — Xác minh Windows và kế hoạch nghiệm thu HTTPS LAN

**PASS cho build và trình duyệt trên Windows PowerShell 5.1 ngoài sandbox. NO-GO cho triển khai HTTPS LAN thật.** Người vận hành đã chạy hai lệnh dưới đây. Lượt cập nhật tài liệu đối chiếu kết quả với mã runner và đầu ra build trên đĩa bằng thao tác chỉ đọc.

| Lệnh đã chạy ngoài sandbox | Kết quả người vận hành xác nhận |
|---|---|
| `python -I -B scripts/test_profile_upgrade.py` | Các nhóm unit, JSX, Browser (Profile) và Unified Browser **PASS**. Hai build Vite production dùng cấu hình fixture, Copy-Dev và QR-LAN, đều **PASS**. `build-both` là tên bước in ra `web-unified BUILD PASS`; chỉ tính một build Copy-Dev. |
| `python -I -B scripts/test_device_web.py` | **7/7 PASS** gồm 5 ca Device UI (0 FAIL), 1 ca Pixel 7 Chromium mô phỏng và 1 ca iPhone 13 WebKit mô phỏng. |

Đã đối chiếu một thư mục fixture có `build/unified/index.html` với đầu ra QR-LAN có `index.html` và `qr-lan-build.json`. Các trường `profile`, `deploymentId`, `buildId`, `issuer` và `redirectUri` của dấu nhận dạng QR-LAN khớp profile, thư mục build và manifest fixture. Kết quả browser lấy từ báo cáo của người vận hành. Hai runner dùng dữ liệu tổng hợp. Lượt này không chạy lại hai lệnh và không có tổng số ca cho một lần chạy lại toàn bộ Backend trên Windows ngoài sandbox. [Runner profile](../scripts/test_profile_upgrade.py) · [Runner Device Web](../scripts/test_device_web.py)

**Mốc lịch sử trong sandbox, ngày 22/11/2026.** 568 test PASS, 0 FAIL nghiệp vụ, 4 test browser BLOCKED, 0 SKIP. Hai build production cũng BLOCKED, tính riêng. Các mục A–D dưới đây ghi lại lần đó. Kết quả Windows bên trên giải quyết các hạng mục bị chặn trong phạm vi fixture.

## A. Môi trường sandbox và nguyên nhân EPERM

| Hạng mục | Bằng chứng trong lượt này |
|---|---|
| Windows | Windows NT 10.0.26200.0, PowerShell 5.1.26100.9818, workspace `D:\ZeroTrust - Copy`. Node 24.22.0, npm 11.19.1, Python 3.14.5. |
| Toolchain | Resolver hiện chọn `web-a/node_modules`. Vite 6.4.4, esbuild 0.25.12, plugin React 4.7.0, Rollup 4.64.6, Playwright 1.64.0-beta-1791568591000. Đường dẫn Chrome và executable WebKit mà runner chọn đều có tệp. |
| Subprocess | Python gọi trực tiếp Node, esbuild và Vite với `--version`, cả ba trả mã 0. Từ Node, `spawnSync` với cùng executable Node hoặc esbuild và cùng tham số trả 0 khi `stdio=ignore`, trả `EPERM` khi `stdio=pipe`. Cả bốn tổ hợp executable/cwd cho cùng kết quả. `spawn` bất đồng bộ của esbuild cũng cho kết quả tương ứng. |
| Thư mục tạm và dấu cách | Tạo thư mục bằng `mkdir` với tên duy nhất có khoảng trắng dưới workspace, ghi và đọc lại file fixture thành công. Một phép thử riêng bằng `tempfile.mkdtemp` của Python tạo được thư mục nhưng ghi file con bị `PermissionError`. Các runner Python chính dùng `mkdir` cho fixture. Việc tái hiện lỗi pipe ở cả workspace lẫn thư mục đã chứng minh đọc/ghi được giúp tách hai hiện tượng. |
| Git | Đã chụp trạng thái trước khi chạy. Index và working tree có sẵn nhiều thay đổi, kể cả tệp staged để xóa, tệp sửa và tệp chưa track. Giữ nguyên index. Các runner tạo thư mục fixture mới theo lượt chạy. |

**Nguyên nhân đã khoanh vùng** là bước Node tạo subprocess với pipe bị Windows từ chối trong phiên này. Desktop Unified và Profile có stack tại `ensureServiceIsRunning` của esbuild. Với Copy-Dev, Vite còn xác định plugin `commonjs--resolver`. Runner QR-LAN chỉ xác nhận `spawn EPERM`, chưa xác định plugin riêng của nó. Chưa đủ bằng chứng quy cho một sản phẩm chống virus, firewall, ACL cụ thể hoặc chính sách Windows toàn máy. Phương án ít tác động nhất là chạy cùng checkout, dependency và fixture bằng tài khoản thường trên Windows runner đã cho phép IPC chuẩn. Không cần quyền Administrator để thử lại.

## B–D. Kết quả từng lệnh trong sandbox

Các lệnh Python trong bảng đều dùng tiền tố `python -I -B`. Các số ở mỗi hàng là ca khác nhau. Lần chạy lại cùng ca được tính một lần.

| Lệnh hoặc suite | Exit | PASS | BLOCKED | Kết quả |
|---|---:|---:|---:|---|
| `scripts/test_profile_upgrade.py --build-only` | 1 | — | 1 build | Vite Copy-Dev dừng với `spawn EPERM (commonjs--resolver)`. |
| `scripts/test_profile_upgrade.py --qr-lan-build-only` | 1 | — | 1 build | `QR_LAN_BUILD_BLOCKED_SPAWN_EPERM`. Không có stamp để kiểm. |
| `scripts/test_device_web.py` | 1 | 5 | 2 browser | React Device UI đạt. Đã tạo bundle fixture. Pixel 7 Chromium và iPhone 13 WebKit dừng ở bước launch với `BLOCKED_BROWSER_SPAWN_EPERM`. |
| `scripts/test_profile_upgrade.py --unified-browser-only` | 1 | 0 | 1 browser | esbuild dừng trước bước mở Chrome. |
| `tests/profile-browser.cjs` với preloader cô lập, `IAM_TEST_ROOT` mới và loopback tạm | 1 | 0 | 1 browser | Ca desktop Profile còn lại của 2C, cùng lỗi esbuild trước launch. |
| `scripts/test_copy_dev_source.py` | 0 | 384 | 0 | 23 suite Backend, gồm RBAC, QR, thiết bị, LDAP bindings và 30 ca startup QR-LAN. |
| `bootstrap.test.js`, `directory-schedule.test.js`, `retention.test.js` trong Backend | 0 mỗi suite | 32 | 0 | Chạy qua preloader cô lập. Lần lượt 23, 3 và 6 ca, bổ sung đủ 26 suite Backend như 2C. |
| `scripts/test_profile_upgrade.py --unit-only` | 0 | 120 | 0 | 116 ca Web của 2C và 4 ca artifact mới. Kiểm cú pháp JSX của runner cũng đạt. |
| `tests/copy-dev-vite.test.mjs` | 0 | 3 | 0 | Hai Web cũ vẫn dùng cấu hình fixture cô lập. |
| `deploy/qr-lan/check_static.py` | 0 | — | 0 | `PASS STATIC_ONLY`, gồm mẫu, cách ly, cổng, IAM, proxy và runbook. |
| `deploy/qr-lan/test_static.py` | 0 | 17 | 0 | Kiểm thử âm/dương trên cấu hình mẫu LAN. |
| `tests/test_copy_dev.py` | 0 | 7 | 0 | Kiểm thử tĩnh Copy-Dev. |

**Đối chiếu 2C.** Tập cũ vẫn đạt 564 test. Bốn browser và hai build vẫn bị chặn bởi môi trường. Runner trình duyệt trả mã lỗi vì không chạy được đến bước xác minh. Chưa ghi nhận lỗi hồi quy mã nguồn hay cấu hình trong các ca đã thực thi. Kiểm từng cửa sổ chạy cho thấy không có `index.html` Copy-Dev mới trong output fixture, không có `index.html` hoặc `qr-lan-build.json` ở output LAN.

**Kiểm artifact.** Bốn unit test trong sandbox kiểm logic phát hiện sai stamp, thiếu giá trị public, tệp riêng tư và giá trị bí mật tổng hợp xuất hiện trong asset. Trên Windows ngoài sandbox, cả hai runner chỉ báo build PASS sau khi kiểm đầu ra Vite. Copy-Dev kiểm các giá trị public của mình và từ chối stamp LAN. QR-LAN so profile, deployment ID, build ID, issuer và callback với fixture. Kiểm tra rò rỉ bao phủ hai giá trị tổng hợp và các loại tệp được liệt kê. Artifact dùng DNS, TLS và manifest triển khai thật vẫn **NOT VERIFIED**. [Bộ kiểm artifact](../tests/unified-artifact.mjs) · [Unit test](../tests/unified-artifact.test.mjs)

## Cụ thể từng chức năng

| Chức năng | Bằng chứng hiện có | Còn phải nghiệm thu |
|---|---|---|
| Login, logout, callback và hết phiên | Unit Auth Controller/Unified kiểm adapter giả, callback HTTPS gốc, discovery, phiên hết hạn và đăng xuất. Backend fixture kiểm JWT RS256, sai issuer và phiên. | Chu trình Code + PKCE, cookie SSO, refresh và logout trên trình duyệt thật. Fixture desktop tự cung cấp phiên giả, kể cả khi chạy thành công. |
| Owner, liên kết, thu hồi | HTTP/SQLite fixture kiểm hai deployment, sai owner, ECDSA P-256, challenge và revoke. Xác nhận `LINKED` rồi `REVOKED`. | Quét QR bằng camera, độ bền CryptoKey trong IndexedDB sau reload và hành vi khi đổi tab trên từng điện thoại. |
| Mất mạng và responsive | Unit kiểm mất phản hồi sau complete và đối soát theo owner. Ngoài sandbox, cả hai trình duyệt mô phỏng đã kiểm chiều rộng, nút xác nhận, trạng thái LINKED và đọc lại private CryptoKey có `extractable=false` từ IndexedDB sau reload. | Ngắt mạng thật, xoay màn hình, thao tác camera và lưu khóa qua các lần mở lại Chrome/Safari trên điện thoại vật lý. |
| Chấm công và IP | Phép thử HTTP/SQLite riêng đạt. Thiếu Bearer trả 401, body có tọa độ giả trả 400 và chưa thêm hàng. Check-in đúng staff trả 201, check-out trả 200. Dùng `requestId` tìm được sự kiện `CHECK_IN` đúng actor và IP loopback. Phép thử này tính riêng ngoài 568 test. | IP của client thực tế qua Caddy và tương quan với audit LAN. `events.ip_address` là dữ liệu audit. Bảng công không có cột vị trí/IP riêng. |
| GPS, bán kính 10 m, khóa thiết bị lúc chấm công | Trong Unified/shared/Backend chưa thấy lời gọi Geolocation hoặc xử lý khoảng cách. Hai route chấm công chỉ chấp nhận body không có trường, dùng owner và giờ máy chủ. | Chưa có luồng đồng ý GPS, quyết định theo bán kính hoặc proof-of-possession mới tại từng lần chấm công. Thu hồi liên kết hiện thu hồi credential của thiết bị. Không được lấy kết quả đó để kết luận mọi check-in bằng JWT sẽ bị chặn. |

Nguồn đối chiếu gồm [API chấm công](../backend/app.js), [lưu IP sự kiện](../backend/store.js), [proxy LAN](../deploy/qr-lan/proxy.json), [fixture JWT, owner và thu hồi](../backend/qr-lan-startup.test.js), [xử lý mất phản hồi QR](../tests/device-enrollment-ui.test.mjs) và [runner di động](../tests/device-mobile-browser.cjs).

## E. Kế hoạch nghiệm thu sau phê duyệt

1. **Điều kiện vào.** Hai build và bốn ca trình duyệt đã đạt trên Windows ngoài sandbox. Cần phê duyệt riêng hai FQDN nội bộ, CA/SAN, Caddy và quy tắc firewall giới hạn VLAN. Trước khi mở truy cập cần xác minh đúng instance, manifest, SQLite/IAM/audit, backup và cách đóng cổng LAN. Copy-Dev giữ nguyên issuer và dữ liệu.
2. **Hai điện thoại.** Với một Android Chrome và một iPhone Safari thật, ghi phiên bản OS/browser, mở đúng Web/IAM bằng HTTPS tin cậy trên Wi-Fi thử. Dùng hai chủ sở hữu giả. Kiểm login đúng chủ, callback gốc, logout, hết phiên và từ chối sai issuer. Chỉ lưu kết quả đã lọc. Không lưu query OIDC, cookie, token, QR hoặc tọa độ thật trong báo cáo.
3. **QR.** Cấp QR từ tài khoản A, kiểm B bị từ chối, A liên kết được. Quét QR cũ sau cấp lại, QR đã dùng và QR quá 180 giây. Kiểm challenge tối đa 60 giây, private key không xuất được, còn dùng sau reload. Thử mất phản hồi ở complete, xác nhận không tạo hai liên kết. Revoke credential rồi revoke thiết bị theo ca riêng. Kiểm `PENDING/LINKED/REVOKED`, audit và quyền owner ở cả hai máy.
4. **Chấm công và IP.** Chấm vào/ra một ca tổng hợp, so giờ server, chủ sở hữu, kết quả trùng và request ID. Express tin proxy loopback, mẫu Caddy đặt lại `X-Forwarded-For` từ peer trực tiếp. Đối chiếu địa chỉ quan sát tại proxy với audit Backend, gồm trường hợp đổi Wi-Fi, NAT hoặc IPv6. Sai địa chỉ hay không chứng minh được ranh giới proxy thì chặn hạng mục IP. Không dùng IP để xác nhận danh tính, thiết bị hoặc khoảng cách.
5. **Vị trí và 10 m là hạng mục cần thiết kế riêng.** Trước khi thử, duyệt điểm chuẩn, mục đích, bằng chứng bổ trợ, cách khiếu nại, quyền xem và thời hạn xóa. Chỉ xin quyền ở thao tác chấm công do người dùng chủ động, lấy tối đa một mẫu cho lần bấm. Thử cả từ chối quyền, mất tín hiệu, vị trí gần đúng, mẫu cũ và timeout. Không theo dõi nền/liên tục. Dùng kết quả tổng hợp khi báo cáo. Geolocation có thể dùng nhiều nguồn và thiết bị có thể bỏ qua yêu cầu độ chính xác cao. Tín hiệu GPS trong nhà hoặc gần công trình có thể sai đáng kể. [W3C Geolocation](https://www.w3.org/TR/geolocation/) · [GPS.gov về độ chính xác](https://www.gps.gov/gps-accuracy)
6. **Tiêu chí cho thử nghiệm khoảng cách.** Tại các điểm tham chiếu đã đo trong nhà và ngoài trời, thử rõ trong, sát và ngoài 10 m trên cả hai máy. Đối chiếu khoảng cách server tính (`d`), sai số máy báo (`a`), độ mới mẫu và sai số điểm chuẩn. Ví dụ `d=8 m, a=6 m` phải là *không đủ bằng chứng*. Ngay cả khi `d + a ≤ 10 m`, đây chỉ là chỉ báo phù hợp với phạm vi. Dữ liệu do client cung cấp và bán kính sai số chưa chứng minh được sự hiện diện. Phải có chính sách bổ trợ hoặc rà soát thủ công được duyệt trước khi dùng kết quả để quyết định chấm công. Khi chưa đáp ứng thì giữ **NO-GO cho điều kiện 10 m**.

## F. Phạm vi, quyết định và bước tiếp theo

Trong lượt sandbox 2D trước đây, tệp tạo mới gồm `tests/unified-artifact.mjs`, `tests/unified-artifact.test.mjs` và báo cáo này. Tệp cập nhật khi đó gồm `tests/copy-dev-build.mjs`, `tests/qr-lan-build.mjs`, `scripts/test_profile_upgrade.py` và checkpoint cuối `docs/PROJECT_CONTEXT.md`. Dữ liệu dùng cho test thuộc các thư mục fixture mới và SQLite tổng hợp.

Đối chiếu SHA-256 cho 437 tệp ngoài danh sách thay đổi trong tập kiểm kê cho kết quả khớp, gồm Git index, env/manifest Copy-Dev và seal hiện có. Phần lịch sử của checkpoint khớp từng byte. Các thư mục build/cache được theo dõi và web root LAN đều có 0 tệp trước và sau lượt thử.

**Lệnh đối chiếu Windows.** Người vận hành đã chạy hai lệnh Python này trong PowerShell 5.1 ngoài sandbox. Đoạn sau lưu cách tái lập cho lần hồi quy sau.

~~~powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
python -I -B scripts/test_profile_upgrade.py
$profileExit = $LASTEXITCODE
python -I -B scripts/test_device_web.py
$deviceExit = $LASTEXITCODE
Write-Output "profile=$profileExit device=$deviceExit"
~~~

**GO để chốt xác minh Windows 2D. NO-GO cho triển khai HTTPS LAN thật.** Phần còn lại là phê duyệt hạ tầng, nghiệm thu OIDC/QR trên hai điện thoại vật lý và đánh giá riêng chính sách chấm công. Bằng chứng khóa mới tại từng lần chấm và đánh giá vị trí 10 m đều chưa triển khai. Lượt cập nhật sau báo cáo Windows chỉ sửa tài liệu. [Kế hoạch 6B.2E.2E và các điểm cần phê duyệt](KE_HOACH_6B_2E_2E_HTTPS_LAN_VA_CHAM_CONG.md) · [Runbook khôi phục](../deploy/qr-lan/README.md)

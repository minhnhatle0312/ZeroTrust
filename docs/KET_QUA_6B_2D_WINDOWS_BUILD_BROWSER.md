# 6B.2D — Build Web Unified và kiểm thử trình duyệt trên Windows

Ngày 22/11/2026, workspace `D:\ZeroTrust - Copy`. **Hồi quy ứng dụng đạt 494 PASS. Build Vite chuẩn và 4 bài browser còn BLOCKED.** Phạm vi gồm Web Unified, HTTP/SQLite fixture và công cụ kiểm thử Windows. Android, iPhone và IAM vận hành chưa được nghiệm thu.

## 1. Môi trường và chẩn đoán

| Thành phần | Kết quả quan sát |
|---|---|
| Windows x64 | Node `24.22.0` tại `D:\node\node.exe`, npm `11.19.1` tại `D:\node\npm.cmd` |
| Toolchain thực tế | Vite `6.4.4`, esbuild và executable win32-x64 `0.25.12`, plugin React `4.7.0`, Rollup `4.64.6`. Các phiên bản này khớp lockfile Unified. Resolver của dự án chọn `web-a/node_modules` vì Unified thiếu bản cài riêng. |
| Browser | Chrome `157.0.8103.79` có executable tại `C:\Program Files\Google\Chrome\Application\chrome.exe`. Gói Playwright Python `1.64.0`, driver JS được các runner nạp là `1.64.0-beta-1791568591000`. Driver yêu cầu WebKit `2370`; file `.tools/browsers/webkit-2370/Playwright.exe` vắng mặt. |

Cùng tham số `--version`, dùng đường dẫn tuyệt đối tới Node và esbuild trong `web-a/node_modules/@esbuild/win32-x64`. Cả hai file tồn tại, đọc được ACL, khởi chạy trực tiếp thành công. Phép thử thay đổi riêng stdio cho kết quả sau trên **cả hai** executable.

| Từ Node trên Windows | Kết quả |
|---|---|
| `spawnSync` với `ignore` hoặc `inherit` | Mã thoát 0 |
| `spawnSync` với cả ba stream dùng `pipe` | `EPERM` |
| Chỉ một trong stdin, stdout, stderr dùng `pipe`, hai stream còn lại dùng `ignore` | `EPERM` ở cả ba trường hợp |

Kết quả lặp lại tại thư mục dự án với môi trường kế thừa, với môi trường rút gọn và với cwd là thư mục fixture trong workspace. `PATH`, `SystemRoot`, `TEMP`, `TMP` có mặt trong môi trường ban đầu. `NODE_OPTIONS` và `ESBUILD_BINARY_PATH` không được đặt. Hai truy vấn chỉ đọc vào Code Integrity/Operational và AppLocker/EXE and DLL trong cửa sổ 15 phút trả về `NoMatchingEventsFound`. **Đã khoanh vùng được điều kiện kích hoạt lỗi. Chưa xác định được chính sách Windows hoặc thành phần sandbox cụ thể trả về EPERM.**

## 2. Build Vite chuẩn

| Đường chạy | Kết quả mới |
|---|---|
| `npm.cmd run build` tại Unified, với PATH bình thường của môi trường thử | npm đọc được script nhưng không tìm thấy shim `vite`. Checkout này có shim trong `web-a/node_modules/.bin`. |
| Cũng lệnh npm đó, thêm đúng `.bin` nói trên vào PATH **riêng của tiến trình thử** | npm tìm được Vite. Loader mặc định dừng khi mở dịch vụ esbuild để đọc cấu hình, `spawn EPERM`. Gọi trực tiếp Vite CLI cùng phiên bản cho kết quả giống nhau. |
| Vite CLI với `--configLoader native` | Đọc được config. Stack chỉ ra `commonjs--resolver → windowsSafeRealPathSync → optimizeSafeRealPathSync → exec("net use") → spawn EPERM`. |
| Vite build API, config Unified thật và output fixture mới | `web-unified BUILD BLOCKED: spawn EPERM (commonjs--resolver)`, exit 1. Các lượt CLI ở trên không sinh `index.html` trong thư mục output mới. |

Đã bổ sung `--build-only` cho runner Windows. Runner lấy Vite từ cùng cây dependency mà Unified sử dụng và gọi Vite build với plugins, entry và cấu hình Unified. Output nằm trong thư mục kiểm thử riêng. Lỗi spawn trả về exit code khác 0 và có tên giai đoạn khi xác định được. [Runner Python](../scripts/test_profile_upgrade.py) · [Runner Vite](../tests/copy-dev-build.mjs) · [Cấu hình Vite Unified](../web-unified/vite.config.mjs) · [Resolver dependency](../web-unified/dependencies.mjs)

## 3. Chrome, WebKit và thay đổi runner

Driver đi kèm thêm đối số tắt sandbox khi `chromiumSandbox` khác `true`. Hai runner desktop trước đây bỏ trống tùy chọn. Bản sửa chỉ thêm `chromiumSandbox:true` vào lệnh launch Chrome ở mỗi runner. Giữ nguyên executable, assertions, dữ liệu giả, tuyến thử và điều kiện theo vai trò. Runner di động đã bật tùy chọn từ trước. [Runner hồ sơ](../tests/profile-browser.cjs) · [Runner Unified](../tests/unified-browser.cjs) · [Runner di động](../tests/device-mobile-browser.cjs)

| Bài browser | Kết quả | Điểm dừng |
|---|---|---|
| Profile/HR desktop | BLOCKED | esbuild spawn EPERM khi dựng fixture, trước khi mở Chrome |
| Unified desktop | BLOCKED | esbuild spawn EPERM khi dựng fixture, trước khi mở Chrome |
| Pixel 7 mô phỏng, Chrome | BLOCKED | CLI dựng được fixture. Playwright trả `BLOCKED_BROWSER_SPAWN_EPERM`. Thử launch Chrome độc lập với sandbox bật cũng trả `spawn EPERM`. |
| iPhone 13 mô phỏng, WebKit | BLOCKED | Playwright trả `BLOCKED_WEBKIT_NOT_INSTALLED`. Chưa tải hoặc cài engine. |

Cả bốn bài đều trả mã lỗi trước assertion DOM. Hai bài desktop chưa cung cấp kết quả RBAC hay tương tác trên trình duyệt. WebKit mô phỏng cũng cần phân biệt với Safari trên iPhone vật lý.

## 4. Kết quả hồi quy đợt này

| Bộ kiểm thử | PASS | FAIL nghiệp vụ | SKIP | BLOCKED |
|---|---:|---:|---:|---:|
| Toàn bộ 25 file Backend, gồm API Policy, bốn role, quản trị, Device Registry/API, QR và credential | 386 | 0 | 0 | 0 |
| Ba phép thử HTTP bổ sung cho Auditor, SQLite trong bộ nhớ và upstream Audit giả | 3 | 0 | 0 | 0 |
| 10 suite Web unit | 100 | 0 | 0 | 0 |
| Render React trong Node | 5 | 0 | 0 | 0 |
| Profile, Unified và hai browser di động mô phỏng | 0 | 0 | 0 | 4 |
| **Tổng, mỗi ca tính một lần** | **494** | **0** | **0** | **4** |

Build Vite **BLOCKED**, tính riêng. Kiểm tra cú pháp runner JS/Python và bước kiểm tra JSX của dự án đạt. Ở lượt Backend đầu, thư mục fixture tạo bằng `tempfile.mkdtemp()` dẫn đến 28 ca lỗi với các dấu hiệu như mkdir/mkdtemp EPERM hoặc SQLite không mở được file. Đã chạy lại đủ 25 file bằng thư mục mới tạo theo cơ chế `mkdir` mặc định của runner dự án, cùng preloader chặn DB và mạng vận hành. Kết quả cuối là 386/386. Tổng trên chỉ tính lượt xác minh cuối.

- **RBAC.** API Policy kiểm JWT và từ chối vai trò ngoài phạm vi. Bốn vai trò đi qua các API thiết bị của chủ sở hữu. Bốn suite Device Registry, API, Enrollment và Credentials đạt 33/33, gồm quyền sở hữu, replay, cạnh tranh hoàn tất, thu hồi và rollback. [API Policy](../backend/api-policy.test.js) · [Device API](../backend/device-api.test.js) · [Enrollment](../backend/device-enrollments.test.js)
- **Auditor.** Ba phép thử HTTP riêng xác nhận API chuyển tiếp nhãn detection với actor là Auditor đến upstream giả, lưu người tạo đợt rà soát và ghi khuyến nghị vào SQLite fixture. Vai trò nhân viên giữ nguyên sau khuyến nghị. Chưa kiểm tra PostgreSQL Audit thật.
- **Web Unified.** Các suite đạt gồm profile 5, Unified 20, device UI 14, workspace 7, auth 25, API client 4, session 6, frontend 4, security view 8 và incident editor 7. Có đối chiếu 29 trang cũ theo bốn vai trò, đích thông báo vòng đời `security/governance`, lỗi phiên, deep link và lối tắt quản trị tài khoản từ sự cố. Năm ca render kiểm nội dung component. [Hồi quy Unified](../tests/unified.test.mjs) · [Hồi quy QR trên Web](../tests/device-enrollment-ui.test.mjs)

## 5. Chạy tiếp trên Windows runner đã được phép

Chạy trong PowerShell thường, dùng cùng checkout. Lệnh build độc lập dùng dependency cục bộ đã xác minh. Chạy riêng từng lệnh và giữ exit code của từng bước.

```powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
node -e "const {spawnSync}=require('node:child_process'); for(const stdio of ['ignore','pipe']) {const r=spawnSync(process.execPath,['--version'],{stdio}); console.log(stdio,r.error?.code??r.status)}"
python -I -B scripts/test_profile_upgrade.py --build-only
python -I -B scripts/test_profile_upgrade.py
python -I -B scripts/test_device_web.py
```

Điều kiện đóng 6B.2D về runtime là build chuẩn exit 0 có `index.html` và assets mới, sau đó hai runner desktop và hai ca di động đi tới assertion với exit 0. Trên máy có thể chạy Node, nếu vẫn thiếu WebKit thì cần duyệt cấp đúng revision 2370 vào cache browser của dự án. Nếu pipe vẫn trả EPERM trên Windows runner đó, đối chiếu nhật ký bảo vệ với thời điểm thử trước khi quyết định bước tiếp theo. Đợt này chỉ sửa runner kiểm thử và tài liệu.

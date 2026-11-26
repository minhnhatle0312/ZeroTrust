# 6B.2B — Quản lý và liên kết thiết bị trên Web Unified

**585 PASS trên unit, render React và fixture. 0 FAIL nghiệp vụ, 0 SKIP. 4 bài trình duyệt BLOCKED.** Build Vite chính thức cũng bị chặn trong sandbox. Trạng thái sử dụng QR trên điện thoại tại deployment Copy-Dev hiện tại là **NOT CONFIGURED**.

## Chức năng và API

Bốn vai trò vào **Thiết bị của tôi** từ điều hướng Unified tại `#/work/devices`. Danh sách hiển thị tên, nền tảng tự khai, ngày đăng ký và trạng thái do Backend trả về. Người dùng xác nhận khi đổi tên, thu hồi khóa hoặc thu hồi thiết bị. PENDING cho phép cấp QR khi đủ điều kiện HTTPS. LINKED cho biết đã chứng minh quyền giữ khóa. REVOKED là trạng thái kết thúc. Quyết định chủ sở hữu, phiên, phiên bản, hạn dùng và audit nằm tại Backend.

| Thao tác giao diện | API hiện có |
|---|---|
| Liệt kê và đăng ký | `GET /api/me/devices` và `POST /api/me/devices` |
| Đổi tên và thu hồi thiết bị | `PATCH /api/me/devices/:id` và `POST /api/me/devices/:id/revoke` |
| Cấp hoặc cấp lại mã | `POST /api/me/devices/:id/enrollments` |
| Kiểm tra QR và chủ sau đăng nhập | `POST /api/me/device-enrollments/inspect` |
| Gửi public JWK và nhận thử thách | `POST /api/me/device-enrollments/challenge` |
| Xác nhận chữ ký | `POST /api/me/device-enrollments/complete` |
| Đọc lại trạng thái khi phản hồi hoàn tất bị mất | `GET /api/me/devices/:id` |
| Thu hồi khóa đang hoạt động | `POST /api/me/devices/:id/credentials/:keyId/revoke` |

**Trên máy cấp mã.** Backend trả một tham chiếu ngẫu nhiên dùng một lần và hạn 180 giây. Unified kiểm tra đích, dựng QR ngay trong trình duyệt và hiển thị thời gian còn lại. Mã chứa đúng origin đã cấu hình và đường dẫn `/enroll#r=<reference>`. Cấp lại vô hiệu hóa mã trước tại Backend. Ẩn mã trên màn hình chỉ dừng hiển thị.

**Trên điện thoại.** Điểm nhận xóa fragment khỏi thanh địa chỉ bằng `history.replaceState` trước khi khởi tạo phiên OIDC. Tham chiếu nằm tạm trong `sessionStorage` của tab để vượt qua lần chuyển hướng. AuthGate chỉ nhận tên trang trả về đã cho phép. Callback đăng nhập tiếp tục dùng đường dẫn gốc hiện hành. Backend kiểm tra chủ sở hữu trước khi trả tên thiết bị. Sau khi xem đúng tài khoản và tên thiết bị, người dùng chủ động bấm **Xác nhận liên kết**.

**Khóa.** Web Crypto sinh cặp ECDSA P-256. Ứng dụng chỉ xuất public JWK. Private CryptoKey có `extractable=false`, được ghi vào IndexedDB, chờ commit và đọc lại để ký đúng chuỗi thử thách của Backend. Mỗi lượt có ID khóa cục bộ riêng, tránh ghi đè khóa khi hai tab thao tác đồng thời. Khi Backend xác nhận, ứng dụng lưu thêm credential ID vào cùng bản ghi. [Web Cryptography](https://www.w3.org/TR/webcrypto/) · [Indexed Database API](https://www.w3.org/TR/IndexedDB-3/)

**Mất kết nối hoặc mất khóa.** Nếu phản hồi hoàn tất có thể đã mất sau khi server commit, ứng dụng giữ khóa của lượt đó, đọc trạng thái thiết bị qua GET khi phiên còn hợp lệ và yêu cầu người dùng đối chiếu. Ứng dụng không phát lại POST hoàn tất và không gán một credential ID chỉ từ trạng thái LINKED của thiết bị. Khi mất khóa do xóa dữ liệu, đổi trình duyệt hoặc không xác định được khóa nào đã liên kết, chủ thiết bị có thể thu hồi khóa qua danh sách rồi cấp QR mới. Thu hồi thiết bị kết thúc cả hồ sơ. Hạn dùng và hiệu lực luôn được Backend kiểm lại.

## Kiểm thử và bằng chứng

| Nhóm | PASS | FAIL nghiệp vụ | SKIP | BLOCKED |
|---|---:|---:|---:|---:|
| Toàn bộ 25 suite Backend, SQLite và IAM fixture | 386 | 0 | 0 | 0 |
| Copy-Dev Python và guard identity bindings trên fixture | 94 | 0 | 0 | 0 |
| Web unit, gồm 14 test điều hướng thiết bị, QR, mô phỏng Keycloak, lưu khóa và phục hồi | 100 | 0 | 0 | 0 |
| Render HTML từ component React thật trong Node | 5 | 0 | 0 | 0 |
| Browser hồ sơ/HR và Unified của 6B.3A | 0 | 0 | 0 | 2 |
| Browser di động mô phỏng Pixel 7 và iPhone 13 | 0 | 0 | 0 | 2 |
| **Tổng** | **585** | **0** | **0** | **4** |

- Test tích hợp mới dùng bộ điều khiển Web với Express, JWT RS256, Web Crypto và SQLite fixture. Đúng chủ chứng minh khóa thành công. Sai chủ, mã cũ sau cấp lại và mã đã dùng đều bị từ chối. Các test Backend sẵn có bao phủ hết hạn, đổi phiên, version conflict, tranh chấp hoàn tất và thu hồi. Hồi quy 6B.3A bao gồm 116 tổ hợp trang–vai trò trước hợp nhất.
- Test unit dùng adapter IndexedDB giả lập với structured clone của CryptoKey thật. Có ca transaction abort, khóa đọc lại bị thiếu và từ chối xuất private JWK. Test QR đối chiếu ma trận module với kết quả encoder gốc cho một URL tổng hợp. Test SSR xác nhận nội dung và nút xuất hiện theo từng trạng thái. Quét bằng camera, IndexedDB sau reload trên trình duyệt di động và OIDC vận hành thực tế còn **NOT VERIFIED**.
- Trên Windows, cả Node và esbuild CLI chạy `--version` được với `stdio=ignore` nhưng `spawnSync` có pipe nhận `EPERM`. Dựng fixture bằng CLI esbuild chạy trực tiếp trong thư mục test thành công. Toàn bộ entry Unified cũng bundle được bằng CLI với cấu hình công khai của fixture. Build Vite chuẩn dừng ở `commonjs--resolver` với `PLUGIN_ERROR` chứa `spawn EPERM`. Các bước build được tính riêng khỏi số test.
- Hai runner cũ dừng ở esbuild. Runner di động mới dựng xong bundle, nhưng Playwright không khởi chạy được Chrome vì `spawn EPERM` và thư mục browser của dự án thiếu WebKit. Bốn test báo lỗi môi trường trước assertion trên trình duyệt. Bằng chứng chưa xác định được chính sách hệ điều hành cụ thể gây từ chối.

### Chạy lại bằng PowerShell

Từ thư mục bản Copy, lệnh đầu chạy Web unit. Lệnh thứ hai render các trạng thái của component. Lệnh thứ ba dựng fixture và thử cả hai trình duyệt mô phỏng. Lệnh cuối chạy Unified với bốn vai trò và API giả lập.

```powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
python -I -B scripts/test_profile_upgrade.py --unit-only
python -I -B scripts/test_device_web.py --views-only
python -I -B scripts/test_device_web.py
python -I -B scripts/test_profile_upgrade.py --unified-browser-only
```

## Điều kiện nghiệm thu trên Android và iPhone

1. Chọn một origin HTTPS cố định mà cả máy cấp mã và điện thoại trên LAN truy cập được. DNS phải phân giải đúng. Chứng chỉ cần có tên phù hợp và chuỗi tin cậy trên cả hai điện thoại. Web server phải trả entry Unified cho đường dẫn `/enroll`, giữ nguyên fragment ở trình duyệt và phục vụ tài nguyên cùng ứng dụng.
2. Sau phê duyệt hạ tầng riêng, cần một cấu hình nhất quán cho origin Web, API và IAM dùng được qua HTTPS, issuer, danh sách CORS/origin và callback PKCE đã duyệt. Build hiện tại khóa Keycloak ở `http://localhost:18080` và API ở `http://localhost:13001`. Chỉ đặt biến build công khai `VITE_DEVICE_ENROLLMENT_ORIGIN` sẽ **không** làm deployment này sẵn sàng. Code kiểm tra origin đang mở khớp chính xác và loại endpoint loopback trước khi cho cấp QR. Đợt này không điều chỉnh các giá trị IAM đang vận hành.
3. Trên Android dùng Chrome, trên iPhone dùng Safari. Quét, đăng nhập và xác nhận trong cùng trình duyệt/tab. Kiểm tra TLS bằng chuỗi tin cậy bình thường, chủ khác bị từ chối, hết 3 phút, cấp lại, quét lại mã đã dùng, mất mạng sau khi gửi và thu hồi khóa. Kiểm tra thêm việc khóa còn dùng được sau reload và quy trình khôi phục sau khi xóa dữ liệu trình duyệt. Mô phỏng kích thước màn hình chưa chứng minh hành vi camera, chuyển ứng dụng hoặc lưu trữ trên máy thật. [Giới hạn mô phỏng của Chrome](https://developer.chrome.com/docs/devtools/device-mode)
4. QR có thể bị chụp lại và ứng dụng quét có thể giữ lịch sử. Giới hạn tác động bằng chủ đã xác thực, hạn ngắn và tiêu thụ một lần. Khóa thuộc origin và kho dữ liệu của trình duyệt. Private key không xuất được vẫn có thể được mã chạy cùng origin yêu cầu ký. Web Crypto trong luồng này không chứng thực phần cứng hoặc định danh duy nhất chiếc điện thoại. Trình duyệt có thể xóa dữ liệu theo chính sách lưu trữ. [Chính sách lưu trữ WebKit](https://webkit.org/blog/14403/updates-to-storage-policy/)

## File của đợt 6B.2B

| Nhóm | File |
|---|---|
| Giao diện và logic mới | `web-unified/src/Devices.jsx`, `web-unified/src/devices.css`, `web-unified/src/device-enrollment.mjs`, `web-unified/src/device-key-store.mjs` |
| Điểm vào và điều hướng đã cập nhật | `web-unified/src/main.jsx`, `web-unified/src/App.jsx`, `web-unified/src/routes.mjs`, `web-unified/index.html`, `web-unified/vite.config.mjs` |
| Encoder chạy cục bộ | `web-unified/vendor/qr-matrix.mjs`, `web-unified/vendor/QR-LICENSE.txt`. Nguồn là phần QRCode của Kazuhiko Arase trong qrcode-terminal 0.12.0 đi kèm npm cục bộ, đóng gói thành ES module. |
| Test mới | `tests/device-enrollment-ui.test.mjs`, `tests/device-views.test.jsx`, `tests/device-mobile-browser.cjs`, `tests/fixtures/device-ui.jsx`, `scripts/test_device_web.py` |
| Hồi quy đã cập nhật | `backend/device-enrollments.test.js`, `tests/unified-browser.cjs`, `scripts/test_profile_upgrade.py` |
| Tài liệu | `docs/KET_QUA_6B_2B_QR_WEB_UNIFIED.md`, `docs/PROJECT_CONTEXT.md` |

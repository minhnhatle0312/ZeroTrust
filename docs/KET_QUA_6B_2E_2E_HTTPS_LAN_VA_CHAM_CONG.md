# 6B.2E.2E — Chấm công bằng khóa thiết bị và chuẩn bị HTTPS LAN

**PASS trên Windows ngoài sandbox cho build và browser fixture của revision 2E. NO-GO cho mở HTTPS LAN hoặc tính công thật.** Người vận hành đã chạy hai lệnh dưới đây bằng Windows PowerShell 5.1. Lượt cập nhật 2F đối chiếu mã runner và kết quả người vận hành cung cấp.

| Lệnh người vận hành đã chạy | Kết quả trên Windows PowerShell 5.1 |
|---|---|
| `python -I -B scripts/test_profile_upgrade.py` | Tất cả nhóm unit, JSX, Browser Profile, Unified Browser và **2/2 build Vite** (Copy-Dev, QR-LAN) PASS. `build-both` và `web-unified BUILD PASS` là hai nhãn của cùng bước Copy-Dev. |
| `python -I -B scripts/test_device_web.py` | **8/8 PASS** gồm 6 ca Device UI, Pixel 7 Chromium mô phỏng và iPhone 13 WebKit mô phỏng. Runner di động đọc khóa sau reload và dùng khóa ký một lượt chấm công fixture. |

Người vận hành báo **0 FAIL, 0 BLOCKED** trong hai lệnh. Mốc trước đó **trong sandbox** là **584 PASS, 0 FAIL nghiệp vụ, 0 SKIP, 4 browser BLOCKED** cùng **2 build BLOCKED** tính riêng. Hai lượt có ca trùng nhau. Bảng mục E giữ số liệu gốc của sandbox. HTTPS LAN và cả hai điện thoại vật lý vẫn **CHƯA NGHIỆM THU**. [Runner profile](../scripts/test_profile_upgrade.py) · [Runner Device Web](../scripts/test_device_web.py) · [Assertion ký bằng khóa sau reload](../tests/device-mobile-browser.cjs)

## A. Hiện trạng đã đối chiếu

Web Unified có trang chấm công, luồng QR và kho CryptoKey IndexedDB. Backend có bộ kiểm JWT RS256, kiểm phiên/role/owner, Device Registry, credential P-256 và cơ chế `BEGIN IMMEDIATE` ghi dữ liệu cùng audit. Giữ API chấm vào/ra của Copy-Dev. QR-LAN dùng lại khóa đã liên kết nhưng yêu cầu một chữ ký mới cho từng lượt. Việc lập và duyệt đơn điều chỉnh vẫn đi qua workflow quản lý hiện có. Trước khi sửa đã chạy 13/13 ca QR và bộ kiểm mẫu LAN tĩnh. [API hiện có](../backend/app.js) · [Kế hoạch đã duyệt](KE_HOACH_6B_2E_2E_HTTPS_LAN_VA_CHAM_CONG.md)

## B. Xác thực và ghi công

| API QR-LAN | Dữ liệu và kết quả |
|---|---|
| `POST /api/attendance/challenge` | Nhận `action`, `credentialId` và tùy chọn `location`. Dùng JWT đã xác minh và `req.staff.id`. HTTP 201 cấp nonce 32 byte, nội dung cần ký và hạn sử dụng tối đa 60 giây, giới hạn thêm bởi hạn JWT và độ mới của mẫu đạt chuẩn. |
| `POST /api/attendance/check-in`, `POST /api/attendance/check-out` | Nhận đúng trường `challenge` và `signature`. Backend tự lấy khóa công khai từ credential còn hiệu lực. Đúng chủ, phiên, thiết bị, hành động và điều kiện ca thì lần lượt trả 201 hoặc 200 khi đã ghi công. Thiếu chữ ký, sai chủ, sai phiên, hết hạn, replay hoặc revoke đều không ghi công. |
| `GET /api/attendance` | Trả bảng công cá nhân. QR-LAN bổ sung `latestReview`, gồm loại thao tác và mã đối soát của lượt cần xác minh gần nhất trong ngày của chính người dùng. |

Chữ ký có miền riêng `ZeroTrust/attendance/v1`. Challenge gắn với issuer/deployment, phiên, chủ thể, thiết bị, credential, vào/ra, kết quả vị trí và hạn. SQLite chỉ giữ hash để tra nonce; điểm chuẩn tham gia tính hash phía máy chủ. Trong một giao dịch, Backend kiểm khóa và thiết bị, xác minh chữ ký, tiêu thụ challenge, xử lý lượt chấm và ghi audit. Lỗi ghi audit rollback cả challenge lẫn giờ công. Khi thiếu bằng chứng vị trí, một lượt đã ký trả **202 MANUAL_REVIEW**, có request ID để rà soát và chưa có giờ công. Sau mất phản hồi, người dùng tải lại bảng công để đối soát. [Bằng chứng khóa](../backend/attendance-proof.js) · [Giao dịch và API](../backend/app.js)

## C. Vị trí và giao diện

Trên QR-LAN, người dùng chọn chia sẻ một lần rồi bấm chấm công. Quyền chọn ban đầu tắt và được xóa sau mỗi lần dùng. Trình duyệt chỉ yêu cầu một mẫu mới. Nếu người dùng từ chối, Backend vẫn tiếp nhận lượt ký để rà soát. Tọa độ và độ chính xác chi tiết của người dùng được xử lý trong bộ nhớ. Bảng công, bảng challenge và audit không lưu tọa độ thô. Mã đối soát dùng audit hiện có. [Bộ điều khiển Web](../web-unified/src/attendance-proof.mjs) · [Giao diện vị trí](../web-unified/src/AttendanceLocation.jsx)

Backend tính khoảng cách mặt đất `d` tới điểm đã cấu hình. Với sai số máy báo `a` và sai số điểm chuẩn `b`, chỉ mẫu đủ mới có `d + a + b ≤ 10 m` mới đủ điều kiện vị trí cho thử nghiệm. Nếu `d − a − b > 10 m`, trả về phân loại ngoài phạm vi; nếu khoảng sai số cắt biên, phân loại chưa chắc chắn. Cả hai đều đi tới rà soát thủ công. Mẫu từ 30 giây trở lên, thời gian tương lai, vị trí không có hoặc sai số bằng 0 cũng không dùng để tự ghi giờ. Payload sai định dạng nhận HTTP 400. [Quy tắc vị trí](../backend/attendance-location.js)

Đã kiểm trong fixture tình huống bên trong, tại ngưỡng tính cả sai số, gần biên, bên ngoài, kém chính xác, thiếu quyền, mẫu cũ và mẫu tương lai. Chữ ký chỉ chứng minh quyền sử dụng khóa trình duyệt. Thiết bị có thể gửi vị trí sai; IP, chữ ký hay bán kính 10 m chưa đủ để kết luận người dùng hiện diện thực tế.

## D. Chuẩn bị HTTPS LAN

Mẫu proxy Web giới hạn quyền geolocation ở cùng origin. Tái sử dụng HTTPS ở cả hai chặng tới IAM LAN, callback gốc cố định, Code + PKCE S256, CORS một origin, Backend loopback và IAM/SQLite/Audit riêng. QR-LAN yêu cầu tệp riêng `backend/attendance-site.json` trong runtime root đã duyệt và schema `attendance_proofs`. Thiếu hoặc sai schema, sai điểm chuẩn khi kiểm lại, sai deployment hoặc bỏ chính sách trên DB có marker LAN đều chặn luồng khởi động liên quan. Schema chỉ cài trong transaction provision riêng. Lượt này chỉ tạo schema trong fixture. [Runbook và định dạng tệp điểm chấm](../deploy/qr-lan/README.md) · [Kiểm tra trước khi ghi](../backend/qr-lan-startup.js)

## E. Kết quả kiểm thử ban đầu trong sandbox

Windows trong sandbox, Node v24.22.0. Dùng khóa, danh tính, tọa độ và database tổng hợp. Các lần kiểm từng phần nằm trong hồi quy cuối và chỉ tính một lần.

| Bộ kiểm | PASS | BLOCKED | Phạm vi |
|---|---:|---:|---|
| `scripts/test_copy_dev_source.py` | 398 | 0 | 23 suite. Gồm 24 ca QR/khóa/chấm công và 33 ca startup QR-LAN. Fixture dùng Web Crypto, JWT ký thực, HTTP Express và SQLite. |
| Backend bổ sung qua `tests/isolated-node.cjs` | 32 | 0 | Bootstrap 23, directory schedule 3, retention 6. |
| `scripts/test_profile_upgrade.py` | 120 | 2 browser | Unit Web đạt, JSX đạt riêng. Browser Profile và Unified dừng khi esbuild tạo subprocess. |
| `tests/copy-dev-vite.test.mjs` | 3 | 0 | Kiểm cấu hình build cô lập. |
| `scripts/test_device_web.py` | 6 | 2 browser | Giao diện React đạt, gồm consent và mã đối soát. Pixel 7 Chromium và iPhone 13 WebKit dừng lúc khởi chạy browser. Đã bổ sung ca dùng khóa IndexedDB sau reload để ký lượt chấm; nhánh browser này chưa thực thi được. |
| `deploy/qr-lan/test_static.py`, `tests/test_copy_dev.py` | 18 + 7 | 0 | Kiểm cấu hình LAN/Copy-Dev, gồm từ chối cấp quyền geolocation cho mọi origin. |
| **Tổng ca** | **584** | **4 browser** | **0 FAIL nghiệp vụ, 0 SKIP.** |

Bộ kiểm mẫu `deploy/qr-lan/check_static.py` đạt `PASS STATIC_ONLY`; kiểm cú pháp Node cho 12 tệp đạt. Hai build Vite Copy-Dev và QR-LAN đều dừng ở `spawn EPERM`. Hai runner Python có browser trả exit 1. Không dùng build fixture, JSX hoặc kết quả Windows của revision 2D để đánh dấu browser/build revision 2E đạt. [Mốc Windows trước thay đổi](KET_QUA_6B_2E_2D_WINDOWS_VALIDATION.md)

Bằng chứng chấm công gồm hai yêu cầu hoàn tất đồng thời chỉ ghi một lần, từ chối chữ ký enrollment và challenge đã dùng, thu hồi thiết bị/khóa giữa hai bước, lỗi audit rollback, thiếu vị trí tạo đúng biên nhận. Trên hai SQLite fixture có cùng ID tài nguyên, test ký và ghi công ở LAN, kiểm DB Copy-Dev đối chứng giữ nguyên từng byte và đối chiếu request ID trong outbox. [Test API và controller](../backend/device-enrollments.test.js) · [Test hai deployment](../backend/qr-lan-startup.test.js)

## F. Phạm vi thay đổi và quyết định

| Phần | Tệp tạo hoặc cập nhật |
|---|---|
| Backend | `backend/attendance-proof.js`, `backend/attendance-location.js`, `backend/app.js`, `backend/server.js`, `backend/start-qr-lan.js`, `backend/qr-lan-startup.js` |
| Web Unified | `web-unified/src/attendance-proof.mjs`, `AttendanceLocation.jsx`, `Workspace.jsx`, `device-key-store.mjs` cùng thư mục |
| Cấu hình mẫu và hướng dẫn | `deploy/qr-lan/proxy.json`, `check_static.py`, `test_static.py`, `README.md` cùng thư mục |
| Kiểm thử | `backend/device-enrollments.test.js`, `backend/qr-lan-startup.test.js`, `tests/fixtures/profile-http.cjs`, `tests/fixtures/device-ui.jsx`, `tests/device-mobile-browser.cjs`, `tests/device-views.test.jsx` |
| Tài liệu | Báo cáo này và checkpoint bổ sung trong `docs/PROJECT_CONTEXT.md` |

Hai lệnh fixture dưới đây đã được người vận hành chạy thành công cho revision 2E. Lưu lại để tái lập sau thay đổi.

~~~powershell
python -I -B scripts/test_profile_upgrade.py
if ($LASTEXITCODE -ne 0) { throw 'Kiểm thử profile hoặc build chưa đạt' }
python -I -B scripts/test_device_web.py
if ($LASTEXITCODE -ne 0) { throw 'Kiểm thử thiết bị trên trình duyệt chưa đạt' }
~~~

**GO cho chuẩn bị nghiệm thu 2F. NO-GO cho mở LAN và tính công thật.** Điều kiện build/browser Windows của 2E đã đạt. Các điều kiện còn lại là phê duyệt mạng, TLS, IAM/DB tổng hợp, backup, điểm chuẩn và trách nhiệm rà soát; sau đó phải xác minh OIDC, QR, chữ ký, vị trí, audit và thu hồi trên cả hai điện thoại vật lý. [Trình tự cho người vận hành và phiếu nghiệm thu 2F](KET_QUA_6B_2E_2F_NGHIEM_THU_HTTPS_LAN.md)

# ZERO TRUST COPY-DEV
## TÀI LIỆU BÀN GIAO – HƯỚNG DẪN CLONE, CÀI ĐẶT, KIỂM THỬ VÀ PHÁT TRIỂN

**Mục đích:** Giúp người mới tiếp nhận dự án có thể hiểu kiến trúc, clone source, chuẩn bị môi trường, khởi chạy từng thành phần, kiểm tra chức năng và tiếp tục phát triển bằng ChatGPT/Codex.

**Repository:** https://github.com/minhnhatle0312/ZeroTrust <br>
**Workspace hiện tại:** `D:\ZeroTrust - Copy` <br>
**Branch dự kiến:** `test-copy-dev` <br>
**Keycloak Copy-Dev:** `http://localhost:18080/` <br>
**Realm:** `company-iam-copy-dev` <br>
**Client ID:** `employee-portal` <br>
**Audience:** `employee-api`

> Lưu ý: Tài liệu này mô tả trạng thái đã có bằng chứng trong quá trình phát triển. Không được coi một module tồn tại trong source hoặc một unit test PASS là bằng chứng chức năng đã nghiệm thu end-to-end.

---

# 1. TỔNG QUAN DỰ ÁN

ZeroTrust là hệ thống quản lý danh tính, phân quyền và nghiệp vụ nhân viên theo mô hình Zero Trust.

Các nhóm chức năng cần được kiểm tra:

- Đăng nhập và đăng xuất.
- Xác thực OIDC thông qua Keycloak.
- Phân quyền theo vai trò RBAC.
- Hồ sơ nhân viên.
- Quản lý nhân viên và nhóm.
- Quản lý thiết bị đăng nhập.
- Kiểm tra thiết bị và trạng thái tin cậy.
- Chấm công.
- Kiểm tra vị trí GPS.
- Bằng chứng chấm công.
- QR/LAN nếu được cấu hình và hỗ trợ.
- Nhật ký hoạt động và sự kiện bảo mật.
- Quản trị hệ thống.
- Báo cáo và giám sát.

## 1.1. Kiến trúc giao diện hiện tại

**Web A và Web B đã được hợp nhất thành một Workspace thống nhất.**

Giao diện hiện tại sử dụng:

`web-unified/`

Điểm vào giao diện chính đã được xác định:

`web-unified/src/Workspace.jsx`

Các module `web-a/` và `web-b/` vẫn tồn tại trong source. Không được mặc định rằng chúng là hai ứng dụng cần khởi chạy độc lập. Cần đọc cấu hình và dependency hiện tại để xác định chúng còn được sử dụng như module nguồn, thư viện hay ứng dụng cũ.

Người tiếp nhận phải ưu tiên chạy Workspace thống nhất theo cấu hình Copy-Dev.

## 1.2. Các thành phần chính

| Thành phần | Vai trò |
|---|---|
| Keycloak | Quản lý danh tính, đăng nhập và token |
| Backend | API, xác minh token và xử lý nghiệp vụ |
| Web Unified Workspace | Giao diện nhân viên và quản trị |
| Database | Lưu dữ liệu nghiệp vụ |
| QR/LAN modules | Các chức năng hỗ trợ liên quan đến QR/LAN |
| Scripts | Khởi tạo, kiểm tra và chuẩn bị môi trường |
| Tests | Kiểm thử độc lập và tích hợp |

Không tự ý thay đổi kiến trúc chỉ vì thấy các thư mục cũ còn tồn tại.

---

# 2. CẤU HÌNH COPY-DEV

## 2.1. Keycloak

Thông tin môi trường Copy-Dev đã được xác định:

- Base URL: `http://localhost:18080/`
- Admin Console: `http://localhost:18080/admin/`
- Realm: `company-iam-copy-dev`
- Issuer dự kiến: `http://localhost:18080/realms/company-iam-copy-dev`
- OIDC Client ID: `employee-portal`
- Audience: `employee-api`
- Client loại public: `true`

Cấu hình hợp đồng danh tính nằm tại:

`deploy/copy-dev/identity.contract.json`

## 2.2. Phân biệt Admin Console và ứng dụng nhân viên

Khi mở Keycloak Admin Console, có thể thấy client:

`security-admin-console`

Đây là client nội bộ phục vụ giao diện quản trị Keycloak.

**Không sử dụng `security-admin-console` làm client đăng nhập của Workspace.**

Ứng dụng Workspace sử dụng client:

`employee-portal`

Khi cấu hình OIDC, phải kiểm tra đúng realm, issuer, client ID, redirect URI và audience.

Không sao chép URL đăng nhập có các tham số tạm thời như:

- `state`
- `nonce`
- `code_challenge`
- `session_code`
- `tab_id`

Đây là dữ liệu của phiên đăng nhập, không phải cấu hình cố định.

## 2.3. Tài khoản và dữ liệu mẫu

Không mặc định tài khoản demo đã tồn tại hoặc đã đăng nhập được.

Cần kiểm tra:

1. Realm đã được tạo chưa.
2. Client `employee-portal` đã được tạo chưa.
3. Các realm role đã được tạo chưa.
4. Người dùng demo đã được tạo chưa.
5. Tài khoản có đang bị disabled không.
6. Người dùng có cần cập nhật mật khẩu lần đầu không.
7. Backend có chấp nhận issuer và audience hiện tại không.

Một số fixture trong `scripts/copy_dev_fixture.py` tạo user ở trạng thái `enabled=False` và yêu cầu `UPDATE_PASSWORD`.

Vì vậy, không được giả định chạy fixture xong là có thể đăng nhập ngay.

---

# 3. CẤU TRÚC SOURCE CẦN BIẾT

Các đường dẫn quan trọng:

| Đường dẫn | Nội dung |
|---|---|
| `web-unified/` | Workspace giao diện thống nhất |
| `web-unified/src/Workspace.jsx` | Thành phần giao diện chính |
| `web-unified/src/attendance-proof.mjs` | Module liên quan bằng chứng chấm công |
| `web-unified/dependencies.mjs` | Khai báo dependency của Workspace |
| `web-a/` | Source Web A cũ hoặc module được tái sử dụng |
| `web-b/` | Source Web B cũ hoặc module được tái sử dụng |
| `backend/` | Backend API |
| `backend/server.js` | Điểm khởi chạy backend |
| `backend/attendance-proof.js` | Logic liên quan bằng chứng chấm công |
| `backend/qr-lan-startup.js` | Thành phần khởi động liên quan QR/LAN |
| `deploy/copy-dev/` | Cấu hình môi trường Copy-Dev |
| `scripts/` | Script khởi tạo và kiểm tra |
| `docs/` | Tài liệu dự án và báo cáo |

Trước khi chỉnh sửa phải đọc:

- `AGENTS.md` nếu có.
- `README.md` nếu có.
- `docs/PROJECT_CONTEXT.md` nếu có.
- Tài liệu trong `deploy/copy-dev/`.
- Các package manifest và script chạy thực tế.

Không tự tạo lệnh chạy dựa trên suy đoán.

---

# 4. HƯỚNG DẪN CLONE PROJECT

## 4.1. Clone repository

Mở PowerShell:

```powershell
Set-Location D:\
git clone -b test-copy-dev https://github.com/minhnhatle0312/ZeroTrust.git ZeroTrust-Copy-Dev
Set-Location D:\ZeroTrust-Copy-Dev
```

Nếu branch chưa tồn tại trên GitHub, kiểm tra các branch:

```powershell
git ls-remote --heads https://github.com/minhnhatle0312/ZeroTrust.git
```

Không tự ý thay branch hoặc checkout sang branch khác mà không xác định đúng phiên bản cần bàn giao.

## 4.2. Kiểm tra source sau khi clone

```powershell
git status --short
git branch --show-current
git log -1 --oneline
```

Kiểm tra các thành phần:

```powershell
Test-Path web-unified/src/Workspace.jsx
Test-Path backend/server.js
Test-Path deploy/copy-dev/identity.contract.json
Test-Path scripts/copy_dev_prepare.py
```

Nếu thiếu file quan trọng, dừng lại và kiểm tra branch/commit.

## 4.3. Kiểm tra công cụ

```powershell
git --version
node --version
npm.cmd --version
python --version
docker version
docker compose version
```

Nếu dự án yêu cầu Docker, cần xác nhận Docker Engine thực sự hoạt động.

`docker version` chỉ hiển thị Client mà không có Server không có nghĩa Docker đã sẵn sàng.

Không xóa Docker volume hoặc database để xử lý lỗi môi trường.

---

# 5. CHUẨN BỊ MÔI TRƯỜNG

Trước khi chạy dự án, đọc các script:

- `scripts/copy_dev_prepare.py`
- Các script khởi tạo Copy-Dev liên quan.
- Các file `.env.example`.
- Các file cấu hình trong `deploy/copy-dev/`.

Nếu script chuẩn bị môi trường có hỗ trợ chế độ kiểm tra, hãy chạy chế độ kiểm tra trước.

Không tự tạo file `.env` với thông tin giả định.

Không đưa password, token, secret, private key hoặc dữ liệu cá nhân lên GitHub.

Không ghi thông tin đăng nhập thật vào báo cáo.

## 5.1. Các điều kiện phải xác nhận

- Node.js tương thích.
- Python tương thích.
- Dependencies đã cài.
- Docker Engine hoạt động nếu cần.
- Keycloak đã sẵn sàng.
- Realm đúng.
- Client đúng.
- Database đúng.
- Backend env đúng.
- Workspace env đúng.
- Redirect URI đúng.
- Issuer và audience thống nhất.

---

# 6. QUY TRÌNH KHỞI CHẠY

Không được đoán lệnh chạy khi chưa kiểm tra package scripts và README.

Người tiếp nhận cần xác định chính xác:

1. Lệnh chuẩn bị môi trường.
2. Lệnh khởi tạo Keycloak.
3. Lệnh khởi tạo database.
4. Lệnh chạy backend.
5. Lệnh chạy Workspace.
6. URL thực tế của từng dịch vụ.
7. Lệnh dừng dịch vụ an toàn.

Ưu tiên các script đã có trong repository và tài liệu Copy-Dev.

## 6.1. Kiểm tra cấu hình Vite

File liên quan:

`deploy/copy-dev/vite-config.mjs`

Cấu hình có sử dụng:

- Host giới hạn.
- Port cố định.
- `strictPort: true`.

Do đó nếu port bị chiếm, ứng dụng có thể không tự chuyển sang port khác.

Phải kiểm tra đúng port trong cấu hình hiện hành trước khi mở trình duyệt.

## 6.2. Kiểm tra Workspace

Workspace là giao diện hợp nhất.

Sau khi khởi động, cần kiểm tra:

- Trang đăng nhập.
- Trang chủ.
- Menu theo vai trò.
- Hồ sơ cá nhân.
- Các trang quản lý.
- Các trang chấm công.
- Các chức năng thiết bị.
- Các trang bảo mật.

Không hướng dẫn người mới mở riêng hai ứng dụng Web A và Web B nếu cấu hình hiện tại không yêu cầu.

---

# 7. KIỂM THỬ ĐĂNG NHẬP VÀ RBAC

## 7.1. Đăng nhập

Kiểm tra:

1. Mở Workspace.
2. Chuyển hướng tới đúng Keycloak realm.
3. Đăng nhập tài khoản được cấp.
4. Quay lại đúng redirect URI.
5. Workspace nhận trạng thái đăng nhập.
6. Backend xác minh token.
7. Đăng xuất.
8. Thử truy cập lại trang được bảo vệ.

Không dùng tài khoản quản trị Keycloak thay cho tài khoản nhân viên.

## 7.2. RBAC

Kiểm tra các nhóm vai trò:

- Admin.
- Manager.
- Employee.
- Auditor.

Các trường hợp cần kiểm tra:

| Trường hợp | Kết quả mong đợi |
|---|---|
| Chưa đăng nhập gọi API bảo vệ | 401 |
| Đăng nhập nhưng không đủ quyền | 403 |
| Đúng vai trò và quyền | 200 |
| Token sai issuer | Bị từ chối |
| Token sai audience | Bị từ chối |
| Token hết hạn | Bị từ chối |
| Người dùng bị vô hiệu hóa | Không được phép tiếp tục truy cập theo chính sách |

Phải kiểm tra cả giao diện lẫn backend.

Ẩn menu ở frontend không thay thế việc kiểm tra quyền tại backend.

---

# 8. KIỂM THỬ ĐĂNG KÝ THIẾT BỊ

Đây là hạng mục cần nghiệm thu riêng, không được suy luận từ việc người dùng đăng nhập thành công.

Cần xác định:

- API đăng ký thiết bị.
- Cấu trúc dữ liệu thiết bị.
- Cơ chế nhận diện thiết bị.
- Trạng thái thiết bị.
- Quy trình phê duyệt.
- Quy trình thu hồi thiết bị.
- Quy trình đăng nhập từ thiết bị mới.
- Nhật ký đăng ký và thay đổi thiết bị.

Các tình huống kiểm thử:

| Tình huống | Cần xác minh |
|---|---|
| Đăng nhập thiết bị lần đầu | Có tạo bản ghi thiết bị không |
| Thiết bị đã đăng ký | Có nhận diện đúng không |
| Thiết bị mới | Có yêu cầu xử lý theo chính sách không |
| Thiết bị bị thu hồi | Có bị từ chối không |
| Đăng xuất rồi đăng nhập lại | Trạng thái thiết bị có ổn định không |
| Thiết bị khác trình duyệt | Có được phân biệt đúng không |

Không được coi một mã định danh trình duyệt là bằng chứng phần cứng đáng tin cậy.

---

# 9. KIỂM THỬ GPS VÀ CHẤM CÔNG

Đây là phần cần ưu tiên nghiệm thu end-to-end.

Các module đã tìm thấy:

- `backend/attendance-proof.js`
- `web-unified/src/attendance-proof.mjs`

Các hàm liên quan đã được tìm thấy trong backend gồm:

- `attendanceProof`
- `issue`
- `consume`

Tuy nhiên, việc module tồn tại không chứng minh GPS và chấm công thật đã hoạt động hoàn chỉnh.

## 9.1. Các bước kiểm thử GPS

1. Cấp quyền vị trí cho trình duyệt.
2. Mở trang chấm công.
3. Kiểm tra trạng thái lấy vị trí.
4. Kiểm tra tọa độ nhận được.
5. Kiểm tra độ chính xác GPS.
6. Kiểm tra vị trí so với địa điểm làm việc.
7. Kiểm tra trường hợp người dùng từ chối quyền vị trí.
8. Kiểm tra trường hợp trình duyệt không lấy được vị trí.
9. Kiểm tra trường hợp độ chính xác không đạt yêu cầu.
10. Kiểm tra backend có tự xác minh dữ liệu hay chỉ tin dữ liệu frontend gửi lên.

Không được chỉ dựa vào tọa độ frontend gửi lên để kết luận người dùng thực sự đang ở địa điểm đó.

## 9.2. Các tình huống chấm công

| Tình huống | Kết quả cần xác minh |
|---|---|
| Đúng vị trí, đúng thời gian | Ghi nhận theo chính sách |
| Ngoài phạm vi | Từ chối hoặc xử lý theo chính sách |
| Không cấp quyền GPS | Thông báo rõ ràng |
| GPS không chính xác | Không được tự động coi là hợp lệ |
| Gửi lại bằng chứng cũ | Phải được xử lý chống phát lại |
| Gửi request lặp | Không tạo bản ghi trùng trái phép |
| Token hết hạn | Không cho ghi nhận |
| Không có quyền chấm công | Bị từ chối |

Phải kiểm tra dữ liệu thực tế trong database và nhật ký backend.

Không tự tạo dữ liệu chấm công thật trong database của người khác.

## 9.3. Tiêu chí nghiệm thu chấm công

Chỉ đánh dấu PASS khi:

- Người dùng đăng nhập thành công.
- Có quyền chấm công.
- GPS được xử lý đúng.
- Backend kiểm tra dữ liệu.
- Bằng chứng được xác minh.
- Database lưu kết quả đúng.
- Giao diện hiển thị đúng trạng thái.
- Nhật ký có thông tin cần thiết.
- Không tạo bản ghi trùng khi gửi lại request.

---

# 10. QR/LAN

Đã tìm thấy module:

`backend/qr-lan-startup.js`

Sự tồn tại của module hoặc các bài test QR-LAN không chứng minh QR chấm công đã được tích hợp hoàn chỉnh.

Cần kiểm tra riêng:

- QR được tạo từ đâu.
- QR có thời hạn không.
- Backend xác minh QR như thế nào.
- Có chống sử dụng lại không.
- QR có gắn với phiên hoặc địa điểm không.
- Workspace có hiển thị QR không.
- Người dùng quét QR có tạo được bản ghi hợp lệ không.
- Có ghi nhật ký sự kiện không.

Chỉ đánh dấu hoàn thành sau khi kiểm tra cả luồng frontend, backend và database.

---

# 11. LDAP / DIRECTORY SYNC

Trong `backend/server.js` đã tìm thấy cấu hình:

`directoryPeriodicEnabled=directoryScheduleEnabled(env.DIRECTORY_SYNC_ENABLED)`

File:

`deploy/copy-dev/backend.env.example`

đang thể hiện:

`DIRECTORY_SYNC_ENABLED=false`

Vì vậy, đồng bộ LDAP/directory đang được cấu hình tắt theo file ví dụ.

Không được kết luận LDAP đã kết nối thành công chỉ vì có mã nguồn xử lý.

Muốn nghiệm thu cần có:

- Máy chủ directory hợp lệ.
- Cấu hình kết nối.
- Tài khoản dịch vụ phù hợp.
- Kết quả đồng bộ.
- Nhật ký lỗi.
- Kiểm tra dữ liệu sau đồng bộ.

Không đưa mật khẩu directory vào repository hoặc báo cáo.

---

# 12. TÌNH TRẠNG KIỂM THỬ ĐÃ CÓ BẰNG CHỨNG

Một số nhóm unit/fixture test Copy-Dev đã được ghi nhận:

| Nhóm test | Kết quả đã ghi nhận |
|---|---:|
| `scripts/copy_dev_initialize.test.js` | 18 PASS |
| `backend/copy-dev-initialize.test.js` | 11 PASS |
| `backend/copy-dev-startup.test.js` | 7 PASS |
| `backend/copy-dev-migrate.test.js` | 12 PASS |
| **Tổng** | **48 PASS** |

Đây là kết quả được ghi nhận trong quá trình phát triển, không phải kết quả nghiệm thu lại trên mọi máy clone.

Một lần chạy sau đó gặp lỗi môi trường:

`spawn EPERM`

Do đó, người tiếp nhận phải chạy lại test trong môi trường của mình và lưu kết quả thực tế.

Các test độc lập không thay thế các bài kiểm thử:

- Keycloak thật.
- Đăng nhập OIDC thật.
- Backend thật.
- Database thật.
- Workspace trên trình duyệt.
- Đăng ký thiết bị.
- GPS thật.
- Chấm công end-to-end.

---

# 13. CÁC HẠNG MỤC CHƯA ĐƯỢC PHÉP KẾT LUẬN HOÀN TẤT

Từ bằng chứng hiện có, cần tiếp tục xác minh:

1. Đăng nhập thành công bằng tài khoản demo trên máy clone mới.
2. Tạo và kích hoạt người dùng demo.
3. Đăng ký thiết bị đầu tiên.
4. Kiểm tra thiết bị mới và thiết bị bị thu hồi.
5. GPS thực tế trên trình duyệt.
6. Xác minh vị trí ở backend.
7. Chấm công end-to-end.
8. Chống gửi lại bằng chứng chấm công.
9. QR chấm công end-to-end.
10. LDAP/directory sync với máy chủ thật.
11. Mở LAN có kiểm soát.
12. Kiểm tra bảo mật trước khi triển khai.

Trạng thái tham chiếu hiện tại:

- Có thể tiếp tục chuẩn bị nghiệm thu 2F.
- Chưa đủ bằng chứng để cho phép mở LAN.
- Chưa đủ bằng chứng để kết luận chấm công thực tế đã đạt.

---

# 14. QUY TẮC AN TOÀN KHI TIẾP NHẬN

Người tiếp nhận và Codex phải tuân thủ:

1. Không xóa database.
2. Không xóa Docker volumes.
3. Không tự ý reset Keycloak.
4. Không ghi đè `.env` đang có.
5. Không thay đổi dữ liệu người dùng.
6. Không commit secret.
7. Không force push.
8. Không tự ý xóa thư mục runtime.
9. Không sửa nhiều module cùng lúc khi chưa xác định nguyên nhân.
10. Không tuyên bố PASS khi chưa có log.
11. Không tuyên bố hoàn tất GPS/chấm công chỉ dựa trên unit test.
12. Không tự động mở dịch vụ ra LAN hoặc Internet.
13. Không chạy migration trên database thật nếu chưa xác định đúng môi trường.
14. Không dùng lệnh xóa dữ liệu để xử lý lỗi khởi động.

Trước khi chỉnh sửa phải kiểm tra:

```powershell
git status --short
git branch --show-current
git log -1 --oneline
```

Nếu có thay đổi chưa commit, phải bảo toàn.

---

# 15. QUY TRÌNH PHÁT TRIỂN BẰNG CODEX

Không yêu cầu Codex làm toàn bộ dự án trong một prompt duy nhất.

Chia công việc thành từng giai đoạn:

## Giai đoạn A – Khảo sát

- Đọc AGENTS.md.
- Đọc PROJECT_CONTEXT.md.
- Đọc README.
- Kiểm tra Git.
- Kiểm tra cấu hình.
- Xác định điểm chạy thật.
- Lập danh sách chức năng.
- Không sửa source.

## Giai đoạn B – Chuẩn bị clone

- Xác định dependencies.
- Xác định lệnh cài đặt.
- Xác định cấu hình Keycloak.
- Xác định cấu hình database.
- Xác định lệnh khởi chạy.
- Kiểm tra môi trường sạch.
- Không đụng dữ liệu thật.

## Giai đoạn C – Kiểm thử đăng nhập và RBAC

- Đăng nhập.
- Đăng xuất.
- Kiểm tra token.
- Kiểm tra role.
- Kiểm tra API 200/401/403.
- Lưu log.

## Giai đoạn D – Kiểm thử thiết bị

- Đăng ký thiết bị.
- Nhận diện thiết bị.
- Thu hồi thiết bị.
- Kiểm tra quyền.
- Kiểm tra nhật ký.

## Giai đoạn E – Kiểm thử GPS và chấm công

- Kiểm tra quyền GPS.
- Kiểm tra vị trí.
- Kiểm tra độ chính xác.
- Kiểm tra backend.
- Kiểm tra bằng chứng.
- Kiểm tra database.
- Kiểm tra chống phát lại.

## Giai đoạn F – Kiểm thử QR/LAN và directory

- Kiểm tra QR.
- Kiểm tra LAN.
- Kiểm tra directory sync.
- Kiểm tra quyền và nhật ký.

## Giai đoạn G – Hoàn thiện

- Sửa lỗi có bằng chứng.
- Chạy regression test.
- Kiểm tra build.
- Kiểm tra trình duyệt.
- Cập nhật tài liệu.
- Lập báo cáo nghiệm thu.

Sau mỗi giai đoạn phải có báo cáo gồm:

- Việc đã làm.
- File đã sửa.
- Lệnh đã chạy.
- Kết quả test.
- Lỗi còn lại.
- Rủi ro.
- Việc cần làm tiếp.

---

# 16. PROMPT BÀN GIAO CHO CHATGPT/CODEX

Sao chép toàn bộ prompt dưới đây cho người tiếp nhận:

---

Bạn là kỹ sư tiếp nhận dự án ZeroTrust Copy-Dev.

Repository:

https://github.com/minhnhatle0312/ZeroTrust

Branch dự kiến:

`test-copy-dev`

Hãy đọc toàn bộ tài liệu bàn giao này và các tài liệu gốc trong repository trước khi thực hiện.

## Mục tiêu

Giúp tôi clone, cài đặt, khởi chạy, kiểm thử và tiếp tục phát triển dự án trên máy của tôi.

## Kiến trúc cần tôn trọng

- Web A và Web B đã được hợp nhất thành một Workspace.
- Ưu tiên `web-unified/`.
- Điểm vào giao diện đã xác định là `web-unified/src/Workspace.jsx`.
- Không mặc định phải chạy Web A và Web B độc lập.
- Keycloak Copy-Dev sử dụng realm `company-iam-copy-dev`.
- OIDC client là `employee-portal`.
- Audience là `employee-api`.
- Không nhầm `security-admin-console` với client ứng dụng.

## Nguyên tắc làm việc

1. Khảo sát trước khi sửa.
2. Không giả định lệnh chạy.
3. Không tự tạo tài khoản hoặc mật khẩu giả rồi tuyên bố đăng nhập được.
4. Không xóa database.
5. Không xóa Docker volumes.
6. Không ghi đè `.env`.
7. Không force push.
8. Không commit secret.
9. Không sửa runtime hoặc dữ liệu thật khi chưa được cho phép.
10. Không tuyên bố GPS/chấm công hoàn tất khi chưa test end-to-end.

## Các mục tiêu phải đạt

- Clone thành công.
- Cài đặt dependencies.
- Khởi tạo môi trường Copy-Dev.
- Khởi chạy Keycloak.
- Khởi chạy backend.
- Khởi chạy Workspace.
- Đăng nhập OIDC.
- Kiểm tra RBAC.
- Kiểm tra đăng ký thiết bị.
- Kiểm tra GPS.
- Kiểm tra chấm công.
- Kiểm tra QR/LAN.
- Kiểm tra directory sync nếu có môi trường.
- Chạy regression test.
- Viết tài liệu hướng dẫn và báo cáo.

## Cách làm

Chia thành từng giai đoạn nhỏ.

Mỗi giai đoạn:

- Kiểm tra source.
- Đưa ra kế hoạch.
- Chỉ sửa các file cần thiết.
- Chạy test.
- Ghi kết quả.
- Không chuyển sang giai đoạn tiếp theo nếu giai đoạn trước có lỗi nghiêm trọng chưa giải quyết.

Nếu gặp lỗi môi trường, phải phân biệt lỗi môi trường với lỗi source.

Nếu thiếu cấu hình hoặc tài khoản, phải báo rõ điều kiện còn thiếu, không tự suy đoán.

Bắt đầu bằng **Giai đoạn A – Khảo sát read-only**. Chưa chỉnh sửa source, chưa ghi database và chưa khởi chạy dịch vụ cho đến khi đã báo cáo trạng thái môi trường.

---

# 17. MẪU BÁO CÁO NGHIỆM THU

## Thông tin lần kiểm thử

- Ngày:
- Máy kiểm thử:
- Windows:
- Node:
- Python:
- Docker:
- Git branch:
- Commit:

## Kết quả

| Hạng mục | PASS | FAIL | BLOCKED | Ghi chú |
|---|---|---|---|---|
| Clone source | | | | |
| Cài dependencies | | | | |
| Keycloak | | | | |
| Backend | | | | |
| Workspace | | | | |
| OIDC login | | | | |
| RBAC | | | | |
| Device registration | | | | |
| GPS | | | | |
| Attendance | | | | |
| QR/LAN | | | | |
| Directory sync | | | | |
| Regression tests | | | | |

## Lỗi còn lại

Ghi rõ:

- Mô tả lỗi.
- Các bước tái hiện.
- Log liên quan.
- File liên quan.
- Nguyên nhân đã xác nhận hoặc chưa xác nhận.
- Hướng xử lý.

## Kết luận

Chọn một trạng thái:

- GO: đủ điều kiện chuyển sang giai đoạn tiếp theo.
- CONDITIONAL GO: chỉ đạt một phần, có điều kiện.
- NO-GO: chưa được triển khai hoặc nghiệm thu.

Không đánh dấu GO nếu còn lỗi nghiêm trọng liên quan xác thực, phân quyền, dữ liệu hoặc chấm công.

---

# 18. KẾT LUẬN BÀN GIAO

Người tiếp nhận cần hiểu rõ ba điểm:

1. **Workspace:** Web A và Web B đã được hợp nhất thành một giao diện Workspace; cần chạy theo cấu hình hiện hành của `web-unified/`.
2. **Identity:** Copy-Dev sử dụng Keycloak tại port 18080, realm `company-iam-copy-dev`, client `employee-portal`, audience `employee-api`.
3. **Nghiệm thu:** Unit test PASS không đồng nghĩa đăng nhập, thiết bị, GPS và chấm công thực tế đã hoàn tất.

Ưu tiên đầu tiên là clone đúng branch, kiểm tra cấu hình và khởi chạy thành công trên máy mới. Sau đó mới nghiệm thu lần lượt đăng nhập, RBAC, thiết bị, GPS và chấm công.

**Nguyên tắc cuối cùng: Không đoán – Không phá dữ liệu – Không tuyên bố PASS khi chưa có bằng chứng.**

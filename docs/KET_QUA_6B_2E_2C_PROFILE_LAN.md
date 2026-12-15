# 6B.2E.2C — Profile QR-LAN độc lập cho Web Unified và Backend

**Đã hiện thực hai entrypoint và kiểm thử bằng fixture. NO-GO cho triển khai HTTPS LAN thực tế.** Có **564 test PASS, 0 FAIL nghiệp vụ, 0 SKIP và 4 test trình duyệt BLOCKED**. Hai lượt build production bằng Vite cũng **BLOCKED**. Chưa có artifact production mới đủ điều kiện phát hành.

## Hai profile hoạt động thế nào

| | Copy-Dev | QR-LAN |
|---|---|---|
| Build Web | Giữ nguyên script `build` và cấu hình mặc định. IAM `http://localhost:18080`, API `http://localhost:13001`, Web `http://localhost:15175`. | Script `build:qr-lan` gọi `vite.qr-lan.config.mjs`. Bắt buộc `ZT_APP_PROFILE=qr-lan`, manifest và `web-unified.env` cố định dưới `.local/qr-lan`. Năm trường public được đối chiếu. Vite bỏ qua các biến VITE khác của máy. |
| OIDC | Giữ cách init/login/logout hiện tại. | Kiểm origin của tài liệu trước khi khởi tạo adapter. Callback HTTPS duy nhất là gốc Web đã xác minh, kể cả init/check-sso, login hoặc logout từ deep link. Vẫn dùng Code + PKCE S256. API base rỗng để gọi cùng origin qua Caddy. |
| Output | Giữ nguyên thư mục build/cache của Copy-Dev. | Cache riêng, build theo deployment ID và build ID dưới `.runtime/qr-lan`. Khi build thành công, plugin phát sinh `qr-lan-build.json` với deployment, issuer và callback để đối chiếu trước khi phát hành. |
| Backend | Giữ lệnh cũ, guard manifest/DB và CORS Copy-Dev. Entry cũ từ chối selector môi trường khác trước khi nạp dotenv. | Entry `backend/start-qr-lan.js` chỉ đọc `.local/qr-lan/backend.env` và `manifest.json`. Bearer JWT kiểm RS256, public issuer, audience, client, expiry, subject và phiên. JWKS/Admin dùng transport HTTPS loopback riêng. Backend bind `127.0.0.1:33001`. |
| Dữ liệu | Giữ SQLite, admin client, nguồn audit và chính sách binding hiện có. | DB cố định `.local/qr-lan/backend/attendance.sqlite`. Manifest và bảng `qr_lan_identity` phải khớp project, realm, deployment ID và issuer. `audit_meta.instance` phải khớp ID nguồn audit. LAN dùng hồ sơ local tổng hợp. Từ chối seed ngoài dự kiến, provider LDAP, binding/batch ngoại lai hoặc marker Copy-Dev. |

Trước khi gọi IAM, Backend kiểm đường dẫn thật từ thư mục gốc đến file, hard link của file, WAL/SHM/journal, marker phục hồi, schema ứng dụng/thiết bị, integrity và FK. Endpoint discovery qua TLS nội bộ phải công bố đúng public issuer và URL token/JWKS của LAN. Admin API chỉ được dùng sau bước này. Mỗi staff được đối soát UUID, username, role, trạng thái và nguồn danh tính. CA bổ sung phải khớp CA đã nạp lúc khởi chạy Node. [Preflight LAN](../backend/qr-lan-startup.js)

Khi chuyển sang ghi, SQLite dùng `mode=rw` để chính SQLite từ chối tạo file mới nếu DB vừa biến mất. Backend kiểm lại manifest, file của handle, marker và roster. Trong transaction ghi đầu tiên, Backend kiểm lại trước khi xử lý action đang pending. Avatar đối chiếu riêng file của handle với đúng DB đã xác minh. Device API vẫn xác định owner từ staff đã xác thực. Một khóa chứng minh thành công chỉ đưa hồ sơ sang `LINKED`. [Điểm vào Backend](../backend/start-qr-lan.js) · [Guard avatar](../backend/avatars.js)

## Kết quả kiểm thử

| Bộ | PASS | FAIL nghiệp vụ | SKIP | BLOCKED |
|---|---:|---:|---:|---:|
| Backend, đủ 26 tệp test gồm cả bootstrap, retention, lịch LDAP, identity bindings, RBAC, avatar, thiết bị và QR | 416 | 0 | 0 | 0 |
| Unit Web/Profile/Unified, có 16 test profile Web QR-LAN | 116 | 0 | 0 | 0 |
| React Device UI trên fixture | 5 | 0 | 0 | 0 |
| Kiểm tra cấu hình Vite cũ của Web A/B | 3 | 0 | 0 | 0 |
| Kiểm tra tĩnh cấu hình Copy-Dev và QR-LAN | 24 | 0 | 0 | 0 |
| Trình duyệt desktop Profile/Unified, Pixel 7 Chromium và iPhone 13 WebKit mô phỏng | 0 | 0 | 0 | 4 |
| **Tổng test, mỗi ca tính một lần** | **564** | **0** | **0** | **4** |

- **30 test Backend QR-LAN** nằm trong dòng Backend. Có ca thiếu/sai issuer, CORS, selector, CA, đường DB, sai marker/instance, trộn binding, đổi manifest/roster, lỗi mở DB sau một kiểm tra file đã lỗi thời và dùng chung file qua hard link. Ca `--check-bootstrap` dùng chính entry LAN với IAM giả, kiểm việc gọi đúng transport và so byte DB trước/sau.
- **Bằng chứng cách ly qua HTTP.** Hai DB fixture trên đĩa có cùng staff ID và device ID. Token ký RS256 bằng cùng khóa fixture nhưng mang issuer Copy-Dev bị từ chối ở LAN. Đúng issuer và owner mới đọc/ghi được avatar, cấp QR, ký challenge P-256, hoàn tất liên kết, thấy `linked` rồi thu hồi thiết bị. Đọc thiết bị của owner khác trả 404. Bytes của DB đối chứng giữ nguyên và DB LAN có audit outbox. [Test Backend](../backend/qr-lan-startup.test.js)
- **Bằng chứng Web.** Test kiểm hợp đồng Vite, output riêng, allowlist trường public, guard origin thực, callback root và tham số adapter. Đổi issuer, realm, redirect, API base hoặc thiếu manifest bị chặn. JSX và 21 tệp JS/CJS/MJS đã kiểm cú pháp riêng. Checker mẫu trả `PASS STATIC_ONLY`. [Test Web](../tests/qr-lan-web.test.mjs)
- **Hai build Vite production** được gọi riêng cho Copy-Dev và QR-LAN bằng dữ liệu fixture. Cả hai dừng ở `spawn EPERM`. Bốn test browser cũng dừng lúc mở subprocess. Các runner trả mã khác 0. Các ca này được phân loại BLOCKED vì chưa đi đến bước xác minh chức năng. Kết quả browser Windows của đợt trước thuộc phiên bản trước bản vá này.

## Tệp thay đổi

| Nhóm | Tạo mới | Chỉnh sửa |
|---|---|---|
| Contract và build | `deploy/qr-lan/profile.cjs`, `web-unified/unified-build.mjs`, `web-unified/vite.qr-lan.config.mjs` | `web-unified/vite.config.mjs`, `web-unified/package.json` |
| Web/OIDC | `web-unified/src/identity-profile.mjs` | `web-unified/src/keycloak.js`, `web-unified/src/main.jsx`, `shared/auth.jsx`, `shared/auth-controller.mjs` |
| Backend | `backend/start-qr-lan.js`, `backend/qr-lan-startup.js` | `backend/server.js`, `backend/bootstrap.js`, `backend/copy-dev-startup.js`, `backend/store.js`, `backend/app.js`, `backend/avatars.js`, `backend/keycloak-admin.js` |
| Fixture và runner | `backend/qr-lan-startup.test.js`, `tests/fixtures/qr-lan.cjs`, `tests/qr-lan-web.test.mjs`, `tests/qr-lan-build.mjs` | `tests/isolated-node.cjs`, `scripts/test_copy_dev_source.py`, `scripts/test_profile_upgrade.py` |
| Hướng dẫn | Báo cáo này | `deploy/qr-lan/README.md`, chú thích trong `deploy/qr-lan/web-unified.env.example` và `backend.env.example` cùng thư mục, checkpoint cuối `docs/PROJECT_CONTEXT.md` |

Đối chiếu SHA-256 trước/sau ghi nhận **20 tệp hiện có được sửa, 11 tệp mới và 379 tệp giữ nguyên** trong tập kiểm tra. Danh sách thay đổi khớp bảng trên. Git index, env/manifest Copy-Dev, seal và toàn bộ phần lịch sử checkpoint trước 2C đều khớp bản đầu. Runner dùng dữ liệu tổng hợp, ghi fixture/output kiểm thử ở thư mục riêng. Không mở DB vận hành để nghiệm thu.

## Kiểm lại trên Windows và điều kiện triển khai

Chạy từ thư mục gốc bản Copy trên Windows runner cho phép subprocess tiêu chuẩn. Đây là các lệnh thử fixture, gồm cả build LAN bằng manifest tổng hợp.

~~~powershell
python -I -B scripts/test_copy_dev_source.py --suite qr-lan-startup
python -I -B scripts/test_profile_upgrade.py
python -I -B scripts/test_device_web.py
~~~

**Điều kiện GO.** Hai build chuẩn phải tạo được artifact, stamp QR-LAN khớp manifest và các runner browser phải hoàn tất trên mã hiện tại. Trước khi mở ingress còn cần phê duyệt provisioning IAM/DB thử, ACL của runtime root và manifest, kiểm chứng CA/SAN, FQDN, proxy, firewall, ranh giới VLAN và audit của đúng instance. Manifest là tệp vận hành tin cậy nhờ quyền ghi được kiểm soát. Nó không tự chứng minh nguồn gốc khi máy chủ hoặc tài khoản quản trị bị xâm phạm. Startup đòi đúng một CA bổ sung đã nạp và chỉ chấp nhận staff local tổng hợp cho LAN.

**NOT VERIFIED trên hạ tầng thật.** Chưa nghiệm thu native Caddy, DNS/TLS, Admin/JWKS qua mạng, cookie SSO, chính sách MFA, IndexedDB trên điện thoại sau reload hoặc luồng QR trên Android/iPhone vật lý. Dừng ở mã và fixture. Các bước mở dịch vụ, cấp chứng chỉ và thử trên mạng LAN cần phê duyệt riêng. [Runbook và rollback](../deploy/qr-lan/README.md)

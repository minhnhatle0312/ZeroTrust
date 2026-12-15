# 6B.3A — Bảo vệ tài khoản và điều hướng Web Unified

Ngày 22/11/2026. **PASS ở mức Backend fixture và Web unit. BLOCKED với hai bài trình duyệt. NOT VERIFIED trên hệ thống vận hành.** Phạm vi xuất phát từ [khảo sát RBAC và Web Unified](KHAO_SAT_RBAC_VA_WEB_UNIFIED.md).

## Quyền trước và sau

| Chức năng | Trước 6B.3A | Sau 6B.3A |
|---|---|---|
| Sửa danh tính, đổi role được phép, khóa/mở, thu hồi phiên, đặt lại mật khẩu, yêu cầu hoặc khôi phục MFA | Admin. Nhiều nhánh bảo vệ đích từ SQLite. Nhánh đối chiếu đã đọc thêm role IAM. | Vẫn chỉ Admin. Đích Admin ở SQLite **hoặc** có realm role hiệu lực `admin` tại Keycloak bị chặn. Đường ghi quản trị kiểm tra lại quyền hiện tại của người gọi. |
| Vòng đời Join, Change, Leave và đối chiếu lại | Admin lập, quyết định, thực thi. Một số quyết định dựa trên snapshot đích cũ. | Cùng quyền. Kiểm lại đích đã biết ở bước lập, duyệt, thực thi, khi worker xử lý và trước khi hoàn tất. Join kiểm định danh hồ sơ mới hoặc hồ sơ của đúng workflow khi thử lại. |
| Phê duyệt quyền bổ sung | Manager chỉ duyệt quyền báo cáo cho Employee cùng nhóm. Admin có phạm vi rộng hơn. Cấm tự duyệt. | Giữ phạm vi đó. Manager phải xác nhận vai trò đích tại IAM, Backend kiểm lại nhóm và trạng thái người duyệt trước khi lưu. Grant ứng dụng là đối tượng riêng với role quản trị IAM. |
| Tự phục vụ, hồ sơ nhân sự | Bốn role tự quản lý phiên của mình. Admin có API sửa các trường nhân sự được phép. | Chủ phiên và danh sách trường HR được giữ nguyên. Sửa thông tin liên hệ/chức danh trong bảng hồ sơ không cấp quyền thay đổi danh tính, role hay MFA. |
| Gán nhãn detection, tạo đợt rà soát, ghi khuyến nghị | Admin và Auditor đã có cả ba quyền. Ma trận hiển thị thiếu. | Cùng hai role. Ma trận mô tả đủ ba thao tác. Ghi khuyến nghị không thu hồi grant. |
| Device Registry và QR Enrollment | Mỗi role quản lý thiết bị của chính mình qua năm API registry và năm API enrollment/credential. Ma trận hiển thị thiếu. | Cả bốn role thấy phạm vi chính mình trong ma trận. PENDING chờ liên kết, LINKED đã chứng minh khóa, TRUSTED cần cơ chế phê duyệt riêng và chưa triển khai. |
| Thông báo vòng đời | Admin/Auditor mở từ Work có thể đi vào `work/governance`. Thông báo đã được đánh dấu đọc trước khi kiểm đích. | Từ Work hoặc Security, Admin/Auditor mở `security/governance`. Kiểm hồ sơ và tuyến trước khi đánh dấu đọc. Employee/Manager bị từ chối. |
| Lối tắt từ hồ sơ sự cố | Admin phải chuyển sang trang quản trị để tìm lại tài khoản. | Admin mở hộp thoại hiện có ngay trên hồ sơ khi Backend xác nhận đích. Employee, Manager, Auditor không có thao tác này. |

## Các quyết định bảo mật

- Backend đọc đúng subject và realm role hiệu lực qua `GET /users/{id}` và `GET /users/{id}/role-mappings/realm/composite`. Với LDAP đã liên kết, đối chiếu thêm provider và entry UUID. Xác minh lại binding và role SQLite sau bước bất đồng bộ. Quyết định dùng bằng chứng của thao tác hiện tại. Keycloak tính role hiệu lực qua các role được kế thừa. [Adapter của dự án](../backend/keycloak-admin.js) · [Keycloak 26.8.0, RoleMapperResource](https://github.com/keycloak/keycloak/blob/26.8.0/services/src/main/java/org/keycloak/services/resources/admin/RoleMapperResource.java)
- Đích được bảo vệ trả 403. Khi một phép đọc IAM bắt buộc thất bại hoặc bằng chứng vai trò thiếu, thao tác ban đầu dừng trước khi lập tác vụ hoặc áp dụng chặn cục bộ. Từ chối vẫn đi qua audit. Nếu lỗi đến sau khi một bước đã thực sự chạy, workflow dùng trạng thái đối chiếu hiện có và giữ biện pháp chặn đã áp dụng. Những thao tác IAM gồm nhiều lần ghi có kiểm tra lại trước từng lần ghi. [Kiểm tra đích](../backend/account-protection.js) · [Vòng đời](../backend/governance.js) · [Retry](../backend/week5.js)
- Đối chiếu LDAP sử dụng ràng buộc danh tính sẵn có trước khi áp dụng thay đổi cho hồ sơ. Không thêm lịch đồng bộ. Thu hồi phiên của chính chủ tiếp tục theo luồng tự phục vụ riêng.
- Khi mở thông báo, Unified đọc lại hồ sơ, giải đích theo role, đánh dấu đã đọc rồi mới điều hướng. Lỗi đọc hồ sơ, đích sai quyền hoặc lỗi PATCH đều được trả về giao diện. Các đích đã có như đơn, hồ sơ, yêu cầu quyền và cảnh báo giữ cách điều hướng cũ. [Router](../web-unified/src/routes.mjs)
- Lối tắt lấy `subject.userId` có trên sự cố và yêu cầu khớp ID trong danh sách tài khoản quản trị. Khi nhấn, gọi GET đối chiếu hiện có, kiểm lại danh tính và trạng thái, sau đó mở hộp thoại bằng state của React. Hash trình duyệt vẫn là đường dẫn sự cố. Đích thiếu ID, là chính người gọi, có role Admin hoặc đang bị giữ theo vòng đời sẽ không mở. [Chi tiết sự cố](../web-unified/src/IncidentWorkspace.jsx) · [Kiểm tra đích](../web-unified/src/security-data.mjs)

## Bằng chứng kiểm thử

| Nhóm | PASS | FAIL do assertion nghiệp vụ | SKIP | BLOCKED |
|---|---:|---:|---:|---:|
| Toàn bộ 25 file `backend/*.test.js` | 385 | 0 | 0 | 0 |
| 9 suite unit Web, gồm Unified, auth, phiên, API client và điều tra sự cố | 86 | 0 | 0 | 0 |
| Playwright Unified và trình duyệt hồ sơ/HR | 0 | 0 | 0 | 2 |
| **Tổng** | **471** | **0** | **0** | **2** |

Hai runner trình duyệt đều trả exit code 1, mỗi runner ghi một test failed. Cả hai dừng ở bước spawn esbuild trước khi chạy assertion trên DOM. Gọi tiến trình esbuild chỉ với `--version` từ Node 24.22.0 trên Windows x64 cũng nhận `EPERM`. Bằng chứng xác định lỗi tạo tiến trình con. Chính sách Windows hoặc sandbox cụ thể gây từ chối chưa được xác định. Kiểm tra cú pháp JSX và cú pháp runner đạt, tính riêng ngoài tổng test.

- API Policy Map trích từ Express có 106 route xác thực và hai GET công khai `/health`, `/ready`. Suite API gọi trực tiếp các route theo HTTP method với các role bị loại. Có 175 tổ hợp role–method–path bị loại bởi guard khai báo. Hồi quy kiểm tra quyền theo chủ, team, dữ liệu của người khác, role giả, trường ngoài danh sách cho phép, phiên và JWT. [API Policy test](../backend/api-policy.test.js)
- Các fixture mới kiểm tra Admin chỉ ở SQLite hoặc chỉ ở IAM, danh tính/nguồn không khớp, mất kết nối, role người gọi đã bị hạ, thăng role giữa hai lần ghi IAM, đổi nhóm khi xét grant, thăng quyền sau khi duyệt workflow và khi thử lại tác vụ partial. Có đường thành công khi đối chiếu hợp lệ trở lại. Test LDAP dùng ID staff và subject khác nhau. Fixture sử dụng SQLite, các suite tương ứng dùng JWT ký và adapter IAM giả.
- Web đối chiếu 29 trang trong snapshot Web A/B với bốn vai trò. **69 trường hợp được mở và 47 bị từ chối**. Test kiểm đích khi tải lại, deep link, phiên hết hạn, đích sai quyền, đọc thông báo lỗi và đích tài khoản đã đổi. Phần Work bao gồm hồ sơ, chấm công, bảng công, đơn, nhóm và phê duyệt. Phần Security bao gồm cảnh báo, sự cố, sự kiện, detection, audit, danh bạ, vòng đời và rà soát. 116 trường hợp này là kiểm tra hàm định tuyến. [Kiểm thử Unified](../tests/unified.test.mjs)
- Device Registry, Device API, credentials và enrollment đều chạy lại trên fixture, **32/32 PASS**. Phạm vi gồm ràng buộc chủ, phiên, trạng thái, version, replay, thu hồi và tranh chấp SQLite.

## File thay đổi trong đợt

| Nhóm | File |
|---|---|
| Backend | `backend/account-protection.js` (mới), `backend/app.js`, `backend/keycloak-admin.js`, `backend/identity-bindings.js`, `backend/operations.js`, `backend/governance.js`, `backend/directory.js`, `backend/week5.js` |
| Giao diện | `shared/operations.jsx`, `shared/week5.jsx`, `web-unified/src/routes.mjs`, `web-unified/src/security-data.mjs`, `web-unified/src/Workspace.jsx`, `web-unified/src/Security.jsx`, `web-unified/src/IncidentWorkspace.jsx` |
| Backend tests và fixture | `backend/operations.test.js`, `backend/identity-bindings.test.js`, `backend/identity-bindings.integration.test.js`, `backend/week5-10.test.js`, `backend/security.test.js`, `backend/directory-errors.test.js`, `tests/fixtures/profile-http.cjs` |
| Web tests | `tests/unified.test.mjs`, `tests/unified-browser.cjs` |
| Tài liệu | `docs/KET_QUA_6B_3A_RBAC_WEB_UNIFIED.md` (mới), `docs/PROJECT_CONTEXT.md` |

## Bằng chứng còn thiếu

1. **BLOCKED** với thao tác DOM thực tế, gồm mở thông báo, refresh, mở hộp thoại tài khoản và kiểm tra lại quy trình điều tra. Có thể chạy bộ fixture Unified trong PowerShell tại thư mục Copy bằng `python -I -B scripts/test_profile_upgrade.py --unified-browser-only` ở môi trường cho phép esbuild khởi chạy. Lệnh chỉ chạy browser fixture.
2. **NOT VERIFIED** với bốn role, phiên OIDC, grant của service account, Keycloak/LDAP và Audit PostgreSQL đang vận hành. Nếu service account không đọc được role hiệu lực, các thao tác nhạy cảm sẽ bị từ chối. Số lần đọc IAM tăng theo số bước quản trị. Độ trễ thực tế chưa đo.
3. Keycloak và SQLite có giao dịch riêng. IAM có thể đổi ngay sau lần đọc cuối hoặc ghi thành công trước khi kết nối bị gián đoạn. Cần đối chiếu tác vụ partial trước khi thử lại. Đợt này kiểm role IAM mới đối với đường quản trị tài khoản nêu trên. Các API ngoài phạm vi vẫn theo chính sách token, phiên và role local hiện hành.

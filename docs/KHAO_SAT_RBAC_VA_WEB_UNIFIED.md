# Khảo sát phân quyền Backend và chức năng Web Unified

Ngày 22/11/2026 · Copy-Dev · khảo sát sau 6B.2A.

**Kết luận.** Express có 106 cặp phương thức–đường dẫn nghiệp vụ, tất cả đi qua xác thực. Quyền mở 29 trang cũ khớp ở cả 116 tổ hợp trang–vai trò của bộ định tuyến Unified. Việc kế thừa **đạt ở cấp tuyến**, **chưa đạt đầy đủ ở cấp thao tác**. Có đường dẫn thông báo sai, một lối tắt quản trị cũ mất điểm vào và 10 API thiết bị/QR chưa có giao diện. Quyền hiệu lực và giao diện với IAM đang vận hành chưa được nghiệm thu.

## 1. Quyền Keycloak, Backend và đối tượng dữ liệu

Trong Copy-Dev, trình duyệt vào Unified cổng 15175, dùng Code + PKCE S256 với client công khai `employee-portal`. Express cổng 13001 chỉ chấp nhận issuer công khai của realm `company-iam-copy-dev`, cặp `azp=employee-portal` và `aud=employee-api`. Hai vùng Work và Security dùng chung client. Nhánh tương thích token `security-dashboard` trong `app.js` không cấp thêm client cho deployment này. Các bản Web A/B hiện tại xuất lại component Unified, nên baseline chức năng lấy từ kiểm kê trước hợp nhất. [Hợp đồng IAM](../deploy/copy-dev/identity.contract.json) · [Guard deployment](../backend/unified-origin.js) · [Khởi động Backend](../backend/server.js)

| Quyết định | Bằng chứng thực thi |
|---|---|
| Ai đang gọi? | Verifier kiểm RS256, JWKS, issuer, audience theo client, chữ ký, hạn, `iat`, `sub`, `sid`. Resolver đối chiếu issuer/subject với staff hoặc binding đã xác minh. Username, role, owner trong body/header không cấp danh tính. |
| Tài khoản còn được phép? | Kiểm trạng thái local, governance hold, cutoff thu hồi, trạng thái tài khoản/phiên tại IAM và yêu cầu xác thực. Server Copy-Dev cấu hình cache hai phép kiểm IAM với TTL 0. Backend đọc lại staff/binding sau các bước bất đồng bộ. LDAP còn phải có binding, nguồn active và ánh xạ role hợp lệ. Lỗi nguồn có thể trả 503. |
| Vai trò nào có hiệu lực? | Giao của realm role trên JWT với đúng một `staff.role` hiện hành. Một role dư trên JWT local không mở rộng role của staff. LDAP yêu cầu đúng một role ứng dụng và Backend kiểm nguồn/nhóm. Tài khoản local thay đổi role trực tiếp bên IAM cần cả quy trình cập nhật/thu hồi phù hợp để loại token cũ. |
| Có được thao tác bản ghi này? | Guard vai trò chạy trước handler. Handler dùng ID staff, team, đích được bảo vệ, grant, trạng thái, phiên bản hoặc phiên có khóa tùy thao tác. API Policy Map trích guard từ Express, không tự áp dụng điều kiện bản ghi. |
| Ai thực hiện lời gọi phụ thuộc? | Backend dùng service account cho Keycloak Admin API và Bearer riêng cho Audit PostgreSQL. User có role ứng dụng vẫn có thể nhận lỗi phụ thuộc. Trình duyệt sử dụng API Express. |

Nguồn đối chiếu trực tiếp gồm [JWT](../backend/auth.js), [middleware và kiểm tra phạm vi](../backend/app.js), [identity bindings](../backend/identity-bindings.js), [LDAP](../backend/directory.js), [policy map](../backend/api-policy-map.js).

### Ma trận theo vai trò

E = Employee, M = Manager, A = Admin, K = Auditor. Một quyền ở bảng dưới vẫn yêu cầu danh tính hợp lệ và điều kiện trên dữ liệu.

| Chức năng | E | M | A | K | Phạm vi thực thi |
|---|---|---|---|---|---|
| Chấm công, lịch, xem/tạo/rút đơn | Cá nhân | Cá nhân | Cá nhân | Cá nhân | ID từ phiên. Rút đơn của mình khi pending. |
| Nhân sự nhóm, công và duyệt/từ chối đơn | — | Cùng team | Mọi team | — | Lọc đích trước khi trả công/đơn. Cấm tự duyệt. Manager dùng team hiện tại của chủ đơn, không có quan hệ quản lý trực tiếp riêng trong handler. |
| Hồ sơ cá nhân, avatar, phiên, thông báo | Cá nhân | Cá nhân | Cá nhân | Cá nhân | Tự sửa các trường cho phép. Chức danh thuộc API admin. Thu hồi phiên cần session thuộc người được phép xử lý. Thông báo cá nhân theo người nhận, thông báo security thêm A/K, dấu đã đọc theo từng người. |
| Hồ sơ người khác và vận hành tài khoản | — | — | Theo thao tác | — | Tách hồ sơ HR khỏi quyền thay đổi IAM. Bảo vệ đích admin/chính mình ở các thao tác bảo mật. Chặn sửa thuộc tính danh tính LDAP tại route quản trị local tương ứng. Tạo/sửa user trực tiếp chỉ nhận E/M/K làm role đích. |
| Device Registry và QR | Cá nhân | Cá nhân | Cá nhân | Cá nhân | Cả A và K không có quyền đọc thiết bị của người khác qua các route này. Trường cho phép, phiên bản, trạng thái thu hồi, thử thách gắn chủ/phiên/khóa. Chứng minh sở hữu khóa đưa thiết bị tới linked. |
| Xin quyền có hạn, rút đơn, mở tài nguyên | Cá nhân | Cá nhân | Cá nhân | Cá nhân | Tài nguyên yêu cầu grant được duyệt, còn hạn, đúng staff/team. Báo cáo nhóm giới hạn team, audit-report tổng hợp chính người gọi. |
| Duyệt, từ chối, thu hồi grant | — | Có giới hạn | Có | — | M chỉ xử lý E cùng team hiện tại và team lúc yêu cầu, chỉ team-report/team-export. A xét được audit-report. Cấm tự duyệt/thu hồi yêu cầu của mình. |
| Xem audit, detection, sự cố local/trung tâm, LDAP, vòng đời | — | — | Toàn hệ thống | Toàn hệ thống | Các bộ lọc phục vụ tra cứu. Đây là quyền giám sát toàn hệ thống đã khai báo. |
| Điều tra ghi, xử lý sự cố, đồng bộ, cấu hình detection, retention, backfill | — | — | Có | — | Kiểm đích, dữ liệu và phiên bản tùy handler. Liên kết hành động vào incident không tự thực thi hành động. |
| Tạo đợt rà soát, ghi khuyến nghị, gán nhãn detection | — | — | Có | Có | Ba POST riêng biệt dành cho A/K. Khuyến nghị thu hồi chưa thu hồi grant. |
| Join/change/leave và quyết định thực thi | — | — | Có | Chỉ đọc | Kiểm trạng thái, version, bảo vệ đích, lưu creator/reviewer. Lab cho phép cùng admin lập và duyệt theo hai bước. |

**Đếm theo guard** trong 106 API có 33 cho cả bốn role (23 chỉ có middleware toàn cục, 10 thiết bị/QR còn có guard liệt kê cả bốn), 5 cho M/A, 39 cho A/K và 29 chỉ A. Tổng số route qua được lớp role lần lượt là E 33, M 38, A 106, K 72. Không diễn giải những con số này thành số thao tác thành công trên một hồ sơ bất kỳ. Theo phương thức có 59 GET, 39 POST, 7 PATCH và 1 DELETE. Phụ lục liệt kê từng cặp.

**Truy cập công khai.** Express đăng ký hai GET công khai. `/health` cho biết tiến trình hoạt động, `/ready` trả trạng thái sẵn sàng tổng hợp với 200/503. Middleware chấp nhận OPTIONS preflight từ origin được phép trước xác thực, không gọi handler nghiệp vụ. Middleware chặn HEAD ở `/api` để Express không chạy ngầm handler GET. Audit Service có ranh giới khác. Kể cả `/health` của Audit cũng yêu cầu service Bearer. API nội bộ của Audit gồm GET health/events/events theo ID/summary/operations/incidents/incidents theo ID, detection status/results/evaluations/evaluation theo ID và POST ingest/settings/retention/incident theo ID, detection run/config/labels theo ID/evaluate. Các thao tác retry/backfill của Express điều phối collector. Quyền người dùng được thực thi ở Express, Audit kiểm danh tính dịch vụ. [Audit HTTP](../audit/service.py) · [Detection](../audit/detection_api.py) · [Incident tập trung](../audit/incidents.py) · [Proxy Express](../backend/central-audit.js)

**Quyền khai báo so với IAM thực tế.** Artifact Copy-Dev đang có hai client, 2 E, 2 M, 1 A, 1 K, cả sáu local user mang cờ disabled. Hợp đồng cấu hình chỉ liệt kê client trình duyệt. Hậu kiểm provisioning tách service account và yêu cầu tập effective role của realm-management rỗng tại checkpoint đó. Trong khi chạy ứng dụng, kiểm tài khoản/phiên cần đọc users, credentials và sessions. Các chức năng quản trị còn cần các thao tác IAM riêng. Discovery, Backend health và Unified đều timeout từ sandbox ở lần khảo sát này. Chưa quan sát grant hiệu lực hôm nay, token thực, hoặc một lỗi 403 cụ thể từ service account. Đây là điều kiện cần nghiệm thu riêng trước khi cân nhắc cấp quyền tối thiểu. [Guard service account](../scripts/copy_dev_federation.py) · [Adapter IAM](../backend/keycloak-admin.js) · [Checkpoint](PROJECT_CONTEXT.md)

## 2. Kế thừa Web A và Web B

Baseline giai đoạn 5B ghi 11 trang Web A, 18 trang Web B, 46 nhóm chức năng, 21 form và 475 vị trí tương tác JSX/helper. Đối chiếu role bằng cách gọi `resolveRoute` của Unified với từng trang và bốn role trong baseline: **69 tổ hợp được phép, 47 bị từ chối, 0 sai khác**. Các route dưới đây là phần sau `#/`. Dấu * chỉ điểm khác biệt được phân tích ở mục 3. [Snapshot có từng control ID](interaction-inventory-phase5b.json) · [Router](../web-unified/src/routes.mjs) · [Workspace](../web-unified/src/Workspace.jsx) · [Security](../web-unified/src/Security.jsx)

| Trang cũ | Đích Unified | Vai trò | Chức năng đã tìm thấy trong mã nguồn |
|---|---|---|---|
| A Tổng quan | work/overview | E/M/A/K | Ca hiện tại, KPI, công gần đây, lối tắt theo role. Admin có bảng điều hành và duyệt đơn khác mình. |
| A Tất cả chức năng | work/functions | E/M/A/K | Lưới chức năng theo role. Trang có route, cách tìm trong menu đã thay đổi.* |
| A Chấm công | work/checkin | E/M/A/K | Giờ vào/ra, xác nhận kết thúc ca, trạng thái ca, thông báo lỗi và tải lại. |
| A Bảng công | work/attendance | E/M/A/K | Chọn tháng, lịch/ngày, bảng, tìm kiếm, ngày từ–đến, trạng thái, sắp xếp, phân trang, CSV. |
| A Đơn điều chỉnh | work/requests | E/M/A/K | Tạo/rút, lý do, kiểm ngày giờ, lọc trạng thái, tìm kiếm, timeline và phản hồi. |
| A Quyền của tôi | work/access | E/M/A/K | Danh mục, thời hạn/lý do, gửi/rút, lịch sử, mở tài nguyên được cấp và xuất báo cáo. |
| A Hồ sơ và phiên | work/profile | E/M/A/K | Danh tính, sửa hồ sơ, ảnh, trạng thái bảo mật, danh sách và kết thúc phiên. |
| A Quản lý nhóm | work/team | M/A | Thành viên, lọc công, xuất CSV, đơn chờ, duyệt/từ chối có lý do, tách đơn của mình. |
| A Duyệt quyền | work/approvals | M/A | Danh sách, tìm, lọc, quyết định và thu hồi theo grant. |
| A Trung tâm bảo mật | work/security → security/overview | A/K | Phân các bảng cũ sang Security overview/alerts/events/logins/actions. Lối tắt từ cảnh báo sang quản lý tài khoản ở dialog cũ chưa có điểm vào tương đương đã xác minh.* |
| A Tài khoản | work/users | A | Bảng nhân sự, tìm/lọc role, trạng thái, phòng ban, CSV, tạo/sửa, hồ sơ, phiên và thao tác bảo mật. |
| B Tổng quan | security/overview | A/K | Cảnh báo gần đây, thống kê, sức khỏe nguồn, làm mới, tra cứu và điều hướng. |
| B Tất cả chức năng | security/functions | A/K | Lưới tác vụ theo role, vào từ tổng quan. |
| B Cảnh báo | security/alerts | A/K | Chọn nguồn SQLite/Audit, lọc, lịch sử, liên kết sự kiện, hồ sơ sự cố động, bằng chứng, timeline. A ghi đánh giá, đề xuất, tham chiếu và xác minh. K đọc. |
| B Detection | security/detection | A/K | Lọc kết quả, chi tiết, nhãn, đánh giá, CSV. A chạy/cấu hình, A/K ghi nhãn. |
| B Audit tập trung | security/central-audit | A/K | Tra cứu và bộ lọc sự kiện, chi tiết, báo cáo, incident, sức khỏe collector. Các nút settings, retention, lấy bù, retry dành cho A. |
| B Nhật ký truy cập | security/events | A/K | Lọc, sắp xếp, phân trang, chi tiết event, xuất dữ liệu. |
| B Tài khoản | security/accounts | A | Bảng, lọc và hộp thoại tài khoản/phiên. Có đường vào từ Security overview/functions và chức năng tương ứng ở work/users. |
| B Đăng nhập | security/logins | A/K | Tra cứu sự kiện IAM, thời gian, client, IP, lý do, CSV. Nút đồng bộ collector dành cho A. |
| B Ma trận quyền | security/matrix | A/K | Tìm theo user/team, lọc role, bảng tài nguyên/phạm vi. Nội dung quyền đang thiếu.* |
| B Lịch sử xử lý | security/actions | A/K | Lọc, phân trang, xem trạng thái. A đối chiếu và yêu cầu retry có phiên bản. |
| B Hồ sơ | security/profile | A/K | Dùng chung component hồ sơ/phiên, có trong lưới Security và có chức năng tương ứng ở work/profile. |
| B Danh bạ LDAP | security/directory | A/K | Bảng hồ sơ có binding, tìm theo danh tính/team, lọc trạng thái, xem nhóm và phân trang. |
| B Đồng bộ LDAP | security/federation | A/K | Trạng thái và lịch sử job, chế độ đồng bộ và xác nhận thủ công dành cho A. |
| B Ánh xạ LDAP | security/directory-mapping | A/K | Bảng nhóm, đường dẫn, vai trò, thuộc tính và trạng thái nguồn. |
| B Vòng đời | security/governance | A/K | Danh sách, chi tiết, ảnh chụp, lịch sử. A lập/duyệt/thực thi/đối chiếu. Thông báo mở từ Work có đích sai.* |
| B Phê duyệt quyền | security/access-approvals | A | Cùng AccessApprovals với Work. M vào qua work/approvals. |
| B Rà soát quyền | security/access-review | A/K | Tạo snapshot và ghi khuyến nghị. Quyết định thu hồi thực tế có guard riêng. |
| B Quyền bổ sung | security/grant-matrix | A/K | Tìm người, danh sách quyền theo nguồn/team/thời hạn và trạng thái hiện tại. |

**Đối chiếu form và nút.** Đã phân tích AST JSX hiện tại và ghép từng vị trí của snapshot theo file sau di chuyển, component, loại phần tử, nhãn, handler, href, giá trị, điều kiện hiển thị, disabled và required. Ghép một-một để tránh đếm trùng nút lặp. **472/475 vị trí khớp các trường đã so**, bao gồm 21/21 vị trí form. Ba vị trí còn lại đã tìm được thủ công: `UI-0007` thêm xóa lọc phòng ban, `UI-0245` mở trường email cho cả hồ sơ được phép sửa, `UI-0268` đổi liên kết logo về tổng quan Unified. Các con số này đo mức kế thừa source. Ví dụ dialog cảnh báo cũ vẫn chứa nút nhưng nhánh render của nó không còn nhận được tuyến Unified. [Kiểm kê lịch sử](KIEM_KE_TUONG_TAC_DOT_5B.md) · [Bảng tài khoản](../shared/admin.jsx) · [Biểu mẫu](../shared/operations.jsx) · [Shell](../shared/ui.jsx)

**Menu, trạng thái và API.** Sidebar/tìm kiếm Unified lấy danh sách chung với E 6, M 8, A 23, K 20 mục. Các trang phụ và route chi tiết có thể vào từ lưới chức năng hoặc danh sách. Hồ sơ sự cố chỉ nhận origin logic SQLite hoặc Audit và ID đúng định dạng. AuthGate xử lý chưa đăng nhập, thiếu quyền, hết phiên và lỗi. API client chỉ tự thử lại GET bị SESSION_REVOKED theo điều kiện, có thông báo khi mất phiên hoặc 503. Router kiểm lại role lấy từ `/api/profile`; lỗi profile có trạng thái tải lại, URL sai và role bị cấm dùng chung màn “Không có quyền”. Browser fixture hiện bao phủ một số trang, menu và đường dẫn trực tiếp của bốn role. Luồng đi sâu, đổi role khi trang đã mở, trở về sau đăng nhập, sự cố phụ thuộc và dữ liệu giữ trên màn hình sau thu hồi cần kiểm chứng thêm. [Router và màn lỗi](../web-unified/src/App.jsx) · [AuthGate](../shared/auth.jsx) · [API client](../shared/api.mjs) · [Test trình duyệt](../tests/unified-browser.cjs)

**API và giao diện lệch phạm vi.** Năm API registry và năm API enrollment/credential đã có Backend, chưa có trang quản lý, nút phát/nhận mã, đường nhận `/enroll` xử lý tham chiếu hay quy trình chứng minh khóa trên Unified. Màn “Phiên đăng nhập” đọc session Keycloak và không thay thế Device Registry. Các GET tương thích `/api/manager`, `/api/admin`, `/api/audit` không cần màn riêng để dùng chức năng tương ứng. `GET /api/security/health` là kiểm tra bảo mật riêng, khác trang sức khỏe audit trung tâm. Các form nghiệp vụ chính đã truy được tới handler tương ứng hoặc thao tác client có chủ ý (tìm kiếm tại chỗ, CSV, điều hướng, chuyển sang IAM). Chưa xác nhận trường hợp nút đang hoạt động gọi method/path không đăng ký. Sự khớp đường dẫn chưa chứng minh dịch vụ phụ thuộc thực hiện được thao tác.

## 3. Sai lệch, mức ảnh hưởng và công việc cần phê duyệt

| Ưu tiên | Phát hiện và ảnh hưởng | Bằng chứng, trạng thái |
|---|---|---|
| Cao, có điều kiện | Một số thao tác bảo vệ đích admin căn cứ role local. Nhánh retry đối chiếu cả effective role admin từ IAM. Nếu đích local là tài khoản thường nhưng tại IAM đã thành admin, bảo đảm bảo vệ hai nhánh khác nhau. Tác động phụ thuộc tình trạng lệch và quyền tài khoản dịch vụ. | So sánh `protectedTarget` ở operations.js:19, app.js:202 và `remote.roles.includes('admin')` ở week5.js:123. **Có sai khác trong mã**, chưa có bằng chứng một admin thật đã bị tác động. Ưu tiên thống nhất chính sách đích và hành vi khi IAM không xác minh được. |
| Cao về khả năng vận hành, cần đo live | Hợp đồng kiểm kê Copy-Dev yêu cầu service account chưa có quyền quản trị realm-management. Bootstrap và các guard runtime lại cần đọc danh tính, credentials, phiên và quyền, còn quản trị có nhu cầu ghi. Sáu user trong artifact cũng đang disabled. | **NOT VERIFIED** với grant hiệu lực hôm nay. Tách lỗi phụ thuộc/không đủ quyền dịch vụ khỏi 403 của end user. Cần thử trên fixture IAM có chính sách đã duyệt. |
| Trung bình, kiểm toán | Ma trận hiển thị là danh sách tài nguyên viết tay với nhãn Web A/B. Bỏ sót ba quyền ghi cụ thể của Auditor và nhóm API thiết bị/QR. Có thể kết luận sai khi rà soát quyền. | week5.js:3–13,91 và central-audit.js:110, governance.js:245,268. A/K có quyền gán nhãn detection, tạo snapshot rà soát và ghi khuyến nghị. |
| Trung bình, phụ thuộc quy trình thu hồi | Nếu role của tài khoản local chỉ bị hạ ở Keycloak, token đã phát vẫn có role cũ. Middleware đối chiếu role đó với SQLite. Phép đọc trạng thái tài khoản từ IAM không lấy effective role hiện thời. Cửa sổ rủi ro phụ thuộc hạn token, phiên và thời điểm cập nhật staff/cutoff. | auth.js:1, app.js:83–124 và keycloak-admin.js:122–139. **Xác nhận từ mã**. Chưa đo thời gian thu hồi trong Copy-Dev thật. Luồng quản trị nội bộ có cập nhật mốc thu hồi, cần kiểm thử riêng thay đổi từ bên ngoài ứng dụng. |
| Trung bình, điều hướng | Từ thông báo “Quy trình vòng đời chờ xét duyệt” tại Work, A/K vào `work/governance` và nhận màn thiếu quyền dù được vào `security/governance`. Thông báo đã được đánh dấu đọc trước khi điều hướng. Cảnh báo `alerts` cũng dẫn từ Work về tổng quan Security thay vì danh sách cảnh báo. | governance.js:144, store.js:142, shared/operations.jsx:16, Workspace.jsx:72, routes.mjs:15, Security.jsx:70. **Xác nhận từ mã và router cô lập.** |
| Trung bình, kế thừa thao tác | Trang Security tổng hợp của Web A được chuyển đích. Nút “Quản lý tài khoản liên quan” của AlertDialog cũ mất lối vào từ màn điều tra mới. Admin vẫn quản lý được tài khoản qua work/users hoặc security/accounts. | Workspace.jsx:90,102,114, shared/admin.jsx:45, Security.jsx:82,99 và IncidentWorkspace.jsx. Nên quyết định có cần bảo toàn lối tắt, với kiểm đích như Backend. |
| Thấp, khả năng tìm thấy | Một số trang có route nhưng vắng ở sidebar và hộp tìm kiếm chung, điển hình work/functions. Bản cũ có mục “Tất cả chức năng”. Unified dùng chung bộ mục rút gọn. Access denial và URL không tồn tại dùng cùng thông điệp. | routes.mjs:5, App.jsx:15, shared/ui.jsx:46,66. Đích ghép đúng quyền đã kiểm trên hàm định tuyến. |
| Thấp, tối thiểu hóa dữ liệu | Khi M lọc bảng công của một thành viên hợp lệ, API vẫn trả danh sách hồ sơ tóm tắt của cả team. Trang Security cũng tải danh sách nhân sự mỗi lần tải tổng quan dữ liệu cho A, kể cả màn đang xem chỉ cần nhật ký. | app.js:176–181 và Security.jsx:33–38. Các bản ghi vẫn nằm trong quyền của người gọi. Cần xác định màn nào thực sự cần danh sách và từng trường dữ liệu. |
| Chính sách cần quyết định | Manager có thể xem hoặc duyệt đơn công của bất kỳ role nào cùng team, trừ tự duyệt. API duyệt grant lại giới hạn đích E. JCL cho cùng một admin lập/duyệt được tài liệu ghi rõ. Tách người lập/người duyệt và chỉ duyệt cấp dưới trực tiếp là các **đề xuất**. | app.js:141,176,183, governance.js:58,66,148 và [quy ước tuần 7](TUAN_7_TRIEN_KHAI.md). Cần nghiệp vụ xác nhận trước khi thay đổi giới hạn. |
| Toàn vẹn khi ghi đồng thời | Version bắt buộc với rename/revoke thiết bị và dữ liệu điều tra có cấu trúc. Hai API sửa hồ sơ và đường sửa tài khoản quản trị có nhánh chỉ kiểm version nếu client gửi. Client khác có thể ghi đè sửa đổi hợp lệ trước đó. | employee-profiles.js:53, operations.js:104 và incidents.js:77,95. Tách lỗi mất cập nhật khỏi lỗi sửa role/owner trái phép. |

**Kiểm thử phòng vệ đã có.** Suite API Policy lấy tất cả route đã đăng ký, thử JWT sai chữ ký/issuer/audience/hết hạn (424 phép), thiếu/sai Bearer (212 phép), và mọi role ngoài guard (175 phép). Những phép thử âm trong cùng một test không được cộng vào tổng số test runner. Các suite nghiệp vụ dùng dữ liệu fixture để thử rõ BOLA theo chủ, duyệt ngoài team/tự duyệt, grant đổi team/hết hạn, thêm trường ngoài danh sách, role token lệch, truy cập qua binding, version, replay và tranh chấp khi hoàn tất QR. Route map suy từ chính guard, nên nếu một handler khai báo nhầm thêm một role, suite dựa trên guard không tự phát hiện được chủ trương nghiệp vụ bị sai. Cần bộ kỳ vọng quyền độc lập. [Test policy](../backend/api-policy.test.js) · [RBAC nghiệp vụ](../backend/week5-10.test.js) · [Thiết bị](../backend/device-api.test.js) · [Enrollment](../backend/device-enrollments.test.js)

## 4. Kết quả chạy và kế hoạch nghiệm thu

| Lần khảo sát này | PASS | FAIL | SKIP | Điều đã đo |
|---|---:|---:|---:|---|
| Backend, 22 suite trong test_copy_dev_source | 339 | 0 | 0 | Bao gồm policy, LDAP identity, SSO, ownership, audit, sự cố, thiết bị và enrollment. SQLite fixture, IAM/đích ngoài giả lập theo suite. |
| Frontend/Unified unit, 9 suite | 78 | 0 | 0 | Logic role/route, auth, session, API client, hồ sơ, workspace, incident. Kiểm cú pháp JSX riêng đạt. |
| Unified browser, một test tổng hợp | 0 | 1 | 0 | **BLOCKED môi trường** tại esbuild spawn EPERM, trước khi chạy assertion trình duyệt. |
| **Tổng test runner vừa chạy** | **417** | **1** | **0** | Tách lỗi môi trường khỏi kết quả chức năng. |

Lệnh cô lập đã dùng: `python -I -B scripts/test_copy_dev_source.py --matrix-only`, `python -I -B scripts/test_copy_dev_source.py`, `python -I -B scripts/test_profile_upgrade.py --unit-only` và `python -I -B scripts/test_profile_upgrade.py --unified-browser-only`. Dashboard, OIDC discovery và Backend health không trả HTTP trong phép thử loopback 2 giây từ sandbox. **NOT VERIFIED** cho token của bốn role thật, grant hiện thời, giao diện với OIDC thật, Audit PostgreSQL và QR điện thoại. Mốc 543 PASS của 6B.2A thuộc lượt và tập suite khác.

| Đợt đề xuất | Việc cần làm và tiêu chí hoàn tất |
|---|---|
| 1. Xác nhận chính sách quyền | Chốt các đích admin được bảo vệ kể cả IAM/local lệch, phạm vi Manager và ba quyền ghi của Auditor. Viết kỳ vọng độc lập cho các route và bốn role, tách 175 ca cấm và 249 ca qua lớp role. Ca dương cần bản ghi hợp lệ, trạng thái và scope đúng, kiểm tác dụng phụ/audit. Thêm mẫu cùng role nhưng khác chủ, khác team, đổi team giữa hai bước, trường owner/role/status ngoài hợp đồng, IAM không sẵn sàng. |
| 2. Đường đi và ma trận trong UI | Sửa đích thông báo theo vùng/role, rà lối tắt incident → tài khoản, thống nhất nhãn và quyền giải thích trong ma trận. Dùng browser fixture kiểm cả 29 mục, đường vào sidebar/tìm kiếm/notification/direct, thao tác form, CSV theo phạm vi, lỗi 401/403/409/503 và thu hồi phiên khi đang mở màn. Mỗi role được đối chiếu với Backend. |
| 3. Device/QR, tách khỏi kế thừa cũ | Thiết kế UI cá nhân cho năm API registry và năm API enrollment. Nghiệm thu trên HTTPS cho Android/iOS, đúng chủ, xác nhận liên kết, trạng thái đã dùng, hết hạn, thu hồi khóa và thiết bị. Phê duyệt tin cậy là một quyền tương lai cần chính sách riêng. |
| 4. Nghiệm thu tích hợp | Trước tiên chạy lại suite browser cô lập trên Windows với lệnh trên. Sau đó, khi có môi trường và tài khoản kiểm thử được duyệt, đối chiếu quyền thực của service account, dữ liệu trả về cho từng role, actual ALLOW/DENY và audit theo request ID. Hoàn tất khi có kết quả rõ từng ca qua Unified → Backend → IAM/Audit. |

**Tiến độ có mẫu số.** Đã kiểm kê 108/108 cặp route Express hiện đăng ký và đối chiếu quyền vào 29/29 trang lịch sử. Đã truy nguyên 475/475 vị trí tương tác cũ ở cấp mã. Có 0/10 API thiết bị/QR được tích hợp vào UI hiện hành. Lượt này hoàn tất 0/4 vai trò ở mức E2E với IAM thật. Chưa có backlog toàn dự án với tiêu chí nghiệm thu và mẫu số đã chốt để quy đổi các tập trên thành một tỷ lệ hoàn thành chung.

## Phụ lục. Toàn bộ route Express

Bốn cột là quyền đi qua guard vai trò. ✓ vẫn phải thỏa JWT, phiên, kiểm tra đối tượng và điều kiện trong handler nêu ở cột cuối. “Công khai” chỉ áp dụng cho hai GET đầu. “JWT” là middleware chung của `/api`, “JWT + role” có thêm middleware `roles(...)`. Số thứ tự giữ nguyên thứ tự đăng ký của Express.

| STT | Method và đường dẫn | Middleware | E | M | A | K | Phạm vi hoặc hành vi chính |
|---:|---|---|:---:|:---:|:---:|:---:|---|
| 1 | `GET /health` | Công khai | · | · | · | · | Liveness của tiến trình. |
| 2 | `GET /ready` | Công khai | · | · | · | · | Readiness DB/IAM tổng hợp. |
| 3 | `GET /api/profile` | JWT | ✓ | ✓ | ✓ | ✓ | Hồ sơ xác thực, role đã thu hẹp. |
| 4 | `GET /api/attendance` | JWT | ✓ | ✓ | ✓ | ✓ | Công của staff hiện tại, userId khác bị chặn. |
| 5 | `POST /api/attendance/check-in` | JWT | ✓ | ✓ | ✓ | ✓ | Ca của chính mình theo giờ máy chủ và trạng thái hiện tại. |
| 6 | `POST /api/attendance/check-out` | JWT | ✓ | ✓ | ✓ | ✓ | Ca của chính mình theo giờ máy chủ và trạng thái hiện tại. |
| 7 | `GET /api/corrections` | JWT | ✓ | ✓ | ✓ | ✓ | Đơn của staff hiện tại, tạo theo trường cho phép. |
| 8 | `POST /api/corrections` | JWT | ✓ | ✓ | ✓ | ✓ | Đơn của staff hiện tại, tạo theo trường cho phép. |
| 9 | `GET /api/team` | JWT + role | — | ✓ | ✓ | — | M cùng team, A mọi team. userId lọc phải nằm trong tập đó. |
| 10 | `PATCH /api/corrections/:id` | JWT + role | — | ✓ | ✓ | — | Đơn pending, đúng phạm vi, cấm tự duyệt. |
| 11 | `GET /api/security` | JWT + role | — | — | ✓ | ✓ | Tổng quan toàn hệ thống, sự kiện/cảnh báo/thao tác gần đây. |
| 12 | `GET /api/security/alerts/:id` | JWT + role | — | — | ✓ | ✓ | Đọc sự cố SQLite và trang lịch sử. |
| 13 | `PATCH /api/security/alerts/:id` | JWT + role | — | — | ✓ | — | Ghi điều tra, tham chiếu bằng chứng/hành động đúng danh tính. Guard version tùy loại cập nhật. |
| 14 | `GET /api/admin/users` | JWT + role | — | — | ✓ | — | Danh sách staff và dữ liệu tóm tắt quản trị. |
| 15 | `POST /api/admin/users/:id/actions` | JWT + role | — | — | ✓ | — | Đích thường, khác người gọi, kiểm hold và hạn chế nguồn LDAP. |
| 16 | `GET /api/security/keycloak` | JWT + role | — | — | ✓ | ✓ | Đọc chính sách/sự kiện IAM qua tài khoản dịch vụ. |
| 17 | `GET /api/manager` | JWT + role | — | ✓ | ✓ | — | Tài nguyên minh họa quyền vai trò. |
| 18 | `GET /api/admin` | JWT + role | — | — | ✓ | — | Tài nguyên minh họa quyền vai trò. |
| 19 | `GET /api/audit` | JWT + role | — | — | ✓ | ✓ | Sự kiện SQLite gần đây, giới hạn số dòng. |
| 20 | `GET /api/me/avatar` | JWT | ✓ | ✓ | ✓ | ✓ | Avatar của người gọi, ghi/xóa dùng revision. |
| 21 | `POST /api/me/avatar` | JWT | ✓ | ✓ | ✓ | ✓ | Avatar của người gọi, ghi/xóa dùng revision. |
| 22 | `DELETE /api/me/avatar` | JWT | ✓ | ✓ | ✓ | ✓ | Avatar của người gọi, ghi/xóa dùng revision. |
| 23 | `GET /api/me/profile` | JWT | ✓ | ✓ | ✓ | ✓ | Hồ sơ HR của người gọi, danh sách trường cá nhân. |
| 24 | `PATCH /api/me/profile` | JWT | ✓ | ✓ | ✓ | ✓ | Hồ sơ HR của người gọi, danh sách trường cá nhân. |
| 25 | `GET /api/admin/users/:id/profile` | JWT + role | — | — | ✓ | — | Hồ sơ HR tại ID, admin sửa được chức danh. Guard hold khi ghi. |
| 26 | `PATCH /api/admin/users/:id/profile` | JWT + role | — | — | ✓ | — | Hồ sơ HR tại ID, admin sửa được chức danh. Guard hold khi ghi. |
| 27 | `GET /api/me/devices` | JWT + role | ✓ | ✓ | ✓ | ✓ | Danh sách hoặc tạo pending của người gọi, chặn owner/status do client đặt. |
| 28 | `POST /api/me/devices` | JWT + role | ✓ | ✓ | ✓ | ✓ | Danh sách hoặc tạo pending của người gọi, chặn owner/status do client đặt. |
| 29 | `GET /api/me/devices/:id` | JWT + role | ✓ | ✓ | ✓ | ✓ | Cặp owner và ID thiết bị, kể cả khi người gọi là A. |
| 30 | `PATCH /api/me/devices/:id` | JWT + role | ✓ | ✓ | ✓ | ✓ | Cặp owner/ID, version hiện tại, chống khôi phục revoked. |
| 31 | `POST /api/me/devices/:id/revoke` | JWT + role | ✓ | ✓ | ✓ | ✓ | Cặp owner/ID, version hiện tại, chống khôi phục revoked. |
| 32 | `POST /api/me/devices/:id/enrollments` | JWT + role | ✓ | ✓ | ✓ | ✓ | Thiết bị thuộc owner, version đúng, vô hiệu enrollment cũ. |
| 33 | `POST /api/me/device-enrollments/inspect` | JWT + role | ✓ | ✓ | ✓ | ✓ | Owner và tham chiếu còn hiệu lực. |
| 34 | `POST /api/me/device-enrollments/challenge` | JWT + role | ✓ | ✓ | ✓ | ✓ | Owner, QR, khóa P-256 và phiên cấp challenge. |
| 35 | `POST /api/me/device-enrollments/complete` | JWT + role | ✓ | ✓ | ✓ | ✓ | Owner, thiết bị, challenge dùng một lần, cùng phiên cấp challenge và chữ ký. |
| 36 | `POST /api/me/devices/:id/credentials/:keyId/revoke` | JWT + role | ✓ | ✓ | ✓ | ✓ | Owner, thiết bị, keyId và version hiện tại. |
| 37 | `GET /api/security/events` | JWT + role | — | — | ✓ | ✓ | Sự kiện truy cập toàn hệ thống, chi tiết theo ID. |
| 38 | `GET /api/security/events/:id` | JWT + role | — | — | ✓ | ✓ | Sự kiện truy cập toàn hệ thống, chi tiết theo ID. |
| 39 | `GET /api/security/login-events` | JWT + role | — | — | ✓ | ✓ | Sự kiện đăng nhập đã thu thập. |
| 40 | `GET /api/security/alert-list` | JWT + role | — | — | ✓ | ✓ | Danh sách cảnh báo có lọc/phân trang. |
| 41 | `GET /api/security/alerts/:id/context` | JWT + role | — | — | ✓ | ✓ | Ngữ cảnh của cảnh báo đã chọn. |
| 42 | `GET /api/security/summary` | JWT + role | — | — | ✓ | ✓ | Số liệu và tình trạng collector. |
| 43 | `POST /api/security/sync` | JWT + role | — | — | ✓ | — | Chủ động lấy sự kiện IAM, không phải sync user LDAP. |
| 44 | `POST /api/admin/users` | JWT + role | — | — | ✓ | — | Tạo tài khoản thường, chỉ cho E/M/K. |
| 45 | `GET /api/admin/users/:id` | JWT + role | — | — | ✓ | — | Hồ sơ quản trị đích, lịch sử sự kiện và thao tác. |
| 46 | `PATCH /api/admin/users/:id` | JWT + role | — | — | ✓ | — | Đích thường local, trường allowlist, role E/M/K, version nếu gửi. |
| 47 | `POST /api/admin/users/:id/reset-password` | JWT + role | — | — | ✓ | — | Đích local được phép, bảo vệ admin/chính mình và hold. |
| 48 | `GET /api/admin/users/:id/sessions` | JWT + role | — | — | ✓ | — | Đọc phiên IAM của tài khoản được chọn. |
| 49 | `GET /api/me/sessions` | JWT | ✓ | ✓ | ✓ | ✓ | Đọc phiên IAM của chính người gọi. |
| 50 | `POST /api/admin/users/:id/sessions/revoke` | JWT + role | — | — | ✓ | — | Đích quản trị được bảo vệ, session phải thuộc đích. |
| 51 | `POST /api/me/sessions/revoke` | JWT | ✓ | ✓ | ✓ | ✓ | Session phải thuộc người gọi. |
| 52 | `GET /api/notifications` | JWT | ✓ | ✓ | ✓ | ✓ | Cá nhân hoặc audience security cho A/K. Dấu đọc gắn staff. |
| 53 | `POST /api/notifications/read-all` | JWT | ✓ | ✓ | ✓ | ✓ | Cá nhân hoặc audience security cho A/K. Dấu đọc gắn staff. |
| 54 | `PATCH /api/notifications/:id/read` | JWT | ✓ | ✓ | ✓ | ✓ | Cá nhân hoặc audience security cho A/K. Dấu đọc gắn staff. |
| 55 | `POST /api/corrections/:id/cancel` | JWT | ✓ | ✓ | ✓ | ✓ | Đơn của người gọi, phải pending. |
| 56 | `GET /api/me/security` | JWT | ✓ | ✓ | ✓ | ✓ | Tình trạng bảo mật và tóm tắt quyền cá nhân. |
| 57 | `GET /api/admin/users/:id/security` | JWT + role | — | — | ✓ | — | Tình trạng bảo mật và lịch sử của đích. |
| 58 | `POST /api/admin/users/:id/mfa/recovery` | JWT + role | — | — | ✓ | — | Đích thường, xác thực lại gần đây, điều kiện bảo mật của admin và lý do xác minh. |
| 59 | `GET /api/security/health` | JWT + role | — | — | ✓ | ✓ | Sức khỏe hệ thống dành cho giám sát. |
| 60 | `GET /api/security/analytics` | JWT + role | — | — | ✓ | ✓ | Phân tích tổng hợp giám sát. |
| 61 | `GET /api/security/access-matrix` | JWT + role | — | — | ✓ | ✓ | Ma trận diễn giải theo role/local, không phải phép thử quyền bằng token. |
| 62 | `GET /api/me/workspace` | JWT | ✓ | ✓ | ✓ | ✓ | KPI, công và đơn của staff theo tháng. |
| 63 | `GET /api/security/actions` | JWT + role | — | — | ✓ | ✓ | Tra cứu thao tác bảo mật ghi nhận. |
| 64 | `GET /api/admin/users/:id/reconciliation` | JWT + role | — | — | ✓ | — | Đích được bảo vệ, đối chiếu trạng thái local/IAM. Retry cần đúng action, version và trạng thái cho phép. |
| 65 | `POST /api/admin/users/:id/actions/:actionId/retry` | JWT + role | — | — | ✓ | — | Đích được bảo vệ, đối chiếu trạng thái local/IAM. Retry cần đúng action, version và trạng thái cho phép. |
| 66 | `GET /api/security/directory` | JWT + role | — | — | ✓ | ✓ | Quan sát provider và cấu hình. |
| 67 | `GET /api/security/directory/users` | JWT + role | — | — | ✓ | ✓ | Chỉ hồ sơ thuộc tập binding đã liên kết. |
| 68 | `GET /api/security/directory/mappings` | JWT + role | — | — | ✓ | ✓ | Xem ánh xạ nhóm/thuộc tính. |
| 69 | `GET /api/security/directory/jobs` | JWT + role | — | — | ✓ | ✓ | Đọc lịch sử đồng bộ. |
| 70 | `POST /api/security/directory/sync` | JWT + role | — | — | ✓ | — | Xếp job sync thư mục theo chế độ và lý do. |
| 71 | `GET /api/me/access` | JWT | ✓ | ✓ | ✓ | ✓ | Grant, yêu cầu và lịch sử của mình. |
| 72 | `POST /api/me/access/requests` | JWT | ✓ | ✓ | ✓ | ✓ | Xin cho chính mình trong catalog và thời hạn cho phép. |
| 73 | `POST /api/me/access/requests/:id/cancel` | JWT | ✓ | ✓ | ✓ | ✓ | Owner khớp và yêu cầu pending. |
| 74 | `GET /api/governance/approvals` | JWT + role | — | ✓ | ✓ | — | M chỉ E cùng team của grant và staff, tài nguyên nhóm. A xét rộng hơn. Quyết định cấm tự duyệt. |
| 75 | `POST /api/governance/requests/:id/decision` | JWT + role | — | ✓ | ✓ | — | M chỉ E cùng team của grant và staff, tài nguyên nhóm. A xét rộng hơn. Quyết định cấm tự duyệt. |
| 76 | `GET /api/access/resources/:resource` | JWT | ✓ | ✓ | ✓ | ✓ | Cần grant còn hạn đúng user/team/resource. |
| 77 | `GET /api/security/governance` | JWT + role | — | — | ✓ | ✓ | Tổng quan/danh sách vòng đời theo vai trò giám sát. |
| 78 | `GET /api/security/governance/workflows` | JWT + role | — | — | ✓ | ✓ | Tổng quan/danh sách vòng đời theo vai trò giám sát. |
| 79 | `GET /api/security/governance/workflows/:id` | JWT + role | — | — | ✓ | ✓ | Workflow theo ID, lịch sử hoặc quan sát trạng thái nguồn đã đối chiếu. |
| 80 | `GET /api/security/governance/workflows/:id/observed` | JWT + role | — | — | ✓ | ✓ | Workflow theo ID, lịch sử hoặc quan sát trạng thái nguồn đã đối chiếu. |
| 81 | `POST /api/security/governance/workflows` | JWT + role | — | — | ✓ | — | Đích hợp lệ. Join chỉ role employee. |
| 82 | `POST /api/security/governance/workflows/:id/decision` | JWT + role | — | — | ✓ | — | Admin, phiên bản, trạng thái và đích được bảo vệ. Execute cần approved. |
| 83 | `POST /api/security/governance/workflows/:id/execute` | JWT + role | — | — | ✓ | — | Admin, phiên bản, trạng thái và đích được bảo vệ. Execute cần approved. |
| 84 | `POST /api/security/governance/reviews` | JWT + role | — | — | ✓ | ✓ | Tạo ảnh chụp rà soát, A/K. |
| 85 | `GET /api/security/governance/reviews` | JWT + role | — | — | ✓ | ✓ | Danh sách đợt rà soát hoặc mục của snapshot. |
| 86 | `GET /api/security/governance/reviews/:id` | JWT + role | — | — | ✓ | ✓ | Danh sách đợt rà soát hoặc mục của snapshot. |
| 87 | `POST /api/security/governance/review-items/:id` | JWT + role | — | — | ✓ | ✓ | Ghi khuyến nghị cho mục đã tồn tại, không thực hiện thu hồi. |
| 88 | `GET /api/security/governance/matrix` | JWT + role | — | — | ✓ | ✓ | Tình trạng role và grant bổ sung trong local. |
| 89 | `GET /api/security/central/health` | JWT + role | — | — | ✓ | ✓ | Trạng thái local/remote, backlog và gap. |
| 90 | `GET /api/security/central/events` | JWT + role | — | — | ✓ | ✓ | API đọc qua service Bearer, tùy route có bộ lọc, ID hoặc phân trang. |
| 91 | `GET /api/security/central/summary` | JWT + role | — | — | ✓ | ✓ | API đọc qua service Bearer, tùy route có bộ lọc, ID hoặc phân trang. |
| 92 | `GET /api/security/central/incidents` | JWT + role | — | — | ✓ | ✓ | API đọc qua service Bearer, tùy route có bộ lọc, ID hoặc phân trang. |
| 93 | `GET /api/security/central/operations` | JWT + role | — | — | ✓ | ✓ | API đọc qua service Bearer, tùy route có bộ lọc, ID hoặc phân trang. |
| 94 | `GET /api/security/central/events/:id` | JWT + role | — | — | ✓ | ✓ | API đọc qua service Bearer, tùy route có bộ lọc, ID hoặc phân trang. |
| 95 | `GET /api/security/central/incidents/:id` | JWT + role | — | — | ✓ | ✓ | API đọc qua service Bearer, tùy route có bộ lọc, ID hoặc phân trang. |
| 96 | `GET /api/security/central/detection/status` | JWT + role | — | — | ✓ | ✓ | Đọc kết quả, trạng thái, danh sách đánh giá. |
| 97 | `GET /api/security/central/detection/results` | JWT + role | — | — | ✓ | ✓ | Đọc kết quả, trạng thái, danh sách đánh giá. |
| 98 | `GET /api/security/central/detection/evaluations` | JWT + role | — | — | ✓ | ✓ | Đọc kết quả, trạng thái, danh sách đánh giá. |
| 99 | `POST /api/security/central/detection/run` | JWT + role | — | — | ✓ | — | Chạy detector, đánh giá hoặc cập nhật cấu hình, Backend gắn actor. |
| 100 | `POST /api/security/central/detection/evaluate` | JWT + role | — | — | ✓ | — | Chạy detector, đánh giá hoặc cập nhật cấu hình, Backend gắn actor. |
| 101 | `POST /api/security/central/detection/config` | JWT + role | — | — | ✓ | — | Chạy detector, đánh giá hoặc cập nhật cấu hình, Backend gắn actor. |
| 102 | `GET /api/security/central/detection/evaluations/:id` | JWT + role | — | — | ✓ | ✓ | Đọc một kết quả đánh giá. |
| 103 | `POST /api/security/central/detection/labels/:id` | JWT + role | — | — | ✓ | ✓ | A/K ghi nhãn và version, Backend gắn actor. |
| 104 | `POST /api/security/central/incidents/:id` | JWT + role | — | — | ✓ | — | Incident tập trung đúng định dạng, version, schema capability và trường whitelist. |
| 105 | `POST /api/security/central/settings` | JWT + role | — | — | ✓ | — | Tham số audit/retention theo allowlist. |
| 106 | `POST /api/security/central/retention` | JWT + role | — | — | ✓ | — | Retention theo chế độ, thực thi có xác nhận. |
| 107 | `POST /api/security/central/retry` | JWT + role | — | — | ✓ | — | Yêu cầu chuyển lại outbox. |
| 108 | `POST /api/security/central/backfill` | JWT + role | — | — | ✓ | — | Nguồn cho phép, thời điểm, lý do và điều kiện collector. |

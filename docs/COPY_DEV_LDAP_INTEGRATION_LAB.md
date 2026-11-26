# A0.2.4.9 — Integration Lab cho LDAP Federation

**GO cho việc trình phê duyệt chạy lab riêng. NO-GO cho kích hoạt Federation của Copy-Dev.** Cấu hình Compose đã được phân giải bằng dữ liệu giả. Hồi quy và test lab đạt 478/478. Phiên này chưa khởi tạo vật liệu riêng, khởi chạy container, import realm hoặc thực hiện đăng nhập thật.

## Bằng chứng hiện có

| Nguồn | Kết quả | Phạm vi |
|---|---|---|
| Người vận hành, Copy-Dev | PASS | Runtime inventory, Docker, Audit PostgreSQL, LDAPS; sáu local user, không có federated user, 11 mapper, bốn directory group, ba LDAP user/ba group, TTL 300 giây, provider disabled. |
| Docker CLI, phiên chuẩn bị | PASS | Compose config kiểm schema và nội suy với biến giả; xác nhận project, năm service, issuer, port và namespace. |
| Docker Engine, phiên chuẩn bị | BLOCKED | Docker Desktop từ chối named pipe dockerDesktopLinuxEngine. Chưa xác minh cổng và namespace đang rảnh trên máy chạy lab. |
| Lab thực | NOT VERIFIED | Chưa có kết quả TLS bind, import, login/OTP, token, RBAC hay audit PostgreSQL từ lab. Mã PASS dưới đây là tiêu chí người vận hành sẽ thu. |

## Kiến trúc và ranh giới

| Thành phần | Integration Lab | Copy-Dev hiện hành |
|---|---|---|
| Docker project / realm | zt-federation-lab / company-iam-federation-lab | zt-copy-dev / company-iam-copy-dev |
| Keycloak 26.8.0 | http://127.0.0.1:28080 | cổng 18080 |
| Backend | http://127.0.0.1:23001, Node trên host | cổng 13001 |
| OIDC callback | http://127.0.0.1:25175/callback, Playwright nhận đúng callback trong browser context | Web Unified 15175 |
| Audit Service | http://127.0.0.1:28090 | cổng 18090 |
| PostgreSQL IAM / Audit | iam_lab / audit_lab, hai service postgres:17, cổng 5432 nội bộ | keycloak_copy_dev / audit_copy_dev |
| OpenLDAP | ldaps://ldap:636 trên mạng riêng, base dc=lab,dc=test, CA và key mới | CA và base DN của Copy-Dev |
| Volumes | zt-federation-lab_iam_pg, zt-federation-lab_audit_pg, zt-federation-lab_ldap_data | namespace zt-copy-dev |
| Networks | zt-federation-lab_iam-network, zt-federation-lab_audit-network (internal), zt-federation-lab_audit-api | namespace zt-copy-dev |

Backend lab dùng createApp, verifier RS256, kiểm tra session/account, adapter Keycloak, identity event collector, outbox và Audit Service của dự án. Điểm khởi động riêng chỉ bind loopback, kiểm bốn UUID/role local với IAM trước khi khởi tạo SQLite lab; mở lại DB đòi marker cùng instance. Không có Web Unified thứ hai chạy ở 25175. Callback được trình duyệt nhận sau chuyển hướng thực từ Keycloak, rồi runner đổi code tại token endpoint thật. Việc render giao diện Unified thuộc bộ hồi quy cô lập.

Mỗi lần chuẩn bị mới sinh realm/provider/group/user UUID, thông tin xác thực, TOTP fixture và CA mới. Thư mục .local/federation-lab dùng ACL riêng trước khi ghi secrets. Launcher kiểm hash các file đầu vào, kể cả hai build context chỉ chứa source cần cho image. Dữ liệu thay đổi của lab nằm dưới state và các volume lab. Bootstrap admin, reader LDAP, service account lab-control và bearer của Audit Service chỉ thuộc lab. Service account có quyền đọc user, group, realm và event trong realm lab.

Bốn local user đại diện employee, manager, auditor và admin. Có thêm một local user disabled để thử trùng username, cùng một service account. LDAP có bốn inetOrgPerson tổng hợp để thử active, disabled, trùng mail với local admin và trùng username với local disabled. Ba group dùng groupOfNames, cn và member kiểu DN. Group Keycloak không mang business role. Provider lab được cấu hình enabled ngay khi import realm lab sau phê duyệt. Bộ lọc cần uid có tiền tố ldap-, employeeType=active và loại entry chứa cả giá trị disabled. Provider READ_ONLY/NO_CACHE, import khi lookup, không chạy đồng bộ định kỳ.

## Runbook Windows PowerShell

Cần Docker Desktop ở Linux container mode, context desktop-linux, Python, Git for Windows có OpenSSL, Node có node:sqlite, dependencies backend, Chrome tại Program Files và Playwright driver của repo. Lần build đầu cần truy cập image registry và kho package. Dùng cùng tài khoản Windows đã tạo thư mục lab. Đóng các thao tác quản trị đồng thời trong cửa sổ thử.

**Bước chỉ đọc, chạy trước khi phê duyệt**

```powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
python -I -B scripts/federation_lab.py static
python -I -B scripts/federation_lab.py preflight
```

Preflight kiểm engine, bốn cổng, container/volume/network/label và hai tag image tự build. Nếu trả BLOCKED, giữ nguyên tài nguyên đang chiếm dụng và đối chiếu trước khi tiếp tục. Dùng các lệnh metadata sau nếu cần đối chiếu hai project.

```powershell
docker --context desktop-linux ps -a --filter "label=com.docker.compose.project=zt-copy-dev" --format "{{.Names}} {{.Status}} {{.Ports}}"
docker --context desktop-linux ps -a --filter "label=com.docker.compose.project=zt-federation-lab" --format "{{.Names}} {{.Status}} {{.Ports}}"
```

**Chỉ sau phê duyệt khởi tạo và chạy lab mới**, dùng PowerShell thứ nhất. Hàm dưới đây dừng chuỗi lệnh nếu một bước trả lỗi.

```powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
function Invoke-Lab([string]$Action) {
    python -I -B scripts/federation_lab.py $Action
    if ($LASTEXITCODE -ne 0) { throw "Lab dừng ở bước $Action" }
}
Invoke-Lab prepare
Invoke-Lab start
```

prepare yêu cầu namespace trống và thư mục lab mới. start kiểm lại xung đột, ACL, seal và Compose rồi build/khởi động, import vào PostgreSQL lab mới. Mã LAB_START_PASS chỉ xác nhận lệnh Compose thành công. Chờ Keycloak hoàn tất startup; chỉ chạy Backend sau khi inventory PASS. Khi inventory báo chưa ready do startup, chỉ lặp lại inventory. Dừng nếu realm ID, instance, volume, network, CA hoặc membership sai.

```powershell
Invoke-Lab inventory
Invoke-Lab backend
```

Giữ cửa sổ Backend mở cho đến khi thấy LAB_BACKEND_LISTENING. inventory xuất số đếm, realm, instance và tên service đã lọc; trước lookup đầu tiên phải thấy 5 local, 0 federated, 1 service account. Lần chạy sau khi đã lookup có thể có user federated. Lệnh exercise cũng kiểm thử nguồn thật và có thể import user lab, ghi audit, tạo phiên và enrollment TOTP.

**PowerShell thứ hai, chỉ sau phê duyệt các ca tương ứng.** Có thể lưu stdout đã lọc với Tee-Object trong thư mục bằng chứng riêng. Dừng tại lỗi đầu tiên, lưu tên ca và mã trả về. Chạy từng dòng và xem kết quả trước dòng tiếp theo.

```powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
# Chỉ liệt kê các ca đã được phê duyệt trong cửa sổ thử này.
$approvedCases = @('exercise', 'expiry', 'session-change', 'ldap-fault', 'audit-fault')
foreach ($caseName in $approvedCases) {
    python -I -B scripts/federation_lab.py $caseName
    if ($LASTEXITCODE -ne 0) { throw "Dừng nghiệm thu tại $caseName" }
}
```

expiry chờ access token hết hạn thật và vượt tuổi tối đa của phiên lab, khoảng 17 phút. session-change sửa employeeType của đúng ldap-active sau khi có phiên và phục hồi trạng thái ban đầu. ldap-fault tạm pause đúng container LDAP lab. audit-fault thử trigger lỗi ghi audit trong SQLite lab, sau đó tạm pause Audit Service lab. Các ca này cần cửa sổ thử không có truy cập khác. Chỉ thu mã kết quả, status, requestId khi cần và timestamp; tránh Docker inspect thô, HAR, browser trace, ảnh QR hay nội dung file riêng.

## Tiêu chí và bằng chứng cần thu

| Ca | PASS khi | Dừng/FAIL khi |
|---|---|---|
| Namespace, TLS và membership | Label project/instance, mount, mạng và cổng đúng; CA trong JVM khớp CA lab, verify đúng hostname thành công, hostname đối chứng bị từ chối; reader bind thật; ba DN membership khớp đúng từng nhóm | Tài nguyên lạ, CA sai, mất bind, DN hoặc realm UUID lệch |
| Disabled lookup/login | Form IAM trả lỗi tường minh với mật khẩu fixture, không trả authorization code; lookup không thấy entry; PostgreSQL IAM xác nhận không có hàng ldap-disabled enabled, kể cả sau phép thử | Nếu phát hiện import thành enabled, FAIL và dừng. Giữ provider Copy-Dev disabled. Kiểm filter phía provider, trạng thái đơn trị ở nguồn, đường lookup/import và chặn tại IAM trước khi cấp token. |
| Active lookup và collision | Đúng provider, entryUUID, uid, mail, givenName/sn, team, status, MFA và /directory/employees. Bốn UUID group và role mappings ổn định. Local shadow vẫn disabled; mail admin và UUID admin giữ nguyên; không có bản ghi xung đột | Duplicate, user bị ghép sai, role tự tăng; HTTP 500 từ lookup cũng cần điều tra |
| PKCE + MFA + SSO | Code thật với S256, verifier sai bị từ chối, state/nonce khớp; thiếu OTP và OTP sai bị từ chối trên IAM; OTP đúng, signature RS256, issuer, employee-api, TTL tối đa 300 giây, acr “2” và amr có pwd/otp; prompt=none giữ sid | Token được cấp sai mức hoặc không có bằng chứng OTP ở access token. Enrollment TOTP và challenge là hai sự kiện riêng. |
| RBAC / IDOR | Bốn user local vào đúng profile và đúng quyền team/security/admin; employee đọc attendance của manager bị 403 NOT_OWNER. LDAP active đăng nhập được, không có business role và Backend từ chối UNREGISTERED | Role/membership tự mở quyền, đọc được dữ liệu ngoài scope |
| Refresh, logout, expiry | Token sau refresh vẫn đúng subject/session và assurance; logout vô hiệu session tại API và refresh trả invalid_grant; token và session quá hạn bị từ chối độc lập | Refresh/logout sai hoặc token hết hạn còn truy cập được |
| Source change / outage | Sau disable hoặc gián đoạn LDAP, phép đọc mới không trả active; refresh và SSO không phát hành quyền xác thực mới. Thử với cùng session | Nếu Keycloak còn cấp token khi nguồn không hợp lệ, FAIL dù Backend có từ chối. Cần kiểm soát đường refresh/SSO hoặc khóa đường chưa bảo vệ trước kích hoạt. |
| Audit | DENY ở API khớp requestId trong PostgreSQL Audit, LOGIN của đúng subject trong cửa sổ thử được giao tới PostgreSQL. Khi local audit không ghi được, API trả 503 AUDIT_UNAVAILABLE. Khi đứt trung tâm, kiểm pending outbox và giao lại sau phục hồi | API vẫn trả ALLOW trong lúc yêu cầu nghiêm ngặt đòi central Audit online, thất lạc sự kiện hoặc lỗi ghi cục bộ vẫn cho phép |

**Hai giới hạn quan trọng.** Ca LDAP active chủ ý chưa có binding local. Nó kiểm không tự cấp quyền; bốn ca dương RBAC dùng local identity thật của realm lab. Nếu cần chứng nhận đường truy cập dương cho LDAP đã liên kết, phải chuẩn bị và phê duyệt fixture binding đã đối soát. Mặt khác, Backend hiện dùng SQLite outbox. Theo mã nguồn, PostgreSQL Audit mất kết nối có thể vẫn cho phép API khi ghi audit cục bộ thành công. Runner sẽ đánh FAIL cho yêu cầu chặn ngay khi trung tâm mất kết nối, rồi kiểm giao lại outbox. Quyết định chính sách này cần tách khỏi yêu cầu chặn khi mất ghi audit cục bộ.

## Dừng và phục hồi

Dừng Backend bằng Ctrl+C ở cửa sổ thứ nhất. Nếu ca fault bị ngắt, trước tiên kiểm metadata của container lab. Khi đã xác định ca thử để lại pause hoặc ldap-active disabled, có thể chạy đúng thao tác phục hồi tương ứng dưới đây theo phê duyệt. Mỗi lệnh kiểm lại instance và tên tài nguyên.

```powershell
python -I -B scripts/federation_lab.py unpause-ldap
python -I -B scripts/federation_lab.py unpause-audit-service
python -I -B scripts/federation_lab.py restore-fixture
```

Nếu tiến trình dừng giữa ca lỗi audit cục bộ, kiểm trigger lab_reject_event trên bản sao SQLite lab trước khi cho phép sửa; giữ dữ liệu outbox. Nếu enrollment dở dang hoặc seal sai, giữ thư mục riêng để đối soát. Không sinh lại credentials vào namespace cũ. Dừng Docker bằng lệnh sau; nó chỉ dừng ID đã kiểm thuộc đúng instance, kể cả khi stack chỉ tạo được một phần.

```powershell
python -I -B scripts/federation_lab.py stop
```

Container, volume, network, SQLite và bằng chứng còn nguyên. Để tiếp tục một stack đầy đủ đã dừng sau phê duyệt, chạy resume rồi inventory và backend. Nếu stack một phần hoặc có tài nguyên lạ, giữ BLOCKED; không dùng start để ghi đè.

## Source và hồi quy trong phiên

| File | Mục đích |
|---|---|
| deploy/federation-lab/compose.json | Năm service, port, mạng, volume và tag image lab |
| scripts/federation_lab_fixture.py | Sinh realm, client, browser/client flow, mapper, user, role, group và LDIF tổng hợp |
| scripts/federation_lab.py | Kiểm kê, ACL, TLS, seal, launcher, đối chứng PostgreSQL và phục hồi fault |
| deploy/federation-lab/common.cjs, lab-backend.cjs | Entrypoint Backend lab, đường dẫn, verifier và kiểm danh tính Backend trước khi gửi token |
| deploy/federation-lab/lab-exercise.cjs | Browser Code + PKCE, TOTP, kiểm token/API/audit và ca lỗi có kiểm soát |
| tests/test_federation_lab.py, tests/federation-lab.test.cjs | Kiểm cô lập namespace, guard, fixture, TOTP và token |
| Báo cáo này, docs/PROJECT_CONTEXT.md, deploy/copy-dev/README.md | Checkpoint và runbook |

| Bộ test | PASS | FAIL | SKIP |
|---|---:|---:|---:|
| Python Copy-Dev, LDAP identity và binding guard | 119 | 0 | 0 |
| Backend, gồm security, LDAP, bindings, bootstrap và retention | 329 | 0 | 0 |
| Vite và Unified | 15 | 0 | 0 |
| Lab mới, Python 12 và Node 3 | 15 | 0 | 0 |
| **Tổng** | **478** | **0** | **0** |

Trong rà soát tĩnh đã phát hiện Compose và runner ban đầu dùng hai hostname issuer khác nhau. Đã thống nhất 127.0.0.1:28080 và thêm assertion đối chiếu trực tiếp. Cấu hình native của flow xác thực client dùng client-flow. Hai kiểm tra trên source chưa chứng minh realm import hoặc phiên browser thực. [Luồng mặc định Keycloak 26.8.0](https://github.com/keycloak/keycloak/blob/26.8.0/server-spi-private/src/main/java/org/keycloak/models/utils/DefaultAuthenticationFlows.java)

**Điều kiện đổi kết luận** — cần bằng chứng runtime từng ca và đóng các FAIL/BLOCKED còn lại. Dù lab đạt, việc thay đổi realm company-iam-copy-dev vẫn là một quyết định triển khai riêng.

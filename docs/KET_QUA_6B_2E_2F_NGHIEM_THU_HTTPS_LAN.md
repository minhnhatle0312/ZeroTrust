# 6B.2E.2F — Chuẩn bị nghiệm thu HTTPS LAN và điện thoại thật

**GO cho kiểm kê trên laptop và trình duyệt phương án thử. NO-GO cho mở LAN hoặc tính công thật.** Hai build và bốn ca trình duyệt của revision 2E đã PASS trên Windows PowerShell 5.1 ngoài sandbox theo người vận hành. Device Web đạt 8/8 gồm 6 ca UI và hai trình duyệt mô phỏng. Lượt 2F chỉ đọc cấu hình, chạy kiểm tra tĩnh và cập nhật tài liệu. [Báo cáo 2E phân biệt hai lần chạy](KET_QUA_6B_2E_2E_HTTPS_LAN_VA_CHAM_CONG.md)

## 1. Điều kiện hiện có và điều kiện còn thiếu

| Hạng mục | Kiểm được ở 2F | Điều kiện trên máy và mạng đích |
|---|---|---|
| Compose và Docker | **PASS tĩnh** cho project `zt-qr-lan`, lệnh Compose `config --quiet` với mẫu chưa nội suy, và 18/18 test tĩnh. Compose CLI 5.6.0. Sandbox chưa kết nối được named pipe Docker Desktop Linux Engine. | Xác nhận Engine đúng laptop; kiểm tra cả container dừng, network, volume và mount của project. Hai PostgreSQL `qr_lan_iam` và `qr_lan_audit` dùng volume riêng, không publish cổng. |
| DNS, Wi-Fi, firewall | Tại thời điểm kiểm ngày 22/11/2026, API TCP trong sandbox thấy **0 listener** trên 443, 33001, 38080 và 38090. Truy vấn firewall ActiveStore bị từ chối với `0x80041003`. | **CHƯA XÁC MINH.** Cần hai FQDN nội bộ khác nhau, một IPv4 riêng ổn định, CIDR được duyệt, card Wi-Fi và nguồn thực mà Caddy/Keycloak quan sát. Kiểm cả rule hiệu lực, Wi-Fi client isolation, mạng khách và đường từ WAN. |
| Caddy và TLS | Mẫu giới hạn SNI/Host, IP nguồn và đường dẫn. Caddy chưa tìm thấy trên PATH của sandbox. Web dùng `geolocation=(self)`. | Chốt binary/phiên bản đã duyệt, xác thực cấu hình Caddy đã kết xuất; cert edge có cả hai DNS SAN, chain tin cậy trên ba nền tảng. Chặng Caddy/Node → IAM dùng cert riêng, IP SAN `127.0.0.1` và CA được kiểm. |
| Keycloak và OIDC | **PASS theo mẫu và mã.** Keycloak 26.8.0, realm `company-iam-qr-lan`, client public `employee-portal`, Code + PKCE S256, RS256, audience `employee-api`. | **CHƯA XÁC MINH live.** Contract không tự tạo realm/client. Người phụ trách IAM cần duyệt provisioning riêng, scope/audience và quyền tối thiểu của `qr-lan-control`. Dùng tài khoản tổng hợp, chính sách MFA được duyệt và signing keys riêng. |
| Unified, Backend, SQLite và audit | Build profile đúng đã PASS trên fixture. Trong workspace **chưa có** runtime root `.local/qr-lan`, do đó chưa có manifest triển khai, tệp điểm chấm, DB hay web root LAN để đối chiếu. | Chuẩn bị bản build riêng cho deployment, roster đúng UUID IAM LAN, SQLite có marker/khóa ngoại và schema `attendance_proofs`, điểm chuẩn được duyệt, outbox và Audit PostgreSQL riêng. Chưa có bằng chứng giao dịch LAN được gửi tới Audit. |

Đã chạy `python -I -B deploy/qr-lan/check_static.py` → `PASS STATIC_ONLY`, `python -I -B deploy/qr-lan/test_static.py` → 18 PASS, 0 FAIL, và lệnh kiểm cú pháp Compose ở mục 3 → exit 0. Kiểm Compose tĩnh không cần Engine. Trạng thái mạng, port và quyền trong sandbox chỉ có giá trị tại lúc quan sát. [Mẫu Compose](../deploy/qr-lan/compose.yml) · [Proxy](../deploy/qr-lan/proxy.json) · [Hướng dẫn LAN](../deploy/qr-lan/README.md)

### Hợp đồng địa chỉ cần khớp từng ký tự

Quy ước `W` là `https://<Web FQDN đã duyệt>`, `I` là `https://<IAM FQDN đã duyệt>`. Hai origin khác nhau, dùng HTTPS cổng 443. `R` là `company-iam-qr-lan`.

| Thành phần | Giá trị phải kiểm sau khi có runtime |
|---|---|
| Issuer và OIDC | `manifest.publicIssuer = KEYCLOAK_ISSUER = discovery.issuer = I/realms/R`. Discovery phải công bố endpoint authorize, token, logout và JWKS trên cùng issuer công khai. Backend đi tới `https://127.0.0.1:38080/realms/R` bằng TLS để đọc discovery/JWKS và gọi IAM. Token phải qua kiểm chữ ký, issuer, audience, client và phiên. |
| Callback, origin và QR | `manifest.webOrigin = W`, redirect và post-logout là **`W/`** (có dấu gạch cuối). Client có một Web Origin **`W`**. Web dùng IAM URL `I`, callback cố định `W/`, `VITE_DEVICE_ENROLLMENT_ORIGIN=W` và `VITE_API_URL=` rỗng. Điện thoại mở `W/enroll`; reference ở fragment được lấy ra trước chuyển hướng đăng nhập. |
| Backend và proxy | Cả ba biến `FRONTEND_ORIGIN`, `UNIFIED_FRONTEND_ORIGIN`, `SECURITY_FRONTEND_ORIGIN` bằng `W`. Web gọi `W/api/…`, Caddy chuyển tiếp giữ nguyên path đến `127.0.0.1:33001`. `/health` và `/ready` của Backend chỉ kiểm qua loopback. Audit Service ở `127.0.0.1:38090`. |
| Tách deployment | Dấu nhận dạng build khớp `profile/deploymentId/buildId/issuer/redirectUri` của bản chọn. SQLite tại `backend/attendance.sqlite` có đúng marker `qr_lan_identity` cho project, realm, deployment và issuer. `audit_meta.instance` khớp `manifest.auditInstance`. Bootstrap từ chối recovery marker, seed `backend/staff.json`, schema không phù hợp, binding ngoài hoặc staff local lệch IAM. |

Nguồn đối chiếu gồm [hợp đồng IAM](../deploy/qr-lan/identity.contract.json), [kiểm profile](../deploy/qr-lan/profile.cjs), [kiểm callback trong trình duyệt](../web-unified/src/identity-profile.mjs), [OIDC adapter](../shared/auth-controller.mjs), [preflight SQLite/IAM](../backend/qr-lan-startup.js) và [kiểm JWT](../backend/auth.js).

## 2. Thứ tự người vận hành cần thực hiện

1. **Làm ngay, chỉ đọc.** Mở PowerShell 5.1 trên laptop đích, chạy khối A bên dưới. Ghi tình trạng cổng, Caddy, Engine và kết quả đọc firewall. Chốt với quản trị mạng hai FQDN, IPv4/CIDR, VLAN, phân giải DNS trên điện thoại và cách giới hạn truy cập. Nếu chưa đo được peer phía Keycloak qua Docker Desktop, ghi “chờ đo” và giữ cổng vào đóng.
2. **Trình duyệt trước mọi thay đổi.** Ghi người phụ trách mạng, IAM, dữ liệu và người có quyền đóng ingress; cửa sổ thử, hai máy, hai owner tổng hợp riêng (A trên Android, B trên iPhone), tài khoản đọc audit, điểm chấm đã khảo sát, sai số điểm chuẩn, chính sách vị trí/lưu audit và người xử lý `MANUAL_REVIEW`. Duyệt DNS, TLS/trust trên các thiết bị, Caddy, firewall, Docker/DB/IAM riêng, backup và kế hoạch phục hồi. Kết quả Windows đã đủ cho bước build/browser fixture.
3. **Chỉ sau phê duyệt hạ tầng.** Quản trị viên tạo tài nguyên LAN riêng theo runbook. Giữ truy cập từ điện thoại đóng. Dùng secret riêng cho từng consumer và tệp ở ngoài web root. Kết xuất mẫu, tạo manifest/ID deployment, provision hai PostgreSQL và role ứng dụng, Keycloak/client/audience, roster theo UUID IAM LAN và SQLite thử trong transaction. Kiểm backup nhất quán gồm WAL đã commit, manifest/hash và phục hồi trên bản sao. Build Web với profile/manifest này rồi đối chiếu artifact trước khi đưa vào `web/`. Mẫu `identity.contract.json` và build fixture của Windows chưa phải gói đã provision.
4. **Xác minh trước khi mở truy cập.** Kiểm profile, schema, CA, marker, điểm chấm và build theo khối C. Sau khi được duyệt gọi IAM thử, chạy bootstrap đối soát, rồi người vận hành khởi động riêng dịch vụ LAN theo runbook. Đo peer, kiểm health loopback, hạn chế Admin API và xác nhận audit đích. Chỉ tiếp tục khi đã kiểm rule dự kiến, đường đóng ingress và baseline Copy-Dev.
5. **Trong cửa sổ thử đã duyệt**, chỉ cho Wi-Fi/VLAN thử tới đúng card/IP:443. Kiểm lại DNS, TLS, discovery và firewall theo khối B/D; thử từ mạng được phép và một mạng đối chứng được phép kiểm. Chỉ sau khi cả hai hostname được điện thoại tin cậy và mạng ngoài bị chặn mới bắt đầu bảng ca ở mục 4.

## 3. Các lệnh kiểm tra bằng Windows PowerShell 5.1

**A — Trước khi cấp hạ tầng.** Các lệnh dưới đây chỉ kiểm mẫu và quan sát máy. Khi lệnh hệ thống trả Access Denied, quản trị viên có thẩm quyền chạy lại **chính truy vấn đọc** trên máy đích.

~~~powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
$ErrorActionPreference = 'Stop'
python -I -B deploy/qr-lan/check_static.py
if ($LASTEXITCODE -ne 0) { throw 'Mẫu QR-LAN chưa đạt' }
python -I -B deploy/qr-lan/test_static.py
if ($LASTEXITCODE -ne 0) { throw 'Kiểm thử tĩnh chưa đạt' }
docker compose --env-file deploy/qr-lan/inputs.env.example -f deploy/qr-lan/compose.yml config --no-interpolate --no-env-resolution --no-path-resolution --quiet
if ($LASTEXITCODE -ne 0) { throw 'Compose mẫu chưa đạt' }
Get-Command caddy.exe -ErrorAction SilentlyContinue | Select-Object Name,Source
Get-NetConnectionProfile | Select-Object InterfaceAlias,NetworkCategory
Get-NetIPAddress -AddressFamily IPv4 | Select-Object InterfaceAlias,IPAddress,PrefixLength
Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -in 443,33001,38080,38090 } |
    Select-Object LocalAddress,LocalPort,OwningProcess
Get-NetFirewallProfile -PolicyStore ActiveStore | Select-Object Name,Enabled,DefaultInboundAction
~~~

Kiểm kê tài nguyên kể cả khi chưa triển khai. Nếu có tài nguyên mang tên project cũ hoặc cổng bị chiếm, xác định chủ sở hữu trước khi tiếp tục. Khi đã triển khai, so sánh mount và network với mẫu, gồm nguồn mount, tên volume và đích trong container; chỉ hiển thị các trường cần đối chiếu.

~~~powershell
if ($env:DOCKER_HOST) { throw 'Cần xác minh đích Docker của phiên trước khi kiểm kê' }
$lanContext = docker context show
if ($LASTEXITCODE -ne 0) { throw 'Chưa đọc được context' }
$lanEngine = docker context inspect $lanContext --format '{{.Endpoints.docker.Host}}'
if ($LASTEXITCODE -ne 0 -or $lanEngine -notmatch '^npipe:////\./pipe/') { throw 'Chưa xác minh Engine cục bộ' }
foreach ($kind in 'container','network','volume') {
    $argsLan = @($kind,'ls')
    $formatLan = '{{.Name}}'
    if ($kind -eq 'container') {
        $argsLan += '-a'
        $formatLan = '{{.Names}}  {{.Status}}  {{.Ports}}'
    }
    docker --context $lanContext @argsLan --filter 'label=com.docker.compose.project=zt-qr-lan' --format $formatLan
    if ($LASTEXITCODE -ne 0) { throw "Không kiểm kê được $kind" }
}
~~~

**B — Bộ đầu vào đã có chủ quản.** Trong cùng phiên PowerShell, chọn tệp JSON công khai có đúng sáu khóa `QR_LAN_WEB_FQDN`, `QR_LAN_IAM_FQDN`, `QR_LAN_BIND_IPV4`, `QR_LAN_CLIENT_CIDR`, `QR_LAN_PROXY_PEER`, `QR_LAN_RUNTIME_ROOT`. Chạy kiểm DNS sau khi có bản ghi được duyệt. Đối chiếu cả kết quả DNS và resolver mà ứng dụng Windows thực dùng.

~~~powershell
$lanInputs = Read-Host 'Đường dẫn JSON sáu trường công khai đã duyệt'
python -I -B deploy/qr-lan/check_static.py --public-inputs $lanInputs
if ($LASTEXITCODE -ne 0) { throw 'Bộ đầu vào chưa hợp lệ' }
$cfg = Get-Content -Raw -Encoding UTF8 -LiteralPath $lanInputs | ConvertFrom-Json
$webOriginLan = 'https://' + $cfg.QR_LAN_WEB_FQDN
$issuerLan = 'https://' + $cfg.QR_LAN_IAM_FQDN + '/realms/company-iam-qr-lan'
foreach ($dnsNameLan in @($cfg.QR_LAN_WEB_FQDN,$cfg.QR_LAN_IAM_FQDN)) {
    $dnsA = @(Resolve-DnsName -Name $dnsNameLan -Type A -DnsOnly -NoHostsFile -ErrorAction Stop |
        Where-Object Type -eq 'A' | Select-Object -ExpandProperty IPAddress -Unique)
    $effective = @([Net.Dns]::GetHostAddresses($dnsNameLan) |
        ForEach-Object { $_.IPAddressToString } | Sort-Object -Unique)
    if ($dnsA.Count -ne 1 -or $effective.Count -ne 1 -or
        $dnsA[0] -ne $cfg.QR_LAN_BIND_IPV4 -or $effective[0] -ne $cfg.QR_LAN_BIND_IPV4) {
        throw 'DNS hoặc đường IPv4/IPv6 thực dùng sai phạm vi'
    }
}
'PASS DNS_WINDOWS'
~~~

**C — Chỉ sau khi có bộ triển khai thử đã duyệt, trước khi phục vụ Web.** Dùng PowerShell riêng, tại gốc bản Copy; chạy phần nạp `$cfg` của B trong phiên này. Giá trị build ID lấy từ bản phát hành thử đã duyệt độc lập với web root. Các lệnh chỉ xuất kết quả. Đối chiếu thêm hash toàn bộ file public với danh mục của bản build đã chọn.

~~~powershell
$lanRoot = (Resolve-Path -LiteralPath '.local/qr-lan').Path
$m = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $lanRoot 'manifest.json') | ConvertFrom-Json
$s = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $lanRoot 'web/qr-lan-build.json') | ConvertFrom-Json
$releaseId = [guid](Read-Host 'Build ID của artifact QR-LAN đã duyệt')
if ($m.profile -cne 'qr-lan' -or $m.project -cne 'zt-qr-lan' -or $m.realm -cne 'company-iam-qr-lan' -or
    $m.webOrigin -cne $webOriginLan -or $m.publicIssuer -cne $issuerLan -or $m.redirectUri -cne ($webOriginLan+'/') -or
    $s.profile -cne 'qr-lan' -or $s.deploymentId -cne $m.deploymentId -or $s.issuer -cne $issuerLan -or
    $s.redirectUri -cne $m.redirectUri -or ([guid]$s.buildId) -ne $releaseId) { throw 'Sai manifest hoặc build' }
$env:ZT_APP_PROFILE = 'qr-lan'
$env:NODE_EXTRA_CA_CERTS = Join-Path $lanRoot 'tls/iam-loopback-ca.pem'
node -e "try {const q=require('./deploy/qr-lan/profile.cjs'),b=require('./backend/qr-lan-startup');q.webProfile(q.runtimeRoot,process.env);b.verifyReadOnly(b.backendProfile(q.runtimeRoot,process.env));console.log('PASS CONFIG_SQLITE')} catch {console.error('BLOCKED CONFIG_SQLITE');process.exitCode=1}"
if ($LASTEXITCODE -ne 0) { throw 'Preflight cấu hình hoặc SQLite chưa đạt' }
~~~

Trong cùng môi trường tiến trình, bước riêng `node backend/start-qr-lan.js --check-bootstrap` phải trả `QR_LAN_BOOTSTRAP_PASS` trước lần khởi động Backend. Bước này có cấp token dịch vụ và có thể sinh sự kiện IAM. Chỉ chạy sau khi được duyệt truy cập IAM tổng hợp. Caddy cần kiểm với binary được chọn và **JSON đã kết xuất** sau khi chứng chỉ sẵn sàng. Đóng phiên PowerShell khi xong để bỏ profile/CA tiến trình.

**D — Sau khi dịch vụ thử đã được duyệt và khởi động.** Dùng các biến công khai ở B. Kiểm Backend trực tiếp trên laptop và TLS qua hai hostname từ một máy thử được phép. `curl.exe` dùng xác minh chứng chỉ mặc định, bỏ cấu hình curl cá nhân, truy cập trực tiếp và không theo redirect. Chỉ đọc tài nguyên công khai.

~~~powershell
$localHealth = Invoke-RestMethod -Uri 'http://127.0.0.1:33001/health' -TimeoutSec 5 -MaximumRedirection 0
if ($localHealth.status -cne 'OK') { throw 'Backend chưa healthy' }
$codeWeb = curl.exe --disable --noproxy '*' --proto '=https' --silent --show-error --max-time 10 --output NUL --write-out '%{http_code}' "$webOriginLan/"
if ($LASTEXITCODE -ne 0 -or $codeWeb -ne '200') { throw 'Web/TLS chưa đạt' }
$oidc = curl.exe --disable --noproxy '*' --proto '=https' --fail --silent --show-error --max-time 10 "$issuerLan/.well-known/openid-configuration"
if ($LASTEXITCODE -ne 0) { throw 'Discovery/TLS chưa đạt' }
$oidc = ($oidc -join [Environment]::NewLine) | ConvertFrom-Json
$protocolLan = "$issuerLan/protocol/openid-connect"
if ($oidc.issuer -cne $issuerLan -or $oidc.authorization_endpoint -cne "$protocolLan/auth" -or
    $oidc.token_endpoint -cne "$protocolLan/token" -or $oidc.jwks_uri -cne "$protocolLan/certs" -or
    $oidc.end_session_endpoint -cne "$protocolLan/logout") { throw 'Sai issuer hoặc endpoint công khai' }
'PASS WEB_TLS_DISCOVERY'
~~~

**Kiểm API sau khi đã duyệt tương tác với IAM và audit thử.** `/ready` kiểm cả Identity Provider. OPTIONS sai origin có thể tạo một sự kiện từ chối trong SQLite thử. Đoạn này thuộc buổi nghiệm thu được duyệt, không nằm trong kiểm kê hiện tại.

~~~powershell
$readyLan = Invoke-RestMethod -Uri 'http://127.0.0.1:33001/ready' -TimeoutSec 10 -MaximumRedirection 0
if ($readyLan.status -cne 'ready') { throw 'Backend hoặc IAM chưa ready' }
$headersLan = @{ Origin=$webOriginLan; 'Access-Control-Request-Method'='POST'; 'Access-Control-Request-Headers'='authorization,content-type' }
$allowedLan = Invoke-WebRequest -UseBasicParsing -Method Options -Uri "$webOriginLan/api/attendance/challenge" -Headers $headersLan -TimeoutSec 10 -MaximumRedirection 0
if ($allowedLan.StatusCode -ne 204 -or $allowedLan.Headers['Access-Control-Allow-Origin'] -cne $webOriginLan) { throw 'Sai CORS origin được duyệt' }
$headersLan.Origin = 'https://other.invalid'
try {
    $deniedLan = Invoke-WebRequest -UseBasicParsing -Method Options -Uri "$webOriginLan/api/attendance/challenge" -Headers $headersLan -TimeoutSec 10 -MaximumRedirection 0
    $statusLan = [int]$deniedLan.StatusCode
} catch [System.Net.WebException] {
    if (-not $_.Exception.Response) { throw 'Không nhận được phản hồi để kiểm CORS' }
    $statusLan = [int]$_.Exception.Response.StatusCode
}
if ($statusLan -ne 403) { throw 'Origin ngoài danh sách chưa bị từ chối như dự kiến' }
'PASS READY_CORS'
~~~

Người phụ trách firewall dùng tên kỹ thuật của rule riêng đã duyệt để kiểm các bộ lọc hiệu lực, rồi rà cả rule khác cho phép rộng hơn trên các profile đang hoạt động. Listener 443 phải khớp **đúng** IPv4 thử; 33001, 38080, 38090 chỉ loopback; hai DB không publish. Từ máy cùng VLAN, `Test-NetConnection -ComputerName $cfg.QR_LAN_WEB_FQDN -Port 443` chỉ xác nhận TCP. Từ mạng đối chứng ngoài phạm vi, truy cập Web/IAM phải bị chặn. Laptop tự kiểm không chứng minh được hai ranh giới này. [Truy vấn firewall của Microsoft](https://learn.microsoft.com/en-us/powershell/module/netsecurity/get-netfirewallrule)

~~~powershell
$ruleLanName = Read-Host 'Tên kỹ thuật của rule LAN đã duyệt'
$rulesLan = @(Get-NetFirewallRule -PolicyStore ActiveStore -Name $ruleLanName -ErrorAction Stop)
if ($rulesLan.Count -ne 1 -or $rulesLan[0].Name -ne $ruleLanName) { throw 'Chưa xác định duy nhất rule LAN' }
$ruleLan = $rulesLan[0]
$ruleLan | Select-Object Name,Enabled,Direction,Action,Profile
$ruleLan | Get-NetFirewallPortFilter | Select-Object Protocol,LocalPort
$ruleLan | Get-NetFirewallAddressFilter | Select-Object LocalAddress,RemoteAddress
$ruleLan | Get-NetFirewallInterfaceFilter | Select-Object InterfaceAlias
$ruleLan | Get-NetFirewallApplicationFilter | Select-Object Program
~~~

## 4. Phiếu nghiệm thu trên từng điện thoại

Thực hiện **riêng trên Android Chrome và iPhone Safari**, trình duyệt thường, cùng Wi-Fi được duyệt. Kiểm DNS riêng/VPN, captive portal và client isolation nếu thiết bị đến sai origin; quản trị mạng xử lý theo chính sách. Với CA nội bộ, người quản lý thiết bị xác minh chain và tin cậy theo chính sách. Trên iOS, profile CA cài thủ công có thể cần bật tin cậy SSL rõ ràng. Khi gặp cảnh báo chứng chỉ, dừng ca. [Hướng dẫn trust của Apple](https://support.apple.com/en-us/102390)

| Ca, theo thứ tự | Thao tác thủ công và điều kiện PASS trên **mỗi** máy |
|---|---|
| 1. HTTPS và OIDC | Mở cả hai FQDN. Đăng nhập tài khoản tổng hợp trên Unified, hoàn tất MFA nếu được yêu cầu. Kiểm IAM đúng realm, authorize dùng code + S256, callback về đúng `W/` và hồ sơ đúng owner/role. Đăng xuất rồi đăng nhập lại. Người kiểm IAM đối chiếu client/audience bằng giao diện quản trị nội bộ; chỉ ghi cờ đạt. |
| 2. Cấp và quét QR | Desktop đăng nhập **cùng owner với điện thoại tương ứng**. Vào `#/work/devices`, tạo thiết bị PENDING, cấp QR rồi dùng camera mở trên trình duyệt hệ thống. Trong ca riêng, owner khác không inspect/liên kết được. QR hết 180 giây, QR cũ sau cấp lại và QR đã dùng đều không tạo liên kết. Cấp QR mới cho ca dương. |
| 3. Lưu khóa | Xác nhận trên điện thoại; trạng thái thành LINKED. Đóng tab, mở lại cùng origin, cùng tài khoản. Kiểm ký thành công tại ca 4/5 bằng khóa đã lưu. Nếu có công cụ chẩn đoán được phép, chỉ ghi boolean `extractable=false` và kết quả ký. LINKED chưa cấp TRUSTED. |
| 4. Vị trí và đối soát | **Làm trước ca chấm vào thành công** vì mỗi owner chỉ có một ca/ngày. Bỏ chọn chia sẻ, sau đó thử từ chối quyền hoặc một mẫu gần biên tại điểm đã duyệt. Lượt ký hợp lệ nhưng thiếu bằng chứng trả **202 MANUAL_REVIEW** và request ID; tải lại vẫn thấy mã của chính mình, chưa có giờ vào. Kiểm không xin vị trí khi mở trang hoặc khi bỏ chọn. |
| 5. Chấm vào/ra | Tại điểm chuẩn được duyệt, cho chia sẻ một lần và chủ động bấm chấm vào. Mẫu mới, `d + a + b ≤ 10 m` và chữ ký hợp lệ → **201**, đúng owner/giờ máy chủ. Chấm ra dùng challenge mới → **200**, đúng cùng bản ghi. Thử trong nhà, ngoài trời và sát hai phía biên; ghi số ca trong/phía ngoài/chưa đủ bằng chứng. Nếu cả buổi chỉ nhận 202 thì ca ghi giờ thành công còn **CHƯA ĐẠT**. |
| 6. Audit và mất phản hồi | Người có vai trò auditor/admin đối chiếu request ID tại Nhật ký truy cập và `#/security/central-audit`. Xác nhận sự kiện đúng owner, thao tác, HTTP và thiết bị ở audit local; cùng request ID đến PostgreSQL Audit. Health trung tâm cần `remote.connected=true` và storage PostgreSQL; HTTP 200 của route health cũng có thể trả `remote=null`. Nếu mất phản hồi, tra bảng công và mã đối soát trước khi thử lại. |
| 7. Thu hồi | Dùng ca/ngày thử còn đủ điều kiện chấm hoặc thiết bị thử riêng để tách lỗi thu hồi khỏi lỗi ca đã đóng. Thu hồi credential → PENDING; thu hồi thiết bị → REVOKED. Khóa cũ và challenge đang mở không được tạo giờ công. Nếu UI đã ngăn gửi, ghi rõ lớp UI và đối chiếu fixture cho kiểm tra giữa hai bước. Lịch sử công/audit trước đó còn nguyên. |

Ghi một dòng cho mỗi ca và nền tảng gồm mã thiết bị thử, hệ điều hành/trình duyệt, thời điểm, HTTP/trạng thái, request ID nếu có, PASS/FAIL/BLOCKED và người kiểm. Ca chưa chạy ghi **NOT VERIFIED**. Chỉ ghi kết quả quan sát; không lưu ảnh QR, HAR, URL callback đầy đủ, header xác thực, khóa, OTP hay tọa độ thô. Hai owner hoặc hai ngày thử tách biệt tránh xung đột điều kiện mỗi người một ca/ngày. Chữ ký xác nhận quyền dùng khóa; GPS do client cung cấp và sai số trong nhà giới hạn khả năng xác nhận hiện diện 10 m. [Logic vị trí](../backend/attendance-location.js) · [API chấm công](../backend/app.js) · [Audit trung tâm](../backend/central-audit.js)

## 5. Điều kiện dừng và rollback

Hai rủi ro cần kiểm tại chỗ là client đi qua proxy ngoài dự kiến và khóa trình duyệt bị mất hoặc bị sử dụng trên một thiết bị đã bị kiểm soát. Caddy lấy địa chỉ từ peer trực tiếp rồi đặt lại header chuyển tiếp; đối chiếu IP tại proxy với audit trong mạng thử, không dùng IP làm bằng chứng hiện diện. Khóa P-256 không xuất được vẫn có thể được dùng để ký bởi mã chạy cùng origin. Nếu mất bộ nhớ trình duyệt, dừng chấm trên máy đó, kiểm tra trạng thái đã ghi theo owner và dùng quy trình thu hồi/liên kết lại đã duyệt. Tránh mở QR bằng trình duyệt nhúng hoặc tab riêng tư khi kiểm độ bền khóa.

| Phát hiện | Xử lý đã dự kiến cho người vận hành |
|---|---|
| Sai project/issuer/callback, DB/mount dùng chung, CA/SAN sai, truy cập được từ mạng ngoài hoặc header nguồn không đáng tin | Dừng trước đăng nhập/phát QR. Nếu ingress đã mở, người có thẩm quyền đóng riêng đường LAN đã duyệt, giữ bằng chứng cấu hình đã lọc. |
| Sai owner ghi được giờ, khóa đã thu hồi vẫn chấm được, có giờ công khi cần rà soát, mất sự kiện local hoặc chưa chứng minh được audit trung tâm | Dừng giao dịch thử. Tra request ID, bảng công, outbox và PostgreSQL LAN. Khoanh vùng lỗi trước khi quyết định gửi lại hay phục hồi. |
| GPS thiếu chính xác hoặc người dùng rút đồng ý | Dừng phần đánh giá vị trí, giữ quyền rà soát qua biên nhận. Không suy ra người dùng vắng mặt. Chỉ quyết định sử dụng thực tế sau khi chủ nghiệp vụ duyệt số ca sai, ngưỡng chấp nhận và phương án bổ trợ. |

Người vận hành ngừng phát QR, giữ DB/volume/audit LAN, chỉ thu hồi credential thử sau đối soát. Hoàn nguyên riêng rule, vhost, DNS và trust dành cho LAN theo baseline đã lưu; kiểm lại Copy-Dev. Phục hồi DB cần phê duyệt riêng và bản backup đã thử phục hồi. **Điểm dừng 2F là trình duyệt hạ tầng**; chưa thực hiện bất kỳ bước cấp hạ tầng, chấm công hay thu hồi thật nào.

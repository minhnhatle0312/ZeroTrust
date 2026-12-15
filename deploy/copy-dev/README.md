# Copy-dev — A0.2, chỉ chuẩn bị offline và kiểm tra trước ghi

Workspace duy nhất: `D:\ZeroTrust - Copy`. Không dùng launcher/setup cũ.
Website duy nhất: Unified15175; Backend13001; IAM18080; Audit18090.
Project `zt-copy-dev`, realm `company-iam-copy-dev`. Không dùng dữ liệu/credential dự án gốc.

## Runtime cập nhật 02/12/2026

Đọc docs/PROJECT_CONTEXT.md trước khi thao tác. Các giả định A0.2 trong tài liệu này
là lịch sử; không chạy lại prepare/reset. Workspace hiện tại là D:\IAM-ZeroTrust.
Đăng nhập người dùng qua http://localhost:15175; master admin vẫn ở
http://localhost:18080/admin/.

Build giao diện hiện tại bằng PowerShell:

```powershell
$env:ZT_COPY_DEV_LOCAL_LOGIN='true'
npm --prefix web-unified run build -- --outDir ../.runtime/qr-fix-build
```

Gateway dùng `node scripts/copy_dev_gateway.mjs`, chiếm cổng 15175 thay Vite preview.
Backend dùng IAM_BACKEND_ENV trỏ tới
.local/copy-dev-backups/reset-20261202T101458Z/backend-runtime.env hiện tại.
Không chạy thêm tiến trình nếu cổng đã được dùng; tiến trình nền cần cửa sổ ẩn.
Realm frontendUrl và public issuer Backend đều phải dùng http://localhost:15175.
Theme nguồn ở keycloak/themes/nhip-local, runtime ở /opt/keycloak/themes/nhip-local.
Nếu recreate container cần copy lại theme vào đúng container có label project
zt-copy-dev, service keycloak; không reset dữ liệu để khôi phục theme.

Chấm công máy tính: Thiết bị của tôi → đăng ký máy → Liên kết trình duyệt này;
sau đó Chấm công → Tạo QR → Xác nhận bằng khóa thiết bị. Không cần camera.
Khóa nằm trong đúng trình duyệt đã liên kết; xóa dữ liệu trình duyệt cần liên kết lại.

## Các lệnh offline

Chạy từ workspace bằng PowerShell có quyền đọc Docker Desktop, không cần tự nâng quyền:

```powershell
python -I -B scripts/copy_dev.py check --metadata
if ($LASTEXITCODE -ne 0) { throw 'Preflight BLOCKED' }
python -I -B scripts/copy_dev_prepare.py prepare
if ($LASTEXITCODE -ne 0) { throw 'Preparation BLOCKED' }
python -I -B scripts/copy_dev_runtime.py check
if ($LASTEXITCODE -ne 0) { throw 'Runtime preflight BLOCKED' }
```

Không có lệnh Docker write trong ba script này. Preflight cần đọc được Engine/context,
labels, tên container/volume/network và xác nhận bốn cổng rảnh. Resource copy-dev đã tồn tại
sẽ BLOCKED; không tự reuse/xóa. Không lấy Config.Env hoặc raw Docker logs.

## Những gì prepare tạo khi preflight PASS

- `.local/copy-dev/compose.env`, `backend.env`, `web-unified/.env`: credential mới sinh bằng
  secrets.token_urlsafe; không lấy .env cũ. Private ACL được đặt và kiểm tra trước khi ghi secret.
- `compose.json`: năm service/project/volume/network riêng; mount readonly, không autocreate.
- `keycloak/realm.json`: một public client employee-portal, Code+PKCE S256,
  redirect/origin15175, audience employee-api; service client copy-dev-control riêng.
- Sáu tài khoản tổng hợp Admin/Manager/Employee/Auditor có UUID mới, vẫn disabled và
  requiredActions UPDATE_PASSWORD/CONFIGURE_TOTP. Chưa đặt mật khẩu người dùng/activate.
- `backend/proposed-staff.json`: đề xuất, KHÔNG phải staff.json được bootstrap chấp nhận.
- LDAP LDIF/slapd, mật khẩu bind/admin riêng dạng hash; CA3072-bit và server certificate
  SAN ldap, thời hạn90 ngày. CA private key ngoài mount, LDAP private key trong mount readonly.
- `private/federation-plan.json`: READ_ONLY, provider disabled; chờ observed IDs và role grants.
- `manifest.json`: deployment UUID, identityVerified=false, prepared-not-provisioned.
- `prepared-files.json`: hash artifact, không chứa nội dung credential.
- `.runtime/copy-dev`: vùng artifact riêng, không secrets.

Prepare không mở SQLite runtime, không seed/migrate, không gọi IAM/LDAP hay khởi động dịch vụ.
SQLite/schema/marker/rollback được kiểm thử fixture riêng. Runtime DB cần đối soát ID IAM
thực trước initializeCopyStore; không dùng mock để đặt identityVerified hoặc tạo staff runtime.

## Kiểm tra runtime và chạy lại

Runtime checker kiểm lại source/metadata/ports, Git ignore, ACL, path redirect, artifact set/hash,
credential keys/độ mạnh/không dùng chung, endpoint, realm/client/users, LDIF hash/bind credential,
TLS chain/hostname/keypair và Compose resolve với env runtime. Raw config không được in/lưu.

Gọi prepare lần nữa chỉ trả ALREADY_PREPARED sau khi checker PASS, không đổi secret/UUID/file.
Nếu lượt trước bị gián đoạn hoặc artifact bị sửa/mất thì BLOCKED; không ghi đè hoặc cleanup.
Sau khi service đã chạy, checker pre-start cố ý BLOCKED vì resource/port tồn tại; không dùng
nó làm lệnh restart/update. Cần workflow quản lý resource đã quan sát riêng ở giai đoạn sau.
Hash seal phát hiện thay đổi sau chuẩn bị, không phải chữ ký chống chính owner sửa cả seal.

## Lệnh A0.2.3 cần phê duyệt riêng — CHƯA CHẠY

Sau khi người dùng duyệt rõ Docker write, chạy lại checker ngay trước up:

```powershell
python -I -B scripts/copy_dev_runtime.py check
if ($LASTEXITCODE -ne 0) { throw 'Do not start: preflight BLOCKED' }
& 'C:\Program Files\Docker\Docker\resources\bin\docker.exe' --context desktop-linux compose --project-name zt-copy-dev --project-directory 'D:\ZeroTrust - Copy' --env-file '.local/copy-dev/compose.env' -f '.local/copy-dev/compose.json' up -d --build
```

Lệnh up tạo/build/chạy năm service riêng và yêu cầu Keycloak import lúc khởi động. Xác nhận kết quả bằng discovery và Admin API.
Không chạy trong A0.2.1/A0.2.2. Không down/prune/xóa resource nào.
Cần phê duyệt riêng tiếp cho grants, federation, activate/MFA và initialize/migrate SQLite sau
khi xác minh target/observed identity. Backend/Unified chưa được khởi chạy bởi lệnh trên.
Không chạy Backend trước khi copy-dev-startup xác nhận DB/schema/marker/audit sẵn sàng.

## Bằng chứng lượt này

Template/Compose resolve với credential giả và bốn cổng: PASS.
Docker metadata trong sandbox: ACCESS_DENIED; vì vậy chưa tạo runtime/credential/CA/SQLite.
Docker29.9.1 và hai project gốc đang chạy là thông tin người dùng xác nhận, không thay thế
preflight của script. Không thử nâng quyền, không chạy Docker write.
Browser/Unified browser/build PASS là kết quả người dùng xác nhận; lượt này không đổi frontend.
Các file .dockerignore LDAP/Audit đã bổ sung loại trừ env/private key/database/backup/credentials.

## A0.2.3.4 — Kiểm tra stack đang chạy và xin duyệt import online

Trong PowerShell có quyền đọc Docker Desktop, tại thư mục Copy-Dev, chạy lệnh chỉ đọc:

```powershell
python -I -B scripts/copy_dev_import_check.py
```

Công cụ đối chiếu artifact với hash đã niêm phong, xác minh container, môi trường, cổng,
volume dữ liệu và thành viên network trước khi kiểm tra Audit bằng Bearer và bind LDAPS
bằng reader qua TLS. Các kết quả cần thấy gồm ARTIFACT_PASS, DOCKER_PASS,
AUDIT_POSTGRES_PASS và LDAPS_BIND_PASS. Kết quả cũng ghi nhận cờ import,
mount trong container và hash của realm được mount nếu có.

Discovery 404 chưa xác định nguyên nhân. Compose nguồn dùng `start-dev`;
Compose đã chuẩn bị dùng `start-dev --import-realm` và mount thư mục import.
Keycloak 26.8.0 hỗ trợ file `realm.json` qua singleFile provider lúc khởi động.
Nếu cờ, mount và hash đều đúng, đối chiếu log khởi động Keycloak trong môi trường riêng
để xác định import đã đọc file hay gặp lỗi. Chỉ chia sẻ mã lỗi đã lọc.

Sau khi người vận hành phê duyệt riêng việc tạo realm, entry point là
`python -I -B scripts/copy_dev_import_realm.py --create-realm`. Script chạy lại kiểm tra
stack, lấy token trong bộ nhớ từ master ở loopback 18080 và chỉ POST một lần sau khi
Admin API xác nhận realm đích trả 404. Nếu realm tồn tại, dừng. Nếu đã in
CREATE_ATTEMPT mà chưa in REALM_IMPORT_PASS, kiểm tra chỉ đọc trạng thái IAM trước
khi quyết định tiếp. Hậu kiểm bao gồm discovery, cấu hình hai client, role, sáu
UUID/role, required actions, audience và danh sách provider federation. Năm fixture
khác phải còn disabled; `admin01` chỉ được enabled khi không còn required action và
đã có OTP credential.

## A0.2.4 — Kiểm kê sau import và chuẩn bị LDAP Federation

Realm đã được người vận hành import thành công. Trong PowerShell có quyền Docker Desktop,
chạy kiểm kê bằng lệnh sau tại thư mục Copy-Dev.

```powershell
python -I -B scripts/copy_dev_federation.py
```

Chế độ mặc định xác thực vào Admin API sau khi kiểm tra stack. Nó đọc issuer,
client, realm roles, UUID và required actions theo artifact; contract quy định issuer,
client và LDAP, không chứa UUID người dùng. Kết quả verifiedUsers đối chiếu cả UUID
trong phản hồi GET. Để tìm đúng service account, script dùng một SELECT chỉ đọc
trên PostgreSQL IAM rồi đọc role hiệu lực và group membership qua Admin API.
Kiểm tra CA trong container Keycloak, bind và đọc membership bằng reader tại
ldaps://ldap:636. Bind từ chính provider Keycloak còn chờ nghiệm thu riêng.
Subject mapper có thể được cung cấp bởi client scope `basic`; kiểm kê xác nhận
scope này có mapper `oidc-sub-mapper` bật claim trong access token, không thêm mapper
trùng vào client live.

Sau khi đã duyệt rõ quyền quản lý tài khoản của Backend, lệnh ghi riêng là:

```powershell
python -I -B scripts/copy_dev_federation.py --grant-user-provisioning
```

Lệnh gán role `manage-users` cho service account `copy-dev-control` và thêm đúng
role đó vào scope mapping của client, để claim được phép xuất hiện trong token
client-credentials. Không gán `realm-admin`, không đổi quyền `admin01` và không tạo
tài khoản người dùng. `fullScopeAllowed` phải tiếp tục `false`; preflight và hậu kiểm
kiểm tra cấu hình client, role trực tiếp/hiệu lực và scope mapping chính xác.
Quyền này cho Backend khả năng quản lý người dùng trong realm nên secret của
service account phải được bảo vệ. `MANAGE_USERS_GRANT_ATTEMPT` hoặc
`MANAGE_USERS_SCOPE_ATTEMPT` nghĩa là POST đã bắt đầu. Nếu lệnh dừng sau một trong
các dấu này mà chưa có `MANAGE_USERS_GRANT_PASS`, không chạy lại ngay: trước tiên
dùng lệnh kiểm kê không cờ để xác nhận trạng thái. Sau khi thay đổi scope, cần xác
minh role có trong token mới và làm mới token Backend đã cache trước khi kết luận
API tạo tài khoản hoạt động.

Provider theo plan dùng READ_ONLY, NO_CACHE, entryUUID, bind reader, chỉ tìm
uid=ldap-* dưới ou=people; sync đăng ký tắt, hai chu kỳ sync đặt -1. importEnabled=true
có thể tạo hồ sơ IAM khi provider được bật và có truy vấn. Cần duyệt riêng bước bật.
Thuộc tính employeeType đi vào nhip.directory.status; phải kiểm tra chính sách
từ chối tài khoản nguồn disabled trước khi cho phép đăng nhập.

Ba đường dẫn được dự kiến là /directory/employees → employee,
/directory/managers → manager và /directory/auditors → auditor. Nhóm cha cần
rỗng quyền, mỗi role đích là realm role đơn, mỗi người chỉ ở một nhóm nghiệp vụ.
Trước mọi grant cần duyệt danh sách thành viên thực tế, không chỉ đếm số lượng,
và kiểm tra quyền trực tiếp/kế thừa trên từng người dùng. Group mapper chỉ ánh xạ
membership; gán role cho group là một thay đổi IAM riêng.

**Các thao tác cần phê duyệt riêng**

1. Cờ `--stage-disabled-provider` chỉ tạo component copy-dev-ldap ở trạng thái disabled.
   Keycloak có thể tự sinh mapper mặc định. Công cụ đọc lại cấu hình và liệt kê
   tình trạng tám mapper dự kiến. Keycloak che bindCredential khi đọc nên chỉ có
   thể xác nhận bind bằng credential đã chuẩn bị và hậu kiểm các cấu hình đọc được.
2. Sau khi đã xem mapper mặc định, cờ `--stage-missing-mappers` bổ sung các mapper
   còn thiếu với provider vẫn disabled. Công cụ đối chiếu cả thuộc tính đích để nhận
   diện mapper mặc định khác tên, dừng nếu gặp xung đột. Group mapper cần /directory
   đã tồn tại và không mang role. Nếu cần tạo group hoặc sửa mapper mặc định, lập
   thay đổi riêng. Công cụ không cấp role, kích hoạt provider hay chạy sync.
3. Với mọi CREATE_ATTEMPT gặp timeout/lỗi hoặc hậu kiểm chưa đạt, chạy lại **chế độ
   kiểm kê** để xác định những component thực sự đã tồn tại. Mỗi POST là một giao
   dịch riêng. Không chạy đồng thời với thao tác quản trị Federation khác.

### A0.2.4.4 — Đối soát dữ liệu và sửa ba mapper đã kiểm kê

Tại thư mục Copy-Dev, chạy `python -I -B scripts/copy_dev_mapper_remediation.py`
trong PowerShell có quyền Docker. Lệnh đọc inetOrgPerson một cấp dưới usersDn qua
LDAPS và so với username/email hiện tại của sáu UUID IAM. Kết quả ldapPeople chỉ
gồm số đếm. Hồ sơ thiếu UID nên không phân loại được cũng chặn ghi. Để duyệt,
kiểm tra pass=true, số firstNameWouldChange chấp nhận được, ba mapper đều BEFORE,
và READ_ONLY_CHECK_PASS.

Sau phê duyệt riêng và trong khoảng thời gian chỉ một người quản trị IAM/LDAP,
lệnh ghi là `python -I -B scripts/copy_dev_mapper_remediation.py --apply-three-mappers`.
Script kiểm tra lại dữ liệu, provider disabled và bảy component. Mỗi PUT mang id,
name, providerId, providerType, parentId và subType nếu có, lấy từ mapper vừa đối chiếu.
Keycloak 26.8.0 dùng providerType và providerId của payload để lọc secret trong admin
event. Phần config chỉ chứa các khóa được duyệt. Mỗi UPDATE_VERIFIED xác nhận đã
đọc lại cả bảy component.
Ba PUT là ba giao dịch. Khi timeout, HTTP lỗi hoặc hậu kiểm lỗi, dừng mọi thao tác
ghi và chạy lại lệnh không cờ. BEFORE/AFTER lẫn nhau hoặc DRIFT cần đối soát riêng.
Không chạy lại cờ ghi hay tự rollback. Sau đợt hoàn tất, kiểm kê lại phải cho ba AFTER.

### A0.2.4.5 — Chuẩn bị cây group

Trong PowerShell có quyền Docker tại workspace Copy-Dev, chạy kiểm kê:

```powershell
python -I -B scripts/copy_dev_groups.py
```

GROUP_INVENTORY_PASS cho biết cây đã được duyệt qua từng trang. Kết quả groups ghi
ABSENT hoặc UUID của từng đường dẫn. Công cụ dừng nếu các tên đích xuất hiện ở nhánh
khác, nếu cây đích chứa group ngoài thiết kế, hoặc group đích có role, thành viên
hay thuộc danh sách default groups. Trước khi tạo cần đối chiếu kết quả và duyệt riêng.

Lệnh sau phê duyệt là `python -I -B scripts/copy_dev_groups.py --create-directory-groups`.
Script kiểm tra provider disabled và ba mapper AFTER, tạo /directory trước, rồi
tạo các con còn thiếu bằng UUID cha đã xác minh. Chỉ gửi name. Sau mỗi HTTP 201,
đối chiếu UUID từ Location với cây và chi tiết group, gồm parentId và path.
Nếu timeout hoặc gặp HTTP lỗi, chạy lại kiểm kê không cờ. Các bước đã thành công
được giữ lại. Khi tiếp tục sau rà soát, script chỉ tạo các đường dẫn còn thiếu.
Sau DIRECTORY_GROUPS_VERIFIED, kiểm kê không cờ phải cho bốn UUID.

### A0.2.4.6 — Bốn mapper còn thiếu

Ba mapper username/email/firstName đã AFTER và bốn group đã được người vận hành
xác nhận UUID. Từ checkpoint này dùng entry point dưới đây để kiểm kê và staging
bốn mapper. Preflight xác minh provider disabled, UUID cả cây, quyền/membership
rỗng, các mapper đã sửa và các mapper mặc định được giữ lại.

```powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
python -I -B scripts/copy_dev_missing_mappers.py
```

Kiểm tra exit code 0 và MAPPER_INVENTORY_PASS. ldapPlanMatches chỉ xuất số hồ sơ
và nhóm sau khi kiểm tra LDAPS khớp từng bản ghi trong LDIF niêm phong. Tại
checkpoint này LDIF có một ou, employeeType=disabled, businessCategory=true
(chuỗi) cho mỗi user trong phạm vi. So sánh từng DN thành viên, không in dữ liệu cá nhân.
mapperStates liệt kê MISSING hoặc MATCH. REVIEW_REQUIRED, UUID lệch hay dữ liệu
LDAP khác plan đều cần điều tra trước khi duyệt.

Sau phê duyệt riêng, khi chỉ một người quản trị thay đổi LDAP/IAM, chạy
`python -I -B scripts/copy_dev_missing_mappers.py --create-missing-mappers`.
Mỗi POST chỉ tạo một component dưới provider đã ghim, theo thứ tự team, status,
MFA, group. Script kiểm kê lại trước và sau từng POST, dừng ở lỗi đầu tiên.
Sau FOUR_MAPPERS_VERIFIED chạy lại lệnh không cờ và kiểm tra bốn MATCH.
Nếu timeout, HTTP lỗi hoặc hậu kiểm sai, chạy kiểm kê không cờ, xác định phần
đã ghi rồi mới quyết định tiếp. Không tự rollback. Không chạy lại remediation
hoặc group creation để hậu kiểm giai đoạn này.

Ba attribute mapper dùng read.only, always.read.value.from.ldap và
is.mandatory.in.ldap đều true. Group mapper dùng groups.dn=ou=groups,dc=company,dc=local,
groups.path=/directory, groupOfNames, cn, member kiểu DN, READ_ONLY,
LOAD_GROUPS_BY_MEMBER_ATTRIBUTE. membership.user.ldap.attribute=uid chỉ được
Keycloak sử dụng khi kiểu membership là UID. preserve.group.inheritance,
ignore.missing.groups và drop.non.existing.groups.during.sync đều false.
Việc bật provider, sync, cấp role hoặc đổi Required Actions thuộc các bước duyệt riêng.

## A0.2.4.7 — Kiểm kê trước kích hoạt Federation

Trong PowerShell có quyền đọc Docker Desktop, giữ nguyên cấu hình trong thời gian chạy.

```powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
python -I -B scripts/copy_dev_federation_readiness.py
```

Công cụ chỉ có chế độ kiểm kê. Exit 0 và inventory=PASS xác nhận các phép đọc đạt; quyết định kích hoạt còn phụ thuộc vào kiểm thử disabled, MFA, quyền và audit đầu cuối. Xem [báo cáo readiness và quy trình khôi phục](../../docs/COPY_DEV_LDAP_FEDERATION_READINESS.md).

## A0.2.4.8 — Nghiệm thu chính sách LDAP và MFA

Người vận hành xác nhận inventory=PASS, 6 local, 0 federated, 11 mapper, 4 group, TTL 300 giây. Khi cần kiểm kê mới, dùng lệnh PowerShell chỉ đọc ở A0.2.4.7. Bản đề xuất federation-enforcement.proposal.json dùng để rà soát trong môi trường cô lập. Backend mới yêu cầu acr “2” và amr chứa pwd, otp cho tài khoản cần MFA. **NO-GO** cho kích hoạt đến khi kiểm chứng lookup/import, cấp token, SSO/refresh và audit. [Điều kiện nghiệm thu và khôi phục](../../docs/COPY_DEV_LDAP_NO_GO_REMEDIATION.md)

## A0.2.4.9 — Integration Lab LDAP

Lab dùng project zt-federation-lab, realm company-iam-federation-lab, Keycloak 28080, Audit 28090, Backend 23001 và callback 25175. Trong PowerShell tại workspace Copy, chạy bước chỉ đọc trước khi phê duyệt:

```powershell
python -I -B scripts/federation_lab.py static
python -I -B scripts/federation_lab.py preflight
```

Đã chạy 478 test cô lập đạt; Docker runtime lab còn BLOCKED trong sandbox. Xem [lệnh prepare/start sau phê duyệt, kiểm tra từng ca và phục hồi](../../docs/COPY_DEV_LDAP_INTEGRATION_LAB.md). Giữ provider Copy-Dev disabled.

## A0.2.4.10 — MFA LoA2 riêng cho employee-portal

Backend Copy-Dev giữ nguyên chính sách: tài khoản cần MFA phải có `acr=2` và
`amr` chứa cả `pwd`, `otp`. Khi `/api/profile` trả `403 MFA_ASSURANCE_REQUIRED`,
không tắt hoặc hạ kiểm tra MFA ở Backend.

Flow `copy-dev-employee-portal-loa2` được tạo từ flow `browser`, thêm điều kiện
LoA 2 (tối đa 300 giây) cùng authenticator reference `pwd`/`otp`, rồi gắn bằng
browser-flow override **chỉ trên `employee-portal`**. Realm vẫn dùng flow mặc định
`browser`; không sửa user, role, LDAP, Backend policy, PKCE, redirect URI, scope
hoặc mapper client. Các client còn lại giữ nguyên flow binding.

Từ PowerShell tại `D:\IAM-ZeroTrust`, kiểm tra chỉ đọc:

```powershell
Set-Location -LiteralPath 'D:\IAM-ZeroTrust'
python -I -B scripts/copy_dev_mfa_assurance.py
```

Sau khi đã duyệt thay đổi IAM, lệnh ghi tường minh là:

```powershell
python -I -B scripts/copy_dev_mfa_assurance.py --apply
```

Script kiểm tra artifact/runtime trước khi ghi, tạo snapshot riêng tư có ACL và
Git ignore, hoàn tất flow, rồi mới đổi binding. Nếu lệnh dừng sau khi tạo flow,
không chạy `--apply` lại ngay; dùng đúng `realm-flow-state.json` do lệnh trước
in ra để tiếp tục:

```powershell
python -I -B scripts/copy_dev_mfa_assurance.py --resume '.local\copy-dev-backups\<snapshot>\realm-flow-state.json'
```

Khôi phục binding browser trước thay đổi, không xóa flow để giữ đường kiểm tra:

```powershell
python -I -B scripts/copy_dev_mfa_assurance.py --rollback '.local\copy-dev-backups\<snapshot>\realm-flow-state.json'
```

Keycloak che giá trị `default.reference.*` khi đọc Admin API. Trạng thái
`KEYCLOAK_REFERENCE_CONFIG_VALUES_REDACTED` nghĩa là API đã nhận cấu hình nhưng
không cho đối chiếu trực tiếp hai giá trị; nó không thay cho kiểm thử token thật.
Sau cập nhật, đăng xuất rồi đăng nhập mới qua `employee-portal` và hoàn tất OTP.
Xác nhận `/api/profile` trả 200. Nếu vẫn bị chuyển về trang đăng nhập, chỉ chia
sẻ mã lỗi `MFA_ASSURANCE_REQUIRED` (nếu có), không gửi token/cookie hay ảnh chứa
thông tin đăng nhập.

## Kiểm kê writer và SQLite runtime Copy-Dev

`scripts/inspect_sqlite_writers.py` chỉ nhắm các tệp cố định trong
`.local/copy-dev/backend/`: `attendance.sqlite`, WAL/SHM/journal, `staff.json`,
marker recovery và các sidecar `.attendance.sqlite.provision-*`. Script không
đọc nội dung database, không dừng process và không thao tác Docker ghi. Chạy từ
PowerShell Administrator để đọc file handles, process, service, Scheduled Task
và Docker bind mounts:

```powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
python -I -B scripts/inspect_sqlite_writers.py
```

Chỉ `REVIEW_REQUIRED` với `administrator=true` và mọi phần kiểm kê `OK` mới là
bằng chứng đầy đủ cho người vận hành xem xét; trạng thái này không tự cho phép
xóa hoặc sửa file. `BLOCKED_INVENTORY`, Restart Manager `29`, `PermissionDenied`
hoặc Docker query thất bại có nghĩa là chưa biết writer, không phải “không có
writer”. Không xóa WAL/SHM hoặc sidecar provision khi chưa xác định chủ sở hữu,
backup và kế hoạch khôi phục.

Runtime checker tách artifact đã niêm phong khỏi SQLite runtime: cho phép đúng
database Copy-Dev và WAL/SHM của nó, nhưng vẫn xác minh hash các đầu vào chuẩn bị.
Database chỉ được mở `mode=ro` để đối chiếu marker, schema, audit collectors,
`integrity_check` và `foreign_key_check`. Sidecar provision cũ được chặn để rà
soát riêng; không được xóa hoặc cập nhật `prepared-files.json` nhằm vượt guard.

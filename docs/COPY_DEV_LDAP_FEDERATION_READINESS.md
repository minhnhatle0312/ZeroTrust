# A0.2.4.7 — Mức sẵn sàng kích hoạt LDAP Federation

**Kết luận ngày 21/11/2026 — NO-GO. Giữ provider disabled.** Bốn mapper mới đã MATCH theo hậu kiểm của người vận hành. Điểm chặn chính là ảnh hưởng của lần lookup đầu tiên đối với tài khoản LDAP có trạng thái disabled. Còn thiếu kiểm kê mới từ máy có quyền Docker và bằng chứng đăng nhập, MFA, token, quyền hiệu lực và audit đầu cuối trên môi trường tích hợp cô lập.

## Bằng chứng theo thành phần

| Hạng mục | Trạng thái | Bằng chứng và giới hạn |
|---|---|---|
| Docker, realm, Audit PostgreSQL, LDAPS bind | PASS ở lần kiểm kê của người vận hành; BLOCKED trong phiên này | Docker Desktop trả permission denied tại named pipe. Trạng thái hiện thời cần lấy lại bằng lệnh bên dưới. |
| Provider và mapper | PASS theo người vận hành | Realm company-iam-copy-dev, provider 4b791c84-fa67-51e0-adbc-e91ad0cd1300 disabled. Ba mapper username/email/firstName AFTER, lastName, creation date, modify date, Kerberos và bốn mapper bổ sung tạo thành 11. Bốn mapper bổ sung MATCH. |
| Cấu hình provider | PASS trên plan | READ_ONLY, NO_CACHE, entryUUID, importEnabled=true, syncRegistrations=false, fullSyncPeriod và changedSyncPeriod đều -1. Search một cấp tại ou=people,dc=company,dc=local với inetOrgPerson và (uid=ldap-*). |
| LDAP và membership | PASS theo kiểm kê trước và fixture; hiện thời NOT VERIFIED | Ba user, ba group, một DN thành viên mỗi group. Kiểm kê mới so sánh chính DN và tập thành viên với LDIF đã niêm phong, phát hiện cả trường hợp đổi chỗ hai DN dù số lượng vẫn đúng. |
| Thuộc tính | PASS trên fixture; hiện thời NOT VERIFIED | Đối chiếu uid, mail, givenName, sn, cn, ou, employeeType, businessCategory theo từng DN, đủ một giá trị. Kiểm tra trùng uid/mail và xung đột với username/email IAM. Plan có ba employeeType=disabled và ba businessCategory=true. |
| LDAPS | PASS theo kiểm kê trước; hiện thời NOT VERIFIED | Reader bind qua ldaps://ldap:636, xác minh CA và hostname bắt buộc. So sánh SHA-256 CA gắn trong Keycloak với CA của Copy-Dev. Bind từ container LDAP và phép so CA chưa chứng minh một lần lookup từ JVM của Keycloak. |
| Group mapper | PASS theo người vận hành và test cấu hình | Dưới /directory, groups DN là ou=groups,dc=company,dc=local. groupOfNames, cn, member kiểu DN, LOAD_GROUPS_BY_MEMBER_ATTRIBUTE, READ_ONLY. membership.user.ldap.attribute=uid dành cho kiểu UID. preserve.group.inheritance, ignore.missing.groups và drop.non.existing.groups.during.sync đều false. |
| Bốn group Keycloak | PASS theo người vận hành; quyền hiện thời NOT VERIFIED | Kiểm kê lại UUID, đường dẫn, parent, các group cùng tên, group mặc định, direct memberships, realm/client roles. UUID được ghim trong scripts/copy_dev_missing_mappers.py. |
| Realm, ứng dụng, service account | PASS theo artifact và hồi quy; hiện thời NOT VERIFIED | Đối chiếu hai client với artifact, bốn vai trò nghiệp vụ, quyền trực tiếp và hiệu lực của sáu user, quyền hiệu lực copy-dev-control và danh sách client bật service account. Quyền tối thiểu để Backend thực hiện từng endpoint vận hành phải được thử riêng. |
| User IAM và đồng bộ | PASS theo checkpoint sáu UUID; hiện thời NOT VERIFIED | Kiểm tra sáu user disabled và UPDATE_PASSWORD, CONFIGURE_TOTP theo artifact. SQL chỉ đọc yêu cầu sáu hồ sơ người dùng, một service account và không có hàng mang federation_link. Số đếm là bằng chứng tại thời điểm đọc. Muốn khẳng định không từng có sync cần đối chiếu thêm lịch sử admin event và log có thời gian lưu đủ dài. |
| OIDC, JWT và RBAC | PASS cấu hình/fixture; JWT thực NOT VERIFIED | employee-portal là public client dùng code + S256, issuer http://localhost:18080/realms/company-iam-copy-dev và audience employee-api. Kiểm kê kiểm tra JWKS RS256 và báo thời hạn access token realm/client. Backend fixture ký và kiểm token, từ chối sai issuer/audience, hết hạn, thiếu exp và thiếu quyền. Chưa có token người dùng thật để so exp−iat với cấu hình. |
| MFA, disabled, audit | PASS ở lớp Backend trên fixture; tích hợp IAM NOT VERIFIED | Test MFA chưa cấu hình, Required Action đang chờ, account disabled, quyền bị từ chối và lỗi ghi audit trả 503. Audit health xác thực và đọc được PostgreSQL ở lần kiểm kê trước. Chưa chứng minh một yêu cầu thực đi từ OIDC qua API tới sự kiện audit tương ứng. |

## Nguy cơ quyết định NO-GO

1. **Lookup có thể tạo user IAM trước khi kiểm mật khẩu.** Keycloak 26.8.0 gọi import khi tìm username. Trong doImportUser, Keycloak đặt enabled=true trước khi chạy mapper. Mapper hiện tại chuyển employeeType vào nhip.directory.status. Cơ chế đó chưa thực thi quy tắc disabled ngay tại IAM. Fixture OpenLDAP thiếu userPassword cho ba người và ACL chặn password bind khi employeeType=disabled; một lần bind bị từ chối vẫn có thể để lại user đã import. [LDAPStorageProvider.java của Keycloak 26.8.0](https://github.com/keycloak/keycloak/blob/26.8.0/federation/ldap/src/main/java/org/keycloak/storage/ldap/LDAPStorageProvider.java#L615-L635)
2. **MFA tại Backend và MFA lúc cấp token cần hai bằng chứng.** businessCategory=true đi vào nhip.mfa.required. Sáu user local có Required Actions riêng. Cần chứng minh luồng browser thực sự yêu cầu enrollment và challenge cho user LDAP mới, kể cả khi dùng lại phiên SSO.
3. **Membership có thể xuất hiện ngay khi đọc user.** Mapper tra nhóm qua member DN. Sau kích hoạt, một group mang role hiệu lực có thể cấp quyền cho thành viên LDAP. Keycloak cũng có đường tạo group trong group mapper. Bốn UUID cố định và ba DN đã khớp giảm rủi ro. Cần đo số group, membership và quyền trước/sau lookup trên bản tích hợp. [GroupLDAPStorageMapper.java của Keycloak 26.8.0](https://github.com/keycloak/keycloak/blob/26.8.0/federation/ldap/src/main/java/org/keycloak/storage/ldap/mappers/membership/group/GroupLDAPStorageMapper.java)
4. **Service account hiện được giới hạn quyền.** Backend cần đọc user, groups và role mappings cho một số thao tác. Một phản hồi 403 phải dẫn tới từ chối hoặc trạng thái chưa xác minh. Việc cấp thêm quyền cần có danh sách endpoint thực sự cần và phê duyệt riêng.

## Kiểm kê trên máy vận hành

Chạy trong cửa sổ không có người khác sửa IAM hoặc LDAP. Công cụ đối chiếu artifact và Docker project trước khi dùng thông tin xác thực. Nó chỉ đọc IAM sau bước lấy token quản trị, tìm sáu user local bằng UUID cố định, đọc số lượng hàng IAM qua phiên PostgreSQL read-only và kiểm tra lại provider ở cuối. Công cụ xuất số đếm, TTL và mã lỗi đã lọc. Môi trường đang thay đổi đồng thời cần một lần kiểm kê mới.

```powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
python -I -B scripts/copy_dev_federation_readiness.py
```

Chỉ nhận đợt kiểm kê khi exit code bằng 0 và dòng JSON cuối có inventory=PASS. Kết quả vẫn ghi activation=NO-GO_PENDING_INTEGRATION. Khi BLOCKED, lưu mã lỗi, dừng ở bước tương ứng và chạy lại kiểm kê sau khi đã xác định nguyên nhân. Tránh tìm user LDAP qua Admin Console để kiểm tra trước kích hoạt.

## Kiểm thử cô lập đã chạy

| Bộ test | PASS | FAIL | SKIP |
|---|---:|---:|---:|
| Python test_copy_dev*.py, gồm 9 test readiness mới | 89 | 0 | 0 |
| Python thiết kế LDAP và guard cho identity bindings | 29 | 0 | 0 |
| Backend trong test_copy_dev_source.py, 18 suite | 289 | 0 | 0 |
| Vite Copy-Dev và Backend directory-schedule | 6 | 0 | 0 |
| Backend bootstrap | 22 | 1 | 0 |
| **Tổng** | **435** | **1** | **0** |

Kiểm thử mới cho provider disabled đi đến kết quả kiểm kê, provider enabled trong IAM giả dừng trước lookup, đọc đủ thuộc tính LDAP, collision, quyền kế thừa, service account thừa, dữ liệu đã import, lỗi audit, HTTP 403/500 và timeout. Các trường hợp LDAP unavailable, chứng chỉ lỗi và bind thất bại dùng lỗi mô phỏng ở biên lệnh đọc; kiểm thử chạy lại phép đọc sau khi lỗi hết. Bộ mapper kiểm DN, membership đổi chỗ và cấu hình sai. Directory-errors và identity bindings kiểm lookup qua Admin API giả, role và điều kiện nhận hồ sơ. Các test này không khởi chạy Keycloak, OpenLDAP hay trình duyệt thật.

**FAIL riêng ở bootstrap.** Test “production startup check uses service adapter and never opens/migrates SQLite” truyền realm company-iam và origin 5173 của triển khai cũ. Guard unifiedDeployment yêu cầu Unified origin và issuer Copy-Dev nên trả UNIFIED_DEPLOYMENT_REQUIRED trước phần so UUID. Bộ startup dành riêng cho Copy-Dev đạt 7/7. Cần cập nhật fixture theo hợp đồng Unified ở đợt kiểm thử bootstrap.

## Điều kiện phê duyệt, tích hợp và khôi phục

1. Thu kết quả kiểm kê mới cùng thời điểm, mã thoát và số đếm. Đối chiếu admin events về thay đổi provider/sync, lịch Backend sync và mức giữ log. Xác định người có quyền dừng thử và cơ chế chặn truy cập trong cửa sổ thử.
2. Trên môi trường tích hợp tách biệt có dữ liệu tổng hợp, chốt quy tắc xử lý disabled trước khi lookup. Một phương án để thử là lọc chỉ trạng thái được phép ở nguồn tìm kiếm; phải thử cả trường hợp trạng thái đổi sau khi đã import hoặc có session. Chốt chính sách MFA cho user federated tại luồng IAM. Cần phê duyệt riêng cho thay đổi cấu hình.
3. Trước thử nghiệm có ghi, lập baseline provider, mapper, group, quyền, user, session, audit và số hàng federation_link; chuẩn bị backup IAM nhất quán, kiểm tra phục hồi trên bản sao. Chỉ sau phê duyệt mới bật provider trong môi trường tích hợp, giữ sync định kỳ tắt và thử một lookup. So sánh bảng IAM/group và quyền hiệu lực ngay sau lookup, trước và sau xác thực.
4. Thử user disabled, user thiếu MFA, user hợp lệ đã hoàn tất MFA và user thuộc nhóm nhưng chưa được gán quyền. Đối chiếu code + S256, issuer, chữ ký, audience, exp/iat, SSO, từ chối của API, audit và UUID. Mô phỏng CA/bind sai và Audit PostgreSQL gián đoạn trong môi trường tích hợp. Chỉ tiến tới Copy-Dev khi các trường hợp âm đều chặn đúng lớp, các group giữ UUID, quyền không tăng ngoài duyệt và audit có thể đối soát.
5. Khi có sai lệch trong lần thử tương lai, dừng lookup/login/sync, cô lập lưu lượng thử. Theo quyền ứng cứu đã duyệt, đưa provider về disabled, kiểm tra session/token đã cấp và thu hồi có mục tiêu khi cần. Đọc lại cấu hình, user import, group/membership, quyền và audit so với baseline. Vô hiệu provider không tự xóa hồ sơ đã import hay vô hiệu ngay mọi JWT. Mọi sửa dữ liệu hoặc phục hồi backup phải đánh giá ghi phát sinh, bảo toàn audit và được phê duyệt riêng.

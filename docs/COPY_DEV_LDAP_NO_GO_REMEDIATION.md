# A0.2.4.8 — Xử lý các điều kiện NO-GO của LDAP Federation

**NO-GO cho kích hoạt. PASS cho kiểm soát Backend trên fixture.** Backend đã từ chối cả token RS256 hợp lệ của user đã đăng ký OTP khi phiên chỉ xác thực bằng mật khẩu. Bằng chứng còn thiếu là Keycloak thực thi chính sách trước khi import hoặc cấp token, kể cả khi dùng lại phiên hoặc refresh token.

## Mốc vận hành

Người vận hành xác nhận inventory=PASS, ARTIFACT_PASS, DOCKER_PASS, AUDIT_POSTGRES_PASS và LDAPS_BIND_PASS. Provider disabled, sáu local user, không có federated user, 11 mapper, bốn group Keycloak, ba user và ba group LDAP. Thời hạn access token là 300 giây. Sandbox nhận permission denied khi đọc named pipe Docker Desktop. **BLOCKED** cho lần tự kiểm kê runtime mới. Mã mới chỉ chạy với fixture.

## Nguyên nhân và kết quả theo lớp kiểm soát

| Điều kiện | Biện pháp và bằng chứng |
|---|---|
| User disabled có thể được import và enabled tại IAM | Với importEnabled=true, lookup theo username có thể import rồi đặt enabled=true trước các mapper. nhip.directory.status là thuộc tính riêng. Backend đọc lại provider và dữ liệu user qua Keycloak, xác minh binding, entryUUID và nguồn tài khoản. API từ chối khi IAM báo enabled nhưng LDAP trả disabled. **PASS Backend; NOT VERIFIED tại IAM.** |
| User có OTP nhưng phiên chưa làm MFA | Khi hồ sơ local, chính sách IAM hoặc nguồn LDAP yêu cầu MFA, access token đã xác minh phải có acr là chuỗi “2”, amr là mảng chuỗi có cả pwd và otp. Backend tiếp tục kiểm issuer, audience, azp, expiry, session, enrollment và Required Actions. Thiếu bằng chứng trả 403 MFA_ASSURANCE_REQUIRED; thiếu dữ liệu bảo mật trả 503. **PASS** với token ký bằng khóa fixture cho cả local và federated. |
| Membership có thể mở rộng quyền | DN thành viên và UUID bốn group đã được kiểm kê ở A0.2.4.7. Quyết định API đòi đúng một group được ánh xạ trong /directory, role nhóm phù hợp, không có business role trực tiếp ở LDAP user và đúng một business role trên token khớp staff. Ba ánh xạ chỉ cho employee, manager và auditor. Khi role LDAP khác hồ sơ đã duyệt hoặc phòng ban của quản lý thay đổi, giữ role/team cũ và đặt conflict. Workflow change đã duyệt có thể đối soát đúng cặp role/team mong đợi. **PASS**, kể cả workflow đổi role thành công. |
| Collision và lỗi trạng thái | Local user có federationLink ngoài dự kiến bị từ chối. LDAP user cần binding đúng subject/provider/entryUUID. Giá trị status hoặc MFA đa trị bị từ chối. Backend dùng mã và thông báo cố định khi không đọc được LDAP. **PASS** cả sau một lần truy cập hợp lệ. |
| Audit | Collector IAM nhận LOGIN và LOGIN_ERROR. API ghi DENY với reason và requestId khi thiếu MFA hoặc thiếu quyền. Lỗi ghi sự kiện cục bộ trả 503 AUDIT_UNAVAILABLE. **PASS trên fixture. NOT VERIFIED** cho chuỗi đăng nhập thật tới PostgreSQL Audit. |
| Bootstrap | Fixture cũ dùng realm company-iam, origin 5173 và SQLite chưa khởi tạo. Fixture mới dùng đúng issuer, origin Unified, schema và manifest tổng hợp; đường dẫn storage và kết nối IAM được chuyển tới tài nguyên của test. Chính start({checkOnly:true}) kiểm cấu hình, schema, UUID. Với UUID trôi, test nhận đúng lỗi và xác minh nội dung từng byte SQLite vẫn nguyên vẹn. **PASS 23/23.** |

Session và trạng thái tài khoản được kiểm trên từng request của Backend vận hành. Với LDAP, chỉ các truy vấn đang thực hiện cho cùng subject có thể dùng chung lượt đọc. Cần đo độ trễ và tải Admin API trong môi trường tích hợp. Các lỗi timeout, LDAP unavailable và TLS được tiêm ở biên adapter. Bind TLS thành công do người vận hành ghi nhận là bằng chứng riêng.

## Phương án thực thi tại Keycloak 26.8.0

[Bản đề xuất](../deploy/copy-dev/federation-enforcement.proposal.json) chỉ dùng để rà soát và test. Artifact provider hiện hành vẫn giữ bộ lọc cũ và trạng thái disabled. Tệp đề xuất chưa phải cấu hình realm có thể import.

1. **Giới hạn lookup.** Chuẩn bị bộ lọc (&(uid=ldap-*)(employeeType=active)(!(employeeType=disabled))). Cả ba fixture LDAP hiện disabled nên kỳ vọng tìm được 0 user. Tại bước quyết định tài khoản, yêu cầu đúng một giá trị employeeType=active và businessCategory=true, đúng provider và entryUUID. Chặn dữ liệu thiếu, lạ, đa trị hoặc không đọc được. Bộ lọc LDAP chỉ kiểm entry đáp ứng điều kiện tìm kiếm; vẫn phải thử user đã import, thay đổi trạng thái giữa lookup và đổi code, cookie SSO và refresh. Nếu cơ chế gốc không bao phủ một đường cấp token, cần thành phần kiểm soát phía Keycloak đã nghiệm thu cho đường đó hoặc đóng luồng đó trước khi kích hoạt. [Mã import LDAP](https://github.com/keycloak/keycloak/blob/26.8.0/federation/ldap/src/main/java/org/keycloak/storage/ldap/LDAPStorageProvider.java#L615-L635)
2. **Yêu cầu MFA tại client.** Chuẩn bị browser flow và chính sách LoA tối thiểu 2 cho employee-portal. Phía IAM buộc mật khẩu + OTP khi phiên chưa đạt mức yêu cầu, kể cả khi client không gửi acr_values. Dùng CONFIGURE_TOTP để enrollment; thử riêng lần challenge đầu sau enrollment. Gán reference pwd và otp cho đúng execution, dùng ACR mapper và oidc-amr-mapper trên access token. AMR phải được tạo từ các authenticator đã hoàn thành. Chốt thời gian hiệu lực LoA và reauthentication khi dùng SSO/refresh trước thử nghiệm. Giữ direct grant và implicit đóng. [Mã AMR mapper](https://github.com/keycloak/keycloak/blob/26.8.0/services/src/main/java/org/keycloak/protocol/oidc/mappers/AmrProtocolMapper.java)
3. **Quyền và rollout.** Giữ group mapper READ_ONLY, member kiểu DN, không tự gán role. Group chưa có role sẽ chưa đủ quyền Backend. Để thử dương, dùng ánh xạ được duyệt trên môi trường tích hợp. Kiểm quyền service account theo endpoint user, credentials, session, membership và events. Khi triển khai Backend mới, token của local user cần MFA cũng sẽ nhận 403 nếu thiếu claim. Cần nghiệm thu flow và kế hoạch chuyển phiên trước rollout.

## File thay đổi

- backend/app.js, backend/server.js kiểm nguồn, mức xác thực và trạng thái phiên trên đường API.
- backend/keycloak-admin.js, backend/directory.js, backend/governance.js kiểm dữ liệu đơn trị, provider, role/team được phê duyệt và chặn thay đổi quyền tự động.
- backend/identity-bindings.integration.test.js, backend/directory-errors.test.js, backend/week5-10.test.js và backend/bootstrap.test.js kiểm đường API, adapter, MFA, audit và startup.
- deploy/copy-dev/federation-enforcement.proposal.json và tests/test_copy_dev_federation_proposal.py đối chiếu đề xuất với realm/provider và plan disabled.
- Báo cáo này, docs/PROJECT_CONTEXT.md và deploy/copy-dev/README.md lưu kết quả và runbook.

## Kết quả kiểm thử cô lập

| Bộ kiểm thử | PASS | FAIL | SKIP |
|---|---:|---:|---:|
| Python Copy-Dev | 90 | 0 | 0 |
| LDAP identity design và identity binding guard | 29 | 0 | 0 |
| Runner Backend 18 suite, gồm security 52, directory-errors 12, bindings unit 15 và integration 30 | 297 | 0 | 0 |
| Backend bootstrap, directory-schedule, retention | 32 | 0 | 0 |
| Vite Copy-Dev và Unified | 15 | 0 | 0 |
| **Tổng** | **463** | **0** | **0** |

## Điều kiện GO, kế hoạch tích hợp và khôi phục

1. Trên máy có quyền Docker, đối chiếu kiểm kê mới với baseline 6 local/0 federated, 11 mapper, bốn group và TTL 300 giây. Lưu mã thoát và kết quả đã lọc. [Lệnh kiểm kê chỉ đọc](../deploy/copy-dev/README.md)
2. Sau phê duyệt riêng, dùng môi trường tích hợp tách biệt với dữ liệu tổng hợp. Sao lưu IAM nhất quán, thử phục hồi bản sao, ghi baseline quyền, group, session, số user và audit. Lookup theo username/email của user disabled; kiểm cả số hồ sơ enabled và token được cấp. Thử đổi trạng thái ngay trước redeem code và sau khi đã có session.
3. Thử user active chưa enrollment, chỉ mật khẩu, mật khẩu + OTP, SSO mức thấp, refresh, hết hạn, CA lỗi và LDAP gián đoạn. Thu kết quả tại cả IAM và API. Với luồng đạt, kiểm chữ ký, issuer, aud, exp−iat, acr, amr, quyền owner/team/auditor; chỉ ghi kết quả so khớp.
4. Đối chiếu đăng nhập thành công/thất bại với event IAM, API DENY với requestId, outbox với PostgreSQL Audit. Thử lỗi ghi audit cục bộ và mất kết nối dịch vụ trung tâm riêng biệt; chứng minh outbox được giữ và giao lại. Đo tải đọc trạng thái mới, kiểm quyền service account theo endpoint, so UUID và membership trước/sau lookup.
5. Khi có sai lệch, dừng lookup/login/sync trên môi trường thử, cô lập traffic. Theo quyền ứng cứu đã duyệt, đưa provider về disabled và khôi phục flow/client đã lưu. Kiểm user đã import, session/token còn hiệu lực, membership, bindings và audit trước khi xem xét thu hồi phiên hoặc phục hồi dữ liệu. Nếu quay về bản Backend cũ, giữ chặn lưu lượng yêu cầu MFA vì bản cũ thiếu kiểm tra acr/amr. Bảo toàn lịch sử và outbox khi phục hồi.

**Quyết định** — chỉ xem xét GO khi IAM và Backend đều từ chối đúng lớp, quyền không tăng ngoài phê duyệt và có bằng chứng audit/khôi phục đầu cuối. Bằng chứng cô lập hiện đủ để chuẩn bị thử tích hợp có kiểm soát.

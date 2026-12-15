# Nguyên tắc bảo mật và bảo vệ dữ liệu

Ngày 20/11/2026. Dùng cùng ARCHITECTURE.md (rủi ro cô lập) và DECISIONS.md (quyền đang chờ).

## Phạm vi bắt buộc của Đợt 1

- Không sửa/xóa/ghi `D:\ZeroTrust`. Trong bản sao chỉ được tạo tài liệu dưới `docs/codex-context`; không sửa source, env, AGENTS, README hoặc PROJECT_CONTEXT gốc.
- Không seed/reset/migrate/cleanup/restore database; không chạy setup; không start/stop/create/remove container/network/volume; không đổi Keycloak/LDAP/tài khoản thật.
- Không commit/push, sửa Git index/history hoặc reset/restore các thay đổi có sẵn. Quyền vận hành ghi trong tài liệu lịch sử không phải quyền của đợt này.
- Không đọc/in/lưu password/token/private key/cookie/raw response; khi rà cấu hình chỉ xuất allowlist URL/path/realm không bí mật. Không copy env vận hành vào tài liệu.
- Khi thấy nguy cơ chạm gốc, dừng nhánh thao tác liên quan. Kiểm kê tĩnh có thể tiếp tục nếu không truy cập/ghi hệ thống đó.

## AuthN và OIDC phải giữ

- Keycloak login với Authorization Code + PKCE S256; public clients không dùng password grant/implicit để thay UX redirect.
- AuthGate phải xác nhận profile tại Backend; trạng thái đăng nhập frontend không tự cấp quyền. Token nằm trong bộ nhớ adapter; sessionStorage hiện dùng route khôi phục, không dùng làm kho access/refresh token của ứng dụng.
- `auth.createVerifier`: RS256, trusted issuer, audience và azp theo cặp client; required sub/iat/exp/azp/sid, sid không rỗng. Không bỏ audience/issuer để xử lý lỗi môi trường.
- Kiểm enabled, required actions, MFA enrollment và phiên Keycloak; lỗi IAM trả unavailable, không mặc định allow. Cache account/session có issuer namespace và TTL ngắn; account mutation phải invalidate.
- revoked_before, disabled, governance hold và directory status có tác dụng tại Backend; recheck sau remote await để tránh dùng hồ sơ cũ.
- Chưa chứng minh token hiện hành mang mức xác thực MFA đủ cho step-up chấm công. MFA nâng cao thuộc C, chưa thiết kế.

## Ma trận quyền hiện tại

| Tác vụ | Employee | Manager | Auditor | Admin |
|---|---|---|---|---|
| Web A cá nhân, công/đơn, phiên | Bản thân | Bản thân | Bản thân | Bản thân |
| Nhóm và duyệt điều chỉnh | Không | Cùng team, không tự duyệt | Không | Toàn bộ, không tự duyệt |
| Duyệt quyền thêm | Không | Employee cùng team; giới hạn tài nguyên | Không | Theo policy, không tự duyệt |
| Web B/đọc audit, alerts, directory | Không | Không | Có | Có |
| Ghi điều tra/đóng sự cố | Không | Không | Không | Có, phải đạt evidence/version guard |
| Gán nhãn Detection | Không | Không | Có | Có |
| Tạo và ghi rà soát quyền | Không | Không | Có | Có |
| Cấu hình/run/evaluate Detection, retention, sync | Không | Không | Không | Có |
| Tạo/sửa tài khoản thường, MFA recovery, revoke | Không | Không | Không | Có; không sửa admin/chính mình qua các thao tác quản trị được bảo vệ |

Backend role phải khớp `staff.role`; token Web B chỉ đi qua allowlist route và chỉ admin/auditor. Khi hợp nhất UI phải thay client boundary có chủ đích và test, không xóa guard vì đã ẩn menu.

## Dữ liệu và nguồn danh tính

- Owner và team lấy từ staff/request đã xác thực, không từ userId/team/role tự gửi. Cấm self-approval; whitelist field, validate thời gian, query phân trang và giới hạn body.
- LDAP federation READ_ONLY/NO_CACHE. App không sửa password/name/group nguồn bằng đường local; thao tác nguồn phải qua công cụ/quy trình được duyệt.
- Binding dựa issuer+subject, provider, source instance, entryUUID và khoảng hiệu lực có bằng chứng. Retired không đăng nhập; thiếu binding/proof/provider mismatch phải từ chối, không fallback username/email/ledger.
- Hash plan/manifest và evidence_ref đúng định dạng không tự chứng minh danh tính. Cần xác minh nguồn trước migration. Không đổi UUID/hủy UNIQUE để hết conflict.
- Local containment giữ khi remote mutation chưa xác nhận; không tự enable sau timeout. Không replay mutation mù sau mất response; đọc observed state/version/history trước quyết định tiếp.
- Các GET được audit; request LDAP có thể refresh rồi ghi local/revoke session. Không dùng health/login/API probes thay việc đọc source trong phạm vi cấm ghi.

## Audit và sự cố

- Audit dùng metadata đã chọn; không lưu bearer, cookie, password hoặc request body tùy ý. Session reference được băm trong audit; lỗi log LDAP chỉ dùng thông tin được allowlist.
- Service bearer Audit chỉ thuộc Backend; Python service tin Backend cho actor và quyền. Không public Audit service trực tiếp cho browser hoặc chuyển bearer này sang frontend.
- Hai nguồn incident giữ evidence chính xác và provenance. Đề xuất chỉ là đề xuất; actionRefs phải trỏ bản ghi thực, đúng subject/target.
- Actor/time do Backend tạo; version conflict trả 409. Resolved cần evidence đầy đủ, quan sát độc lập sau sự kiện/hành động, kết quả passed và remote action confirmed. false_positive cần assessment có bằng chứng.
- Retention phải bảo toàn evidence được direct/current/history metadata tham chiếu. Điều tra xuyên LDAP subject chưa đủ projection; không nới guard để đóng giả.

## Kiểm thử ở các đợt được duyệt sau

- Khi sửa auth/role/profile/identity/schema phải chạy ngay ca âm JWT/RBAC/IDOR/owner/team/MFA/session/retired/provider/outage tương ứng; không đợi D.
- Dùng dữ liệu giả, test-owned loopback và SQLite memory/temp. `tests/isolated-node.cjs` chặn dotenv, DB path ngoài test root và network ngoài server fixture; không chạy trực tiếp suite live hoặc npm test thay cho runner đã kiểm tra.
- PostgreSQL fixture phải là instance/tmpfs riêng có metadata xác minh; tuyệt đối không fallback DB đang vận hành. Tạo container fixture cần phạm vi mới cho phép Docker.
- Báo cáo tách unit, integration với IAM giả, browser mocked, PostgreSQL fixture, IAM/LDAP/TOTP thật và lịch sử. Không suy live PASS từ HTTP 200, ready, build hoặc test giả.
- Migration tương lai cần plan có phạm vi, writer inventory mới, backup verify/manifest, rehearsal, crash recovery và hậu kiểm độc lập; đây là điều kiện thiết kế, không phải quyền chạy lệnh ở đợt này.

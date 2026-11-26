## Phiên D/E/F/G — source đã triển khai, browser/build BLOCKED (20/11/2026)

- D: Web A tái sử dụng PersonalProfile/EmployeeDialog, thêm EmployeeProfile; readonly danh tính/phòng ban, tự sửa liên hệ, Admin sửa jobTitle. Lỗi lưu giữ bản nháp; 409 yêu cầu đối chiếu, không tự retry mutation.
- E: PNG RGB/RGBA 8-bit tĩnh ≤512×512/256 KiB; kiểm CRC/chunks/giải nén giới hạn, tái nén bỏ metadata. GET/POST/DELETE `/api/me/avatar`, owner-only, version, quota 5 upload/giờ. Một blob/người trong SQLite copy-dev, replace/delete cùng transaction audit, không có tệp rời/mồ côi. Schema tường minh, chưa migrate thật.
- F: giữ AccountsPanel/DataTable hiện có; thêm tìm email/lọc phòng ban. EmployeeDialog giữ luồng Admin quản lý team/name/email/role, thêm hồ sơ HR; optimistic version chặn form quản trị cũ trước remote write. Không mở rộng quyền Manager/Auditor.
- G: Backend và frontend unit tiếp tục kiểm chứng; browser test và build cả Web A/B bị `spawn EPERM` của sandbox (esbuild/Vite), chưa chạy được browser. Không nâng quyền, không vô hiệu chốt bảo mật hoặc coi syntax check là build.

### Kết quả cuối phiên D/E/F/G

- **228 PASS**: Backend 177 (operations 27, directory-errors 10, bindings 15+24, security 52, profiles 15, avatars 13, SSO 19, audit 2); frontend unit 51 (profile/avatar 5, workspace 7, auth 25, API 4, session 6, data 4). Không có failure trong các suite này.
- **1 browser test FAIL ở bước chuẩn bị / BLOCKED** bởi spawn EPERM, chưa render Chrome; **Web A và Web B build đều BLOCKED**, không có build PASS. Kiểm tra cú pháp JSX/Node và scoped Git diff PASS; không suy từ đó ra UI responsive đã nghiệm thu.
- Lệnh tái kiểm tra: `python -I -B scripts/test_copy_dev_source.py`; `python -I -B scripts/test_profile_upgrade.py --unit-only`. Khi môi trường có quyền chạy subprocess: bỏ `--unit-only` để chạy browser và build; agent không tự nâng quyền.
- File chính mới: `backend/{avatar-png,avatars,account-version}.js`, `shared/{EmployeeProfile,AvatarEditor}.jsx`, `shared/{employee-profile,avatar}.mjs`, CSS; test PNG/HTTP/browser fixtures và runners. File sửa chính: `backend/{app,operations,employee-profiles}.js`, tests tương ứng, `shared/{operations,admin}.jsx`. Không đổi luồng quyền Auditor/Manager, Compose hoặc env thật.
- Avatar chỉ hỗ trợ PNG theo profile giới hạn, chưa JPEG/GIF/SVG/APNG. Xóa/thay blob không tạo tệp mồ côi; SQLite tự tái sử dụng trang, không tự VACUUM hoặc xóa backup/WAL. Không tuyên bố xóa vật lý khỏi backup.
- Migration `employee_profiles.installSchema` và `avatars.installSchema` chỉ chạy fixture. Avatar từ chối database file ngoài `D:\ZeroTrust - Copy\.local\copy-dev`, kiểm cả đường dẫn thật; không mặc định dùng kho đang vận hành.
- Chưa nghiệm thu IAM/LDAP thật, UI trên browser hoặc lưu avatar trên database copy-dev thực. Cần người dùng cho phép môi trường chạy build/browser, sau đó duyệt provision/migration riêng. Không Docker/start/seed/live sync/commit/push; index SHA256 vẫn `48b842df01acf4a87224577da080b591899b1774f57a478833a9dfd0df528dce`.

## Source A/B/C hoàn thành — 20/11/2026

- Xem [A_B_C_RESULTS.md](A_B_C_RESULTS.md) để tiếp quản, không kiểm kê lại repository. Nhóm B đạt 127/127 trước khi chuyển C; thêm 14 test hồ sơ, tổng cuối **157 PASS, 0 FAIL** gồm 13 Python, 3 Vite và 141 Backend.
- API hồ sơ riêng tư + jobTitle Admin, chống IDOR/mass assignment, audit rollback. Migration tường minh chỉ chạy trên fixture; chưa áp dụng database hiện có. Avatar chưa triển khai vì thiếu pipeline upload an toàn.
- Source chống trùng username/email kiểm tra lại sau remote await; LDAP từ chối dữ liệu sai cấu trúc. Giữ binding issuer/subject/provider/entryUUID, không fallback username.
- Compose static resolve và năm cổng PASS; runtime NOT READY, chưa có bằng chứng tích hợp IAM/LDAP/Audit thật. Không Docker up/down, seed, live sync, commit/push; Git index giữ nguyên.
- Runner fixture: `python -I -B scripts/test_copy_dev_source.py`; Python A: `python -I -B -m unittest discover -s tests -p test_copy_dev*.py -v`; Vite: `node tests/copy-dev-vite.test.mjs`; static: `python -I -B scripts/copy_dev.py check`.
- Runner giữ thư mục `.test-copy-source-<uuid>`, không xóa đệ quy. Lỗi cleanup tempfile ban đầu bị sandbox chặn; không nâng quyền hoặc thay ACL.
- Bước tiếp cần phê duyệt: TLS/credential/federation riêng, provision copy-dev, migration trên database copy-dev mới, nghiệm thu tích hợp. Các trạng thái bên dưới là lịch sử.

# Tiến độ và điểm dừng

## Phiên tự động — nhóm A source hoàn thành, đang chuyển nhóm B

Chỉ thị mới cho phép sửa source và test fixture liên tiếp A/B/C; các điểm dừng A0.1 bên dưới là lịch sử, không chặn công việc source hiện tại. Vẫn cấm Docker/provision/IAM/LDAP/database thật, escalation, commit/push.

- Thêm scripts/copy_dev_fixture.py: tạo realm/client PKCE/audience, sáu tài khoản giả/UUID mới, proposed staff, LDAP LDIF/slapd cấu hình trong bộ nhớ. Không network/DB/file write; account disabled, không credential đăng nhập user; TLS/activation/service-account/import-ID verification còn cần provision riêng. Không dùng proposed IDs như bằng chứng IAM thật.
- Thêm tests/test_copy_dev.py, test_copy_dev_fixture.py, copy-dev-vite.test.mjs. **13 Python + 3 Node = 16 PASS, 0 FAIL**. Kiểm tài nguyên/endpoint/path/env/cổng, chống LDIF injection, không lộ credential plaintext vào LDIF/config, Vite envDir/cache/ports và chặn env cũ. Mock metadata/fs rõ ràng; không phải Docker/SSO/LDAP live.
- Baseline index giữ giá trị lịch sử 48b842df01acf4a87224577da080b591899b1774f57a478833a9dfd0df528dce; chưa sửa index. Tiếp theo mở đúng directory/identity/account modules cho nhóm B, không quét lại repo.

**20/11/2026 — A0.1 đã tạo bộ cấu hình riêng; dừng chờ review, chưa A0.2.** Không kiểm kê lại repository.

## A0.1 — trạng thái mới nhất

- Người dùng đã duyệt chung Docker Desktop với project `zt-copy-dev`, realm `company-iam-copy-dev`, năm cổng mới và quyền tạo file/kiểm tĩnh/đọc metadata. Không còn chờ phê duyệt lại các lựa chọn này.
- Đã tạo Compose độc lập, bốn env templates trống credential, identity contract, Vite helper/hai config, launcher chỉ đọc và README. Danh sách, mapping và bằng chứng: [A0_1_RESULTS.md](A0_1_RESULTS.md).
- PASS: Compose resolved bằng credential giả trong bộ nhớ, paths/mounts/resource isolation, env/issuer/redirect/CORS, cú pháp checker/Vite; 14 ca âm kiểm cấu hình bị chặn. Không import ứng dụng hoặc chạy test nghiệp vụ.
- Năm cổng không có listener khi kiểm tra chỉ đọc, được đối chứng ngoài sandbox và netstat. Cần kiểm lại trước start.
- Docker context desktop-linux đúng pipe Desktop Linux, nhưng pipe Engine không tồn tại cả ngoài sandbox. Metadata container/volume/network **UNKNOWN**, chưa đủ điều kiện provision/start; không tự mở Docker Desktop.
- Chưa tạo `.local/copy-dev`, credentials/DB/seed/LDAP CA/LDIF/realm hoặc Docker resources; chưa chạy Backend/Web/seed/migration/bootstrap/sync. Không sửa code nghiệp vụ, Compose/launcher cũ, không commit/push.
- Hậu kiểm A0.1: 31 file bảo toàn gồm config/source liên quan/index giữ nguyên SHA; staged counts không đổi, không tracked unstaged delta. Untracked 14 → 26 (11 file bộ cấu hình/checker/README + báo cáo mới); không tạo cả .local/copy-dev lẫn .runtime/copy-dev. Checker cuối exit 2 chỉ vì Docker metadata chưa khả dụng; chi tiết trong báo cáo.
- Bước tiếp theo: người dùng review A0.1; khi operator chủ động mở Docker, kiểm lại metadata/cổng chỉ đọc. Provision/start cần quyền riêng và kế hoạch fixture/credential/seed tương thích. Không tự chuyển A0.2.

## A0 — bước lập phương án trước A0.1 (lịch sử)

- Đã đọc bốn tài liệu bàn giao và chỉ đối chiếu Compose/env, đường dẫn DB, Keycloak/LDAP/Audit, Vite/gateway và script cô lập liên quan.
- Phương án cụ thể: [A0_ISOLATION_PLAN.md](A0_ISOLATION_PLAN.md). Đề xuất project `zt-copy-dev`, realm `company-iam-copy-dev`, Compose độc lập, envDir Vite riêng, SQLite/seed/credential/LDAP bootstrap mới; chưa tạo các cấu hình này.
- Xác minh thêm: LDAP entrypoint tự slapadd khi volume trống; bootstrap_profiles không hỗ trợ env/path override; launcher/configure_network cũ vẫn dùng realm/cổng/env cũ. Vì vậy chỉ đổi cổng hoặc dùng `--mode` Vite chưa đủ cô lập.
- Chưa chạy Docker/Compose/Backend/Web, seed/migration/provision/sync, test hoặc network probe; không đọc dữ liệu DB hoặc bí mật ra output. Không sửa code nghiệp vụ/cấu hình hiện tại, không commit/push.
- Chờ A0-01…A0-04: chọn nơi chạy, duyệt tên/endpoints/phạm vi local, bộ file riêng/dữ liệu giả và quyền kiểm tra tĩnh/runtime metadata. Quyền tạo file cấu hình không bao gồm quyền start vì startup đã có ghi/init dữ liệu.
- Baseline Git A0 vẫn 6.360 D, 50 M, 127 A staged và 13 untracked; index SHA-256 như Đợt 1. Hậu kiểm riêng các cấu hình/script được đối chiếu bằng SHA-256, không lưu secret vào tài liệu.
- Hậu kiểm A0: 29 file cấu hình/script/index giữ nguyên SHA-256; không có tracked unstaged delta, staged counts giữ nguyên. Untracked 13 → 14 do thêm A0_ISOLATION_PLAN.md; bốn tài liệu bàn giao được cập nhật. Không tạo docker-compose.copy-dev.yml. Các tài liệu A0 không lỗi link nội bộ/UTF-8/whitespace; chưa chạy test hoặc kiểm tra Compose/runtime.

## Đợt 1 — đã hoàn thành (lịch sử)

- Đọc PROJECT_CONTEXT, AGENTS, README; đối chiếu Git và source/cấu hình/test chọn lọc. Kiểm kê cấu trúc một lần; bỏ dependencies/build/runtime logs/backup/artifact sinh tự động.
- Xác minh module Web A/B, shared auth/UI, Express, SQLite, Keycloak/PostgreSQL, LDAP, Audit/Detection/PostgreSQL, Compose/gateway/deploy và script/test harness.
- Lập map API/schema/quan hệ, feature matrix và các guard bảo mật. Phân biệt thiếu tính năng với tính năng đã có source nhưng chưa hoàn chỉnh vận hành.
- Kiểm tra các env thực bằng allowlist không bí mật, Compose mounts/names/ports và tham chiếu đường dẫn gốc. Rủi ro chính là cùng endpoint IAM/Audit/API và startup có ghi; đã không thực hiện thao tác liên quan.
- Tạo đủ tám tài liệu được yêu cầu, không viết code nghiệp vụ.

## Bàn giao tài liệu

| Tài liệu | Dùng khi |
|---|---|
| [PROJECT_MAP.md](PROJECT_MAP.md) | Tìm module/file/symbol, stack và test cần mở |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Luồng dữ liệu, cấu hình bản sao, risk IDs và phương án cô lập |
| [FEATURE_MATRIX.md](FEATURE_MATRIX.md) | Phân biệt đã có/chưa hoàn chỉnh/chưa có, giới hạn kiểm thử |
| [API_DATABASE_MAP.md](API_DATABASE_MAP.md) | API/role/dữ liệu, schema/FK và namespace danh tính |
| [SECURITY_RULES.md](SECURITY_RULES.md) | Ràng buộc không được phá và chính sách RBAC thực tế |
| [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) | Thứ tự A/B/D, file dự kiến và chiến lược phiên nhỏ; C hoãn |
| [DECISIONS.md](DECISIONS.md) | Quyết định đã có, lựa chọn chờ duyệt và thông tin chưa kiểm tra live |
| [A0_ISOLATION_PLAN.md](A0_ISOLATION_PLAN.md) | Manifest tài nguyên/endpoint A0, bộ cấu hình riêng và các mốc phê duyệt |
| [A0_1_RESULTS.md](A0_1_RESULTS.md) | Các file đã tạo, kết quả kiểm tĩnh/cổng, Docker metadata chưa đủ và điểm dừng |
| PROGRESS.md | Trạng thái mới nhất và điểm tiếp tục |

## Đợt 1 — bảo toàn và giới hạn xác minh (lịch sử)

- Baseline Git khi bắt đầu: 6.360 staged deletions, 50 staged modifications, 127 staged additions, 5 untracked files; đây là trạng thái có sẵn, không phải thay đổi của đợt kiểm kê.
- SHA-256 Git index ban đầu: `48b842df01acf4a87224577da080b591899b1774f57a478833a9dfd0df528dce`. Không git add/reset/restore/commit/push.
- Chỉ ghi tám file dưới docs/codex-context. Không cập nhật docs/PROJECT_CONTEXT.md vì người dùng giới hạn vùng ghi; tài liệu này là handoff cho đợt kiểm kê mới.
- Không chạy repo scripts, server, build/test, Docker, seed/migration/cleanup, probe HTTP/IAM, mở SQLite hoặc đọc dữ liệu nhân viên. Chỉ đọc metadata đường dẫn DB/seed và source schema; không chứng nhận trạng thái database thật.
- Không truy cập/sửa cây dự án gốc. Không so sánh secrets giữa hai cây; nguy cơ dùng chung endpoint là đã xác minh từ bản sao, việc đang nối tới stack gốc là điều kiện cần kiểm chứng sau khi được phép.
- Kết quả 343 test ngày 18/11 và các con số nghiệm thu trước đó là lịch sử, không chạy lại trong đợt này; xem FEATURE_MATRIX. Không coi mocked/fixture là nghiệm thu LDAP/TOTP/PostgreSQL thật.
- Hậu kiểm tài liệu: đủ đúng tám file UTF-8, không lỗi liên kết nội bộ hoặc khoảng trắng cuối dòng; kiểm tra mẫu không phát hiện JWT/private-key marker hay credential literal. Git index giữ nguyên SHA-256, staged counts không đổi, không có tracked unstaged delta; untracked tăng đúng tám tài liệu (5 → 13). git diff --check không bao phủ nội dung untracked nên đã kiểm tra riêng các file mới.

## Bước tiếp theo — chỉ sau chỉ thị mới

Quyền A0.1 đã thực hiện; xem A0_1_RESULTS. Chưa đủ metadata Docker, chưa có quyền provision/start. Không hỏi lại lựa chọn chung daemon/project/realm/cổng đã duyệt; chỉ xin quyết định cho bước mới sau review. Quyết định liên kết danh tính A1/A2 tiếp tục chờ riêng.

Không tự chạy tiếp A, không sửa schema/binding, không restart/sync hoặc apply script theo hướng dẫn lịch sử. Khi trở lại, đọc tài liệu context và Git delta; không kiểm kê lại toàn repository.

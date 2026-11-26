# Nhật ký tự chủ ZeroTrust Copy-Dev

## 26/11/2026 — Batch Integrity Guard và runtime inventory

- **Mục tiêu:** xử lý `RUNTIME_ARTIFACT_SET_CHANGED` đúng cách và xác định writer cho Copy-Dev SQLite.
- **File sửa:** `scripts/copy_dev_runtime.py`, `scripts/copy_dev_initialize.js`, `scripts/inspect_sqlite_writers.py`, `tests/test_copy_dev_runtime.py`, `tests/test_writer_inventory.py`, `scripts/copy_dev_initialize.test.js`, README và PROJECT_CONTEXT.
- **Công việc:** cho phép đúng DB runtime cùng WAL/SHM tách khỏi artifact seal; kiểm SQLite chỉ đọc; chặn sidecar provision cũ để review; cleanup chỉ các file tạm do provision thành công của chính lượt đó tạo. Sửa inventory từ đường dẫn legacy `backend/data` sang `.local/copy-dev/backend`, thêm PID/Admin/Docker mount/port evidence đã lọc.
- **Kiểm thử:** Backend 404, Python Copy-Dev 93, inventory 10, initializer cleanup 1, Web unit 120, Device render 6, QR-LAN static 18 — tổng 652 PASS, 0 FAIL, 0 SKIP.
- **Giới hạn:** build Copy-Dev và QR-LAN, Unified/mobile browser bị spawn EPERM. Không chạy test nghiệp vụ lên DB thật.
- **Runtime:** Backend `/health`/`/ready` 200; Unified 200; Keycloak discovery 200; Audit 18090 không truy cập được. Inventory đúng target BLOCKED do không Administrator, Restart Manager 29, CIM PermissionDenied và Docker query thất bại.
- **Tiếp theo:** người vận hành chạy inventory PowerShell Administrator mới; không xóa sidecar hoặc kiểm DB integrity cho tới khi xác định mọi writer và tạo backup nhất quán.

## 26/11/2026 — Sửa vòng đời cleanup provision sidecars

- **Mục tiêu:** cleanup đủ main/WAL/SHM/journal ở nhánh success, failure và exception; báo chính xác residue; không để lỗi phụ che lỗi provision gốc.
- **File source/test:** `scripts/copy_dev_initialize.js`, `scripts/copy_dev_initialize.test.js`.
- **Thay đổi:** chỉ cleanup basename provision PID/UUID hợp lệ; dùng `lstatSync` để phân biệt thiếu file với lỗi truy cập; thử từng WAL/SHM/journal dù một file lỗi; chỉ xóa tên database tạm khi sidecar đã sạch, nếu không thì giữ main đi kèm residue và ghi lý do. Gắn residue vào lỗi gốc; chặn `PROVISIONED` nếu cleanup chưa sạch; báo rõ trạng thái đã publish. Lần provision thứ hai từ chối target đã có.
- **Kiểm thử:** syntax 2 file PASS; initializer lifecycle 18 PASS; Backend initializer 11 PASS; startup 7 PASS; migration 12 PASS. Tổng **48 PASS, 0 FAIL, 0 SKIP**. `node --test` bị `spawn EPERM`, chạy trực tiếp các file test thành công.
- **Bảo toàn:** toàn bộ kiểm thử dùng fixture SQLite và thư mục tạm; hash và hàng chấm công trong fixture không đổi. Không mở/chạm database Copy-Dev, hai sidecar runtime, Keycloak/LDAP; không provision hoặc khởi động service.
- **Giới hạn:** tiến trình bị kill đột ngột hoặc mất điện không thể bảo đảm chạy cleanup; residue cần tiếp tục fail-closed/review. Hai sidecar runtime vẫn nguyên trạng và chưa được phép dọn trong batch này.

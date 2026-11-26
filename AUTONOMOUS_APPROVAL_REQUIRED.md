# Các thao tác cần người vận hành

Chỉ liệt kê việc vượt quyền đọc/source/test an toàn hoặc có thể ảnh hưởng dữ liệu, IAM hay mạng.

## 1. Kiểm kê writer với quyền Administrator

Trong PowerShell đã mở bằng **Run as Administrator**:

```powershell
Set-Location -LiteralPath 'D:\ZeroTrust - Copy'
python -I -B scripts/inspect_sqlite_writers.py
```

Chỉ tiếp tục nếu report mới ghi đúng database `.local/copy-dev/backend/attendance.sqlite`, `administrator=true`, `queryComplete=true`, process/service/task/file handles/Docker mounts đều `OK`. Nếu report `BLOCKED_INVENTORY` hoặc có writer, dừng; không kill Backend, Codex, Docker hay process chưa xác định.

## 2. Bảo toàn database và sidecar provision cũ

Sidecar `.attendance.sqlite.provision-<pid>-<uuid>-wal/shm` còn tồn tại mà không có main file. Chưa rõ tiến trình tạo/giữ handle. Sau inventory PASS, người vận hành cần phê duyệt riêng việc:

1. xác minh sidecar không còn handle và không có writer;
2. tạo SQLite Online Backup snapshot vào thư mục backup riêng, manifest path/size/SHA-256;
3. kiểm `integrity_check` và `foreign_key_check` trên snapshot;
4. quyết định giữ hay dọn sidecar sau khi backup được đọc lại xác minh.

Không xóa WAL/SHM, không thay database chính và không cập nhật `prepared-files.json`.

## 3. IAM và quyền tài khoản

Trạng thái Keycloak của sáu tài khoản chưa kiểm tra lại trong lượt này. Lịch sử ghi admin01 từng enabled trong khi artifact yêu cầu disabled; cần một lần kiểm tra GET/read-only mới bằng Administrator. Không bật/tắt user, sửa role, đổi password, MFA, mapper hay realm nếu chưa có quyết định riêng. Mỗi lần kích hoạt user cần phê duyệt riêng theo quy tắc dự án.

Chính sách password-only là mục tiêu Copy-Dev được nêu trong yêu cầu dự án, nhưng chưa áp dụng lên Keycloak runtime. Thay đổi Browser Flow/Required Actions và đồng bộ cờ MFA SQLite tác động trực tiếp đăng nhập; chỉ thực hiện sau khi có plan cụ thể, backup/đối soát và xác nhận phạm vi áp dụng. Không thay MFA LDAP hoặc deployment khác.

## 4. Audit, HTTPS LAN và điện thoại thật

- Audit Service cổng 18090 chưa chạy/không truy cập được; cần người vận hành cho phép kiểm tra và khởi động service trong đúng Docker project sau khi xác minh mounts/volume.
- HTTPS LAN cần hostname/DNS thử nghiệm, chứng chỉ được Android/iPhone tin cậy, cấu hình reverse proxy và giới hạn mạng; các thay đổi DNS, TLS, firewall hoặc mở listener chỉ làm sau phê duyệt riêng.
- Cần cung cấp địa điểm và tọa độ geofence 10 m qua kênh an toàn, không ghi tọa độ riêng tư vào Git/báo cáo. Không tự suy đoán địa điểm.
- Kiểm thử check-in/check-out thực tế ghi DB và audit; chỉ thực hiện trên môi trường và dữ liệu tổng hợp đã được duyệt.

## 5. Restart

Backend hiện trả `/health` và `/ready` 200. Không khởi động instance thứ hai hoặc restart cho đến khi PID/writer được xác định và người vận hành cho phép; startup có hành động đối soát các action pending nên không xem như thao tác chỉ đọc.

## Cập nhật 26/11/2026 — Provision cleanup source

Đã sửa và kiểm thử cô lập lifecycle cleanup cho database tạm/WAL/SHM/journal. **Không có thao tác cleanup runtime nào được thực hiện.** Hai sidecar provision hiện tại vẫn cần một quyết định riêng trước mọi thay đổi: kiểm kê writer mới, backup nhất quán, xác minh backup và đánh giá residue. Không dùng kết quả test fixture làm quyền xóa hoặc bằng chứng rằng các file runtime không còn cần thiết.

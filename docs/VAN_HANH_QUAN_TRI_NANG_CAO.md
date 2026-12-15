# Quản trị mở rộng — 14/12/2026

Mã nguồn bổ sung theo yêu cầu; **chưa chạy kiểm thử, build, migration hoặc triển khai**.
Không dùng tài khoản vận hành làm dữ liệu mẫu. Không coi nút thao tác hay HTTP thành công
là bằng chứng dịch vụ bên ngoài đã thực hiện đầy đủ.

## Cập nhật có kiểm soát

Schema mới nằm trong `backend/governance-control.js` và `backend/audit-integrity.js`.
Copy-Dev chỉ cài bằng migration hiện hành sau khi sao lưu và chuẩn bị thời gian bảo trì.
Khởi động không tự cài các bảng này vào database Copy-Dev đang vận hành. API mới trả
`GOVERNANCE_MIGRATION_REQUIRED` nếu chưa cài. Không xóa dữ liệu/volume để xử lý lỗi.

## Luồng quản trị

- Người lập quy trình vòng đời không được tự duyệt. Quy trình cũ do một người tự duyệt
  không được tiếp tục thực thi; cần quyết định của admin khác khi trạng thái còn cho phép.
- Rà soát quyền của chính mình phải giao người khác. Giao đợt rà soát tại **Điều hành
  bảo mật**, chọn người phụ trách và hạn. Chỉ đóng khi mọi kết luận đã rõ, ảnh chụp đầy đủ
  và các quyền được đề nghị thu hồi thực sự không còn hoạt động. Khuyến nghị thu hồi vai trò
  không có grant cần xử lý qua vòng đời rồi cập nhật kết luận dựa trên bằng chứng.
- Nghỉ việc thu hồi khóa chấm công cùng quyền bổ sung. Màn đối soát đọc lại trạng thái
  ứng dụng/Keycloak, số phiên, quyền và thiết bị; không tự sửa nguồn LDAP.
- Khôi phục điện thoại: người dùng gửi yêu cầu, admin xác minh ngoài hệ thống và nhập mã
  tham chiếu; duyệt thu hồi toàn bộ khóa chấm công cũ. Người dùng tự đăng ký khóa mới.
  Luồng này không thay thế khôi phục mật khẩu hay OTP và không áp dụng cho admin được bảo vệ.
- Nhiệm vụ quản trị tối đa 8 giờ, chỉ cho admin đã có. Người duyệt khác người lập và
  người nhận. Lần duyệt đầu đưa admin đích vào chế độ giới hạn phạm vi lâu dài;
  hết hạn **không** tự khôi phục toàn quyền. Giữ ít nhất một admin toàn quyền để vận hành.
  Đây là hạn chế quyền thao tác trong ứng dụng, không phải phân quyền đọc dữ liệu hoặc
  thay đổi realm role Keycloak. Admin theo nhiệm vụ không cấp nhiệm vụ cho người khác.
- Các thao tác quản trị theo nhiệm vụ cần OTP trong 5 phút gần nhất; hoạt động đọc/xem
  thông thường không bị yêu cầu xác thực lại bởi cơ chế này.
- Mã chống lặp được lưu phía server; yêu cầu nhận lại cùng mã trả
  `MUTATION_ALREADY_RECEIVED`. Khi kết quả mạng không rõ, đọc lại đối tượng trước khi
  gửi thao tác mới. Không tự gửi lại thao tác có tác dụng bên ngoài.

## Sao lưu mã hóa

Chuẩn bị công cụ `age` và cặp khóa khôi phục ở ngoài repository. Chỉ đưa khóa **công khai**
cho máy chạy sao lưu. Khóa riêng giữ ở nơi riêng có kiểm soát và bản dự phòng.
Không đăng khóa riêng, dump, LDIF hoặc database lên Git/báo cáo.

```powershell
python scripts/backup_copy_dev.py --recipient age1_KHOA_CONG_KHAI_THUC_TE
# Chỉ chạy khi muốn đăng ký lịch, mặc định 23:00 theo giờ máy Windows:
powershell -NoProfile -File scripts/register_backup.ps1 -Recipient age1_KHOA_CONG_KHAI_THUC_TE
```

Script dùng SQLite backup API, PostgreSQL custom dumps và LDAP slapcat, rồi mã hóa
gói bằng age. Nếu thành phần lỗi, không ghi manifest thành công. Dữ liệu tạm nằm
trong thư mục Copy-Dev riêng và được dọn sau lượt chạy. Cần ACL chỉ cho operator,
mã hóa ổ đĩa, và bảo vệ cả các tệp cấu hình/secrets đang vận hành.

Các snapshot nhất quán riêng từng dịch vụ, **không** phải transaction chung giữa
SQLite/Keycloak/LDAP. Muốn phục hồi tại một điểm nghiệp vụ nhất quán, cần cửa sổ bảo trì
ngừng ghi trên mọi dịch vụ. Gói không chứa cấu hình runtime, CA private key, custom
provider hoặc phiên bản image; giữ bản cấu hình và khóa riêng bằng kho bí mật riêng.

`keepDays` chỉ là thời hạn đề nghị. Chưa tự xóa snapshot cũ, tránh mất bản cuối còn tốt.
Tác vụ Windows chạy khi operator đăng nhập và Docker Desktop hoạt động; không lưu password.

## Phục hồi

1. Chọn manifest, đối chiếu SHA-256 gói mã hóa; giải mã bằng khóa recovery ở máy riêng.
2. Đối chiếu SHA-256 từng tệp với manifest bên trong. Không giải nén gói không rõ nguồn.
3. Dựng môi trường **cô lập**, đúng phiên bản PostgreSQL/Keycloak/LDAP/provider, mạng riêng.
4. Phục hồi IAM/audit bằng `pg_restore`, thư mục bằng `slapadd` khi LDAP đã dừng;
   gắn SQLite vào bản backend cô lập. Không dùng dữ liệu backup làm seed môi trường thật.
5. Đối chiếu deployment ID, issuer, liên kết LDAP, trạng thái khóa/quyền và checkpoint audit.
6. Chỉ chuyển vận hành sau phê duyệt và xác minh phục hồi. Lượt phát triển này không thực hiện bước đó.

## Nhật ký chống sửa đổi

Sự kiện ứng dụng mới được nối SHA-256 trong cùng transaction với ghi event. Dữ liệu cũ
trước khi cài schema không tự có chứng thực. Retention giữ sự kiện đã nối chuỗi, nên phải
theo dõi dung lượng và thiết kế lưu trữ dài hạn trước khi bật quy mô lớn.

`scripts/audit_checkpoint.cjs seal <database> <checkpoint-moi>` ký mốc chuỗi bằng
`IAM_AUDIT_SEAL_KEY` (base64, tối thiểu 32 byte, cấp qua kho bí mật). Công cụ chỉ đọc database,
không in event/khóa. Giữ checkpoint và khóa ở máy/quyền ghi độc lập với backend.
`verify <database> <checkpoint>` đối chiếu chuỗi với mốc đã ký. Không có checkpoint ngoài
máy thì hash trong cùng database không đủ chống người có toàn quyền sửa cả dữ liệu và chuỗi.

## Giới hạn và trải nghiệm

Thanh truy cập nhanh trên mobile; Workspace/Security tải theo nhu cầu. Form công việc giữ
nội dung trong bộ nhớ khi API lỗi; không lưu ghi chú nhạy cảm/mật khẩu vào localStorage.
QR vẫn không yêu cầu GPS/khoảng cách, không chứng minh có mặt. Biên nhận thêm tài khoản,
thời gian máy chủ và hành động; các cơ chế khóa chính/JWT/chống replay giữ nguyên.
Không có kết quả nghiệm thu mới: chưa kiểm thử các luồng trên và chưa áp dụng lên localhost.

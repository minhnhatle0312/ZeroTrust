# Kiểm thử QR và chức năng mới — 12/12/2026

## Kết quả

122/122 ca Node đạt trên 14 tệp; 3 bộ kiểm thử Chrome đạt; build Vite đạt.
Kết quả Node chi tiết: `.runtime/validation-20261212/results.json`; log từng tệp
ở cùng thư mục. Ảnh camera mobile: `camera-mobile.png`. Build còn cảnh báo
bundle chính trên 500 kB; jsQR được tải thành chunk riêng.

| Phạm vi | Ca đạt |
|---|---:|
| QR backend | 10 |
| Đăng ký/liên kết, chữ ký và HTTP chấm công | 30 |
| Nhiều ca trong ngày | 2 |
| Phản ứng bảo mật thủ công | 9 |
| Controller đăng ký trình duyệt | 14 |
| Định danh và xử lý vị trí của luồng cũ | 6 |
| Giải mã QR và kiểm tra URL | 3 |
| Khôi phục QR sau đăng nhập, kết quả chấm công | 5 |
| Phiên API và thông báo bảo mật | 4 |
| Ảnh đại diện | 13 |
| Quản lý thiết bị | 9 |
| Xử lý lỗi và lịch đồng bộ danh bạ | 17 |

Chrome: `tests/camera-browser.cjs`, `tests/security-live-browser.cjs`,
`tests/app-spaces-browser.cjs`. Camera dùng stream giả lập, kiểm tra quyền chủ động,
từ chối quyền, đóng trước khi stream trả về, pagehide, unmount, không gọi GPS,
không tràn ở 320/390 px. Decoder jsQR xử lý raster QR thật do encoder tạo trong test.
Security dùng sự kiện giả lập; kiểm tra cảnh báo đỏ, mất kết nối và giới hạn vai trò.
Giao diện kiểm tra Workspace/Security, sáng/tối và tương phản các mẫu đã chọn.

## Sửa lỗi và cải tiến

- Bổ sung localStorage giả lập cho bộ test đăng ký: 4 lỗi fixture ở lượt đầu đã hết;
  không nới kiểm tra khóa hay API để làm test qua.
- QR đã dùng sẽ đóng trên PC, không tự chuyển sang mã ra/vào tiếp theo. QR hết hạn
  chỉ thay bằng QR cùng thao tác. Cần bấm tạo mã cho lượt mới để tránh quét nhầm.
- Kết quả cấp QR về muộn sau đổi trang/phiên không được đưa lại lên giao diện.
- Thông báo camera không còn treo ở “đang xác thực” sau khi tác vụ đã kết thúc.
- Sửa truy vấn cảnh báo đổi mạng dùng đúng CHECK_IN/CHECK_OUT trong nhật ký QR.
  Kiểm thử mới xác nhận có cảnh báo nhưng vẫn ghi nhận QR đúng chữ ký.
- Giữ yêu cầu mới nhất: QR không cần GPS và không giới hạn khoảng cách; chỉ thiết bị
  chính được ký, kiểm tra chủ sở hữu/phiên/thứ tự vào-ra, hạn mã và chống dùng lại.

## Ranh giới bằng chứng

HTTP, JWT và chữ ký được chạy thật trong fixture cô lập; tài khoản, thời gian kiểm
thử và database đều là dữ liệu giả. Camera Chrome giả lập không thay thế kiểm thử
Safari/iPhone vật lý. Kiểm thử LDAP xử lý lỗi/lịch không phải đồng bộ LDAP thật.
Chưa nghiệm thu camera hai máy thật, SSO/LDAP đang vận hành hoặc phiên kéo dài 1 giờ.
Không deploy, reset dữ liệu, sửa tài khoản/roles/MFA, commit hoặc push trong lượt này.

## Áp dụng và kiểm tra trên hai máy

Trong PowerShell Administrator ở máy chính, sau khi bật Docker Desktop:

```powershell
cd D:\IAM-ZeroTrust
& .\scripts\start_shared.ps1 -InterfaceAlias "Wi-Fi"
```

Nếu mạng thay đổi, thêm `-ChangeNetwork -TrustCertificate -OpenFirewall`.
Trên hai máy tải lại cùng địa chỉ HTTPS, dùng cùng tài khoản; Safari đã liên kết
là thiết bị chính. Tạo QR vào ca trên PC, mở camera trong trang điện thoại để quét.
Đối chiếu một bản ghi công và mã đóng trên PC. Tạo QR ra ca chủ động khi cần;
thiết bị phụ, mã hết hạn, mã dùng lại phải bị từ chối. Không cần cấp quyền vị trí.

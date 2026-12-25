# Kịch bản ghi hình Nhịp trên laptop

## Quay thủ công một mạch trên localhost

Mục tiêu là một tệp MP4 nguyên bản trên laptop. Người dùng tự thao tác trong một phiên admin hoặc auditor. Không cần dữ liệu mô phỏng, không chuyển tài khoản, không ghép các đoạn cũ. Chỉ quay số liệu tổng hợp mà bạn được phép chia sẻ.

1. Mở [Nhịp trên laptop](http://localhost:15175). Địa chỉ sẽ chuyển sang HTTPS của máy chính. Nếu thấy cảnh báo chứng chỉ, dừng lại để kiểm tra cấu hình. Hoàn tất đăng nhập trước khi bật ghi hình.
2. Nhấn **Ctrl + K**, gõ **tong quan bao mat**, nhấn **Enter**. Chọn **Trình chiếu số liệu**. Đợi số liệu tải xong rồi nhấn **F11** trong Chrome. Kiểm tra xem màn hình chỉ còn bảng tổng hợp. Tắt thông báo cá nhân và đóng các cửa sổ nổi.
3. Nếu Windows có Xbox Game Bar, nhấn **Win + Alt + R** để bắt đầu. Kiểm tra đồng hồ ghi hình. **Win + Alt + M** bật hoặc tắt micrô khi đang ghi. Xem [hướng dẫn của Microsoft](https://support.microsoft.com/vi-vn/accessibility/windows/use-a-screen-reader-to-record-your-screen-with-xbox-game-bar).
4. Làm theo bảng dưới đây trong một lần ghi. Giữ chuột ở khoảng trống khi đọc số liệu. Đợi khoảng hai giây sau mỗi lần chuyển bảng trước khi nói tiếp.
5. Nhấn **Win + Alt + R** để kết thúc khi vẫn ở màn hình tổng hợp. Kiểm tra tệp trong thư mục Videos/Captures của Windows. Sau đó mới thoát trình chiếu và nhấn F11. Nếu phiên kết thúc, xuất hiện thông tin riêng tư hoặc thao tác sai, dừng ghi và quay lại từ đầu.

| Thời gian dự kiến | Thao tác trực tiếp | Gợi ý lời trình bày |
| --- | --- | --- |
| 00:00–00:25 | Đặt chuột bên cạnh số cảnh báo đang mở. | “Đây là dữ liệu hiện tại của hệ thống trên laptop. Tổng đang mở gồm cảnh báo mới và đang xem xét.” |
| 00:25–01:05 | Ở bảng Truy cập, chọn 20 bản ghi. Chỉ lần lượt vào phần được phép và bị từ chối. | Đọc số lượt và tỷ lệ đang hiện. Mẫu số là số sự kiện thực tế nhận được, có thể nhỏ hơn 20. |
| 01:05–01:40 | Chọn 50 rồi 100 bằng phím mũi tên và Enter. | “Hai danh sách lấy riêng từ API Security. Thay cỡ mẫu không thay đổi khoảng thời gian theo ngày.” Nếu kết quả giống nhau, giải thích dựa trên số bản ghi hiện có. |
| 01:40–02:10 | Di chuột qua vài ô của chuỗi quyết định, từ trái sang phải. | “Mỗi ô là một yêu cầu. Ô sọc là yêu cầu bị từ chối. Cần điều tra thêm mới biết nguyên nhân.” |
| 02:10–02:40 | Chỉ vào các thanh mức độ cảnh báo. | So sánh số cảnh báo trong mẫu với số đang mở. Mẫu có thể gồm hồ sơ đã đóng. Bảng trống thì mô tả đúng trạng thái đó. |
| 02:40–03:25 | Bấm **Đăng nhập & MFA**. Đọc bốn chỉ số. | “Số hồ sơ yêu cầu MFA theo chính sách cục bộ khác với số người đã đăng ký OTP. Dấu gạch ngang cho biết chưa xác nhận được số phiên.” |
| 03:25–04:00 | Chỉ vào một cột ngày và phần chú giải. | “API analytics nhóm sự kiện theo UTC+7. Biểu đồ lấy tối đa 14 ngày có sự kiện. Các số phía trên mỗi cột lần lượt là thành công và thất bại.” |
| 04:00–04:25 | Bấm **Làm mới**, chờ thời gian cập nhật rồi quay về **Truy cập**. Dừng ghi. | Giải thích dữ liệu được làm mới chủ động. Nếu hệ thống báo lỗi, trình bày đúng cảnh báo và thời gian của dữ liệu cũ. |

Trong trình chiếu, trang tổng quan tạm dừng tự cập nhật 20 giây để người nói có thể đọc ổn định. Nút Làm mới chủ động tải lại số liệu. Chế độ này chỉ giới hạn nội dung hiển thị trong ứng dụng. Nó không che thông báo hệ điều hành, thanh địa chỉ hay nội dung khác nếu người quay chuyển trang.

## Danh sách đối chiếu ngoài video một mạch

Các mục dưới đây dành cho việc đối chiếu chức năng theo từng vai trò khi thuyết trình riêng. Không ghép các vai trò vào bản quay trên. Không chạy thiết lập, đổi quyền, đăng ký lại MFA, gửi đơn, chấm công hay kích hoạt ứng phó để lấy hình.

### Chuẩn bị khung hình riêng

- Ghi riêng cửa sổ ứng dụng. Tắt thông báo, ẩn thanh dấu trang và nội dung nhận diện cá nhân. Chỉ bắt đầu khi đã đăng nhập xong. Tạm dừng trước khi đổi tài khoản, nhập mã, mở QR, xem thông tin cá nhân hoặc chuyển sang chương trình khác.
- Ưu tiên 1920 × 1080 ở 30 hình/giây nếu màn hình hỗ trợ. Giữ cỡ chữ đủ lớn. Mỗi chương mở bằng tên vai trò và câu hỏi cần trả lời, kết thúc bằng một kết quả nhìn được trên màn hình.
- Dừng chuột khoảng nửa giây trên mục cần chọn. Nhấp một lần, chờ hết trạng thái tải. Đưa chuột ra khoảng trống khi đọc kết quả. Dùng Tab, phím mũi tên và Enter ở bộ chọn. Không ghi phím toàn hệ thống.
- Nếu bảng trống, quay thông báo trống, không tạo bản ghi giả. Không mở công cụ phát triển, cấu hình môi trường hay nhật ký thô. Nếu giao diện đang chạy chưa có biểu đồ mới, ghi rõ phiên bản và hoãn cảnh biểu đồ.

### Tra cứu theo vai trò

| Mốc tham khảo | Vai trò | Chuột và bàn phím | Điểm cần chỉ trên màn hình |
| --- | --- | --- | --- |
| 00:00 | Máy chủ | Chỉ hiển thị cột tên và trạng thái container Copy-Dev. | Phân biệt postgres với audit-db, chỉ rõ backend và Unified chạy riêng. |
| 00:35 | Nhân viên | Mở Tổng quan, chọn Bảng công, dùng bộ chọn tháng rồi quay về tháng hiện tại. | Phạm vi cá nhân, ngày và số liệu theo tháng. |
| 01:15 | Nhân viên | Chọn Đơn điều chỉnh rồi Quyền của tôi. Không gửi biểu mẫu. | Phân biệt điều chỉnh nghiệp vụ và cấp quyền. |
| 01:55 | Nhân viên | Chọn Thiết bị của tôi. Chỉ quay vùng Ghi nhớ đăng nhập, không đổi công tắc. | Phân biệt cho phép ghi nhớ, số bản ghi và hiệu lực phiên. |
| 02:30 | Nhân viên | Chuyển qua lại Bảng công và Tổng quan trong cùng phiên. | Đếm số lần bị hỏi lại. Nếu hiện bước xác thực, ngừng ghi trước khi nhập. |
| 03:00 | Quản lý | Mở Quản lý nhóm rồi Duyệt quyền. Dừng ở thông tin tổng hợp. | Phạm vi nhóm, số việc chờ và khác biệt với nhân viên. |
| 03:45 | Kiểm toán | Mở Tổng quan bảo mật. Chọn giới hạn 100, 50, 20 bằng phím mũi tên và Enter. | Đọc tử số và mẫu số thực tế, so sánh số cảnh báo với số đang mở. |
| 04:30 | Kiểm toán | Tab đến Xem nhật ký, nhấn Enter. Lọc theo quyết định nếu có. | Tách nhật ký API khỏi sự kiện đăng nhập. Không quay tên người dùng, IP hoặc mã phiên. |
| 05:10 | Kiểm toán | Trở về Tổng quan bảo mật, mở Điều tra cảnh báo. | So sánh số nhóm với số lượt, chỉ xem trạng thái, không cập nhật hồ sơ. |
| 05:50 | Kiểm toán | Chọn Audit tập trung rồi Detection. | Tình trạng kết nối, nguồn dữ liệu và giới hạn dự đoán. Không chạy tác vụ. |
| 06:30 | Quản trị | Mở Ma trận quyền, Danh bạ LDAP, Đồng bộ LDAP, Ánh xạ LDAP. | Chỉ quay tiêu đề và chỉ số tổng hợp. Phân biệt nguồn danh tính với quyền ứng dụng. |
| 07:20 | Quản trị | Chọn Vòng đời danh tính, Rà soát quyền, Quyền bổ sung. | Phân biệt đề nghị, phê duyệt, thực thi và trạng thái quan sát. |
| 08:05 | Quản trị | Chọn Điều hành bảo mật và Lịch sử xử lý. | Nhiệm vụ, trạng thái xử lý và bước kiểm chứng. Dừng trước thao tác ghi. |
| 08:45 | Chủ tài khoản | Sau khi người dùng tự đăng nhập lại ngoài khung hình, quay vùng tổng quan đã xác nhận. | Ghi số lần hỏi mã do người dùng xác nhận, cùng trình duyệt và địa chỉ. Không suy kết quả từ số thiết bị. |
| 09:15 | Kết | Trở về tổng quan. Dừng hình 4 giây. | Nêu vai trò có mặt, chức năng chưa chạy, ngày ghi và giới hạn kết luận. |

## Đối chiếu đầy đủ 19 ca từ bản kiểm thử cũ

Không tạo lại lỗi trên tài khoản đang dùng. Nếu cần giải thích trong video mới, trình bày bằng bảng kết quả đã lọc và ghi rõ ngày 18/12/2026, môi trường cô lập. Không ghép lại cảnh mô phỏng thành thao tác thật. Bảng đầy đủ nằm trong Phụ lục A của báo cáo.

| Ca | Tình huống theo thứ tự | Kết quả lịch sử |
| --- | --- | --- |
| 01–05 | Thiếu xác thực, thông tin quyền thay đổi, hết hạn, sai nơi cấp, sai đối tượng nhận | 401 |
| 06–09 | Sai ứng dụng, thiếu mã phiên, thời điểm cấp ở tương lai, phiên kết thúc | 401 |
| 10 | Dịch vụ danh tính gián đoạn | 503 |
| 11–13 | Nhân viên vào trang quản trị, vào Web B, nguồn truy cập bị từ chối | 403 |
| 14–17 | Tự đổi quyền, số điện thoại sai, ngày sinh sai, hồ sơ trống | 400 |
| 18–19 | Tháng chấm công sai, khoảng ngày đảo ngược | 400 |

Các ca khác cần bằng chứng riêng gồm duyệt ngoài nhóm, duyệt trùng, mã QR hết hạn hoặc đã dùng, đổi thiết bị chính, thu hồi phiên, thay đổi MFA, sửa nhật ký và ứng phó sự cố. Xem Chương 4 để phân biệt ca đã thử cô lập và ca còn cần môi trường tích hợp.

## Kiểm tra trước khi bàn giao

Đối chiếu từng chương với kết quả thực, đánh dấu chưa quay nếu thiếu vai trò. Kiểm tra lại vùng dữ liệu ở từng lần chuyển màn hình, không phát hành đoạn có thông tin riêng tư. Chỉ ghi mốc chương cuối cùng vào báo cáo sau khi đã xem lại tệp MP4.

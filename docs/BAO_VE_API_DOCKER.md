# Nhịp Workspace và Nhịp Security – Tra cứu khi bảo vệ

Dùng cho cấu hình Copy-Dev. Đọc mỗi mục theo thứ tự màn hình, điểm vào, nơi thực thi và cách giải thích. Các tệp phía máy chủ trong bảng nằm dưới backend/ nếu không ghi đường dẫn khác. Các địa chỉ và cổng mô tả cấu hình trong mã nguồn. Trạng thái thực tế cần kiểm tra riêng.

## 3.9. Từ thao tác trên trình duyệt đến quyết định tại API

Khi người dùng chọn Security từ Workspace, phần sau dấu # thay đổi. Trình duyệt dùng phần này để chọn màn hình. Máy chủ chỉ nhận đường dẫn API mà màn hình gọi. Vì vậy việc mở được một địa chỉ giao diện chưa chứng minh người dùng đã đọc được dữ liệu.
Ở bản Unified, web-unified/src/App.jsx chọn không gian theo hồ sơ. Security.jsx tải hồ sơ trước khi yêu cầu dữ liệu giám sát. Nhánh quản trị mới yêu cầu danh sách tài khoản. Nếu yêu cầu phụ về kết nối Keycloak thất bại, cần đọc trạng thái kết nối riêng trước khi kết luận toàn bộ bảng điều khiển mất dữ liệu.

| Điểm vào | Nơi xử lý | Vai trò |
| --- | --- | --- |
| GET /api/profile | app.js | Xác nhận hồ sơ và quyền hiện hành. |
| GET /api/security | app.js | Tổng hợp hoạt động cho admin và auditor. |
| GET /api/security/keycloak | app.js | Cung cấp trạng thái kết nối IAM. |
| GET /api/admin/users | app.js | Danh sách phục vụ quản trị. |

### Vì sao tách kiểm tra ở hai lớp?
Điều hướng theo vai trò giúp nhân viên tránh mở nhầm công cụ. Máy chủ vẫn phải kiểm tra từng yêu cầu vì người dùng có thể truy cập từ một ứng dụng khác. Khi đối chiếu, cần ghi nhận cả vai trò, chức năng đã chọn và kết quả máy chủ trả về.
Tệp shared/api.mjs tập trung việc làm mới phiên và phân loại lỗi. Khi đã nhận một lỗi phiên phù hợp, ứng dụng chỉ thử lại một lần với yêu cầu đọc. Gửi lại tùy tiện một lần chấm công có thể tạo thêm tác động nghiệp vụ.

## 3.10. Phân bố dịch vụ trong Docker Compose

Tệp docker-compose.copy-dev.yml mô tả năm dịch vụ. PostgreSQL xuất hiện hai lần vì dữ liệu đăng nhập và nhật ký có mục đích sử dụng, tài khoản truy cập và yêu cầu khôi phục khác nhau. Mạng iam-network cho phép dịch vụ tìm nhau theo tên bên trong Docker.

| Dịch vụ | Tài nguyên | Mục đích |
| --- | --- | --- |
| postgres | PostgreSQL 17, iam_pg | Lưu trạng thái IAM của Keycloak. |
| keycloak | 26.8.0, 18080 → 8080 | Xử lý đăng nhập OIDC và quản trị danh tính. |
| ldap | ldap_data | Danh bạ phục vụ liên kết người dùng. |
| audit-db | PostgreSQL 17, audit_pg | Lưu nhật ký tập trung tách khỏi dữ liệu IAM. |
| audit-service | 18090 → 8090 | Nhận và cung cấp dữ liệu giám sát cho lớp ứng dụng. |

### Vì sao trình duyệt không gọi thẳng cơ sở dữ liệu?
Cổng 18080 và 18090 được công bố trên 127.0.0.1 của máy chủ. Hai PostgreSQL không có ánh xạ cổng ra máy khách trong tệp này. Trình duyệt đi qua lớp ứng dụng để quyền đọc, bộ lọc và quy tắc lưu dấu được áp dụng thống nhất.
Backend Node và giao diện Unified chạy ngoài năm dịch vụ trên. Cơ sở dữ liệu SQLite nghiệp vụ do backend sử dụng. Vì vậy chỉ thấy năm container hoạt động vẫn chưa đủ để kết luận người dùng có thể mở bảng công.
Tách kho giảm khả năng nhầm lẫn khi sao lưu. Nếu tất cả cùng nằm trên một laptop thì hỏng ổ đĩa vẫn có thể làm cả ba kho mất khả dụng.

## 3.11. Đường truyền và cách khoanh vùng lỗi dịch vụ

Một máy phụ mở địa chỉ localhost sẽ kết nối về chính máy phụ. Trong cấu hình LAN, người dùng cần đi qua địa chỉ HTTPS của máy chính. Tài liệu CHAY_CHUNG_MANG_NOI_BO.md mô tả cổng 15443 và lối tắt trên máy chủ. Thay đổi địa chỉ máy chủ có thể ảnh hưởng đồng thời đến chứng chỉ, địa chỉ chuyển hướng và việc ghi nhớ trình duyệt.

| Điểm kiểm tra | Quan sát | Kết luận có thể rút ra |
| --- | --- | --- |
| docker compose -f docker-compose.copy-dev.yml -p zt-copy-dev ps -a | Tình trạng từng dịch vụ | Phân biệt đang chạy, đang khởi động lại và đã dừng. |
| 127.0.0.1 cổng 13001 | GET /health | Kiểm tra tiến trình HTTP của backend. |
| Cùng máy chủ | GET /ready | Kiểm tra các điều kiện sẵn sàng do app.js định nghĩa. |
| Cổng 15175 | Giao diện hoặc lối tắt | Xác định ứng dụng có được phục vụ hay chuyển hướng. |
| HTTPS trên máy phụ | Tên máy và chứng chỉ | Xác nhận máy khách đi đúng điểm truy cập. |

### Nếu đăng nhập được nhưng không có nhật ký thì kiểm tra gì?
Trước hết phân biệt trang Nhật ký truy cập dùng sự kiện cục bộ với Audit PostgreSQL dùng dịch vụ tập trung. Đối với nguồn tập trung, kiểm tra trạng thái audit-service và audit-db, tiếp theo là kết nối của backend tới dịch vụ. Đối chiếu bộ lọc thời gian trước khi kết luận mất bản ghi.
Khi chỉ cần chẩn đoán, đọc trạng thái dịch vụ và mã HTTP là đủ cho bước đầu. Dữ liệu phân quyền và nhật ký cần được giữ nguyên để phục vụ điều tra.

## 3.12. Phiên đăng nhập và lựa chọn ghi nhớ trình duyệt

Người dùng hoàn tất OTP ở lần đầu trên trình duyệt cá nhân và chủ động chọn ghi nhớ. Thành phần BrowserTrust.java trong keycloak/remembered-browser kiểm tra điều kiện của luồng đăng nhập. Thời hạn ghi nhớ tối đa 30 ngày khác với thời hạn phiên làm việc một giờ trong thiết kế Copy-Dev.
Khi quay lại, người dùng vẫn xác thực mật khẩu. Máy chủ đối chiếu bằng chứng của trình duyệt với tài khoản, địa chỉ máy chủ, thời hạn và trạng thái các yếu tố đã đăng ký. Nếu điều kiện thay đổi, yêu cầu nhập lại mã là hành vi cần thiết.

| Thao tác | API trong week5.js | Ý nghĩa |
| --- | --- | --- |
| Xem thiết lập | GET /api/me/remembered-browsers | Trả về lựa chọn và số bản ghi của tài khoản. |
| Đổi lựa chọn | PUT /api/me/remembered-browsers | Tắt sẽ thu hồi các ghi nhớ. Bật cho phép đăng ký ở lần phù hợp. |
| Bỏ ghi nhớ | POST /api/me/remembered-browsers/revoke | Thu hồi các bản ghi hiện có. |
| Kiểm tra phiên | GET /api/me/sessions trong operations.js | Đối chiếu phiên hoạt động của chính người dùng. |

### Tại sao đã bật mà vẫn bị hỏi mã?
Bật quyền ghi nhớ mới là bước cho phép. Nếu chưa chọn ghi nhớ khi hoàn tất OTP, máy chủ chưa có căn cứ để nhận diện lần tiếp theo. Tổng số bản ghi cũng không xác nhận hồ sơ trình duyệt hiện tại đã được nhận diện.
Khi khôi phục MFA cho tài khoản khác, week5.js kiểm tra phương thức OTP và thời điểm xác thực trong vòng 120 giây, có dung sai đồng hồ ở phía tương lai. Bằng chứng ghi nhớ thông thường không đáp ứng điều kiện này.

## 3.13. Hồ sơ cá nhân và nghiệp vụ nhân sự

Hai màn hình có thể cùng hiển thị tên nhân viên nhưng sử dụng hai cách xác định đối tượng khác nhau. Hồ sơ cá nhân lấy chủ thể từ phiên đã xác nhận. Màn hình quản trị cần thêm mã nhân viên đích và kiểm tra quyền của người đang thao tác. Cách tách này giúp giải thích vì sao sửa số điện thoại không đồng nghĩa được sửa vai trò.

| Chức năng | API | Mô-đun xử lý |
| --- | --- | --- |
| Hồ sơ của tôi | GET, PATCH /api/me/profile | employee-profiles.js |
| Hồ sơ nhân viên | GET, PATCH /api/admin/users/:id/profile | employee-profiles.js |
| Ảnh cá nhân | GET, POST, DELETE /api/me/avatar | avatars.js |
| Bảng công tháng | GET /api/me/workspace | week5.js |
| Lịch chấm công | GET /api/attendance | app.js |
| Thông báo | GET /api/notifications | operations.js |

### Cách xác nhận dữ liệu sau cập nhật
Một thông báo thành công chỉ phản ánh kết quả mà giao diện vừa nhận. Phép thử cần đọc lại trường được phép thay đổi và kiểm tra các trường phải giữ nguyên. Đối với yêu cầu có trường vượt phạm vi, cần xác nhận toàn bộ tác động ngoài ý muốn đã bị ngăn chặn.
Trong phần thực nghiệm, ca hồ sơ trống và ca tự thêm vai trò đều trả 400. Hai ca khác nhau về ý nghĩa. Hồ sơ trống thường phản ánh lỗi nhập liệu. Một trường vai trò ngoài hợp đồng cần được xem xét cùng nhật ký và các lần thử liên quan.
Thông tin liên hệ có thể xuất hiện cạnh dữ liệu chấm công trên màn hình. Bản minh chứng dùng để trình bày nên giới hạn vùng ghi hình vào trường đang đối chiếu.

## 3.14. Thiết bị, mã QR và chứng cứ chấm công

Việc người dùng nhìn thấy một mã QR trên máy tính mới chứng minh giao diện đã nhận được dữ liệu hiển thị. Để ghi nhận một lượt chấm công, máy chủ còn phải xác nhận phiên, thiết bị, thời hạn yêu cầu và các điều kiện nghiệp vụ. Trạng thái chờ xử lý cần được trình bày riêng với trạng thái đã ghi công.

| Điểm gọi | Mô-đun | Câu hỏi cần trả lời |
| --- | --- | --- |
| GET /api/me/devices | device-api.js | Thiết bị nào thuộc người dùng hiện tại? |
| POST /api/attendance/challenge | app.js | Lượt xác nhận trực tiếp đang gắn với yêu cầu nào? |
| POST /api/attendance/qr | app.js, attendance-qr.js | Máy tính được cấp yêu cầu mới nào? |
| POST /api/attendance/qr/status | app.js | Điện thoại đã xử lý lượt này chưa? |
| POST /api/attendance/qr/scan/check-in hoặc check-out | app.js, attendance-qr.js | Điện thoại xác nhận lượt nào? |
| POST /api/attendance/check-in hoặc check-out | app.js | Kết quả nghiệp vụ vào hoặc ra là gì? |

### Vì sao cần kiểm tra cả hai màn hình?
Máy tính có thể đang chờ trong khi điện thoại đã gửi xác nhận. Nếu kết nối bị ngắt sau khi máy chủ xử lý, tạo yêu cầu mới ngay có thể gây nhầm lẫn. Trước tiên cần đối chiếu trạng thái lượt cũ và bản ghi chấm công.
Kết quả 202 kèm yêu cầu xem xét thủ công có nghĩa hồ sơ cần được kiểm tra thêm. Người trình bày cần chỉ rõ trạng thái tiếp theo trong quy trình. Vị trí do thiết bị cung cấp có sai số, nên cần kết hợp thời gian, thiết bị và lịch sử liên quan.
Thử nghiệm khả năng sử dụng lại mã trong Chương 4 dùng dữ liệu cô lập. Độ chính xác GPS trong tòa nhà và khả năng đọc mã trên từng dòng điện thoại cần đo riêng.

## 3.15. Tách phê duyệt nghiệp vụ khỏi phê duyệt quyền

Một quản lý có thể xử lý đơn điều chỉnh chấm công của thành viên thuộc phạm vi được giao. Việc cấp quyền vào một tài nguyên lại phụ thuộc yêu cầu truy cập, người có thẩm quyền và trạng thái quyết định. Dùng chung một nút Duyệt cho cả hai loại công việc dễ làm người sử dụng hiểu sai phạm vi tác động.

| Công việc | Điểm gọi | Nơi xử lý |
| --- | --- | --- |
| Xem hoặc gửi đơn | GET, POST /api/corrections | app.js |
| Xem nhóm | GET /api/team | app.js |
| Quyết định đơn | PATCH /api/corrections/:id | app.js |
| Xem quyền của tôi | GET /api/me/access | governance.js |
| Đề nghị cấp quyền | POST /api/me/access/requests | governance.js |
| Danh sách chờ duyệt | GET /api/governance/approvals | governance.js |
| Quyết định cấp quyền | POST /api/governance/requests/:id/decision | governance.js |

### Nếu hai người cùng mở một hồ sơ thì sao?
Trang của người thứ hai có thể còn hiển thị trạng thái chờ sau khi người thứ nhất đã xử lý. Quyết định phải dựa trên trạng thái hiện hành tại máy chủ. Kiểm tra sau thao tác cần xác định số lần dữ liệu thay đổi và lịch sử quyết định.
Khi phân tích lỗi, tách người có vai trò phù hợp nhưng chọn nhầm nhóm khỏi người đang xử lý một yêu cầu đã đóng. Hai tình huống dẫn đến cùng trải nghiệm không thể duyệt nhưng đòi hỏi cách khắc phục khác nhau.

## 3.16. Danh bạ và vòng đời danh tính

Khi một nhân viên chuyển bộ phận, thông tin trong danh bạ, vai trò do Keycloak cấp và hồ sơ nghiệp vụ có thể được cập nhật ở những thời điểm khác nhau. Điều quan trọng khi điều tra là xác định nguồn nào đang mô tả trạng thái mong muốn và nguồn nào phản ánh quyền thực tế.
Các đường dẫn trong bảng có tiền tố /api/security/. Mô-đun directory.js cung cấp thông tin liên kết danh bạ. Mô-đun governance.js quản lý quy trình và các lần rà soát quyền.

| GET sau tiền tố | Dữ liệu quan sát | Cách dùng |
| --- | --- | --- |
| directory/users | Người dùng danh bạ | Đối chiếu nguồn danh tính. |
| directory/mappings | Quy tắc ánh xạ | Xác định quan hệ giữa nhóm và quyền. |
| directory/jobs | Lượt đồng bộ | Phân biệt dữ liệu cũ với lỗi đồng bộ. |
| governance/workflows | Hồ sơ thay đổi | Xem trạng thái xử lý. |
| governance/workflows/:id/observed | Trạng thái quan sát | So sánh kết quả với yêu cầu. |
| governance/reviews | Đợt rà soát | Tìm căn cứ giữ hoặc thu hồi quyền. |

### Một yêu cầu đã duyệt có bảo đảm quyền đã đổi?
Quyết định duyệt và bước thực thi được biểu diễn bởi hai thao tác decision và execute. Chỉ đọc quyết định sẽ bỏ sót trường hợp chưa thực thi hoặc một phụ thuộc đang lỗi. Cần kiểm tra kết quả thực thi rồi đọc lại trạng thái ở nguồn có thẩm quyền.
Khi hồ sơ không khớp, đối chiếu mã định danh ổn định và nguồn phát hành. Tên hiển thị có thể trùng giữa hai người và có thể thay đổi theo thời gian. Việc xác nhận liên kết LDAP thật cần có bằng chứng riêng từ môi trường tích hợp.

## 3.17. Từ sự kiện truy cập đến hồ sơ điều tra

Một lần đăng nhập thất bại ở Keycloak và một lần người dùng đã đăng nhập bị từ chối tại API có thể xuất hiện gần nhau. Hai dòng này mô tả hai quyết định khác nhau. Trước khi kết luận về nguyên nhân, cần xác định dịch vụ tạo sự kiện, thời điểm và phạm vi dữ liệu.

| GET dưới /api/security/ | Tệp xử lý | Nội dung |
| --- | --- | --- |
| login-events | operations.js | Sự kiện đăng nhập từ nguồn IAM. |
| events | operations.js | Danh sách truy cập ứng dụng. |
| events/:id | operations.js | Chi tiết một yêu cầu. |
| live-alerts | security-response.js | Cảnh báo để theo dõi và chính sách xử lý. |
| alert-list | operations.js | Danh sách có thể tra cứu. |
| alerts/:id | incidents.js | Hồ sơ điều tra cục bộ. |
| alerts/:id/context | operations.js | Bối cảnh của cảnh báo. |
| actions | week5.js | Lịch sử thao tác xử lý. |

### Tại sao một cảnh báo có nhiều lượt?
Các sự kiện có thể được gom theo cùng điều kiện cảnh báo. Khi xem một dòng cảnh báo, người phân tích cần đọc số lượt và khoảng thời gian liên quan. Số dòng trên bảng không tương đương số yêu cầu bị từ chối.
Đối với hồ sơ cục bộ, thao tác PATCH /api/security/alerts/:id thay đổi thông tin điều tra. Xem chi tiết chỉ cần GET. Khi thuyết trình trên tài khoản đang vận hành, có thể minh họa đường đi từ danh sách tới bằng chứng mà vẫn giữ nguyên trạng thái hồ sơ.

## 3.18. Nhật ký tập trung và kết quả phát hiện bất thường

Trong giao diện, CentralAudit và DetectionPanel cùng đi qua backend. Tệp central-audit.js kiểm tra quyền rồi chuyển tiếp yêu cầu tới dịch vụ audit. Cách tổ chức này giữ cấu hình kết nối nội bộ ở phía máy chủ và tạo một điểm kiểm tra thống nhất cho người đọc báo cáo.
Các đường dẫn sau có tiền tố /api/security/central/. Mỗi đường dẫn phục vụ một câu hỏi khác nhau trong quá trình phân tích.

| Phương thức và đường dẫn | Dữ liệu hoặc tác động | Khi nào dùng |
| --- | --- | --- |
| GET health | Tình trạng dịch vụ | Kiểm tra khi bảng trống. |
| GET summary | Số liệu tổng hợp | Xác định phạm vi cần xem. |
| GET events | Nhật ký tập trung | Đối chiếu nguồn và thời điểm. |
| GET incidents | Hồ sơ tập trung | Xem tiến trình điều tra. |
| GET detection/status | Trạng thái phát hiện | Kiểm tra khả năng cung cấp kết quả. |
| GET detection/results | Dự đoán | Chọn sự kiện cần xem lại. |
| GET detection/evaluations | Kết quả đánh giá | Đối chiếu tập đã gán nhãn. |
| POST detection/run | Kích hoạt xử lý | Thao tác quản trị có tác động. |

### Dự đoán bất thường có đủ để khóa tài khoản?
Một dự đoán chỉ ra bản ghi cần ưu tiên kiểm tra. Người điều tra cần đối chiếu lịch làm việc, nguồn sự kiện và hoạt động nghiệp vụ trước khi quyết định ứng phó. Ví dụ một ca làm ngoài giờ hợp lệ có thể khác đáng kể so với lịch thông thường.
Để đánh giá chất lượng cần tách nhãn do con người xác nhận khỏi kết quả dự đoán. Nếu lấy chính dự đoán làm đáp án, phép đo chỉ phản ánh mức độ trùng lặp của cùng một nguồn.

## 3.19. Quản trị, phân công và khôi phục thiết bị

Khi nhân viên báo mất điện thoại, có ít nhất hai vấn đề cần làm rõ. Thiết bị dùng để xác nhận chấm công có thể là máy khác với thiết bị tạo mã OTP. Khôi phục sai loại có thể khiến nhân viên vẫn không làm việc được và làm phát sinh thêm yêu cầu hỗ trợ.

| Điểm vào | Nơi xử lý | Mục đích |
| --- | --- | --- |
| GET, POST /api/me/device-recovery | governance-control.js | Xem hoặc gửi yêu cầu hỗ trợ. |
| GET /api/security/control | governance-control.js | Xem nhiệm vụ và yêu cầu khôi phục. |
| POST /api/security/control/tasks | governance-control.js | Giao việc và theo dõi xử lý. |
| GET /api/admin/users/:id/security | week5.js | Xem trạng thái bảo mật đích. |
| GET /api/admin/users/:id/reconciliation | week5.js | Đối chiếu các nguồn tài khoản. |
| POST /api/admin/users/:id/mfa/recovery | week5.js | Quy trình khôi phục MFA có xác minh bổ sung. |

### Vì sao cần ghi nhận người thực hiện và người bị tác động?
Tài khoản mở yêu cầu, người nhận việc và quản trị viên thực hiện có thể là ba chủ thể khác nhau. Nhật ký cần cho biết ai đã thực hiện, đối tượng nào chịu tác động và căn cứ phê duyệt nằm ở đâu. Chỉ xem tên người đang đăng nhập sẽ mất phần lớn bối cảnh.
Sau xử lý, cần đọc lại trạng thái, kiểm tra các phiên liên quan và xác nhận người dùng đã có thể hoàn tất bước đăng ký bắt buộc. Việc mở màn hình quản trị chỉ chứng minh đường dẫn giao diện hoạt động.

## 3.20. Thiết kế biểu đồ trên trang tổng quan

Màn hình Security sử dụng dữ liệu từ GET /api/security. Máy chủ chọn tối đa 100 sự kiện theo mã giảm dần, 100 cảnh báo theo thời điểm cập nhật gần nhất và 30 thao tác theo thời gian. Số cảnh báo đang mở được tính bằng truy vấn riêng cho hai trạng thái open và reviewing.

| Thành phần | Nguồn và cách tính | Giới hạn diễn giải |
| --- | --- | --- |
| Biểu đồ vành khuyên | Số quyết định DENY chia tổng sự kiện trong mẫu. | Một yêu cầu bị từ chối chưa chắc là tấn công. |
| Biểu đồ thanh ngang | Đếm cảnh báo theo mức độ. Thanh dài nhất ứng với nhóm đông nhất. | Có thể gồm cảnh báo đã đóng. |
| Bộ chọn 20, 50, 100 | Cắt riêng từng danh sách theo thứ tự máy chủ trả về. | Hai mẫu có thể thuộc hai khoảng thời gian khác nhau. |
| Nhóm Khác | Các giá trị chưa được phân loại. | Cần kiểm tra dữ liệu gốc nếu tỷ lệ tăng. |

### Lý do xử lý trên trình duyệt
Với quy mô tối đa 100 dòng mỗi nguồn, tính lại từ dữ liệu đã nhận giúp bộ lọc phản hồi ngay khi người xem đổi lựa chọn. Bộ lọc không cần thêm quyền hay yêu cầu mạng. Mã tính nằm trong security-summary.mjs và phần trình bày nằm trong SecurityCharts.jsx thuộc web-unified/src.
Khi cần số liệu theo ngày, phải truy vấn nguồn theo khoảng thời gian xác định. Đổi cỡ mẫu không tạo ra báo cáo ngày. Nếu muốn so sánh hai tuần, cần thống nhất múi giờ, điều kiện lọc, cách đếm và mẫu số trước khi so sánh.

## 4.13. Kiểm chứng cách đọc biểu đồ

Trong thử nghiệm giao diện cô lập, nhóm tạo 50 sự kiện gồm 39 lượt cho phép và 11 lượt bị từ chối. Danh sách riêng gồm 17 cảnh báo. Các số liệu được chọn để kiểm tra hai mẫu có kích thước khác nhau.

![Biểu đồ thử nghiệm cô lập](../word/minh_chung/tong_ket/security-charts.png)

### Khi thu hẹp mẫu, tỷ lệ có thay đổi đúng không?
Ở giới hạn 100, ứng dụng chỉ nhận 50 sự kiện nên mẫu số là 50. Tỷ lệ từ chối bằng 11/50, tức 22%. Khi chuyển sang 20, có 4 lượt từ chối trong 20 sự kiện đầu tiên nên kết quả phải là 20%. Cả hai giá trị đều đã được kiểm tra trên Chrome.
Danh sách cảnh báo có 1 trường hợp nghiêm trọng, 4 cao, 8 trung bình và 4 thấp. Khi đổi giới hạn từ 100 xuống 20, cả 17 bản ghi vẫn được giữ. Cột trung bình dài nhất vì có 8 bản ghi. Mức độ nghiêm trọng và độ dài thanh biểu diễn hai khái niệm khác nhau.
Thử nghiệm tiếp tục với hai danh sách trống. Giao diện thay biểu đồ bằng giải thích thiếu dữ liệu. Hiển thị 0% ở đây có thể khiến người xem nhầm rằng mọi truy cập đều được cho phép.

## 4.14. Đánh giá giao diện và kiểm thử hồi quy

Bản Unified sử dụng React và React DOM 19.3.1, keycloak-js 26.2.5, Vite 8.4.4 và trình tích hợp React 6.3.1. Phiên bản được đối chiếu trong package-lock.json của web-unified. Bộ kiểm thử giao diện tạo dữ liệu trong trình duyệt riêng, tách khỏi phiên đăng nhập cá nhân.

| Phép thử | Điều kiện quan sát | Kết quả cô lập |
| --- | --- | --- |
| Sáu tệp kiểm thử Node | Phiên, xác thực, cấu hình, thiết bị, bảo mật và phép tổng hợp. | 105 đạt, 0 lỗi, 0 bỏ qua. |
| security-charts-browser.cjs | Đổi giới hạn, dữ liệu trống và điều hướng bằng Enter. | Hai đích nhật ký và cảnh báo đúng. |
| Khung nhìn rộng 360 px | So chiều rộng tài liệu với vùng hiển thị. | Thành phần biểu đồ không tràn ngang. |
| unified-browser.cjs | Bốn vai trò với API mô phỏng và thao tác thiết bị. | Đi qua các bước kiểm tra trong cùng một bài thử. |

### Sai khác giữa dữ liệu thử và giao diện hiện hành
Ở lượt chạy ban đầu, bài kiểm thử dừng tại biểu mẫu thiết bị vì dữ liệu thử thiếu trạng thái ghi nhớ và yêu cầu khôi phục. Kịch bản cũng chưa thực hiện thao tác đồng ý lưu định danh. Nhóm bổ sung hai nguồn dữ liệu và xác nhận nút đăng ký bị khóa trước khi người dùng đồng ý.
Kết quả sau sửa cho thấy kịch bản hoạt động với hợp đồng giao diện mới. Lượt chạy này không đo khả năng liên kết khóa trên điện thoại thật. Không cộng số ca với các bộ trước vì một số chức năng được kiểm tra lặp lại.

## 4.15. Phương pháp đo số lần yêu cầu OTP

Để đánh giá mức độ thuận tiện, cần tách số lần người dùng đi qua giao diện đăng nhập khỏi số lần thực sự phải nhập mã. Đơn vị đo đề xuất là một lần đăng nhập thông thường sau khi đã ghi nhớ thành công. Các thao tác khôi phục có xác thực bổ sung được thống kê riêng.

| Điều kiện | Hành vi kỳ vọng | Bằng chứng cần thu |
| --- | --- | --- |
| Trình duyệt mới | Yêu cầu OTP khi chính sách áp dụng. | Ghi nhận có bước xác thực. |
| Trình duyệt đã ghi nhớ, cùng địa chỉ | Sau mật khẩu, có thể tiếp tục nếu bằng chứng còn hợp lệ. | Số lần hỏi mã trong các lần quay lại. |
| Chuyển trang khi phiên còn hiệu lực | Điều hướng theo quyền trong phiên. | Số lần quay lại trang đăng nhập. |
| Hết hạn hoặc bị thu hồi | Yêu cầu xác thực theo chính sách. | Trạng thái trước và sau, trong môi trường thử. |
| Gián đoạn mạng | Báo mất kết nối, xác minh lại khi có mạng. | Phân biệt lỗi kết nối và phiên hết hạn. |

### Chỉ số cần báo cáo
Một phép thử riêng cho shared/auth-controller.mjs làm chậm lần kiểm tra kết nối đầu tiên tới khi quá hạn. Khi người dùng thử lại, kết quả cũ trả về muộn đã bị bỏ qua. Bộ điều khiển chỉ gọi đăng nhập một lần và chưa cấp quyền khi chưa có hồ sơ hợp lệ.
Gọi N là số lần quay lại đủ điều kiện và K là số lần vẫn bị hỏi OTP trong nhóm đó. Tỷ lệ yêu cầu lại là K/N khi N lớn hơn 0. Cần ghi kèm số lần quan sát, loại trình duyệt và thời gian thử. Với N bằng 0, kết luận hợp lý là chưa đủ dữ liệu.
Đợt kiểm thử giao diện chưa có chuỗi đăng nhập thật để ước lượng tỷ lệ này. Điều kiện bỏ qua mã vẫn do Keycloak kiểm tra. Việc thay đổi lời hướng dẫn chỉ giúp người dùng chọn đúng tùy chọn và nhận ra nguyên nhân thường gặp.

## 4.16. Phân loại bằng chứng khi trình diễn hệ thống

Một bản ghi màn hình có giá trị khi người xem xác định được môi trường, quyền của người thao tác và kết quả quan sát. Các trường hợp cần thay đổi dữ liệu hoặc gây gián đoạn được tách khỏi thao tác đọc trên tài khoản đang hoạt động. Bảng dưới đây trình bày tiêu chí đối chiếu.

| Phạm vi | Thao tác quan sát | Giới hạn |
| --- | --- | --- |
| Workspace | Chọn tháng, mở đơn và xem thiết bị. | Không xác nhận đã chấm công nếu chỉ mở lịch. |
| Security | Đổi mẫu, mở nhật ký và cảnh báo. | Cần phân biệt mẫu với tổng số. |
| IAM | Đối chiếu yêu cầu OTP giữa các phiên đủ điều kiện. | Chỉ ghi nhận kết quả sau đăng nhập. |
| Docker | Đọc trạng thái riêng từng dịch vụ. | Container đang chạy chưa bảo đảm liên kết LDAP thành công. |
| Thử nghiệm từ chối | Đối chiếu 19 mã phản hồi đã ghi với trạng thái sau thử. | Bằng chứng lịch sử dùng danh tính mô phỏng. |

### Cách đọc chuỗi minh chứng
Video Chrome ngày 18/12 lưu 19 tình huống trong môi trường cô lập. Các ca 1–9 kiểm tra xác thực và phiên, ca 10 kiểm tra nguồn danh tính gián đoạn, ca 11–13 kiểm tra quyền và nguồn truy cập, ca 14–19 kiểm tra nội dung đầu vào. Phụ lục A cho biết mốc thời gian của từng ca.
Bản ghi trên laptop cần tách từng vai trò và chỉ quay phần màn hình phục vụ câu hỏi. Ảnh biểu đồ ở mục 4.13 dùng dữ liệu tổng hợp. Các kết quả hiện có chưa xác nhận một phiên vận hành liên tục giữa laptop, điện thoại và danh bạ thật.

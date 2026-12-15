# Hướng dẫn kiểm thử chức năng, phát hiện vượt quyền và xử lý bảo mật

Ngày cập nhật: 03/12/2026. Phạm vi: Nhịp Workspace/Security, môi trường Copy-Dev.

## 1. Mục tiêu và cách đọc kết quả

Tài liệu này hướng dẫn **thực hiện, quan sát và lưu bằng chứng**, không phải bảng kết quả đã đạt sẵn. Một ca chỉ được ghi PASS khi đã làm đủ bước và đối chiếu kết quả thực tế.

Trọng tâm trình diễn:

1. Người dùng thực hiện yêu cầu không đủ quyền → Backend trả lỗi.
2. Yêu cầu bị chặn trước khi thay đổi dữ liệu → ghi sự kiện và liên kết bằng chứng.
3. Admin đang online nhìn thấy cảnh báo đỏ góc trên bên phải.
4. Admin xem bằng chứng, ghi lý do, chọn biện pháp thủ công và chấp nhận điều khoản.
5. Hành động có lịch sử và trạng thái đồng bộ; sự cố chỉ được đóng sau kiểm chứng độc lập.

Phân biệt ba loại kết quả:

| Loại | Ý nghĩa | Không được suy ra |
|---|---|---|
| Kiểm thử cô lập | SQLite trong bộ nhớ, danh tính/dịch vụ giả lập | Keycloak/LDAP thật đã hoạt động đầu-cuối |
| Trình diễn tích hợp | Thao tác trên tài khoản và môi trường dành riêng cho nghiệm thu | Có thể dùng tài khoản đang vận hành làm mẫu thử |
| Minh họa giao diện | Component/dữ liệu giả lập có nhãn rõ ràng | Đã chặn tấn công hoặc ghi công thật |

Không reset database/volume, không chạy lại setup, không tắt MFA để làm test đạt. Không đưa mật khẩu, OTP, cookie, access token, secret hoặc HAR chưa lọc vào ảnh/báo cáo.

## 2. Chuẩn bị môi trường và người tham gia

- Địa chỉ ứng dụng: `http://localhost:15175`.
- Realm: `company-iam-copy-dev`. Form đăng nhập qua gateway cùng origin; Keycloak vẫn xử lý mật khẩu/OTP.
- Hai **profile trình duyệt tách biệt**: A dành cho admin, B dành cho nhân viên/manager. Hai tab cùng profile có thể dùng chung SSO, nên không dùng để phân tách danh tính.
- Chuẩn bị tài khoản **dành riêng cho nghiệm thu**, gồm admin, auditor, manager của nhóm A/B và nhân viên A/B. Danh sách tài khoản đã cấp không đồng nghĩa được phép khóa, đổi quyền hoặc chấm công thử trên những tài khoản đang sử dụng.
- Với ca làm thay đổi dữ liệu, ghi trước đối tượng, người thực hiện, thời gian và phương án khôi phục phù hợp. Không dùng tài khoản admin cuối cùng làm đối tượng thử.
- Với ca chỉ kiểm tra quyền GET, không cần tạo bảng công hoặc thay đổi quyền. Yêu cầu bị từ chối vẫn tạo nhật ký/cảnh báo theo thiết kế.
- Mở DevTools → Network, lọc `/api/`. Khi chụp chỉ lấy URL không chứa thông tin nhạy cảm, HTTP status, `code`, `requestId`; không chụp Request Headers/Authorization.

### Vai trò và thẩm quyền

| Vai trò | Được làm | Không được làm |
|---|---|---|
| employee | Hồ sơ/bảng công/thiết bị/quyền cá nhân | Đọc bảo mật toàn hệ thống, quản trị người khác |
| manager | Nghiệp vụ quản lý trong nhóm, duyệt theo phạm vi | Tự nâng quyền admin, quản trị bảo mật toàn hệ thống |
| auditor | Xem cảnh báo, bằng chứng và chức năng kiểm toán được cấp | Khóa tài khoản, thu hồi phiên của người khác qua luồng ứng phó |
| admin | Điều tra, xử lý tài khoản hợp lệ, quản trị nhân viên | Bỏ qua bảo vệ admin/self, bỏ bằng chứng khi đóng sự cố |

“Người quản lý bảo mật” trong luồng ứng phó này là **admin**. Không tự cấp thêm role cho manager. Những chức năng kiểm toán/gán nhãn hiện có vẫn theo quyền riêng của từng API.

## 3. Những thay đổi bảo mật mới

### 3.1. Cảnh báo góc trên bên phải

- Luôn có trên các màn hình hợp lệ của Unified khi admin/auditor đã đăng nhập.
- Dữ liệu lấy từ `GET /api/security/live-alerts`, qua kiểm tra JWT, phiên và RBAC như các API khác.
- Đọc lại mỗi **3 giây sau lượt đọc thành công**, không phải WebSocket/SSE. Thời gian thực tế còn phụ thuộc mạng và tốc độ Backend; trình duyệt nền có thể giảm tần suất timer.
- Cảnh báo `high`/`critical` màu đỏ; mức `medium` màu vàng. Lỗi API ngay trên màn hình admin và mất kết nối giám sát hiển thị đỏ.
- Tối đa 3 thẻ nổi. Nút giám sát mở danh sách đầy đủ. API trả tối đa 50 cảnh báo đang mở gần nhất và tổng số; đây không phải hàng đợi bảo đảm chuyển mọi sự kiện trong một đợt tải lớn.
- Lần đầu mở hiển thị cả cảnh báo còn tồn đọng. Cùng một cảnh báo tăng số lần sẽ được nhắc lại; cập nhật ghi chú đơn thuần không phát lại thông báo.
- Bấm **Ẩn** chỉ ẩn thẻ trong phiên giao diện, không đóng sự cố, không xóa bằng chứng, không đánh dấu đã khắc phục.
- Khi lỗi kết nối, hiển thị “Giám sát đang gián đoạn”; thử lại sau 15 giây, hoặc 60 giây khi bị giới hạn tần suất. Có nút kết nối lại.
- Nguồn live hiện tại là **cảnh báo SQLite của Backend**. Phát hiện Python/Audit tập trung vẫn xem ở các màn hình riêng; không được tuyên bố chúng đều đã đẩy vào thẻ nổi.

### 3.2. Điều kiện tạo tín hiệu bảo mật

| Mã lỗi/sự kiện | Tín hiệu | Mức |
|---|---|---|
| `INSUFFICIENT_ROLE` | Vượt quyền chức năng | Cao |
| `CROSS_TEAM` | Truy cập khác nhóm | Cao |
| `NOT_OWNER` | Truy cập dữ liệu người khác | Cao |
| `SELF_APPROVAL` | Tự duyệt yêu cầu của mình | Cao |
| `CLIENT_SCOPE_DENIED`, `DASHBOARD_ACCESS_DENIED` | Dùng sai phạm vi ứng dụng/quyền Security | Cao |
| `SESSION_REVOKED`, `ACCOUNT_DISABLED` | Tiếp tục dùng phiên thu hồi/tài khoản khóa | Cao |
| `PROTECTED_ADMIN` | Thao tác vào tài khoản quản trị được bảo vệ | Cao |
| `MFA_ASSURANCE_REQUIRED` | Phiên chưa đáp ứng mật khẩu + OTP | Cao |
| `DIRECTORY_ACCESS_CHANGED`, `IDENTITY_LINK_CONFLICT` | Quyền/nguồn danh tính không khớp | Cao |
| `ATTENDANCE_QR_DEVICE_INVALID` | Thiết bị chấm công không hợp lệ | Cao |
| `ATTENDANCE_QR_INVALID` | QR hết hạn/đã dùng/chữ ký không hợp lệ | Trung bình |
| `INVALID_TOKEN`, `FIELD_NOT_ALLOWED`, `RATE_LIMIT`, `ORIGIN_DENIED` | Token/trường/tần suất/nguồn không hợp lệ | Trung bình |
| `IDENTITY_ADMIN_PERMISSION_MISSING` | Dịch vụ IAM thiếu quyền cần thiết | Cao, lỗi cấu hình dịch vụ |
| `IDENTITY_UNAVAILABLE`, `SERVICE_UNAVAILABLE` | Dịch vụ chưa xác minh được/gián đoạn | Trung bình, lỗi dịch vụ |

Một lỗi không tự chứng minh tấn công. QR hết hạn có thể là thao tác chậm; vượt quyền có thể do giao diện gọi sai API; lỗi IAM có thể do cấu hình. Không tăng quyền chỉ để hết cảnh báo và không tự động khóa người dùng vì một lần bị từ chối.

### 3.3. Các thao tác thủ công

Từ thẻ cảnh báo → **Xử lý thủ công**, hoặc hồ sơ sự cố SQLite đang mở → **Xử lý sự cố thủ công**:

1. Xem tài khoản, số lần và bằng chứng nguồn. Có thể mở hồ sơ sự cố đầy đủ.
2. Chọn tiếp nhận điều tra, thu hồi toàn bộ phiên, khóa tài khoản hoặc yêu cầu MFA.
3. Nhập lý do 10–300 ký tự; không nhập credential.
4. Đọc và tích xác nhận điều khoản `ZT-RESP-1`.
5. Gửi thao tác, ghi lại mã hành động và kết quả.

Các biện pháp trên tài khoản chỉ khả dụng khi đối tượng hợp lệ, có bằng chứng, không phải bản thân/admin và không đang bị quy trình vòng đời giữ chặn. Tài khoản LDAP không có nút yêu cầu MFA trong luồng này; chính sách nguồn tiếp tục được giữ.

Backend kiểm tra lại điều khoản, phiên bản sự cố, đúng chủ thể, bằng chứng và quyền trước khi ghi. Hành động được gắn vào sự cố trong cùng giao dịch tạo yêu cầu; không có tình trạng giao diện báo đã liên kết trong khi chỉ gửi một thao tác rời rạc. Nếu sự cố thay đổi giữa lúc mở form và gửi, trả `409 INCIDENT_CONFLICT`: đóng/mở lại và đọc bằng chứng mới, không gửi lặp mù quáng.

| Kết quả | Cách xử lý |
|---|---|
| Thành công, `ALLOW` | Đã áp dụng; vẫn cần kiểm chứng tác động trước khi đóng sự cố |
| `202 PARTIAL` | Giữ biện pháp chặn cục bộ; xem Lịch sử xử lý, đối chiếu Keycloak rồi thực hiện bước tiếp theo |
| Mất mạng/5xx sau khi bấm | Kết quả có thể chưa rõ; xem hồ sơ/lịch sử trước khi thao tác lại |
| Sự cố đã đóng | Mở lại điều tra có lý do trước khi dùng luồng ứng phó |
| Chủ thể anonymous/không có hồ sơ | Điều tra nguồn, không khóa tài khoản theo suy đoán từ username hoặc IP |

Điều khoản nghiệp vụ: đối chiếu bằng chứng; đúng thẩm quyền; có lý do; hiểu tác động; kiểm chứng độc lập trước khi đóng. Đây là quy tắc vận hành của hệ thống, không phải văn bản pháp lý.

## 4. Kịch bản trình diễn chính: nhân viên vượt quyền → admin nhận cảnh báo

### Bước 1 — Mở phía admin

1. Profile A đăng nhập admin tại local, hoàn tất OTP.
2. Mở Tổng quan hoặc Security, giữ cửa sổ ở foreground.
3. Xác nhận có nhãn “Giám sát · … cảnh báo đang mở”, không có cảnh báo mất kết nối.
4. Ghi thời điểm bắt đầu và chụp toàn cảnh admin trước thao tác.

### Bước 2 — Tạo yêu cầu bị từ chối ở phía nhân viên

Profile B đăng nhập bằng nhân viên dành cho nghiệm thu, rồi mở `http://localhost:15175/#/work/users` hoặc `http://localhost:15175/#/security/overview`. Bản mới sẽ hiển thị từ chối và tự gửi một phép kiểm tra GET tới Backend cho trang đã biết. Khi Backend trả 403, màn hình hiện mã lỗi và requestId; admin nhận cảnh báo từ chính sự kiện đó. Không cần nhập token hoặc mở Console cho cách này.

Chỉ URL trang đã biết và bị cấm theo vai trò mới sinh phép kiểm tra; gõ URL bất kỳ không tồn tại không tự tạo sự cố. Nếu đang dùng bản giao diện cũ hoặc cần kiểm tra riêng một endpoint, dùng phương án Console bên dưới.

Để chứng minh Backend, dùng đoạn dưới trong DevTools Console của **chính ứng dụng local**. Nó bắt một request API kế tiếp, dùng header trong bộ nhớ cho đúng một phép thử GET cùng origin, khôi phục `fetch` gốc và chỉ in ba trường an toàn. Không in/copy token. Không chạy đoạn này trên website khác.

```javascript
(() => {
  if (location.origin !== 'http://localhost:15175') throw Error('Sai môi trường');
  const endpoint = '/api/admin'; // chỉ thay bằng GET nằm trong allowlist dưới đây
  const allow = ['/api/admin', '/api/manager', '/api/security', '/api/security/live-alerts'];
  if (!allow.includes(endpoint)) throw Error('Ngoài phạm vi phép thử');
  const original = window.fetch;
  let active = true;
  const restore = () => {
    active = false;
    if (window.fetch === hook) window.fetch = original;
    clearTimeout(timer);
  };
  const hook = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : {}));
    const authorization = headers.get('Authorization');
    if (!active || url.origin !== location.origin || !url.pathname.startsWith('/api/') || !authorization)
      return original.call(window, input, init);
    restore();
    const response = await original.call(window, input, init);
    try {
      const check = await original.call(window, endpoint, {
        method: 'GET', headers: {Authorization: authorization}, cache: 'no-store'
      });
      const body = await check.json();
      console.table([{http: check.status, code: body.code || body.status, requestId: body.requestId}]);
    } catch { console.info('Chưa có kết quả phép thử; không suy ra PASS.'); }
    return response;
  };
  const timer = setTimeout(restore, 30000);
  window.fetch = hook;
  console.info('Trong 30 giây, bấm Làm mới hoặc chuyển mục để phát sinh một request API. Không tải lại cả trang.');
})();
```

5. Bấm Làm mới hoặc chuyển giữa hai mục hợp lệ trong ứng dụng để có request API.
6. Kết quả nhân viên gọi `/api/admin`: `403`, `INSUFFICIENT_ROLE`, có `requestId`.
7. Chụp bảng ba trường kết quả, không chụp Request Headers. Đoạn phép thử không làm mất quyền hay sửa hồ sơ, nhưng tạo nhật ký/cảnh báo thật trong môi trường nghiệm thu.
8. Lặp lại một lần nếu cần trình diễn tăng bộ đếm. Không tạo vòng lặp dồn dập trên runtime đang dùng.

### Bước 3 — Quan sát phía admin

1. Trong khoảng một chu kỳ đọc lại cộng độ trễ mạng, xuất hiện thẻ đỏ **Vượt quyền chức năng**.
2. Đối chiếu đúng tài khoản nhân viên, thời gian, số lần. Nếu đã có cảnh báo cùng loại đang mở trong cửa sổ gom 10 phút, bộ đếm tăng thay vì tạo thẻ/sự cố mới.
3. Bấm **Xem bằng chứng** → tìm sự kiện có `requestId` vừa ghi.
4. Xác nhận API trả DENY, không phải chỉ ẩn menu.

### Bước 4 — Tiếp nhận và xử lý

1. Từ thẻ chọn Xử lý thủ công → Tiếp nhận điều tra.
2. Ghi: “Đối chiếu request …; nhân viên gọi tài nguyên quản trị, Backend trả 403. Tiếp nhận để xác minh nhu cầu truy cập.” Không ghi token.
3. Chấp nhận điều khoản và lưu; trạng thái `reviewing`, lịch sử có người xử lý và thời điểm.
4. Nếu kịch bản được phép xử lý tài khoản thử: mở lại form, chọn Thu hồi toàn bộ phiên; ghi lý do và gửi.
5. Kiểm tra mã hành động trong hồ sơ sự cố và lịch sử xử lý. Nếu PARTIAL, dừng kết luận thành công.
6. Phía nhân viên gọi lại API: phiên cũ bị từ chối hoặc yêu cầu đăng nhập lại. Đăng nhập mới có thể tiếp tục nghiệp vụ được cấp; thu hồi phiên **không có nghĩa khóa vĩnh viễn**.
7. Muốn chứng minh khóa, dùng riêng kịch bản Khóa tài khoản trên đối tượng nghiệm thu và xác nhận đăng nhập/API bị từ chối. Khôi phục qua quy trình quản trị có lý do sau khi hoàn tất, không sửa trực tiếp SQLite.

### Bằng chứng tối thiểu của chuỗi này

| Tệp ảnh | Nội dung |
|---|---|
| `S01-01-user-403.png` | HTTP 403, code và requestId phía người dùng |
| `S01-02-admin-red-alert.png` | Thẻ đỏ đúng tài khoản ở góc phải |
| `S01-03-source-evidence.png` | Bằng chứng cùng requestId trong hồ sơ sự cố |
| `S01-04-manual-response.png` | Biện pháp, lý do và điều khoản; không có bí mật |
| `S01-05-action-history.png` | Người xử lý, trạng thái, mã hành động |
| `S01-06-after-response.png` | Tác động kiểm tra lại độc lập |

## 5. Ma trận ca bảo mật và phân quyền

Các ca thay đổi dữ liệu/phiên/tần suất dùng môi trường nghiệm thu tách biệt hoặc test cô lập. Không lấy lỗi trên hệ thống đang hoạt động để làm fixture.

| ID | Vai trò/cách tạo tình huống | Kết quả cần đạt | Bằng chứng |
|---|---|---|---|
| S01 | employee GET `/api/admin` bằng phép thử mục 4 | 403 + cảnh báo cao + liên kết sự kiện | Chuỗi 6 ảnh mục 4 |
| S02 | manager GET `/api/admin` | 403, không được nâng quyền vì là quản lý nhóm | Response + cảnh báo |
| S03 | employee/manager GET `/api/security/live-alerts` | 403, không rò danh sách bảo mật | Response không chứa `items` |
| S04 | auditor đọc feed, thử hành động tài khoản trong fixture | Đọc được; thao tác quản trị bị 403 | Kết quả fixture + ảnh chỉ có nút xem |
| S05 | Nhân viên yêu cầu bảng công userId khác trong fixture | 403 `NOT_OWNER`, không trả bảng công người khác | HTTP + chứng minh dữ liệu giữ nguyên |
| S06 | manager duyệt đơn nhóm khác trong fixture | 403 `CROSS_TEAM`, đơn không đổi | Trạng thái trước/sau + sự kiện |
| S07 | manager tự duyệt đơn của chính mình | 403 `SELF_APPROVAL` | Response + alert |
| S08 | Truy cập không token | 401 `MISSING_TOKEN`; không được coi mọi 401 là tấn công | Response đã lọc |
| S09 | JWT sai chữ ký/issuer/audience/hết hạn trong fixture | 401 trước nghiệp vụ | Log test JWT cô lập |
| S10 | Sửa role trong token nhưng hồ sơ vẫn employee, fixture | Từ chối; không tin role do client tự nhận | Kết quả AUTH/RBAC |
| S11 | Thu hồi phiên, tiếp tục dùng phiên cũ trên tài khoản thử | 401/phiên bị từ chối theo lớp kiểm tra | Hành động + request sau thu hồi |
| S12 | Khóa tài khoản thử, tiếp tục truy cập | Bị chặn; không tạo bảng công mới | Action + trạng thái khóa + request |
| S13 | Phiên thiếu OTP/mức xác thực, fixture | 403 `MFA_ASSURANCE_REQUIRED` | Code + cảnh báo; không hạ policy |
| S14 | Gửi trường ngoài schema vào request fixture | 400 `FIELD_NOT_ALLOWED`, không mass assignment | Trường role/disabled thực tế không đổi |
| S15 | Vượt giới hạn tần suất trong fixture | 429, Retry-After, cảnh báo | Không flood runtime thật |
| S16 | Origin không được phép trong fixture | 403 ở API hoặc gateway; nơi chặn quyết định nơi có log | Phân biệt 403 gateway với cảnh báo Backend |
| S17 | Admin thử xử lý chính mình/admin khác, fixture | `PROTECTED_ADMIN`, không có tác động IAM | Call count = 0 + response |
| S18 | Gửi ứng phó không chấp nhận điều khoản/sai policy | 400 `RESPONSE_TERMS_REQUIRED`, không có action mới | Test mới + dữ liệu trước/sau |
| S19 | Gửi action gắn sự cố của tài khoản khác | 404 `INCIDENT_TARGET_MISMATCH`, không tác động | Test mới |
| S20 | Hai form cùng phiên bản sự cố; form cũ gửi sau | 409 `INCIDENT_CONFLICT`, không chạy action lặp | Hai version + số action |
| S21 | Đã đóng sự cố nhưng gửi ứng phó cũ | Bị chặn; cần mở lại điều tra | `INCIDENT_CLOSED`/conflict |
| S22 | Keycloak lỗi trong fixture khi khóa | 202 PARTIAL, vẫn chặn cục bộ, sự cố không tự đóng | Test mới + action state |
| S23 | Đóng sự cố không kiểm chứng | `VERIFICATION_REQUIRED`/`VERSION_REQUIRED` | Response + trạng thái không đổi |
| S24 | Kết luận cảnh báo nhầm không có căn cứ | `ASSESSMENT_REQUIRED` | Form/response |
| S25 | Thiết bị khác gửi xác nhận QR | Từ chối, không có bản ghi công mới | Test QR + alert nếu Backend phát sinh lỗi tương ứng |
| S26 | QR hết hạn, đã dùng hoặc chữ ký sai | Bị chặn; không ghi công lần hai | Challenge/record count trong fixture, không lưu token |
| S27 | Mất mạng trên tab admin | Thẻ đỏ “Giám sát đang gián đoạn”; không giả số 0 an toàn | DevTools Offline chỉ trên tab thử, sau đó Online |
| S28 | Thao tác admin lỗi API | Thẻ đỏ góc phải chứa code/requestId, không body/header bí mật | Ảnh chỉ định danh lỗi |
| S29 | Ẩn thẻ rồi cùng cảnh báo tăng count | Thẻ xuất hiện lại; hồ sơ/bằng chứng còn nguyên | Ảnh count trước/sau |
| S30 | Nhân viên mở `#/work/users` hoặc `#/security/overview` | UI từ chối, tự gọi GET kiểm tra quyền; Backend 403 → có alert. URL không tồn tại không tạo phép thử giả | Mã lỗi/requestId trên màn hình + Network + thẻ admin |

## 6. Phát hiện bất thường và kiểm toán tập trung

Thực hiện trên bộ sự kiện tổng hợp hoặc môi trường nghiệm thu được cấp. Không tạo brute-force, thay IP giả hoặc spam trên tài khoản đang hoạt động.

1. Mở Security → Audit tập trung, kiểm tra nguồn/sự kiện đã được thu thập và phạm vi thời gian.
2. Mở Python Detection → Cấu hình luật. Chụp phiên bản và giá trị ngưỡng thực tế; không ghi ngưỡng đoán từ tài liệu cũ.
3. Dùng bộ fixture để tạo chuỗi từ chối hoặc mẫu nhân viên truy cập tài nguyên admin; ghi nhãn kịch bản độc lập trước khi xem dự đoán.
4. Admin bấm **Phân tích 200 sự kiện tiếp theo**. Theo dõi Lượt phân tích; chỉ ghi hoàn tất khi lượt chạy có kết quả.
5. Xem kết quả và đối chiếu nguồn. Những luật hiện có như `DENY_BURST`, `CONSECUTIVE_DENY`, `EMPLOYEE_ADMIN_ACCESS`, `REVOKED_TOKEN_REUSE`, `REQUEST_SPIKE` phải được đánh giá với cấu hình/dữ liệu thực tế.
6. Với `NEW_IP_REVIEW` hoặc `OUTSIDE_BUSINESS_HOURS`, đối chiếu VPN, lịch làm việc và múi giờ; đây là tín hiệu điều tra, không tự kết luận tài khoản bị chiếm.
7. Gán nhãn Normal/Anomaly theo kịch bản đã biết; tách tập calibration/evaluation theo giao diện. Không dùng chính nhãn dự đoán làm ground truth.
8. Vào Đánh giá & chỉ số → **Tính và lưu đánh giá**. Lưu sample_count, dataset hash, rule/config version, TP/FP/TN/FN, Precision/Recall/F1/FPR và độ trễ.
9. Nếu mẫu bằng 0 hoặc mẫu không độc lập, ghi “chưa đủ dữ liệu đánh giá”, không ghi 100% hiệu quả bảo mật.

Ảnh cần lấy: cấu hình luật → sự kiện nguồn → kết quả phát hiện → hồ sơ sự cố → confusion matrix. Kết quả Python không thay thế bằng chứng Backend đã chặn API ngay thời điểm truy cập.

## 7. Checklist toàn bộ nhóm chức năng

| Nhóm | Cách trình diễn | Điều kiện đánh giá |
|---|---|---|
| Đăng nhập/OTP | Mở local, nhập tài khoản thử, hoàn tất OTP | Cùng origin; thiếu/sai OTP không vào ứng dụng; không chụp QR secret OTP |
| SSO/đăng xuất | Mở hai cửa sổ cùng profile cho cùng người, đăng xuất một phía | Phiên còn lại bị kiểm tra lại; phân biệt cache UI với quyền API |
| Hồ sơ cá nhân | Xem hồ sơ, phiên, cập nhật trường được cho phép | Chỉ sửa trường hợp lệ; không tự sửa role/team |
| Thiết bị | Đăng ký thiết bị thử, liên kết trình duyệt, thu hồi khóa thử | Đúng owner; khóa đã thu hồi không ký chấm công hợp lệ |
| QR chấm công | Tạo QR, xác nhận bằng khóa, xem bảng công | Một mã dùng một lần; `MANUAL_REVIEW` không coi là đã ghi công |
| Bảng công/CSV | Lọc tháng và xuất dữ liệu cá nhân | Số liệu khớp; không thấy công của người khác |
| Đơn điều chỉnh | Tạo đơn thử, manager đúng nhóm duyệt/từ chối | Có lý do, trạng thái, lịch sử; self/cross-team bị chặn |
| Quản trị nhân viên | Tạo/sửa/ngừng hoạt động nhân viên riêng cho nghiệm thu | Không cấp admin tùy tiện; hồ sơ/lịch sử không bị xóa vật lý |
| Danh bạ LDAP | Xem nguồn, nhóm, mapping, lượt đồng bộ | READ_ONLY/NO_CACHE theo cấu hình hiện hành; UUID/binding đúng |
| Đồng bộ LDAP | Thay đổi tại nguồn thử rồi đồng bộ theo quyền | Kết quả từng user/job; không sửa thuộc tính LDAP trực tiếp qua form local |
| Joiner/Mover/Leaver | Yêu cầu → duyệt → thực thi → đối chiếu | Không xem đề xuất là đã cấp quyền; partial phải xử lý tiếp |
| Quyền bổ sung | Nhân viên gửi yêu cầu, người đúng quyền duyệt | Có phạm vi/hạn dùng; hết hạn/thu hồi không còn truy cập |
| Rà soát quyền | Tạo lượt rà soát, xem phát hiện và khuyến nghị | Khuyến nghị không tự thực thi quyền nếu chưa có bước tương ứng |
| Cảnh báo trực tiếp | Thực hiện S01, S27, S29 | Đúng đối tượng, màu, thời điểm và trạng thái kết nối |
| Điều tra sự cố | Nhận định, bằng chứng, đề xuất, action, verification | Không đóng sự cố bằng ghi chú suông; có version/history |
| Audit/Detection | Thực hiện mục 6 | Phân biệt dữ liệu nguồn, dự đoán, nhãn độc lập và chỉ số |
| Lịch sử xử lý | Đối chiếu thao tác ứng phó với mã action | Người xử lý, thời điểm, target, synced/partial đúng |

## 8. Chạy kiểm thử cô lập từ mã nguồn

Chạy từ `D:\IAM-ZeroTrust`. Các lệnh dưới không cần nạp backend-runtime.env và không dùng tài khoản thật. Không chạy setup/reset/repair --apply để làm kiểm thử đạt.

```powershell
$testOutput = Join-Path (Get-Location) ('.runtime/security-check-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testOutput | Out-Null
$env:IAM_TEST_ROOT = $testOutput
node backend/security-response.test.js
node backend/security.test.js
node backend/incidents.test.js
node backend/operations.test.js
node shared/api-session.test.mjs
node shared/security-notice.test.mjs
node web-unified/src/route-probe.test.mjs
```

- `security-response.test.js`: feed theo vai trò, bằng chứng/counter, điều khoản, gắn đúng chủ thể, stale version, action/history, PARTIAL, bảo vệ admin và điều kiện đóng sự cố. Danh tính/dịch vụ giả lập, SQLite trong bộ nhớ.
- `security.test.js`: JWT, RBAC, owner/team, self-approval, chính sách API và thao tác quản trị trong fixture.
- `incidents.test.js`: bằng chứng điều tra, version/history, đóng/khôi phục sự cố và API sự cố.
- `operations.test.js`: quản trị tài khoản, phiên, quyền hiệu lực và đồng bộ nghiệp vụ trong fixture.
- `api-session.test.mjs`: xử lý lỗi phiên và yêu cầu API phía client.
- `security-notice.test.mjs`: thông báo lỗi chỉ mang status/code/requestId, không phát tán dữ liệu nhạy cảm.
- `IAM_TEST_ROOT` là thư mục fixture mới, cần cho ca migration trong incidents; không trỏ vào `.local` hoặc database đang dùng.
- Nếu có Chrome tại đường dẫn chuẩn, `node tests/security-live-browser.cjs` kiểm tra component bằng dữ liệu giả lập và lưu ảnh có nhãn tại `.runtime/security-response-validation`. Không kết nối Keycloak thật.

Với thay đổi giao diện, build tách biệt trước:

```powershell
$env:ZT_COPY_DEV_LOCAL_LOGIN='true'
npm --prefix web-unified run build -- --outDir ../.runtime/security-response-build
```

Build thành công không có nghĩa cảnh báo trên trình duyệt đã nghiệm thu. Khi triển khai bản mới, cần cập nhật cả Backend và giao diện; nếu chỉ cập nhật frontend, endpoint feed cũ sẽ chưa tồn tại. Thực hiện kiểm tra runtime và trình diễn có kiểm soát sau đó.

## 9. Mẫu ghi kết quả và tiêu chí kết thúc

Sao chép mẫu này cho từng ca, để `CHƯA CHẠY` trước khi có bằng chứng:

```text
ID ca:
Môi trường / phiên bản build:
Loại: cô lập / tích hợp / minh họa
Tài khoản thử và vai trò (không ghi mật khẩu):
Thời gian bắt đầu / múi giờ:
Tiền điều kiện:
Các bước đã thực hiện:
Kết quả mong đợi:
HTTP status / code / requestId:
Incident ID / action ID (nếu có):
Thời gian cảnh báo xuất hiện / độ trễ quan sát:
Trạng thái dữ liệu trước và sau:
Ảnh / log đã lọc:
Kết quả thực tế: CHƯA CHẠY / PASS / FAIL / BLOCKED
Sai khác và hướng xử lý:
Khôi phục sau ca thử:
Người thực hiện / người đối chiếu:
```

Điều kiện kết thúc phần bảo mật: Backend chặn đúng; không có thay đổi trái phép; có bằng chứng nguồn liên kết; admin nhận thông báo; người không đủ quyền không nhận dữ liệu/không xử lý được; hành động có lịch sử; lỗi đồng bộ được trình bày trung thực; đóng sự cố có verification độc lập. Không dùng “không thấy lỗi” hoặc “nút bị ẩn” làm tiêu chí PASS duy nhất.

## 10. Các giới hạn và hướng nâng cấp tiếp

- Cảnh báo hiện cập nhật gần thời gian thực bằng polling, không bảo đảm giao tức thời khi tab bị treo/nền hoặc mạng gián đoạn.
- Chưa có hợp nhất mọi incident PostgreSQL/Python vào một luồng thông báo có cursor/ack bền vững; khi tải lớn phải đối chiếu danh sách đầy đủ.
- Gateway chặn trước Backend có thể không tạo alert SQLite. Không quy mọi lỗi HTTP về cùng một nguồn log.
- Chưa triển khai trong lượt này: khóa IP/firewall tự động, gửi email/SMS, chống gian lận sinh trắc học hoặc mở rộng quyền toàn hệ thống cho manager.
- Nâng cấp đề xuất: event stream có cursor và phát lại, phân công người xử lý/SLA, phê duyệt hai người cho biện pháp rủi ro cao, quy trình mở khóa có kiểm chứng. Chỉ ghi các hạng mục này là đề xuất cho tới khi có mã và nghiệm thu.


## 11. Kết quả xác minh ngày 03/12/2026

| Hạng mục | Kết quả | Phạm vi |
|---|---|---|
| API ứng phó và feed | 8/8 PASS | SQLite bộ nhớ, IAM giả lập |
| JWT/RBAC | 52/52 PASS | Cô lập |
| Điều tra sự cố | 33/33 PASS | Fixture riêng |
| Thao tác quản trị | 36/36 PASS | Cô lập |
| Phiên API và thông báo an toàn | 4/4 PASS | Không dùng phiên thật |
| Phép kiểm tra quyền theo route | 2/2 PASS | Ánh xạ GET chỉ đọc |
| Chrome: cảnh báo đỏ, điều khoản, đếm lặp, mất mạng, auditor, mobile, employee | PASS | Component thật, API giả lập |
| Build giao diện | PASS | .runtime/security-response-build; cảnh báo kích thước bundle |
| OTP và thao tác tài khoản Keycloak thật | CHƯA CHẠY | Không dùng tài khoản vận hành làm fixture |

Tổng **135/135 ca cô lập đạt**. Log lần cuối:
`.runtime/security-response-final-c0fff74d7a594d7e972cf2115dbb4265/summary.json`.

Ảnh minh họa có nhãn giả lập:

- [Cảnh báo đỏ](../.runtime/security-response-validation/admin-red-synthetic.png).
- [Điều khoản và xử lý thủ công](../.runtime/security-response-validation/manual-response-synthetic.png).
- [Auditor trên màn hình nhỏ](../.runtime/security-response-validation/auditor-mobile-synthetic.png).

Bản sửa hoàn thành ở mã nguồn và build riêng, chưa triển khai runtime.
Lần kiểm tra cuối không thấy listener 15175/13001. Không reset dữ liệu hoặc đổi tài khoản,
quyền, MFA thật. Sau triển khai cần thực hiện các ca tích hợp và ghi kết quả thực tế;
không chuyển CHƯA CHẠY sang PASS dựa vào fixture.

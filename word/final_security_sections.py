"""Extended security analysis and reproducible evidence for the final report."""
import json,shutil,hashlib
from pathlib import Path

def security(g):
 h,p,paras,table,fig,diagram=[g[k] for k in ['h','p','paras','table','fig','diagram']]
 h('5.8. Phân tích tài sản và ranh giới tin cậy theo STRIDE')
 paras('''Tài sản ưu tiên bảo vệ gồm danh tính và quyền hiệu lực, phiên truy cập, khóa ký chấm công, bản ghi công, quyết định phê duyệt và bằng chứng điều tra. Thiệt hại không chỉ là mất dữ liệu: quyền còn tồn tại sau nghỉ việc, thu hồi nhầm người hoặc ghi công trái phép cũng làm mất tính đúng đắn của nghiệp vụ.

Phân tích dưới đây dùng sáu nhóm đe dọa STRIDE như một cách tổ chức câu hỏi thiết kế. Đây là phân tích của nhóm đối với kiến trúc thực tế, không phải kết quả công cụ quét hay chứng nhận tuân thủ. Client, payload QR và dữ liệu từ dịch vụ phụ thuộc đều phải được xác minh trước khi trở thành căn cứ quyết định.''')
 table('Phân tích đe dọa theo tài sản và ranh giới',['Nhóm','Điểm có thể bị khai thác','Kiểm soát và phép thử'],[
 ['Giả mạo','JWT giả; sửa role; dùng App ID của người khác','JWT verifier; registry; khóa thiết bị. AUTH/SSO và QR tests.'],
 ['Sửa đổi','Đổi userId; sửa action QR; thay event','Owner/team; chữ ký payload; hash chain. IDOR và audit tampering.'],
 ['Chối bỏ','Thao tác không có actor/request ID; xóa lịch sử','Audit trong transaction; action/history; checkpoint ngoài máy còn cần cấu hình.'],
 ['Lộ thông tin','Log lưu bearer/cookie/body; API trả dữ liệu khác nhóm','Ca sentinel ở api-policy; giới hạn scope và truy vấn.'],
 ['Từ chối dịch vụ','Payload lớn; gửi dồn; IAM ngừng phản hồi','413/429; fail-closed/503. Chưa đo tải phân tán hay DDoS.'],
 ['Leo thang đặc quyền','Tự duyệt; grant sai phạm vi; dùng nhiệm vụ hết hạn','SoD, scope, expiry, OTP gần đây; kiểm thử độc lập.']])
 p('Ranh giới mạng không thay thế ranh giới quyền: một client cùng LAN vẫn bị coi là chưa được tin cậy. Với tác động ra Keycloak/LDAP, backend không giả định response thiếu hoặc timeout là thành công; trạng thái partial/hold giữ cho người vận hành biết việc nào chưa xác nhận.')
 h('5.9. Đối chiếu với nhóm rủi ro API và yêu cầu xác minh')
 p('OWASP API Security Top 10 2023 phân biệt lỗi quyền theo đối tượng, xác thực, thuộc tính và chức năng API. Nhóm sử dụng các nhóm này để tổ chức kiểm thử, không tuyên bố đã đạt chứng nhận OWASP [13]. ASVS cung cấp khung yêu cầu xác minh; báo cáo chưa đánh giá đầy đủ một cấp ASVS, vì chưa có ma trận mọi yêu cầu và kiểm thử độc lập [14].')
 table('Đối chiếu rủi ro API với triển khai',['Nhóm OWASP 2023','Điểm đối chiếu trong hệ thống','Trạng thái bằng chứng'],[
 ['API1 – quyền đối tượng','Đổi userId đọc bảng công; duyệt khác nhóm','Có test âm IDOR; không khẳng định mọi đối tượng đều được kiểm hết.'],
 ['API2 – xác thực','Sai JWT, issuer/audience; phiên đã kết thúc','Có verifier thật với khóa thử; IAM giả lập.'],
 ['API3 – thuộc tính','Không lấy body/role token để ghi đè quyền registry','Có ca role forged; cần tiếp tục rà mọi trường ghi.'],
 ['API4 – tài nguyên','Payload 16 KiB; rate limit theo người dùng','Có 413/429; chưa benchmark tải lớn.'],
 ['API5 – quyền chức năng','Gọi trực tiếp endpoint admin/auditor/employee','Có vòng lặp kiểm guard và method trong api-policy.'],
 ['API6 – luồng nhạy cảm','QR một lần; chống lặp; tách phê duyệt','Có fixture; không bảo đảm chống chuyển tiếp QR.'],
 ['API7/8 – SSRF/cấu hình','Nguồn IAM/gateway, origin và TLS','Có origin tests; chưa có kiểm thử SSRF đầy đủ.'],
 ['API9/10 – kiểm kê/nguồn ngoài','API inventory; account authority và lỗi LDAP','Có kiểm kê runtime/test lỗi; tiếp tục theo dõi schema/source thay đổi.']])
 h('5.10. Kịch bản tấn công có kiểm soát và chuỗi phòng vệ')
 chain=diagram('security-chain.png','TỪ YÊU CẦU SAI QUYỀN ĐẾN KIỂM CHỨNG ỨNG PHÓ',[
 ('1. Nhân viên gọi trực tiếp chức năng quản trị','Bỏ qua UI để kiểm API; danh tính và database đều là fixture.'),
 ('2. Backend từ chối và ghi event DENY','Không thay đổi dữ liệu; không lưu bearer/cookie/body bí mật.'),
 ('3. Quy tắc phát hiện tạo cảnh báo gắn evidence','Request ID, actor, thời điểm và nguồn giúp đối chiếu.'),
 ('4. Admin kiểm lý do, điều khoản, đối tượng và version','Auditor không được phản ứng như admin; chống thao tác nhầm đối tượng.'),
 ('5. Thực hiện, đọc lại action và kiểm chứng','Partial không được coi là hoàn tất; đóng cần đủ điều kiện.')])
 fig(chain,'Chuỗi kiểm soát trong kịch bản vượt quyền','Sơ đồ từ backend/security-response.test.js và api-policy.test.js; không phải ảnh một cuộc tấn công thực tế.',height=13)
 paras('''Mục đích kịch bản không phải chứng minh mọi lượt 403 đều là tấn công. Điểm cần kiểm tra là hệ thống từ chối đúng, không có tác dụng phụ, ghi đủ bằng chứng và cho admin thao tác có trách nhiệm. Một cảnh báo đỏ đơn lẻ không có event nguồn chưa đủ để kết luận cơ chế phát hiện đúng.

Tình huống nguồn IAM ngừng hoạt động đặc biệt quan trọng: hành động thu hồi cục bộ có thể đã có hiệu lực nhưng thu hồi phiên từ xa chưa xác nhận. Hệ thống phải giữ containment cần thiết, báo partial và ngăn thao tác lặp mù quáng; không gỡ biện pháp cục bộ chỉ để giao diện trở lại màu xanh.''')
 h('5.11. An ninh ứng dụng, đầu vào và bằng chứng phủ định')
 paras('''Ca INJ-01 gửi chuỗi có hình thức SQL/XSS vào lý do điều chỉnh công, kiểm tra dữ liệu vẫn được lưu nguyên dạng và bảng staff không mất. Kết quả chứng minh chuỗi đầu vào đó không trở thành câu lệnh SQL trong đường xử lý được thử. Nó không chứng minh đã loại bỏ stored XSS trên toàn bộ màn hình; cần kiểm render, context escaping và các điểm HTML nguy hiểm riêng.

Các ca malformed JSON, giới hạn payload và rate limit xác minh lỗi 400/413/429. Chúng không thay thế kiểm thử gây tải, memory exhaustion hoặc phân tích hạ tầng chống DDoS. Khi trình bày kết quả an ninh mạng, phạm vi của assertion cần được giữ nguyên, không nâng từ “một payload bị chặn” thành “không có lỗ hổng”.

Kiểm thử api-policy chèn một sentinel giả lập vào query, cookie, bearer và body, sau đó đối chiếu event không chứa sentinel và mọi event từ chối đều mang quyết định DENY. Đây là phép thử cụ thể cho giảm lộ dữ liệu trong audit; vẫn cần kiểm các kênh log khác của reverse proxy, container và công cụ vận hành.''')
 h('5.12. Quy trình ứng phó và ưu tiên điều tra')
 table('Runbook ứng phó theo tình huống',['Tình huống','Hành động ban đầu','Điều kiện kết thúc'],[
 ['Nhiều lần sai quyền','Kiểm cùng actor/request và role hiện tại; đánh giá thao tác nhầm','Có nguyên nhân/bằng chứng; quyền đúng; probe sau xử lý phù hợp.'],
 ['Nghi lộ phiên','Thu hồi đúng phiên/tài khoản theo chính sách; giữ action ID','Token cũ bị từ chối theo kiểm tra phiên; không chỉ dựa toast.'],
 ['Nghi lạm dụng thiết bị','Thu hồi khóa/phiên; xác minh người sở hữu; không đụng thiết bị khác','Khóa cũ không ký được; đăng ký lại theo luồng chính thức.'],
 ['LDAP outage','Giữ nguồn/status; không suy ra danh sách rỗng','Nguồn phục hồi, job và mapping được đối soát.'],
 ['Nhật ký sai toàn vẹn','Bảo toàn bản sao, giới hạn ghi, đối chiếu checkpoint độc lập','Xác định phạm vi ảnh hưởng; không tự viết lại chuỗi để xóa lỗi.'],
 ['Sai quyền sau nghỉ việc','Kiểm workflow/hold, Keycloak, grants, khóa thiết bị','Các nguồn nhất quán và có bằng chứng thu hồi.']])
 p('Mức ưu tiên cần dựa trên tác động và độ tin cậy của bằng chứng. Báo cáo không gán CVSS cho lỗi chưa xác minh và không đặt SLA giả định như cam kết đang vận hành. Đề xuất ưu tiên cao cho dấu hiệu giả mạo token được chấp nhận, chấm công sai chủ thể hoặc quyền vẫn hiệu lực sau thu hồi; các tình huống này cần kiểm chứng ngay trong môi trường được phép.')

def results(g):
 h,p,paras,table,fig,diagram,code=[g[k] for k in ['h','p','paras','table','fig','diagram','code']]
 root=g['PROJECT'];e=root/'word/minh_chung/tong_ket/an_ninh_20261215'
 data=json.loads((e/'results.json').read_text(encoding='utf-8'))
 suites=data['suites'];total=sum(s['counts']['tests'] for s in suites)
 assert all(s['exit']==0 and s['counts']['fail']==0 for s in suites)
 h('6.11. Kiểm thử tăng cường an ninh mạng ngày 15/12/2026')
 p(f'Đợt bổ sung chạy lại {len(suites)} tệp kiểm thử độc lập: {total}/{total} ca Node đạt, 0 lỗi, 0 bỏ qua. Đây là lượt mới ngày 15/12/2026, không cộng với 115/43/122 ca của các mốc trước. Một ca Node có thể chứa nhiều tổ hợp method/role; số ca không phải số lỗ hổng hoặc tỷ lệ bao phủ bảo mật.')
 table('Kết quả mới theo từng tệp',['Tệp kiểm thử','Đạt / tổng','Phạm vi'],[[s['file'],f"{s['counts']['pass']}/{s['counts']['tests']}",'Cô lập; nguồn và tên ca trong results.json'] for s in suites])
 pic=diagram('security-results.png','KẾT QUẢ THỰC THI KIỂM THỬ – 15/12/2026',[
  (f'{total}/{total} CA ĐẠT – 16 TỆP NODE','Dữ liệu lấy trực tiếp từ kết quả TAP đã phân tích, không nhập số thủ công.'),
  ('JWT, API, RBAC/IDOR, phiên và nguồn danh tính','Khóa thử và fixture; không đăng nhập tài khoản vận hành.'),
  ('QR, thiết bị, SoD, audit, rollback và migration','Kiểm cả chấp nhận đúng lẫn từ chối và không phát sinh tác dụng phụ.'),
  ('Không phải nghiệm thu iPhone/LDAP/SSO thật','Mọi kết quả được giới hạn theo điều kiện của từng suite.')])
 fig(pic,'Tổng hợp kết quả kiểm thử an ninh ngày 15/12','Hình dựng từ results.json của lượt chạy thật trong fixture; không phải ảnh terminal hay bằng chứng môi trường vận hành.',height=11)
 h('6.12. Đặc tả kịch bản kiểm thử có thể tái lập')
 p('Điều kiện chung: chạy từ thư mục dự án, dependencies đã cài; mỗi suite tự tạo SQLite bộ nhớ hoặc thư mục tạm và danh tính tổng hợp. Không truyền IAM_BACKEND_ENV vận hành làm fixture. Sau kiểm thử đóng HTTP server, dọn tài nguyên thử; không tác động database Copy-Dev. Kết quả thực tế dưới đây đã được ghi PASS trong lượt 15/12.')
 cases=[
 ('AT-01','Giả mạo token','backend/security.test.js','AUTH-03: wrong signature is 401','Tạo JWT ký bằng khóa thử; thay một ký tự chữ ký; gọi GET /api/profile.','HTTP 401; không chấp nhận danh tính giả.','Thực thi thật verify trong fixture; không dùng token đang vận hành.'),
 ('AT-02','Leo thang role từ token','backend/security.test.js','AUTH-11: token role cannot overwrite employee registry','Giữ subject employee nhưng thêm role admin vào claims đã ký bằng khóa fixture; gọi /api/admin.','HTTP 403; quyền registry không bị claims thay thế.','Không khẳng định mọi mô hình token đều đã phủ.'),
 ('AT-03','IDOR bảng công','backend/security.test.js','IDOR-01: employee cannot read another employee attendance','Employee e1 gửi userId=e2 khi đọc bảng công.','HTTP 403; không trả công của người khác.','Kiểm truy cập ngang bằng ID, không chỉ bằng menu.'),
 ('AT-04','Duyệt ngoài nhóm','backend/security.test.js','IDOR-03: cross-team approval denied without modifying request','Tạo đơn cho e2; manager nhóm khác PATCH quyết định approved.','HTTP 403; trạng thái đơn vẫn pending.','Kiểm đồng thời quyết định và dữ liệu không đổi.'),
 ('AT-05','Tự duyệt','backend/security.test.js','IDOR-05: manager cannot approve own request','Manager tạo đơn của mình rồi duyệt chính đơn đó.','SELF_APPROVAL; không tự trao kết quả nghiệp vụ.','Phân biệt role được duyệt và đối tượng được duyệt.'),
 ('AT-06','Đầu vào SQL/XSS','backend/security.test.js','INJ-01: SQL/XSS text stays literal data','Gửi chuỗi SQL/XSS vào reason; đọc lại reason và đếm staff.','Chuỗi giữ nguyên; staff vẫn đủ; không thực thi SQL qua đường đó.','Không phải kiểm thử stored XSS toàn bộ UI.'),
 ('AT-07','Giới hạn tài nguyên','backend/security.test.js','INPUT-02: payload over 16 KiB returns 413','Gửi reason 20.000 ký tự qua API có giới hạn body.','HTTP 413.','Không phải stress test hoặc DDoS test.'),
 ('AT-08','Giới hạn tần suất','backend/security.test.js','RATE-01: per-user rate limit returns 429','Fixture đặt rateLimit=2; gọi profile ba lần bằng cùng người.','Lần thứ ba trả 429.','Giá trị 2 là cấu hình fixture, không phải cấu hình vận hành.'),
 ('AT-09','Audit lỗi khi ghi công','backend/security.test.js','AUDIT-01: failed audit rolls back attendance mutation','Giả lập store.event lỗi disk full rồi gọi check-in.','503; bảng attendance không có bản ghi mới.','Lỗi được chèn trong fixture, không làm đầy ổ đĩa thật.'),
 ('AT-10','Phiên bị thu hồi','backend/sso.test.js','SSO: ended Keycloak session rejects still-valid JWT','JWT vẫn hợp lệ nhưng checkSession trả false.','SSO_SESSION_ENDED; token còn hạn không đủ.','Keycloak session là giả lập; không phải logout E2E thật.'),
 ('AT-11','IAM mất kết nối','backend/sso.test.js','SSO: Keycloak outage fails closed with 503','checkSession ném lỗi offline rồi gọi profile.','HTTP 503; không tự cho phép truy cập.','Không tắt container đang vận hành.'),
 ('AT-12','Origin giả gần giống','backend/sso.test.js','CORS: lookalike origin denied','Gửi Origin localhost:5174.evil.test vào API fixture.','ORIGIN_DENIED.','CORS không thay thế JWT, không phải firewall.'),
 ('AT-13','Log không lộ sentinel','backend/api-policy.test.js','denied requests never audit success or retain body, query, bearer or cookie secrets','Gửi sentinel giả trong query/body/bearer/cookie; đọc events sau 401.','Mọi event DENY; không chứa sentinel.','Chỉ kết luận kênh audit trong test; không suy toàn bộ hạ tầng.'),
 ('AT-14','Đóng task chưa xong','backend/governance-control.test.js','review tasks require completed findings; reminders deduplicate; stale versions rejected','Tạo review chưa kết luận; đóng task; hoàn tất finding rồi đóng; gửi version cũ.','REVIEW_INCOMPLETE trước; đóng được sau; version cũ TASK_CONFLICT.','Một ca có nhiều assertion tuần tự.'),
 ('AT-15','SoD và chống lặp','backend/governance-control.test.js','conflicting duties cannot be approved and mutation receipts reject duplicates','Tạo mandate personnel+access; gửi lại cùng key; admin khác duyệt.','Một mandate; MUTATION_ALREADY_RECEIVED; CONFLICTING_DUTIES.','Không chạy trên admin thật.'),
 ('AT-16','Phát hiện sửa event','backend/governance-control.test.js','audit chain detects event tampering','Tạo event trong DB fixture; sửa reason rồi verify.','AUDIT_INTEGRITY_MISMATCH.','Chưa chứng minh chống người sửa đồng thời event và toàn bộ chuỗi.')]
 lookup={s['file']:{c['name']:c['status'] for c in s['cases']} for s in suites}
 for ident,title,file,name,steps,expect,limit in cases:
  assert lookup[file].get(name)=='ok',(file,name)
  h(ident+'. '+title,3)
  p('Mục tiêu và cách thực hiện: '+steps)
  p('Kết quả mong đợi và thực tế: '+expect+' Kết quả chạy: PASS.')
  p('Nguồn đối chiếu: '+file+' — '+name+'. Giới hạn: '+limit,size=11)
 h('6.13. Minh chứng giao diện chạy lại và cách tái lập')
 b=json.loads((e/'browser-results.json').read_text(encoding='utf-8'))
 table('Browser suites chạy lại ngày 15/12',['Bộ','Kết quả','Nội dung'],[[x['file'],x['result'],x['scope']] for x in b])
 for name,title in [('manual-response.png','Hộp thoại điều khoản và thao tác ứng phó'),('control-mobile.png','Điều hành bảo mật tại viewport mobile')]:
  fig(e/name,title,'Ảnh mới từ browser suite cô lập ngày 15/12/2026; API/danh tính giả lập. Ảnh không chứng minh thao tác nguồn thật đã hoàn tất.',width=8 if 'mobile' in name else 16,height=14)
 code('python word/collect_final_security.py\nnode tests/security-live-browser.cjs\nnode tests/camera-browser.cjs\nnode tests/control-center-browser.cjs')
 p('Bộ kết quả công khai gồm results.json, test-evidence.txt và browser-results.json tại word/minh_chung/tong_ket/an_ninh_20261215. Mỗi suite có lệnh, counts, tên ca, exit code và SHA-256 mã kiểm thử. Log thô giữ ở .runtime và không đưa lên GitHub. SHA-256 xác định bản tệp, không thay thế chữ ký xác nhận độc lập của người kiểm thử.')
 h('6.14. Đánh giá mức hoàn thiện chức năng')
 table('Kết luận chức năng theo mức bằng chứng',['Chức năng','Đã kiểm chứng trong đợt mới','Còn cần kiểm chứng'],[
 ['Đăng nhập/phân quyền','Verifier, RBAC, IDOR, role guards, method inventory','SSO/OTP thực và thời lượng phiên trên thiết bị'],
 ['Danh tính LDAP','Mapping và tình huống lỗi nguồn qua fixture','Đổi nhóm/khóa/mất nguồn federation thật'],
 ['QR/thiết bị','Chữ ký, hạn, primary, liên kết, nhiều ca','Camera iPhone và hai máy thật'],
 ['Ứng phó','Evidence, điều khoản, quyền, partial, cảnh báo UI','Hành động ngoài hệ thống và probe vận hành'],
 ['Quản trị/vòng đời','SoD, scope, hạn, version, review/task','Nghiệm thu operator LDAP và quy trình tổ chức'],
 ['Nhật ký/dữ liệu','Không lộ sentinel, rollback, chain, migration','Checkpoint độc lập, restore toàn hệ thống'],
 ['Giao diện','Cảnh báo, camera lifecycle, control mobile','Khả dụng với người dùng thật và hỗ trợ thiết bị rộng']])
 p('Không phát hiện ca thất bại trong đợt mới; điều đó không đồng nghĩa hệ thống không còn lỗ hổng. Phạm vi đạt là những assertion đã chạy trên mã nguồn hiện tại. Các hạng mục chưa nghiệm thu được giữ nguyên trong danh sách giới hạn và kế hoạch phát triển, không chuyển thành đạt chỉ để hoàn thiện hình thức báo cáo.')

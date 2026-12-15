"""Báo cáo kết thúc đồ án: nội dung biên soạn từ source và bằng chứng có nguồn.
Không đọc credential/runtime secrets; không tác động dịch vụ hoặc database.
"""
from pathlib import Path
from datetime import datetime
import json, hashlib, shutil, re
from docx import Document
from docx.shared import Cm, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.section import WD_SECTION
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from PIL import Image, ImageDraw, ImageFont
from final_security_sections import security as extended_security, results as extended_results

ROOT=Path(__file__).resolve().parent
PROJECT=ROOT.parent
ASSETS=ROOT/'final_assets'
EVIDENCE=ROOT/'minh_chung/tong_ket'
EVIDENCE.mkdir(parents=True,exist_ok=True)
old_manifest_path=EVIDENCE/'evidence-manifest.json'
old_evidence=json.loads(old_manifest_path.read_text(encoding='utf-8')).get('figures',[]) if old_manifest_path.exists() else []
OUT=ROOT/'BaoCaoDoAnCuoiKy_LeMinhNhat_NguyenMinhTuan.docx'
doc=Document()
normal=doc.styles['Normal'];normal.font.name='Times New Roman';normal.font.size=Pt(13)
normal.paragraph_format.line_spacing=1.3
normal.paragraph_format.space_after=Pt(6)
normal.paragraph_format.widow_control=True
for name,size in [('Title',20),('Heading 1',16),('Heading 2',14),('Heading 3',13)]:
 s=doc.styles[name];s.font.name='Times New Roman';s.font.size=Pt(size);s.font.color.rgb=RGBColor.from_string('172F4D');s.font.bold=True
 s.paragraph_format.keep_with_next=True
for s in doc.sections:
 s.page_width=Cm(21);s.page_height=Cm(29.7)
 s.left_margin=Cm(3);s.right_margin=Cm(2);s.top_margin=Cm(2.5);s.bottom_margin=Cm(2.5)
 s.header_distance=Cm(1.2);s.footer_distance=Cm(1.2)
doc.core_properties.title='Xây dựng hệ thống IAM dựa trên Keycloak theo định hướng Zero Trust'
doc.core_properties.author='Lê Minh Nhật; Nguyễn Minh Tuấn'
doc.core_properties.subject='Báo cáo kết thúc học phần Đồ án chuyên ngành – Khoa CNTT HUTECH'
doc.core_properties.keywords='IAM, Keycloak, Zero Trust, LDAP, QR, RBAC, bảo mật'
figs=[];tables=[];manifest=[]
chapter=0;fig_no=0;table_no=0
def p(text='',bold=False,center=False,size=None):
 x=doc.add_paragraph();x.alignment=WD_ALIGN_PARAGRAPH.CENTER if center else WD_ALIGN_PARAGRAPH.JUSTIFY
 r=x.add_run(text);r.bold=bold
 if size:r.font.size=Pt(size)
 return x
def paras(text):
 for t in text.strip().split('\n\n'):p(t.strip())
def h(text,level=2):return doc.add_heading(text,level)
def page():doc.add_page_break()
def ch(n,title):
 global chapter,fig_no,table_no
 chapter=n;fig_no=table_no=0
 page();h(f'CHƯƠNG {n}. {title.upper()}',1)
def field(par,instr,placeholder=''):
 f=OxmlElement('w:fldSimple');f.set(qn('w:instr'),instr)
 r=OxmlElement('w:r');t=OxmlElement('w:t');t.text=placeholder;r.append(t);f.append(r);par._p.append(f)
def table(title,headers,rows):
 global table_no
 table_no+=1;caption=f'Bảng {chapter}.{table_no}. {title}';tables.append(caption)
 cp=doc.add_paragraph(caption,'Caption');cp.paragraph_format.keep_with_next=True
 t=doc.add_table(rows=1,cols=len(headers));t.style='Table Grid';t.autofit=False
 for c,s in zip(t.rows[0].cells,headers):c.text=str(s)
 repeat=OxmlElement('w:tblHeader');t.rows[0]._tr.get_or_add_trPr().append(repeat)
 for c in t.rows[0].cells:
  shade=OxmlElement('w:shd');shade.set(qn('w:fill'),'E7EEF6');c._tc.get_or_add_tcPr().append(shade)
  for r in c.paragraphs[0].runs:r.bold=True
 for row in rows:
  for c,s in zip(t.add_row().cells,row):c.text=str(s)
 for row in t.rows:
  row._tr.get_or_add_trPr().append(OxmlElement('w:cantSplit'))
  for c in row.cells:
   for para in c.paragraphs:
    para.paragraph_format.space_after=Pt(3);para.paragraph_format.line_spacing=1.05
    for r in para.runs:r.font.size=Pt(11)
 if len(t.rows)>2:
  for c in t.rows[-2].cells:
   for para in c.paragraphs:para.paragraph_format.keep_with_next=True
 p('')
def code(text):
 x=p(text,size=10);x.paragraph_format.line_spacing=1.05
 for r in x.runs:r.font.name='Consolas'
def fig(source,title,scope,width=16,height=14):
 global fig_no
 source=Path(source)
 if not source.is_absolute():source=PROJECT/source
 original_source=source
 if not source.is_file():
  original_name=str(source.relative_to(PROJECT)).replace('\\','/')
  previous=next((item for item in old_evidence if item['source']==original_name),None)
  if previous:source=EVIDENCE/previous['copy']
 assert source.is_file(),original_source
 fig_no+=1;dest=EVIDENCE/f'{chapter:02d}_{fig_no:02d}_{original_source.name}'
 if source.resolve()!=dest.resolve():shutil.copy2(source,dest)
 im=Image.open(dest);w,hh=im.size;cm=min(width,height*w/hh)
 x=doc.add_paragraph();x.alignment=WD_ALIGN_PARAGRAPH.CENTER;x.paragraph_format.keep_with_next=True
 x.add_run().add_picture(str(dest),width=Cm(cm))
 cap=f'Hình {chapter}.{fig_no}. {title}';figs.append(cap)
 cp=doc.add_paragraph(cap,'Caption');cp.alignment=WD_ALIGN_PARAGRAPH.CENTER
 p(scope,size=11)
 manifest.append({'figure':cap,'source':str(original_source.relative_to(PROJECT)).replace('\\','/'),'copy':dest.name,'sha256':hashlib.sha256(dest.read_bytes()).hexdigest(),'scope':scope})
def diagram(name,title,rows):
 im=Image.new('RGB',(1500,160+len(rows)*135),'white');d=ImageDraw.Draw(im)
 ft=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',25);fb=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',30)
 d.text((45,25),title,font=fb,fill='#163653')
 for i,(a,b) in enumerate(rows):
  y=90+i*135;d.rounded_rectangle((45,y,1455,y+105),radius=10,fill='#EDF3F8',outline='#748BA1',width=2)
  d.text((70,y+12),a,font=fb,fill='#163653');d.text((70,y+57),b,font=ft,fill='#263746')
  if i<len(rows)-1:d.text((730,y+103),'↓',font=fb,fill='#345B79')
 path=ASSETS/name;im.save(path);return path

# Bìa ngoài và bìa phụ: không giả mạo con dấu/chữ ký hoặc logo trường.
for cover in range(2):
 if cover:page()
 p('BỘ GIÁO DỤC VÀ ĐÀO TẠO',True,True,14)
 p('TRƯỜNG ĐẠI HỌC CÔNG NGHỆ TP. HỒ CHÍ MINH',True,True,14)
 p('KHOA CÔNG NGHỆ THÔNG TIN',True,True,14)
 p('HUTECH',True,True,30)
 p('ĐỒ ÁN CHUYÊN NGÀNH',True,True,21)
 p('BÁO CÁO TỔNG KẾT HỌC PHẦN',True,True,16)
 p('XÂY DỰNG HỆ THỐNG IAM\nDỰA TRÊN KEYCLOAK\nTHEO ĐỊNH HƯỚNG ZERO TRUST',True,True,19)
 p('Tên ứng dụng: NHỊP WORKSPACE & NHỊP SECURITY',False,True,12)
 p('Ngành: CÔNG NGHỆ THÔNG TIN\nChuyên ngành: AN NINH MẠNG',False,True)
 p('Giảng viên hướng dẫn: Đinh Huỳnh Tuệ Tuệ',True,True)
 p('Sinh viên thực hiện:',True,True)
 p('Lê Minh Nhật – MSSV: 2380601546\nNguyễn Minh Tuấn – MSSV: 2380602459\nLớp: 23DTHB7',False,True)
 p('Học kỳ I – Năm học 2026–2027',False,True)
 p('TP. Hồ Chí Minh, tháng 12 năm 2026',True,True)

sec=doc.add_section(WD_SECTION.NEW_PAGE)
sec.header.is_linked_to_previous=False;sec.footer.is_linked_to_previous=False
hdr=sec.header.paragraphs[0];hdr.text='HUTECH • KHOA CÔNG NGHỆ THÔNG TIN | ĐỒ ÁN CHUYÊN NGÀNH'
for r in hdr.runs:r.font.name='Times New Roman';r.font.size=Pt(9)
foot=sec.footer.paragraphs[0];foot.alignment=WD_ALIGN_PARAGRAPH.CENTER;field(foot,'PAGE')
pn=OxmlElement('w:pgNumType');pn.set(qn('w:fmt'),'lowerRoman');pn.set(qn('w:start'),'1');sec._sectPr.append(pn)
h('LỜI CẢM ƠN',1)
paras('''Nhóm sinh viên xin cảm ơn giảng viên Đinh Huỳnh Tuệ Tuệ và Khoa Công nghệ thông tin, Trường Đại học Công nghệ TP. Hồ Chí Minh đã tạo điều kiện để nhóm thực hiện đồ án chuyên ngành. Quá trình xây dựng hệ thống giúp nhóm kết nối kiến thức về quản trị danh tính, lập trình ứng dụng web, cơ sở dữ liệu và bảo mật vào một bài toán có luồng nghiệp vụ cụ thể.

Trong quá trình thực hiện, nhóm tập trung vào việc chứng minh cơ chế kiểm soát truy cập bằng mã nguồn và kiểm thử, đồng thời tiếp nhận các yêu cầu về trải nghiệm trên điện thoại, quản trị thiết bị và cảnh báo. Những lần phát hiện lỗi đã giúp nhóm hiểu rằng giao diện hoạt động chưa đủ để kết luận hệ thống an toàn; cần kiểm tra trạng thái ở máy chủ và các tác động tới dịch vụ danh tính.

Do giới hạn về thời gian và điều kiện thiết bị, một số nội dung chưa được nghiệm thu đầu-cuối trên phần cứng thật. Nhóm trình bày cụ thể các giới hạn này, mong nhận được góp ý để tiếp tục hoàn thiện sản phẩm và phương pháp đánh giá.''')
p('Nhóm sinh viên thực hiện\nLê Minh Nhật – Nguyễn Minh Tuấn',True,True)
page();h('CAM KẾT VỀ NGUỒN VÀ MINH CHỨNG',1)
paras('''Báo cáo tổng hợp dự án IAM-ZeroTrust tại mốc 14/12/2026. Nội dung triển khai được đối chiếu với mã nguồn, nhật ký dự án, kết quả kiểm thử và ảnh chụp được lưu trong repository. Tài liệu kỹ thuật bên ngoài được ghi nguồn trong danh mục tài liệu tham khảo.

Các ảnh chạy với dữ liệu giả lập được ghi rõ ngay dưới hình. Số liệu của các đợt kiểm thử khác nhau không được cộng thành số ca độc lập khi có phạm vi trùng nhau. Ảnh thiết kế không thay thế ảnh vận hành; phép thử HTTP readiness không được coi là nghiệm thu hoàn chỉnh chấm công, LDAP hoặc SSO.

Báo cáo không công bố mật khẩu, token, cookie, khóa riêng, bản sao database hoặc thông tin định danh thiết bị nguyên bản. Các ví dụ thao tác chỉ phục vụ giải thích nghiệp vụ; không dùng dữ liệu vận hành làm bộ dữ liệu thử phá hủy. Phần nhận xét, điểm và chữ ký của giảng viên để trống cho người có thẩm quyền điền.''')
p('TP. Hồ Chí Minh, ngày …… tháng …… năm 2026',False,True)
p('Lê Minh Nhật                         Nguyễn Minh Tuấn',True,True)
page();h('NHẬN XÉT CỦA GIẢNG VIÊN HƯỚNG DẪN',1)
p('Giảng viên: Đinh Huỳnh Tuệ Tuệ')
p('Đề tài: Xây dựng hệ thống IAM dựa trên Keycloak theo định hướng Zero Trust.')
for label in ['1. Nội dung và phương pháp thực hiện','2. Sản phẩm, kết quả và minh chứng','3. Thái độ và tiến độ thực hiện','4. Đánh giá chung']:
 p(label,True)
 p('...................................................................................................................\n...................................................................................................................')
p('Điểm: ...........................................')
p('Ngày …… tháng …… năm 2026\nGiảng viên hướng dẫn\n(Ký và ghi rõ họ tên)',False,True)
page();h('TÓM TẮT ĐỒ ÁN',1)
paras('''Đồ án xây dựng hệ thống quản lý danh tính và truy cập dựa trên Keycloak theo định hướng Zero Trust, gắn với bài toán chấm công và điều hành bảo mật. Hệ thống gồm Nhịp Workspace cho nghiệp vụ cá nhân và Nhịp Security cho giám sát, quản trị, rà soát quyền và xử lý sự cố. Keycloak đảm nhiệm xác thực; backend kiểm tra quyền hiệu lực, chủ sở hữu, phiên và trạng thái tài khoản trước khi truy cập tài nguyên.

Các nội dung nổi bật gồm đăng nhập cùng địa chỉ qua gateway, LDAP federation có kiểm soát liên kết danh tính, khóa thiết bị chính để ký xác nhận QR, cảnh báo và ứng phó thủ công, quy trình vòng đời có phê duyệt độc lập, nhiệm vụ quản trị giới hạn thời gian, chống gửi lặp và nối chuỗi nhật ký. Giao diện được phân biệt màu giữa Workspace/Security, hỗ trợ sáng/tối và màn hình di động.

Tại mốc chốt, nhóm hồi quy 115/115 và nhóm week5-10 kết hợp governance-control 43/43 đạt trong môi trường cô lập; build production, migration bảo toàn dữ liệu và kiểm tra localhost/HTTPS/health/readiness đạt. Các kết quả này không bao gồm nghiệm thu camera iPhone, chấm công hai thiết bị thật, LDAP/SSO đầy đủ hoặc khôi phục toàn bộ bản sao lưu. Hệ thống là nguyên mẫu phục vụ học tập, chưa phải một giải pháp Zero Trust được chứng nhận hay sẵn sàng vận hành doanh nghiệp.''')
p('Bản bổ sung ngày 15/12/2026: 237/237 ca trên 16 tệp kiểm thử cô lập và 3 bộ browser đạt. Phần an ninh mở rộng gồm phân tích đe dọa, đối chiếu OWASP, 16 kịch bản tái lập và bộ bằng chứng kết quả có hash nguồn. Không cộng số liệu mới với các đợt cũ.')
p('Từ khóa: IAM, Zero Trust, Keycloak, LDAP, RBAC, chấm công QR, điều tra sự cố.',True)
h('ABSTRACT',2)
p('This project implements a Keycloak-based identity and access management prototype with a Zero Trust orientation. It combines a workforce portal with a security administration workspace. Server-side authorization, device-bound QR confirmation, identity lifecycle workflows and evidence-aware incident handling are the core contributions. Isolated regression tests, a production build and local deployment checks were completed. Physical-device attendance, comprehensive live federation tests and full recovery validation remain outside the verified scope.')
page();h('MỤC LỤC',1)
toc=doc.add_paragraph();field(toc,'TOC \\o "1-3" \\h \\z \\u','Mục lục sẽ được cập nhật bằng Microsoft Word.')
page();h('DANH MỤC HÌNH',1)
fig_index=doc.add_paragraph();field(fig_index,'TOC \\h \\z \\t "Caption,1"','Danh mục hình và bảng có số trang được cập nhật bằng Word.')
page();h('DANH MỤC TỪ VIẾT TẮT',1)
table('Thuật ngữ sử dụng',['Từ viết tắt','Giải thích'],[
['IAM','Identity and Access Management – Quản lý danh tính và truy cập'],['ZT','Zero Trust – không tin cậy mặc định dựa trên vị trí mạng'],['OIDC','OpenID Connect – lớp định danh dùng trong đăng nhập'],['PKCE','Proof Key for Code Exchange – ràng buộc luồng đổi authorization code'],['JWT / JWKS','JSON Web Token / bộ khóa công khai xác minh chữ ký'],['RBAC','Role-Based Access Control – phân quyền theo vai trò'],['MFA / OTP','Xác thực đa yếu tố / mật mã dùng một lần'],['LDAP','Lightweight Directory Access Protocol – giao thức truy cập danh bạ'],['JCL','Join–Change–Leave – gia nhập, thay đổi, nghỉ việc'],['TLS / CA','Bảo mật kênh truyền / tổ chức cấp chứng chỉ'],['API / UI','Giao diện lập trình / giao diện người dùng'],['QR','Quick Response – mã hai chiều'],['SLA','Mục tiêu thời gian xử lý theo thỏa thuận'],['SoD','Separation of Duties – tách biệt nhiệm vụ'],['E2E','End-to-end – kiểm thử toàn bộ chuỗi nghiệp vụ']])

sec=doc.add_section(WD_SECTION.NEW_PAGE)
sec.footer.is_linked_to_previous=False;foot=sec.footer.paragraphs[0];foot.alignment=WD_ALIGN_PARAGRAPH.CENTER;field(foot,'PAGE')
pn=OxmlElement('w:pgNumType');pn.set(qn('w:fmt'),'decimal');pn.set(qn('w:start'),'1');sec._sectPr.append(pn)
chapter=1;h('CHƯƠNG 1. TỔNG QUAN ĐỀ TÀI',1)
h('1.1. Bối cảnh và lý do lựa chọn')
paras('''Khi một tổ chức sử dụng nhiều ứng dụng, tài khoản và quyền thường được quản lý rời rạc. Người chuyển nhóm có thể giữ quyền cũ, nhân viên nghỉ việc có thể còn phiên truy cập, còn quản trị viên khó đối chiếu một thao tác bị từ chối với lịch sử xác thực. Đăng nhập thành công vì thế chỉ trả lời một phần của bài toán: hệ thống vẫn phải xác định người đó được làm gì, với dữ liệu của ai và trong hoàn cảnh nào.

Bài toán chấm công tạo ra một tình huống thực hành rõ ràng. Một yêu cầu vào ca phải gắn với tài khoản, trạng thái công việc và thiết bị được phép; việc nhìn thấy QR không tự chứng minh quyền ghi công. Đồng thời, các hành vi sai quyền hoặc sai thiết bị cần trở thành bằng chứng có thể điều tra, thay vì chỉ là thông báo lỗi ở phía người dùng.

Đồ án lựa chọn Keycloak để tập trung xác thực, đồng thời xây dựng lớp nghiệp vụ kiểm tra quyền hiệu lực và giám sát phía máy chủ. Cách tiếp cận này giúp khảo sát cả mặt phòng ngừa, phát hiện và ứng phó trong cùng một hệ thống có thể triển khai tại máy cá nhân.''')
h('1.2. Mục tiêu và câu hỏi nghiên cứu')
table('Mục tiêu và cách đánh giá',['Mục tiêu','Tiêu chí quan sát'],[
['Xác thực tập trung','OIDC/PKCE; backend không tự xử lý mật khẩu nghiệp vụ'],['Phân quyền theo ngữ cảnh','Chặn sai vai trò, sai chủ sở hữu, sai nhóm và quyền hết hạn tại API'],['Quản lý vòng đời','Quy trình có người lập/người duyệt độc lập, lịch sử và trạng thái đồng bộ'],['Chấm công có ràng buộc thiết bị','Khóa chính ký QR còn hạn; không chấp nhận thiết bị phụ hoặc mã dùng lại'],['Phát hiện và ứng phó','Cảnh báo liên kết evidence; admin xử lý có lý do và kiểm chứng'],['Có thể triển khai và kiểm tra','Build được, migration có backup, health/ready và bằng chứng tái lập']])
p('Câu hỏi trọng tâm là: làm thế nào giữ trải nghiệm đăng nhập thuận tiện nhưng vẫn ngăn truy cập vượt quyền; làm thế nào đồng bộ nhiều nguồn danh tính mà không nâng quyền ngoài ý muốn; và làm thế nào phân biệt “đã bấm xử lý” với “đã xác minh xử lý thành công”.')
h('1.3. Phạm vi và đối tượng sử dụng')
paras('''Phạm vi triển khai là môi trường Copy-Dev trên một máy Windows chạy Docker Desktop và các tiến trình Node.js. Máy phụ dùng trình duyệt qua HTTPS trong cùng mạng có thể định tuyến tới máy chính. Chia sẻ Wi-Fi hoặc hotspot là cách cung cấp kết nối, không thay thế xác thực hay xác nhận vị trí.

Các đối tượng gồm nhân viên, quản lý nhóm, quản trị viên và kiểm toán viên. Hệ thống phục vụ quản lý danh tính, chấm công, yêu cầu quyền, rà soát và điều tra; không triển khai tính lương, nhận diện khuôn mặt, xác minh vị trí vật lý chắc chắn hoặc quản trị toàn bộ thiết bị doanh nghiệp. Quyết định bỏ GPS/khoảng cách khỏi QR đã được áp dụng theo yêu cầu sử dụng; tác động bảo mật được nêu tại Chương 5.''')
h('1.4. Phương pháp thực hiện và tổ chức báo cáo')
paras('''Nhóm kết hợp khảo sát yêu cầu, phân tích luồng nghiệp vụ, xây dựng theo mô-đun, kiểm thử cô lập và kiểm tra triển khai. Kết quả được quản lý theo mốc thời gian để tránh lấy ảnh cũ làm bằng chứng cho hành vi mới. Mỗi chức năng được mô tả bởi mục đích, điều kiện thực hiện, luồng thành công, ngoại lệ và nguồn kiểm chứng.

Báo cáo gồm tám chương: tổng quan; cơ sở lý thuyết; phân tích và thiết kế; triển khai chức năng; bảo mật và vận hành; kiểm thử và minh chứng; hướng dẫn sử dụng; đánh giá và kết luận. Các phụ lục cung cấp bản đồ mã nguồn, kịch bản bảo vệ và danh mục bằng chứng để người đọc tra cứu tiếp.''')

ch(2,'Cơ sở lý thuyết và lựa chọn công nghệ')
h('2.1. Quản lý danh tính, xác thực và phân quyền')
paras('''Danh tính biểu diễn chủ thể trong hệ thống, còn xác thực là quá trình kiểm tra chủ thể có kiểm soát thông tin xác thực phù hợp hay không. Phân quyền xác định thao tác được phép trên một tài nguyên. Ba khái niệm này cần tách biệt: tài khoản đăng nhập được không có nghĩa được xem mọi hồ sơ hoặc được duyệt yêu cầu của chính mình.

Trong thiết kế đồ án, Keycloak thực hiện phần xác thực và cấp thông tin danh tính. Backend sử dụng thông tin đó cùng hồ sơ cục bộ, trạng thái nguồn, quyền, phiên và quan hệ nhóm để quyết định. Giao diện điều chỉnh menu nhằm hỗ trợ trải nghiệm; việc ẩn menu không được dùng như biện pháp kiểm soát truy cập duy nhất.''')
h('2.2. Định hướng Zero Trust')
p('NIST SP 800-207 đặt trọng tâm vào bảo vệ tài nguyên và không trao niềm tin mặc định chỉ vì thiết bị ở trong mạng nội bộ. Đồ án vận dụng định hướng này bằng kiểm tra danh tính, tài khoản, phiên và quyền tại nơi API xử lý dữ liệu [1]. Việc sử dụng Keycloak hoặc HTTPS riêng lẻ không đủ để khẳng định một hệ thống đã đạt Zero Trust toàn diện.')
table('Chuyển nguyên tắc thành thiết kế của đồ án',['Nguyên tắc','Cách áp dụng','Giới hạn'],[
['Xác minh rõ ràng','JWT và kiểm tra trạng thái nguồn/phiên','Phụ thuộc độ sẵn sàng IAM và cache có giới hạn'],['Quyền tối thiểu','Role, chủ sở hữu, nhóm, thời hạn, nhiệm vụ admin','Chưa chứng minh mọi endpoint bằng penetration test độc lập'],['Giả định có sự cố','Audit, phát hiện, thu hồi phiên/thiết bị, hold','Chưa có SOC hoặc giám sát quy mô doanh nghiệp'],['Kiểm chứng kết quả','Version, history, evidence, trạng thái partial','Không có transaction phân tán giữa các nguồn']])
h('2.3. OIDC, Authorization Code và PKCE')
p('PKCE ràng buộc lần đổi authorization code với giá trị verifier do client khởi tạo, giảm nguy cơ code bị chặn rồi đổi bởi chủ thể khác [2]. Trong dự án, luồng đăng nhập giữ Authorization Code và PKCE S256. Gateway thay đổi cách trình bày địa chỉ để người dùng thao tác trong cùng origin; không thay OIDC bằng API tự nhận mật khẩu.')
p('Backend không chỉ giải mã JWT mà còn xác minh chữ ký và các thuộc tính được cấu hình như issuer, audience, client và thời hạn. Sau đó, máy chủ tiếp tục kiểm tra quyền nghiệp vụ. Token còn hạn vẫn có thể bị từ chối khi tài khoản đã khóa, phiên bị thu hồi hoặc workflow đang giữ chặn.')
h('2.4. LDAP federation và quyền sở hữu dữ liệu')
p('Keycloak cung cấp cơ chế liên kết với kho LDAP và các chế độ chỉnh sửa, đồng bộ tương ứng [3]. Dự án chọn federation READ_ONLY cho nguồn danh bạ; dữ liệu danh tính từ LDAP không được sửa ngược tùy ý bằng form hồ sơ. Ảnh đại diện và thông tin mở rộng thuộc ứng dụng được lưu riêng. Liên kết cần dựa trên định danh đã xác minh, không ghép chỉ theo tên hiển thị.')
h('2.5. Khóa thiết bị, mã định danh và bằng chứng')
paras('''Mã cài đặt giúp nhận diện một bản cài hoặc hồ sơ trình duyệt, còn chữ ký bằng khóa riêng chứng minh quyền kiểm soát khóa trong luồng xác nhận. Dự án phân biệt hai vai trò đó: App ID được băm để tra cứu và phát hiện trùng; khóa P-256 dùng ký nội dung thử thách. Việc biết App ID không được coi là đủ quyền chấm công.

Đối với Safari/web, phần triển khai sử dụng web_installation chứ không tuyên bố đọc được ANDROID_ID, IDFV, MAC hoặc IMEI từ trình duyệt. Xóa dữ liệu trình duyệt có thể làm mất khóa và cần quy trình liên kết lại. Mã nguồn tích hợp native tồn tại riêng; sự có mặt của mã nguồn iOS không đồng nghĩa có ứng dụng IPA đã được nghiệm thu.''')
h('2.6. Công nghệ và lý do lựa chọn')
table('Các thành phần kỹ thuật',['Thành phần','Vai trò','Lý do sử dụng trong đồ án'],[
['React / Vite','Giao diện thống nhất, build và chia chunk','Tái sử dụng component; tách Workspace/Security'],['Node.js / Express','API nghiệp vụ, JWT, chính sách quyền','Thống nhất JavaScript với frontend; dễ tạo fixture HTTP'],['Keycloak','OIDC, MFA, phiên, federation','Tách xác thực khỏi nghiệp vụ'],['SQLite','Hồ sơ, công, workflow, local audit','Triển khai gọn; transaction cho thao tác liên quan'],['PostgreSQL','Kho Keycloak và kho audit riêng','Lưu trạng thái dịch vụ; tách nhiệm vụ dữ liệu'],['OpenLDAP','Nguồn danh bạ liên kết','Thực hành nguồn danh tính và đồng bộ'],['Python','Operator, kiểm tra, sao lưu, detection','Thuận tiện xử lý vận hành và dữ liệu'],['Docker Compose','Hạ tầng Copy-Dev','Định nghĩa dịch vụ/mạng/volume có thể tái tạo'],['Chrome headless / Node test','UI và kiểm thử cô lập','Bằng chứng tự động, không dùng dữ liệu vận hành']])

ch(3,'Phân tích yêu cầu và thiết kế hệ thống')
h('3.1. Tác nhân và ma trận nghiệp vụ')
table('Phạm vi chức năng theo tác nhân',['Chức năng','Nhân viên','Quản lý','Admin','Auditor'],[
['Hồ sơ, thiết bị, bảng công cá nhân','Bản thân','Bản thân','Bản thân','Theo scope cá nhân'],['Nhóm và điều chỉnh công','Gửi yêu cầu','Đúng nhóm','Theo phạm vi','Không duyệt'],['Yêu cầu/cấp quyền','Yêu cầu','Duyệt theo phạm vi','Theo chính sách','Đọc/khuyến nghị'],['Security, audit, điều tra','Không','Không','Đọc và xử lý','Đọc'],['Nhãn Detection / review','Không','Không','Có','Có theo endpoint'],['LDAP và nhân viên','Không','Không','Có kiểm soát','Đọc theo API'],['Vòng đời danh tính','Không','Không','Lập/duyệt độc lập','Chỉ xem'],['Nhiệm vụ quản trị','Không','Không','Theo phạm vi, OTP và hạn','Không cấp']])
p('Auditor không được gọi là “chỉ đọc hoàn toàn”: một số API hiện hành cho phép gán nhãn Detection và tạo snapshot/khuyến nghị rà soát. Tuy nhiên, auditor không được dùng quyền này để thực hiện thu hồi quyền thật hoặc ghi điều tra sự cố như admin. Ma trận trên là diễn giải từ hợp đồng hiện hành [4]; handler máy chủ quyết định cuối cùng.')
h('3.2. Yêu cầu chức năng và phi chức năng')
table('Danh sách yêu cầu có mã truy vết',['Mã','Yêu cầu','Điểm kiểm chứng'],[
['FR01','Đăng nhập tập trung, cùng origin','Form thật; OIDC/gateway source'],['FR02','Hồ sơ, avatar và danh bạ','Avatar tests; directory source'],['FR03','Chấm vào/ra bằng thiết bị chính','QR + enrollment tests'],['FR04','Bảng công, nhiều ca và điều chỉnh','Attendance sessions; week5-10'],['FR05','Yêu cầu và rà soát quyền','Governance + review tests'],['FR06','Join/Change/Leave','Independent approval; hold/source sync'],['FR07','Cảnh báo và ứng phó thủ công','Security response + browser synthetic'],['FR08','Nhiệm vụ, hạn và đối soát admin','Governance control tests'],['NFR01','Không lộ bí mật; phân quyền ở API','JWT/RBAC/scope middleware'],['NFR02','Không ghi trùng; kiểm soát cạnh tranh','Idempotency + version + transaction'],['NFR03','Sử dụng được trên mobile','Browser widths 320/390/768/1440'],['NFR04','Có thể truy nguyên và triển khai','Evidence refs; backup/migration; health/ready']])
h('3.3. Kiến trúc tổng thể và ranh giới tin cậy')
ar=diagram('architecture.png','KIẾN TRÚC TRIỂN KHAI COPY-DEV',[
('Trình duyệt máy chính / máy phụ','Workspace và Security; máy phụ đăng nhập riêng, không sao chép cookie.'),
('Gateway HTTPS :15443; localhost :15175 là lối vào','Kiểm Host/origin; phục vụ build và chuyển tiếp API/OIDC.'),
('Backend Express + SQLite','Xác minh JWT, phiên, quyền; thiết bị, công, workflow và audit outbox.'),
('Keycloak + PostgreSQL IAM ↔ OpenLDAP','Xác thực và federation READ_ONLY; operator LDAP có quy trình riêng.'),
('Audit Service + PostgreSQL Audit + xử lý phát hiện','Nhận sự kiện, đối chiếu bằng chứng; admin điều tra và ứng phó.')])
fig(ar,'Các lớp trong kiến trúc Copy-Dev','Sơ đồ biên soạn từ mã nguồn; các hàng mô tả lớp xử lý, không phải mọi liên kết là luồng nối tiếp.',height=13)
p('Backend là điểm cưỡng chế chính sách. Trình duyệt và nội dung QR đều là đầu vào không được tin cậy mặc định. Gateway giới hạn điểm vào mạng; không mở database hoặc LDAP trực tiếp cho máy phụ. Các kho IAM, audit và nghiệp vụ có mục đích khác nhau, không được xem như một database chung có transaction xuyên dịch vụ.')
h('3.4. Thiết kế dữ liệu nghiệp vụ')
table('Các nhóm bảng quan trọng',['Nhóm','Bảng tiêu biểu','Ràng buộc/ý nghĩa'],[
['Nhân sự','staff','ID nội bộ, username duy nhất, role, disabled, revoked_before'],['Chấm công','attendance; attendance_sessions; corrections','Theo người/ngày; nhiều cặp vào–ra; đơn có reviewer'],['Thiết bị','devices; device_credentials; device_profiles','Chủ sở hữu, khóa công khai, trạng thái, App ID băm'],['Thiết bị chính','attendance_primary_devices','Một owner ánh xạ một device; device duy nhất'],['QR','attendance_qr_challenges; attendance_qr_context','Hash thử thách, owner, action, hạn, trạng thái'],['Vòng đời','lifecycle_workflows; lifecycle_history','Trạng thái, version, phê duyệt, lịch sử và hold'],['Quyền','access_requests; access_reviews; access_review_items','Yêu cầu, snapshot và kết luận rà soát'],['Điều hành','governance_tasks; governance_reminders','Tham chiếu nghiệp vụ, người nhận, hạn và nhắc theo ngày'],['Nhiệm vụ admin','admin_mandates; restricted_admins','Phạm vi ghi/hạn; ghi nhận admin đã bị giới hạn'],['Khôi phục thiết bị','device_recovery_requests','Yêu cầu riêng; không tự tạo khóa mới'],['Chống lặp','mutation_receipts','Khóa ghép owner/request_key'],['Audit','events; alerts; actions; audit_integrity','Bằng chứng, hành động, lịch sử và chuỗi toàn vẹn']])
p('Quan hệ trung tâm là staff với các tài nguyên sở hữu. Khóa ngoại giữ tính nhất quán trong SQLite; các tham chiếu sang Keycloak/LDAP cần đối soát riêng. Không ghép account khác nguồn bằng tên. Các trường lịch sử và evidence không bị thay bằng thông báo giao diện khi thao tác thất bại một phần.')
h('3.5. Các trạng thái và nguyên tắc nhất quán')
paras('''QR chuyển từ mở sang đã dùng, bị xoay hoặc hết hạn. Mã dùng một lần phải được tiêu thụ trong cùng transaction với kiểm tra nghiệp vụ phù hợp để hạn chế ghi công trùng. Lượt trả về muộn sau đổi trang hoặc đổi phiên không được làm sống lại mã trên giao diện.

Workflow và hồ sơ điều tra sử dụng version để phát hiện cập nhật đồng thời. Khi nhận HTTP 409, người dùng đọc lại trạng thái, đối chiếu bản nháp và xác nhận trước khi gửi lại. Khi mất phản hồi hoặc HTTP 5xx, không được mặc định rằng thao tác chưa xảy ra; đặc biệt các hành động ra Keycloak có thể đã thành công trước khi mạng lỗi.

Giữa LDAP, Keycloak và SQLite không có transaction phân tán. Vì vậy, thiết kế dùng trạng thái giữ chặn và kết quả PARTIAL để tránh hiển thị hoàn tất sai. Một lỗi đọc danh bạ không được diễn giải thành danh sách rỗng rồi vô hiệu hóa hàng loạt người dùng.''')

ch(4,'Triển khai chức năng và luồng nghiệp vụ')
h('4.1. Đăng nhập cùng địa chỉ và quản lý phiên')
paras('''Người dùng mở localhost:15175 trên máy chính; gateway đưa trình duyệt đến origin HTTPS của Copy-Dev. Form đăng nhập mang giao diện Nhịp nhưng phần xác thực vẫn do Keycloak xử lý. Ứng dụng nghiệp vụ không thu mật khẩu để tự đổi token. Tách biệt này giúp giữ các cơ chế OIDC, PKCE và MFA khi cải thiện trải nghiệm đường dẫn.

Nhu cầu phiên khoảng một giờ và ghi nhớ trình duyệt 30 ngày được xử lý bằng chính sách phiên và provider riêng. Ghi nhớ là tùy chọn tin cậy trình duyệt, không phải cam kết bỏ OTP mọi trường hợp. Phiên bị thu hồi, thay đổi thông tin xác thực hoặc thao tác đặc quyền vẫn có thể yêu cầu xác minh lại; nhiệm vụ admin nhạy cảm yêu cầu OTP gần đây trong 5 phút. Đợt tổng kết chưa nghiệm thu liên tục một giờ trên thiết bị thật.''')
fig(ASSETS/'login-live.png','Form đăng nhập localhost sau triển khai','Ảnh chụp thật ngày 14/12/2026 bằng trình duyệt sạch; không nhập mật khẩu, không chứng minh đăng nhập đầu-cuối đã thành công.',height=11)
h('4.2. Hồ sơ nhân viên, ảnh đại diện và dữ liệu mở rộng')
paras('''Hồ sơ tập trung thông tin người dùng và các thao tác phù hợp quyền. Thành phần chỉnh ảnh được dùng chung để giảm khác biệt giữa nhân viên và quản trị viên. Cần phân biệt dữ liệu danh tính nguồn với dữ liệu hồ sơ mở rộng: người dùng LDAP không được dùng form ứng dụng ghi đè thuộc tính danh tính READ_ONLY, nhưng có thể có ảnh/hồ sơ mở rộng trong phạm vi được cho phép.

Luồng sử dụng gồm mở hồ sơ, chọn ảnh, kiểm tra xem trước, gửi cập nhật và đọc lại kết quả. Kiểm thử avatar nằm trong đợt 12/12 với 13 ca đã ghi trong báo cáo kiểm thử lịch sử. Việc upload phải được kiểm tra tại máy chủ; tên file hoặc MIME do client gửi không đủ để chứng minh nội dung hợp lệ. Báo cáo không suy từ ảnh giao diện rằng mọi định dạng hoặc thiết bị đã được nghiệm thu.''')
h('4.3. Đăng ký, liên kết và thu hồi thiết bị')
paras('''Một người dùng có thể có thiết bị chính và các thiết bị phụ; chỉ khóa của thiết bị chính được phép ký chấm công. Phần registry hỗ trợ tối đa ba thiết bị hoạt động theo chính sách hiện có. Trạng thái được hiển thị cho người dùng cùng mô tả, loại App ID và phần đuôi định danh, không công bố toàn bộ định danh gốc.

Quy trình đăng ký yêu cầu đồng ý lưu định danh và mô tả thiết bị, tạo khóa trình duyệt, chứng minh quyền giữ khóa và hoàn tất liên kết. Việc khai báo tên điện thoại đơn thuần không đủ. Ràng buộc trùng kiểm tra các thiết bị còn hoạt động cùng chủ sở hữu; bản ghi đã thu hồi không nên tiếp tục được coi là thiết bị đang hoạt động để chặn mọi đăng ký lại.

Thu hồi thiết bị vô hiệu khóa cũ; thao tác này không xóa lịch sử chấm công. Khi mất khóa do đổi trình duyệt hoặc xóa dữ liệu, người dùng sử dụng quy trình khôi phục thay vì nhập lại định danh để vượt kiểm tra. Hai tài khoản khác nhau không được chia sẻ khóa để thay thế kiểm tra chủ sở hữu.''')
fig('word/minh_chung/tuan9/devices-light.png','Phân biệt thiết bị chính và thiết bị phụ','Ảnh lịch sử ngày 05/12/2026, giao diện với dữ liệu giả lập; minh họa vai trò thiết bị, không xác nhận điện thoại thật.',height=12)
h('4.4. Chấm công QR và camera trên điện thoại')
qr=diagram('qr-flow.png','LUỒNG QR HIỆN HÀNH – KHÔNG DÙNG GPS',[
('1. Máy tính yêu cầu QR vào hoặc ra','Backend xác nhận tài khoản/phiên và tạo thử thách ngắn hạn.'),
('2. Điện thoại đã đăng nhập mở camera trong ứng dụng','Giải mã QR, kiểm tra đường dẫn và thao tác; không tin URL tùy ý.'),
('3. Khóa của thiết bị chính ký nội dung thử thách','Ràng buộc mã, tài khoản, hành động và credential.'),
('4. Backend xác minh và tiêu thụ QR','Chữ ký, chủ sở hữu, thiết bị chính, hạn, trạng thái và thứ tự vào–ra.'),
('5. Ghi công theo giờ máy chủ; trả biên nhận','Mã đóng trên máy phát. Lượt mới cần người dùng chủ động tạo mã.')])
fig(qr,'Trình tự xác nhận chấm công bằng QR','Sơ đồ luồng từ source attendance-qr.js và AttendanceScanner; không phải kết quả quét trên thiết bị thật.',height=13)
paras('''QR có thời hạn tối đa 60 giây và chỉ được dùng một lần. Backend giữ hash thử thách và thông tin ngữ cảnh, không lấy giá trị giờ công từ client. Chữ ký hợp lệ vẫn chưa đủ nếu thiết bị là thiết bị phụ, khóa bị thu hồi, sai tài khoản hoặc sai trạng thái ca.

Theo yêu cầu đã chốt, luồng hiện hành bỏ GPS và giới hạn khoảng cách. Cùng IP hoặc cùng Wi-Fi không phải bằng chứng có mặt. Tín hiệu đổi mạng có thể tạo cảnh báo nhưng không thay thế kiểm tra khóa hay tự động bác bỏ mọi lượt hợp lệ. Điều này làm thao tác thuận tiện hơn nhưng không ngăn được mọi hình thức chuyển tiếp QR từ xa; ý nghĩa an toàn cần được diễn giải đúng.

Camera chỉ được mở sau hành động của người dùng. Khi đóng, chuyển trang hoặc unmount, stream cần được dừng; kết quả cấp quyền đến muộn không được làm camera bật lại. Decoder jsQR có ca kiểm thử giải mã raster QR tạo thật; camera trong Chrome dùng stream giả lập, không phải bằng chứng Safari vật lý đã đạt.''')
h('4.5. Bảng công, nhiều ca và đơn điều chỉnh')
paras('''Bảng công tổng hợp các cặp vào–ra theo ngày thay vì lấy từ lần vào đầu đến lần ra cuối khi có nhiều ca. Cách tính này tránh cộng cả khoảng nghỉ giữa các ca thành thời gian làm việc. Người dùng lọc tháng, xem trạng thái và xuất dữ liệu trong phạm vi được giao diện thông báo.

Đơn điều chỉnh có lý do và thời gian đề nghị. Người gửi chỉ được sửa hoặc rút theo trạng thái cho phép; người duyệt phải đúng phạm vi nhóm và không tự duyệt đơn của mình. Kết quả duyệt được lưu cùng reviewer và thời điểm, giúp đối chiếu giữa số liệu ban đầu và quyết định điều chỉnh.''')
h('4.6. Đồng bộ danh bạ LDAP')
paras('''Nguồn LDAP được liên kết qua Keycloak; ứng dụng đối chiếu các định danh đã xác minh như issuer, provider, subject và UUID của entry. Luồng đồng bộ không tự sinh liên kết chỉ vì hai tài khoản có cùng tên hoặc email. Điều này giảm nguy cơ ghép nhầm danh tính và cấp quyền sai người.

Đồng bộ full hoặc changed kiểm tra những người trong phạm vi quét, cập nhật thông tin và ghi job/history. Khi nguồn đổi nhóm, quyền nâng cao không được tự cấp ngoài quy trình. Nếu trạng thái thu hồi hoặc thay đổi quyền cần tác động IAM, hệ thống giữ chặn khi chưa có xác nhận thay vì cho truy cập dựa trên dữ liệu cũ.

Kết quả failed/partial được đưa vào sự kiện và cảnh báo cho quản trị viên. Các trường hợp cần đọc kỹ gồm tài khoản nguồn disabled, tài khoản Keycloak disabled, liên kết thiếu, xung đột nhóm hoặc dịch vụ LDAP mất kết nối. Không coi “job đã chạy” là bằng chứng tất cả bản ghi đã đồng bộ thành công. Đợt mới kiểm thử xử lý lỗi/lịch trong môi trường cô lập, chưa nghiệm thu toàn bộ federation thật.''')
h('4.7. Vòng đời danh tính Join–Change–Leave')
table('Các bước vòng đời và tiêu chí hoàn tất',['Giai đoạn','Nội dung','Điều kiện quan trọng'],[
['Join','Tiếp nhận danh tính và đề xuất phạm vi','Nguồn/ID được xác minh; tránh trùng và tự nâng quyền'],['Change','Đổi nhóm, vai trò hoặc thông tin quản trị','Phê duyệt độc lập; version còn đúng; giữ hold khi chưa đồng bộ'],['Leave','Ngừng truy cập khi nghỉ việc','Khóa theo nguồn; thu hồi phiên, quyền bổ sung và khóa chấm công'],['Đối soát','Đọc lại local/Keycloak/LDAP','Không chỉ dựa vào response lần ghi; lưu bằng chứng và trạng thái'],['Hoàn tất','Kết thúc workflow khi điều kiện đạt','Không đóng khi còn partial hoặc nguồn chưa xác nhận']])
p('Người lập không được tự phê duyệt; các workflow cũ do một người tự duyệt không được tiếp tục thực thi theo đường tự duyệt đó. Operator LDAP là bước có tác động riêng, thực hiện theo workflow đã được phép; federation READ_ONLY không bị vô hiệu chỉ để form web sửa trực tiếp nguồn.')
h('4.8. Quyền bổ sung và rà soát định kỳ')
paras('''Quyền bổ sung phục vụ nhu cầu có lý do và thời hạn, thay vì tăng role vĩnh viễn cho mọi yêu cầu. Người dùng xem quyền hiệu lực và gửi yêu cầu; approver kiểm tra phạm vi và xung đột trước quyết định. Backend đánh giá quyền đang có ở thời điểm thao tác, không dựa vào trạng thái nút đã tải từ trước.

Đợt rà soát chụp snapshot để reviewer đánh giá. Snapshot là dữ liệu tại một thời điểm, không tự cập nhật thành sự thật hiện tại. Kết luận giữ/thu hồi/điều tra cần ghi rõ; việc ghi khuyến nghị thu hồi không tự đồng nghĩa quyền đã được thu hồi ngoài nguồn.

Nhiệm vụ rà soát chỉ được đóng khi snapshot đầy đủ, các kết luận đã rõ và quyền đề nghị thu hồi không còn hoạt động theo điều kiện kiểm tra. Người dùng không tự rà soát quyền của mình. Khi kết luận thay đổi, task đã đóng có thể mở lại để tránh báo cáo hoàn tất không còn đúng.''')
h('4.9. Điều hành bảo mật và nhiệm vụ quản trị')
paras('''Control Center liên kết công việc với review, incident hoặc lifecycle, giao người phụ trách và hạn xử lý. Cơ chế nhắc chạy theo timer và chống tạo trùng theo task/ngày. Màn hình sức khỏe cho biết trạng thái database, Keycloak, cấu trúc dữ liệu và tín hiệu vận hành; trạng thái backup hoặc chứng chỉ chưa xác định phải hiển thị như vậy, không tô thành đạt.

Nhiệm vụ admin có thời hạn tối đa 8 giờ và chỉ giới hạn thao tác ghi của người đã có vai trò admin. Người duyệt phải độc lập với người lập và người nhận. Không cho phối hợp các phạm vi personnel/access bị xem là xung đột. Sau lần duyệt đầu, admin đích được ghi nhận là restricted; hết nhiệm vụ không tự quay về toàn quyền. Cần duy trì admin toàn quyền độc lập để vận hành.

Khôi phục thiết bị áp dụng cho đối tượng không thuộc nhóm admin được bảo vệ. Quản trị viên xác minh ngoài hệ thống, nhập tham chiếu và duyệt thu hồi khóa chấm công cũ; người dùng tự đăng ký khóa mới. Đây không phải chức năng khôi phục mật khẩu hoặc OTP.''')
h('4.10. Giao diện Workspace/Security và di động')
paras('''Workspace dùng sắc xanh thiên về công việc hằng ngày; Security dùng xanh lam đậm để người sử dụng nhận biết đang ở khu vực quản trị. Chế độ sáng/tối và tự động được hỗ trợ. Trên di động, bố cục ưu tiên nút chạm, thẻ có nhãn và vùng cuộn phù hợp thay vì ép nguyên bảng desktop vào màn hình nhỏ.

Các phân hệ được tải theo nhu cầu để giảm kích thước khối JavaScript ban đầu. Bản build triển khai ngày 14/12 có main JavaScript khoảng 345,21 kB trước gzip; đây là kích thước tệp build, không phải kết quả đo tốc độ thực tế trên mạng di động. Kiểm thử chiều rộng chứng minh không tràn ngang tại các viewport được chọn, chưa thay thế đánh giá khả dụng với người dùng thật.''')

ch(5,'Bảo mật, phát hiện và ứng phó')
h('5.1. Mô hình đe dọa')
table('Đe dọa, kiểm soát và rủi ro còn lại',['Đe dọa','Kiểm soát trong đồ án','Rủi ro/giới hạn'],[
['Gọi API ngoài quyền','JWT + RBAC + owner/team + quyền hiệu lực','Cần mở rộng kiểm thử bao phủ từng endpoint'],['Dùng phiên đã thu hồi','Xác minh account/session, cutoff và hold','Có cửa sổ cache; phụ thuộc IAM'],['Chấm công bằng khóa phụ','Primary device và chữ ký gắn tài khoản','Không chứng minh người thật đang cầm máy'],['Gửi lại QR','Hạn, trạng thái một lần và transaction','Không loại trừ chuyển tiếp QR trước khi dùng'],['Giả App ID / cùng IP','Không dùng ID/IP làm bằng chứng khóa','Không có attestation phần cứng'],['Tự phê duyệt quyền','Người duyệt độc lập, tách nhiệm vụ','Hai người thông đồng vẫn là rủi ro'],['Sửa audit','Hash chain và checkpoint ký bên ngoài','Chưa kích hoạt checkpoint ngoài máy'],['Đồng bộ nguồn lỗi','Fail-closed, hold, partial và cảnh báo','Ảnh hưởng sẵn sàng người dùng LDAP'],['Gửi lặp do mạng chập chờn','Mutation receipt, version, đọc lại','Không bảo đảm exactly-once xuyên mọi dịch vụ']])
h('5.2. Các lớp cưỡng chế quyền')
paras('''Yêu cầu đi qua xác thực token rồi kiểm tra chủ thể và trạng thái tài khoản. Handler tiếp tục kiểm tra vai trò, tài nguyên, nhóm hoặc chủ sở hữu. Với quản trị giới hạn theo nhiệm vụ, scope và thời hạn được cưỡng chế trước thao tác ghi; MFA gần đây là điều kiện bổ sung khi chính sách yêu cầu.

Không lấy user ID trong body làm danh tính đã xác thực. Không sử dụng menu, màu giao diện hoặc khả năng mở trang như bằng chứng quyền. Các phản hồi 401, 403, 409 và 503 có ý nghĩa khác nhau: xác thực thất bại, thiếu quyền, xung đột trạng thái và dịch vụ chưa xác nhận. Việc gộp mọi tình huống thành “kết nối lỗi” làm người dùng khó khắc phục và làm sai cách điều tra.''')
h('5.3. Từ thao tác vượt quyền tới cảnh báo')
paras('''Backend ghi sự kiện có request ID, actor, đường dẫn, trạng thái, quyết định và lý do. Quy tắc phát hiện lựa chọn dấu hiệu cần cảnh báo, chẳng hạn từ chối quyền, vấn đề phiên, đồng bộ nguồn thất bại hoặc phạm vi quản trị không phù hợp. Cảnh báo là đầu mối điều tra chứ không tự chứng minh một người có ý đồ tấn công.

SecurityLive đọc nguồn cảnh báo theo nhịp khoảng 3 giây trong điều kiện bình thường. Đây là cơ chế polling, không phải WebSocket đẩy tức thời và không có cam kết độ trễ tuyệt đối. Giao diện có trạng thái giám sát, cảnh báo đỏ và trường hợp mất kết nối; sự kiện lặp được xử lý để tránh làm người dùng bị ngập thông báo. Chưa có bằng chứng tải lớn hoặc cơ chế không bỏ sót toàn bộ nguồn PostgreSQL/Python.''')
h('5.4. Điều tra và thao tác tay của quản trị viên')
table('Quy trình xử lý và điều khoản nghiệp vụ',['Bước','Thao tác','Bằng chứng cần giữ'],[
['Tiếp nhận','Mở cảnh báo đúng request ID, đối tượng và thời điểm','Event/source; không suy từ tên trùng'],['Phân tích','Đọc lịch sử, phiên, thiết bị và ngữ cảnh','Nhận định phân biệt giả thuyết và căn cứ'],['Chọn biện pháp','Thu hồi phiên, khóa tài khoản hoặc thu hồi thiết bị','Lý do, điều khoản, đối tượng và ảnh hưởng'],['Thực hiện','Xác nhận và chờ response; không tự gửi lặp','Action ID, thời gian, actor, state'],['Đối soát','Đọc trạng thái nguồn; kiểm hành vi sau xử lý','Probe hợp lệ sau hành động'],['Kết thúc','Đóng khi đã xác minh theo điều kiện backend','resolution.verified; lịch sử/version']])
paras('''Thao tác thu hồi thiết bị và phiên gắn với điều khoản ZT-RESP-2 trong triển khai hiện có. Người quản trị phải hiểu tác động trước khi xác nhận, không thực hiện lên đối tượng được bảo vệ hoặc bản thân qua đường xử lý không cho phép. Việc chọn một action reference đã tồn tại chỉ liên kết bằng chứng, không thực thi lại hành động đó.

Nếu cập nhật IAM thất bại nhưng kiểm soát cục bộ đã áp dụng, kết quả phải được báo PARTIAL. Giữ biện pháp cục bộ phù hợp và điều tra nguồn; không tự đổi trạng thái thành thành công. Khi hai người cùng cập nhật hồ sơ, version cũ bị từ chối để ngăn ghi đè kết luận của nhau.''')
h('5.5. Toàn vẹn nhật ký và chống gửi lặp')
paras('''Sự kiện mới được nối chuỗi SHA-256 trong transaction ghi nhật ký. Kiểm thử sửa nội dung event xác nhận bộ kiểm tra phát hiện sai lệch. Tuy nhiên, một người có toàn quyền sửa database có thể sửa cả dữ liệu lẫn chuỗi; vì vậy, tính toàn vẹn cần mốc checkpoint được ký và giữ ngoài phạm vi ghi của backend.

CLI audit_checkpoint.cjs cung cấp seal/verify với khóa HMAC bên ngoài. Chưa có checkpoint thực được cấu hình trong đợt tổng kết. Các sự kiện trước khi cài schema không tự có chứng thực ngược. Chính sách retention đang giữ các sự kiện đã nối chuỗi, nên cần thiết kế dung lượng và lưu trữ dài hạn trước khi mở rộng.

Client tạo mã chống lặp cho mutation; server lưu receipt theo chủ thể và key. Yêu cầu gửi lại cùng mã bị từ chối bằng MUTATION_ALREADY_RECEIVED. Cơ chế này ngăn thực thi mù quáng lần hai, nhưng không phát lại response cũ và không bảo đảm tác động ở hệ thống bên ngoài diễn ra đúng một lần trong mọi lỗi mạng. Người dùng cần đọc lại đối tượng khi kết quả chưa rõ.''')
h('5.6. Quyền riêng tư và giới hạn xác nhận hiện diện')
paras('''App ID được băm và chỉ hiển thị hậu tố, nhưng giá trị băm vẫn là dữ liệu có khả năng liên kết hoạt động của một chủ thể, không phải dữ liệu hoàn toàn vô danh. Việc thu thập cần mục đích rõ ràng, đồng ý của người dùng và khả năng thu hồi thiết bị. Báo cáo chỉ sử dụng dữ liệu tổng hợp hoặc giả lập để tránh lộ thông tin vận hành.

Phiên bản hiện tại chủ động bỏ kiểm tra khoảng cách/GPS. Kết quả QR chứng minh yêu cầu được ký bởi khóa thiết bị được phép, đúng chủ thể và điều kiện nghiệp vụ; không chứng minh nhân viên có mặt tại văn phòng. Không gọi cùng mạng, MAC, SSID hoặc Public IP là bằng chứng chắc chắn về khoảng cách. Nếu nghiệp vụ tương lai bắt buộc hiện diện, cần thiết kế kiểm soát mới và nghiệm thu riêng.''')
h('5.7. Sao lưu, phục hồi và vận hành an toàn')
paras('''Trước migration đã tạo bản sao SQLite bằng backup API, đối chiếu marker deployment và kiểm tra toàn vẹn. Sau migration, số dòng staff/attendance/events giữ nguyên tại thời điểm đối soát, integrity_check đạt và foreign_key_check không có lỗi. Đây là bằng chứng bảo toàn database nghiệp vụ cho lần cập nhật, không phải kiểm thử khôi phục toàn bộ hệ thống.

Script sao lưu mở rộng hỗ trợ SQLite, PostgreSQL IAM/audit và LDAP, đóng gói rồi mã hóa bằng age. Muốn dùng thực tế cần khóa recovery quản lý riêng, công cụ age và cấu hình lịch. Snapshot nhất quán theo từng dịch vụ, không phải điểm thời gian chung cho mọi hệ thống. Chưa bật lịch hoặc phục hồi kiểm chứng trong đợt này.

Khi triển khai LAN, chỉ mở gateway theo interface/subnet cần dùng. Không mở database, LDAP hoặc giao diện admin hạ tầng ra toàn mạng cho tiện thao tác. CA riêng cần được cài tin cậy trên thiết bị khách; không bỏ kiểm tra chứng chỉ để làm demo qua lỗi.''')

extended_security(globals())
ch(6,'Kiểm thử, kết quả và minh chứng')
h('6.1. Phương pháp và phân loại bằng chứng')
table('Các mức bằng chứng trong báo cáo',['Mức','Đặc điểm','Kết luận được phép'],[
['S – Source','Đọc handler/schema/component','Có triển khai logic; chưa chứng minh hành vi runtime'],['I – Isolated','HTTP/crypto/SQLite chạy với danh tính giả lập','Đạt trong fixture và điều kiện kiểm thử'],['B – Browser synthetic','Chrome chạy component với API/stream giả','UI phản hồi đúng trong kịch bản; không phải IAM/camera thật'],['L – Live','Readiness, TLS, build, migration môi trường Copy-Dev','Đạt đúng phép đo đã thực hiện'],['H – Historical','Ảnh/log các tuần trước','Kết quả tại mốc ghi nhận; không thay nghiệm thu bản mới']])
p('Báo cáo không sử dụng phần trăm hoàn thành tổng thể do chưa có trọng số yêu cầu và toàn bộ nghiệm thu phần cứng. Thay vào đó, mỗi nhóm chức năng có trạng thái bằng chứng cụ thể. Các số liệu kiểm thử 05/12, 12/12 và 14/12 được trình bày riêng vì có phần trùng nhau.')
h('6.2. Kết quả kiểm thử tại các mốc')
table('Tổng hợp các bộ kiểm thử đã ghi nhận',['Đợt / bộ','Kết quả','Phạm vi và nguồn'],[
['14/12 – hồi quy','115/115; 0 lỗi','validation-control-final.log; 9 tệp Node'],['14/12 – workflow/control','43/43; 0 lỗi','control-flow-tests.log; gồm 4 ca control'],['14/12 – control riêng','4/4; 0 lỗi','control-new-tests.log; trùng trong 43, không cộng lại'],['14/12 – UI control','PASS','4 viewport; form; không tràn ngang; API giả'],['14/12 – UI governance','PASS','3 view × 4 viewport; dữ liệu minh họa'],['UI Workspace/Security','PASS','Sáng/tối, desktop/mobile, mẫu tương phản ≥4,5'],['12/12 – QR và bổ sung','122/122 trên 14 tệp','Kết quả lịch sử; gồm camera/device/avatar/directory'],['12/12 – browser','3 bộ PASS','Camera giả lập, security live giả lập, app spaces'],['05/12 – tuần 9','64 Node; 8 Java; 2 browser PASS','Lịch sử, có cơ chế vị trí cũ; không dùng chứng minh QR hiện hành']])
h('6.3. Các ca bảo mật tiêu biểu và kết quả mong đợi')
table('Ma trận ca kiểm thử đại diện',['ID','Tình huống','Kết quả/ý nghĩa'],[
['SEC01','Employee gọi /api/security/control','403; không chỉ ẩn menu'],['SEC02','Admin tự duyệt nhiệm vụ của mình','403; cần người duyệt độc lập'],['SEC03','Nhiệm vụ đã duyệt chỉ có directory','Thao tác personnel bị ADMIN_SCOPE_REQUIRED'],['SEC04','Dùng nhiệm vụ sau thời hạn','Bị chặn scope, không trả lại toàn quyền'],['SEC05','Duyệt nhiệm vụ personnel + access','CONFLICTING_DUTIES'],['SEC06','Gửi mutation cùng key lần hai','MUTATION_ALREADY_RECEIVED; một bản ghi'],['SEC07','Đóng review còn finding chưa kết luận','REVIEW_INCOMPLETE'],['SEC08','Cập nhật task bằng version cũ','TASK_CONFLICT'],['SEC09','Chạy nhắc hạn hai lần trong ngày','Một reminder cho task/ngày'],['SEC10','Sửa nội dung event trong fixture','AUDIT_INTEGRITY_MISMATCH'],['QR01','Thiết bị chính ký mã còn hạn đúng người','Chấp nhận theo trạng thái vào/ra'],['QR02','Thiết bị phụ ký đúng thuật toán','Bị chặn bởi chính sách primary'],['QR03','Mã dùng lại/hết hạn/sai chữ ký','Bị từ chối; không ghi thêm công'],['QR04','Camera đóng trước khi stream về','Stream dừng; không bật lại ngầm'],['UI01','320/390 px','Không tràn ngang trong trang đã đo']])
p('SEC01–SEC10 đối chiếu trực tiếp governance-control.test.js và log đã đạt. Các tình huống QR/UI được đối chiếu bộ QR, enrollment, scan và browser tương ứng. Đây là các ca đại diện, không phải danh sách đầy đủ tất cả assertion hoặc một báo cáo kiểm thử xâm nhập.')
h('6.4. Lỗi phát hiện và cách sửa trong đợt cuối')
table('Lỗi và xử lý có căn cứ',['Hiện tượng','Nguyên nhân đã xác định','Cách sửa / xác minh'],[
['Fixture lifecycle thất bại','Test cũ tự phê duyệt, trái chính sách mới','Thêm reviewer độc lập; lượt sau 43/43'],['Migration báo applied khi lặp','Danh sách trả về không phản ánh bảng đã tồn tại','Kiểm tra tồn tại trước ghi kết quả; suite migration đạt'],['QR còn ghim khi đổi trang','Kết quả bất đồng bộ về muộn/trạng thái cũ','Bỏ kết quả lỗi thời; đóng mã đã dùng'],['Camera treo trạng thái','Luồng hoàn tất không dọn UI đúng lúc','Hoàn tất trạng thái và dừng stream'],['Cảnh báo đổi mạng thiếu','Truy vấn loại event chưa khớp','Dùng CHECK_IN/CHECK_OUT; test cảnh báo nhưng vẫn ghi công'],['Main bundle lớn ở đợt trước','Các phân hệ nạp chung','Lazy load; main bản triển khai khoảng 345,21 kB'],['Đổi mạng gây sai origin','IP issuer/callback/chứng chỉ cũ','ChangeNetwork cập nhật đồng bộ; HTTPS đạt']])
h('6.5. Minh chứng giao diện trên desktop')
fig('.runtime/app-spaces/workspace-light.png','Workspace chế độ sáng','B – ảnh từ kiểm thử giao diện cô lập; số giờ và nhân sự là dữ liệu minh họa, không phải báo cáo chấm công thật.',height=10)
fig('.runtime/app-spaces/security-light.png','Security có màu và bố cục riêng','B – ảnh kiểm thử giao diện; số cảnh báo minh họa không thể dùng thống kê sự cố vận hành.',height=10)
page();h('6.6. Minh chứng di động và chế độ tối')
fig('.runtime/app-spaces/workspace-dark-mobile.png','Workspace tối trên màn hình nhỏ','B – Chrome mô phỏng viewport; kiểm bố cục, không phải ảnh chụp điện thoại vật lý.',width=7,height=16)
fig('.runtime/app-spaces/security-light-mobile.png','Security sáng trên màn hình nhỏ','B – dữ liệu giả lập; minh họa cách tách khu vực công việc và bảo mật.',width=7,height=16)
page();h('6.7. Minh chứng thiết bị, camera và ứng phó')
fig('.runtime/validation-20261212/camera-mobile.png','Nút mở camera quét QR trên mobile','B/H – kiểm thử ngày 12/12; ảnh thể hiện trạng thái trước khi mở camera, không thể hiện quét iPhone thành công.',width=7,height=13)
fig('word/minh_chung/tuan9/manual-response-synthetic.png','Hộp thoại ứng phó thủ công có điều khoản và lý do','B/H – ảnh lịch sử tuần 9 với dữ liệu giả lập; trình bày chức năng ứng phó, không chứng minh đã khóa tài khoản thật.',height=11)
fig('word/minh_chung/tuan9/admin-red-synthetic.png','Cảnh báo đỏ cho người quản trị đang mở ứng dụng','B/H – ảnh cảnh báo giả lập tuần 9; chứng minh giao diện cảnh báo trong test, không phải cuộc tấn công thật.',height=10)
h('6.8. Minh chứng vòng đời, rà soát và điều hành')
p('Các ảnh toàn trang dài được trích vùng đầu để đọc rõ trong bản in. Bản gốc vẫn được giữ tại đường dẫn nguồn trong danh mục bằng chứng. Vùng trích không thay đổi nội dung và không thêm trạng thái thành công.')
for source,name,title in [('.runtime/governance-mobile/workflows.png','workflow-crop.png','Vòng đời danh tính trên di động'),('.runtime/governance-mobile/reviews.png','review-crop.png','Rà soát quyền trên di động'),('.runtime/control-center/mobile.png','control-crop.png','Điều hành bảo mật trên di động')]:
 if (PROJECT/source).exists():
  im=Image.open(PROJECT/source);im.crop((0,0,im.width,min(im.height,1050))).save(ASSETS/name)
 fig(ASSETS/name,title,f'B – trích vùng đầu ảnh kiểm thử cô lập. Bản gốc: {source}.',width=7,height=16)
h('6.9. Bằng chứng kiểm thử và triển khai dạng trích xuất')
for name,title in [('validation-control-final.log','Hồi quy Node'),('control-flow-tests.log','Workflow và governance-control')]:
 log_path=PROJECT/'.runtime'/name
 if not log_path.exists():log_path=EVIDENCE/(name+'.summary.txt')
 raw=log_path.read_bytes()
 text=raw.decode('utf-16') if raw.startswith(b'\xff\xfe') else raw.decode('utf-8-sig')
 safe='\n'.join(l for l in text.splitlines() if re.match(r'^# (tests|pass|fail|cancelled|skipped|todo|duration_ms) ',l))
 assert '# fail 0' in safe
 (EVIDENCE/(name+'.summary.txt')).write_text(safe,encoding='utf-8')
 p(title,True);code(safe)
table('Kiểm chứng triển khai thật ngày 14/12/2026',['Phép kiểm tra','Kết quả','Phạm vi'],[
['Migration Copy-Dev','PASS: governance_control, audit_integrity','Hai nhóm schema, không reset DB'],['Bảo toàn dữ liệu','staff/attendance/events bằng số trước migration','Đối soát ngay sau migration trước khởi động'],['SQLite integrity_check','OK','Tính toàn vẹn DB nghiệp vụ'],['SQLite foreign_key_check','Không có lỗi','Khóa ngoại SQLite'],['Vite production','PASS; main 345,21 kB trước gzip','Build triển khai trong copy-dev-lan-build'],['http://localhost:15175/','200 sau redirect HTTPS','Không đồng nghĩa đăng nhập thành công'],['HTTPS /health và /ready','200; TLS xác minh bằng CA','Backend và phụ thuộc readiness'],['Index và assets','Khớp byte với build trên đĩa','Web đang phục vụ đúng bản build']])
p('Các phép đo triển khai được thực hiện trong phiên triển khai và ghi tại docs/PROJECT_CONTEXT.md. Ảnh form đăng nhập ở Chương 4 được chụp mới khi lập báo cáo. Các kiểm tra chỉ đọc này không sử dụng tài khoản đang vận hành làm fixture và không ghi thêm ca chấm công.')
h('6.10. Những phần chưa nghiệm thu và tiêu chí bổ sung')
table('Hạng mục còn phải xác minh',['Hạng mục','Phép kiểm tra cần thực hiện','Không được kết luận từ hiện tại'],[
['Safari/iPhone thật','Cấp camera; quét; khóa browser; pagehide; HTTPS','Không coi Chrome fake stream là iPhone đạt'],['Hai thiết bị thật','Đúng người, đúng primary, một bản ghi; PC đóng mã','Không suy từ readiness là QR E2E đạt'],['LDAP/SSO đang chạy','Mất nguồn, khóa, đổi nhóm, đồng bộ và thu hồi','Không dùng lịch sử synced làm bằng chứng hiện tại'],['Phiên một giờ / nhớ 30 ngày','Theo dõi thật, thu hồi và đổi OTP','Không bảo đảm sẽ không hỏi lại trong mọi tình huống'],['Backup/restore','Giải mã, phục hồi cô lập, kiểm identity và dữ liệu','Không gọi có script là đã khôi phục thành công'],['Checkpoint ngoài máy','Ký, lưu độc lập, sửa thử bản cô lập, verify','Hash chain cùng DB chưa chống admin toàn quyền'],['Tải lớn/khả dụng','Đo độ trễ, throughput, tải polling và dung lượng audit','Chưa có SLA hoặc benchmark production']])

extended_results(globals())
ch(7,'Hướng dẫn triển khai và sử dụng')
h('7.1. Điều kiện chuẩn bị')
paras('''Hướng dẫn này dành cho máy chính đã được provision Copy-Dev tại D:\\IAM-ZeroTrust, có Docker Desktop, Node.js, Python và dependencies. Không dùng các lệnh reset/setup cũ để khắc phục lỗi khi hệ thống đã có dữ liệu. Môi trường máy mới cần quy trình riêng tại docs/KHOI_TAO_MAY_MOI.md.

Máy phụ cần kết nối được tới IP máy chính. Khi dùng hotspot di động, cả hai máy phải thuộc mạng có thể giao tiếp ngang; một số mạng bật client isolation sẽ ngăn kết nối dù cùng tên Wi-Fi. Localhost trên điện thoại là chính điện thoại, không phải máy chủ Windows.''')
h('7.2. Khởi động hằng ngày và đổi mạng')
code('cd D:\\IAM-ZeroTrust\npowershell -NoProfile -File scripts/start_shared.ps1 -InterfaceAlias "Wi-Fi"')
p('Bật Docker Desktop trước. Chờ các dịch vụ sẵn sàng và script in địa chỉ Started. Trên máy chính mở http://localhost:15175. Tại mốc báo cáo, origin là https://10.0.108.175:15443; địa chỉ này sẽ thay đổi nếu IP Wi-Fi thay đổi.')
code('powershell -NoProfile -File scripts/start_shared.ps1 -InterfaceAlias "Wi-Fi" -ChangeNetwork -TrustCertificate')
p('Chỉ dùng ChangeNetwork khi mạng thay đổi và chấp nhận đăng nhập lại. Flag cập nhật chứng chỉ/issuer/callback đồng bộ, không phải giải pháp bỏ kiểm tra origin. Nếu cần mở cổng LAN, chạy PowerShell với quyền Administrator rồi thêm -OpenFirewall; rule giới hạn interface/subnet. Không cần mở cổng để chỉ dùng localhost trên máy chính.')
code('powershell -NoProfile -File scripts/stop_shared.ps1')
p('Lệnh dừng web/backend giữ Docker, database và dữ liệu công. Nếu báo Access denied khi dừng đúng Node đã lưu, dùng PowerShell đủ quyền. Không dùng taskkill cho toàn bộ node.exe; script đối chiếu PID và thời gian khởi động để tránh dừng tiến trình khác.')
h('7.3. Thiết lập trên máy phụ')
table('Trình tự kết nối LAN',['Bước','Thao tác','Kết quả cần thấy'],[
['1','Cùng mạng và có thể tới máy chính','IP máy chủ đúng với dòng Started'],['2','Cài tin cậy CA công khai deploy/copy-dev-lan/ca.crt','HTTPS không có lỗi chứng chỉ'],['3','Mở https://IP-may-chinh:15443','Trang đăng nhập Nhịp'],['4','Đăng nhập riêng trên máy phụ','Profile đúng người, không sao chép cookie'],['5','Khai báo và liên kết khóa trên điện thoại','Thiết bị hiện liên kết và vai trò chính'],['6','Thử nghiệp vụ được phép','Đọc lại bảng công/biên nhận, không chỉ toast']])
p('Chỉ chuyển chứng chỉ CA công khai để cài tin cậy; không chuyển CA private key hoặc tệp môi trường. Nếu TLS không hợp lệ, kiểm ngày giờ, CA và địa chỉ trước khi tiếp tục. Camera web cần môi trường an toàn; không khắc phục bằng cách tắt kiểm tra HTTPS.')
h('7.4. Hướng dẫn nhân viên')
table('Thao tác nhân viên và ý nghĩa',['Chức năng','Cách sử dụng','Kiểm tra sau thao tác'],[
['Đăng nhập','Mở địa chỉ, nhập mật khẩu/OTP nếu yêu cầu','Đúng tài khoản và không có lỗi phiên'],['Hồ sơ/ảnh','Mở hồ sơ, chọn ảnh, xem trước, lưu','Đọc lại ảnh; thuộc tính nguồn không bị ghi sai'],['Thiết bị','Đồng ý điều khoản, đăng ký và liên kết trên máy giữ khóa','Đúng tên, trạng thái linked và primary'],['Ghi nhớ','Bật/tắt tùy chọn nhớ trình duyệt trong phần thiết bị','Không nhầm với tắt toàn bộ MFA'],['Vào ca','PC tạo QR vào; điện thoại mở camera và quét','Biên nhận tài khoản/giờ; bảng công có ca'],['Ra ca','Chủ động tạo QR ra và quét lại','Ca đóng; tổng giờ được cập nhật'],['Điều chỉnh','Chọn ngày/giờ, lý do, gửi đơn','Trạng thái pending và người duyệt đúng phạm vi'],['Yêu cầu quyền','Chọn quyền, thời hạn, lý do','Chờ duyệt; không tự coi quyền đã hiệu lực'],['Mất thiết bị','Gửi yêu cầu khôi phục và liên hệ xác minh','Khóa cũ thu hồi rồi đăng ký khóa mới']])
h('7.5. Hướng dẫn quản lý và quản trị danh tính')
paras('''Quản lý nhóm mở danh sách đúng phạm vi, đối chiếu dữ liệu và lý do trước khi duyệt đơn. Không dùng tài khoản quản lý để duyệt yêu cầu của chính mình. Khi gặp 403, kiểm quyền và nhóm thay vì yêu cầu nhân viên gửi token để thử.

Admin quản trị nhân sự phân biệt tài khoản local với tài khoản LDAP. Với nguồn LDAP, thay đổi theo quy trình nguồn và đồng bộ; không sửa mapping để làm mất cảnh báo. Trước khi duyệt workflow cần xác minh người lập, đối tượng, quyền trước/sau và lý do. Sau Leave, đọc lại trạng thái khóa, phiên, grant và thiết bị từ màn đối soát.

Trong rà soát quyền, tạo hoặc chọn snapshot, giao người phụ trách và hạn, ghi kết luận từng mục. Thu hồi thực tế phải được kiểm chứng trước đóng nhiệm vụ. Nếu có thay đổi ngoài snapshot, tạo/đối chiếu bằng chứng mới để tránh dùng ảnh chụp cũ đánh giá quyền hiện tại.''')
h('7.6. Hướng dẫn xử lý cảnh báo')
paras('''Admin mở Security, kiểm tra trạng thái giám sát rồi chọn cảnh báo. Đối chiếu request ID, thời điểm và tài khoản trước khi xác định nguyên nhân. Một thông báo vượt quyền có thể do thao tác nhầm hoặc quyền vừa thay đổi; cần đủ căn cứ trước biện pháp gây gián đoạn.

Chọn thao tác phù hợp: kết thúc phiên khi nghi lộ phiên; thu hồi thiết bị và phiên khi nghi khóa chấm công bị lạm dụng; khóa tài khoản khi cần cô lập. Nhập lý do, điều khoản và xác nhận. Đọc action/history sau xử lý, kiểm tra trạng thái nguồn và kiểm chứng; chỉ đóng sự cố khi backend xác nhận điều kiện. PARTIAL phải tiếp tục điều tra, không gửi lại liên tục.

Admin bị giới hạn nhiệm vụ cần nhiệm vụ còn hạn đúng phạm vi và xác thực gần đây. Hết hạn phải có quyết định mới của người có thẩm quyền; không sửa trực tiếp database để lấy lại toàn quyền. Auditor sử dụng quyền đọc/khuyến nghị theo scope, không dùng giao diện điều tra để thực thi hành động admin.''')
h('7.7. Bảng xử lý lỗi thường gặp')
table('Chẩn đoán lỗi và hướng xử lý',['Dấu hiệu','Cách kiểm tra','Cách xử lý phù hợp'],[
['Network changed','So IP hiện tại với origin đã cấu hình','Chạy ChangeNetwork; có thể cần đăng nhập lại'],['Origin rejected','Host, callback, issuer, build có cùng origin?','Dùng launcher đồng bộ; không bật wildcard'],['Access denied / Stop-Process','Tiến trình có đúng PID/start time không?','Dùng quyền đủ; không dừng mọi Node'],['DEVICE_POLICY_PENDING','Schema và cấu hình chính sách thiết bị','Operator kiểm migration; không reset dữ liệu'],['DEVICE_IDENTITY_DUPLICATE','Còn bản ghi hoạt động cùng định danh?','Dùng thiết bị đã liên kết hoặc xử lý thu hồi đúng bản ghi'],['QR invalid/hết hạn','Thời hạn, action, chủ tài khoản và trạng thái mã','Tạo mã mới có chủ ý, quét bằng thiết bị chính'],['Không mở camera','HTTPS, quyền site, camera đang dùng ở nơi khác','Cho phép camera; đóng ứng dụng chiếm camera; thử lại'],['Yêu cầu vị trí theo màn cũ','Có dùng build cũ/cache hoặc link cũ không?','Tải lại bản hiện hành; QR hiện không cần GPS'],['409 / mutation đã nhận','Version hoặc thao tác trước có thể đã ghi','Đọc lại dữ liệu và lịch sử trước lần gửi mới'],['503 / partial','IAM/LDAP/audit có sẵn sàng không?','Giữ trạng thái an toàn; xử lý nguồn rồi đối soát']])

ch(8,'Đánh giá, ý nghĩa và kết luận')
h('8.1. Kết quả đạt được')
paras('''Sản phẩm đã hình thành một hệ thống web thống nhất gồm công việc hằng ngày và quản trị bảo mật. Giá trị của đồ án không chỉ là đăng nhập qua Keycloak mà là liên kết danh tính, quyền hiệu lực, thiết bị, workflow và bằng chứng xử lý. Người quản trị có thể quan sát, đưa ra quyết định thủ công và kiểm tra kết quả trên cùng luồng nghiệp vụ.

Nhóm đã xử lý các vấn đề phát sinh có tính thực tế: đổi mạng làm lệch origin, QR còn ghim sau đổi trang, quản lý khóa thiết bị, sai số vị trí không phù hợp máy tính, test tự duyệt trái quy trình mới và bundle giao diện lớn. Mỗi thay đổi quan trọng có phân biệt yêu cầu sản phẩm với bảo đảm an toàn, đặc biệt quyết định bỏ GPS vẫn giữ ràng buộc khóa và chống replay.

Đợt cuối đã build và triển khai lại Copy-Dev, áp dụng migration có backup và kiểm tra dữ liệu sau cập nhật. Các bộ kiểm thử cô lập và ảnh UI giúp người đọc tái kiểm tra nhiều hành vi; phép đo localhost/HTTPS giúp xác nhận sản phẩm đang được phục vụ đúng bản build.''')
h('8.2. Ý nghĩa học thuật và ứng dụng')
paras('''Về kiến thức, đồ án nối các khái niệm IAM, federation, RBAC, MFA, chữ ký và audit với code có thể chạy. Về kỹ năng, nhóm thực hành quản lý thay đổi có dữ liệu, kiểm thử với fixture, phân tích lỗi bất đồng bộ và thiết kế UI cho nhiều kích thước màn hình. Về phương pháp, cách ghi nhận mức bằng chứng giúp tránh nhầm lẫn giữa thiết kế, mô phỏng và nghiệm thu thật.

Về khả năng ứng dụng, nguyên mẫu phù hợp minh họa quy trình quản trị nội bộ và đào tạo an ninh mạng. Muốn dùng để chấm công hoặc quản lý quyền doanh nghiệp, cần nghiệm thu thiết bị thật, yêu cầu pháp lý/quyền riêng tư của đơn vị, phục hồi, giám sát, năng lực tải và trách nhiệm vận hành. Báo cáo không đưa ra chứng nhận an toàn hoặc cam kết không có lỗ hổng.''')
h('8.3. Hạn chế và hướng phát triển ưu tiên')
table('Lộ trình phát triển sau đồ án',['Ưu tiên','Công việc','Tiêu chí hoàn thành đề xuất'],[
['P1','Nghiệm thu Safari/iPhone và hai máy thật','Quét vào/ra, replay, revoke, mất camera, ca đúng người'],['P1','Nghiệm thu LDAP/SSO và phiên','Khóa/mất nguồn/đổi nhóm, OTP và ghi nhớ có kiểm soát'],['P1','Sao lưu/phục hồi và checkpoint độc lập','Phục hồi cô lập; checksum; xác minh toàn vẹn và ID'],['P2','Bao phủ quyền từng endpoint','Danh mục route × vai trò × owner/group × trạng thái'],['P2','Phát cảnh báo có cursor bền vững','Đo độ trễ, reconnect, replay, không nhân đôi sự kiện'],['P2','Hardening triển khai','Secrets manager, phiên bản cố định, cập nhật, HTTPS production'],['P3','Thiết bị có attestation hoặc WebAuthn phù hợp','Thiết kế đe dọa và thử nghiệm riêng; không chỉ App ID'],['P3','Đánh giá hiệu năng và khả dụng','Tải đồng thời, độ trễ p95, dung lượng audit và phản hồi người dùng']])
h('8.4. Kết luận')
p('Đồ án đạt mục tiêu xây dựng nguyên mẫu IAM theo định hướng Zero Trust với Keycloak làm nền tảng xác thực và backend làm nơi kiểm soát nghiệp vụ. Sản phẩm có luồng chấm công gắn khóa thiết bị, quản lý danh tính/quyền và điều hành bảo mật dựa trên bằng chứng. Phạm vi được kiểm chứng đã được ghi rõ, cùng các khoảng trống cần tiếp tục nghiệm thu. Đây là cơ sở để nhóm bảo vệ kết quả môn học một cách có thể đối chiếu và phát triển tiếp hệ thống theo nhu cầu thực tế.')

page();h('TÀI LIỆU THAM KHẢO',1)
refs=[
('[1]','S. Rose, O. Borchert, S. Mitchell, S. Connelly, NIST SP 800-207: Zero Trust Architecture, 2020.','https://csrc.nist.gov/pubs/sp/800/207/final'),
('[2]','N. Sakimura, J. Bradley, N. Agarwal, RFC 7636: Proof Key for Code Exchange by OAuth Public Clients, 2015.','https://www.rfc-editor.org/rfc/rfc7636'),
('[3]','Keycloak, Server Administration Guide, tài liệu quản trị và LDAP federation.','https://www.keycloak.org/docs/latest/server_admin/index.html'),
('[4]','Nhóm đồ án, Chức năng theo vai trò và danh mục API; mã nguồn backend và shared, mốc tổng kết 14/12/2026.','docs/CHUC_NANG_VA_API.md'),
('[5]','Nhóm đồ án, Ngữ cảnh tiếp quản và kết quả triển khai localhost ngày 14/12/2026.','docs/PROJECT_CONTEXT.md'),
('[6]','Nhóm đồ án, Kiểm thử QR và chức năng mới ngày 12/12/2026.','docs/KIEM_THU_QR_2026_12_12.md'),
('[7]','Nhóm đồ án, Luồng Keycloak, thiết bị và cảnh báo; rà soát LDAP.','docs/LUONG_KEYCLOAK_THIET_BI_CANH_BAO.md; docs/RA_SOAT_LDAP_BAO_MAT_VA_LAN.md'),
('[8]','Nhóm đồ án, Vận hành quản trị nâng cao; tài liệu thiết kế ban đầu, trạng thái triển khai xem [5].','docs/VAN_HANH_QUAN_TRI_NANG_CAO.md'),
('[9]','Khoa Công nghệ thông tin – HUTECH, Biểu mẫu ĐACN (cập nhật 06/2019).','https://www.hutech.edu.vn/khoacntt/sinh-vien/bieu-mau/14576371-bieu-mau-dacn-cap-nhat-062019'),
('[10]','Khoa Công nghệ thông tin – HUTECH, [HK1 2026–2027] Thông báo kế hoạch thực hiện đồ án.','https://www.hutech.edu.vn/khoacntt/chung/14635310-hk1-2026-2027-thong-bao-ke-hoach-thuc-hien-do-an'),
('[11]','Nhóm đồ án, Bộ kiểm thử governance-control, QR và hồi quy; ảnh UI và log tổng kết.','backend/governance-control.test.js; .runtime/validation-control-final.log; .runtime/control-flow-tests.log'),
('[12]','Nhóm đồ án, Báo cáo tuần 8 và tuần 9; thông tin sinh viên và bằng chứng lịch sử.','word/baocaotuan8_leminhnhat_nguyenminhtuan.docx; word/baocaotuan9_leminhnhat_nguyenminhtuan.docx')]
refs.extend([
 ('[13]','OWASP Foundation, API Security Top 10 2023; tham khảo nhóm rủi ro, truy cập 15/12/2026.','https://owasp.org/www-project-api-security/'),
 ('[14]','OWASP Foundation, Application Security Verification Standard; khung tham khảo, chưa đánh giá cấp tuân thủ, truy cập 15/12/2026.','https://asvs.owasp.org/')])
for num,title,url in refs:p(f'{num} {title}\n{url}\n'+('Tài liệu công khai; ngày truy cập theo mục ghi nguồn.' if url.startswith('https') else 'Tài liệu nội bộ dự án; đường dẫn tương đối từ thư mục gốc.'),size=12)
page();h('PHỤ LỤC A. BẢN ĐỒ MÃ NGUỒN VÀ LUỒNG XỬ LÝ',1)
table('Nơi tra cứu chức năng',['Mã nguồn','Nội dung cần đọc'],[
['scripts/copy_dev_gateway.mjs','TLS, định tuyến, Host/origin và đường dẫn đăng nhập'],['shared/auth-controller.mjs; shared/auth.jsx; shared/sso.js','Trạng thái xác thực, phiên và phối hợp SSO'],['backend/app.js','Chuỗi middleware, quyền endpoint và đăng ký mô-đun'],['backend/keycloak-admin.js','Gọi IAM, đọc authority và trạng thái nguồn'],['backend/directory.js','Đồng bộ, job, lỗi nguồn và cảnh báo LDAP'],['backend/governance.js; scripts/process_governance.py','Workflow JCL, phê duyệt và operator LDAP'],['backend/device-policy.js; backend/device-api.js','App ID, primary, registry và quyền thiết bị'],['backend/attendance-qr.js; attendance-sessions.js','QR challenge, chữ ký, chống replay và nhiều ca'],['web-unified/src/AttendanceCamera.jsx; camera-qr.mjs','Vòng đời camera và giải mã QR'],['backend/security-response.js','Quy tắc cảnh báo, điều khoản và ứng phó'],['web-unified/src/SecurityLive.jsx','Polling, toast đỏ, gián đoạn giám sát'],['backend/governance-control.js; shared/ControlCenter.jsx','Task, mandate, recovery, đối soát và health'],['backend/audit-integrity.js; scripts/audit_checkpoint.cjs','Chuỗi hash và checkpoint bên ngoài'],['shared/api.mjs','Mã chống lặp mutation và xử lý phiên'],['scripts/start_shared.ps1; stop_shared.ps1','Build, mạng, khởi động và dừng an toàn'],['scripts/backup_copy_dev.py','Đóng gói sao lưu mã hóa; không mặc định đã kích hoạt']])
p('Cách lần theo một lỗi vượt quyền: đọc mã lỗi/request ID ở UI → handler backend/app.js hoặc mô-đun tương ứng → kiểm tra roles/scope/owner → event và quy tắc security-response → SecurityLive và hồ sơ sự cố → action/history/verification. Không chép raw token hoặc cookie vào báo cáo khi tái hiện.')
page();h('PHỤ LỤC B. KỊCH BẢN DEMO BẢO VỆ',1)
table('Kịch bản trình bày đề xuất 15–20 phút',['Thời lượng','Nội dung','Bằng chứng và lưu ý'],[
['2 phút','Bài toán, kiến trúc và vai trò','Sơ đồ Chương 3; không quảng cáo chứng nhận Zero Trust'],['2 phút','Form đăng nhập và hai khu vực giao diện','Ảnh thật login; phân biệt fixture UI'],['3 phút','Thiết bị chính/phụ và luồng QR','Dùng môi trường demo riêng; chưa gọi iPhone đã nghiệm thu'],['3 phút','Vượt quyền và cảnh báo đỏ','Tài khoản synthetic; code403 + request ID + alert'],['3 phút','Điều khoản và ứng phó thủ công','Không khóa người dùng vận hành để trình diễn'],['3 phút','JCL, review và nhiệm vụ admin','Người lập/duyệt độc lập; từ chối scope hết hạn'],['2 phút','Test, build, migration và giới hạn','Log tóm tắt, localhost và bảng chưa nghiệm thu']])
p('Nếu demo trực tiếp gặp lỗi, giữ nguyên thông báo và request ID; giải thích mức bằng chứng đã có bằng ảnh/log đã lưu. Không chỉnh chính sách quyền, bỏ MFA hoặc bỏ kiểm tra chữ ký để làm buổi demo trôi chảy. Các thao tác có tác động nguồn chỉ thực hiện trong môi trường demo đã được chuẩn bị và cho phép.')
h('Câu hỏi phản biện và luận điểm trả lời',2)
table('Các câu hỏi thường gặp',['Câu hỏi','Luận điểm trả lời'],[
['Tại sao cùng Wi-Fi chưa đủ?','Mạng là đường truyền, nhiều người dùng chung; không chứng minh danh tính/khóa/vị trí.'],['Bỏ GPS còn an toàn không?','Vẫn giữ quyền và khóa; nhưng không bảo đảm hiện diện, đã nêu rõ giới hạn nghiệp vụ.'],['Vì sao không tự ghi mật khẩu ở backend?','Giữ ranh giới xác thực Keycloak/OIDC, tránh nhân đôi trách nhiệm quản lý credential.'],['LDAP READ_ONLY thì sửa nhân viên thế nào?','Phân biệt nguồn danh tính với hồ sơ mở rộng; thay nguồn bằng operator theo workflow.'],['Hash chain có chống mọi sửa log không?','Không; cần checkpoint ngoài máy và quyền quản trị độc lập.'],['43 + 4 có phải 47 bài không?','Không; 4 governance-control đã nằm trong nhóm 43.'],['UI PASS có nghĩa hệ thống thật đạt không?','Không; fixture/ảnh minh họa và tích hợp live được ghi mức khác nhau.']])
page();h('PHỤ LỤC C. DANH MỤC MINH CHỨNG',1)
for item in manifest:
 p(item['figure'],True,size=12)
 p('Nguồn: '+item['source']+'\nPhạm vi: '+item['scope']+'\nSHA-256 bản sao: '+item['sha256'],size=10)
p('Các bản sao ảnh và tóm tắt log nằm tại word/minh_chung/tong_ket. File evidence-manifest.json liệt kê đường dẫn nguồn, hash và phạm vi để đối chiếu. Hash hỗ trợ nhận biết thay đổi tệp, không tự chứng minh nội dung ảnh là nghiệm thu đầu-cuối.')
page();h('PHỤ LỤC D. THÔNG TIN BIÊN SOẠN VÀ ĐỐI CHIẾU MẪU',1)
paras('''Thông tin sinh viên lấy từ báo cáo tuần 8–9: Lê Minh Nhật, MSSV 2380601546; Nguyễn Minh Tuấn, MSSV 2380602459; lớp 23DTHB7. Tên giảng viên Đinh Huỳnh Tuệ Tuệ, ngành Công nghệ thông tin và chuyên ngành An ninh mạng được xác nhận khi lập báo cáo. Tên học phần Đồ án chuyên ngành đối chiếu với báo cáo tuần 1. Báo cáo không tự thêm học hàm/học vị hoặc chữ ký của giảng viên.

Đã tra cứu trang Biểu mẫu ĐACN của Khoa CNTT HUTECH [9] và thông báo học kỳ [10]. Tệp ZIP đính kèm trên trang trường trả HTTP 403 trong lần tải ngày 14/12/2026, do đó chưa đối chiếu trực tiếp được mẫu cuốn báo cáo gốc. Bản này sử dụng bố cục báo cáo học thuật đầy đủ: bìa, bìa phụ, cảm ơn, cam kết minh chứng, trang nhận xét, tóm tắt, mục lục, danh mục, tám chương, tài liệu tham khảo và phụ lục.

Định dạng áp dụng: giấy A4, Times New Roman 13 cho nội dung, giãn dòng 1,3, lề trái 3 cm, phải 2 cm, trên/dưới 2,5 cm, bảng 11 pt; số trang La Mã cho phần đầu và số Ả Rập cho nội dung. Đây là cấu hình biên soạn, không được khẳng định là thông số đã xác minh từ ZIP của Khoa. Trước đóng quyển cần đối chiếu mẫu gốc, bổ sung các phiếu chính thức và chữ ký theo yêu cầu giảng viên; không tự tạo điểm hoặc chứng nhận thay cho nhà trường.

Nội dung báo cáo ưu tiên trạng thái tổng kết ngày 14/12/2026. Những tài liệu nguồn cũ có dòng “chưa triển khai” hoặc cơ chế vị trí trước đây được dùng như lịch sử; không áp dụng ngược lên phiên bản hiện hành. Chỉ giữ các kết quả có nguồn, không suy đoán tỷ lệ đóng góp cá nhân khi chưa có nhật ký phân công được xác nhận.''')

# Tách danh mục hình và bảng: Word dùng style riêng để tạo hai mục lục rõ ràng.
for style in ['Figure Caption','Table Caption']:
 if style not in doc.styles:
  from docx.enum.style import WD_STYLE_TYPE
  s=doc.styles.add_style(style,WD_STYLE_TYPE.PARAGRAPH);s.base_style=doc.styles['Caption'];s.font.name='Times New Roman';s.font.size=Pt(11)
for para in doc.paragraphs:
 if para.style.name=='Caption':para.style='Figure Caption' if para.text.startswith('Hình ') else 'Table Caption'
fig_index._p.clear();field(fig_index,'TOC \\h \\z \\t "Figure Caption,1"','Danh mục hình')
# Thêm danh mục bảng sau field danh mục hình, trước trang từ viết tắt.
from docx.text.paragraph import Paragraph
new=OxmlElement('w:p');fig_index._p.addnext(new);tp=Paragraph(new,fig_index._parent);tp.style='Heading 1';tp.add_run('DANH MỤC BẢNG');tp.paragraph_format.page_break_before=True
new2=OxmlElement('w:p');new.addnext(new2);bp=Paragraph(new2,fig_index._parent);field(bp,'TOC \\h \\z \\t "Table Caption,1"','Danh mục bảng')
settings=doc.settings.element;up=OxmlElement('w:updateFields');up.set(qn('w:val'),'true');settings.append(up)
# Dùng page-break-before thay đoạn rỗng chứa page break để tránh trang trắng.
for para in list(doc.paragraphs):
 if not para.text and para._p.xpath('.//w:br[@w:type="page"]'):
  nxt=para._p.getnext()
  if nxt is not None and nxt.tag==qn('w:p'):
   Paragraph(nxt,para._parent).paragraph_format.page_break_before=True
   para._p.getparent().remove(para._p)
for para in list(doc.paragraphs):
 if not para.text and not para._p.xpath('.//w:drawing | .//w:fldSimple | .//w:sectPr'):
  para._p.getparent().remove(para._p)
doc.save(OUT)
(EVIDENCE/'evidence-manifest.json').write_text(json.dumps({'date':'2026-12-15','figures':manifest,'source_level':'mixed; each figure explicitly labeled'},ensure_ascii=False,indent=2),encoding='utf-8')
summary={'output':str(OUT),'paragraphs':len(doc.paragraphs),'tables':len(doc.tables),'images':len(doc.inline_shapes),'figures':len(figs),'references':len(refs)}
(ASSETS/'build-summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(summary,ensure_ascii=True))

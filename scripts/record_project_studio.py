"""Record only this lab window. Commands are fixed, never taken from user input."""
from pathlib import Path
import ctypes as ct, ctypes.wintypes as wt, os, subprocess as sp, time, json, re, sys, tempfile
import tkinter as tk
from PIL import Image, ImageTk, ImageGrab, ImageDraw
root=Path(__file__).resolve().parents[1]
os.chdir(root)
work=Path(tempfile.mkdtemp(prefix="studio-",dir=root/'.runtime'))
os.environ['IAM_TEST_ROOT']=str(work)
print(work.name,flush=True)
ff='C:/Program Files/BlueStacks_nxt/ffmpeg.exe'
A=Path('word/minh_chung/tong_ket')
B=Path('word/minh_chung/tuan8/kiem_thu_20261204')
def pic(n):return next(A.glob(n+'*.png'))
def old(n):return B/(n+'.png')
def test(name):return 'node backend/'+name+'.test.js'
def group(name):return 'node --test-name-pattern='+name+' backend/security.test.js'
first=[
('Nhịp   /   Kiến trúc Zero Trust','Theo dõi một yêu cầu từ trình duyệt qua API đến nhật ký và hệ thống cảnh báo.',pic('03_01')),
('Danh tính   /   Đăng nhập','Keycloak xác thực người dùng. Ứng dụng sử dụng OIDC và PKCE để đăng nhập.',pic('04_01')),
('SSO   /   Kiểm tra phiên','Kiểm tra điều kiện chấp nhận JWT và phiên đăng nhập trong môi trường cô lập.',test('sso')),
('Workspace   /   Ngày làm việc','Nhân viên xem giờ làm, lịch sử và tình trạng chấm công cá nhân.',pic('06_01')),
('Chấm công   /   Bảng công','Kiểm tra ngày công trước khi gửi đề nghị điều chỉnh cho quản lý.',old('employee-bang-cong')),
('Phê duyệt   /   Phạm vi nhóm','Kiểm tra tác động của quyết định duyệt hoặc từ chối đơn lên bảng công.',group('REQ-')),
('Thiết bị   /   Đăng ký','Nhân viên đặt tên cho thiết bị dùng để chấm công.',old('employee-dang-ky-thiet-bi')),
('Thiết bị   /   Chờ duyệt','Thiết bị mới ở trạng thái PENDING trong lúc chờ xét duyệt.',old('employee-thiet-bi-pending')),
('Thiết bị   /   Thu hồi','Sau khi thu hồi, danh sách hiển thị trạng thái REVOKED.',old('employee-thiet-bi-thu-hoi')),
('Chấm công trên điện thoại','Camera đọc mã QR. Chính sách xác minh phụ thuộc cấu hình triển khai.',pic('06_05')),
('QR   /   Chống sử dụng lại','Kiểm thử mã hết hạn, mã đã sử dụng và ràng buộc với thiết bị.',test('attendance-qr')),
('Web B   /   Trung tâm bảo mật','Quản trị viên theo dõi sự cố và các mục cần xử lý.',pic('06_02')),
('Quản trị   /   Vòng đời danh tính','Theo dõi yêu cầu cấp quyền, thay đổi công việc hoặc ngừng quyền truy cập.',pic('06_08')),
('Tài khoản   /   Phân quyền','Chạy kiểm thử quản lý tài khoản và phiên với dịch vụ danh tính giả lập.',test('operations')),
('Quản trị   /   Rà soát quyền','Đối chiếu nhiệm vụ hiện tại trước khi quyết định giữ hoặc thu hồi quyền.',pic('06_09')),
('Kiểm soát   /   Phê duyệt','Xác minh các điều kiện quản trị và tính toàn vẹn của nhật ký trong bộ kiểm thử.',test('governance-control')),
('Kiểm thử truy cập trái quyền','Nhân viên bị từ chối khi mở khu vực chỉ dành cho quản trị hoặc kiểm toán.',old('employee-tu-choi-quyen')),
('PowerShell   /   Giả mạo danh tính','Kiểm tra phản hồi khi thiếu thông tin xác thực, sai chữ ký hoặc sai thông tin cấp quyền.',group('AUTH')),
('PowerShell   /   Vượt quyền chức năng','Nhân viên, quản lý và kiểm toán viên thử thực hiện thao tác vượt phạm vi được cấp.',group('RBAC')),
('PowerShell   /   Truy cập chéo','Kiểm tra giới hạn xem dữ liệu người khác, duyệt chéo nhóm và tự duyệt đơn.',group('IDOR')),
('PowerShell   /   Dữ liệu chấm công','Kiểm tra chấm công trùng, sai thứ tự và dữ liệu do ứng dụng khách tự khai báo.',group('ATT-')),
('PowerShell   /   Tranh chấp đồng thời','Hai quyết định cạnh tranh phải được kiểm soát để trạng thái cuối nhất quán.',group('RACE-')),
('Tiếp theo   /   19 tình huống trên Chrome','Xem từng lần nhập, gửi yêu cầu và đối chiếu mã HTTP trên backend cô lập.',pic('05_01'))]
last=[
('Điều tra   /   Cảnh báo mức cao','Cảnh báo vượt quyền xuất hiện trong SecurityLive. Kiểm tra bằng chứng trước khi xử lý.',pic('06_07')),
('Nhật ký   /   Đối chiếu sự kiện','Đối chiếu mốc thời gian, người thực hiện và kết quả cho phép hoặc từ chối.',old('admin-nhat-ky')),
('PowerShell   /   Dấu vết kiểm toán','Kiểm tra cơ chế ghi nhật ký qua các tình huống trong bộ audit.',test('audit')),
('Phát hiện   /   Phân loại hành vi','Kiểm thử bộ phân loại và cách tính chỉ số với dữ liệu giả lập.', 'python tests/test_detection.py -v'),
('Sự cố   /   Điều tra và bằng chứng','Kiểm tra logic nghiệp vụ của hồ sơ sự cố và liên kết sự kiện.',test('incidents')),
('Ứng phó   /   Xác nhận thủ công','Kiểm tra đúng đối tượng, bằng chứng và điều khoản trước khi ghi nhận hành động.',pic('06_12')),
('PowerShell   /   Xử lý cảnh báo','Xác minh quyền xử lý, chống lặp thao tác và kết quả khi dịch vụ danh tính gặp lỗi.',test('security-response')),
('PowerShell   /   Thu hồi phiên','Kiểm thử trạng thái sau khi khóa, mở lại tài khoản hoặc thu hồi phiên thử nghiệm.',group('SESSION-')),
('MFA và quản trị truy cập','Kiểm thử MFA, quy trình cấp quyền, đồng bộ danh tính và thu thập sự kiện.',test('week5-10')),
('Tổng kết   /   Phạm vi đã kiểm chứng','Các bài kiểm thử dùng dữ liệu tạm. Chưa nghiệm thu máy thứ hai, LDAP, SSO hoặc thiết bị thật.',None)]
def run(cmd):
 if cmd not in [x[2] for x in first+last if isinstance(x[2],str)]:raise ValueError()
 p=sp.run(['powershell.exe','-NoProfile','-NonInteractive','-Command',cmd+'; exit $LASTEXITCODE'],stdout=sp.PIPE,stderr=sp.STDOUT,creationflags=sp.CREATE_NO_WINDOW,timeout=55)
 lines=p.stdout.decode('utf8','replace').splitlines()
 names=[s for s in lines if re.match(r'^ok \d+ - |^test_\w+ ',s)]
 n=next((int(s.split()[-1]) for s in lines if re.fullmatch('# pass [0-9]+',s)),len(names))
 if p.returncode or not n or any(s.startswith(('not ok','# SKIP')) for s in lines):raise RuntimeError(cmd)
 return n,[s.split(' (')[0][:86] for s in names[:6] if not re.search(r'Bearer |[A-Za-z0-9_-]{32}\.',s)]
if '--check' in sys.argv:
 for _,_,c in first+last:
  if isinstance(c,str):print(c,run(c)[0],flush=True)
  elif c:assert c.exists()
 sys.exit()
u=ct.windll.user32
u.SetProcessDPIAware()
w=tk.Tk()
w.overrideredirect(True)
w.geometry('1200x720+30+25')
w.attributes('-topmost',True)
w.title('Nhịp • Phòng kiểm thử cô lập')
bg='#0b2035'; teal='#67ead0'
canvas=tk.Canvas(w,width=1200,height=720,bg=bg,highlightthickness=0)
canvas.pack()
w.update()
hwnd=u.GetAncestor(w.winfo_id(),2)
u.SetForegroundWindow(hwnd)
w.focus_force()
cursor=wt.POINT()
u.GetCursorPos(ct.byref(cursor))
start=(cursor.x,cursor.y)
running=True
def stop(e):
 global running
 running=False
w.bind('<Escape>',stop)
def label(x,y,s,size=16,colour='white',weight='normal',family='Segoe UI'):
 return canvas.create_text(x,y,text=s,font=(family,-size,weight),fill=colour,anchor='nw')
def grab(n=1,pressed=False):
 w.update()
 if not running:raise KeyboardInterrupt()
 im=ImageGrab.grab(window=hwnd)
 assert im.size==(1200,720),im.size
 u.GetCursorPos(ct.byref(cursor))
 x=cursor.x-w.winfo_rootx();y=cursor.y-w.winfo_rooty()
 pen=ImageDraw.Draw(im,'RGBA')
 r=23 if pressed else 16
 pen.ellipse((x-r,y-r,x+r,y+r),outline='#f6af26',width=3,fill=(255,160,20,140 if pressed else 42))
 pen.polygon([(x,y),(x+3,y+25),(x+9,y+19),(x+15,y+30),(x+20,y+27),(x+15,y+16),(x+24,y+15)],fill=bg,outline='white',width=2)
 if frames[0]==0:im.save(work/(part+'-start.png'))
 data=im.tobytes()
 for _ in range(n):encoder.stdin.write(data)
 frames[0]+=n
def button(x,y,title,width=158):
 canvas.create_rectangle(x,y,x+width,y+42,fill='#1764b5',outline='#5297de')
 label(x+14,y+8,title,18,'white','bold')
 return x+width-19,y+21
def hit(e):
 global clicked
 clicked=(e.x,e.y)
canvas.bind('<ButtonRelease-1>',hit)
def click(pos):
 global clicked
 x,y=pos
 u.GetCursorPos(ct.byref(cursor))
 a,b=cursor.x,cursor.y
 X,Y=x+w.winfo_rootx(),y+w.winfo_rooty()
 for j in range(1,8):
  t=j/7
  if not u.SetCursorPos(round(a+(X-a)*t),round(b+(Y-b)*t)):raise RuntimeError('desktop')
  grab()
 w.update()
 u.GetCursorPos(ct.byref(cursor))
 for _ in range(25):
  if (cursor.x,cursor.y)==(X,Y) and u.GetAncestor(u.WindowFromPoint(cursor),2)==hwnd:break
  time.sleep(.12)
  w.update()
  if not running or not w.winfo_viewable():raise RuntimeError('stopped')
  if u.GetAncestor(u.WindowFromPoint(wt.POINT(X,Y)),2)==hwnd:
   u.SetCursorPos(X,Y)
  u.GetCursorPos(ct.byref(cursor))
 else:raise RuntimeError('focus')
 clicked=None
 u.mouse_event(2,0,0,0,0)
 u.mouse_event(4,0,0,0,0)
 for _ in range(20):
  time.sleep(.01);w.update()
  if clicked:break
 if not clicked or abs(clicked[0]-x)>3 or abs(clicked[1]-y)>3:raise RuntimeError('click')
 grab(3,True)
def newvideo(part):
 return sp.Popen([ff,'-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s','1200x720','-r','10','-i','-','-vf','scale=1440:864','-c:v','libopenh264','-b:v','3500k','-g','25','-pix_fmt','yuv420p','-video_track_timescale','16000',str(work/(part+'.mp4'))],stdin=sp.PIPE,creationflags=sp.CREATE_NO_WINDOW)
stats=[];chapters=[]
try:
 for part,scenes in [('A',first),('B',last)]:
  if '--smoke' in sys.argv:scenes=[first[0],first[2]] if part=='A' else []
  if not scenes:break
  frames=[0];encoder=newvideo(part)
  try:
   for i,(title,desc,c) in enumerate(scenes):
    chapters.append([part,frames[0]/10,title])
    canvas.delete('all')
    label(32,16,'NHỊP    /    ZERO TRUST      •      '+('01   HỆ THỐNG VÀ KIỂM THỬ' if part=='A' else '03   ĐIỀU TRA VÀ PHÒNG THỦ'),17,teal,'bold')
    label(1080,16,f'{i+1:02}   /   {len(scenes):02}',18,teal)
    label(32,47,title,30,'white','bold')
    label(32,94,desc,19,'#d3e9fc')
    nextbtn=button(1007,658,'Tiếp theo' if i<len(scenes)-1 else 'Kết thúc')
    if isinstance(c,Path):
     im=Image.open(c).convert('RGB')
     im.thumbnail((1130,506),Image.Resampling.LANCZOS)
     photo=ImageTk.PhotoImage(im)
     canvas.create_image(600,386,image=photo)
     label(32,668,'TƯ LIỆU DỰ ÁN     /     Ảnh hoặc sơ đồ đã lưu     •     Không thao tác trên dịch vụ thật',17,teal)
     grab(48)
    elif c:
     canvas.create_rectangle(32,143,1165,630,fill='#05121f',outline='#37516b')
     label(58,163,'Windows PowerShell    /    Cửa sổ kiểm thử cô lập    •    Chỉ hiển thị kết quả đã lọc',18,teal,'bold')
     label(58,215,'PS >',22,teal,'bold','Consolas')
     canvas.create_rectangle(131,201,957,253,outline='#6285a2',fill='#0d2338')
     terminal=label(146,215,'',21,'#ffe299','normal','Consolas')
     go=button(981,206,'Chạy lệnh')
     label(32,668,'LỆNH CỐ ĐỊNH     /     Nhập tự động     •     PowerShell chạy cục bộ     •     Dữ liệu thử nghiệm',17,teal)
     grab(5)
     click((158,230))
     chars=[]
     def keypress(event):
      if event.char:chars.append(event.char)
     canvas.focus_set()
     canvas.bind('<KeyPress>',keypress)
     for j,ch in enumerate(c):
      symbol={' ':'space','-':'minus','.':'period','/':'slash','=':'equal','_':'underscore'}.get(ch,ch)
      canvas.event_generate('<KeyPress>',keysym=symbol)
      canvas.event_generate('<KeyRelease>',keysym=symbol)
      canvas.itemconfigure(terminal,text=''.join(chars)+'▏')
      if j%2==0:grab()
     canvas.unbind('<KeyPress>')
     if ''.join(chars)!=c:raise RuntimeError('input mismatch')
     canvas.itemconfigure(terminal,text=''.join(chars))
     click(go)
     status=label(58,284,'Đang chạy kiểm thử…',22,'#ffc679','bold')
     grab(9)
     count,lines=run(c)
     stats.append([c,count])
     canvas.itemconfigure(status,text=f'{count} ca đạt     /     0 ca thất bại',fill=teal)
     for k,s in enumerate(lines):
      label(58,337+41*k,s,19,'#e0eeff','normal','Consolas')
     grab(48)
    else:
     label(45,197,'KẾT QUẢ TRONG PHÒNG KIỂM THỬ',21,teal,'bold')
     label(45,254,f'{sum(n for _,n in stats)} lượt kiểm thử đạt qua {len(stats)} lệnh PowerShell',38,'white','bold')
     label(45,348,'19 / 19 phản hồi HTTP đúng dự kiến trong bản quay Chrome',28,'white')
     label(45,415,'6 mục cảnh báo   •   Quyền nhân viên giữ nguyên',26,teal)
     label(45,526,'Các bộ kiểm thử có thể bao phủ cùng một chức năng. Không cộng hai nhóm kết quả.',20,'#bed7ef')
     grab(80)
    click(nextbtn)
    print(part,i+1,frames[0],flush=True)
  finally:
   encoder.stdin.close()
   assert encoder.wait()==0
  (work/'stats.json').write_text(json.dumps(dict(stats=stats,chapters=chapters),ensure_ascii=False),encoding='utf8')
finally:
 if running and u.GetAncestor(u.WindowFromPoint(cursor),2)==hwnd:u.SetCursorPos(*start)
 w.destroy()



import {readNotification} from './routes.mjs';
import {createApi} from '../../shared/api.mjs';
import React, { useEffect, useRef, useState } from 'react';
import keycloak,{fixedCallback} from './keycloak.js';
import {deviceKeyStore} from './device-key-store.mjs';
import {sessionIdentity} from './device-enrollment.mjs';
import {signedPunch} from './attendance-proof.mjs';
import QRCode from '../vendor/qr-matrix.mjs';
import AttendanceQr from './AttendanceQr.jsx';
import AttendanceCamera from './AttendanceCamera.jsx';
import {confirmAttendanceQr as signAttendanceQr} from './attendance-confirm.mjs';
import {scanOutcome} from './attendance-scan.mjs';
import AttendanceLocation from './AttendanceLocation.jsx';
import Icon from '../../shared/icons.jsx';
import AdminHome from './AdminHome.jsx';
import {AttendanceTable,MyRequests,TeamWorkspace} from './WorkspacePanels.jsx';
import {correctionProblem} from './workspace.mjs';
import './workspace.css';
import {Frame,useSection,FeatureGrid,Dialog} from '../../shared/ui.jsx';
import {AccountsPanel,ActionsPanel,IdentityCard,AccountDialog,AlertDialog} from '../../shared/admin.jsx';
import {NotificationBell,RemoteExplorer,EmployeeDialog,PersonalProfile,SecurityInsights} from '../../shared/operations.jsx';
import {WorkspaceCalendar,WorkspaceInsights,RoleOverview,ReconciliationPanel} from '../../shared/week5.jsx';
import {AccessWorkspace,AccessApprovals} from '../../shared/governance.jsx';

const API = import.meta.env.VITE_API_URL;
const SECURITY_URL='#/security/overview';
const APP_URL=new URL(import.meta.env.BASE_URL,window.location.origin).href;
const tz = 'Asia/Ho_Chi_Minh';
const date = d => d ? new Date(d).toLocaleDateString('vi-VN',{timeZone:tz,day:'2-digit',month:'2-digit',year:'numeric'}) : '—';
const time = d => d ? new Date(d).toLocaleTimeString('vi-VN',{timeZone:tz,hour:'2-digit',minute:'2-digit'}) : '—';
const day = d => new Date(d.getTime()+7*3600000).toISOString().slice(0,10);
const hours = r => r.sessions?.length ? r.sessions.reduce((total,session)=>total+(session.check_out?Math.max(0,(new Date(session.check_out)-new Date(session.check_in))/3600000):0),0) : r.check_out ? Math.max(0,(new Date(r.check_out)-new Date(r.check_in))/3600000) : 0;

const api=createApi(keycloak,{baseUrl:API});

function Badge({children,tone=''}) { return <span className={`badge ${tone}`}>{children}</span>; }
function Modal({title,children,onClose,busy=false}) { return <Dialog title={title} onClose={onClose} busy={busy}>{children}</Dialog>; }

export default function App({onSignOut=()=>keycloak.logout({redirectUri:APP_URL})}) {
  const [tab,setTab]=useSection(),[profile,setProfile]=useState(null),[attendance,setAttendance]=useState({records:[],today:null}),[requests,setRequests]=useState([]),[team,setTeam]=useState({members:[],records:[],requests:[]}),[security,setSecurity]=useState({alerts:[],events:[],actions:[]}),[users,setUsers]=useState([]),[kc,setKc]=useState(null);
  const [month,setMonth]=useState(day(new Date()).slice(0,7)),[clock,setClock]=useState(new Date()),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[toast,setToast]=useState(''),[modal,setModal]=useState(null),[note,setNote]=useState(''),[sessionInvalid,setSessionInvalid]=useState(false);
  const [form,setForm]=useState({day:day(new Date(Date.now()-86400000)),checkIn:'08:00',checkOut:'17:00',reason:''});
  const sequence=useRef(0),mutation=useRef(false),qrPolling=useRef(false),qrIssuing=useRef(false);
  const [dataReady,setDataReady]=useState(false);
  const [toastWarning,setToastWarning]=useState(false);
  const [shareLocation,setShareLocation]=useState(true),[attendanceQr,setAttendanceQr]=useState(null);
  const copyDevQr=import.meta.env.VITE_ATTENDANCE_QR_ENABLED==='true';
  const qrAttendanceEnabled=copyDevQr||Boolean(fixedCallback);
  const role=profile?.role || '', isAdmin=role==='admin', canTeam=['admin','manager'].includes(role),canSecurity=['admin','auditor'].includes(role);
  const tabs=[['overview','grid','Tổng quan'],['checkin','clock','Chấm công'],['attendance','calendar','Bảng công của tôi'],['requests','file','Đơn điều chỉnh'],['access','shield','Quyền truy cập của tôi'],['profile','key','Hồ sơ & phiên của tôi'],...(canTeam?[['team','users','Quản lý nhóm'],['approvals','file','Duyệt quyền truy cập']]:[]),...(canSecurity?[['security','shield','Trung tâm bảo mật']]:[]),...(isAdmin?[['users','key','Tài khoản & truy cập']]:[])];
  function failure(e){setError(e.message);if(['SESSION_REVOKED','INVALID_TOKEN','ACCOUNT_DISABLED','SSO_SESSION_ENDED'].includes(e.code))setSessionInvalid(true);}
  async function load() {
    const seq=++sequence.current;setLoading(true);setDataReady(false);setError('');
    try {
      const me=await api('/api/profile');if(seq!==sequence.current)return;setProfile(me);
      const [a,c]=await Promise.all([api('/api/attendance?month='+month),api('/api/corrections')]);if(seq!==sequence.current)return;setAttendance(a);setRequests(c.requests);
      if(['team','overview'].includes(tab)&&['manager','admin'].includes(me.role)){const t=await api('/api/team?month='+month);if(seq===sequence.current)setTeam(t);}
      if((tab==='security'||(tab==='overview'&&me.role==='admin'))&&['admin','auditor'].includes(me.role)){
        const s=await api('/api/security');if(seq===sequence.current)setSecurity(s);
        try{const k=await api('/api/security/keycloak');if(seq===sequence.current)setKc(k);}catch(e){if(seq===sequence.current)setKc({connected:false,message:e.message});}
      }
      if(['users','security','overview'].includes(tab)&&me.role==='admin'){const u=await api('/api/admin/users');if(seq===sequence.current)setUsers(u.users);}
      if(seq===sequence.current)setDataReady(true);
    }catch(e){if(seq===sequence.current)failure(e);}finally{if(seq===sequence.current)setLoading(false);}
  }
  useEffect(()=>{load();return()=>{sequence.current++;};},[tab,month]);
  useEffect(()=>{setClock(new Date());if(tab!=='checkin'&&(tab!=='overview'||isAdmin))return;const t=setInterval(()=>setClock(new Date()),1000);return()=>clearInterval(t);},[tab,isAdmin]);
  useEffect(()=>{if(modal?.type!=='request')return;setClock(new Date());const timer=setInterval(()=>setClock(new Date()),30000);return()=>clearInterval(timer);},[modal?.type]);
  useEffect(()=>{if(!toast||toastWarning)return;const t=setTimeout(()=>setToast(''),6000);return()=>clearTimeout(t);},[toast,toastWarning]);
  async function perform(path,method,body,operation) {
    if(mutation.current||!dataReady)return;mutation.current=true;setBusy(true);setError('');
    try{const r=operation?await operation():await api(path,method,body);setModal(null);setNote('');if(path==='/api/corrections'&&method==='POST')setForm(f=>({...f,reason:''}));setToast(r.message || 'Đã cập nhật.');setToastWarning(r.status==='PARTIAL'||r.outcome==='MANUAL_REVIEW');await load();requestAnimationFrame(()=>document.getElementById('main-content')?.focus({preventScroll:true}));}catch(e){failure(e);}finally{mutation.current=false;setBusy(false);}
  }
  function punch(action){
    const path='/api/attendance/'+action;
    if(!fixedCallback)return perform(path,'POST',{});
    const consent=true, revision=sequence.current;
    return perform(path,'POST',null,()=>signedPunch({api,action,owner:profile.id,
      currentSession:()=>revision===sequence.current&&keycloak.authenticated?sessionIdentity(keycloak.tokenParsed):null,
      keys:deviceKeyStore(window.indexedDB),shareLocation:consent,getLocation:()=>navigator.geolocation}));
  }
  async function issueAttendanceQr(action){
    if(qrIssuing.current)return;
    const revision=sequence.current,session=sessionIdentity(keycloak.tokenParsed);
    qrIssuing.current=true;setError('');setAttendanceQr(null);
    try {
      const location=null;
      const result=await api('/api/attendance/qr','POST',{action,location});
      if(revision!==sequence.current||session!==sessionIdentity(keycloak.tokenParsed))return;
      const code=new QRCode(0,0),url=new URL('/attendance-scan',window.location.origin);
      url.hash='q='+result.token;code.addData(url.href);code.make();
      setAttendanceQr({action,modules:code.modules,token:result.token,expiresAt:result.expiresAt});
    } catch(e) { failure(e); }
    finally { qrIssuing.current=false; }
  }
  async function confirmCurrentQr(scannedToken){
    const token=typeof scannedToken==='string'?scannedToken:attendanceQr?.token;
    if(mutation.current||!dataReady||!token||!copyDevQr)return;
    const revision=sequence.current;
    mutation.current=true;setBusy(true);setError('');
    try{
      const location=null;
      const result=await signAttendanceQr({api,token,owner:profile.id,location,
        currentSession:()=>revision===sequence.current&&keycloak.authenticated?sessionIdentity(keycloak.tokenParsed):null,
        keys:deviceKeyStore(window.indexedDB)});
      const outcome=scanOutcome(result);
      setAttendanceQr(null);setToast(outcome.message);setToastWarning(outcome.state!=='done');
      await load();
    }catch(e){failure(e);}
    finally{mutation.current=false;setBusy(false);}
  }
  useEffect(()=>{
    if(!copyDevQr||!attendanceQr)return;
    let active=true;
    const timer=setInterval(async()=>{
      if(qrPolling.current||mutation.current)return;
      qrPolling.current=true;
      try{
        const result=await api('/api/attendance/qr/status','POST',{token:attendanceQr.token});
        if(!active||mutation.current||result.qr.state==='open')return;
        if(result.qr.state==='review'){
          setAttendanceQr(null);setToast('Lượt quét đang cần xác minh thủ công; chưa ghi giờ công. Xem lý do và mã yêu cầu trên điện thoại, gửi quản lý đối soát.');setToastWarning(true);return;
        }
        const refreshed=await api('/api/attendance?month='+month);
        if(!active||mutation.current)return;
        setAttendance(refreshed);
        if(result.qr.state==='expired')await issueAttendanceQr(attendanceQr.action);
        else{
          setAttendanceQr(null);
          if(result.qr.state==='used'){setToast('Đã ghi nhận chấm công. Khi cần lượt tiếp theo, bấm tạo QR mới.');setToastWarning(false);}
        }
      }catch(e){if(active){setAttendanceQr(null);failure(e);}}
      finally{qrPolling.current=false;}
    },2000);
    return()=>{active=false;clearInterval(timer);};
  },[copyDevQr,attendanceQr?.token,month]);
  function open(value){setNote('');setError('');setModal(value);}
  const today=attendance.today,pending=requests.filter(r=>r.status==='pending').length;
  const worked=today?.sessions?.length?today.sessions.reduce((total,session)=>total+Math.max(0,((session.check_out?new Date(session.check_out):clock)-new Date(session.check_in))/3600000),0):today?Math.max(0,((today.check_out?new Date(today.check_out):clock)-new Date(today.check_in))/3600000):0;
  const nextAttendanceAction=today?.sessions?.some(session=>!session.check_out)?'check-out':'check-in';
  const last7=Array.from({length:7},(_,i)=>{const d=new Date(clock.getTime()-(6-i)*86400000);const r=(attendance.week || []).find(x=>x.day===day(d));return {label:d.toLocaleDateString('vi-VN',{weekday:'short',timeZone:tz}),value:r?hours(r):0};});
  const nav=(key)=>{setTab(key);setError('');};
  const descriptions={access:'Yêu cầu quyền có thời hạn, mở tài nguyên và xem lịch sử cá nhân',approvals:'Xét duyệt yêu cầu quyền theo nhóm được quản lý',profile:'Kiểm tra danh tính và quản lý phiên đăng nhập của bạn',checkin:'Ghi nhận giờ vào và kết thúc ca làm việc',overview:'Tổng hợp công việc và các mục cần xử lý',functions:'Tìm công cụ phù hợp với công việc của bạn',attendance:'Lọc, xem và xuất bảng công cá nhân',requests:'Gửi đề nghị và theo dõi kết quả điều chỉnh',team:'Xem nhóm, duyệt đơn và xuất bảng công',security:'Điều tra cảnh báo và đối chiếu nhật ký',users:'Tìm nhân viên và quản lý quyền truy cập'};
  const menu=[tabs[0],['functions','search','Tất cả chức năng'],...tabs.slice(1)].map(([id,icon,label])=>({id,icon,label,description:descriptions[id],group:['overview','functions'].includes(id)?'Không gian làm việc':['checkin','attendance','requests','profile','access'].includes(id)?'Công việc cá nhân':'Quản lý & điều hành',count:id==='requests'?pending:0}));
  useEffect(()=>{if(profile&&!menu.some(item=>item.id===tab))nav('overview');},[tab,profile?.role]);
  const apps=[{label:'Nhịp Workspace',description:'Chấm công, bảng công và quản lý nhóm.',href:APP_URL,icon:'clock',active:true,tone:'mint'},...(canSecurity?[{label:'Nhịp Security',description:'Cảnh báo, nhật ký và quản trị truy cập.',href:SECURITY_URL,icon:'shield',badge:'Admin / Kiểm toán',tone:'blue'}]:[])];
  async function managementSaved(result){setModal(null);setToast(result.message || 'Đã lưu kết quả điều tra.');setToastWarning(result.status==='PARTIAL');await load();requestAnimationFrame(()=>document.getElementById('main-content')?.focus({preventScroll:true}));}
  const requestProblem=correctionProblem(form,clock);
  function openNotification(item){return readNotification(api,item,'work',route=>{window.location.hash='/'+route;});}
  const display=profile?.name || keycloak.tokenParsed?.preferred_username || 'Bạn';
  if(!profile)return <Frame app="Workspace" profile={profile} items={menu} section={tab} onNavigate={nav} applications={apps} onRefresh={load} loading={loading} notifications={profile&&<NotificationBell api={api} onRead={openNotification}/>} onLogout={onSignOut}><div className="workspace-unavailable"><span className="empty-icon"><Icon name={error?'alert':'refresh'} size={28}/></span><h1>{error?'Chưa tải được không gian':'Đang tải không gian làm việc…'}</h1><p>{error || 'Đang xác nhận tài khoản và tải các chức năng của bạn.'}</p>{error&&<button className="ui-button" onClick={()=>sessionInvalid?keycloak.login():load()}>{sessionInvalid?'Đăng nhập lại':'Thử lại'}</button>}</div></Frame>;
  return <Frame app="Workspace" profile={profile} items={menu} section={tab} onNavigate={nav} applications={apps} onRefresh={load} loading={loading} notifications={profile&&<NotificationBell api={api} onRead={openNotification}/>} onLogout={onSignOut}>
    <div className="page-wrap">
      {error&&<div className="notice error" role="alert"><Icon name="alert"/><span>{error}</span>{sessionInvalid?<button onClick={onSignOut}>Đăng nhập lại</button>:<button disabled={busy||loading} onClick={load}>Thử tải lại</button>}</div>}
      {toast&&<div className={"notice "+(toastWarning?"warning":"success")} role="status"><Icon name={toastWarning?'alert':'check'}/><span>{toast}</span><button aria-label="Đóng thông báo" onClick={()=>setToast('')}>Đóng</button></div>}
      <div className="page-heading"><div><div className="eyebrow">{tab==='overview'?'MỖI NGÀY MỘT NHỊP TIẾN':tab==='security'?'QUAN SÁT · XÁC MINH · XỬ LÝ':'NHỊP WORKSPACE'}</div><h1>{tab==='overview'?(isAdmin?'Không gian quản trị':`Xin chào, ${display}.`):tab==='functions'?'Chọn chức năng':tabs.find(t=>t[0]===tab)?.[2]}</h1><p>{({profile:'Xem thông tin tài khoản và kết thúc phiên không còn sử dụng.',checkin:'Ghi nhận ca làm việc bằng thời gian được xác nhận tại máy chủ.',overview:isAdmin?'Sắp xếp công việc, theo dõi đội ngũ và xử lý từng việc rõ ràng.':'Sẵn sàng cho một ngày làm việc thật hiệu quả?',functions:'Các chức năng được sắp xếp theo quyền và công việc của bạn.',attendance:'Mọi giờ làm việc đều được ghi nhận rõ ràng.',requests:'Gửi đề nghị và theo dõi kết quả điều chỉnh công.',team:`Theo dõi công và duyệt đơn ${isAdmin?'toàn bộ nhân viên':'nhóm '+profile?.team}.`,security:'Theo dõi dấu hiệu bất thường và xử lý theo từng tài khoản.',users:'Quản lý phiên đăng nhập và bảo vệ tài khoản nhân viên.'})[tab] || descriptions[tab]}</p></div>
      {['overview','checkin','attendance','team'].includes(tab)&&<label className="month-picker"><Icon name="calendar" size={18}/><input aria-label="Tháng bảng công" type="month" required value={month} onChange={e=>{if(/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value))setMonth(e.target.value);}}/></label>}
      {tab==='requests'&&<button className="btn primary" disabled={busy||!dataReady} onClick={()=>open({type:'request'})}><Icon name="plus" size={18}/>Tạo đơn điều chỉnh</button>}</div>
      {loading&&<div className="workspace-loading" role="status"><Icon name="refresh" size={18}/>Đang cập nhật dữ liệu…<span>Các thao tác sẽ sẵn sàng khi tải xong.</span></div>}
      <div className="workspace-data" aria-busy={loading} inert={!dataReady||busy}>
      {tab==='overview'&&isAdmin&&<AdminHome profile={profile} users={users} team={team} security={security} identity={kc} onNavigate={nav} onReview={request=>open({type:'review',request,decision:'approved'})} securityUrl={SECURITY_URL}/>}
      {tab==='profile'&&<PersonalProfile profile={profile} api={api} onCurrentEnded={()=>keycloak.login()} onEnroll={()=>keycloak.login({action:'CONFIGURE_TOTP',redirectUri:APP_URL})}/>}
      {tab==='access'&&<AccessWorkspace api={api} revision={clock.toDateString()}/>}
      {tab==='approvals'&&canTeam&&<AccessApprovals api={api}/>}
      {tab==='overview'&&!isAdmin&&<RoleOverview profile={profile} team={team} onNavigate={nav}/>}
      {tab==='attendance'&&<WorkspaceCalendar api={api} month={month} revision={attendance.records}/>}
      {tab==='security'&&isAdmin&&<ReconciliationPanel api={api} canManage onChanged={load}/>}
      {tab==='functions'&&<><FeatureGrid items={menu.filter(i=>!['overview','functions'].includes(i.id))} onNavigate={nav}/>{canSecurity&&<><div className="ui-section-title"><h2>Không gian quản trị chuyên biệt</h2></div><FeatureGrid items={[{id:'security-app',label:'Nhịp Security',description:'Chuyển sang công cụ giám sát và quản trị chuyên biệt.',icon:'shield',href:SECURITY_URL,tone:'blue'}]} onNavigate={nav}/></>}</>}
      {((tab==='overview'&&!isAdmin)||tab==='checkin')&&<>
        {copyDevQr&&<AttendanceCamera onScan={confirmCurrentQr} disabled={busy||loading||sessionInvalid}/>}
        {fixedCallback&&!copyDevQr&&<AttendanceLocation checked={shareLocation} disabled review={attendance.latestReview}/>}
        {qrAttendanceEnabled&&<section className="panel attendance-qr-panel"><h2>Xác thực chấm công bằng QR</h2><p>Mã dùng một lần, tối đa 60 giây; chỉ tài khoản sở hữu và thiết bị đã liên kết mới được quét.</p>{attendanceQr?<AttendanceQr qr={attendanceQr} onConfirm={confirmCurrentQr} busy={busy||loading||sessionInvalid}/>:<p role="status">Tạo mã bằng nút chấm công bên dưới. Mã hết hạn sẽ được thay mới; sau khi ghi công, bạn chủ động tạo mã cho lượt tiếp theo.</p>}</section>}
        <div className="overview-grid"><section className="clock-card"><div className="clock-card-heading"><span className="soft-label"><span className="live-dot"/>CHẤM CÔNG HÔM NAY</span><Icon name="sun" size={26}/></div><div className="live-clock">{clock.toLocaleTimeString('vi-VN',{timeZone:tz,hour12:false})}<span>GMT+7</span></div><p className="clock-date">{clock.toLocaleDateString('vi-VN',{timeZone:tz,weekday:'long',day:'numeric',month:'long',year:'numeric'})}</p><div className="shift-row"><span>Ca hành chính</span><strong>08:00 — 17:00</strong></div><div className="punch-times"><div><small>Giờ vào</small><strong>{time(today?.sessions?.[0]?.check_in||today?.check_in)}</strong></div><span className="punch-line"/><div><small>Giờ ra gần nhất</small><strong>{time(today?.sessions?.length?today.sessions[today.sessions.length-1]?.check_out:today?.check_out)}</strong></div><div className="work-total"><small>Đã ghi nhận</small><strong>{worked.toFixed(1)}<em> giờ</em></strong></div></div>{copyDevQr?<button className="punch-button" disabled={busy||loading||sessionInvalid||!!attendanceQr} onClick={()=>issueAttendanceQr(nextAttendanceAction)}><Icon name={attendanceQr?'check':'arrow'}/>{attendanceQr?'Đang chờ quét mã QR':'Tạo QR chấm công '+(nextAttendanceAction==='check-in'?'vào':'ra')}</button>:<button className="punch-button" disabled={busy||loading||sessionInvalid||!!today?.check_out} onClick={()=>today?open({type:'checkout'}):punch('check-in')}><Icon name={today?.check_out?'check':'arrow'}/>{today?.check_out?'Đã hoàn thành hôm nay':today?'Chấm công ra':'Chấm công vào'}</button>}<span className="clock-footnote"><Icon name="shield" size={13}/>Giờ chấm công được xác nhận bởi máy chủ</span></section>
        <section className="day-card"><div className="section-title"><div><h2>Hôm nay của bạn</h2><p>Một nhịp làm việc, nhiều điều tốt đẹp.</p></div><Badge tone="green">{today?.check_out?'Hoàn tất':today?'Đang làm việc':'Chưa vào ca'}</Badge></div><div className="day-art" aria-hidden="true"><div className="art-orbit one"/><div className="art-orbit two"/><div className="art-disc"><Icon name="sun" size={44}/><span>Một ngày mới.<br/><b>Một nhịp tiến.</b></span></div><div className="art-star">✳</div><div className="art-square"/></div><div className="day-timeline"><div><span className={`timeline-dot ${today?'filled':''}`}/><strong>08:00</strong><span>Bắt đầu ngày làm việc</span>{today&&<Icon name="check" size={16}/>}</div><div><span className={`timeline-dot ${today?.check_out?'filled':''}`}/><strong>17:00</strong><span>Kết thúc ca hành chính</span></div></div></section></div>
        <WorkspaceInsights api={api} month={month} revision={attendance.records}/>
        <div className="bottom-grid"><section className="panel"><div className="section-title"><div><h2>Nhịp làm việc 7 ngày</h2><p>Thời lượng từ các ca đã kết thúc.</p></div><Badge>Giờ ghi nhận</Badge></div><div className="chart">{last7.map((d,i)=><div className="chart-col" key={i}><span>{d.value?d.value.toFixed(1)+'h':'—'}</span><div className="bar-track"><div className={`bar ${i===6?'current':''}`} style={{height:Math.max(3,Math.min(100,d.value/12*100))+'%'}}/></div><small>{d.label}</small></div>)}</div></section><section className="panel quick-panel"><div className="section-title"><h2>Cần điều chỉnh công?</h2><Icon name="file"/></div><p>Quên chấm công hoặc giờ ghi nhận chưa đúng? Gửi một đề nghị để quản lý kiểm tra.</p><button className="btn secondary" onClick={()=>open({type:'request'})}>Tạo đơn điều chỉnh<Icon name="arrow" size={17}/></button><div className="mini-note"><Icon name="shield" size={17}/><span>Mọi thay đổi đều cần được duyệt và lưu nhật ký.</span></div></section></div>
        <section className="panel recent-panel"><div className="section-title"><div><h2>Bảng công gần đây</h2><p>Dữ liệu cá nhân trong tháng đã chọn.</p></div><button className="text-button" onClick={()=>nav('attendance')}>Xem tất cả<Icon name="arrow" size={16}/></button></div><AttendanceTable rows={attendance.records.slice(0,5)} month={month}/></section>
      </>}
      {tab==='attendance'&&<section className="panel"><div className="section-title"><h2>Lịch sử chấm công</h2><Badge>{attendance.records.length} bản ghi</Badge></div><AttendanceTable rows={attendance.records} month={month}/></section>}
      {tab==='requests'&&<MyRequests requests={requests} disabled={busy||!dataReady} onCreate={()=>open({type:'request'})} onCancel={request=>open({type:'cancel',request})}/>}
      {tab==='team'&&canTeam&&<TeamWorkspace team={team} profile={profile} month={month} disabled={busy||!dataReady} onReview={(request,decision)=>open({type:'review',request,decision})} onMyRequests={()=>nav('requests')}/>}
      {tab==='security'&&<div className="workspace-security"><div className="workspace-security-intro"><Icon name="shield" size={24}/><div><strong>Kiểm tra hoạt động và xử lý có căn cứ.</strong><p>Tra cứu cảnh báo, đối chiếu truy cập và theo dõi kết quả xử lý.</p></div><a className="ui-button secondary small" href={SECURITY_URL}>Mở Security<Icon name="arrow" size={16}/></a></div><SecurityInsights api={api} canManage={isAdmin}/><RemoteExplorer api={api} kind="alerts" canManage={isAdmin} onInspect={alert=>setModal({type:'alert',alert})}/><RemoteExplorer api={api} kind="events"/><RemoteExplorer api={api} kind="logins"/><ActionsPanel actions={security.actions} users={users} canManage={isAdmin} onRetry={(user,action)=>setModal({type:'user',user,action})}/><IdentityCard identity={kc}/></div>}
      {tab==='users'&&isAdmin&&<AccountsPanel workspace users={users} onManage={user=>setModal({type:'user',user})} onDetails={user=>setModal({type:'employee',user})} onCreate={()=>setModal({type:'employee'})}/>}

      </div>
    </div>
    {modal&&['request','review'].includes(modal.type)&&<Modal title={modal.type==='request'?'Tạo đơn điều chỉnh':modal.decision==='approved'?'Duyệt đơn điều chỉnh':'Từ chối đơn'} busy={busy} onClose={()=>!busy&&setModal(null)}><form onSubmit={e=>{e.preventDefault();if(modal.type==='request'){const problem=correctionProblem(form,new Date());if(problem){setError(problem);return;}perform('/api/corrections','POST',{...form,reason:form.reason.trim()});}else perform('/api/corrections/'+modal.request.id,'PATCH',{decision:modal.decision,note:note.trim()});}}>
      {modal.type==='request'?<><p className="form-intro">Quản lý sẽ xem xét đề nghị trước khi bảng công được cập nhật.</p><label>Ngày cần điều chỉnh<input type="date" required value={form.day} min={day(new Date(clock.getTime()-31*86400000))} max={day(clock)} onChange={e=>setForm({...form,day:e.target.value})} disabled={busy}/></label><div className="form-grid"><label>Giờ vào<input type="time" required value={form.checkIn} onChange={e=>setForm({...form,checkIn:e.target.value})} disabled={busy}/></label><label>Giờ ra<input type="time" required value={form.checkOut} onChange={e=>setForm({...form,checkOut:e.target.value})} disabled={busy}/></label></div><label>Lý do điều chỉnh<textarea aria-describedby="correction-validation" required minLength={10} maxLength={500} value={form.reason} onChange={e=>setForm({...form,reason:e.target.value})} placeholder="Giải thích lý do cần điều chỉnh, tối thiểu 10 ký tự." disabled={busy}/></label><p className="workspace-character-count">{form.reason.length}/500 ký tự</p><p className="form-help" id="correction-validation">{requestProblem||'Thông tin hợp lệ để gửi đề nghị. Máy chủ sẽ kiểm tra lại thời gian và quyền truy cập.'}</p><p className="ui-form-help">Có thể gửi đề nghị cho 31 ngày gần nhất. Thời gian chỉ thay đổi sau khi được duyệt.</p></>:<><div className="workspace-review-summary"><strong>{modal.request.name}</strong><span>{modal.request.team}</span><p>{date(modal.request.day+'T00:00:00+07:00')} · {time(modal.request.check_in)} — {time(modal.request.check_out)}</p><p>{modal.request.reason}</p></div><label>Ghi chú duyệt đơn<textarea aria-label="Ghi chú duyệt đơn" required minLength={5} maxLength={300} value={note} onChange={e=>setNote(e.target.value)} placeholder="Ghi rõ căn cứ phê duyệt hoặc từ chối…" disabled={busy}/></label></>}
      {error&&<p className="form-error" role="alert">{error}</p>}<div className="ui-dialog-actions"><button type="button" className="ui-button secondary" disabled={busy} onClick={()=>setModal(null)}>Hủy</button><button className="ui-button" disabled={busy||(modal.type==='request'?!!requestProblem:note.trim().length<5)}>{busy?'Đang xử lý…':modal.type==='request'?'Gửi đề nghị':modal.decision==='approved'?'Duyệt & cập nhật':'Từ chối đơn'}</button></div></form></Modal>}
    {modal?.type==='checkout'&&<Modal title="Kết thúc ca làm việc?" busy={busy} onClose={()=>setModal(null)}><p>Giờ ra sẽ được ghi nhận theo thời gian máy chủ. Bạn không thể chấm công lại trong hôm nay; nếu cần sửa, hãy gửi đơn điều chỉnh.</p><div className="workspace-review-summary"><strong>Giờ vào: {time(today?.check_in)}</strong><p>Thời lượng tạm tính: {worked.toFixed(1)} giờ</p></div>{error&&<p className="form-error" role="alert">{error}</p>}<div className="ui-dialog-actions"><button className="ui-button secondary" disabled={busy} onClick={()=>setModal(null)}>Tiếp tục làm việc</button><button className="ui-button" disabled={busy||!dataReady} onClick={()=>punch('check-out')}>{busy?'Đang ghi nhận…':'Xác nhận chấm công ra'}</button></div></Modal>}
    {modal?.type==='cancel'&&<Modal title="Rút đơn điều chỉnh" busy={busy} onClose={()=>setModal(null)}><p>Bạn muốn rút đơn ngày {date(modal.request.day+'T00:00:00+07:00')}? Đơn đã rút sẽ không thể duyệt.</p>{error&&<p className="form-error" role="alert">{error}</p>}<div className="ui-dialog-actions"><button className="ui-button secondary" disabled={busy} onClick={()=>setModal(null)}>Giữ lại đơn</button><button className="ui-button danger" disabled={busy} onClick={()=>perform('/api/corrections/'+modal.request.id+'/cancel','POST',{})}>Xác nhận rút đơn</button></div></Modal>}
    {modal?.type==='employee'&&isAdmin&&<EmployeeDialog confirmChanges key={modal.user?.id || 'new'} user={modal.user} api={api} onClose={()=>setModal(null)} onSaved={managementSaved} onReauth={()=>keycloak.login({prompt:'login',maxAge:0,redirectUri:APP_URL})}/>}
    {modal?.type==='user'&&isAdmin&&<AccountDialog key={modal.user.id} user={modal.user} initialAction={modal.action} api={api} onClose={()=>setModal(null)} onSaved={managementSaved}/>}
    {modal?.type==='alert'&&<AlertDialog key={modal.alert.id} alert={modal.alert} canManage={isAdmin} api={api} onClose={()=>setModal(null)} onSaved={managementSaved} users={users} onManageUser={user=>setModal({type:'user',user})}/>}
  </Frame>;
}

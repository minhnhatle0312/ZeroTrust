import {readNotification} from './routes.mjs';
import {DetectionPanel} from '../../shared/detection.jsx';
import {CentralAudit} from '../../shared/central-audit.jsx';
import {createApi} from '../../shared/api.mjs';
import React,{useEffect,useRef,useState} from 'react';
import keycloak from './keycloak.js';
import Icon from '../../shared/icons.jsx';
import {appUrl} from '../../shared/sso.js';
import {Frame,useSection,Badge,FeatureGrid,StatCard,Empty} from '../../shared/ui.jsx';
import {AccountsPanel,IdentityCard,AccountDialog} from '../../shared/admin.jsx';
import {NotificationBell,RemoteExplorer,SecurityInsights,EmployeeDialog,PersonalProfile} from '../../shared/operations.jsx';
import {dateTime} from '../../shared/data.mjs';
import {SecurityAnalytics,AccessMatrix,ReconciliationPanel} from '../../shared/week5.jsx';
import {DirectoryPanel} from '../../shared/directory.jsx';
import {GovernancePanel,AccessApprovals} from '../../shared/governance.jsx';
import {IncidentDetail,IncidentList,EventIncidentLinks} from './IncidentWorkspace.jsx';
import {incidentRoute,readRoute,states,takeIncidentRoute} from './security-data.mjs';
import './security.css';
import SecurityCharts,{Presentation} from './SecurityCharts.jsx';
import ControlCenter from '../../shared/ControlCenter.jsx';
import Defense from './Defense.jsx';

const API=import.meta.env.VITE_API_URL;
const PORTAL='#/work/overview';
const api=createApi(keycloak,{baseUrl:API});

export default function App({onDenied,onSignOut=()=>keycloak.logout({redirectUri:appUrl()})}){
  const [route,navigate]=useSection(),incident=readRoute(route),section=incident?(incident.origin==='sqlite'?'alerts':'central-audit'):route;
  const [profile,setProfile]=useState(null),[data,setData]=useState({alerts:[],events:[],actions:[],openCount:0}),[users,setUsers]=useState([]),[identity,setIdentity]=useState(null);
  const [listOrigin,setListOrigin]=useState('sqlite');
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[toast,setToast]=useState(null),[modal,setModal]=useState(null),[updated,setUpdated]=useState(null),[autoRefresh,setAutoRefresh]=useState(true),[authEnded,setAuthEnded]=useState(false);
  const [presenting,setPresenting]=useState(false);
  useEffect(()=>{if(section!=='overview')setPresenting(false);},[section]);
  const sequence=useRef(0),isAdmin=profile?.role==='admin';
  const openIncident=(origin,id)=>navigate(incidentRoute(origin,id));
  const eventLinks=id=><EventIncidentLinks key={id} api={api} eventId={id} onOpen={openIncident}/>;
  useEffect(()=>{try{const pending=takeIncidentRoute(window.sessionStorage);if(pending)navigate(pending);}catch{}},[]);
  useEffect(()=>{const frame=requestAnimationFrame(()=>document.getElementById('main-content')?.focus({preventScroll:true}));return()=>cancelAnimationFrame(frame);},[route]);
  async function load(quiet=false){
    const seq=++sequence.current;if(!quiet)setLoading(true);setError('');
    try{
      const me=await api('/api/profile');if(seq!==sequence.current)return;setProfile(me);
      const [security,connection,accounts]=await Promise.all([api('/api/security'),api('/api/security/keycloak').catch(()=>({connected:false})),me.role==='admin'?api('/api/admin/users'):Promise.resolve({users:[]})]);
      if(seq===sequence.current){setData(security);setIdentity(connection);setUsers(accounts.users);setUpdated(new Date());}
    }catch(e){if(seq===sequence.current){if(e.status===403&&e.code==='DASHBOARD_ACCESS_DENIED')onDenied(e.message);else {setError(e.message);if(['SESSION_REVOKED','INVALID_TOKEN','SSO_SESSION_ENDED','ACCOUNT_DISABLED'].includes(e.code))setAuthEnded(true);}}}
    finally{if(seq===sequence.current)setLoading(false);}
  }
  useEffect(()=>{load();return()=>{sequence.current++;};},[]);
  useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(null),30000);return()=>clearTimeout(timer);},[toast]);
  useEffect(()=>{if(!autoRefresh)return;const timer=setInterval(()=>{if(document.visibilityState==='visible'&&!document.querySelector('dialog[open]'))load(true);},20000);return()=>clearInterval(timer);},[autoRefresh]);
  const items=[
    {id:'control',label:'Điều hành bảo mật',icon:'shield',group:'Giám sát & xử lý',description:'Phân công, đối soát danh tính, khôi phục thiết bị và nhiệm vụ quản trị'},
    {id:'overview',label:'Tổng quan',icon:'grid',group:'Không gian quản trị',description:'Công việc ưu tiên và tình trạng hệ thống'},
    {id:'functions',label:'Tất cả chức năng',icon:'search',group:'Không gian quản trị',description:'Tìm nhanh công cụ bạn cần'},
    {id:'alerts',label:'Cảnh báo',icon:'alert',count:data.openCount,group:'Giám sát & xử lý',description:'Tra cứu bằng chứng và lịch sử điều tra',tone:'amber'},
    {id:'defense',label:'Phòng vệ theo phiên',icon:'shield',group:'Giám sát & xử lý',description:'Tương quan hành vi và kiểm tra tính toàn vẹn nhật ký',tone:'blue'},
    {id:'detection',label:'Python Detection',icon:'alert',group:'Giám sát & xử lý',description:'Phân tích bất thường và đánh giá nhãn độc lập',tone:'purple'},
    {id:'central-audit',label:'Audit PostgreSQL',icon:'shield',group:'Giám sát & xử lý',description:'Tra cứu tập trung, cảnh báo và collector',tone:'mint'},
    {id:'events',label:'Nhật ký truy cập',icon:'file',group:'Giám sát & xử lý',description:'Tra cứu, lọc và xuất nhật ký truy cập',tone:'blue'},
    ...(isAdmin?[{id:'accounts',label:'Tài khoản',icon:'users',group:'Giám sát & xử lý',description:'Tìm nhân viên và quản lý quyền truy cập',tone:'purple'}]:[]),
    {id:'logins',label:'Đăng nhập & xác thực',icon:'key',group:'Giám sát & xử lý',description:'Xem sự kiện đăng nhập, IP và nguyên nhân thất bại',tone:'blue'},
    {id:'matrix',label:'Ma trận quyền',icon:'shield',group:'Giám sát & xử lý',description:'Đối chiếu User, Role, tài nguyên và phạm vi dữ liệu',tone:'blue'},
    {id:'actions',label:'Lịch sử xử lý',icon:'refresh',group:'Giám sát & xử lý',description:'Theo dõi các thao tác và kết quả đồng bộ',tone:'mint'},
    {id:'profile',label:'Hồ sơ & phiên của tôi',icon:'clock',group:'Tài khoản cá nhân',description:'Xem hồ sơ và kết thúc từng phiên đăng nhập'},
    {id:'directory',label:'Danh bạ LDAP',icon:'users',group:'Nguồn danh tính',description:'Xem danh tính LDAP, nguồn, trạng thái, nhóm và quyền'},
    {id:'federation',label:'Đồng bộ thư mục',icon:'refresh',group:'Nguồn danh tính',description:'Theo dõi đồng bộ LDAP, lỗi và các lượt xử lý'},
    {id:'directory-mapping',label:'Ánh xạ nhóm LDAP',icon:'grid',group:'Nguồn danh tính',description:'Đối chiếu LDAP Group, Keycloak Role và tài nguyên'},
    {id:'governance',label:'Vòng đời danh tính',icon:'users',group:'Quản trị quyền',description:'Quy trình gia nhập, thay đổi và nghỉ việc có phê duyệt',tone:'mint'},
    ...(isAdmin?[{id:'access-approvals',label:'Phê duyệt quyền',icon:'file',group:'Quản trị quyền',description:'Xét yêu cầu, cấp quyền có thời hạn và thu hồi'}]:[]),
    {id:'access-review',label:'Rà soát quyền',icon:'shield',group:'Quản trị quyền',description:'Lưu ảnh chụp quyền và ghi khuyến nghị kiểm toán'},
    {id:'grant-matrix',label:'Vai trò & quyền bổ sung',icon:'grid',group:'Quản trị quyền',description:'Ma trận nguồn danh tính, vòng đời và quyền có thời hạn'},
  ];
  useEffect(()=>{if(profile&&!items.some(i=>i.id===section))navigate('overview');},[section,profile?.role]);
  const applications=[{label:'Nhịp Workspace',description:'Chấm công, bảng công và quản lý nhóm.',href:PORTAL,icon:'clock',badge:'Công việc hằng ngày',tone:'mint'},{label:'Nhịp Security',description:'Cảnh báo, nhật ký và quản trị truy cập.',href:appUrl(),icon:'shield',active:true,tone:'blue'}];
  function manage(user,action){setModal({type:'account',user,action});}
  async function saved(result){setModal(null);setToast({text:result.message || 'Đã lưu kết quả điều tra.',partial:result.status==='PARTIAL'});await load();}
  const pending=data.actions.filter(a=>a.state==='partial').length;
  function openNotification(item){return readNotification(api,item,'security',route=>{window.location.hash='/'+route;});}
  const titles={directory:'Danh bạ LDAP',federation:'Đồng bộ thư mục','directory-mapping':'Ánh xạ nhóm LDAP',logins:'Đăng nhập & xác thực',profile:'Hồ sơ & phiên của tôi',overview:'Trung tâm an ninh',functions:'Chọn chức năng',alerts:'Điều tra cảnh báo',events:'Nhật ký truy cập',accounts:'Tài khoản & truy cập',actions:'Lịch sử xử lý'};
  const subtitles={directory:'Đối chiếu nguồn danh tính, nhóm và quyền được cấp.',federation:'Theo dõi tiến trình, trạng thái và lỗi đồng bộ LDAP.','directory-mapping':'Quan hệ giữa LDAP Group, Keycloak Role và tài nguyên ứng dụng.',logins:'Đối chiếu đăng nhập thành công, thất bại, ứng dụng và địa chỉ IP từ Keycloak.',profile:'Kiểm tra danh tính, phát hiện và kết thúc phiên không còn sử dụng.',overview:'Nắm rõ điều cần làm và xử lý từng việc với đầy đủ ngữ cảnh.',functions:'Các công cụ quản trị và giám sát, sắp xếp theo công việc của bạn.',alerts:'Tra cứu hồ sơ, bằng chứng và kết quả kiểm chứng đã ghi nhận.',events:'Tìm đúng hoạt động, đối chiếu kết quả và xuất dữ liệu cần thiết.',accounts:'Chọn nhân viên và quản lý quyền truy cập trong một luồng rõ ràng.',actions:'Xem thao tác đã thực hiện và tiếp tục các bước chưa đồng bộ.'};
  titles.detection='Python Anomaly Detection';subtitles.detection='Giải thích tín hiệu, đối chiếu nhãn và theo dõi chỉ số.';
  titles['central-audit']='Audit & Security Monitoring';subtitles['central-audit']='PostgreSQL, collector, truy vết và xử lý cảnh báo.';
  Object.assign(titles,{governance:'Vòng đời danh tính','access-approvals':'Phê duyệt quyền truy cập','access-review':'Rà soát quyền','grant-matrix':'Vai trò & quyền bổ sung'});
  Object.assign(subtitles,{governance:'Từ gia nhập đến nghỉ việc: từng thay đổi được phê duyệt, thực hiện và đối chiếu.','access-approvals':'Cấp quyền đúng phạm vi và thời hạn, từ chối hoặc thu hồi khi nhu cầu thay đổi.','access-review':'Kiểm tra quyền hiện có, ghi nhận cơ sở và khuyến nghị xử lý.','grant-matrix':'Đối chiếu vai trò, nguồn, trạng thái vòng đời và quyền ứng dụng có thời hạn.'});
  if(!updated)return <Frame app="Security" profile={profile} items={items} section={section} onNavigate={navigate} applications={applications} onRefresh={()=>load()} loading={loading} notifications={profile&&<NotificationBell api={api} onRead={openNotification}/>} onLogout={onSignOut}><div className="ui-empty"><span><Icon name={error?'alert':'refresh'} size={28}/></span><h1>{error?'Chưa tải được trung tâm an ninh':'Đang tải trung tâm an ninh…'}</h1><p>{error || 'Đang xác nhận tài khoản và tải dữ liệu giám sát.'}</p>{error&&<button className="ui-button" onClick={()=>authEnded?keycloak.login():load()}>{authEnded?'Đăng nhập lại':'Thử lại'}</button>}</div></Frame>;
  return <Frame app="Security" profile={profile} items={items} section={section} onNavigate={navigate} applications={applications} onRefresh={()=>load()} loading={loading} notifications={profile&&<NotificationBell api={api} onRead={openNotification}/>} onLogout={onSignOut}>
    {error&&<div className="ui-notice error" role="alert"><Icon name="alert" size={19}/><span>{error}</span><button onClick={()=>authEnded?keycloak.login():load()}>{authEnded?'Đăng nhập lại':'Thử lại'}</button></div>}
    {toast&&<div className={'ui-notice '+(toast.partial?'warning':'')} role="status"><Icon name={toast.partial?'alert':'check'} size={19}/><span>{toast.text}</span><button aria-label="Đóng thông báo" onClick={()=>setToast(null)}>Đóng</button></div>}
    <div className="ui-page-heading"><div><p className="ui-eyebrow">NHỊP SECURITY · {isAdmin?'KHÔNG GIAN QUẢN TRỊ':'KHÔNG GIAN KIỂM TOÁN'}</p><h1>{incident?'Hồ sơ sự cố bảo mật':section==='matrix'?'Ma trận quyền truy cập':titles[section] || items.find(item=>item.id===section)?.label || titles.overview}</h1><p>{incident?'Đối chiếu dữ liệu ghi nhận, nhận định điều tra và kết quả kiểm chứng.':section==='matrix'?'Đối chiếu tài khoản, vai trò và điều kiện truy cập tài nguyên.':subtitles[section] || items.find(item=>item.id===section)?.description}</p></div><div className="ops-live-status"><label><input type="checkbox" checked={autoRefresh} onChange={e=>setAutoRefresh(e.target.checked)}/> Tự cập nhật 20 giây</label><div className="security-updated"><Icon name="refresh" size={15}/><span>Tổng quan cập nhật<strong>{updated?dateTime(updated):'Đang kết nối…'}</strong></span></div></div></div>
    {incident&&<IncidentDetail key={route} api={api} origin={incident.origin} id={incident.id} canManage={isAdmin} profile={profile} users={users} onManageAccount={manage} onBack={()=>{setListOrigin(incident.origin);navigate('alerts');}}/>}
    {section==='overview'&&<>
      <section className="security-welcome zt-hero"><div>
        <Badge tone="green"><i className="status-dot"/>Danh tính đã xác thực</Badge>
        <h2>{data.openCount?data.openCount+' cảnh báo cần xem xét':'Hiện không có cảnh báo mở'}</h2>
        <p>Đối chiếu các quyết định truy cập và mức độ cảnh báo gần đây.</p>
        <div className="zt-hero-tools">
          <button className="ui-button" onClick={()=>navigate('alerts')}>Xem cảnh báo<Icon name="arrow" size={17}/></button>
          <button className="ui-button" onClick={()=>setPresenting(true)}><Icon name="grid" size={17}/>Trình chiếu số liệu</button>
        </div>
      </div><div className="security-welcome-art" aria-hidden="true"><div className="security-orbit"/><div className="security-orbit second"/><span><Icon name="shield" size={64}/></span><i className="security-art-tag"><Icon name="check" size={14}/>Truy cập được kiểm soát</i></div></section>
      <div className="ui-stats"><StatCard value={data.openCount} label="Cảnh báo đang mở" detail="Cần xem xét và điều tra" icon="alert" tone="amber" onClick={()=>navigate('alerts')}/><StatCard value={data.events.filter(e=>e.decision==='DENY').length} label="Yêu cầu bị từ chối" detail="Trong các sự kiện đã tải" icon="shield" tone="rose" onClick={()=>navigate('events')}/><StatCard value={isAdmin?users.length:data.events.length} label={isAdmin?'Tài khoản nhân viên':'Sự kiện gần đây'} detail={isAdmin?'Trong phạm vi quản trị':'Có thể tra cứu và đối chiếu'} icon={isAdmin?'users':'file'} tone="blue" onClick={()=>navigate(isAdmin?'accounts':'events')}/><StatCard value={pending} label="Chưa đồng bộ" detail="Thao tác cần kiểm tra lại" icon="refresh" tone="purple" onClick={()=>navigate('actions')}/></div>
      <SecurityCharts events={data.events} alerts={data.alerts} navigate={navigate}/>
      <div className="ui-section-title"><div><h2>Truy cập nhanh</h2><p>Đi thẳng đến công việc bạn cần xử lý.</p></div><button className="ui-link-button" onClick={()=>navigate('functions')}>Tất cả chức năng<Icon name="arrow" size={16}/></button></div><FeatureGrid items={items.filter(i=>['alerts','accounts','events'].includes(i.id))} onNavigate={navigate}/>
      <div className="security-overview-grid"><section className="ui-panel"><div className="ui-panel-heading"><div><h2>Cảnh báo gần đây</h2><p>Thông tin mới nhất để bắt đầu điều tra.</p></div><button className="ui-link-button" onClick={()=>navigate('alerts')}>Xem tất cả<Icon name="arrow" size={15}/></button></div>{data.alerts.length?<div className="security-alert-list">{data.alerts.slice(0,4).map(a=><button key={a.id} onClick={()=>openIncident('sqlite',a.id)}><span className={'admin-alert-icon '+a.severity}><Icon name="alert" size={19}/></span><span><strong>{a.kind}</strong><small>{a.username} · {dateTime(a.updated_at)}</small></span><Badge>{states[a.status]||a.status}</Badge><Icon name="arrow" size={15}/></button>)}</div>:<Empty title="Chưa có cảnh báo"/>}</section><IdentityCard identity={identity}/></div>
    </>}
    {section==='functions'&&<><div className="security-function-note"><Icon name="shield" size={19}/><span>{isAdmin?'Bạn có quyền quản trị và xử lý trong phạm vi được cấp.':'Bạn có quyền kiểm toán; gán nhãn và rà soát cho phép ghi theo chính sách hiện tại.'}</span></div><FeatureGrid items={items.filter(i=>!['overview','functions'].includes(i.id))} onNavigate={navigate}/><div className="ui-section-title"><h2>Không gian công việc</h2></div><FeatureGrid items={[{id:'portal',label:'Nhịp Workspace',description:'Quay lại chấm công và công việc cá nhân.',icon:'clock',href:PORTAL}]} onNavigate={navigate}/></>}
    {section==='overview'&&<><IncidentList api={api} onOpen={openIncident} compact/>
      <SecurityAnalytics api={api} revision={updated?.getTime()} renderSummary={presenting?remote=>
        <Presentation events={data.events} alerts={data.alerts} openCount={data.openCount} analytics={remote}
          updated={updated} loading={loading} error={error} refresh={()=>load()} close={()=>setPresenting(false)}/>:null}/>
      <SecurityInsights api={api} canManage={isAdmin} revision={updated?.getTime()} onChanged={()=>load()}/></>}
    {section==='defense'&&<Defense api={api} navigate={navigate} revision={updated?.getTime()}/>}
    {section==='detection'&&<DetectionPanel api={api} canManage={isAdmin} revision={updated?.getTime()} renderIncidentLinks={eventLinks}/>}
    {section==='central-audit'&&!incident&&<CentralAudit api={api} canManage={isAdmin} revision={updated?.getTime()} renderIncidents={()=><IncidentList api={api} initialOrigin="audit" onOpen={openIncident} revision={updated?.getTime()}/>} renderIncidentLinks={eventLinks}/>}
    {section==='matrix'&&<AccessMatrix api={api}/>}
    {section==='control'&&<ControlCenter api={api} profile={profile} onManage={user=>setModal({type:'employee',user})}/>}
    {['directory','federation','directory-mapping'].includes(section)&&<DirectoryPanel api={api} canManage={isAdmin} view={section==='federation'?'sync':section==='directory-mapping'?'mappings':'users'} revision={updated?.getTime()}/>}
    {['governance','access-review','grant-matrix'].includes(section)&&<GovernancePanel key={section} api={api} profile={profile} view={section==='access-review'?'reviews':section==='grant-matrix'?'matrix':'workflows'} revision={updated?.getTime()}/>}
    {section==='access-approvals'&&isAdmin&&<AccessApprovals api={api} revision={updated?.getTime()}/>}
    {section==='profile'&&<PersonalProfile api={api} profile={profile} onCurrentEnded={()=>keycloak.login()} onEnroll={()=>keycloak.login({action:'CONFIGURE_TOTP',redirectUri:appUrl()})}/>}
    {section==='logins'&&<><SecurityInsights api={api} canManage={isAdmin} revision={updated?.getTime()} onChanged={()=>load()}/><RemoteExplorer api={api} kind="logins" revision={updated?.getTime()}/></>}
    {section==='alerts'&&!incident&&<IncidentList key={listOrigin} api={api} initialOrigin={listOrigin} onOpen={openIncident} revision={updated?.getTime()}/>}
    {section==='events'&&<RemoteExplorer api={api} kind="events" revision={updated?.getTime()}/>}
    {section==='accounts'&&isAdmin&&<><div className="security-account-summary"><Badge tone="green">{users.filter(u=>!u.disabled).length} đang hoạt động</Badge><Badge tone="rose">{users.filter(u=>u.disabled).length} đang khóa</Badge><span>Tài khoản quản trị được quản lý riêng tại Keycloak.</span></div><AccountsPanel users={users} onManage={manage} onDetails={user=>setModal({type:'employee',user})} onCreate={()=>setModal({type:'employee'})}/></>}
    {section==='actions'&&<ReconciliationPanel api={api} canManage={isAdmin} revision={updated?.getTime()} onChanged={()=>load()}/>}
    {modal?.type==='employee'&&<EmployeeDialog key={modal.user?.id || 'new'} user={modal.user} api={api} onClose={()=>setModal(null)} onSaved={saved} onReauth={()=>keycloak.login({prompt:'login',maxAge:0,redirectUri:appUrl()})}/>}
    {modal?.type==='account'&&isAdmin&&<AccountDialog key={modal.user.id} user={modal.user} initialAction={modal.action} api={api} onClose={()=>setModal(null)} onSaved={saved}/>}

  </Frame>;
}

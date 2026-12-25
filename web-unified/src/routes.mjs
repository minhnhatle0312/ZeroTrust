import {readRoute} from './security-data.mjs';
const staff=['employee','manager','admin','auditor'],security=['admin','auditor'];
const work=[['overview','Tổng quan','grid'],['news', 'Bản tin', 'file'],['meetings', 'Lịch họp', 'calendar'],['chat', 'Trò chuyện', 'users'],['lab', 'Diễn tập bảo mật', 'shield'],['checkin','Chấm công','clock'],['attendance','Bảng công','calendar'],['requests','Đơn điều chỉnh','file'],['profile','Hồ sơ cá nhân','users'],['access','Quyền của tôi','shield'],['devices','Thiết bị của tôi','key']];
const securityPages=[['overview','Tổng quan bảo mật','shield'],['defense','Phòng vệ theo phiên','shield'],['control','Điều hành bảo mật','shield'],['alerts','Sự cố & cảnh báo','alert'],['detection','Detection','alert'],['central-audit','Audit tập trung','shield'],['events','Nhật ký truy cập','file'],['logins','Đăng nhập','key'],['matrix','Ma trận quyền','grid'],['actions','Lịch sử xử lý','refresh'],['directory','Danh bạ LDAP','users'],['federation','Đồng bộ LDAP','refresh'],['directory-mapping','Ánh xạ LDAP','grid'],['governance','Vòng đời danh tính','users'],['access-review','Rà soát quyền','shield'],['grant-matrix','Quyền bổ sung','grid']];
export function navigation(role){
 if(!staff.includes(role))return [];
 const item=(area,group)=>([id,label,icon])=>({id:area+'/'+id,label,icon,group});
 return [...work.map(item('work','Cá nhân')),
  ...(['manager','admin'].includes(role)?[['roster','Quản lý chấm công','calendar'],['team','Quản lý nhóm','users'],['approvals','Duyệt quyền','file']].map(item('work','Quản lý')):[]),
  ...(role==='admin'?[{id:'work/users',label:'Quản trị nhân sự',icon:'users',group:'Quản lý'}]:[]),
  ...(security.includes(role)?securityPages.map(item('security','Giám sát & bảo mật')):[])];
}
export function resolveRoute(hash,role){
 let route=String(hash||'').replace(/^#\/?/,'')||'work/overview';
 if(route==='work/security')route='security/overview';
 const items=navigation(role);
 const allowed=items.some(item=>item.id===route)||staff.includes(role)&&['work/functions','work/enroll'].includes(route)||
  security.includes(role)&&(['security/functions','security/profile'].includes(route)||route.startsWith('security/')&&!!readRoute(route.slice(9)))||
  role==='admin'&&['security/accounts','security/access-approvals'].includes(route);
 if(!allowed)return {allowed:false,area:'work',section:'overview',route};
 const slash=route.indexOf('/');return {allowed:true,area:route.slice(0,slash),section:route.slice(slash+1),route};
}
export function notificationRoute(area,section,role){
 if(!['work','security'].includes(area)||typeof section!=='string'||!/^[a-z-]+$/.test(section))return null;
 let destination=area+'/'+section;
 if(section==='governance')destination='security/governance';
 else if(area==='work'&&section==='alerts')destination='security/overview';
 else if(area==='security'&&['requests','team','access'].includes(section))destination='work/'+section;
 else if(area==='security'&&section==='approvals')destination='security/access-approvals';
 const resolved=resolveRoute(destination,role);
 return resolved.allowed?resolved.route:null;
}

export async function readNotification(api,item,area,navigate){
 const profile=await api('/api/profile');
 const destination=notificationRoute(area,item.section,profile.role);
 if(!destination)throw Error('Bạn không có quyền mở đích của thông báo này.');
 await api('/api/notifications/'+encodeURIComponent(item.id)+'/read','PATCH',{});
 navigate(destination);
}

export function safeReturnRoute(hash){return typeof hash==='string'&&hash.startsWith('#/')&&resolveRoute(hash,'admin').allowed;}

// A known forbidden page must exercise the server guard too. Unknown URLs do
// not invent incidents, and the probe never submits a business mutation.
export function deniedRouteProbe(hash,role){
 const route=resolveRoute(hash,role);
 if(route.allowed||!resolveRoute(hash,'admin').allowed)return null;
 if(['work/users','security/accounts','security/access-approvals'].includes(route.route))return '/api/admin';
 if(route.route.startsWith('security/'))return '/api/security';
 if(['work/roster','work/team','work/approvals'].includes(route.route))return '/api/manager';
 return null;
}

import {MeetingReminder} from './MeetingCalendar.jsx';
import React,{Suspense,lazy,useEffect,useState} from 'react';
const Workspace=lazy(()=>import('./Workspace.jsx'));
const Security=lazy(()=>import('./Security.jsx'));
import keycloak from './keycloak.js';
import {createApi} from '../../shared/api.mjs';
import {SectionContext,FrameContext} from '../../shared/ui.jsx';
import {navigation,resolveRoute,deniedRouteProbe} from './routes.mjs';
const DeviceRegistryPage=lazy(()=>import('./Devices.jsx').then(m=>({default:m.DeviceRegistryPage})));
const PhoneEnrollment=lazy(()=>import('./Devices.jsx').then(m=>({default:m.PhoneEnrollment})));
import {mobileOrigin,sessionIdentity} from './device-enrollment.mjs';
import SecurityLive from './SecurityLive.jsx';
import {OwnAvatarProvider} from '../../shared/OwnAvatar.jsx';
export const phoneOrigin=mobileOrigin({
 publicOrigin:import.meta.env.VITE_DEVICE_ENROLLMENT_ORIGIN,currentOrigin:window.location.origin,
 identityUrl:import.meta.env.VITE_KEYCLOAK_URL,apiUrl:import.meta.env.VITE_API_URL,
});
const currentSession=()=>keycloak.authenticated===true?sessionIdentity(keycloak.tokenParsed):null;
const api=createApi(keycloak,{baseUrl:import.meta.env.VITE_API_URL});
export default function UnifiedApp({onSignOut}){
 const [hash,setHash]=useState(window.location.hash),[profile,setProfile]=useState(null),[error,setError]=useState('');
 const [denial,setDenial]=useState(null);
 useEffect(()=>{const change=()=>setHash(window.location.hash);window.addEventListener('hashchange',change);window.addEventListener('popstate',change);return()=>{window.removeEventListener('hashchange',change);window.removeEventListener('popstate',change);};},[]);
 useEffect(()=>{let alive=true;setError('');api('/api/profile').then(value=>{if(alive)setProfile(value);}).catch(e=>{if(alive){setProfile(null);setError(e.message);}});return()=>{alive=false;};},[hash]);
 useEffect(()=>{
  let active=true;setDenial(null);const endpoint=profile&&deniedRouteProbe(hash,profile.role);
  if(endpoint)api(endpoint).then(()=>active&&setDenial({allowed:true})).catch(e=>active&&setDenial({status:e.status,code:e.code,requestId:e.requestId}));
  return()=>{active=false;};
 },[hash,profile?.id,profile?.role]);
 const navigate=route=>{window.location.hash='/'+route;setHash(window.location.hash);};
 if(!profile)return <main aria-live="polite"><h1>{error?'Chưa xác nhận được quyền':'Đang xác nhận quyền truy cập…'}</h1>{error&&<><p role="alert">{error}</p><button onClick={()=>window.location.reload()}>Tải lại</button></>}</main>;
 const route=resolveRoute(hash,profile.role);
 if(!route.allowed)return <main><h1>Không có quyền truy cập trang này</h1>
  {denial?.status===403&&<p role="alert">Máy chủ đã từ chối yêu cầu: {denial.code}. Mã đối chiếu: <code>{denial.requestId}</code>.</p>}
  {denial?.allowed&&<p>Quyền có thể vừa thay đổi. Hãy tải lại để nhận hồ sơ hiện tại.</p>}
  {denial&&!denial.allowed&&denial.status!==403&&<p>Chưa xác nhận được kết quả kiểm tra quyền. Không coi đây là bằng chứng vượt quyền.</p>}
  <button onClick={()=>navigate('work/overview')}>Về tổng quan</button></main>;
 const section=[route.section,value=>navigate(route.area+'/'+value)];
 return <FrameContext.Provider value={{items:navigation(profile.role),section:route.route,navigate,applications:[{label:'Workspace',href:'#/work/overview',icon:'clock'},...(['admin','auditor'].includes(profile.role)?[{label:'Security',href:'#/security/overview',icon:'shield'}]:[])]}}><SectionContext.Provider value={section}><OwnAvatarProvider key={profile.id} api={api}>
  <Suspense fallback={<main role="status">Đang tải không gian làm việc…</main>}>{route.route==='work/devices'?<DeviceRegistryPage key={profile.id} api={api} origin={phoneOrigin} currentSession={currentSession} profile={profile} onSignOut={onSignOut}/>:
   route.route==='work/enroll'?<PhoneEnrollment key={profile.id} api={api} origin={phoneOrigin} currentSession={currentSession} profile={profile}/>:
   route.area==='security'?<Security onSignOut={onSignOut} onDenied={()=>{setProfile(null);setError('Quyền truy cập đã thay đổi.');}}/>:<Workspace onSignOut={onSignOut}/>}</Suspense>
 <MeetingReminder key={profile.id} api={api}/>
 <SecurityLive key={'security-live:'+profile.id} api={api} profile={profile} navigate={navigate}/>
 </OwnAvatarProvider></SectionContext.Provider></FrameContext.Provider>;
}

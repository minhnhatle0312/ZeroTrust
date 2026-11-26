import React,{useEffect,useState} from 'react';
import Workspace from './Workspace.jsx';
import Security from './Security.jsx';
import keycloak from './keycloak.js';
import {createApi} from '../../shared/api.mjs';
import {SectionContext,FrameContext} from '../../shared/ui.jsx';
import {navigation,resolveRoute} from './routes.mjs';
import {DeviceRegistryPage,PhoneEnrollment} from './Devices.jsx';
import {mobileOrigin,sessionIdentity} from './device-enrollment.mjs';
export const phoneOrigin=mobileOrigin({
 publicOrigin:import.meta.env.VITE_DEVICE_ENROLLMENT_ORIGIN,currentOrigin:window.location.origin,
 identityUrl:import.meta.env.VITE_KEYCLOAK_URL,apiUrl:import.meta.env.VITE_API_URL,
});
const currentSession=()=>keycloak.authenticated===true?sessionIdentity(keycloak.tokenParsed):null;
const api=createApi(keycloak,{baseUrl:import.meta.env.VITE_API_URL});
export default function UnifiedApp({onSignOut}){
 const [hash,setHash]=useState(window.location.hash),[profile,setProfile]=useState(null),[error,setError]=useState('');
 useEffect(()=>{const change=()=>setHash(window.location.hash);window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change);},[]);
 useEffect(()=>{let alive=true;setError('');api('/api/profile').then(value=>{if(alive)setProfile(value);}).catch(e=>{if(alive){setProfile(null);setError(e.message);}});return()=>{alive=false;};},[hash]);
 const navigate=route=>{window.location.hash='/'+route;};
 if(!profile)return <main aria-live="polite"><h1>{error?'Chưa xác nhận được quyền':'Đang xác nhận quyền truy cập…'}</h1>{error&&<><p role="alert">{error}</p><button onClick={()=>window.location.reload()}>Tải lại</button></>}</main>;
 const route=resolveRoute(hash,profile.role);
 if(!route.allowed)return <main><h1>Không có quyền truy cập trang này</h1><button onClick={()=>navigate('work/overview')}>Về tổng quan</button></main>;
 const section=[route.section,value=>navigate(route.area+'/'+value)];
 return <FrameContext.Provider value={{items:navigation(profile.role),section:route.route,navigate,applications:[{label:'Workspace',href:'#/work/overview',icon:'clock'},...(['admin','auditor'].includes(profile.role)?[{label:'Security',href:'#/security/overview',icon:'shield'}]:[])]}}><SectionContext.Provider value={section}>
  {route.route==='work/devices'?<DeviceRegistryPage key={profile.id} api={api} origin={phoneOrigin} currentSession={currentSession} profile={profile} onSignOut={onSignOut}/>:
   route.route==='work/enroll'?<PhoneEnrollment key={profile.id} api={api} origin={phoneOrigin} currentSession={currentSession} profile={profile}/>:
   route.area==='security'?<Security onSignOut={onSignOut} onDenied={()=>{setProfile(null);setError('Quyền truy cập đã thay đổi.');}}/>:<Workspace onSignOut={onSignOut}/>}
 </SectionContext.Provider></FrameContext.Provider>;
}

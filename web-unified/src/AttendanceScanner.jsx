import React,{useEffect,useRef,useState} from 'react';
import {createApi} from '../../shared/api.mjs';
import keycloak,{fixedCallback} from './keycloak.js';
import {deviceKeyStore} from './device-key-store.mjs';
import {sessionIdentity} from './device-enrollment.mjs';
import {clearAttendanceScan,scanOutcome} from './attendance-scan.mjs';
import {confirmAttendanceQr} from './attendance-confirm.mjs';

const api=createApi(keycloak,{baseUrl:import.meta.env.VITE_API_URL});
export default function AttendanceScanner({scan}){
  const [state,setState]=useState('signing'),[text,setText]=useState('Đang xác minh mã QR…');
  const token=useRef(scan?.token||'');
  useEffect(()=>{let active=true;async function run(){try{
    if(!token.current||scan?.error||Date.now()>=scan.deadline)throw Error('Mã QR không hợp lệ hoặc đã hết hạn. Hãy quét mã mới.');
    if(!active)return;setState('signing');setText('Đang xác minh thiết bị đã liên kết…');
    const session=sessionIdentity(keycloak.tokenParsed),profile=await api('/api/profile');
    const loc=null;
    if(!active||!session||sessionIdentity(keycloak.tokenParsed)!==session)throw Error('Phiên đăng nhập đã thay đổi.');
    const result=await confirmAttendanceQr({api,token:token.current,owner:profile.id,location:loc,
      keys:deviceKeyStore(window.indexedDB),currentSession:()=>active&&keycloak.authenticated?sessionIdentity(keycloak.tokenParsed):null});
    try{clearAttendanceScan(window.sessionStorage);}catch{}
    if(active){const outcome=scanOutcome(result);setState(outcome.state);setText(outcome.message);}
  }catch(e){if(active){setState('error');setText(e.message||'Không thể xác thực mã QR.');}}}run();return()=>{active=false;};},[]);
  return <main className="device-phone"><section className="ui-panel"><h1>Quét QR chấm công</h1><p role={state==='error'?'alert':'status'}>{text}</p>
    {['done','review','error'].includes(state)&&<button className="ui-button" onClick={()=>{try{clearAttendanceScan(window.sessionStorage);}catch{}location.href='/';}}>Về Workspace</button>}</section></main>;
}

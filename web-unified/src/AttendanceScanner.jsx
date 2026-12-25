import React,{useEffect,useRef,useState} from 'react';
import {createApi} from '../../shared/api.mjs';
import keycloak,{fixedCallback} from './keycloak.js';
import {deviceKeyStore} from './device-key-store.mjs';
import {sessionIdentity} from './device-enrollment.mjs';
import {clearAttendanceScan,scanOutcome} from './attendance-scan.mjs';
import {confirmAttendanceQr,scanLocation} from './attendance-confirm.mjs';

const api=createApi(keycloak,{baseUrl:import.meta.env.VITE_API_URL});
export default function AttendanceScanner({scan}){
  const [state,setState]=useState('signing'),[text,setText]=useState('Đang xác minh mã QR…');
  const [needsDevice,setNeedsDevice]=useState(false);
  const [day,setDay]=useState(''),[problem,setProblem]=useState('');
  async function submit(e){
    e.preventDefault();if(state!=='supplement')return;
    const form=Object.fromEntries(new FormData(e.currentTarget));
    setState('submitting');setProblem('');
    try{
      await api('/api/corrections','POST',{...form,day});
      setState('done');setText('Đã gửi đơn bổ sung công. Giờ công được cập nhật sau khi quản lý duyệt.');
    }catch(error){setState('supplement');setProblem(error.message);}
  }
  const token=useRef(scan?.token||'');
  useEffect(()=>{let active=true;async function run(){try{
    if(!token.current||scan?.error||Date.now()>=scan.deadline)throw Error('Mã QR không hợp lệ hoặc đã hết hạn. Hãy quét mã mới.');
    if(!active)return;setState('signing');setText('Đang xác minh thiết bị đã liên kết…');
    const session=sessionIdentity(keycloak.tokenParsed),profile=await api('/api/profile');
    setText("Đang lấy vị trí để Admin đối chiếu nơi quét…");
    const loc=await scanLocation();
    if(!active||!session||sessionIdentity(keycloak.tokenParsed)!==session)throw Error('Phiên đăng nhập đã thay đổi.');
    const result=await confirmAttendanceQr({api,token:token.current,owner:profile.id,location:loc,
      keys:deviceKeyStore(window.indexedDB),currentSession:()=>active&&keycloak.authenticated?sessionIdentity(keycloak.tokenParsed):null});
    try{clearAttendanceScan(window.sessionStorage);}catch{}
    if(active&&result.supplementDay){
      setDay(result.supplementDay);setState('supplement');setText(result.message);return;
    }
    if(active){const outcome=scanOutcome(result);setState(outcome.state);setText(outcome.message);}
  }catch(e){if(active){setNeedsDevice(e.code==='ATTENDANCE_PRIMARY_REQUIRED');setState('error');setText(e.message||'Không thể xác thực mã QR.');}}}run();return()=>{active=false;};},[]);
  return <main className="device-phone"><section className="ui-panel"><h1>Quét QR chấm công</h1><p role={state==='error'?'alert':'status'}>{text}</p>
    {day&&state!=='done'&&<form className="community-form" onSubmit={submit}>
      <strong>Ngày bổ sung {day.split('-').reverse().join('/')}</strong>
      <p>Khi được duyệt, cặp giờ đề nghị sẽ thay các lượt vào ra của ngày này.</p>
      <label>Giờ vào<input type="time" name="checkIn" required/></label>
      <label>Giờ ra<input type="time" name="checkOut" required/></label>
      <label>Lý do<textarea name="reason" minLength={10} maxLength={500} required/></label>
      {problem&&<p role="alert">{problem}</p>}
      <button className="ui-button" disabled={state==='submitting'}>Gửi đơn bổ sung</button>
    </form>}
    {needsDevice&&<a className="ui-button" href="/#/work/devices" onClick={e=>{e.preventDefault();clearAttendanceScan(window.sessionStorage);window.location.replace('/#/work/devices');window.location.reload();}}>Thiết bị của tôi</a>}
    {['done','review','error','supplement'].includes(state)&&<button className="ui-button" onClick={()=>{try{clearAttendanceScan(window.sessionStorage);}catch{}location.href='/';}}>Về Workspace</button>}</section></main>;
}

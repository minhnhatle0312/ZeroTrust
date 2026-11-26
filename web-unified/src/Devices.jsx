import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Frame} from '../../shared/ui.jsx';
import {clearScan,deviceMessage,devicePath,inspectScan,linkPhone,platforms,qrFor,readLinkState,scanInTab,states} from './device-enrollment.mjs';
import {deviceKeyStore} from './device-key-store.mjs';
import './devices.css';

function useClock(deadline){
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    if(!deadline)return;
    const tick=()=>setNow(Date.now());tick();
    const timer=setInterval(tick,500);
    window.addEventListener('pageshow',tick);
    document.addEventListener('visibilitychange',tick);
    return ()=>{clearInterval(timer);window.removeEventListener('pageshow',tick);document.removeEventListener('visibilitychange',tick);};
  },[deadline]);
  return Math.max(0,Math.ceil((deadline-Math.max(now,Date.now()))/1000));
}
function NotConfigured(){return <p className="device-note" role="status"><strong>NOT CONFIGURED</strong> · Liên kết bằng điện thoại cần địa chỉ HTTPS dùng được trên mạng LAN cho Web, API và đăng nhập.</p>;}
function QrPanel({qr,onClose,onExpired}){
  const remaining=useClock(qr.expiresAt);
  useEffect(()=>{if(!remaining)onExpired();},[remaining,onExpired]);
  if(!remaining)return null;
  const size=qr.modules.length+8;
  const path=qr.modules.flatMap((row,y)=>row.map((dark,x)=>dark?'M'+(x+4)+' '+(y+4)+'h1v1h-1z':'')).join('');
  return <section className="device-qr" aria-label="Mã QR liên kết">
    <svg role="img" aria-label="Quét mã bằng camera điện thoại" viewBox={'0 0 '+size+' '+size} shapeRendering="crispEdges"><rect width={size} height={size} fill="white"/><path d={path} fill="black"/></svg>
    <div><h3>Quét bằng camera điện thoại</h3><p>Mở liên kết bằng Safari hoặc Chrome và đăng nhập cùng tài khoản.</p><p>Mã có hạn 3 phút. Còn <strong role="timer">{remaining} giây</strong>. Cấp lại sẽ hủy mã trước.</p><button className="ui-button secondary" onClick={onClose}>Ẩn mã</button></div>
  </section>;
}

export function DeviceRow({d,qr,busy,canIssue,onIssue,onChange,onCloseQr,onExpire}){
  const [action,setAction]=useState(null),[draft,setDraft]=useState('');
  return <article className="device-row">
        <div className="device-heading"><h3>{d.label}</h3><span className={'device-state state-'+d.status}>{states[d.status]||'Chưa xác định'}</span></div>
        <p>{platforms[d.platform]||platforms.unknown} · Đăng ký {new Date(d.created_at).toLocaleString('vi-VN')}</p>
        {d.status==='linked'&&<p>Thiết bị đã chứng minh quyền giữ khóa trình duyệt.</p>}
        {action?<form className="device-actions" onSubmit={e=>{e.preventDefault();onChange(d,action,draft);}}>
          {action==='rename'?<label>Tên mới<input maxLength={100} required value={draft} onChange={e=>setDraft(e.target.value)}/></label>:<p>{action==='revoke'?'Thu hồi thiết bị sẽ hủy cả khóa và mã QR đang mở.':'Thu hồi khóa sẽ đưa thiết bị về PENDING. Bạn cần cấp QR mới để liên kết lại.'}</p>}
          <button className="ui-button" disabled={busy||(action==='rename'&&!draft.trim())}>Xác nhận</button>
          <button type="button" className="ui-button secondary" disabled={busy} onClick={()=>setAction(null)}>Hủy</button>
        </form>:['pending','linked'].includes(d.status)&&<div className="device-actions">
          {d.status==='pending'&&<button className="ui-button" disabled={busy||!canIssue} onClick={()=>onIssue(d)}>{qr?.deviceId===d.id?'Cấp lại mã QR':'Cấp mã QR'}</button>}
          <button className="ui-button secondary" disabled={busy} onClick={()=>{setAction('rename');setDraft(d.label);onCloseQr();}}>Đổi tên</button>
          {d.status==='linked'&&d.credential_id&&<button className="ui-button secondary" disabled={busy} onClick={()=>setAction('key')}>Thu hồi khóa</button>}
          <button className="ui-button secondary" disabled={busy} onClick={()=>{setAction('revoke');onCloseQr();}}>Thu hồi thiết bị</button>
        </div>}
        {qr?.deviceId===d.id&&d.status==='pending'&&<QrPanel qr={qr} onClose={()=>onCloseQr()} onExpired={onExpire}/>}
  </article>;
}

export function DeviceRegistryPage({api,origin,profile,onSignOut,currentSession}){
  const [rows,setRows]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [label,setLabel]=useState(''),[platform,setPlatform]=useState('unknown');
  const [qr,setQr]=useState(null),[message,setMessage]=useState('');
  const generation=useRef(0),locked=useRef(false);
  const refresh=useCallback(async()=>{
    const seq=++generation.current;setError('');
    try{const response=await api('/api/me/devices');if(seq===generation.current)setRows(response.devices);}
    catch(e){if(seq===generation.current){setRows(null);setQr(null);setError(deviceMessage(e));}}
  },[api]);
  useEffect(()=>{refresh();return()=>{generation.current++;};},[refresh]);
  async function run(task,readBack=true){
    if(locked.current)return;
    locked.current=true;setBusy(true);setError('');setMessage('');setQr(null);
    try{await task();if(readBack)await refresh();}
    catch(e){setError(deviceMessage(e));}
    finally{locked.current=false;setBusy(false);}
  }
  function issue(d){
    if(!origin)return;
    const session=currentSession();
    run(async()=>{
      if(!session)throw {code:'INVALID_TOKEN'};
      const result=await api(devicePath(d.id)+'/enrollments','POST',{version:d.version});
      if(currentSession()!==session)throw {code:'DEVICE_SESSION_CHANGED'};
      setQr(qrFor(result,origin,d.id));
    },false);
  }
  function change(d,action,draft){
    run(async()=>{
      const path=devicePath(d.id);
      if(action==='rename')await api(path,'PATCH',{version:d.version,label:draft.trim()});
      else if(action==='revoke')await api(path+'/revoke','POST',{version:d.version});
      else await api(path+'/credentials/'+encodeURIComponent(d.credential_id)+'/revoke','POST',{version:d.version});
    });
  }
  function reload(){if(!locked.current){setQr(null);refresh();}}
  const expire=useCallback(()=>{setQr(null);setMessage('Mã đã hết hạn. Bạn có thể cấp mã mới.');},[]);
  return <Frame app="Workspace" profile={profile} onRefresh={reload} onLogout={onSignOut} loading={busy}>
    <div className="device-page"><h1>Thiết bị của tôi</h1>
    <form className="ui-panel device-form" onSubmit={e=>{e.preventDefault();run(async()=>{await api('/api/me/devices','POST',{label:label.trim(),platform});setLabel('');});}}>
      <h2>Đăng ký thiết bị</h2><label>Tên thiết bị<input required maxLength={100} value={label} onChange={e=>setLabel(e.target.value)} placeholder="Ví dụ: Điện thoại công việc"/></label>
      <label>Nền tảng<select value={platform} onChange={e=>setPlatform(e.target.value)}>{Object.entries(platforms).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
      <button className="ui-button" disabled={busy||!label.trim()}>Đăng ký</button>
    </form>
    {!origin&&<NotConfigured/>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    <section className="ui-panel"><div className="device-heading"><h2>Danh sách thiết bị</h2><button className="ui-button secondary" onClick={reload} disabled={busy}>Tải lại</button></div>
      {rows===null&&!error&&<p role="status">Đang tải thiết bị…</p>}{rows?.length===0&&<p>Bạn chưa đăng ký thiết bị.</p>}
      {rows?.map(d=><DeviceRow key={d.id+':'+d.version} d={d} qr={qr} busy={busy} canIssue={!!origin} onIssue={issue} onChange={change} onCloseQr={()=>setQr(null)} onExpire={expire}/>)}
    </section></div>
  </Frame>;
}

function tabStorage(){try{return window.sessionStorage;}catch{return null;}}
export function PhoneEnrollment({api,origin,profile,currentSession}){
  const [scan]=useState(()=>scanInTab(tabStorage())),[session]=useState(currentSession);
  const [info,setInfo]=useState(null),[phase,setPhase]=useState('checking'),[error,setError]=useState('');
  const live=useRef(false),inFlight=useRef(false);
  const remaining=useClock(Math.min(scan?.deadline||0,info?.expiresAt||Infinity));
  useEffect(()=>{
    live.current=true;
    let active=true;
    if(origin&&scan)inspectScan({api,scan,session,current:currentSession}).then(value=>{
      if(active){setInfo(value);setPhase('preview');}
    }).catch(e=>{
      if(active){
        if(e?.status===401||e?.status===403||e?.status===404||e?.code==='DEVICE_SESSION_CHANGED')clearScan(tabStorage(),scan.reference);
        setError(deviceMessage(e));setPhase('error');
      }
    });
    return()=>{active=false;live.current=false;};
  },[api,origin,scan,session,currentSession]);
  useEffect(()=>{if(scan&&!remaining)clearScan(tabStorage(),scan.reference);},[scan,remaining]);
  async function confirm(){
    if(inFlight.current||!remaining||phase!=='preview')return;
    inFlight.current=true;setPhase('signing');
    try{
      const keys=deviceKeyStore(window.indexedDB);
      await linkPhone({api,scan,info,owner:profile.id,session,current:()=>live.current?currentSession():null,keys});
      clearScan(tabStorage(),scan.reference);
      if(live.current)setPhase('linked');
    }catch(e){
      clearScan(tabStorage(),scan.reference);
      let message=deviceMessage(e);
      if(e?.code==='DEVICE_OUTCOME_UNKNOWN'&&live.current&&currentSession()===session){
        const observed=await readLinkState(api,info.deviceId).catch(()=>null);
        if(observed&&currentSession()===session)message+=' Trạng thái Backend vừa đọc: '+observed+'.';
      }
      if(live.current){setError(message);setPhase('error');}
    }finally{inFlight.current=false;}
  }
  function leave(){clearScan(tabStorage(),scan?.reference);window.location.hash='/work/devices';}
  return <main className="device-phone"><section className="ui-panel"><h1>Liên kết thiết bị</h1>
    {!origin?<NotConfigured/>:phase==='linked'?<p role="status"><strong>LINKED</strong> · Đã liên kết {info.label}.</p>
      :error?<p role="alert">{error}</p>:!scan||(!remaining&&phase!=='signing')?<p role="alert">Mã không khả dụng. Hãy cấp và quét QR mới trong cùng trình duyệt.</p>
      :!info?<p role="status">Đang kiểm tra mã và chủ sở hữu…</p>
      :<><h2>{info.label}</h2><p>Tài khoản liên kết: <strong>{profile.name||profile.username}</strong></p>
        <p>Khóa được lưu riêng trong trình duyệt này. Xóa dữ liệu trình duyệt có thể làm mất khóa. Khi đó hãy thu hồi khóa cũ và liên kết lại.</p>
        <p>Còn <strong role="timer">{remaining} giây</strong> để xác nhận.</p>
        <button className="ui-button" disabled={phase!=='preview'||!remaining} onClick={confirm}>{phase==='signing'?'Đang liên kết…':'Xác nhận liên kết'}</button></>}
    <button className="ui-button secondary" disabled={phase==='signing'} onClick={leave}>{phase==='linked'||phase==='error'?'Mở danh sách thiết bị':'Về thiết bị của tôi'}</button>
  </section></main>;
}

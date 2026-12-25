import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Frame} from '../../shared/ui.jsx';
import {clearScan,deviceMessage,devicePath,inspectScan,linkPhone,platforms,qrFor,readLinkState,scanInTab,states} from './device-enrollment.mjs';
import {deviceKeyStore} from './device-key-store.mjs';
import {appIdentity} from './device-identity.mjs';
import './devices.css';
import {DeviceRecovery} from '../../shared/ControlCenter.jsx';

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

export function DeviceRow({d,qr,busy,canIssue,onIssue,onChange,onCloseQr,onExpire,onLinkHere,activeAction,onAction,onPrimary,onIdentity}){
  const action=activeAction?.deviceId===d.id?activeAction.action:null;
  const setAction=value=>onAction(value?{deviceId:d.id,action:value}:null);
  const [draft,setDraft]=useState('');
  return <article className="device-row">
        <div className="device-heading"><h3>{d.label}</h3><span className={'device-state state-'+d.status}>{states[d.status]||'Chưa xác định'}</span></div>
        <p>{platforms[d.platform]||platforms.unknown} · Đăng ký {new Date(d.created_at).toLocaleString('vi-VN')}</p>
        <p><strong>{d.status==='revoked'?'Đã thu hồi · không còn quyền sử dụng':d.attendance_role==='primary'?'Thiết bị chính · được chấm công':'Thiết bị phụ · xem lịch/bảng công'}</strong></p>
        <p>{d.identity?`${d.identity.app_id_kind} · …${d.identity.app_id_suffix} · ${d.identity.phone_label||'Chưa có mô tả'}`:'Chưa khai báo định danh ứng dụng'}</p>
        {d.status==='linked'&&<p>Thiết bị đã chứng minh quyền giữ khóa trình duyệt.</p>}
        {action?<form className="device-actions" onSubmit={e=>{e.preventDefault();onChange(d,action,draft);}}>
          {action==='rename'?<label>Tên mới<input maxLength={100} required value={draft} onChange={e=>setDraft(e.target.value)}/></label>:<p>{action==='revoke'?'Thu hồi thiết bị sẽ hủy cả khóa và mã QR đang mở.':'Thu hồi khóa sẽ đưa thiết bị về PENDING. Bạn cần cấp QR mới để liên kết lại.'}</p>}
          <button className="ui-button" disabled={busy||(action==='rename'&&!draft.trim())}>Xác nhận</button>
          <button type="button" className="ui-button secondary" disabled={busy} onClick={()=>setAction(null)}>Hủy</button>
        </form>:['pending','linked'].includes(d.status)&&<div className="device-actions">
          {!d.identity&&<button className="ui-button secondary" disabled={busy} onClick={()=>onIdentity(d)}>Khai báo định danh trên máy này</button>}
          {d.status==='linked'&&d.identity&&d.attendance_role!=='primary'&&<button className="ui-button secondary" disabled={busy} onClick={()=>onPrimary(d)}>Chọn làm thiết bị chính</button>}
          {d.status==='pending'&&<button className="ui-button" disabled={busy||!canIssue} onClick={()=>onIssue(d)}>{qr?.deviceId===d.id?'Cấp lại mã QR':'Cấp mã QR'}</button>}
          {d.status==='pending'&&onLinkHere&&<button className="ui-button secondary" disabled={busy} onClick={()=>onLinkHere(d)}>Liên kết trình duyệt này</button>}
          <button className="ui-button secondary" disabled={busy} onClick={()=>{setAction('rename');setDraft(d.label);onCloseQr();}}>Đổi tên</button>
          {d.status==='linked'&&d.credential_id&&<button className="ui-button secondary" disabled={busy} onClick={()=>setAction('key')}>Thu hồi khóa</button>}
          <button className="ui-button secondary" disabled={busy} onClick={()=>{setAction('revoke');onCloseQr();}}>Thu hồi thiết bị</button>
        </div>}
        {qr?.deviceId===d.id&&d.status==='pending'&&<QrPanel qr={qr} onClose={()=>onCloseQr()} onExpired={onExpire}/>}
  </article>;
}

export function DeviceRegistryPage({api,origin,profile,onSignOut,currentSession}){
  const localEnrollment=import.meta.env?.VITE_ATTENDANCE_QR_ENABLED==='true'&&globalThis.isSecureContext;
  const [rows,setRows]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [label,setLabel]=useState(''),[platform,setPlatform]=useState('unknown');
  const [qr,setQr]=useState(null),[message,setMessage]=useState('');
  const [phoneLabel,setPhoneLabel]=useState(''),[identityConsent,setIdentityConsent]=useState(false),[primaryId,setPrimaryId]=useState(null),[remember,setRemember]=useState(null);
  const [activeAction,setActiveAction]=useState(null),[registering,setRegistering]=useState(false);
  const generation=useRef(0),locked=useRef(false),live=useRef(false),presentation=useRef(0);
  function closePanels(){presentation.current++;setQr(null);setActiveAction(null);setRegistering(false);}
  function selectAction(value){closePanels();setActiveAction(value);}
  const refresh=useCallback(async()=>{
    const seq=++generation.current;setError('');
    try{const response=await api('/api/me/devices');if(seq===generation.current){setRows(response.devices);setPrimaryId(response.primaryDeviceId);}}
    catch(e){if(seq===generation.current){setRows(null);setQr(null);setError(deviceMessage(e));}}
  },[api]);
  useEffect(()=>{live.current=true;refresh();return()=>{live.current=false;generation.current++;presentation.current++;};},[refresh]);
  useEffect(()=>{let active=true;api('/api/me/remembered-browsers').then(value=>{if(active)setRemember(value);}).catch(()=>{if(active)setRemember(null);});return()=>{active=false;};},[api]);
  function choosePrimary(d){if(window.confirm('Chọn '+d.label+' làm thiết bị chính? Thiết bị cũ sẽ mất quyền chấm công và các mã QR đang chờ sẽ bị hủy.'))run(async()=>{await api(devicePath(d.id)+'/primary','POST',{previousPrimaryId:primaryId});});}
  function identifyHere(d){
    if(!window.confirm('Chỉ tiếp tục nếu bạn đang dùng đúng thiết bị này. Đồng ý lưu định danh ứng dụng (bản băm) và mô tả thiết bị để quản lý chấm công?'))return;
    run(async()=>{
      const keys=await deviceKeyStore(window.indexedDB).list();
      if(d.status==='linked'&&!keys.some(k=>k.owner===profile.id&&k.deviceId===d.id))throw Error('Hãy mở mục này trên đúng trình duyệt đã liên kết thiết bị.');
      await api(devicePath(d.id)+'/identity','PUT',{...await appIdentity(),identityConsent:true});
    });
  }
  useEffect(()=>{
    if(!qr)return;
    let active=true,timer;
    const session=currentSession();
    async function observe(){
      if(!active)return;
      if(currentSession()!==session){setQr(null);return;}
      try{
        const response=await api('/api/me/devices');
        if(!active||!live.current||currentSession()!==session)return;
        const device=response.devices.find(d=>d.id===qr.deviceId);
        setRows(response.devices);
        setPrimaryId(response.primaryDeviceId);
        if(!device||device.status!=='pending'){
          setQr(null);
          setMessage(device?.status==='linked'?'Đã liên kết thiết bị. Mã QR đã tự đóng.':'Thiết bị không còn chờ liên kết. Mã QR đã đóng.');
          return;
        }
      }catch(e){if(active){setQr(null);setError(deviceMessage(e));}return;}
      if(active)timer=setTimeout(observe,2500);
    }
    timer=setTimeout(observe,2500);
    return()=>{active=false;clearTimeout(timer);};
  },[qr,api,currentSession]);
  async function run(task,readBack=true){
    if(locked.current)return;
    locked.current=true;setBusy(true);setError('');setMessage('');setQr(null);
    try{await task();if(live.current&&readBack)await refresh();}
    catch(e){if(live.current){
      if(e?.code==='DEVICE_IDENTITY_DUPLICATE'){closePanels();await refresh();}
      if(live.current)setError(deviceMessage(e));
    }}
    finally{locked.current=false;if(live.current)setBusy(false);}
  }
  function issue(d){
    if(!origin||locked.current)return;
    closePanels();const view=presentation.current;
    const session=currentSession();
    run(async()=>{
      if(!session)throw {code:'INVALID_TOKEN'};
      const result=await api(devicePath(d.id)+'/enrollments','POST',{version:d.version});
      if(currentSession()!==session)throw {code:'DEVICE_SESSION_CHANGED'};
      if(live.current&&view===presentation.current)setQr(qrFor(result,origin,d.id));
    },false);
  }
  function change(d,action,draft){
    run(async()=>{
      const path=devicePath(d.id);
      if(action==='rename')await api(path,'PATCH',{version:d.version,label:draft.trim()});
      else if(action==='revoke')await api(path+'/revoke','POST',{version:d.version});
      else await api(path+'/credentials/'+encodeURIComponent(d.credential_id)+'/revoke','POST',{version:d.version});
      if(live.current){setActiveAction(null);setMessage(action==='revoke'?'Đã thu hồi thiết bị và khóa. Bản ghi vẫn được giữ để đối chiếu lịch sử.':action==='key'?'Đã thu hồi khóa. Thiết bị vẫn được đăng ký; hãy liên kết lại trên bản ghi này, không cần đăng ký mới.':'Đã đổi tên thiết bị.');}
    });
  }
  function linkHere(d){
    if(locked.current)return;
    if(!window.confirm('Đồng ý liên kết khóa và lưu bản băm định danh của chính thiết bị này để quản lý chấm công?'))return;
    closePanels();
    const session=currentSession();
    run(async()=>{
      if(!localEnrollment||!session)throw {code:'INVALID_TOKEN'};
      const issued=await api(devicePath(d.id)+'/enrollments','POST',{version:d.version});
      const scan={reference:issued.reference,deadline:issued.expiresAt};
      const info=await inspectScan({api,scan,session,current:currentSession});
      await linkPhone({api,scan,info,owner:profile.id,session,current:()=>live.current?currentSession():null,keys:deviceKeyStore(window.indexedDB)});
      if(live.current)setMessage('Đã liên kết trình duyệt này. Chọn làm thiết bị chính rồi quay lại Chấm công để quét mã của Admin.');
    });
  }
  function reload(){if(!locked.current){closePanels();setMessage('');refresh();}}
  const expire=useCallback(()=>{setQr(null);setMessage('Mã đã hết hạn. Bạn có thể cấp mã mới.');},[]);
  return <Frame app="Workspace" profile={profile} onRefresh={reload} onLogout={onSignOut} loading={busy}>
    <div className="device-page"><h1>Thiết bị của tôi</h1>
    <section className="ui-panel"><h2>Ghi nhớ đăng nhập</h2><p>Phiên có thời hạn 1 giờ. Trên máy cá nhân, chọn ghi nhớ trình duyệt ở bước OTP để lần sau chỉ nhập mật khẩu, trong tối đa 30 ngày.</p>
      <label><input type="checkbox" role="switch" checked={remember?.enabled===true} disabled={busy||!remember} onChange={e=>{const enabled=e.target.checked;run(async()=>{const value=await api('/api/me/remembered-browsers','PUT',{enabled});if(live.current){setRemember(value);setMessage(value.message);}},false);}}/> Cho phép ghi nhớ đăng nhập 30 ngày</label>
      <p>{!remember?'Chưa đọc được thiết lập ghi nhớ.':!remember.enabled?'Ghi nhớ đang tắt. Bật lại rồi chọn ghi nhớ khi xác thực OTP trên máy cá nhân.':remember.rememberedCount?`Có ${remember.rememberedCount} bản ghi trên tài khoản. Trình duyệt hiện tại có thể chưa được ghi nhớ.`:'Bạn đã cho phép ghi nhớ nhưng chưa có trình duyệt nào được lưu. Hãy chọn ghi nhớ khi nhập OTP lần tới.'}</p>
      <p>Dùng cùng địa chỉ HTTPS và cùng hồ sơ trình duyệt. Tắt tùy chọn sẽ thu hồi mọi ghi nhớ. Máy lạ vẫn cần OTP.</p>
      <button className="ui-button secondary" disabled={busy} onClick={()=>{if(window.confirm('Bỏ ghi nhớ đăng nhập trên tất cả trình duyệt? Lần đăng nhập sau sẽ cần OTP.'))run(async()=>{const result=await api('/api/me/remembered-browsers/revoke','POST',{});if(live.current){setMessage(result.message);setRemember(value=>value?{...value,rememberedCount:0}:value);}},false);}}>Bỏ ghi nhớ trên mọi trình duyệt</button>
    </section>
    <button className="ui-button secondary" disabled={busy} aria-expanded={registering} aria-controls="device-register-form" onClick={()=>{const open=!registering;closePanels();setRegistering(open);}}>Đăng ký thiết bị</button>
    {registering&&<form id="device-register-form" className="ui-panel device-form" onSubmit={e=>{e.preventDefault();run(async()=>{const identity=await appIdentity();await api('/api/me/devices','POST',{...identity,label:label.trim(),platform,phoneLabel:phoneLabel||identity.phoneLabel,identityConsent});if(live.current){setLabel('');setPhoneLabel('');setIdentityConsent(false);setPlatform('unknown');setRegistering(false);}});}}>
      <h2>Đăng ký thiết bị</h2><label>Tên thiết bị<input required maxLength={100} value={label} onChange={e=>setLabel(e.target.value)} placeholder="Ví dụ: Điện thoại công việc"/></label>
      <label>Nền tảng<select value={platform} onChange={e=>setPlatform(e.target.value)}>{Object.entries(platforms).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
      <label>Dòng máy / mã tài sản nội bộ<input maxLength={100} value={phoneLabel} onChange={e=>setPhoneLabel(e.target.value)} placeholder="Ví dụ: Galaxy A55 · DT-012"/></label>
      <p>Ứng dụng Android/iOS cung cấp App ID; trình duyệt web dùng mã cài đặt riêng, không phải MAC/IMEI. Hệ thống lưu bản băm định danh; khóa trình duyệt mới là bằng chứng xác thực chấm công.</p>
      <label><input type="checkbox" required checked={identityConsent} onChange={e=>setIdentityConsent(e.target.checked)}/> Tôi đồng ý lưu định danh ứng dụng và mô tả thiết bị cho quản lý chấm công.</label>
      <button className="ui-button" disabled={busy||!label.trim()||!identityConsent}>Đăng ký</button>
      <button type="button" className="ui-button secondary" disabled={busy} onClick={closePanels}>Đóng</button>
    </form>}
    {!origin&&<NotConfigured/>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    <section className="ui-panel"><div className="device-heading"><h2>Danh sách thiết bị</h2><button className="ui-button secondary" onClick={reload} disabled={busy}>Tải lại</button></div>
      {rows===null&&!error&&<p role="status">Đang tải thiết bị…</p>}{rows?.length===0&&<p>Bạn chưa đăng ký thiết bị.</p>}
      <p>Tối đa 3 thiết bị hoạt động, chỉ 1 thiết bị chính được chấm công. Đăng ký → liên kết khóa → chọn thiết bị chính.</p>
      {rows?.map(d=><DeviceRow key={d.id+':'+d.version} d={d} qr={qr} busy={busy} canIssue={!!origin} onIssue={issue} onChange={change} onCloseQr={()=>{presentation.current++;setQr(null);}} activeAction={activeAction} onAction={selectAction} onExpire={expire} onPrimary={choosePrimary} onIdentity={identifyHere} onLinkHere={localEnrollment?linkHere:undefined}/>)}
    </section></div>
  {profile?.role!=='admin'?<DeviceRecovery api={api}/>:<p className="device-note">Khôi phục thiết bị của tài khoản admin cần quy trình quản trị riêng; không dùng luồng khôi phục nhân viên.</p>}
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
        <p>Bấm xác nhận nghĩa là bạn đồng ý lưu bản băm định danh ứng dụng và mô tả của thiết bị này để quản lý chấm công. Hệ thống không thu thập MAC hay IMEI.</p>
        <p>Còn <strong role="timer">{remaining} giây</strong> để xác nhận.</p>
        <button className="ui-button" disabled={phase!=='preview'||!remaining} onClick={confirm}>{phase==='signing'?'Đang liên kết…':'Xác nhận liên kết'}</button></>}
    <button className="ui-button secondary" disabled={phase==='signing'} onClick={leave}>{phase==='linked'||phase==='error'?'Mở danh sách thiết bị':'Về thiết bị của tôi'}</button>
  </section></main>;
}

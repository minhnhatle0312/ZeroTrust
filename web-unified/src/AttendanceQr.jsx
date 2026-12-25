import React,{useEffect,useRef,useState} from 'react';
import QRCode from '../vendor/qr-matrix.mjs';
import {scanLocation} from './attendance-confirm.mjs';
import './attendance-qr.css';

function matrix(token){
  const code=new QRCode(0,0),url=new URL('/attendance-scan',window.location.origin);
  url.hash='q='+token;
  code.addData(url.href);
  code.make();
  const size=code.modules.length+8;
  const path=code.modules.flatMap((row,y)=>row.map((dark,x)=>dark?'M'+(x+4)+' '+(y+4)+'h1v1h-1z':'')).join('');
  return {size,path};
}

const date=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'medium'});
const place=p=>p?.latitude==null?'Chưa có GPS':p.latitude.toFixed(5)+', '+p.longitude.toFixed(5)+' · Sai số GPS ±'+Math.ceil(p.accuracy)+' m';

function ScanLocation({row}){
  const legacyMissing=row.warning==='Thiếu vị trí đối chiếu'||row.warning.includes('Chưa đo được khoảng cách');
  const uncertain=row.locationResult==='uncertain'||row.warning==='GPS chưa đủ chính xác';
  const missing=row.locationResult==='unavailable'||legacyMissing;
  const local=row.sameLan===1||row.warning.startsWith('Cùng LAN');
  const outside=row.warning==='Khác vị trí phát mã';
  return <>
    <div className="qr-recorded">{row.action.startsWith('supplement/')?'Đã quét bổ sung':'Đã ghi công'}{local?' · Cùng mạng LAN':''}</div>
    {outside&&<span className="qr-danger">{row.warning}</span>}
    <details>
      <summary>Vị trí quét</summary>
      <div>Máy quét · {place(row)}</div>
      {row.issuerAccuracy!=null&&<div>Sai số máy Admin ±{Math.ceil(row.issuerAccuracy)} m</div>}
      {missing&&<div>{row.latitude==null?'Máy quét chưa gửi được tọa độ.':'Máy Admin chưa gửi được tọa độ.'} Không có số đo khoảng cách.</div>}
      {uncertain&&<div>Sai số định vị quá lớn để xác nhận khoảng cách giữa hai máy.</div>}
      {!missing&&!uncertain&&row.distance!=null&&<div>Khoảng cách ước tính {row.distance} m</div>}
      {local&&<div>Cùng LAN không xác nhận khoảng cách thực tế.</div>}
    </details>
  </>;
}

export default function AttendanceQr({api,supplementDay}){
  const [qr,setQr]=useState(null),[scans,setScans]=useState([]),[error,setError]=useState('');
  const [gpsMessage,setGpsMessage]=useState('');
  const [now,setNow]=useState(Date.now),[busy,setBusy]=useState(false);
  const [locating,setLocating]=useState(false),[sample,setSample]=useState(null);
  const pending=useRef(false),active=useRef(false),position=useRef(null),reading=useRef(null);
  const attempted=useRef(null);
  const fresh=value=>value&&Date.now()-value.timestamp>=0&&Date.now()-value.timestamp<25000;
  function locate(){
    if(reading.current)return reading.current;
    setLocating(true);
    reading.current=scanLocation(setGpsMessage,undefined,true).then(value=>{
      if(!active.current)return null;
      const point=fresh(value)?value:null;
      if(point||!fresh(position.current)){
        position.current=point;
        setSample(point);
      }
      return point;
    }).finally(()=>{
      reading.current=null;
      if(active.current)setLocating(false);
    });
    return reading.current;
  }
  async function issue(action,rotate=false){
    if(pending.current)return;
    pending.current=true;
    setBusy(true);setError('');setQr(null);
    try{
      const location=fresh(position.current)?position.current:rotate?null:await locate();
      if(rotate&&!location)locate();
      if(location)attempted.current=location;
      if(!active.current)return;
      const result=await api('/api/attendance/qr','POST',{action,location,supplementDay});
      if(active.current)setQr({...result,...matrix(result.token)});
    }catch(e){if(active.current)setError(e.message);}
    finally{pending.current=false;if(active.current)setBusy(false);}
  }
  useEffect(()=>{
    active.current=true;
    const tick=setInterval(()=>setNow(Date.now()),250);
    return ()=>{active.current=false;clearInterval(tick);};
  },[]);
  useEffect(()=>{
    if(!qr)return;
    const refresh=()=>{
      if(!document.hidden&&!pending.current&&!reading.current&&
          (!position.current||Date.now()-position.current.timestamp>=12000))locate();
    };
    const timer=setInterval(refresh,5000);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
  },[Boolean(qr)]);
  // A QR keeps its original point. Replace a locationless QR once a fresh fix arrives.
  useEffect(()=>{
    if(!qr||qr.site||!fresh(sample)||pending.current||attempted.current===sample)return;
    attempted.current=sample;
    issue(qr.action);
  },[qr,sample]);
  useEffect(()=>{
    let stopped=false,timer;
    async function poll(){
      if(pending.current)return;
      try{
        const result=await api('/api/attendance/qr/monitor','POST',qr?{token:qr.token}:{});
        if(stopped||pending.current)return;
        setScans(result.scans);
        if(qr){
          setError('');
          if(['used','expired','review'].includes(result.qr.state))return issue(qr.action,true);
          if(result.qr.state!=='open'){setQr(null);setError('Mã đã được thay ở phiên khác.');return;}
        }
      }catch(e){
        if(stopped)return;
        setError(e.message);
        if(e.status===404&&qr)return issue(qr.action,true);
        if([401,403].includes(e.status)){setQr(null);return;}
      }
      if(!stopped)timer=setTimeout(poll,qr?1000:10000);
    }
    if(!busy)poll();
    return ()=>{stopped=true;clearTimeout(timer);};
  },[api,qr,busy]);
  const seconds=qr?Math.max(0,Math.ceil((qr.expiresAt-now)/1000)):0;
  const {size,path}=qr||{};
  return <section className="panel attendance-qr-panel">
    <h2>{supplementDay?'QR bổ sung công ngày '+supplementDay.split('-').reverse().join('/'):'Điểm chấm công QR'}</h2>
    {supplementDay&&<p>Nhân viên quét mã rồi gửi giờ vào, giờ ra và lý do. Chỉ ghi công khi đơn được duyệt. Mỗi người quét bổ sung một lần cho ngày này.</p>}
    <div className="qr-board">
    <div className="attendance-qr">
      {seconds>0&&(
    <svg width="224" height="224" role="img" aria-label="Mã xác thực chấm công" viewBox={'0 0 '+size+' '+size} shapeRendering="crispEdges"><rect width={size} height={size} fill="white"/><path d={path} fill="black"/></svg>
      )}
      <div className="attendance-qr-content">
        <strong>{busy?'Đang tạo mã…':qr?(supplementDay?'Quét bổ sung':qr.action==='check-in'?'Quét vào':'Quét ra'):'Chọn lượt chấm công'}</strong>
        {qr&&<p role="timer">{seconds?'Còn '+seconds+' giây':'Đang đổi mã…'}</p>}
        <p>Mỗi mã dành cho một người. Mã tự đổi sau khi ghi công hoặc sau tối đa 60 giây.</p>
        <div className="qr-position">
          <strong role="status">{qr?.site?'Đã gắn vị trí máy Admin':locating?'Đang lấy vị trí máy Admin…':
            fresh(sample)?'Đã nhận vị trí máy Admin':'Chưa có vị trí máy Admin'}</strong>
          {(qr?.site||fresh(sample))&&<details><summary>Xem tọa độ và sai số</summary>{place(qr?.site||sample)}</details>}
          {!qr?.site&&!fresh(sample)&&!locating&&<p>{gpsMessage} Chọn Cho phép khi trình duyệt hỏi quyền vị trí. Nếu đã chặn, mở quyền trang web cạnh thanh địa chỉ và bật Vị trí.</p>}
          {qr&&!qr.site&&<p>Mã sẽ tự đổi khi nhận được tọa độ.</p>}
          <button type="button" className="ui-link-button" onClick={locate} disabled={locating||busy}>
            {locating?'Đang định vị…':qr?.site||fresh(sample)?'Cập nhật vị trí cho mã sau':'Bật vị trí máy Admin'}
          </button>
        </div>
        <div className="qr-actions">{(supplementDay?['check-in']:['check-in','check-out']).map(action=>
          <button key={action} type="button" className="ui-button" disabled={busy||qr?.action===action}
            onClick={()=>issue(action)}>{supplementDay?'Tạo QR bổ sung':action==='check-in'?'Tạo QR vào':'Tạo QR ra'}</button>)}</div>
        {error&&<p role="alert">{error}</p>}
      </div>
    </div>
    <section className="qr-recent">
      <h3>Lượt quét gần nhất · GMT+7</h3>
      {!scans.length?<p>Chưa có lượt quét.</p>:<ol className="qr-history" tabIndex={0}>
        {scans.map(row=>{
          const duplicate=row.warning.includes('trùng');
          const supplement=row.action.startsWith('supplement/');
          const action=supplement?'Bổ sung '+row.action.slice(11).split('-').reverse().join('/'):row.action==='check-in'?'Vào':'Ra';
          return <li key={row.id}>
            <div>
              <strong>{row.name}</strong>
              <div>{row.username} · {row.team}</div>
              <div>{row.device||'Chưa xác nhận thiết bị'} · {row.ip}</div>
              <details><summary>Trình duyệt</summary>{row.agent}</details>
            </div>
            <div>
              <strong>{duplicate?'Từ chối lượt '+action.toLowerCase():action} · {date.format(row.scanned)}</strong>
              {duplicate?<span className="qr-danger">{row.warning} · Không ghi công</span>:<ScanLocation row={row}/>}
            </div>
          </li>;
        })}
      </ol>}
    </section>
    </div>
  </section>;
}

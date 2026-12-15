import React,{useEffect,useState} from 'react';
import './attendance-qr.css';
export default function AttendanceQr({qr,onConfirm,busy=false}){
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{setNow(Date.now());const timer=setInterval(()=>setNow(Date.now()),500);return()=>clearInterval(timer);},[qr.expiresAt]);
  const seconds=Math.max(0,Math.ceil((qr.expiresAt-now)/1000));
  const size=qr.modules.length+8;
  const path=qr.modules.flatMap((row,y)=>row.map((dark,x)=>dark?'M'+(x+4)+' '+(y+4)+'h1v1h-1z':'')).join('');
  return <div className="attendance-qr">
    <svg width="224" height="224" role="img" aria-label="Mã xác thực chấm công" viewBox={'0 0 '+size+' '+size} shapeRendering="crispEdges"><rect width={size} height={size} fill="white"/><path d={path} fill="black"/></svg>
    <div className="attendance-qr-content"><strong>{qr.action==='check-in'?'Xác nhận giờ vào':'Xác nhận giờ ra'}</strong>
      <p>Trên điện thoại đã đăng nhập, mở Chấm công → Mở camera quét QR để quét mã này. Nếu đang dùng thiết bị chính, bạn cũng có thể bấm xác nhận bằng khóa bên dưới.</p>
      <p role="timer">{seconds?'Mã còn hiệu lực '+seconds+' giây.':'Mã đã hết hạn. Đang chờ mã mới…'}</p>
      <small>Sau khi ghi nhận, mã sẽ đóng. Bạn chủ động tạo mã mới cho lượt vào/ra tiếp theo.</small>
      <button type="button" className="ui-button" disabled={busy||!seconds} onClick={onConfirm}>{busy?'Đang xác thực…':'Xác nhận bằng khóa thiết bị'}</button>
      <a className="ui-link-button" href="#/work/devices">Liên kết hoặc kiểm tra thiết bị</a>
      <small>Khóa gắn với tài khoản và trình duyệt này. Mỗi mã chỉ ghi nhận một lần.</small>
    </div>
  </div>;
}

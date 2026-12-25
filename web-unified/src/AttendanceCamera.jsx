import React,{useEffect,useRef,useState} from 'react';
import {attendanceCameraToken,stopCamera} from './camera-qr.mjs';
import './attendance-qr.css';
import {attendanceKey} from './attendance-confirm.mjs';
import {deviceKeyStore} from './device-key-store.mjs';

export default function AttendanceCamera({onScan,disabled=false,api,owner}){
  const [open,setOpen]=useState(false),[message,setMessage]=useState('');
  const [deviceError,setDeviceError]=useState(''),[checking,setChecking]=useState(false);
  async function toggle(){
    if(open){setOpen(false);return;}
    setChecking(true);setDeviceError('');setMessage('');
    try{
      const {devices}=await api('/api/me/devices');
      await attendanceKey(owner,devices,deviceKeyStore(window.indexedDB));
      setOpen(true);
    }catch(e){
      if(e.code==='ATTENDANCE_PRIMARY_REQUIRED')setDeviceError(e.message);
      else setMessage(e.message);
    }finally{setChecking(false);}
  }
  const video=useRef(null),callback=useRef(onScan);
  callback.current=onScan;
  useEffect(()=>{
    if(disabled)setOpen(false);
  },[disabled]);
  useEffect(()=>{
    if(!open||disabled)return;
    let active=true,stream,timer;
    function stop(){active=false;clearTimeout(timer);stopCamera(stream);if(video.current)video.current.srcObject=null;}
    function pause(){stop();setOpen(false);setMessage('Camera đã tắt khi bạn rời trang. Bấm mở để quét lại.');}
    function hidden(){if(document.hidden)pause();}
    document.addEventListener('visibilitychange',hidden);
    window.addEventListener('pagehide',pause);
    async function start(){
      try{
        if(!globalThis.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw {name:'SecureContextRequired'};
        const {default:decode}=await import('jsqr');
        if(!active)return;
        stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
        if(!active){stopCamera(stream);return;}
        const view=video.current;view.srcObject=stream;await view.play();
        if(!active)return;
        setMessage('Đưa mã QR chấm công trên máy tính vào khung camera.');
        const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
        if(!ctx)throw Error();
        function frame(){
          if(!active)return;
          try{
            if(view.readyState>=2&&view.videoWidth&&view.videoHeight){
              const scale=Math.min(1,720/view.videoWidth);
              canvas.width=Math.round(view.videoWidth*scale);canvas.height=Math.round(view.videoHeight*scale);
              ctx.drawImage(view,0,0,canvas.width,canvas.height);
              const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
              const result=decode(pixels.data,pixels.width,pixels.height,{inversionAttempts:'dontInvert'});
              if(result){
                const token=attendanceCameraToken(result.data,window.location.origin);
                if(token){stop();setOpen(false);setMessage('Đã đọc mã. Xem kết quả xác thực chấm công ở thông báo phía trên.');callback.current(token);return;}
                setMessage('Đây không phải QR chấm công của địa chỉ máy chủ đang mở. Hãy dùng QR mới từ cùng hệ thống.');
              }
            }
            timer=setTimeout(frame,180);
          }catch{stop();setOpen(false);setMessage('Không đọc được camera. Hãy mở lại camera và thử lại.');}
        }
        frame();
      }catch(error){
        if(!active)return;
        stop();setOpen(false);
        setMessage(error.name==='NotAllowedError'?'Camera chưa được cấp quyền. Cho phép camera cho trang web trong Safari rồi thử lại.':error.name==='SecureContextRequired'?'Camera cần HTTPS và chứng chỉ được tin cậy.':error.name==='NotFoundError'?'Không tìm thấy camera trên thiết bị.':'Không mở được camera. Đóng ứng dụng đang dùng camera rồi thử lại.');
      }
    }
    start();
    return()=>{stop();document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',pause);};
  },[open,disabled]);
  return <section className="attendance-camera" aria-label="Camera quét QR chấm công">
    <h3>Quét mã trên máy tính bằng điện thoại</h3>
    <p>Dùng tài khoản của bạn trên thiết bị chính đã liên kết để quét mã do Admin phát. Vị trí được dùng để đối chiếu nơi quét. Hình ảnh camera chỉ xử lý trên thiết bị.</p>
    <button type="button" className="ui-button" disabled={disabled||checking} onClick={toggle}>{checking?'Đang kiểm tra thiết bị…':open?'Tắt camera':'Mở camera quét QR'}</button>
    {deviceError&&<div role="alert"><p>{deviceError}</p><a className="ui-button" href="#/work/devices">Thiết bị của tôi</a></div>}
    {open&&<video ref={video} muted playsInline autoPlay aria-label="Hình ảnh camera quét mã"/>}
    {message&&<p role="status">{message}</p>}
  </section>;
}

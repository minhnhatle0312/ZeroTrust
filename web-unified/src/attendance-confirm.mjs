// A QR is a one-use challenge, not permission to clock in. The linked browser
// must sign it and the API must still validate the current user, MFA and device.
export async function confirmAttendanceQr({api,token,owner,currentSession,keys,location=null,crypto=globalThis.crypto,now=Date.now}){
  const session=currentSession();
  const fail=(code,message)=>{throw Object.assign(Error(message),{code});};
  const check=()=>{if(!session||currentSession()!==session)fail('DEVICE_SESSION_CHANGED','Phiên đã thay đổi. Hãy đăng nhập lại.');};
  check();
  if(!/^[A-Za-z0-9_-]{43}$/.test(token||''))fail('ATTENDANCE_QR_INVALID','Mã chấm công không hợp lệ. Hãy tạo mã mới.');
  const [profile,devices,status]=await Promise.all([api('/api/profile'),api('/api/me/devices'),api('/api/attendance/qr/status','POST',{token})]);
  check();
  if(profile.id!==owner)fail('DEVICE_SESSION_CHANGED','Tài khoản đã thay đổi. Hãy tạo mã mới.');
  const qr=status.qr;
  if(qr?.state!=='open'||!['check-in','check-out'].includes(qr.action)||!Number.isSafeInteger(qr.expires)||now()>=qr.expires)
    fail('ATTENDANCE_QR_INVALID','Mã đã hết hạn hoặc đã dùng. Hãy tạo mã mới.');
  const local=await keys.list();
  const record=local.find(r=>r.owner===owner&&r.privateKey?.type==='private'&&r.privateKey.extractable===false&&
    devices.devices.some(d=>d.id===r.deviceId&&d.status==='linked'&&d.attendance_role==='primary'&&d.credential_id===r.credentialId));
  if(!record)fail('ATTENDANCE_PRIMARY_REQUIRED','Trình duyệt này không phải thiết bị chính đã liên kết. Thiết bị phụ chỉ xem lịch và bảng công. Kiểm tra tại Thiết bị của tôi.');
  check();
  if(!crypto?.subtle)fail('DEVICE_KEY_STORAGE','Trình duyệt chưa hỗ trợ khóa bảo mật. Hãy mở bằng Chrome hoặc Edge trên localhost.');
  const message='ZeroTrust/attendance-qr/v1:'+JSON.stringify([token,owner,qr.action,record.credentialId,location]);
  const bytes=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},record.privateKey,new TextEncoder().encode(message));
  const signature=btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  check();
  if(now()>=qr.expires)fail('ATTENDANCE_QR_INVALID','Mã vừa hết hạn. Hãy tạo mã mới.');
  try{return await api('/api/attendance/qr/scan/'+qr.action,'POST',{token,credentialId:record.credentialId,location,signature});}
  catch(error){
    if(!error.status||error.status>=500)fail('ATTENDANCE_OUTCOME_UNKNOWN','Chưa xác nhận được kết quả. Kiểm tra bảng công trước khi thử lại.');
    throw error;
  }
}

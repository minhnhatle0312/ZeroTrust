// A QR is a one-use challenge, not permission to clock in. The linked browser
// must sign it and the API must still validate the current user, MFA and device.
export async function confirmAttendanceQr({api,token,owner,currentSession,keys,location=null,crypto=globalThis.crypto,now=Date.now}){
  const session=currentSession();
  const fail=(code,message)=>{throw Object.assign(Error(message),{code});};
  const check=()=>{if(!session||currentSession()!==session)fail('DEVICE_SESSION_CHANGED','Phiên đã thay đổi. Hãy đăng nhập lại.');};
  check();
  if(!/^[A-Za-z0-9_-]{43}$/.test(token||''))fail('ATTENDANCE_QR_INVALID','Mã chấm công không hợp lệ. Hãy quét mã mới trên màn hình Admin.');
  const [profile,devices,status]=await Promise.all([api('/api/profile'),api('/api/me/devices'),api('/api/attendance/qr/status','POST',{token})]);
  check();
  if(profile.id!==owner)fail('DEVICE_SESSION_CHANGED','Tài khoản đã thay đổi. Hãy quét mã mới trên màn hình Admin.');
  const qr=status.qr;
  const supplement=qr?.supplementDay&&qr.action==='supplement/'+qr.supplementDay;
  if(qr?.state!=='open'||(!supplement&&!['check-in','check-out'].includes(qr.action))||!Number.isSafeInteger(qr.expires)||now()>=qr.expires)
    fail('ATTENDANCE_QR_INVALID','Mã đã hết hạn hoặc đã dùng. Hãy quét mã mới trên màn hình Admin.');
  if(qr.locationRequired===true&&location==null)
    fail('QR_POLICY_MISMATCH','Dịch vụ QR đang yêu cầu GPS. Chưa ghi giờ công. Kiểm tra phiên bản API chấm công trên hai máy.');
  const record=await attendanceKey(owner,devices.devices,keys);
  check();
  if(!crypto?.subtle)fail('DEVICE_KEY_STORAGE','Trình duyệt chưa hỗ trợ khóa bảo mật. Hãy mở bằng Chrome hoặc Edge trên localhost.');
  const message='ZeroTrust/attendance-qr/v1:'+JSON.stringify([token,owner,qr.action,record.credentialId,location]);
  const bytes=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},record.privateKey,new TextEncoder().encode(message));
  const signature=btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  check();
  if(now()>=qr.expires)fail('ATTENDANCE_QR_INVALID','Mã vừa hết hạn. Hãy quét mã mới trên màn hình Admin.');
  try{return await api('/api/attendance/qr/scan/'+(supplement?'supplement':qr.action),'POST',{token,credentialId:record.credentialId,location,signature});}
  catch(error){
    if(['DEVICES_TOO_FAR','PROXIMITY_UNCERTAIN'].includes(error.code))
      fail('QR_POLICY_MISMATCH','Dịch vụ QR trả lỗi vị trí. Kiểm tra bảng công và phiên bản API trên cả hai máy trước khi thử lại.');
    if(!error.status||error.status>=500)fail('ATTENDANCE_OUTCOME_UNKNOWN','Chưa xác nhận được kết quả. Kiểm tra bảng công trước khi thử lại.');
    throw error;
  }
}

export function scanLocation(report=()=>{},geo=globalThis.navigator?.geolocation,admin=false){
  return new Promise(resolve=>{
    let done=false;
    const timer=setTimeout(()=>finish(null,'Quá thời gian chờ vị trí.'),admin?21000:7000);
    function finish(value,message=''){
      if(done)return;
      done=true;clearTimeout(timer);report(message);resolve(value);
    }
    function request(precise){
      try{
        geo.getCurrentPosition(({coords:{latitude,longitude,accuracy},timestamp})=>{
          if(!accuracy)return finish(null,'Thiết bị không cung cấp sai số vị trí.');
          finish({latitude,longitude,accuracy,timestamp:Math.floor(timestamp)});
        },error=>{
          if(done)return;
          if(error?.code===1)return finish(null,'Quyền vị trí đang bị chặn.');
          if(precise)return request(false);
          finish(null,error?.code===3?'Quá thời gian chờ vị trí.':'Thiết bị chưa xác định được vị trí.');
        },{enableHighAccuracy:precise,maximumAge:admin?0:10000,timeout:admin?(precise?13000:6000):(precise?4000:2000)});
      }catch{finish(null,'Trình duyệt không hỗ trợ định vị ở địa chỉ này.');}
    }
    request(true);
  });
}

export async function attendanceKey(owner,devices,keys){
  const primary=devices.find(d=>d.status==='linked'&&d.attendance_role==='primary');
  let local;
  try{local=await keys.list();}
  catch{throw Error('Không đọc được khóa thiết bị. Hãy mở trình duyệt thường và cho phép lưu dữ liệu trang web.');}
  const match=d=>local.find(r=>r.owner===owner&&r.deviceId===d.id&&r.credentialId&&
    r.credentialId===d.credential_id&&r.privateKey?.type==='private'&&r.privateKey.extractable===false);
  const record=primary&&match(primary);
  if(record)return record;
  const here=devices.find(d=>d.status==='linked'&&match(d));
  const message=here
    ? 'Trình duyệt này đã liên kết với “'+here.label+'”. Để chấm công tại đây, mở Thiết bị của tôi và chọn thiết bị này làm thiết bị chính.'
    : 'Trình duyệt chưa có khóa tại địa chỉ web này. Nếu vừa đổi mạng hoặc trình duyệt, vào Thiết bị của tôi → Đăng ký thiết bị → Liên kết trình duyệt này → Chọn làm thiết bị chính.';
  throw Object.assign(Error((primary?'Thiết bị chính hiện tại là “'+primary.label+'”. ':'')+message),{code:'ATTENDANCE_PRIMARY_REQUIRED'});
}

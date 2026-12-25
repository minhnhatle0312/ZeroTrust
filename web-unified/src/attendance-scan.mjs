const key='nhip-attendance-scan-v1';
const valid=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
export function scanOutcome(result){
  if(result?.outcome==='MANUAL_REVIEW'){
    const labels={DEVICES_TOO_FAR:'Máy chủ trả về quy tắc khoảng cách cũ. Kết quả này chưa xác định được hai máy ở xa nhau.',PROXIMITY_UNCERTAIN:'Sai số vị trí chưa đủ để xác nhận hai máy ở gần nhau.',OUTSIDE_SITE:'Vị trí nằm ngoài khu vực chấm công.',SITE_LOCATION_STALE:'Mẫu vị trí đối chiếu văn phòng đã cũ.',SITE_LOCATION_UNCERTAIN:'Sai số GPS chưa đủ để xác nhận trong khu vực chấm công.',NETWORK_CHANGED:'Địa chỉ mạng thay đổi so với lượt trước, cần quản lý đối chiếu.'};
    const reasons=(Array.isArray(result.reviewReasons)?result.reviewReasons:[]).map(r=>labels[r]).filter(Boolean);
    const d=result.locationDiagnostics,metric=v=>Number.isFinite(v)&&v>=0?Math.ceil(v):null;
    const detail=d&&[d.issuerAccuracyMeters,d.scannerAccuracyMeters,d.distanceMeters].every(v=>metric(v)!==null)?` Sai số máy phát QR: ${metric(d.issuerAccuracyMeters)} m; điện thoại: ${metric(d.scannerAccuracyMeters)} m; khoảng cách ước tính: ${metric(d.distanceMeters)} m.`:'';
    const request=/^[a-f0-9-]{36}$/i.test(result.requestId||'')?result.requestId:'chưa có';
    return {state:'review',message:'Chưa ghi giờ công; cần xác minh thủ công. '+reasons.join(' ')+detail+' Kiểm tra phiên bản dịch vụ QR trên cả hai máy và gửi quản lý mã đối soát: '+request};
  }
  if(result?.record){
    const receipt=result.receipt;
    const detail=receipt&&Number.isFinite(Date.parse(receipt.serverTime))?' '+[receipt.name,receipt.username,receipt.team].filter(Boolean).join(' · ')+' · '+(receipt.action==='check-in'?'Giờ vào':'Giờ ra')+': '+new Date(receipt.serverTime).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})+' (giờ máy chủ).':'';
    return {state:'done',message:'Đã xác thực thiết bị và ghi nhận chấm công thành công.'+detail+' Xem bảng công để đối chiếu. QR không xác nhận vị trí có mặt.'};
  }
  return {state:'error',message:'Chưa xác nhận được giờ công. Hãy kiểm tra bảng công trước khi thử lại.'};
}
export function clearAttendanceScan(storage){try{storage.removeItem(key);}catch{}}
export function readAttendanceScan(storage,now=Date.now()){
  try{
    const scan=JSON.parse(storage.getItem(key));
    if(valid(scan?.token)&&Number.isSafeInteger(scan.deadline)&&scan.deadline>now&&scan.deadline<=now+60000)return scan;
  }catch{}
  clearAttendanceScan(storage);return null;
}
// Capture before OIDC consumes the fragment. Never send the QR in a callback URL.
export function captureAttendanceScan(win,now=Date.now()){
  let storage;try{storage=win.sessionStorage;}catch{}
  if(win.location.pathname!=='/attendance-scan')return readAttendanceScan(storage,now);
  const search=win.location.search;
  const params=new URLSearchParams(win.location.hash.slice(1));
  const token=params.get('q');
  win.history.replaceState(null,'','/');
  clearAttendanceScan(storage);
  if(!valid(token)||params.size!==1||search)return {error:true};
  const scan={token,deadline:now+60000};
  try{storage.setItem(key,JSON.stringify(scan));}catch{return {error:true};}
  return scan;
}

// Local exercise only. No credentials, network calls or live attendance records.
export function simulateScan({session,primary,code,network}){
 if(!session)return {allowed:false,reason:'Phiên đã bị thu hồi'};
 if(code!=='open')return {allowed:false,reason:code==='used'?'Mã đã được dùng':'Mã đã hết hạn'};
 if(!primary)return {allowed:false,reason:'Thiết bị không phải máy chính'};
 return {allowed:true,reason:network?'Ghi giờ và cảnh báo đổi IP so với lần trước':'Ghi giờ'};
}

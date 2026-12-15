// Web installation UUID is not ANDROID_ID/IDFV. A native shell must explicitly
// supply those values; they remain metadata, not a substitute for a signed key.
function fail(code){throw Object.assign(new Error(code),{code});}
export function secureDeviceId(crypto=globalThis.crypto){
  if(globalThis.isSecureContext===false||!crypto?.getRandomValues)fail('DEVICE_SECURE_CONTEXT_REQUIRED');
  if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
export async function appIdentity(){
  if(globalThis.NhipNative?.getIdentity){
    const value=JSON.parse(await globalThis.NhipNative.getIdentity());
    if(['android_id','idfv'].includes(value.kind)&&typeof value.id==='string')return {appIdKind:value.kind,appId:value.id,phoneLabel:value.model||''};
    throw Error('Ứng dụng chưa cung cấp định danh hợp lệ.');
  }
  const key='nhip-installation-id';
  let id;
  try{id=localStorage.getItem(key);}catch{fail('DEVICE_IDENTITY_STORAGE');}
  if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id||'')){
    id=secureDeviceId();
    try{localStorage.setItem(key,id);if(localStorage.getItem(key)!==id)fail('DEVICE_IDENTITY_STORAGE');}
    catch{fail('DEVICE_IDENTITY_STORAGE');}
  }
  return {appIdKind:'web_installation',appId:id,phoneLabel:''};
}
// A first browser fix can be coarse. Give GPS a bounded opportunity to improve;
// never fabricate coordinates or lower the server's location requirements.
export function bestPosition(geo,success,failure,{waitMs=10000,now=Date.now}={}){
  if(typeof geo.watchPosition!=='function')return geo.getCurrentPosition(success,failure,{enableHighAccuracy:true,maximumAge:0,timeout:15000});
  let best=null,finished=false,watch,timer;
  function fresh(p){return p&&Number.isFinite(p.coords?.accuracy)&&p.coords.accuracy>0&&now()-p.timestamp<30000&&p.timestamp<=now()+1000;}
  function finish(error){
    if(finished)return;finished=true;clearTimeout(timer);
    if(watch!==undefined)geo.clearWatch(watch);
    if(error?.code===1)failure(error);
    else if(fresh(best))success(best);
    else failure(error||{code:3});
  }
  timer=setTimeout(()=>finish(),waitMs);
  try{
    watch=geo.watchPosition(p=>{
      if(finished||!fresh(p))return;
      if(!best||!fresh(best)||p.coords.accuracy<best.coords.accuracy)best=p;
      if(best.coords.accuracy<=10)finish();
    },e=>{if(e.code===1)finish(e);},{enableHighAccuracy:true,maximumAge:0,timeout:waitMs});
    if(finished)geo.clearWatch(watch);
  }catch{finish({code:2});}
}
export function currentPosition(geo=globalThis.navigator?.geolocation){
  return new Promise((resolve,reject)=>{
    const error=(code,message)=>reject(Object.assign(Error(message),{code}));
    if(globalThis.isSecureContext===false)return error('LOCATION_HTTPS_REQUIRED','Vị trí cần địa chỉ HTTPS với chứng chỉ đã được tin cậy.');
    if(!geo)return error('LOCATION_UNAVAILABLE','Trình duyệt không hỗ trợ vị trí.');
    bestPosition(geo,p=>resolve({latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy,timestamp:Math.trunc(p.timestamp)}),e=>{
      if(e.code===1)return error('LOCATION_DENIED','Quyền vị trí đang bị chặn. Cho phép vị trí cho trang web trong Safari và bật Dịch vụ định vị cho Trang web Safari trong Cài đặt iPhone.');
      if(e.code===3)return error('LOCATION_TIMEOUT','Lấy vị trí quá thời gian. Kiểm tra tín hiệu vị trí rồi thử lại.');
      error('LOCATION_UNAVAILABLE','Chưa lấy được vị trí hiện tại. Kiểm tra Dịch vụ định vị và thử lại.');
    });
  });
}

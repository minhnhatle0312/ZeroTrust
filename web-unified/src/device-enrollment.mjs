import QRCode from '../vendor/qr-matrix.mjs';
import {appIdentity,secureDeviceId} from './device-identity.mjs';

const storageKey='nhip-device-enrollment-v1';
const token32=/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const lifetime=180000;
const flow='/api/me/device-enrollments/';
export const devicePath=id=>'/api/me/devices/'+encodeURIComponent(id);
export const platforms={android:'Android',ios:'iOS / iPadOS',windows:'Windows',macos:'macOS',linux:'Linux',unknown:'Chưa xác định'};
export const states={pending:'PENDING',linked:'LINKED',revoked:'REVOKED'};
function fail(code){throw Object.assign(new Error(code),{code});}

function httpsEndpoint(value){
  const u=new URL(value);
  const host=u.hostname.toLowerCase().replace(/\.$/,'');
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!host||
     /^(?:localhost|.*\.localhost|127\..*|0\..*|\[::1?\]|\[::ffff:.*\])$/.test(host))throw Error();
  return u;
}
export function mobileOrigin({publicOrigin,currentOrigin,identityUrl,apiUrl}){
  try{
    const u=httpsEndpoint(publicOrigin);
    if(u.pathname!=='/'||u.origin!==currentOrigin||![u.origin,u.origin+'/'].includes(publicOrigin))return null;
    httpsEndpoint(identityUrl);
    httpsEndpoint(new URL(apiUrl||'/',u.origin));
    return u.origin;
  }catch{return null;}
}

// The /enroll fragment is consumed before the identity adapter is initialized.
// Keycloak sees the existing root callback. AuthGate restores the allowlisted
// route from the same tab after authentication, independently of the reference.
export function captureScan(win,origin,now=Date.now()){
  const {pathname,hash,search}=win.location;
  if(pathname!=='/enroll')return null;
  try{
    win.history.replaceState(null,'','/');
    const storage=win.sessionStorage;
    storage.removeItem(storageKey);
    storage.removeItem('nhip-return-section-A');
    if(!origin||origin!==win.location.origin)return 'unconfigured';
    const reference=hash.startsWith('#r=')?hash.slice(3):'';
    if(search||reference.length!==43||!token32.test(reference))return 'invalid';
    storage.setItem('nhip-return-section-A','#/work/enroll');
    storage.setItem(storageKey,JSON.stringify({reference,deadline:now+lifetime}));
    return 'accepted';
  }catch{return 'unavailable';}
}
export function scanInTab(storage,now=Date.now()){
  try{
    const scan=JSON.parse(storage.getItem(storageKey));
    if(token32.test(scan?.reference)&&Number.isSafeInteger(scan.deadline)&&scan.deadline>now&&scan.deadline<=now+lifetime)return scan;
    storage.removeItem(storageKey);
  }catch{}
  return null;
}
export function clearScan(storage,reference){
  try{if(reference===undefined||JSON.parse(storage.getItem(storageKey))?.reference===reference)storage.removeItem(storageKey);}catch{}
}
export function qrFor(result,origin,deviceId,now=Date.now()){
  if(!origin||httpsEndpoint(origin).origin!==origin||result?.deviceId!==deviceId||result.reference?.length!==43||!token32.test(result.reference)||
    result.enrollmentPath!=='/enroll#r='+result.reference||!Number.isSafeInteger(result.expiresAt)||result.expiresAt<=now)fail('ENROLLMENT_UNAVAILABLE');
  const code=new QRCode(0,0); // Automatic version, error correction M.
  code.addData(origin+result.enrollmentPath);
  code.make();
  // Keep only drawable modules and the deadline in React state.
  return {modules:code.modules,expiresAt:Math.min(result.expiresAt,now+lifetime),deviceId};
}
export function sessionIdentity(claims){
  if(![claims?.iss,claims?.sub,claims?.sid].every(x=>typeof x==='string'&&x.length))return null;
  return JSON.stringify([claims.iss,claims.sub,claims.sid]);
}
function sameSession(expected,current){
  if(!expected||expected!==current())fail('DEVICE_SESSION_CHANGED');
}
export async function inspectScan({api,scan,session,current,now=Date.now}){
  sameSession(session,current);
  if(!scan||!token32.test(scan.reference)||now()>=scan.deadline)fail('ENROLLMENT_UNAVAILABLE');
  const info=await api(flow+'inspect','POST',{reference:scan.reference});
  sameSession(session,current);
  if(!info?.deviceId||typeof info.label!=='string'||!Number.isSafeInteger(info.expiresAt)||now()>=info.expiresAt)fail('ENROLLMENT_UNAVAILABLE');
  return info;
}

// GET can establish server state, but it cannot identify which local key won
// an ambiguous completion. Never promote a local record based on this read.
export async function readLinkState(api,id){
  const {device}=await api(devicePath(id));
  return device?.id===id&&Object.hasOwn(states,device.status)?states[device.status]:null;
}
function signature64(bytes){
  const raw=new Uint8Array(bytes);
  if(raw.length!==64)fail('INVALID_DEVICE_PROOF');
  return btoa(String.fromCharCode(...raw)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}

export async function linkPhone({api,scan,info,owner,session,current,keys,crypto=globalThis.crypto,now=Date.now}){
  function check(){
    sameSession(session,current);
    if(!owner||!token32.test(scan?.reference)||now()>=Math.min(scan.deadline,info.expiresAt))fail('ENROLLMENT_UNAVAILABLE');
  }
  check();
  if(globalThis.isSecureContext===false||!crypto?.subtle)fail('DEVICE_SECURE_CONTEXT_REQUIRED');
  const identity={...await appIdentity(),identityConsent:true};
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  const publicKey=await crypto.subtle.exportKey('jwk',pair.publicKey);
  const id=secureDeviceId(crypto);
  const record={id,owner,deviceId:info.deviceId,privateKey:pair.privateKey,credentialId:null};
  let stored=false,submitted=false;
  try{
    check();
    await keys.add(record);stored=true;
    const saved=await keys.get(id);
    if(saved?.owner!==owner||saved.deviceId!==info.deviceId||saved.privateKey?.type!=='private'||saved.privateKey.extractable!==false)fail('DEVICE_KEY_STORAGE');
    check();
    const {challenge,deviceId,expiresAt}=await api(flow+'challenge','POST',{reference:scan.reference,publicKey});
    if(deviceId!==info.deviceId||!token32.test(challenge)||!Number.isSafeInteger(expiresAt)||expiresAt>info.expiresAt)fail('CHALLENGE_UNAVAILABLE');
    check();
    if(now()>=expiresAt)fail('CHALLENGE_UNAVAILABLE');
    const bytes=new TextEncoder().encode('ZeroTrust/device-enrollment/v1:'+challenge);
    const signature=signature64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},saved.privateKey,bytes));
    check();
    if(now()>=expiresAt)fail('CHALLENGE_UNAVAILABLE');
    submitted=true;
    const result=await api(flow+'complete','POST',{reference:scan.reference,challenge,signature,identity});
    if(result?.deviceId!==deviceId||result.deviceStatus!=='linked'||!result.credentialId)fail('DEVICE_OUTCOME_UNKNOWN');
    await keys.put({...saved,credentialId:result.credentialId});
    sameSession(session,current);
    return result;
  }catch(error){
    if(!submitted&&stored)await keys.remove(id).catch(()=>{});
    // A lost reply may follow a commit. Preserve this attempt's key and never replay.
    if(submitted&&(!error?.status||error.status>=500)&&error?.code!=='DEVICE_SESSION_CHANGED')fail('DEVICE_OUTCOME_UNKNOWN');
    if(submitted&&error?.status>=400&&error.status<500)await keys.remove(id).catch(()=>{});
    throw error;
  }
}

export function deviceMessage(e){
  const code=/^[A-Z][A-Z0-9_]{0,79}$/.test(e?.code||'')?e.code:null;
  const request=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(e?.requestId||'')?e.requestId:null;
  return deviceMessageText(e)+(code?' Mã lỗi: '+code+'.':'')+(request?' Mã yêu cầu: '+request+'.':'');
}
function deviceMessageText(e){
  if(['NotSupportedError','DataCloneError','QuotaExceededError','SecurityError','InvalidAccessError'].includes(e?.name))
    return 'Trình duyệt không sử dụng được khóa hoặc bộ nhớ bảo mật. Hãy kiểm tra dung lượng và mở mã trong Safari hoặc Chrome.';
  switch(e?.code){
    case 'DEVICE_SECURE_CONTEXT_REQUIRED':return 'Cần mở địa chỉ HTTPS của máy chủ trong Safari và tin cậy chứng chỉ CA. Không dùng HTTP để liên kết khóa.';
    case 'DEVICE_IDENTITY_STORAGE':return 'Safari không lưu được định danh thiết bị. Mở tab thông thường, kiểm tra dung lượng và quyền lưu dữ liệu trang web. Không xóa dữ liệu nếu đã có khóa liên kết.';
    case 'INVALID_DEVICE_FIELDS':return 'Dữ liệu liên kết không khớp phiên bản máy chủ. Tải lại trang trên cả máy phát QR và iPhone, rồi cấp mã mới.';
    case 'INVALID_DEVICE_PUBLIC_KEY':case 'INVALID_DEVICE_PROOF':return 'Không xác minh được khóa hoặc chữ ký thiết bị. Cập nhật Safari/iOS rồi cấp mã liên kết mới.';
    case 'DEVICE_LIMIT':return 'Tối đa 3 thiết bị hoạt động. Thu hồi thiết bị cũ trước khi thêm mới.';
    case 'DEVICE_IDENTITY_CONSENT_REQUIRED':return 'Cần đồng ý lưu định danh ứng dụng để đăng ký thiết bị.';
    case 'INVALID_DEVICE_IDENTITY':return 'Định danh ứng dụng không hợp lệ. Mở lại ứng dụng và thử đăng ký lại.';
    case 'DEVICE_IDENTITY_DUPLICATE':return 'Safari/ứng dụng này còn một thiết bị đã đăng ký chưa thu hồi. Hãy dùng bản ghi LINKED hiện có. Thu hồi khóa chỉ bỏ liên kết, không bỏ đăng ký; muốn đăng ký lại phải chọn Thu hồi thiết bị trên đúng bản ghi còn hoạt động.';
    case 'DEVICE_PRIMARY_CONFLICT':return 'Thiết bị chính vừa thay đổi. Tải lại danh sách trước khi chọn lại.';
    case 'DEVICE_PRIMARY_NOT_READY':return 'Cần khai báo định danh và liên kết khóa cho thiết bị trước khi chọn làm thiết bị chính.';
    case 'ATTENDANCE_PRIMARY_REQUIRED':return 'Chỉ thiết bị chính được chấm công. Thiết bị phụ dùng để xem lịch và bảng công.';
    case 'DEVICE_POLICY_PENDING':return 'Chức năng thiết bị đang chờ quản trị viên cập nhật cấu hình máy chủ.';
    case 'DEVICE_OUTCOME_UNKNOWN':return 'Chưa xác nhận được kết quả. Mở danh sách thiết bị để đối chiếu. Nếu đã liên kết nhưng không dùng được khóa, hãy thu hồi khóa trước khi cấp QR mới.';
    case 'DEVICE_KEY_STORAGE':return 'Trình duyệt không lưu hoặc đọc lại được khóa. Hãy mở bằng Safari hoặc Chrome ở chế độ thông thường và kiểm tra dung lượng.';
    case 'DEVICE_SESSION_CHANGED':case 'INVALID_TOKEN':case 'SESSION_REVOKED':return 'Phiên đăng nhập đã thay đổi. Hãy đăng nhập lại rồi quét mã mới.';
    case 'ENROLLMENT_UNAVAILABLE':return 'Mã đã hết hạn, đã dùng, đã được cấp lại hoặc thuộc tài khoản khác. Kiểm tra tài khoản và quét mã mới.';
    case 'CHALLENGE_IN_PROGRESS':case 'CHALLENGE_UNAVAILABLE':return 'Thử thách đã hết hạn hoặc đang được xử lý ở lượt khác. Hãy cấp QR mới.';
    case 'DEVICE_VERSION_CONFLICT':return 'Thiết bị đã thay đổi. Tải lại danh sách trước khi thao tác tiếp.';
    case 'DEVICE_SCHEMA_PENDING':case 'ENROLLMENT_SCHEMA_PENDING':return 'Backend chưa sẵn sàng cho thao tác này. Hãy liên hệ quản trị viên.';
    case 'DEVICE_REVOKED':case 'DEVICE_ALREADY_LINKED':case 'CREDENTIAL_UNAVAILABLE':return 'Trạng thái thiết bị hoặc khóa đã thay đổi. Hãy tải lại danh sách.';
    default:return e?.status===403?'Tài khoản hiện tại không có quyền thực hiện thao tác này.':'Không hoàn tất được thao tác. Kiểm tra kết nối và tải lại trạng thái thiết bị.';
  }
}

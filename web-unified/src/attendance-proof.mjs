const prefix='ZeroTrust/attendance/v1:';

function onePosition(getLocation) {
  return new Promise(resolve=>{
    try {
      const geolocation=getLocation();
      if (!geolocation) { resolve(null); return; }
      geolocation.getCurrentPosition(p=>resolve({latitude:p.coords.latitude,longitude:p.coords.longitude,
        accuracy:p.coords.accuracy,timestamp:Math.trunc(p.timestamp)}),()=>resolve(null),
      {enableHighAccuracy:true,maximumAge:0,timeout:8000});
    } catch { resolve(null); }
  });
}

export async function signedPunch({api,action,owner,currentSession,keys,shareLocation,getLocation,crypto=globalThis.crypto,now=Date.now}) {
  const session=currentSession();
  function checkSession() {
    if (!session || currentSession()!==session) throw Error('Phiên đã thay đổi. Hãy đăng nhập lại trước khi chấm công.');
  }
  checkSession();
  const {devices}=await api('/api/me/devices');
  const local=await keys.list();
  const record=local.find(r=>r.owner===owner && r.privateKey?.type==='private' && r.privateKey.extractable===false &&
    devices.some(d=>d.status==='linked' && d.id===r.deviceId && d.credential_id===r.credentialId));
  if (!record) throw Error('Chưa tìm thấy khóa đã liên kết của bạn trên trình duyệt này. Mở mục Thiết bị để kiểm tra.');
  checkSession();
  const location=shareLocation ? await onePosition(getLocation) : null;
  checkSession();
  const {challenge,messageToSign,expiresAt,deviceId,credentialId}=await api('/api/attendance/challenge','POST',{
    credentialId:record.credentialId,action,location,
  });
  const invalid=()=>{throw Error('Thử thách chấm công không hợp lệ hoặc đã hết hạn.');};
  if (deviceId!==record.deviceId || credentialId!==record.credentialId || !/^[\w-]{43}$/.test(challenge) ||
      !Number.isSafeInteger(expiresAt) || typeof messageToSign!=='string' || !messageToSign.startsWith(prefix)) invalid();
  let fields;
  try { fields=JSON.parse(messageToSign.slice(prefix.length)); } catch { invalid(); }
  if (!Array.isArray(fields) || fields.length!==10 || fields[1]!==owner || fields[3]!==deviceId ||
      fields[4]!==credentialId || fields[5]!==action || !['within','outside','uncertain','stale','unavailable'].includes(fields[6]) ||
      fields[8]!==expiresAt || fields[9]!==challenge || now()>=expiresAt) invalid();
  checkSession();
  const bytes=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},record.privateKey,new TextEncoder().encode(messageToSign));
  const signature=btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  checkSession();
  if (now()>=expiresAt) invalid();
  try {
    return await api('/api/attendance/'+action,'POST',{challenge,signature});
  } catch (error) {
    if (!error.status || error.status>=500) throw Error('Chưa rõ kết quả. Tải lại bảng công và kiểm tra mã đối soát trước khi thử lại.');
    throw error;
  }
}

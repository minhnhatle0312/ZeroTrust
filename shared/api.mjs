import {renewAccessToken,publishSession,terminalCodes} from './session.mjs';

export function createApi(keycloak,{baseUrl='',retryDelay=1100}={}) {
  let renewing=null,terminal=null;
  // Retain only a payload digest and request ID while an uncertain write is unresolved.
  const pendingWrites=new Map();
  async function renew(){
    if(!renewing)renewing=new Promise(resolve=>setTimeout(resolve,retryDelay)).then(()=>renewAccessToken(keycloak,-1)).finally(()=>{renewing=null;});
    return renewing;
  }
  return async function api(path,method='GET',body,retried=false){
    try{
    if(terminal)throw terminal;
    try{await renewAccessToken(keycloak,30);}catch{
      const e=new Error(keycloak.authenticated!==true?'Phiên đăng nhập đã kết thúc. Hãy đăng nhập lại.':'Chưa làm mới được phiên. Kiểm tra kết nối dịch vụ xác thực rồi thử lại.');
      e.code=keycloak.authenticated!==true?'INVALID_TOKEN':'IDENTITY_UNAVAILABLE';e.status=e.httpStatus=keycloak.authenticated!==true?401:503;
      if(terminalCodes.has(e.code)){terminal=e;publishSession({state:'ended',code:e.code,message:e.message});}
      throw e;
    }
    let response,writeDigest,requestKey;
    if(method!=='GET'&&globalThis.crypto?.subtle){
      const bytes=new TextEncoder().encode([keycloak.tokenParsed?.sub||'',keycloak.tokenParsed?.sid||'',method,path,JSON.stringify(body)].join('\n'));
      writeDigest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
      requestKey=pendingWrites.get(writeDigest)||crypto.randomUUID();
      pendingWrites.set(writeDigest,requestKey);
    }
    try{response=await fetch(baseUrl+path,{method,headers:{Authorization:'Bearer '+keycloak.token,...(requestKey?{'Idempotency-Key':requestKey}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});}
    catch{const e=new Error('Chưa kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');e.code='BACKEND_UNAVAILABLE';e.status=e.httpStatus=503;throw e;}
    let data;try{data=await response.json();}catch{const e=new Error('Máy chủ chưa trả dữ liệu hợp lệ. Vui lòng thử lại.');e.code='BACKEND_UNAVAILABLE';e.status=e.httpStatus=503;throw e;}
    if(writeDigest&&(response.ok||response.status<500&&data.code!=='MUTATION_ALREADY_RECEIVED'))pendingWrites.delete(writeDigest);
    // Token timestamps use whole seconds. A new login in the second of a
    // password/role change can hit the local revocation boundary. Renew reads
    // once after that boundary; mutations always require an explicit retry.
    if(response.status===401&&['SESSION_REVOKED','INVALID_TOKEN'].includes(data.code)&&method==='GET'&&!retried){
      try{await renew();}catch{
        const ended=keycloak.authenticated!==true;
        const e=new Error(ended?'Phiên đã kết thúc. Hãy đăng nhập lại để tiếp tục.':'Chưa làm mới được phiên. Hãy kiểm tra kết nối rồi thử lại.');
        e.code=ended?'INVALID_TOKEN':'IDENTITY_UNAVAILABLE';e.status=e.httpStatus=ended?401:503;
        if(ended){terminal=e;publishSession({state:'ended',code:e.code,message:e.message});}
        throw e;
      }
      return api(path,method,body,true);
    }
    if(!response.ok){
      const e=new Error(data.message || 'Không thể tải dữ liệu.');e.code=data.code;e.status=e.httpStatus=response.status;e.requestId=data.requestId;e.retryAfter=response.headers?.get?.('Retry-After') || null;
      if(terminalCodes.has(e.code)){terminal=e;publishSession({state:'ended',code:e.code,message:e.message,requestId:e.requestId});}
      else if(path==='/api/profile'&&response.status===403){publishSession({state:'denied',code:e.code});}
      throw e;
    }
    return data;
    }catch(error){
      // Only safe identifiers reach the global toast. Never publish the URL,
      // payload, token, or raw response, even when a dependency throws.
      if(typeof globalThis.dispatchEvent==='function'&&typeof globalThis.CustomEvent==='function'&&path!=='/api/security/live-alerts'){
        globalThis.dispatchEvent(new CustomEvent('iam:api-error',{detail:{
          status:Number.isInteger(error.status)?error.status:503,
          code:/^[A-Z0-9_]{1,80}$/.test(error.code||'')?error.code:'REQUEST_FAILED',
          requestId:/^[a-f0-9-]{36}$/i.test(error.requestId||'')?error.requestId:null,
        }}));
      }
      throw error;
    }
  };
}

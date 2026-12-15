import {renewAccessToken,publishSession,terminalCodes} from './session.mjs';
export const appUrl=()=>new URL(import.meta.env.BASE_URL,window.location.origin).href;

// Access tokens stay in keycloak-js memory. Never copy tokens between applications.
export function monitorSession({keycloak,apiUrl,onEnded,canCheck=()=>true,interval=15000}) {
  let stopped=false,inflight=false,transientFailures=0;
  async function check() {
    if(stopped || inflight || !canCheck() || document.visibilityState==='hidden') return;
    inflight=true;
    try {
      await renewAccessToken(keycloak,30);
      const read=()=>fetch(apiUrl+'/api/profile',{headers:{Authorization:'Bearer '+keycloak.token},cache:'no-store',signal:AbortSignal.timeout(10000)});
      let response=await read();
      // A token can expire between the local check and the backend read.
      // Retry only this protected read, never a mutation or a revoked session.
      if(response.status===401){
        const failure=await response.clone().json();
        if(failure.code==='INVALID_TOKEN'){
          await renewAccessToken(keycloak,-1);
          response=await read();
        }
      }
      if(stopped)return;
      if(response.status===401 || response.status===403) {
        const body=await response.json();
        if(terminalCodes.has(body.code)||response.status===401||response.status===403) {
          stopped=true;
          const required=['MFA_ASSURANCE_REQUIRED','MFA_SETUP_REQUIRED','REQUIRED_ACTION_PENDING'].includes(body.code);
          if(!required)keycloak.clearToken();
          publishSession({state:response.status===401||terminalCodes.has(body.code)?'ended':'denied',code:body.code});onEnded?.('Phiên đăng nhập cần được xác nhận lại.');
        }
      } else if(response.ok){transientFailures=0;publishSession({state:'available'});}
      else if(++transientFailures>=2)publishSession({state:'unavailable',code:'BACKEND_UNAVAILABLE'});
    } catch {
      if(!keycloak.authenticated && !stopped) {stopped=true;keycloak.clearToken();publishSession({state:'ended',code:'INVALID_TOKEN'});onEnded?.('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');}
      else if(!stopped&&++transientFailures>=2)publishSession({state:'unavailable',code:'IDENTITY_UNAVAILABLE'});
    } finally {inflight=false;}
  }
  const timer=setInterval(check,interval);
  window.addEventListener('focus',check);
  document.addEventListener('visibilitychange',check);
  return ()=>{stopped=true;clearInterval(timer);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);};
}

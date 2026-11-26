import React from 'react';
import {createRoot} from 'react-dom/client';
import {PhoneEnrollment} from '../../web-unified/src/Devices.jsx';
import {captureScan} from '../../web-unified/src/device-enrollment.mjs';
import {signedPunch} from '../../web-unified/src/attendance-proof.mjs';
import {deviceKeyStore} from '../../web-unified/src/device-key-store.mjs';
import {takeSection} from '../../shared/auth-controller.mjs';
import {safeReturnRoute} from '../../web-unified/src/routes.mjs';

const origin='https://phone.example.test',profile={id:'fixture-owner',name:'Fixture Owner'};
const time=Date.now(),config={deviceId:'fixture-device',label:'Điện thoại fixture',expiresAt:time+180000};
const currentSession=()=>'synthetic-session';
let publicKey;
captureScan(window,origin);
const route=takeSection(sessionStorage,'nhip-return-section-A',safeReturnRoute);
if(route)history.replaceState(null,'','/'+route);
async function api(path,method,body){
 if(method!=='POST'||body?.reference!=='A'.repeat(43))throw Error('FIXTURE_DENIED');
 if(path.endsWith('/inspect'))return config;
 if(path.endsWith('/challenge')){
   publicKey=await crypto.subtle.importKey('jwk',body.publicKey,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
   sessionStorage.setItem('fixture-public-key',JSON.stringify(body.publicKey));
   return {...config,challenge:'B'.repeat(42)+'A',expiresAt:Date.now()+60000};
 }
 if(!path.endsWith('/complete'))throw Error('FIXTURE_DENIED');
 const bytes=Uint8Array.from(atob(body.signature.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
 if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},publicKey,bytes,new TextEncoder().encode('ZeroTrust/device-enrollment/v1:'+body.challenge)))throw Error('FIXTURE_DENIED');
 return {...config,credentialId:'fixture-key',deviceStatus:'linked'};
}
createRoot(document.getElementById('root')).render(<PhoneEnrollment api={api} profile={profile} origin={origin} currentSession={currentSession}/>);

// Accessible only in this mocked Playwright entry, including after a reload.
window.verifyFixtureAttendance=async()=>{
 const keyId='fixture-key',deviceId=config.deviceId;
 const key=await crypto.subtle.importKey('jwk',JSON.parse(sessionStorage.getItem('fixture-public-key')),
   {name:'ECDSA',namedCurve:'P-256'},false,['verify']);
 let challenge, messageToSign;
 async function attendanceApi(path,method,body){
   if(path==='/api/me/devices')return {devices:[{id:deviceId,status:'linked',credential_id:keyId}]};
   if(path==='/api/attendance/challenge'&&method==='POST'&&body.action==='check-in'&&body.credentialId===keyId&&body.location===null){
     const time=Date.now(),expiresAt=time+60000;
     challenge='C'.repeat(42)+'A';
     messageToSign='ZeroTrust/attendance/v1:'+JSON.stringify(['fixture-scope',profile.id,'fixture-session',deviceId,keyId,
       'check-in','unavailable',time,expiresAt,challenge]);
     return {deviceId,credentialId:keyId,challenge,messageToSign,expiresAt};
   }
   if(path!=='/api/attendance/check-in'||method!=='POST'||!challenge||body.challenge!==challenge)throw Error('FIXTURE_DENIED');
   const signature=Uint8Array.from(atob(body.signature.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
   return crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,signature,new TextEncoder().encode(messageToSign));
 }
 let locationRequested=false;
 const verified=await signedPunch({api:attendanceApi,action:'check-in',owner:profile.id,currentSession,keys:deviceKeyStore(indexedDB),
   shareLocation:false,getLocation:()=>{locationRequested=true;return null;}});
 return verified&&!locationRequested;
};

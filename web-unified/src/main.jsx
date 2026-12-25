import React from 'react';
import {createRoot} from 'react-dom/client';
import App,{phoneOrigin} from './App.jsx';
import {captureScan,clearScan,scanInTab} from './device-enrollment.mjs';
import keycloak,{keycloakConfig,fixedCallback} from './keycloak.js';
import {AuthGate} from '../../shared/auth.jsx';
import './App.css';
import './unified.css';
import {safeReturnRoute} from './routes.mjs';
import AttendanceScanner from './AttendanceScanner.jsx';
import {captureAttendanceScan} from './attendance-scan.mjs';
const attendanceScan=captureAttendanceScan(window);
const scanned=captureScan(window,phoneOrigin);
// Expire a scan even if the user stays on the sign-in screen. After an OIDC
// navigation the new document schedules the remaining time from the same tab.
try{
  const storage=window.sessionStorage,scan=scanInTab(storage);
  if(scan)setTimeout(()=>clearScan(storage,scan.reference),Math.max(0,scan.deadline-Date.now()));
}catch{}
createRoot(document.getElementById('root')).render(scanned&&scanned!=='accepted'?
  <main className="device-phone"><section className="ui-panel"><h1>Liên kết thiết bị</h1><p role="alert">{scanned==='unconfigured'?'NOT CONFIGURED · Đường HTTPS cho điện thoại chưa sẵn sàng.':'Không thể tiếp nhận mã. Hãy mở Safari hoặc Chrome ở chế độ thông thường và quét mã mới.'}</p></section></main>:
  <AuthGate attendanceScan={Boolean(attendanceScan)} localLogin={import.meta.env.VITE_LOCAL_LOGIN==='true'} fixedCallback={fixedCallback} routeValidator={safeReturnRoute} keycloak={keycloak} identityConfig={keycloakConfig} app="A" apiUrl={import.meta.env.VITE_API_URL}>{attendanceScan?<AttendanceScanner scan={attendanceScan}/>:<App/>}</AuthGate>);

import {unifiedBuild} from './unified-build.mjs';
import {lanOrigin} from '../shared/lan-origin.mjs';

if (process.env.ZT_APP_PROFILE !== undefined && process.env.ZT_APP_PROFILE !== 'copy-dev') {
  throw Error('COPY_DEV_PROFILE_REQUIRED');
}
const localLogin=process.env.ZT_COPY_DEV_LOCAL_LOGIN==='true';
const lan=process.env.COPY_DEV_LAN_ORIGIN?lanOrigin(process.env.COPY_DEV_LAN_ORIGIN):null;
export default unifiedBuild('copy-dev', {
  VITE_LOCAL_LOGIN: localLogin||lan ? 'true' : 'false',
  VITE_DEVICE_ENROLLMENT_ORIGIN: lan||process.env.VITE_DEVICE_ENROLLMENT_ORIGIN || '',
  VITE_ATTENDANCE_QR_ENABLED: 'true',
  VITE_KEYCLOAK_URL: lan||(localLogin ? 'http://localhost:15175' : 'http://localhost:18080'), VITE_KEYCLOAK_REALM: 'company-iam-copy-dev',
  VITE_KEYCLOAK_CLIENT_ID: 'employee-portal', VITE_API_URL: localLogin||lan ? '' : 'http://localhost:13001',
});

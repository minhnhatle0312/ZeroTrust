import {unifiedBuild} from './unified-build.mjs';

if (process.env.ZT_APP_PROFILE !== undefined && process.env.ZT_APP_PROFILE !== 'copy-dev') {
  throw Error('COPY_DEV_PROFILE_REQUIRED');
}
export default unifiedBuild('copy-dev', {
  VITE_DEVICE_ENROLLMENT_ORIGIN: process.env.VITE_DEVICE_ENROLLMENT_ORIGIN || '',
  VITE_KEYCLOAK_URL: 'http://localhost:18080', VITE_KEYCLOAK_REALM: 'company-iam-copy-dev',
  VITE_KEYCLOAK_CLIENT_ID: 'employee-portal', VITE_API_URL: 'http://localhost:13001',
});

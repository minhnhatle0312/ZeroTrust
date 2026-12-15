import Keycloak from 'keycloak-js';
import {identityInstance} from '../../shared/identity-instance.mjs';
import {verifyBrowserIdentity} from './identity-profile.mjs';

export const keycloakConfig={
 url:import.meta.env.VITE_KEYCLOAK_URL,
 realm:import.meta.env.VITE_KEYCLOAK_REALM,
 clientId:import.meta.env.VITE_KEYCLOAK_CLIENT_ID,
};
export const fixedCallback = typeof __QR_LAN_CALLBACK__ === 'undefined' ? null : __QR_LAN_CALLBACK__;
verifyBrowserIdentity(keycloakConfig,{callback:fixedCallback,origin:globalThis.location?.origin,apiBase:import.meta.env.VITE_API_URL});
export default identityInstance(Keycloak,keycloakConfig);

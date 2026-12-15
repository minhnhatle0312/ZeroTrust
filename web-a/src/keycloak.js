import Keycloak from "keycloak-js";
import {identityInstance} from '../../shared/identity-instance.mjs';

export const keycloakConfig = {
  url: import.meta.env.VITE_KEYCLOAK_URL || "http://localhost:8080",
  realm: import.meta.env.VITE_KEYCLOAK_REALM || "company-iam",
  clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID || "employee-portal",
};
const keycloak = identityInstance(Keycloak,keycloakConfig);

export default keycloak;

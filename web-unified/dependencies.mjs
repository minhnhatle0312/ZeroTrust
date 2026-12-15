import path from 'node:path';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';

// Both the production bundle and browser fixture must share one React runtime.
const ownModules=fileURLToPath(new URL('./node_modules/',import.meta.url));
// Existing offline checkout can reuse installed tooling; npm ci in web-unified
// installs the independent, locked production toolchain without this fallback.
export const modules=fs.existsSync(path.join(ownModules,'vite/package.json'))?ownModules:fileURLToPath(new URL('../web-a/node_modules/',import.meta.url));
export const dependencyAliases={
 react:path.join(modules,'react'),
 'react-dom':path.join(modules,'react-dom'),
 'keycloak-js':path.join(modules,'keycloak-js/lib/keycloak.js'),
};

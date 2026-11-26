// Configuration only. No server/process startup and no file creation.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const approvedRoot = path.resolve('D:/ZeroTrust - Copy');
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

function contained(relative) {
  const target = path.resolve(root, relative);
  if (!same(root, approvedRoot) || path.relative(root, target).startsWith('..')) {
    throw Error('Copy-dev configuration requires the approved workspace.');
  }
  let current = target;
  while (current !== path.dirname(current)) {
    const info = fs.lstatSync(current, {throwIfNoEntry: false});
    if (info && (info.isSymbolicLink() || !same(fs.realpathSync(current), current))) {
      throw Error('Copy-dev paths must not follow links.');
    }
    current = path.dirname(current);
  }
  return target;
}

export function copyDevConfig(app, {mode} = {}) {
  if (!['web-a', 'web-b'].includes(app) || mode !== 'copy-dev') {
    throw Error('Use the dedicated copy-dev configuration and mode.');
  }
  if (Object.keys(process.env).some(k => /^(VITE_|NODE_OPTIONS$|NODE_PATH$)/i.test(k))) {
    throw Error('Inherited frontend overrides are not allowed.');
  }
  const envDir = contained(`.local/copy-dev/${app}`);
  const envFile = contained(`.local/copy-dev/${app}/.env`);
  if (!fs.existsSync(envFile)) throw Error('Copy-dev runtime env has not been provisioned.');
  if (fs.readdirSync(envDir).some(name => name.startsWith('.env') && name !== '.env')) {
    throw Error('Additional env files would override the reviewed configuration.');
  }
  const expected = {
    VITE_KEYCLOAK_URL: 'http://localhost:18080',
    VITE_KEYCLOAK_REALM: 'company-iam-copy-dev',
    VITE_KEYCLOAK_CLIENT_ID: app === 'web-a' ? 'employee-portal' : 'security-dashboard',
    VITE_API_URL: 'http://localhost:13001',
    VITE_SECURITY_URL: 'http://localhost:15174/',
    VITE_PORTAL_URL: 'http://localhost:15173/',
  };
  const actual = {};
  for (const raw of fs.readFileSync(envFile, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const at = line.indexOf('=');
    if (at < 1) throw Error('Invalid copy-dev env format.');
    const key = line.slice(0, at).trim();
    if (Object.hasOwn(actual, key)) throw Error('Duplicate copy-dev env key.');
    actual[key] = line.slice(at + 1).trim();
  }
  if (Object.keys(actual).length !== Object.keys(expected).length ||
      Object.entries(expected).some(([k, v]) => actual[k] !== v)) {
    throw Error('Copy-dev frontend endpoints differ from the approved contract.');
  }
  const port = app === 'web-a' ? 15173 : 15174;
  // Keep browser-readable dependency artifacts outside the denied private env tree.
  const cacheDir = contained(`.runtime/copy-dev/vite-cache/${app}`);
  return {
    root: contained(app), base: '/', envDir,
    cacheDir,
    resolve: {dedupe: ['react', 'react-dom']},
    server: {
      host: '127.0.0.1', port, strictPort: true,
      fs: {strict: true,
        allow: [contained(app), contained('shared'), contained('web-a/src'), cacheDir],
        deny: ['**/.env*', '**/*.env', '**/*.{crt,pem,key}', '**/.git/**', '**/.local/**', '**/backend/data/**']},
    },
    preview: {host: '127.0.0.1', port, strictPort: true},
    build: {outDir: contained(`.runtime/copy-dev/build/${app}`), emptyOutDir: false},
  };
}

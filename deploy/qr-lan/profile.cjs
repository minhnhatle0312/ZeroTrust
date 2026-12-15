const fs = require('node:fs');
const path = require('node:path');
const {parseEnv, isDeepStrictEqual} = require('node:util');
const contract = require('./identity.contract.json');

const runtimeRoot = path.resolve(__dirname, '../../.local/qr-lan');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireMatch(condition, field) {
  if (!condition) throw Error('QR_LAN_INVALID_' + field);
}

// All callers supply fixed leaves below their deployment root. Inspect parents
// even when the leaf (e.g. an SQLite sidecar) does not yet exist.
function checkedPath(file, {optional = false, directory = false} = {}) {
  const parent = path.dirname(file);
  if (parent !== file) checkedPath(parent, {directory:true});
  const stat = fs.lstatSync(file, {throwIfNoEntry:false});
  if (!stat && optional) return false;
  requireMatch(stat && !stat.isSymbolicLink() && fs.realpathSync(file) === file &&
    (directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1), 'PATH');
  return true;
}

function readFile(file) {
  checkedPath(file);
  return fs.readFileSync(file, 'utf8');
}

function readEnvironment(file) {
  const source = readFile(file);
  const names = new Set();
  for (const line of source.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const match = /^([A-Z][A-Z_0-9]*)=(.*)$/.exec(line);
    requireMatch(match && !names.has(match[1]), 'ENV_FORMAT');
    names.add(match[1]);
  }
  const env = parseEnv(source);
  requireMatch(isDeepStrictEqual(Object.keys(env).sort(), [...names].sort()), 'ENV_FORMAT');
  return env;
}

function checkEnvironment(actual, expected, inherited) {
  requireMatch(isDeepStrictEqual(Object.keys(actual).sort(), Object.keys(expected).sort()), 'ENV_KEYS');
  for (const [name, value] of Object.entries(expected)) {
    requireMatch(actual[name] === value && (!Object.hasOwn(inherited, name) || inherited[name] === value), name);
  }
}

function dnsOrigin(value) {
  requireMatch(typeof value === 'string' && /^https:\/\/[a-z0-9.-]+$/.test(value), 'HTTPS_ORIGIN');
  const host = value.slice(8);
  const labels = host.split('.');
  requireMatch(host.length <= 253 && labels.length >= 2 && labels.every(
    l => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l)) &&
    /^[a-z][a-z0-9-]*[a-z0-9]$/.test(labels.at(-1)) &&
    !/\.(localhost|local|invalid|test|example)$/.test(host), 'DNS_NAME');
  return value;
}

function readProfile(root, inherited) {
  requireMatch(inherited.ZT_APP_PROFILE === 'qr-lan' && !inherited.IAM_BACKEND_ENV, 'SELECTOR');
  const raw = readFile(path.join(root, 'manifest.json'));
  let m;
  try { m = JSON.parse(raw); } catch { throw Error('QR_LAN_INVALID_MANIFEST'); }
  requireMatch(m && m.profile === 'qr-lan' && m.project === contract.project && m.realm === contract.realm &&
    typeof m.runtimeRoot === 'string' && path.isAbsolute(m.runtimeRoot) && path.normalize(m.runtimeRoot) === root &&
    typeof m.deploymentId === 'string' && uuid.test(m.deploymentId) &&
    typeof m.auditInstance === 'string' && uuid.test(m.auditInstance), 'MANIFEST');
  const webOrigin = dnsOrigin(m.webOrigin);
  const realmPath = '/realms/' + contract.realm;
  requireMatch(typeof m.publicIssuer === 'string' && m.publicIssuer.endsWith(realmPath), 'ISSUER');
  const iamOrigin = dnsOrigin(m.publicIssuer.slice(0, -realmPath.length));
  requireMatch(iamOrigin !== webOrigin && m.redirectUri === webOrigin + '/', 'REDIRECT');
  return {manifest:m, iamOrigin, webOrigin};
}

function webProfile(root, inherited) {
  const {manifest, iamOrigin, webOrigin} = readProfile(root, inherited);
  const expected = {
    VITE_KEYCLOAK_URL:iamOrigin, VITE_KEYCLOAK_REALM:contract.realm,
    VITE_KEYCLOAK_CLIENT_ID:contract.client.clientId,
    VITE_DEVICE_ENROLLMENT_ORIGIN:webOrigin, VITE_API_URL:'',
  };
  checkEnvironment(readEnvironment(path.join(root, 'web-unified.env')), expected, inherited);
  return {values:expected, callback:manifest.redirectUri, deploymentId:manifest.deploymentId};
}

module.exports = {runtimeRoot, readProfile, webProfile, checkedPath, readEnvironment, checkEnvironment, requireMatch, contract};

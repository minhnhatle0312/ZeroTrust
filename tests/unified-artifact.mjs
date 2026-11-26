import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

// Called only inside the fixture build process, before loading Vite.
export function syntheticBackendSecrets() {
  return ['KEYCLOAK_ADMIN_CLIENT_SECRET', 'AUDIT_SERVICE_TOKEN'].map(key => {
    const marker = 'fixture-private-' + randomUUID();
    process.env[key] = marker;
    return marker;
  });
}

export function checkArtifact(output, {stamp, publicValues, markers}) {
  const js = [];
  function inspect(dir) {
    for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
      const file = path.join(dir, entry.name);
      if (entry.isSymbolicLink() || /^(?:\.env(?:\.|$))|\.(?:pem|key|p12|sqlite(?:-wal|-shm)?)$/i.test(entry.name)) {
        throw Error('PRIVATE_BUILD_FILE');
      }
      if (entry.isDirectory()) { inspect(file); continue; }
      if (!entry.isFile()) throw Error('UNEXPECTED_BUILD_FILE');
      const data = fs.readFileSync(file);
      if (markers.some(marker => data.includes(marker))) throw Error('PRIVATE_VALUE_IN_ARTIFACT');
      if (entry.name.endsWith('.js')) js.push(data.toString('utf8'));
    }
  }
  inspect(output);
  if (!fs.statSync(path.join(output,'index.html')).isFile() || !js.length ||
      !publicValues.every(value => js.some(chunk => chunk.includes(value)))) throw Error('BUILD_PUBLIC_CONFIG');

  const manifest = path.join(output,'qr-lan-build.json');
  if (stamp) {
    let actual;
    try { actual = JSON.parse(fs.readFileSync(manifest,'utf8')); } catch { throw Error('BUILD_MANIFEST_INVALID'); }
    if (!isDeepStrictEqual(actual,stamp)) throw Error('BUILD_MANIFEST_MISMATCH');
  } else if (fs.existsSync(manifest)) throw Error('UNEXPECTED_LAN_MANIFEST');
}

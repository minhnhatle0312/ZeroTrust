import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {modules} from '../web-unified/dependencies.mjs';
import {lanBuild} from '../web-unified/vite.qr-lan.config.mjs';
import fixture from './fixtures/qr-lan.cjs';
import {checkArtifact,syntheticBackendSecrets} from './unified-artifact.mjs';

const f = fixture.publicFixture();
try {
  const markers=syntheticBackendSecrets();
  const {build} = await import(pathToFileURL(path.join(modules,'vite/dist/node/index.js')));
  const config = lanBuild('build',f.root,f.inherited);
  await build({...config,cacheDir:path.join(f.root,'vite-cache'),configFile:false,logLevel:'warn'});
  const stamp={profile:'qr-lan',deploymentId:f.manifest.deploymentId,buildId:path.basename(config.build.outDir),
    issuer:f.manifest.publicIssuer,redirectUri:f.manifest.redirectUri};
  checkArtifact(config.build.outDir,{markers,stamp,publicValues:[
    f.manifest.redirectUri,new URL(f.manifest.publicIssuer).origin,f.manifest.realm,
  ]});
  console.log('QR_LAN_BUILD_PASS');
} catch (error) {
  console.error(/\bspawn EPERM\b/.test(error.message) ? 'QR_LAN_BUILD_BLOCKED_SPAWN_EPERM' : 'QR_LAN_BUILD_FAILED');
  process.exitCode=1;
}

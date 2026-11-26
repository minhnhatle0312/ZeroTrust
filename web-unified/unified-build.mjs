import path from 'node:path';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {dependencyAliases, modules} from './dependencies.mjs';

const {default:react} = await import(pathToFileURL(path.join(modules,'@vitejs/plugin-react/dist/index.js')));
const root = path.dirname(fileURLToPath(import.meta.url));
const workspace = path.dirname(root);

export function unifiedBuild(profile, values, lan) {
  const runtime = path.join(workspace,'.runtime',profile);
  const cacheDir = path.join(runtime,'vite-cache/unified');
  const buildRoot = path.join(runtime,'build/unified');
  const buildId = lan ? randomUUID() : null;
  const outDir = lan ? path.join(buildRoot,lan.deploymentId,buildId) : buildRoot;
  for (const target of [root, cacheDir, outDir]) {
    for (let item = target; item !== workspace; item = path.dirname(item)) {
      const stat = fs.lstatSync(item, {throwIfNoEntry:false});
      if (stat && (stat.isSymbolicLink() || fs.realpathSync(item) !== item)) throw Error('REDIRECTED_BUILD_PATH');
    }
  }
  const publicValues = {...values, VITE_SECURITY_URL:'#/security/overview', VITE_PORTAL_URL:'#/work/overview'};
  const define = Object.fromEntries(Object.entries(publicValues).map(([k,v]) => ['import.meta.env.'+k, JSON.stringify(v)]));
  define.__QR_LAN_CALLBACK__ = JSON.stringify(lan?.callback ?? null);
  const plugins = [react()];
  if (lan) plugins.push({
    name:'qr-lan-deployment',
    configResolved(config) {
      if (config.base !== '/' || path.resolve(config.root,config.build.outDir) !== outDir || config.mode !== 'production') {
        throw Error('QR_LAN_BUILD_CONTRACT');
      }
    },
    generateBundle() {
      this.emitFile({type:'asset',fileName:'qr-lan-build.json',source:JSON.stringify({
        profile:'qr-lan',deploymentId:lan.deploymentId,buildId,redirectUri:lan.callback,
        issuer:values.VITE_KEYCLOAK_URL+'/realms/'+values.VITE_KEYCLOAK_REALM,
      })});
    },
  });
  return {
    root, envFile:false, envDir:false, cacheDir, plugins, define,
    ...(lan && {envPrefix:[], publicDir:false}),
    resolve:{dedupe:['react','react-dom','keycloak-js'],alias:dependencyAliases},
    server:{host:'127.0.0.1',port:15175,strictPort:true,fs:{strict:true,
      allow:[root,path.join(root,'../shared'),modules],deny:['**/.env*','**/.git/**','**/.local/**','**/backend/data/**']}},
    build:{outDir,emptyOutDir:false,sourcemap:false},
  };
}

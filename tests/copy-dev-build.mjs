import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {modules} from '../web-unified/dependencies.mjs';
import {checkArtifact,syntheticBackendSecrets} from './unified-artifact.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=process.env.IAM_TEST_ROOT;
if(!output||!path.resolve(output).startsWith(root+path.sep))throw Error('Build output must be isolated inside copy workspace');
try{
 const markers=syntheticBackendSecrets();
 const {build}=await import(pathToFileURL(path.join(modules,'vite/dist/node/index.js')).href);
 const {default:config}=await import('../web-unified/vite.config.mjs');
 const outDir=path.join(output,'build/unified');
 await build({...config,cacheDir:path.join(output,'vite-cache'),configFile:false,build:{...config.build,outDir},logLevel:'warn'});
 checkArtifact(outDir,{markers,publicValues:['http://localhost:18080','http://localhost:13001','company-iam-copy-dev']});
 console.log('web-unified BUILD PASS');
}catch(error){
 if (/\bspawn EPERM\b/.test(error.message)) {
   const stage = error.plugin === 'commonjs--resolver' ? ' (commonjs--resolver)' : '';
   console.log('web-unified BUILD BLOCKED: spawn EPERM' + stage);
 } else {
   const code = /^[A-Z][A-Z_0-9]+$/.test(error.code) ? error.code : 'BUILD_ERROR';
   console.log('web-unified BUILD FAIL: ' + code);
 }
 process.exitCode=1;
}

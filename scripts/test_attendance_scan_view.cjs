// Synthetic render regression: never initializes Keycloak or calls a live API.
const path=require('node:path'),Module=require('node:module');
const root=path.resolve(__dirname,'..');
const esbuild=require('../web-unified/node_modules/esbuild');
async function main(){
 const result=await esbuild.build({stdin:{contents:`
   import React from 'react';
   import {renderToStaticMarkup} from 'react-dom/server';
   import assert from 'node:assert/strict';
   import Scanner from './web-unified/src/AttendanceScanner.jsx';
   const html=renderToStaticMarkup(<Scanner scan={{token:'a'.repeat(43),deadline:Date.now()+60000}}/>);
   assert.match(html,/QR/);assert.doesNotMatch(html,/<video/);
   console.log('ATTENDANCE_SCAN_RENDER_PASS');
 `,resolveDir:root,loader:'jsx'},bundle:true,write:false,format:'cjs',platform:'node',
   nodePaths:[path.join(root,'web-unified/node_modules')],define:{'import.meta.env':'{}'},
   plugins:[{name:'synthetic-identity',setup(build){
     build.onResolve({filter:/keycloak\.js$/},()=>({path:'identity',namespace:'synthetic'}));
     build.onLoad({filter:/.*/,namespace:'synthetic'},()=>({contents:'export const fixedCallback=null; export default {};',loader:'js'}));
   }}]});
 const fixture=new Module(path.join(root,'.runtime/attendance-scan-render.cjs'),module);
 fixture.filename=fixture.id;fixture.paths=module.paths;fixture._compile(result.outputFiles[0].text,fixture.filename);
}
main().catch(()=>{console.error('ATTENDANCE_SCAN_RENDER_FAILED');process.exitCode=1;});

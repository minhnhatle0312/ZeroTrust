const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {build}=require('../web-unified/node_modules/esbuild'),{chrome}=require('../word/capture_week8.cjs');
const root=path.resolve(__dirname,'..');
(async()=>{
 const bundle=await build({stdin:{resolveDir:root,loader:'jsx',contents:`
 import React from 'react';import{createRoot}from'react-dom/client';import{Frame}from'./shared/ui.jsx';import Control from './shared/ControlCenter.jsx';
 const api=async path=>{
 if(path==='/api/security/control')return {tasks:[],reviewers:[{id:'a',username:'synthetic-admin',role:'admin'}],recoveries:[],mandates:[]};
 if(path.endsWith('/health'))return {checks:{database:true,keycloak:true},backup:{status:'unknown'},certificate:{status:'unknown'},schemaReady:true,partialActions:0};
 if(path==='/api/security/governance')return {targets:[]};return {items:[]};};
 createRoot(document.getElementById('root')).render(<Frame app="Security" items={[]} section="control" onNavigate={()=>{}} applications={[]} profile={{id:'a',name:'Synthetic admin',role:'admin'}}><Control api={api} profile={{id:'a',role:'admin'}}/></Frame>);
 `},bundle:true,write:false,outdir:'.',nodePaths:[path.join(root,'web-unified/node_modules')],define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
 const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundle.outputFiles.find(f=>f.path.endsWith('.css')).text;
 const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><div id="root"></div><script>'+js+'</script>');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{browser=await chrome();const page=await browser.newPage({viewport:{width:390,height:844}});await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('.control-form').waitFor();
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert.ok(await page.evaluate('document.documentElement.scrollWidth<=innerWidth'),'overflow '+width);}
 assert.equal(await page.evaluate('document.querySelectorAll(".control-form").length'),2);
 await page.setViewportSize({width:390,height:844});fs.mkdirSync(path.join(root,'.runtime/control-center'),{recursive:true});await page.screenshot({path:path.join(root,'.runtime/control-center/mobile.png')});
 console.log('CONTROL_CENTER_BROWSER_PASS: synthetic API; four widths; no horizontal overflow; forms rendered');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});

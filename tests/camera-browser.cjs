// Real React/Chrome lifecycle, synthetic media only; no IAM, camera or live data.
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path'),fs=require('node:fs');
const {build}=require('../web-unified/node_modules/esbuild');
const {chrome}=require('../word/capture_week8.cjs');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.runtime/validation-20261212');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const bundle=await build({stdin:{resolveDir:root,loader:'jsx',contents:`
 import React,{useState}from'react';import{createRoot}from'react-dom/client';import Camera from './web-unified/src/AttendanceCamera.jsx';
 window.stats={requests:0,stops:0,gps:0,scans:0};window.mode='pending';
 Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(){window.stats.gps++;throw Error('GPS_FORBIDDEN');}}});
 Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async options=>{
  window.stats.requests++;if(options.audio!==false)throw Error('AUDIO_FORBIDDEN');
  if(window.mode==='denied')throw Object.assign(Error(),{name:'NotAllowedError'});
  return new Promise(resolve=>{window.resolveCamera=()=>resolve({getTracks:()=>[{stop(){window.stats.stops++;}}]});});
 }});
 Object.defineProperty(HTMLMediaElement.prototype,'srcObject',{configurable:true,set(value){this._stream=value;},get(){return this._stream;}});
 HTMLMediaElement.prototype.play=async()=>{};
 function App(){const[shown,setShown]=useState(true);window.unmountCamera=()=>setShown(false);return shown?<Camera onScan={()=>window.stats.scans++}/>:<p>Closed</p>;}
 createRoot(document.getElementById('root')).render(<App/>);
 `},bundle:true,write:false,outdir:'.',nodePaths:[path.join(root,'web-unified/node_modules')],define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
 const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundle.outputFiles.find(f=>f.path.endsWith('.css')).text;
 const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px Arial;margin:12px}'+css+'</style><div id="root"></div><script>'+js+'</script>');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chrome();const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('.attendance-camera').waitFor();
  const evalJs=s=>page.evaluate(s),click=()=>evalJs('document.querySelector("button").click()');
  async function waitFor(expr){for(let i=0;i<60;i++){if(await evalJs(expr))return;await delay(50);}throw Error('CAMERA_EXPECTATION_TIMEOUT');}
  assert.equal(await evalJs('window.stats.requests'),0);
  await click();await waitFor('window.stats.requests===1');await click();await delay(100);
  await evalJs('window.resolveCamera()');await waitFor('window.stats.stops===1');
  assert.equal(await evalJs('!!document.querySelector("video")'),false);
  await evalJs('window.mode="denied"');await click();await waitFor('!document.querySelector("video")');
  assert.ok(await evalJs('document.querySelector("[role=status]").textContent.includes("quyền")'));
  await evalJs('window.mode="pending"');await click();await waitFor('window.stats.requests===3');await evalJs('window.resolveCamera()');await delay(100);
  await evalJs('window.dispatchEvent(new Event("pagehide"))');await waitFor('!document.querySelector("video")');
  assert.ok(await evalJs('window.stats.stops>=2'));
  await click();await waitFor('window.stats.requests===4');await evalJs('window.resolveCamera()');await delay(100);
  await evalJs('window.unmountCamera()');await waitFor('!document.querySelector(".attendance-camera")');
  assert.ok(await evalJs('window.stats.stops>=3'));assert.equal(await evalJs('window.stats.gps'),0);
  await page.goto('http://127.0.0.1:'+server.address().port);
  for(const width of [320,390]){await page.setViewportSize({width,height:844});assert.ok(await evalJs('document.documentElement.scrollWidth<=innerWidth'));}
  await page.screenshot({path:path.join(out,'camera-mobile.png')});
  console.log('CAMERA_BROWSER_PASS: explicit consent, late stream cleanup, denied permission, pagehide, unmount, no GPS, mobile widths; simulated media');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});

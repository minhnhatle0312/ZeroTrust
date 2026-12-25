// Component-only evidence. No live identity, API or operational database.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {build}=require('../web-unified/node_modules/esbuild');
const {chrome}=require('../word/capture_week8.cjs');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.runtime/week9');
(async()=>{
 const bundle=await build({stdin:{resolveDir:root,loader:'jsx',contents:`
 import React from 'react';import{createRoot}from'react-dom/client';import Appearance from './shared/Appearance.jsx';import{DeviceRow}from'./web-unified/src/Devices.jsx';
 const noop=()=>{};createRoot(document.getElementById('root')).render(<main><h1>TUẦN 9 · GIAO DIỆN CÔ LẬP</h1><p>Dữ liệu giả lập; không đăng nhập, không ghi công thật.</p><Appearance role="admin"/>{['primary','secondary'].map((role,i)=><DeviceRow key={role} d={{id:'fixture-'+i,label:i?'Điện thoại phụ (giả lập)':'Điện thoại chính (giả lập)',platform:'android',status:'linked',attendance_role:role,created_at:'2026-12-05T00:00:00Z',identity:{app_id_kind:'android_id',app_id_suffix:'cdef',phone_label:'Thiết bị kiểm thử'}}} onAction={noop} onCloseQr={noop} onPrimary={noop} onIdentity={noop}/>)}</main>);
 `},bundle:true,write:false,outdir:'.',nodePaths:[path.join(root,'web-unified/node_modules')],define:{'process.env.NODE_ENV':'"production"','import.meta.env.VITE_ATTENDANCE_QR_ENABLED':'"true"'},logLevel:'silent'});
 const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundle.outputFiles.find(f=>f.path.endsWith('.css')).text;
 const server=http.createServer((q,r)=>{r.setHeader('Content-Type','text/html; charset=utf-8');r.end('<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+' body{font:16px Segoe UI;margin:0} main{max-width:1000px;margin:auto;padding:16px;overflow-wrap:anywhere}h1{font-size:24px}</style><div id="root"></div><script>'+js+'</script></html>');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{browser=await chrome();const page=await browser.newPage({viewport:{width:1200,height:850}});await page.goto('http://127.0.0.1:'+server.address().port);
 await page.locator('.device-row').waitFor();assert.equal(await page.evaluate('document.querySelectorAll(".device-row").length'),2);
 assert.equal(await page.evaluate('[...document.querySelectorAll("button")].filter(b=>b.textContent==="Chọn làm thiết bị chính").length'),1);
 async function theme(value){await page.evaluate('document.querySelector("select").value='+JSON.stringify(value)+';document.querySelector("select").dispatchEvent(new Event("change",{bubbles:true}));');await new Promise(r=>setTimeout(r,200));}
 await theme('light');await page.screenshot({path:path.join(out,'devices-light.png')});
 await theme('dark');assert.equal(await page.evaluate('document.documentElement.dataset.role'),'admin');
 await page.goto('http://127.0.0.1:'+server.address().port);assert.equal(await page.evaluate('document.documentElement.dataset.theme'),'dark');
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate('document.documentElement.scrollWidth<=innerWidth'));
 await page.screenshot({path:path.join(out,'devices-dark-mobile.png'),fullPage:true});console.log('WEEK9_UI_PASS: roles, primary action, dark mode persistence, mobile width; synthetic components only');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});

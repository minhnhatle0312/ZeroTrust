const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {spawn}=require('node:child_process');
const {build}=require('../web-unified/node_modules/esbuild');
const isolated=process.argv.includes('--isolated');
const root=path.resolve(__dirname,'..'),out=path.join(__dirname,'minh_chung/tuan8',...(isolated?['kiem_thu_20261204']:[]));
const escape=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function chrome(){
 const profile=fs.mkdtempSync(path.join(root,'.runtime/week8-chrome-'));
 const proc=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--disable-background-networking','--disable-sync','--no-first-run','about:blank'],{windowsHide:true,stdio:'ignore'});
 const portFile=path.join(profile,'DevToolsActivePort');
 for(let i=0;i<100&&!fs.existsSync(portFile);i++)await delay(100);
 const port=fs.readFileSync(portFile,'utf8').split('\n')[0];
 const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 const socket=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl),pending=new Map();let id=0;
 await new Promise((r,j)=>{socket.onopen=r;socket.onerror=j;});
 socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const [r,j]=pending.get(m.id);pending.delete(m.id);m.error?j(Error('CDP_FAILED')):r(m.result);}};
 const send=(method,params={})=>new Promise((r,j)=>{pending.set(++id,[r,j]);socket.send(JSON.stringify({id,method,params}));});
 await send('Page.enable');
 const evaluate=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true})).result.value;
 const page={
  async goto(url){await send('Page.navigate',{url});await delay(1800);},
  locator(selector){return {async waitFor(){for(let i=0;i<100;i++){if(await evaluate('!!document.querySelector('+JSON.stringify(selector)+')'))return;await delay(300);}throw Error('ELEMENT_UNAVAILABLE');}};},
  async setViewportSize({width,height}){await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await delay(200);},
  async screenshot({path:target}){const metrics=await send('Page.getLayoutMetrics');const size=metrics.cssContentSize;const width=Math.max(size.width,await evaluate('innerWidth'));const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width,height:size.height,scale:1}});fs.writeFileSync(target,Buffer.from(shot.data,'base64'));},
  evaluate,
  async url(){return evaluate('location.href');}
 };
 return {async newPage({viewport}){await page.setViewportSize(viewport);return page;},async close(){socket.close();proc.kill();}};
}
async function main(){
 fs.mkdirSync(out,{recursive:true});
 const built=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import AttendanceQr from './web-unified/src/AttendanceQr.jsx';import QRCode from './web-unified/vendor/qr-matrix.mjs';const q=new QRCode(0,0);q.addData('MINH HOA BAO CAO TUAN 8 - KHONG PHAI MA CHAM CONG');q.make();createRoot(document.getElementById('root')).render(<AttendanceQr qr={{action:'check-in',modules:q.modules,expiresAt:Date.now()+60000}} onConfirm={()=>{}}/>);`,resolveDir:root,loader:'jsx'},bundle:true,write:false,outdir:'.',nodePaths:[path.join(root,'web-unified/node_modules')],define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
 const js=built.outputFiles.find(f=>f.path.endsWith('.js')).text,css=built.outputFiles.find(f=>f.path.endsWith('.css')).text;
 const baseStyle='body{font:18px/1.55 Segoe UI,Arial;margin:0;padding:36px;color:#183b2b;background:#edf4ef}main{max-width:1040px;margin:auto;background:white;padding:28px;border-radius:16px}h1{font-size:27px;margin:8px 0 20px}small{color:#566960}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:17px/1.65 Consolas;background:#f4f7f5;padding:20px;border-radius:10px}button{background:#186b49;color:white;border:0;padding:13px 18px;border-radius:8px;font-size:17px}a{color:#186b49}.note{background:#fff5d9;padding:12px;font-size:15px;margin-bottom:22px}';
 const shell=(title,body)=>`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${baseStyle}*{box-sizing:border-box}@media(max-width:500px){body{padding:8px}main{padding:12px}}</style><main><small>IAM ZERO TRUST · BÁO CÁO TUẦN 8 · ${isolated?'04':'02'}/12/2026</small><h1>${title}</h1>${body}</main></html>`;
 const server=http.createServer((req,res)=>{
  res.setHeader('Content-Type','text/html; charset=utf-8');
  if(req.url==='/qr')res.end(shell('Xác nhận QR bằng khóa thiết bị','<div class="note">Ảnh minh họa component từ mã nguồn hiện tại; QR giả lập, không ghi công.</div><style>'+css+'</style><div id="root"></div><script>'+js+'</script>'));
  else if(req.url==='/proof'){
   const code=fs.readFileSync(path.join(root,'web-unified/src/attendance-confirm.mjs'),'utf8').split('\n');
   res.end(shell('Đối chiếu mã nguồn xác thực QR','<div class="note">Ảnh chụp trích đoạn mã nguồn; không phải kết quả kiểm thử.</div><pre>'+escape(code.filter(l=>/const session|const check|qr\?\.state|now\(\)>=qr.expires|r.owner|devices.devices|crypto.subtle.sign|const message|scan\//.test(l)).join('\n\n'))+'</pre>'));
  }else if(req.url==='/runtime'&&!isolated){
   const data=JSON.parse(fs.readFileSync(path.join(out,'runtime-safe.json')));
   res.end(shell('Cấu hình và dữ liệu Copy-Dev hiện tại','<div class="note">Tổng hợp từ truy vấn chỉ đọc ngày 02/12/2026. Đây là trang trình bày minh chứng, không phải dashboard của ứng dụng.</div><pre>'+escape(data.lines.join('\n'))+'</pre>'));
  }else{res.statusCode=404;res.end('Not found');}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const local='http://127.0.0.1:'+server.address().port;
 const browser=await chrome();
 try{
  const page=await browser.newPage({viewport:{width:1240,height:900},locale:'vi-VN'});
  if(!isolated){
  await page.goto('http://localhost:15175/',{waitUntil:'networkidle'});
  await page.locator('input[name="username"]').waitFor({timeout:30000});
  await page.screenshot({path:path.join(out,'01-dang-nhap-local.png'),fullPage:true});
  console.log('LOGIN_CAPTURED same_origin='+String(new URL(await page.url()).origin==='http://localhost:15175'));
  }
  await page.goto(local+'/qr');await page.locator('.attendance-qr').waitFor();
  await page.screenshot({path:path.join(out,'02-qr-may-tinh-minh-hoa.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  if(!await page.evaluate('document.documentElement.scrollWidth<=innerWidth'))throw Error('QR_LAYOUT_OVERFLOW');
  await page.screenshot({path:path.join(out,'03-qr-man-hinh-nho-minh-hoa.png'),fullPage:true});
  await page.setViewportSize({width:1240,height:900});
  for(const [route,name]of[['proof','04-ma-nguon-xac-thuc.png'],['runtime','05-cau-hinh-runtime.png']]){
   if(isolated&&route==='runtime')continue;
   await page.goto(local+'/'+route);await page.screenshot({path:path.join(out,name),fullPage:true});
  }
  console.log('CAPTURED '+(isolated?3:5)+' images; no login submitted; no attendance submitted');
 }finally{await browser.close();await new Promise(r=>server.close(r));}
}
module.exports={chrome};
if(require.main===module)main().catch(()=>{console.error('WEEK8_CAPTURE_FAILED_DETAILS_SUPPRESSED');process.exitCode=1;});

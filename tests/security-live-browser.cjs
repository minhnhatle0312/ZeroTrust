// Browser evidence uses only synthetic data on an ephemeral loopback server.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {build}=require('../web-unified/node_modules/esbuild');
const {chrome}=require('../word/capture_week8.cjs');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.runtime/security-response-validation');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
 fs.mkdirSync(out,{recursive:true});
 const bundle=await build({stdin:{resolveDir:root,loader:'jsx',contents:`
 import React,{useState} from 'react';import{createRoot}from'react-dom/client';import SecurityLive from './web-unified/src/SecurityLive.jsx';
 window.fixture={count:1,offline:false};const time=new Date().toISOString();
 const item=()=>({id:'synthetic-alert',actorId:'employee-test',username:'SYNTHETIC-EMPLOYEE',kind:'Vượt quyền chức năng',severity:'high',count:window.fixture.count,status:'open',version:1,createdAt:time,updatedAt:time});
 const api=async path=>{if(window.fixture.offline)throw Object.assign(Error('fixture'),{status:503});if(path.endsWith('live-alerts'))return {items:[item()],total:1,policy:{version:'ZT-RESP-1',terms:['Dữ liệu giả lập. Đối chiếu bằng chứng và ghi lý do trước khi xử lý.']}};
 if(path==='/api/admin/users')return {users:[{id:'employee-test',role:'employee',identitySource:'local',governanceState:'active'}]};
 return {detail:{version:1,state:'open',subject:{userId:'employee-test'},evidence:{items:[{ref:'events:1',type:'INSUFFICIENT_ROLE',decision:'DENY',occurredAt:time,requestId:'synthetic-request'}]}}};};
 function App(){const[role,setRole]=useState('admin');window.setRole=setRole;return <><main><h1>MINH HỌA CÔ LẬP · DỮ LIỆU GIẢ LẬP</h1><p>Không kết nối IAM, không thay đổi tài khoản hoặc chấm công.</p></main><SecurityLive key={role} api={api} profile={{id:'synthetic-'+role,role}} navigate={r=>{window.lastRoute=r;}}/></>;}
 createRoot(document.getElementById('root')).render(<App/>);
 `},bundle:true,write:false,outdir:'.',nodePaths:[path.join(root,'web-unified/node_modules')],define:{'process.env.NODE_ENV':'"production"','import.meta.env.BASE_URL':'"/"'},logLevel:'silent'});
 const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundle.outputFiles.find(f=>f.path.endsWith('.css')).text;
 const server=http.createServer((_q,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<html lang="vi"><meta charset="utf-8"><style>body{font:16px Segoe UI;margin:30px;background:#f5f7f6}h1{font-size:20px}'+css+'</style><div id="root"></div><script>'+js+'</script></html>');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chrome();const page=await browser.newPage({viewport:{width:1366,height:900}});await page.goto('http://127.0.0.1:'+server.address().port);
  await page.locator('.security-live-card.high').waitFor();
  assert.equal(await page.evaluate('document.querySelectorAll(".security-live-card.high").length'),1);
  assert.ok(await page.evaluate('document.querySelector(".security-live").getBoundingClientRect().right <= innerWidth'));
  await page.screenshot({path:path.join(out,'admin-red-synthetic.png')});
  await page.evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent==="Xử lý thủ công").click()');await page.locator('dialog form').waitFor();
  assert.equal(await page.evaluate('document.querySelector("dialog form button:not([type])").disabled'),true);
  assert.ok(await page.evaluate('document.querySelector("dialog").textContent.includes("ZT-RESP-1")'));
  await page.screenshot({path:path.join(out,'manual-response-synthetic.png')});
  await page.evaluate('[...document.querySelectorAll("dialog button")].find(b=>b.textContent==="Hủy").click()');
  await page.evaluate('window.fixture.count=2');await delay(3400);
  assert.ok(await page.evaluate('document.querySelector(".security-live-card").textContent.includes("2 lần")'));
  await page.evaluate('window.fixture.offline=true');await delay(3400);
  assert.ok(await page.evaluate('document.querySelector(".security-live").textContent.includes("Giám sát đang gián đoạn")'));
  await page.evaluate('window.fixture.offline=false;window.setRole("auditor")');await delay(400);
  assert.equal(await page.evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent==="Xử lý thủ công")'),false);
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate('document.querySelector(".security-live").getBoundingClientRect().right <= innerWidth'));
  await page.screenshot({path:path.join(out,'auditor-mobile-synthetic.png')});
  await page.evaluate('window.setRole("employee")');await delay(200);assert.equal(await page.evaluate('!!document.querySelector(".security-live")'),false);
  console.log('SECURITY_LIVE_BROWSER_PASS: red alert, terms, consent, repeated event, offline, auditor, mobile, employee; synthetic only');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error('SECURITY_LIVE_BROWSER_FAILED '+e.name);process.exitCode=1;});

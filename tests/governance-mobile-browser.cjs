// UI evidence with explicit synthetic records; no live accounts or API writes.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {build}=require('../web-unified/node_modules/esbuild'),{chrome}=require('../word/capture_week8.cjs');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.runtime/governance-mobile');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const bundle=await build({stdin:{resolveDir:root,loader:'jsx',contents:`
 import React,{useState}from'react';import{createRoot}from'react-dom/client';import{Frame}from'./shared/ui.jsx';import{GovernancePanel}from'./shared/governance.jsx';import'./web-unified/src/security.css';
 const api=async path=>{
  if(path.endsWith('/reviews'))return {items:[{id:'r1',created_at:'2026-12-12',total:1,note:'Synthetic review'}]};
  if(path.includes('/reviews/r1'))return {review:{complete:true},items:[{id:'i1',snapshot:{name:'Nhân viên minh họa',username:'example',team:'Sản phẩm',role:'employee'},finding:'LOGIN_HISTORY_UNKNOWN',note:''}],total:1};
  if(path.includes('/matrix?'))return {items:[{id:'u1',name:'Nhân viên minh họa',username:'example',team:'Sản phẩm',role:'employee',identitySource:'ldap',governanceState:'active',grants:[]}],total:1};
  if(path.includes('/workflows?'))return {items:[{id:'w1',username:'example',source:'ldap',kind:'change',approval:'requested',state:'pending',message:'Chờ người có thẩm quyền xét duyệt',updated_at:'2026-12-12'}],total:1};
  return {counts:{awaitingApproval:1},access:{active:0},targets:[]};
 };
 function App(){const[view,setView]=useState('workflows');window.setView=setView;return <Frame app="Security" items={[{id:"overview",label:"Security",icon:"shield"}]} section="overview" onNavigate={()=>{}} applications={[]} profile={{name:'Minh họa kiểm thử',role:'admin'}} onRefresh={()=>{}} onLogout={()=>{}}><GovernancePanel key={view} api={api} profile={{id:'admin',role:'admin'}} view={view}/><section className="ui-panel"><h2>Cảnh báo minh họa</h2><div className="security-alert-list"><button><span>!</span><span><strong>Đồng bộ danh bạ cần đối chiếu</strong><small>example · dữ liệu giả lập</small></span><span className="ui-badge">Mới ghi nhận</span></button></div></section></Frame>};
 createRoot(document.getElementById('root')).render(<App/>);
 `},bundle:true,write:false,outdir:'.',nodePaths:[path.join(root,'web-unified/node_modules')],define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
 const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundle.outputFiles.find(f=>f.path.endsWith('.css')).text;
 const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><div id="root"></div><script>'+js+'</script>');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{browser=await chrome();const page=await browser.newPage({viewport:{width:390,height:844}});await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('.gov-guide').waitFor();
 for(const view of ['workflows','matrix','reviews']){
  await page.evaluate('window.setView('+JSON.stringify(view)+')');await delay(250);
  await page.locator('.gov-responsive-table td').waitFor();
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:900});
   assert.ok(await page.evaluate('document.documentElement.scrollWidth<=innerWidth'),view+' overflow '+width);
   assert.equal(await page.evaluate('document.querySelectorAll(".gov-guide-grid article").length'),3);
   if(width<680)assert.equal(await page.evaluate('getComputedStyle(document.querySelector(".gov-responsive-table tr")).display'),'grid');
  }
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(out,view+'.png')});
 }
 assert.ok(await page.evaluate('document.querySelector(".gov-controls select").value==="r1"'));
 assert.equal(await page.evaluate('getComputedStyle(document.querySelector(".security-alert-list button")).display'),'grid');
 console.log('GOVERNANCE_MOBILE_PASS: 3 views, 4 widths, labeled mobile cards, latest review auto-selected, alert layout; synthetic only');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});

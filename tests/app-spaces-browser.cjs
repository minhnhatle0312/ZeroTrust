// Visual checks on real shared shell/components, with synthetic data only.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {build}=require('../web-unified/node_modules/esbuild'),{chrome}=require('../word/capture_week8.cjs');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.runtime/app-spaces');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function luminance(rgb){return rgb.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);}
function contrast(colors){const a=luminance(colors[0]),b=luminance(colors[1]);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);}
(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const result=await build({stdin:{resolveDir:root,loader:'jsx',contents:`
 import React,{useState} from 'react';import{createRoot}from'react-dom/client';
 import{Frame,StatCard,DataTable,Badge}from'./shared/ui.jsx';
 import'./web-unified/src/security.css';import'./web-unified/src/workspace.css';
 const noop=()=>{};const items=[{id:'overview',label:'Tổng quan',icon:'grid',group:'Không gian của bạn'},{id:'events',label:'Nhật ký hoạt động',icon:'file'},{id:'devices',label:'Thiết bị',icon:'key'}];
 function App(){const[app,setApp]=useState('Workspace');window.setArea=setApp;const security=app==='Security';return <Frame app={app} profile={{id:'fixture',name:'Tài khoản minh họa',role:'admin'}} items={items} section="overview" onNavigate={noop} applications={[{label:'Workspace',href:'#/work',description:'Công việc hằng ngày',icon:'clock'},{label:'Security',href:'#/security',description:'Giám sát bảo mật',icon:'shield'}]} onLogout={noop} onRefresh={noop}>
 <div className="ui-page-heading"><div><p className="ui-eyebrow">{security?'GIÁM SÁT & ĐIỀU TRA':'CÔNG VIỆC HẰNG NGÀY'}</p><h1>{security?'Trung tâm bảo mật':'Ngày làm việc của bạn'}</h1><p>Minh chứng giao diện cô lập · Dữ liệu giả lập</p></div><button className="ui-button" onClick={()=>setApp(security?'Workspace':'Security')}>{security?'Về Workspace':'Mở Security'}</button></div>
 {security&&<section className="ui-panel security-welcome"><p className="ui-eyebrow">NHỊP SECURITY</p><h2>Tập trung vào những điều cần xử lý</h2><p>Đối chiếu cảnh báo, kiểm tra bằng chứng và quản lý truy cập.</p></section>}
 <div className="ui-stats"><StatCard label={security?'Cảnh báo cần xem':'Giờ công hôm nay'} value={security?'03':'7,5 giờ'} detail="Số liệu giả lập" icon={security?'alert':'clock'}/><StatCard label={security?'Sự kiện đã ghi nhận':'Ngày phép còn lại'} value={security?'128':'08'} detail="Số liệu giả lập" icon="file"/></div>
 <section className="ui-panel"><div className="ui-panel-heading"><div><h2>{security?'Sự kiện ưu tiên':'Lịch làm việc'}</h2><p>Theo dõi thông tin trong khu vực hiện tại</p></div><Badge tone="rose">{security?'Cần xem xét':'Chưa duyệt'}</Badge></div><DataTable rows={[{id:'a',name:security?'Yêu cầu truy cập bị từ chối':'Ca làm việc buổi sáng',time:'08:00',status:'Minh họa'},{id:'b',name:security?'Thiết bị mới liên kết':'Ca làm việc buổi chiều',time:'13:00',status:'Minh họa'}]} columns={[{key:'name',label:'Nội dung'},{key:'time',label:'Thời gian'},{key:'status',label:'Trạng thái'}]}/></section></Frame>}
 createRoot(document.getElementById('root')).render(<App/>);
 `},bundle:true,write:false,outdir:'.',nodePaths:[path.join(root,'web-unified/node_modules')],define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
 const js=result.outputFiles.find(f=>f.path.endsWith('.js')).text,css=result.outputFiles.find(f=>f.path.endsWith('.css')).text;
 const server=http.createServer((q,r)=>{r.setHeader('Content-Type','text/html; charset=utf-8');r.end('<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><div id="root"></div><script>'+js+'</script></html>');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 const checks=[];
 try{browser=await chrome();const page=await browser.newPage({viewport:{width:1440,height:1000}});await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('.shell').waitFor();
 for(const app of ['Workspace','Security'])for(const theme of ['light','dark']){
  await page.setViewportSize({width:1440,height:1000});await page.evaluate('window.setArea('+JSON.stringify(app)+')');await delay(100);
  await page.evaluate('document.querySelector(".shell-appearance select").value='+JSON.stringify(theme)+';document.querySelector(".shell-appearance select").dispatchEvent(new Event("change",{bubbles:true}));');await delay(150);
  assert.equal(await page.evaluate('document.querySelectorAll(".shell").length'),1);
  assert.equal(await page.evaluate('document.documentElement.dataset.app'),app.toLowerCase());
  for(const selector of ['.shell-area-mark','.ui-button','.shell-sidebar nav button.active']){
   const colors=await page.evaluate('(()=>{const s=getComputedStyle(document.querySelector('+JSON.stringify(selector)+'));return [s.color,s.backgroundColor].map(v=>v.match(/[\\d.]+/g).map(Number));})()');
   const ratio=contrast(colors);assert.ok(ratio>=4.5,app+' '+theme+' '+selector+' contrast '+ratio);checks.push({app,theme,selector,contrast:Math.round(ratio*100)/100});
  }
  await page.evaluate('document.activeElement?.blur();window.scrollTo(0,0)');await delay(100);
  await page.screenshot({path:path.join(out,app.toLowerCase()+'-'+theme+'.png')});
  for(const width of [390,320]){await page.setViewportSize({width,height:844});const fits=await page.evaluate('document.documentElement.scrollWidth<=innerWidth');if(!fits)console.log(app,theme,width,await page.evaluate('[...document.querySelectorAll(".shell-header,.shell-header-actions,.shell-area-mark,.shell-content,.ui-panel,.ui-stats,.ui-table-scroll")].map(e=>({class:e.className,x:e.getBoundingClientRect().x,right:e.getBoundingClientRect().right,width:e.getBoundingClientRect().width}))'));assert.ok(fits,'page overflow');assert.ok(await page.evaluate('document.querySelector(".shell-header-actions").getBoundingClientRect().right<=innerWidth'),'header overflow');}
  await page.setViewportSize({width:390,height:844});await page.evaluate('document.activeElement?.blur();window.scrollTo(0,0)');await delay(100);await page.screenshot({path:path.join(out,app.toLowerCase()+'-'+theme+'-mobile.png')});
  await page.evaluate('document.querySelector(".shell-mobile-toggle").click()');await page.locator('dialog[open]').waitFor();
  assert.equal(await page.evaluate('document.querySelectorAll("dialog[open] .shell-mobile-nav nav button").length'),3);
  await page.evaluate('document.querySelector("dialog .ui-dialog-header button").click()');await delay(80);
  if(app==='Security'&&theme==='dark'){
   await page.setViewportSize({width:1100,height:850});await page.evaluate('document.activeElement?.blur();window.scrollTo(0,0)');await page.evaluate('[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="Chọn ứng dụng").click()');await page.locator('dialog[open]').waitFor();
   assert.equal(await page.evaluate('document.querySelectorAll(".ui-app-card[data-space]").length'),2);
   await page.screenshot({path:path.join(out,'space-switcher.png')});await page.evaluate('document.querySelector("dialog .ui-dialog-header button").click()');
  }
 }
 fs.writeFileSync(path.join(out,'contrast.json'),JSON.stringify(checks,null,2));console.log('APP_SPACES_PASS: 2 areas x 2 themes, one shell, contrast >=4.5, mobile 320/390; synthetic only');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});

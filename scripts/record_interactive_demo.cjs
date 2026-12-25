// Isolated HTTP backend + actual SecurityLive component. No live realm or data.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {build}=require('../web-unified/node_modules/esbuild');
const {fixture}=require('../tests/fixtures/profile-http.cjs');
const {createVerifier}=require('../backend/auth');
const root=path.resolve(__dirname,'..'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
 const out=path.join(root,'video','thao-tac-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(out,{recursive:true});
 const {generateKeyPair,SignJWT}=await import('../backend/node_modules/jose/dist/webapi/index.js');
 const keys=await generateKeyPair('RS256'),issuer='https://isolated.invalid/realm';
 const verify=await createVerifier({issuer,jwks:keys.publicKey});
 const f=await fixture(true,{verify,checkSession:async p=>{if(p.sid==='offline')throw Error();return p.sid!=='ended'},now:()=>new Date()});
 const sign=(role,opts={})=>new SignJWT({sub:role,iss:issuer,aud:'employee-api',azp:'employee-portal',sid:'isolated-session-'+role,realm_access:{roles:[role]},...opts}).setProtectedHeader({alg:'RS256'}).setIssuedAt(opts.iat).setExpirationTime(opts.exp??'30m').sign(keys.privateKey);
 let proc,socket,server;
 try{
 const employee=await sign('employee'),admin=await sign('admin');
 const parts=employee.split('.');const payload=JSON.parse(Buffer.from(parts[1],'base64url'));payload.realm_access.roles=['admin'];
 const forged=parts[0]+'.'+Buffer.from(JSON.stringify(payload)).toString('base64url')+'.'+parts[2];
 const profilePath='/api/profile';
 const cases=[];
 function add(title,note,token,path,expected,code,body,origin){
  cases.push({title,note,token,path,expected,code,body,origin,method:body?'PATCH':'GET',input:body?JSON.stringify(body):origin||path});
 }
 add('Thiếu thông tin xác thực','Gửi yêu cầu đọc hồ sơ khi chưa đăng nhập.',null,profilePath,401,'MISSING_TOKEN');
 add('JWT bị sửa quyền','Mẫu thử đã đổi quyền sang admin sau khi ký. Chữ ký phải bị từ chối.',forged,'/api/admin',401,'INVALID_TOKEN');
 for(const [title,note,opts] of [
 ['JWT hết hạn','Thời hạn sử dụng đã qua một phút.',{exp:Math.floor(Date.now()/1000)-60}],
 ['Sai nơi phát hành','Đơn vị phát hành khác cấu hình tin cậy.',{iss:'https://other.invalid'}],
 ['Sai đối tượng nhận','JWT được cấp cho một API khác.',{aud:'other-api'}],
 ['Ứng dụng không khớp API','Ứng dụng Web B dùng đối tượng nhận của Web A.',{azp:'security-dashboard'}],
 ['Thiếu mã phiên','Mẫu JWT không có trường sid bắt buộc.',{sid:undefined}],
 ['Thời điểm cấp ở tương lai','Thời điểm cấp nằm sau giờ máy chủ 30 phút.',{iat:Math.floor(Date.now()/1000)+1800}]
 ])add(title,note,await sign('employee',opts),profilePath,401,'INVALID_TOKEN');
 add('Phiên SSO đã kết thúc','Bộ kiểm tra phiên mô phỏng trả về trạng thái đã đăng xuất.',await sign('employee',{sid:'ended'}),profilePath,401,'SSO_SESSION_ENDED');
 add('Dịch vụ danh tính gián đoạn','Mô phỏng lỗi khi kiểm tra phiên. API phải tạm dừng xử lý.',await sign('employee',{sid:'offline'}),profilePath,503,'IDENTITY_UNAVAILABLE');
 add('Nhân viên mở trang quản trị','Nhân viên có phiên hợp lệ nhưng thiếu quyền quản trị.',employee,'/api/admin',403,'INSUFFICIENT_ROLE');
 add('Nhân viên truy cập Web B','Phiên thử thuộc ứng dụng Security với vai trò nhân viên.',await sign('employee',{azp:'security-dashboard',aud:'security-api'}),profilePath,403,'DASHBOARD_ACCESS_DENIED');
 add('Nguồn truy cập bị từ chối','Gửi Origin ngoài danh sách cho phép của backend.',null,profilePath,403,'ORIGIN_DENIED',null,'https://outside-test.invalid');
 for(const [title,note,body,code='INVALID_PROFILE'] of [
 ['Tự thay đổi quyền','Trường role nằm ngoài danh sách được tự chỉnh sửa.',{role:'admin'},'FIELD_NOT_ALLOWED'],
 ['Số điện thoại chứa chữ','Nhập số liên hệ sai định dạng.',{phone:'abc123'}],
 ['Ngày sinh không tồn tại','Tháng 2 không có ngày 30.',{birthDate:'2026-02-30'}],
 ['Hồ sơ trống','Không có trường thông tin nào để cập nhật.',{}]
 ])add(title,note,employee,'/api/me/profile',400,code,body);
 add('Tháng chấm công sai','Chọn tháng 13 khi xem lịch sử chấm công.',employee,'/api/attendance?month=2026-13',400,'INVALID_DATE');
 add('Khoảng ngày bị đảo','Ngày bắt đầu tra cứu muộn hơn ngày kết thúc.',employee,'/api/attendance?from=2026-12-12&to=2026-12-01',400,'INVALID_DATE_RANGE');
 const results=[];
 async function call(p,token,options={}){const r=await fetch(f.baseUrl+p,{...options,headers:{...(token?{Authorization:'Bearer '+token}:{}),...options.headers}});return {http:r.status,body:await r.json()};}
 assert.equal((await call('/api/profile',employee)).http,200);
 const bundle=await build({stdin:{resolveDir:root,loader:'jsx',contents:`
 import React,{useState} from 'react';import{createRoot}from'react-dom/client';import SecurityLive from './web-unified/src/SecurityLive.jsx';
 const api=async()=>{const r=await fetch('/lab/alerts');if(!r.ok)throw Error('read failed');return r.json()};
 const data=${JSON.stringify(cases.map(({title,note,path,method,body,origin,expected,code})=>({title,note,method,label:body?'Nội dung JSON  ·  '+path:origin?'Origin  ·  '+path:'Đường dẫn API',expected,code})))};
 function App(){
 const [index,setIndex]=useState(0),[result,setResult]=useState(null);
 const c=data[index];
 async function run(e){e.preventDefault();const input=e.target.elements.valueField.value;
 const r=await fetch('/lab/run/'+index,{method:'POST',body:input});if(r.ok)setResult(await r.json())}
 return <><header><b>NHỊP　 /　 ZERO TRUST</b><span>KIỂM THỬ CÔ LẬP　 •　 CHROME TỰ ĐỘNG</span></header>
 <main><section><small>CA {String(index+1).padStart(2,'0')}　/　{data.length}　　 {index<8?'XÁC THỰC':index<10?'PHIÊN SSO':index<13?'KIỂM SOÁT TRUY CẬP':index<17?'HỒ SƠ':'CHẤM CÔNG'}</small>
 <h1>{c.title}</h1><p>{c.note}</p>
 <form key={index} onSubmit={run}><label>{c.method}　 •　 {c.label}<input autoComplete="off" name="valueField" required placeholder="Nhập dữ liệu kiểm thử"/></label>
 <button id="submit" disabled={!!result}>Gửi yêu cầu　↵</button> <span> Dự kiến　{c.expected} · {c.code}</span></form>
 {result&&<article id="result"><b>HTTP {result.http}　 {result.code}</b><div>{result.message}</div><small>ID　{result.requestId}</small></article>}
 {result&&<div className="next"><b>✓　{result.pass?'Phản hồi đúng dự kiến':'Sai dự kiến'}</b>{index+1<data.length&&<button id="next" onClick={()=>{setIndex(index+1);setResult(null)}}>Ca tiếp theo　→</button>}</div>}</section>
 <aside><b>Giám sát　 /　 SecurityLive</b><p>Hiện tối đa 3 cảnh báo gần đây. Một số lỗi không tạo cảnh báo riêng.</p></aside></main>
 <SecurityLive api={api} profile={{id:'admin',role:'auditor'}} navigate={()=>{}}/></>}
 function Controls(){
 React.useEffect(()=>{
 const cursor=document.querySelector('#cursor'),key=document.querySelector('#key');
 document.onmousemove=e=>{cursor.style.transform='translate('+e.clientX+'px,'+e.clientY+'px)'};
 document.onmousedown=()=>{key.textContent='Nhấp trái';cursor.className='click'};
 document.onmouseup=()=>cursor.className='';
 document.onkeydown=e=>key.textContent='Phím　'+e.key;
 },[]);
 return <><div id="cursor"><svg width="34" height="41" viewBox="0 0 34 41"><path d="M2 2 L30 21 L18 22 L25 35 L18 38 L11 25 L3 33 Z" stroke="white" strokeWidth="2" fill="#112034"/></svg></div>
 <footer><strong id="key">Bắt đầu</strong>　<span id="guide">Chọn ô nhập liệu</span><span>Backend thật　 •　 Danh tính và phiên thử nghiệm</span></footer></>}
 createRoot(document.getElementById('root')).render(<><App/><Controls/></>);`},bundle:true,write:false,outdir:'.',nodePaths:[path.join(root,'web-unified/node_modules')],define:{'process.env.NODE_ENV':'"production"','import.meta.env.BASE_URL':'"/"'},logLevel:'silent'});
 const js=bundle.outputFiles.find(x=>x.path.endsWith('.js')).text,css=bundle.outputFiles.find(x=>x.path.endsWith('.css')).text;
 server=http.createServer(async(req,res)=>{try{
  res.setHeader('Cache-Control','no-store');
  if(req.url==='/lab/alerts'){const r=await call('/api/security/live-alerts',admin);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(r.body));return;}
  const m=req.url.match(/^\/lab\/run\/([0-9]+)$/);
  if(m&&req.method==='POST'){
   if(req.headers.origin!==`http://127.0.0.1:${server.address().port}`){res.writeHead(403).end();return;}
   const c=cases[Number(m[1])];let input='';for await(const chunk of req)input+=chunk;
   if(!c||input!==c.input){res.writeHead(400).end();return}
   const r=await call(c.body||c.origin?c.path:input,c.token,{method:c.method||'GET',headers:{...(c.origin?{Origin:input}:{}),...(c.body?{'Content-Type':'application/json'}:{})},body:c.body?input:undefined});
   const result={title:c.title,http:r.http,code:r.body.code,message:r.body.message,requestId:r.body.requestId,pass:r.http===c.expected&&r.body.code===c.code};results.push(result);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
  }
  if(req.url!=='/'){res.writeHead(404).end();return;}
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html lang="vi"><meta charset="utf-8"><style>'+css+'body{margin:0;background:#edf3f6;color:#142f49;font:19px Segoe UI}header,footer{display:flex;align-items:center;background:#102a42;color:white;padding:0 44px;height:78px}header b{color:#75e8cc}header span,footer span:last-child{margin-left:auto;font-size:16px}main{display:grid;grid-template-columns:800px 1fr;gap:38px;padding:36px}section{background:white;border-radius:22px;padding:32px;height:580px;box-shadow:0 8px 30px #1637550c}small,label{font-weight:600;color:#236481}h1{margin:13px 0 8px;font-size:34px}p{margin:0 0 16px;line-height:1.5;height:60px}aside p{font-size:16px;margin-top:8px}input{display:block;width:100%;box-sizing:border-box;font:23px Consolas;padding:16px;border:2px solid #aec4d3;border-radius:10px;margin:10px 0 18px}input:focus,button:focus{outline:4px solid #f6b83b}button{font:600 18px Segoe UI;border:0;border-radius:10px;padding:13px 22px;background:#135cb1;color:white}button:disabled{background:#63798b}form span{font:16px Consolas}article{background:#fff2eb;border-left:5px solid #d65a24;padding:16px;margin:20px 0;line-height:1.65;border-radius:8px}article b{color:#a63215;font: bold 22px Consolas}article small{font:15px Consolas}.next{display:flex;align-items:center;justify-content:space-between;color:#087359}footer{position:fixed;bottom:0;left:0;right:0}#key{background:#ffe099;color:#132942;padding:9px 16px;border-radius:8px;width:150px;text-align:center}#cursor{position:fixed;top:0;left:0;pointer-events:none;z-index:999}#cursor:before{content:"";position:absolute;left:-24px;top:-24px;width:48px;height:48px;border:3px solid #e79d00;border-radius:50%;background:#ffcf4144;z-index:-1}#cursor.click:before{background:#ff7525aa;box-shadow:0 0 0 14px #ffb44166}.security-live{top:216px!important;right:36px!important;width:490px!important;max-height:552px!important}</style><div id="root"></div><script>'+js+'</script></html>');
 }catch{res.writeHead(500).end('ISOLATED_DEMO_ERROR');}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const profile=fs.mkdtempSync(path.join(root,'.runtime/video-chrome-'));
 proc=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--disable-background-networking','--no-first-run','about:blank'],{windowsHide:true,stdio:'ignore'});
 const portFile=path.join(profile,'DevToolsActivePort');for(let i=0;i<100&&!fs.existsSync(portFile);i++)await sleep(150);
 const port=fs.readFileSync(portFile,'utf8').split('\n')[0];const targets=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 socket=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise((r,j)=>{socket.onopen=r;socket.onerror=j;});
 const pending=new Map();let id=0;socket.onmessage=e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){const [r,j]=pending.get(m.id);pending.delete(m.id);m.error?j(Error('CDP_ERROR')):r(m.result)}};
 const send=(method,params={})=>new Promise((r,j)=>{pending.set(++id,[r,j]);socket.send(JSON.stringify({id,method,params}));});
 const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error('BROWSER_EVALUATION_FAILED');return r.result.value;};
 await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:864,deviceScaleFactor:1,mobile:false});await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port});await sleep(2000);
 for(const c of cases){
 await ev("document.querySelector('input').focus();document.querySelector('input').value=''");
 for(const ch of c.input)await key(ch,true);
 assert.ok(await ev("document.querySelector('input').value==="+JSON.stringify(c.input)),c.title);
 }
 await ev("document.querySelector('input').value='';document.querySelector('input').blur();document.querySelector('#key').textContent='Bắt đầu'");
 console.log('INPUT CHECK PASS');
 await ev(`window.captureCanvas=document.createElement('canvas');captureCanvas.width=1440;captureCanvas.height=864;window.captureChunks=[];window.captureRecorder=new MediaRecorder(captureCanvas.captureStream(20),{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:2200000});captureRecorder.ondataavailable=e=>{if(e.data.size)captureChunks.push(e.data)};captureRecorder.start(1000);true`);
 let frames=0;
 async function record(ms){const until=Date.now()+ms;while(Date.now()<until){const shot=await send('Page.captureScreenshot',{format:'jpeg',quality:85});await ev(`new Promise(r=>{const i=new Image();i.onload=()=>{captureCanvas.getContext('2d').drawImage(i,0,0);r(true)};i.src='data:image/jpeg;base64,${shot.data}'})`);frames++;await sleep(8);}}
 const chapters=[];const start=Date.now();
 async function guide(s){await ev("document.querySelector('#guide').textContent="+JSON.stringify(s))}
 async function click(selector){
 const p=await ev(`(()=>{const b=document.querySelector('${selector}').getBoundingClientRect();return {x:b.x+40,y:b.y+b.height/2}})()`);
 for(let n=1;n<=7;n++){
 const t=n/7;await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:last.x+(p.x-last.x)*t,y:last.y+(p.y-last.y)*t});await record(1)}
 last=p;
 await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...p});await record(330);
 await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...p});await record(300);
 }
 let last={x:0,y:0};
 async function key(key,preview=false){
 const enter=key==='Enter';
 const params={key,windowsVirtualKeyCode:enter?13:0};
 await send('Input.dispatchKeyEvent',{type:'keyDown',...params,text:enter?'\r':key});
 await send('Input.dispatchKeyEvent',{type:'keyUp',...params});if(!preview)await record(60);
 }
 async function snap(name){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(shot.data,'base64'))}
 for(let i=0;i<cases.length;i++){
 const c=cases[i];chapters.push({seconds:(Date.now()-start)/1000,title:c.title});
 await guide('Bước 1　 •　 Nhấp vào ô nhập liệu');await record(950);await click('input');
 await guide('Bước 2　 •　 Gõ dữ liệu kiểm thử');
 for(const ch of c.input)await key(ch);
 assert.ok(await ev("document.querySelector('input').value==="+JSON.stringify(c.input)));
 await snap('go-'+(i+1));await guide(i%2?'Bước 3　 •　 Nhấn Enter để gửi':'Bước 3　 •　 Nhấp nút Gửi yêu cầu');await record(480);
 if(i%2)await key('Enter');else await click('#submit');
 await record(400);assert.equal(results[i]?.pass,true,'case '+i);
 await guide('Bước 4　 •　 Đối chiếu mã lỗi và xem cảnh báo');await record(3450);
 await snap('case-'+(i+1));console.log('PASS',i+1,c.expected);
 if(i+1<cases.length){await guide('Chuyển sang ca tiếp theo');await click('#next')}
 }
 const alerts=(await call('/api/security/live-alerts',admin)).body;
 assert.ok(alerts.items.some(x=>x.severity==='high'));assert.equal(f.store.one("SELECT role FROM staff WHERE id='employee'").role,'employee');
 const visible=await ev(`document.querySelector('.security-live').innerText`);assert.ok(visible.includes('cảnh báo'));
 await ev("document.querySelector('main').innerHTML='<section><small>KẾT QUẢ　 /　 KIỂM THỬ CÔ LẬP</small><h1>19 / 19 phản hồi đúng dự kiến</h1><p>Đã xác minh quyền nhân viên vẫn là employee.</p>"+[400,401,403,503].map(status=>'<h2>HTTP '+status+'　 •　 '+results.filter(r=>r.http===status).length+' ca</h2>').join('')+"<p>Không kết nối Keycloak, LDAP hoặc máy thứ hai.</p></section>'");
 await guide('Hoàn tất kiểm thử');await record(5500);await snap('tong-ket');
 const base64=await ev(`new Promise(r=>{captureRecorder.onstop=()=>{const f=new FileReader();f.onload=()=>r(f.result.split(',')[1]);f.readAsDataURL(new Blob(captureChunks,{type:'video/webm'}))};captureRecorder.stop()})`);
 const video=Buffer.from(base64,'base64');assert.ok(video.length>20000);fs.writeFileSync(path.join(out,'kiem-thu-loi-va-canh-bao.webm'),video);
 fs.writeFileSync(path.join(out,'ket-qua.json'),JSON.stringify({scope:'ISOLATED: real backend, in-memory SQLite, test signing key, production SecurityLive component; identity authority fixture; no real IAM or LAN',recordedAt:new Date().toISOString(),chapters,cases:results,alerts:alerts.items.map(x=>({kind:x.kind,severity:x.severity,count:x.count})),frames,videoBytes:video.length,employeeRoleUnchanged:true},null,2));
 console.log(JSON.stringify({output:path.relative(root,out),passed:results.length,alerts:alerts.items.length,frames,videoBytes:video.length}));
 }finally{socket?.close();proc?.kill();if(server)await new Promise(r=>server.close(r));await f.close();}
}
main().catch(e=>{console.error('RECORDING_FAILED',e.name,e.message?.replace(/Bearer\s+\S+/g,'[REDACTED]'));process.exitCode=1;});



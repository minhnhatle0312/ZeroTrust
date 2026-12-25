// Isolated HTTP backend + actual SecurityLive component. No live realm or data.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {build}=require('../web-unified/node_modules/esbuild');
const {fixture}=require('../tests/fixtures/profile-http.cjs');
const {createVerifier}=require('../backend/auth');
const root=path.resolve(__dirname,'..'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
 const out=path.join(root,'video','kiem-thu-co-lap-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(out,{recursive:true});
 const {generateKeyPair,SignJWT}=await import('../backend/node_modules/jose/dist/webapi/index.js');
 const keys=await generateKeyPair('RS256'),issuer='https://isolated.invalid/realm';
 const verify=await createVerifier({issuer,jwks:keys.publicKey});
 const f=await fixture(true,{verify,now:()=>new Date()});
 const sign=role=>new SignJWT({sub:role,iss:issuer,aud:'employee-api',azp:'employee-portal',sid:'isolated-session-'+role,realm_access:{roles:[role]}}).setProtectedHeader({alg:'RS256'}).setIssuedAt().setExpirationTime('10m').sign(keys.privateKey);
 const employee=await sign('employee'),admin=await sign('admin');
 const parts=employee.split('.');const payload=JSON.parse(Buffer.from(parts[1],'base64url'));payload.realm_access.roles=['admin'];
 const forged=parts[0]+'.'+Buffer.from(JSON.stringify(payload)).toString('base64url')+'.'+parts[2];
 const cases=[
  {title:'01 · Không có token',path:'/api/profile',expected:401,code:'MISSING_TOKEN'},
  {title:'02 · Sửa JWT thành admin',path:'/api/admin',token:forged,expected:401,code:'INVALID_TOKEN'},
  {title:'03 · Employee truy cập admin',path:'/api/admin',token:employee,expected:403,code:'INSUFFICIENT_ROLE'},
  {title:'04 · Chèn trường role vào hồ sơ',path:'/api/me/profile',method:'PATCH',token:employee,body:{role:'admin'},expected:400,code:'FIELD_NOT_ALLOWED'},
  {title:'05 · Origin ngoài allowlist của backend',path:'/api/profile',origin:'https://outside-test.invalid',expected:403,code:'ORIGIN_DENIED'}
 ];
 const results=[];
 async function call(p,token,options={}){const r=await fetch(f.baseUrl+p,{...options,headers:{...(token?{Authorization:'Bearer '+token}:{}),...options.headers}});return {http:r.status,body:await r.json()};}
 assert.equal((await call('/api/profile',employee)).http,200);
 const bundle=await build({stdin:{resolveDir:root,loader:'jsx',contents:`
 import React,{useState} from 'react';import{createRoot}from'react-dom/client';import SecurityLive from './web-unified/src/SecurityLive.jsx';
 const api=async()=>{const r=await fetch('/lab/alerts');if(!r.ok)throw Error('read failed');return r.json()};
 function App(){const[result,setResult]=useState(null),[busy,setBusy]=useState(false);
 async function run(i){setBusy(true);setResult(null);try{const r=await fetch('/lab/run/'+i,{method:'POST'});setResult(await r.json());}finally{setBusy(false)}}
 return <><header><small>KIỂM THỬ CÔ LẬP · KHÔNG PHẢI MÔI TRƯỜNG ĐANG VẬN HÀNH</small><h1>Minh chứng lỗi bảo mật & cảnh báo admin</h1><p>Backend thật · SQLite trong bộ nhớ · JWT ký bằng khóa thử · Không kết nối Keycloak thật</p></header><main><h2>Máy 2 — bảng điều khiển kiểm thử</h2><p>Trang điều khiển phục vụ quay video; cảnh báo bên phải dùng component SecurityLive của ứng dụng.</p><nav>${cases.map((c,i)=>`<button id="case-${i}" disabled={busy} onClick={()=>run(${i})}>${c.title}</button>`).join('')}</nav>{result&&<article id="result"><h2>{result.title}</h2><h3>HTTP {result.http} · {result.code}</h3><p>{result.message}</p><p>Mã yêu cầu: <code>{result.requestId}</code></p><strong>{result.pass?'ĐẠT: phản hồi đúng mong đợi':'KHÔNG ĐẠT'}</strong></article>}<footer>Không có token, cookie hay mật khẩu trong video.<br/>Ca 05 kiểm tra Origin tại backend cô lập, không kiểm tra gateway LAN.<br/>Không kết luận kết quả này là nghiệm thu máy thứ hai/SSO/LDAP thật.</footer></main><SecurityLive api={api} profile={{id:'admin',role:'auditor'}} navigate={()=>{}}/></>}
 createRoot(document.getElementById('root')).render(<App/>);`},bundle:true,write:false,outdir:'.',nodePaths:[path.join(root,'web-unified/node_modules')],define:{'process.env.NODE_ENV':'"production"','import.meta.env.BASE_URL':'"/"'},logLevel:'silent'});
 const js=bundle.outputFiles.find(x=>x.path.endsWith('.js')).text,css=bundle.outputFiles.find(x=>x.path.endsWith('.css')).text;
 let proc,socket,server;
 try{
 server=http.createServer(async(req,res)=>{try{
  res.setHeader('Cache-Control','no-store');
  if(req.url==='/lab/alerts'){const r=await call('/api/security/live-alerts',admin);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(r.body));return;}
  const m=req.url.match(/^\/lab\/run\/([0-4])$/);
  if(m&&req.method==='POST'){
   if(req.headers.origin!==`http://127.0.0.1:${server.address().port}`){res.writeHead(403).end();return;}
   const c=cases[Number(m[1])];const r=await call(c.path,c.token,{method:c.method||'GET',headers:{...(c.origin?{Origin:c.origin}:{}),...(c.body?{'Content-Type':'application/json'}:{})},body:c.body?JSON.stringify(c.body):undefined});
   const result={title:c.title,http:r.http,code:r.body.code,message:r.body.message,requestId:r.body.requestId,pass:r.http===c.expected&&r.body.code===c.code};results.push(result);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
  }
  if(req.url!=='/'){res.writeHead(404).end();return;}
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html lang="vi"><meta charset="utf-8"><style>'+css+'body{font:18px Segoe UI;background:#eef2f8;color:#183047;margin:0}header{padding:26px;background:#152b4d;color:white}header small{color:#ffd98b}h1{font-size:28px;margin:12px 0}header p{font-size:16px}main{width:760px;padding:28px;box-sizing:border-box}h2{font-size:22px}nav{display:grid;gap:10px}nav button{font:18px Segoe UI;text-align:left;padding:14px;border:1px solid #b4c9de;border-radius:10px;background:white;cursor:pointer}nav button:focus{outline:4px solid #edb949}article{background:#fff0f0;border-left:6px solid #c62838;border-radius:12px;padding:18px;margin-top:20px}article h3{color:#a10e26}article p{overflow-wrap:anywhere}article strong{color:#196b43}footer{font-size:15px;line-height:1.7;margin-top:22px;color:#456}.security-live{top:230px!important;right:22px!important;max-width:540px!important;width:500px!important}</style><div id="root"></div><script>'+js+'</script></html>');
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
 await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:1366,height:960,deviceScaleFactor:1,mobile:false});await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port});await sleep(2000);
 await ev(`window.captureCanvas=document.createElement('canvas');captureCanvas.width=1366;captureCanvas.height=960;window.captureChunks=[];window.captureRecorder=new MediaRecorder(captureCanvas.captureStream(5),{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:2200000});captureRecorder.ondataavailable=e=>{if(e.data.size)captureChunks.push(e.data)};captureRecorder.start(1000);true`);
 let frames=0;
 async function record(ms){const until=Date.now()+ms;while(Date.now()<until){const shot=await send('Page.captureScreenshot',{format:'jpeg',quality:85});await ev(`new Promise(r=>{const i=new Image();i.onload=()=>{captureCanvas.getContext('2d').drawImage(i,0,0);r(true)};i.src='data:image/jpeg;base64,${shot.data}'})`);frames++;await sleep(180);}}
 await record(3500);
 for(let i=0;i<cases.length;i++){
  const point=await ev(`(()=>{const b=document.getElementById('case-${i}');const r=b.getBoundingClientRect();return {x:r.x+20,y:r.y+r.height/2}})()`);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
  await record(6500);assert.equal(results[i]?.pass,true,'case '+i);
  const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(out,`case-${i+1}.png`),Buffer.from(shot.data,'base64'));
 }
 const alerts=(await call('/api/security/live-alerts',admin)).body;
 assert.ok(alerts.items.some(x=>x.severity==='high'));assert.equal(f.store.one("SELECT role FROM staff WHERE id='employee'").role,'employee');
 const visible=await ev(`document.querySelector('.security-live').innerText`);assert.ok(visible.includes('cảnh báo'));
 await record(2500);
 const base64=await ev(`new Promise(r=>{captureRecorder.onstop=()=>{const f=new FileReader();f.onload=()=>r(f.result.split(',')[1]);f.readAsDataURL(new Blob(captureChunks,{type:'video/webm'}))};captureRecorder.stop()})`);
 const video=Buffer.from(base64,'base64');assert.ok(video.length>20000);fs.writeFileSync(path.join(out,'kiem-thu-loi-va-canh-bao.webm'),video);
 fs.writeFileSync(path.join(out,'ket-qua.json'),JSON.stringify({scope:'ISOLATED: real backend, in-memory SQLite, test signing key, production SecurityLive component; identity authority fixture; no real IAM or LAN',recordedAt:new Date().toISOString(),cases:results,alerts:alerts.items.map(x=>({kind:x.kind,severity:x.severity,count:x.count})),frames,videoBytes:video.length,employeeRoleUnchanged:true},null,2));
 console.log(JSON.stringify({output:path.relative(root,out),passed:results.length,alerts:alerts.items.length,frames,videoBytes:video.length}));
 }finally{socket?.close();proc?.kill();if(server)await new Promise(r=>server.close(r));await f.close();}
}
main().catch(e=>{console.error('RECORDING_FAILED',e.name,e.message?.replace(/Bearer\s+\S+/g,'[REDACTED]'));process.exitCode=1;});

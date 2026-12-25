// Loopback-only Copy-Dev gateway. Keycloak owns the login form and credentials.
import http from 'node:http';
import https from 'node:https';
import {BlockList,isIP} from 'node:net';
import {lanOrigin} from '../shared/lan-origin.mjs';
import {unifiedHeaders} from './unified_headers.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const workspace=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const lan=process.argv.includes('--lan');
const lanRoot=path.join(workspace,'.local/copy-dev/lan');
const config=lan?JSON.parse(fs.readFileSync(path.join(lanRoot,'gateway.json'),'utf8')):null;
const origin=lan?lanOrigin(config.origin):'http://localhost:15175',realm='/realms/company-iam-copy-dev/';
const url=new URL(origin),root=path.join(workspace,lan?'.runtime/copy-dev-lan-build':'.runtime/qr-fix-build');
const allowed=new BlockList();
if(lan){
 const [network,bits]=String(config.clientCidr).split('/');
 if(isIP(network)!==4||!/^\d+$/.test(bits)||Number(bits)<16||Number(bits)>32)throw Error('LAN_CIDR_INVALID');
 lanOrigin('https://'+network+':15443');allowed.addSubnet(network,Number(bits),'ipv4');
 if(!allowed.check(url.hostname,'ipv4'))throw Error('LAN_BIND_OUTSIDE_SUBNET');
}
const hop=new Set(['connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade']);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2','.json':'application/json'};
function headers(input){
  const blocked=new Set([...hop,...String(input.connection||'').toLowerCase().split(',').map(x=>x.trim())]);
  return Object.fromEntries(Object.entries(input).filter(([k])=>!blocked.has(k)&&k!=='forwarded'&&!k.startsWith('x-forwarded-')));
}
function reply(res,status,message){if(!res.headersSent)res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});res.end(message);}
const handle=(req,res)=>{
  if(lan&&!allowed.check(req.socket.remoteAddress.replace(/^::ffff:/,''),'ipv4'))return reply(res,403,'Network rejected');
  if(req.headers.host!==url.host)return reply(res,421,'Unexpected host');
  if(req.headers.origin&&req.headers.origin!==origin)return reply(res,403,'Origin rejected');
  let pathname;
  try{pathname=decodeURIComponent(new URL(req.url,origin).pathname);}catch{return reply(res,400,'Invalid path');}
  if(!req.url.startsWith('/')||req.url.startsWith('//')||pathname.includes('\\')||pathname.includes('\0')||pathname.split('/').some(x=>x==='.'||x==='..'))return reply(res,400,'Invalid path');
  const api=pathname.startsWith('/api/')||['/health','/ready'].includes(pathname);
  const iam=pathname.startsWith(realm)||pathname.startsWith('/resources/');
  if(api||iam){
    const outgoing=headers(req.headers);
    outgoing.host=iam?'localhost:18080':'localhost:13001';
    if(lan){outgoing['x-forwarded-proto']='https';outgoing['x-forwarded-host']=url.host;outgoing['x-forwarded-port']=url.port;outgoing['x-forwarded-for']=req.socket.remoteAddress;}
    const upstream=http.request({host:'127.0.0.1',port:iam?18080:13001,method:req.method,path:req.url,headers:outgoing},response=>{
      const responseHeaders=headers(response.headers);
      // Keycloak's no-referrer makes browser form POSTs carry Origin: null.
      // Keep the actual origin without disclosing login query parameters in Referer.
      // Do not allow null origins or weaken the request-side origin guard.
      if(iam)responseHeaders['referrer-policy']='strict-origin';
      res.writeHead(response.statusCode,responseHeaders);response.pipe(res);
      response.on('error',()=>res.destroy());
    });
    upstream.setTimeout(30000,()=>upstream.destroy());
    upstream.on('error',()=>reply(res,502,'Local service unavailable'));
    req.on('aborted',()=>upstream.destroy());res.on('close',()=>upstream.destroy());
    req.pipe(upstream);return;
  }
  if(!['GET','HEAD'].includes(req.method))return reply(res,405,'Method not allowed');
  if(pathname.startsWith('/realms/')||pathname.startsWith('/admin/')||pathname.split('/').some(x=>x.startsWith('.')))return reply(res,404,'Not found');
  let file=path.resolve(root,'.'+pathname);
  if(file!==root&&!file.startsWith(root+path.sep))return reply(res,404,'Not found');
  try{
    if(!fs.existsSync(file)||fs.statSync(file).isDirectory()){
      if(path.extname(pathname))return reply(res,404,'Not found');
      file=path.join(root,'index.html');
    }
    if(fs.realpathSync(file)!==file)return reply(res,404,'Not found');
    const stat=fs.statSync(file);
    if(!stat.isFile())return reply(res,404,'Not found');
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Content-Length':stat.size,
      'Cache-Control':path.extname(file)==='.html'?'no-store':'public, max-age=3600',...unifiedHeaders});
    if(req.method==='HEAD')res.end();else fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
  }catch{reply(res,503,'Build unavailable');}
};
const server=lan?https.createServer({key:fs.readFileSync(path.join(lanRoot,'server-key.pem')),cert:fs.readFileSync(path.join(lanRoot,'server-chain.pem')),minVersion:'TLSv1.2'},handle):http.createServer(handle);
server.requestTimeout=35000;server.headersTimeout=10000;
server.on('error',()=>{console.error('COPY_DEV_GATEWAY_START_FAILED');process.exitCode=1;});
server.listen(Number(url.port),lan?url.hostname:'127.0.0.1',()=>console.log('COPY_DEV_GATEWAY_READY '+origin));
if(lan){
 // Convenience entry on the host only; authentication stays on the canonical HTTPS origin.
 const local=http.createServer((req,res)=>{
  if(req.headers.host!=='localhost:15175')return reply(res,421,'Unexpected host');
  if(!['GET','HEAD'].includes(req.method))return reply(res,405,'Method not allowed');
  res.writeHead(302,{Location:origin+'/', 'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end();
 });
 local.on('error',()=>console.error('LOCAL_SHORTCUT_UNAVAILABLE'));
 local.listen(15175,'127.0.0.1');
}

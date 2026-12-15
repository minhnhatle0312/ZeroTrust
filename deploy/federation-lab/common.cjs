'use strict';
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
const {createRequire}=require('node:module');
const root=path.resolve(__dirname,'../..');
const backend=createRequire(path.join(root,'backend/package.json'));
const base=path.join(root,'.local/federation-lab'), issuer='http://127.0.0.1:28080/realms/company-iam-federation-lab';
const api='http://127.0.0.1:23001',callback='http://127.0.0.1:25175/callback';
function check(value,code){if(!value)throw Object.assign(new Error(code),{labCode:code});}
function credentials(){
  check(path.resolve(root).toLowerCase()==='d:\\zerotrust - copy' &&
    fs.realpathSync(base)===base && fs.realpathSync(path.join(base,'state'))===path.join(base,'state'),'LAB_PATH');
  return JSON.parse(fs.readFileSync(path.join(base,'credentials.json'),'utf8'));
}
const proof=(secret,nonce)=>crypto.createHmac('sha256',secret.proofKey).update('lab-api:'+nonce).digest('hex');
const request=(url,opts={})=>fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(12000)});
async function verifyBackend(s){
  const nonce=crypto.randomBytes(24).toString('hex');
  const r=await request(api+'/lab-proof/'+nonce);
  check(r.ok && await r.text()===proof(s,nonce),'LAB_BACKEND_IDENTITY');
}
async function jose(){return import(require('node:url').pathToFileURL(backend.resolve('jose')).href);}
module.exports={root,backend,base,issuer,api,callback,check,credentials,proof,verifyBackend,request,jose};

// Isolated browser pixel conversion; no IAM, credentials or operating database.
const http=require('node:http'),fs=require('node:fs'),assert=require('node:assert/strict');
const {chrome}=require('../word/capture_week8.cjs');
const {normalizePng}=require('../backend/avatar-png');
(async()=>{
 const source=fs.readFileSync(require.resolve('../shared/avatar.mjs'),'utf8');
 const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/avatar.mjs'?'text/javascript':'text/html');res.end(req.url==='/avatar.mjs'?source:'<html><body>Isolated avatar conversion</body></html>');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chrome();const page=await browser.newPage({viewport:{width:900,height:700}});await page.goto('http://127.0.0.1:'+server.address().port);
  await page.evaluate(`(async()=>{
   const {prepareAvatar}=await import('/avatar.mjs');const results=[];
   for(const type of ['image/jpeg','image/png']){
    const canvas=document.createElement('canvas');canvas.width=1600;canvas.height=900;
    const context=canvas.getContext('2d');context.fillStyle='#2b5c40';context.fillRect(0,0,1600,900);
    const blob=await new Promise(r=>canvas.toBlob(r,type));const result=await prepareAvatar(new File([blob],'test',{type}));
    const decoded=await createImageBitmap(await (await fetch(result)).blob());
    results.push({image:result,width:decoded.width,height:decoded.height});decoded.close();
   }
   let rejected=false;try{await prepareAvatar(new File(['<svg>'+('x'.repeat(80))+'</svg>'],'fake.png',{type:'image/png'}));}catch{rejected=true;}
   window.uploadResult={results,rejected};
  })().catch(e=>{window.uploadResult={error:e.message};})`);
  let results;
  for(let i=0;i<100;i++){results=await page.evaluate('window.uploadResult');if(results)break;await new Promise(r=>setTimeout(r,100));}
  assert.ok(results,'Browser conversion timed out');assert.equal(results.error,undefined);
  assert.equal(results.rejected,true);
  for(const r of results.results){assert.ok(r.width<=384&&r.height<=384);assert.ok(normalizePng(r.image.split(',')[1]).length<=262144);}
  console.log('PASS: JPEG/PNG resize accepted by backend PNG validator; disguised SVG rejected. Synthetic only.');
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e.name+': '+e.message);process.exitCode=1;});

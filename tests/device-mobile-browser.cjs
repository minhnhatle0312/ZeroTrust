const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium,webkit,devices}=require('../.tools/playwright/driver/package');

for(const [engine,profile] of [[chromium,'Pixel 7'],[webkit,'iPhone 13']]){
 test('phone enrollment, layout, persistent CryptoKey: '+profile,async()=>{
   const dir=process.env.IAM_TEST_ROOT,origin='https://phone.example.test';
   if(!dir||!fs.existsSync(path.join(dir,'phone.js')))throw Error('MISSING_TEST_BUNDLE');
   const isChrome=engine===chromium;
   if(!isChrome&&!fs.existsSync(engine.executablePath()))throw Error('BLOCKED_WEBKIT_NOT_INSTALLED');
   let browser;
   try{browser=await engine.launch(isChrome?{channel:'chrome',headless:true,chromiumSandbox:true,args:['--disable-background-networking','--disable-sync','--no-first-run']}:{headless:true});}
   catch(error){throw Error(/EPERM/.test(error.message)?'BLOCKED_BROWSER_SPAWN_EPERM':'BLOCKED_BROWSER_START');}
   try{
     const context=await browser.newContext({...devices[profile],serviceWorkers:'block'});
     const page=await context.newPage();let external=false;
     await page.route('**/*',route=>{
       const url=new URL(route.request().url());
       if(url.origin!==origin){external=true;return route.abort();}
       const asset={'/phone.js':'text/javascript','/phone.css':'text/css'}[url.pathname];
       if(asset)return route.fulfill({contentType:asset,path:path.join(dir,url.pathname.slice(1))});
       return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/phone.css"><div id="root"></div><script src="/phone.js"></script>'});
     });
     // The browser only ever receives synthetic data. Keep diagnostics free of URLs and DOM.
     await page.goto(origin+'/enroll#r='+'A'.repeat(43));
     const confirm=page.getByRole('button',{name:'Xác nhận liên kết'});
     await confirm.waitFor({timeout:8000});
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
     assert.ok((await confirm.boundingBox()).height>=44);
     await confirm.click({timeout:8000});
     await page.getByText('LINKED',{exact:true}).waitFor({timeout:8000});
     assert.equal(page.url(),origin+'/#/work/enroll');
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
     await page.reload();
     const keyOk=await page.evaluate(()=>new Promise((resolve,reject)=>{
       const req=indexedDB.open('nhip-device-keys',1);
       req.onerror=()=>reject(Error());req.onsuccess=()=>{
         const db=req.result,tx=db.transaction('keys'),all=tx.objectStore('keys').getAll();
         tx.oncomplete=()=>{const rows=all.result;db.close();resolve(rows.length===1&&rows[0].credentialId==='fixture-key'&&rows[0].privateKey.extractable===false);};
         tx.onabort=()=>reject(Error());
       };
     }));
     assert.ok(keyOk);
     assert.equal(await page.evaluate(()=>window.verifyFixtureAttendance()),true);
     assert.equal(external,false);
   }catch{throw Error('FAILED_MOBILE_FIXTURE_ASSERTION');}
   finally{await browser.close();}
 });
}

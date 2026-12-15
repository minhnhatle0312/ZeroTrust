// Real React components in Chrome; API responses synthetic, no live services.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {build}=require('../web-a/node_modules/esbuild');
const {chromium}=require('../.tools/playwright/driver/package');
const {png}=require('./fixtures/avatar-png.cjs');
test('Profile, avatar and HR browser interactions with isolated API fixtures',async()=>{
 const out=process.env.IAM_TEST_ROOT;
 assert.ok(out);
 await build({entryPoints:[path.join(__dirname,'fixtures/profile-ui.jsx')],bundle:true,outdir:out,entryNames:'profile-ui',nodePaths:[path.resolve(__dirname,'../web-a/node_modules')],define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
 const server=http.createServer((req,res)=>{
  const file=req.url.split('?')[0];
  if(['/profile-ui.js','/profile-ui.css'].includes(file)){res.setHeader('Content-Type',file.endsWith('js')?'text/javascript':'text/css');res.end(fs.readFileSync(path.join(out,file.slice(1))));}
  else{res.setHeader('Content-Type','text/html');res.end('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/profile-ui.css"></head><body><div id="root"></div><script src="/profile-ui.js"></script></body></html>');}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,chromiumSandbox:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
  const page=await browser.newPage();let errors=0;
  page.on('pageerror',()=>errors++);
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  for(const role of ['employee','manager','auditor','admin']){
   await page.goto(origin+'/?role='+role);
   const phone=page.getByLabel('Số điện thoại',{exact:true});await phone.waitFor();
   assert.equal(await page.getByLabel('Chức vụ',{exact:role==='admin'}).getAttribute('readonly'),role==='admin'?null:'');
   assert.equal(await page.getByRole('table',{name:'Tài khoản nhân viên',exact:true}).count(),role==='admin'?1:0);
   await phone.fill('98765432');
   for(const status of [401,403,409,503]){
    await page.evaluate(status=>window.fixture.status=status,status);
    await page.getByRole('button',{name:'Lưu thông tin cá nhân',exact:true}).click();
    await page.getByRole('alert').first().waitFor();assert.equal(await phone.inputValue(),'98765432');
   }
   await page.evaluate(()=>window.fixture.status=0);
   await page.getByRole('button',{name:'Lưu thông tin cá nhân',exact:true}).click();
   await page.getByText('Đã lưu hồ sơ.',{exact:true}).waitFor();
  }
  await page.getByLabel('Lọc phòng ban').selectOption('Team B');
  assert.ok((await page.locator('tbody tr').count())<=10);
  assert.ok((await page.locator('tbody').innerText()).includes('Team B'));
  await page.getByLabel('Lọc phòng ban').selectOption('');
  await page.getByRole('button',{name:'Trang sau',exact:true}).click();
  assert.ok((await page.locator('.ui-pagination').innerText()).includes('2 / 3'));
  await page.getByLabel('Tìm tài khoản',{exact:true}).fill('person22@example.test');
  assert.equal(await page.locator('tbody tr').count(),1);
  await page.getByRole('button',{name:'Hồ sơ & phiên',exact:true}).click();
  await page.getByRole('button',{name:'Liên hệ & chức vụ',exact:true}).click();
  await page.getByRole('dialog').getByLabel('Chức vụ',{exact:true}).waitFor();
  await page.goto(origin+'/?role=employee');
  await page.locator('input[type=file]:not([disabled])').waitFor();
  await page.locator('input[type=file]').setInputFiles({name:'untrusted-name.png',mimeType:'text/plain',buffer:png()});
  await page.getByAltText('Ảnh xem trước',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Cập nhật ảnh',exact:true}).click();
  await page.getByText('Đã cập nhật ảnh đại diện.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Xóa ảnh',exact:true}).click();
  await page.getByText('Đã xóa ảnh đại diện.',{exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.equal(errors,0);
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
});

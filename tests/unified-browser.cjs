const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {build}=require('../web-a/node_modules/esbuild');
const {chromium}=require('../.tools/playwright/driver/package');
test('unified website role navigation and direct-route denial with synthetic API',async t=>{
 const output=process.env.IAM_TEST_ROOT;if(!output)throw Error('Fixture output required');
 const define=Object.fromEntries(Object.entries({VITE_DEVICE_ENROLLMENT_ORIGIN:'',VITE_KEYCLOAK_URL:'http://localhost:18080',VITE_KEYCLOAK_REALM:'company-iam-copy-dev',VITE_KEYCLOAK_CLIENT_ID:'employee-portal',VITE_API_URL:'',VITE_SECURITY_URL:'#/security/overview',VITE_PORTAL_URL:'#/work/overview',BASE_URL:'/'}).map(([key,value])=>['import.meta.env.'+key,JSON.stringify(value)]));
 const server=http.createServer((req,res)=>{
  const file=req.url.split('?')[0];if(['/unified-ui.js','/unified-ui.css'].includes(file)){res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':'text/css');res.end(fs.readFileSync(path.join(output,file.slice(1))));}
  else{res.setHeader('Content-Type','text/html');res.end('<html lang="vi"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/unified-ui.css"></head><body><div id="root"></div><script src="/unified-ui.js"></script></body></html>');}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
 const base='http://127.0.0.1:'+server.address().port;
 try{
  const {dependencyAliases}=await import('../web-unified/dependencies.mjs');
  const bundle=await build({entryPoints:[path.join(__dirname,'fixtures/unified-ui.jsx')],outdir:output,entryNames:'unified-ui',bundle:true,alias:dependencyAliases,nodePaths:[path.resolve(__dirname,'../web-a/node_modules')],define:{...define,'import.meta.env.VITE_API_URL':JSON.stringify(base),'process.env.NODE_ENV':'"production"'},metafile:true,logLevel:'silent'});
  assert.ok(!Object.keys(bundle.metafile.inputs).some(file=>/web-b[\\/]node_modules[\\/](react|react-dom|keycloak-js)[\\/]/.test(file)),'Browser bundle must use the production singleton dependencies');
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,chromiumSandbox:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
  for(const role of ['employee','manager','admin','auditor']){
   const page=await browser.newPage();const errors=[],unexpected=[];
   page.on('pageerror',error=>errors.push(error.name));
   const seen=new Set(),subject={id:'fixture-subject',name:'Fixture Subject',username:'fixture-subject',role:'employee',governanceState:'active'};
   let notificationRead=false,device=null;
   const me={id:role,username:role,name:'Fixture Person',team:'Fixture Team',role,roles:[role],serverTime:new Date().toISOString(),schedule:{start:'08:00',end:'17:00'}};
   await page.route('**/*',route=>{
    const url=new URL(route.request().url());if(url.origin!==base){unexpected.push('external request');return route.abort();}
    if(!url.pathname.startsWith('/api/'))return route.continue();
    seen.add(url.pathname);
    if(url.pathname.startsWith('/api/me/devices')){
     const method=route.request().method(),body=method==='GET'?null:route.request().postDataJSON();
     const reply=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
     if(method==='GET'&&url.pathname==='/api/me/devices')return reply({devices:device?[device]:[]});
     if(method==='POST'&&url.pathname==='/api/me/devices'&&Object.keys(body).sort().join(',')==='label,platform'){
      device={id:'d',owner_staff_id:role,...body,status:'pending',created_at:'2026-01-01T12:00:00Z',version:1};return reply({device},201);
     }
     if(method==='PATCH'&&url.pathname==='/api/me/devices/d'&&body.version===device?.version&&Object.keys(body).sort().join(',')==='label,version'){
      device={...device,label:body.label,version:device.version+1};return reply({device});
     }
     if(method==='POST'&&url.pathname==='/api/me/devices/d/revoke'&&body.version===device?.version&&Object.keys(body).join(',')==='version'){
      device={...device,status:'revoked',version:device.version+1};return reply({device});
     }
     unexpected.push('invalid device operation');return reply({},403);
    }
    const fixtures={
     '/api/profile':me,
     '/api/attendance':{records:[],today:null,week:[]},
     '/api/me/workspace':{month:url.searchParams.get('month'),records:[],requests:[],kpi:{days:0,hours:0,lateDays:0,lateMinutes:0,pending:0,approved:0}},
     '/api/corrections':{requests:[]},
     '/api/team':{members:[],records:[],requests:[]},
     '/api/security':{alerts:[],events:[],actions:[],openCount:0},
     '/api/security/keycloak':{connected:false},
     '/api/security/events':{items:[],total:0,page:1,pages:1},
     '/api/admin/users':{users:[subject]},
     '/api/admin/users/fixture-subject/reconciliation':{local:subject},
     '/api/security/alerts/fixture-alert':{detail:{id:'fixture-alert',origin:'sqlite',incidentRef:'fixture-alert',type:'Fixture incident',state:'open',subject:{userId:subject.id},facts:{},evidence:{items:[]},history:{items:[]},timeline:{items:[]}}},
     '/api/security/governance':{counts:{},access:{}},
     '/api/security/governance/workflows':{items:[],total:0},
     '/api/notifications':{items:[{id:'lifecycle',title:'Fixture lifecycle',body:'Fixture',created_at:'2026-01-01T12:00:00Z',section:'governance'}],unread:notificationRead?0:1},
     '/api/notifications/lifecycle/read':{},
    };
    if(url.pathname==='/api/notifications/lifecycle/read'&&route.request().method()==='PATCH')notificationRead=true;
    const data=fixtures[url.pathname];
    if(!data){unexpected.push('unmocked API');return route.fulfill({status:501,contentType:'application/json',body:'{"message":"Missing fixture"}'});}
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
   });
   try{
   await page.goto(base+'/#/work/attendance');
   await page.locator('.shell-sidebar nav').waitFor();
   await page.locator('.week5-calendar-grid').waitFor();
   assert.equal(await page.locator('.shell-sidebar nav').getByRole('button',{name:'Quản trị nhân sự',exact:true}).count(),role==='admin'?1:0);
   assert.equal(await page.locator('.shell-sidebar nav').getByRole('button',{name:'Quản lý nhóm',exact:true}).count(),['admin','manager'].includes(role)?1:0);
   const security=page.locator('.shell-sidebar nav').getByRole('button',{name:'Nhật ký truy cập',exact:true});
   assert.equal(await security.count(),['admin','auditor'].includes(role)?1:0);
   if(['admin','auditor'].includes(role)){
    await page.getByRole('button',{name:'Thông báo',exact:true}).click();
    await page.getByRole('button',{name:/Fixture lifecycle/}).click();
    await page.waitForURL('**/#/security/governance');
    await page.locator('.gov-page').waitFor();
    assert.equal(notificationRead,true);
    await page.reload();await page.locator('.gov-page').waitFor();
    await page.goto(base+'/#/security/incident/sqlite/fixture-alert');
    await page.getByText('Fixture incident',{exact:true}).first().waitFor();
    const shortcut=page.getByRole('button',{name:'Quản lý tài khoản liên quan'});
    if(role==='admin'){
     await shortcut.click();await page.getByRole('dialog').waitFor();
     assert.ok(seen.has('/api/admin/users/fixture-subject/reconciliation'));
     assert.equal(new URL(page.url()).hash,'#/security/incident/sqlite/fixture-alert');
     await page.getByRole('dialog').getByRole('button',{name:'Hủy',exact:true}).click();
    }else{assert.equal(await shortcut.count(),0);assert.equal(seen.has('/api/admin/users/fixture-subject/reconciliation'),false);}
    await security.click();await page.waitForURL('**/#/security/events');
    await page.getByRole('heading',{name:'Nhật ký truy cập',exact:true,level:1}).waitFor();
    await page.locator('.shell-sidebar nav').getByRole('button',{name:'Bảng công',exact:true}).click();await page.waitForURL('**/#/work/attendance');
    assert.ok(seen.has('/api/security'),'Security must load its API fixture');
   }else{
    await page.goto(base+'/#/security/events');await page.getByRole('heading',{name:'Không có quyền truy cập trang này'}).waitFor();
   }
   await page.goto(base+'/#/work/attendance');await page.locator('.shell-sidebar nav').waitFor();
   await page.locator('.shell-sidebar .shell-brand').click();await page.waitForURL('**/#/work/overview');
   await page.locator('.shell-sidebar nav').getByRole('button',{name:'Bảng công',exact:true}).click();await page.waitForURL('**/#/work/attendance');
   if(role!=='admin'){
    await page.goto(base+'/#/work/users');await page.getByRole('heading',{name:'Không có quyền truy cập trang này'}).waitFor();
    await page.goto(base+'/#/work/attendance');await page.locator('.shell-sidebar nav').waitFor();
   }
   await page.locator('.shell-sidebar nav').getByRole('button',{name:'Thiết bị của tôi',exact:true}).click();
   await page.getByText('NOT CONFIGURED',{exact:true}).waitFor();
   await page.getByLabel('Tên thiết bị').fill('Fixture phone');await page.getByLabel('Nền tảng').selectOption('ios');
   await page.getByRole('button',{name:'Đăng ký',exact:true}).click();await page.getByText('PENDING',{exact:true}).waitFor();
   assert.ok(await page.getByRole('button',{name:'Cấp mã QR',exact:true}).isDisabled());
   await page.getByRole('button',{name:'Đổi tên',exact:true}).click();await page.getByLabel('Tên mới').fill('Work phone');
   await page.getByRole('button',{name:'Xác nhận',exact:true}).click();await page.getByRole('heading',{name:'Work phone'}).waitFor();
   await page.getByRole('button',{name:'Thu hồi thiết bị',exact:true}).click();await page.getByRole('button',{name:'Xác nhận',exact:true}).click();
   await page.getByText('REVOKED',{exact:true}).waitFor();assert.ok(!seen.has('/api/me/devices/d/enrollments'));
   await page.goto(base+'/#/work/attendance');await page.locator('.week5-calendar-grid').waitFor();
   await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.getByRole('button',{name:'Mở menu',exact:true}).click();
   await page.getByRole('dialog').getByRole('button',{name:'Bảng công',exact:true}).click();
   assert.ok(seen.has('/api/attendance'),'Workspace must load its API fixture');
   assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   }catch(error){
    // Only synthetic fixture DOM metadata; never dump tokens, storage or responses.
    t.diagnostic(JSON.stringify({role,errors,unexpected,sidebarButtons:await page.locator('.shell-sidebar nav button').allTextContents(),headings:await page.getByRole('heading').allTextContents()}));
    throw error;
   }finally{await page.close();}
  }
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
});

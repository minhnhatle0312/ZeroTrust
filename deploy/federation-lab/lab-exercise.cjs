'use strict';
// Browser navigates the real realm. Only the registered loopback callback is intercepted.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const {root,base,issuer,api,callback,backend,check,credentials,verifyBackend,request,jose}=require('./common.cjs');
const client='employee-portal',oidc=issuer+'/protocol/openid-connect';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const random=()=>crypto.randomBytes(32).toString('base64url');
function totp(key,time=Date.now()){
  const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(time/30000)));
  const bytes=crypto.createHmac('sha1',key).update(counter).digest();
  return String((bytes.readUInt32BE(bytes[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
}
function base32(text){
  const chars=text.replace(/\s/g,'').toUpperCase();
  check(/^[A-Z2-7]+$/.test(chars),'ENROLLMENT_FORMAT');
  const bits=[...chars].map(c=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5,'0')).join('');
  return Buffer.from((bits.match(/.{8}/g)||[]).map(b=>parseInt(b,2)));
}
function control(action,id){
  try{execFileSync(process.env.ZTLAB_PYTHON,['-I','-B',path.join(root,'scripts/federation_lab.py'),action,
    ...(id?['--request-id',id]:[])],{stdio:'pipe',timeout:90000});}
  catch(e){
    const result=e.stdout?.toString().trim();
    if(result==='FAIL FAIL_DISABLED_IMPORTED_ENABLED')check(false,'DISABLED_IMPORTED_ENABLED');
    if(result==='FAIL FAIL_COLLISION_CHANGED_IDENTITY')check(false,'COLLISION_CHANGED_IDENTITY');
    check(false,'CONTROL_'+action.toUpperCase());
  }
}
async function form(endpoint,body){
  return request(oidc+'/'+endpoint,{method:'POST',body:new URLSearchParams({client_id:client,...body})});
}
const login=issuer+'/login-actions/authenticate';
const diagnosticEndpoints=[login,oidc+'/auth',callback,...['required-action','restart','reset-credentials','registration']
  .map(action=>issuer+'/login-actions/'+action)];
function diagnosticEndpoint(raw){
  if(!raw)return null;
  try{
    const url=new URL(raw),endpoint=url.origin+url.pathname;
    return diagnosticEndpoints.includes(endpoint)?endpoint:'OTHER';
  }catch{return 'OTHER';}
}
// Diagnostic I/O is best effort. A detached frame or unavailable debugger must not mask the verdict.
async function readDiagnostic(read){
  let timer;
  try{return await Promise.race([read(),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1000);})]);}
  catch{return null;}
  finally{clearTimeout(timer);}
}
async function observeNegativeNavigation(page){
  let session,closed=false;
  function close(){
    closed=true;
    if(session)void session.detach().catch(()=>{});
  }
  async function connect(){
    session=await page.context().newCDPSession(page);
    if(closed){close();return null;}
    await session.send('Page.enable');
    const {frameTree}=await session.send('Page.getFrameTree');
    let rootId=frameTree.frame.id;
    const counts={newDocument:0,sameDocument:0};
    session.on('Page.frameNavigated',({frame})=>{
      if(!frame.parentId){rootId=frame.id;counts.newDocument++;}
    });
    session.on('Page.navigatedWithinDocument',({frameId})=>{
      if(frameId===rootId)counts.sameDocument++;
    });
    return {close,async readCounts(){
      // Flush prior events on the observation session before comparing the two event streams.
      await session.send('Page.getLayoutMetrics');
      return {...counts};
    }};
  }
  const observer=await readDiagnostic(connect);
  if(!observer)close();
  return observer;
}
// Runs in the browser. The optional failure snapshot only returns booleans and allowlisted endpoints.
function inspectNegativeForm({expected,endpoints,callbackUrl,snapshot=false}){
  const current=location.origin+location.pathname;
  if(!snapshot && current!==expected)return 'DOCUMENT_ENDPOINT';
  const enrollment=Boolean(document.querySelector('#totpSecret,#kc-totp-settings,#kc-totp-secret-key,#mode-manual'));
  if(!snapshot && enrollment)return 'NEGATIVE_LOGIN_ENROLLMENT';
  const otp=Boolean(document.querySelector('#otp,#totp,#kc-otp-login-form'));
  if(!snapshot && otp)return 'NEGATIVE_LOGIN_OTP';
  const form=document.querySelector('form#kc-form-login');
  const hasAction=form && form.hasAttribute('action');
  if(!snapshot && (!hasAction || form.method!=='post'))return false;
  const action=hasAction?new URL(form.action):null;
  const destination=action && action.origin+action.pathname;
  if(!snapshot && destination!==expected)return 'FORM_ACTION_ENDPOINT';
  const visible=el=>el && el.getClientRects().length>0 && el.checkVisibility({opacityProperty:true,visibilityProperty:true});
  if(!snapshot && !['#username','#password','#kc-login'].every(selector=>visible(form.querySelector(selector))))return false;
  const errors=document.querySelectorAll('#input-error-username,#input-error-password,#input-error,#kc-error-message,.alert-error,.kc-feedback-text');
  const denial=Array.from(errors).some(el=>visible(el) && [
    'Invalid username or password.','Invalid username.','Account is disabled, contact your administrator.'
  ].includes(el.innerText.trim()));
  if(snapshot){
    return {documentUrl:endpoints.includes(current)?current:'OTHER',
      formActionUrl:destination && (endpoints.includes(destination)?destination:'OTHER'),
      hasLoginForm:Boolean(form),hasErrorElement:errors.length>0,denial,otp,enrollment,callback:current===callbackUrl};
  }
  return denial && 'DENIED';
}
async function submitNegativeLogin(page,name){
  const observer=await observeNegativeNavigation(page);
  const inspection={expected:login,endpoints:diagnosticEndpoints,callbackUrl:callback};
  const deadline=performance.now()+10000;
  function remaining(){
    const ms=Math.ceil(deadline-performance.now());
    check(ms>0,'NEGATIVE_LOGIN_TIMEOUT');
    return ms;
  }
  function isLoginUrl(raw){
    try{
      const url=new URL(raw);
      url.search='';
      return url.href===login;
    }catch{return false;}
  }
  let navigations=0;
  let lastNavigationUrl;
  let leftLoginEndpoint=false;
  const onNavigation=frame=>{
    if(frame!==page.mainFrame())return;
    navigations++;
    lastNavigationUrl=frame.url();
    if(!isLoginUrl(lastNavigationUrl))leftLoginEndpoint=true;
  };
  page.on('framenavigated',onNavigation);
  let response;
  const readCounts=()=>observer && readDiagnostic(()=>observer.readCounts());
  async function unexpected(checks,currentUrl,observed=readCounts()){
    const record={caseName:['ldap-disabled','ldap-shadow'].includes(name)?name:'OTHER',checks,
      responseUrl:diagnosticEndpoint(response.url()),currentUrl:diagnosticEndpoint(currentUrl),
      httpStatus:response.status(),navigations};
    const [counts,sample]=await Promise.all([
      observed,
      readDiagnostic(()=>page.evaluate(inspectNegativeForm,{...inspection,snapshot:true}))
    ]);
    // A later navigation or incomplete observation cannot classify the original failure reliably.
    const navigationCounts=counts && navigations===record.navigations &&
      counts.newDocument+counts.sameDocument===record.navigations?counts:null;
    const dom=sample?{
      documentUrl:diagnosticEndpoint(sample.documentUrl),formActionUrl:diagnosticEndpoint(sample.formActionUrl),
      hasLoginForm:sample.hasLoginForm===true,hasErrorElement:sample.hasErrorElement===true,denial:sample.denial===true,
      otp:sample.otp===true,enrollment:sample.enrollment===true,callback:sample.callback===true
    }:null;
    let pageType='UNAVAILABLE';
    if(dom){
      pageType='OTHER';
      if(dom.callback)pageType='CALLBACK';
      else if(dom.documentUrl!=='OTHER'){
        if(dom.enrollment)pageType='ENROLLMENT';
        else if(dom.otp)pageType='OTP';
        else if(dom.hasLoginForm && dom.documentUrl===login)pageType='LOGIN_FORM';
      }
    }
    console.error('NEGATIVE_LOGIN_DIAGNOSTIC',JSON.stringify({...record,navigationCounts,pageType,dom}));
    check(false,'NEGATIVE_LOGIN_UNEXPECTED_PAGE');
  }
  try{
    // Only inspect the document returned after submission, never the preceding login form.
    [response]=await Promise.all([
      page.waitForNavigation({waitUntil:'domcontentloaded',timeout:remaining()}),
      page.locator('#kc-login').click({noWaitAfter:true,timeout:remaining()})
    ]);
    check(response,'NEGATIVE_LOGIN_NO_RESPONSE');
    check([200,401,403].includes(response.status()),'NEGATIVE_LOGIN_HTTP_ERROR');
    const url=new URL(response.url()), endpoint=url.origin+url.pathname;
    if(endpoint===callback){
      check(false,url.searchParams.has('error')?'NEGATIVE_LOGIN_CALLBACK_ERROR':'NEGATIVE_LOGIN_CALLBACK');
    }
    if(!isLoginUrl(response.url()))await unexpected(['RESPONSE_ENDPOINT'],page.url());
    // waitForNavigation returns the final main-frame response, including after HTTP redirects.
    let request=response.request();
    while(request.redirectedFrom() && isLoginUrl(request.url()))request=request.redirectedFrom();
    if(request.method()!=='POST' || !isLoginUrl(request.url()))await unexpected(['LOGIN_POST'],page.url());

    let counts,verdict,atInspection;
    do{
      atInspection=navigations;
      const result=await page.waitForFunction(inspectNegativeForm,inspection,{timeout:remaining()});
      verdict=await result.jsonValue();
      remaining();
      counts=await readCounts();
      remaining();
      // If history changed during inspection, observe the credential form again within the original deadline.
    }while(verdict==='DENIED' && !leftLoginEndpoint && counts?.newDocument===1 &&
      counts.newDocument+counts.sameDocument===navigations && atInspection!==navigations);
    const currentUrl=page.url(),checks=[];
    if(!counts || counts.newDocument+counts.sameDocument!==navigations)checks.push('NAVIGATION_UNVERIFIED');
    else if(counts.newDocument!==1)checks.push('NEW_DOCUMENT_COUNT');
    if(leftLoginEndpoint)checks.push('NAVIGATION_ENDPOINT');
    if(!isLoginUrl(currentUrl) || currentUrl!==lastNavigationUrl ||
      (currentUrl!==response.url() && !counts?.sameDocument))checks.push('FINAL_URL');
    if(verdict==='DOCUMENT_ENDPOINT' || verdict==='FORM_ACTION_ENDPOINT')checks.push(verdict);
    if(checks.length)await unexpected(checks,currentUrl,counts);
    check(verdict==='DENIED',verdict);
  }catch(error){
    if(error.name==='TimeoutError')check(false,'NEGATIVE_LOGIN_TIMEOUT');
    throw error;
  }finally{
    page.off('framenavigated',onNavigation);
    observer?.close();
  }
}
const requiredAction=issuer+'/login-actions/required-action';
const mfaForms={
  challenge:'form#kc-otp-login-form',setup:'form#kc-totp-settings-form',
  challengeInput:'input#otp[name="otp"]',setupInput:'input#totp[name="totp"]'
};
// Executed in the submitted document. Only flags leave the browser.
function inspectMfa(root,{forms,login,requiredAction}){
  const visible=el=>Boolean(el && el.getClientRects().length && el.checkVisibility({opacityProperty:true,visibilityProperty:true}));
  const challenge=root.querySelector(forms.challenge),setup=root.querySelector(forms.setup);
  const enrollment=Boolean(setup || root.querySelector('#kc-totp-settings,#totpSecret,#mode-manual'));
  const form=enrollment?setup:challenge;
  const fields=form?.querySelectorAll(enrollment?forms.setupInput:forms.challengeInput);
  const input=fields?.length===1?fields[0]:null;
  const here=location.origin+location.pathname;
  const action=form?.getAttribute('action')?.trim()?new URL(form.action):null;
  if(action)action.search='';
  const validForm=form?.method==='post' && action?.href===(enrollment?requiredAction:login) &&
    (here===login || (enrollment && here===requiredAction));
  const errors=root.querySelectorAll('#input-error-username,#input-error-password,#input-error,#kc-error-message,.alert-error,.pf-v5-c-alert.pf-m-danger');
  return {otpForm:Boolean(challenge),enrollment,otpVisible:visible(input),
    loginError:Array.from(errors).some(el=>visible(el) && Boolean(el.textContent.trim())),
    validForm,editable:Boolean(input && input.form===form && input.type==='text' && !input.readOnly && !input.matches(':disabled,[aria-disabled="true"]'))};
}
async function submitPasswordForMfa(page,name,{missingOtp=false,wrongOtp=false}={}){
  const caseName=missingOtp?'missingOtp':wrongOtp?'wrongOtp':'login';
  const timeoutMs=10000,start=performance.now();
  let response,submitted,terminal,sampledResponse,sampledEndpoint,flags={},failure='OBSERVATION_ERROR',unrecognized=false;
  const readForm=timeout=>page.locator('html').evaluate(inspectMfa,{forms:mfaForms,login,requiredAction},{timeout});
  function fail(type){failure=type;throw Error('MFA observation failed');}
  function remaining(){
    const ms=timeoutMs-Math.floor(performance.now()-start);
    if(ms<=0)fail(unrecognized?'UNKNOWN_PAGE':'TIMEOUT');
    return ms;
  }
  function terminalType(r){
    if(r.status()>=500)return 'HTTP_5XX';
    if(diagnosticEndpoint(r.url())===callback)return 'EARLY_CALLBACK';
  }
  function onResponse(r){
    const req=r.request();
    if(!req.isNavigationRequest())return;
    // A navigation in a newly created child frame may have no associated frame yet.
    try{if(req.frame()!==page.mainFrame())return;}catch{return;}
    response=r;
    if(!terminal && terminalType(r))terminal=r;
  }
  page.on('response',onResponse);
  try{
    [submitted]=await Promise.all([
      page.waitForNavigation({waitUntil:'domcontentloaded',timeout:remaining()}),
      page.locator('#kc-login').click({noWaitAfter:true,timeout:remaining()})
    ]);
    if(!submitted)fail('UNKNOWN_PAGE');
    response??=submitted;
    if(terminalType(submitted)){terminal??=submitted;fail(terminalType(terminal));}
    let passwordRequest=submitted.request();
    while(passwordRequest.redirectedFrom())passwordRequest=passwordRequest.redirectedFrom();
    if(passwordRequest.method()!=='POST' || diagnosticEndpoint(passwordRequest.url())!==login)fail('UNKNOWN_PAGE');
    let trialResponse,trialSelector;
    for(;;){
      remaining();
      const documentResponse=response;
      const endpoint=diagnosticEndpoint(page.url());
      if(terminal)fail(terminalType(terminal));
      if(endpoint===callback)fail('EARLY_CALLBACK');
      if(![login,requiredAction].includes(endpoint) || ![login,requiredAction].includes(diagnosticEndpoint(documentResponse.url())))fail('UNKNOWN_PAGE');
      const sample=await readForm(remaining());
      if(documentResponse!==response || diagnosticEndpoint(page.url())!==endpoint)continue;
      flags=sample;
      sampledResponse=documentResponse;
      sampledEndpoint=endpoint;
      if(flags.enrollment && (name!=='ldap-active' || missingOtp || wrongOtp))fail('UNEXPECTED_ENROLLMENT');
      if(flags.loginError)fail('LOGIN_ERROR');
      if(documentResponse.status()<200 || documentResponse.status()>=300)fail('HTTP_ERROR');
      if(flags.enrollment && flags.otpForm)fail('UNKNOWN_PAGE');
      unrecognized=!flags.validForm;
      if(flags.validForm && flags.otpVisible && flags.editable){
        const selector=flags.enrollment?mfaForms.setup+' '+mfaForms.setupInput:mfaForms.challenge+' '+mfaForms.challengeInput;
        const otp=page.locator(selector);
        remaining();
        if(trialResponse===documentResponse && trialSelector===selector)return {otp,enrollment:flags.enrollment};
        try{
          // Trial checks stability and hit testing without clicking or entering a code.
          await otp.click({trial:true,timeout:Math.min(300,remaining())});
          trialResponse=documentResponse;
          trialSelector=selector;
          continue;
        }catch(error){if(error.name!=='TimeoutError')throw error;}
      }
      trialResponse=null;
      await sleep(Math.min(50,remaining()));
    }
  }catch(error){
    const observed=terminal || response;
    const url=new URL(terminal?terminal.url():page.url()),endpoint=diagnosticEndpoint(url.href);
    if(observed && terminalType(observed))failure=terminalType(observed);
    else if(endpoint===callback)failure='EARLY_CALLBACK';
    else if(error.name==='TimeoutError')failure=unrecognized?'UNKNOWN_PAGE':'TIMEOUT';
    let domObserved=Boolean(observed && sampledResponse===observed && sampledEndpoint===endpoint);
    if(!domObserved){
      flags={};
      // A terminal HTTP error may have an inspectable document. Never reuse flags from a preceding page.
      const budget=Math.floor(start+timeoutMs-performance.now());
      if(budget>0 && submitted===observed && submitted && [login,requiredAction].includes(endpoint) &&
         endpoint===diagnosticEndpoint(page.url())){
        try{
          const sample=await readForm(Math.min(200,budget));
          if(response===observed && diagnosticEndpoint(page.url())===endpoint){flags=sample;domObserved=true;}
        }catch{/* Keep the original failure and report that the DOM was unavailable. */}
      }
    }
    console.error('MFA_DIAGNOSTIC',JSON.stringify({caseName,pageType:failure,endpoint,httpStatus:observed?.status()??null,
      elapsedMs:Math.round(performance.now()-start),timeoutMs,domObserved,otpForm:flags.otpForm===true,otpVisible:flags.otpVisible===true,
      enrollment:flags.enrollment===true,loginError:flags.loginError===true,callbackCode:endpoint===callback && url.searchParams.has('code'),
      callbackError:endpoint===callback && url.searchParams.has('error')}));
    check(false,'MFA_'+failure);
  }finally{page.off('response',onResponse);}
}
async function authorize(page,name,s,{negative=false,silent=false,wrongOtp=false,missingOtp=false,wrongVerifier=false}={}){
  const state=random(),nonce=random(),verifier=random();
  const challenge=crypto.createHash('sha256').update(verifier).digest('base64url');
  const url=new URL(oidc+'/auth');
  url.search=new URLSearchParams({client_id:client,response_type:'code',redirect_uri:callback,scope:'openid',
    state,nonce,code_challenge_method:'S256',code_challenge:challenge,acr_values:'2',...(silent?{prompt:'none'}:{})});
  await page.goto(url.href);
  if(!silent){
    await page.locator('#username').fill(name);
    await page.locator('#password').fill(s.users[name].password);
    if(negative)return submitNegativeLogin(page,name);
    const {otp,enrollment}=await submitPasswordForMfa(page,name,{missingOtp,wrongOtp});
    const seedFile=path.join(base,'state','ldap-otp.hex');
    let key;
    if(enrollment){
      check(name==='ldap-active','UNEXPECTED_ENROLLMENT');
      const manual=page.locator('#mode-manual');
      if(await manual.isVisible())await manual.click();
      key=base32(await page.locator('#kc-totp-secret-key').innerText());
      // Preserve enrollment material in the ACL-protected lab even if the first token fails assurance.
      if(fs.existsSync(seedFile))check(fs.readFileSync(seedFile,'utf8')===key.toString('hex'),'ENROLLMENT_CHANGED');
      else fs.writeFileSync(seedFile,key.toString('hex'),{flag:'wx'});
      if(await page.locator('#userLabel').isVisible())await page.locator('#userLabel').fill('lab');
    }else key=name==='ldap-active'?Buffer.from(fs.readFileSync(seedFile,'utf8'),'hex'):Buffer.from(s.users[name].otp);
    // Avoid submitting at a period boundary or reusing a previous OTP in successive test modes.
    if(Date.now()%30000>27000)await sleep(3100);
    const valid=totp(key);
    if(missingOtp){
      await Promise.all([page.waitForNavigation(),otp.evaluate(input=>{input.value='';input.form.submit();})]);
    }else{
      await otp.fill(wrongOtp?String((Number(valid)+1)%1000000).padStart(6,'0'):valid);
      await page.locator('#kc-login, #kc-submit, input[type=submit], button[type=submit]').last().click();
    }
    if(wrongOtp||missingOtp){
      check(!page.url().startsWith(callback) && await otp.isVisible() &&
        await page.locator('#input-error-otp,#input-error,.pf-m-error,.alert-error').first().isVisible(),'INVALID_OTP_NOT_REJECTED');
      return;
    }
  }
  await page.waitForURL(u=>u.origin===new URL(callback).origin && u.pathname==='/callback',{timeout:15000});
  const params=new URL(page.url()).searchParams;
  check(params.get('state')===state && params.get('code') && !params.get('error'),'CODE_OR_STATE');
  const r=await form('token',{grant_type:'authorization_code',code:params.get('code'),redirect_uri:callback,
    code_verifier:wrongVerifier?random():verifier});
  if(wrongVerifier){
    check(r.status===400 && (await r.json()).error==='invalid_grant','PKCE_VERIFIER_NOT_REJECTED');
    return;
  }
  check(r.ok,'CODE_EXCHANGE');
  const tokens=await r.json(),j=await jose();
  const jwks=j.createRemoteJWKSet(new URL(oidc+'/certs'));
  const id=(await j.jwtVerify(tokens.id_token,jwks,{issuer,audience:client,algorithms:['RS256']})).payload;
  check(id.nonce===nonce,'OIDC_NONCE');
  tokens.claims=await verifyToken(tokens.access_token,j,jwks);
  check(id.sub===tokens.claims.sub && tokens.claims.preferred_username===name,'SUBJECT_CHANGED');
  return tokens;
}
async function verifyToken(token,j,jwks){
  const claims=(await j.jwtVerify(token,jwks,{issuer,audience:'employee-api',algorithms:['RS256'],
    requiredClaims:['acr','amr','sub','sid','iat','exp','azp']})).payload;
  check(claims.acr==='2' && Array.isArray(claims.amr) && ['pwd','otp'].every(v=>claims.amr.includes(v)) &&
    claims.azp===client && claims.exp>claims.iat && claims.exp-claims.iat<=300,'TOKEN_ASSURANCE');
  return claims;
}
async function callApi(tokens,route,status,reason){
  const response=await request(api+route,{headers:{Authorization:'Bearer '+tokens.access_token}});
  const body=await response.json();
  check(response.status===status && (!reason || body.code===reason),'API_EXPECTED_'+status);
  return body;
}
async function refresh(tokens){return form('token',{grant_type:'refresh_token',refresh_token:tokens.refresh_token});}
async function logout(tokens){check((await form('logout',{refresh_token:tokens.refresh_token})).ok,'LOGOUT');}
async function isolatedPage(browser){
  const ctx=await browser.newContext({serviceWorkers:'block'});
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===new URL(callback).origin && url.pathname==='/callback')
      return route.fulfill({status:200,contentType:'text/plain',body:'Lab callback'});
    if(url.origin===new URL(issuer).origin)return route.continue();
    return route.abort();
  });
  return ctx.newPage();
}
async function inspectDirectory(s){
  const adapter=backend('./keycloak-admin').keycloakAdmin({issuer,clientId:'lab-control',clientSecret:s.control});
  const provider=await adapter.directoryProvider(s.provider);
  check(provider.enabled && provider.editMode==='READ_ONLY' && provider.cachePolicy==='NO_CACHE' &&
    provider.connectionUrl==='ldaps://ldap:636' && provider.usersDn==='ou=people,dc=lab,dc=test','LAB_PROVIDER_DRIFT');
  // Use the lab service identity and fixed API paths; lookup can cause an import in this realm.
  const response=await request(oidc+'/token',{method:'POST',body:new URLSearchParams({grant_type:'client_credentials',
    client_id:'lab-control',client_secret:s.control})});
  check(response.ok,'LAB_SERVICE_AUTH');
  const auth=(await response.json()).access_token;
  async function get(path){
    const r=await request(new URL(issuer).origin+'/admin/realms/company-iam-federation-lab'+path,
      {headers:{Authorization:'Bearer '+auth}});
    check(r.ok,'LDAP_LOOKUP_FAILED');return r.json();
  }
  const find=name=>get('/users?exact=true&username='+name);
  async function checkGroups(){
    for(const [path,id] of Object.entries(s.groups)){
      const g=await get('/groups/'+id);
      check(g.id===id && g.path===path,'DIRECTORY_GROUP_CHANGED');
      const grants=await get('/groups/'+id+'/role-mappings');
      check(!grants.realmMappings?.length && !Object.keys(grants.clientMappings||{}).length,'UNEXPECTED_GROUP_GRANT');
    }
  }
  await checkGroups();
  try{check((await find('ldap-disabled')).length===0,'DISABLED_LOOKUP_VISIBLE');}
  finally{control('check-disabled');}
  const shadow=await find('ldap-shadow');
  check(shadow.length===1 && !shadow[0].federationLink && shadow[0].enabled===false,'LOCAL_USERNAME_COLLISION');
  try{check((await find('ldap-collision')).length===0,'DUPLICATE_EMAIL_IMPORTED');}
  finally{control('check-collisions');}
  const active=await find('ldap-active');
  check(active.length===1 && active[0].federationLink===s.provider && active[0].enabled===true,'ACTIVE_LOOKUP');
  const entry=await adapter.directoryUser(active[0].id,['/directory/employees','/directory/managers','/directory/auditors']);
  check(entry.entryUuid && entry.name==='ldap-active Lab' && entry.email==='ldap-active@lab.invalid' &&
    entry.sourceStatus==='active' && entry.team==='Lab Team' && entry.mfaRequired && !entry.directRoles.length &&
    entry.groups.length===1 && entry.groups[0].path==='/directory/employees' && !entry.groups[0].roles.length,'ATTRIBUTE_OR_GROUP_DRIFT');
  await checkGroups();
}
async function run(browser,s,mode){
  await verifyBackend(s);
  const disabled=await isolatedPage(browser);
  try{await authorize(disabled,'ldap-disabled',s,{negative:true});}
  finally{control('check-disabled');await disabled.context().close();}
  console.log('DISABLED_LOGIN_AND_IMPORT_PASS');
  await inspectDirectory(s);
  console.log('LDAP_LOOKUP_GROUPS_COLLISIONS_PASS');
  if(mode==='exercise'){
    const shadow=await isolatedPage(browser);
    try{await authorize(shadow,'ldap-shadow',s,{negative:true});}finally{await shadow.context().close();}
    for(const option of ['missingOtp','wrongOtp']){
      console.log('MFA_CASE',option);
      const weak=await isolatedPage(browser);
      try{await authorize(weak,'lab-employee',s,{[option]:true});}finally{await weak.context().close();}
    }
    console.log('MISSING_AND_INVALID_OTP_DENIED_AT_IAM');
    for(const u of s.staff){
      const started=Math.floor(Date.now()/1000);
      const page=await isolatedPage(browser),tokens=await authorize(page,u.username,s);
      check(tokens.claims.sub===u.id,'LOCAL_SUBJECT');
      const same=await authorize(page,u.username,s,{silent:true});
      check(same.claims.sid===tokens.claims.sid,'SSO_SESSION');
      if(u.role==='employee')await authorize(page,u.username,s,{silent:true,wrongVerifier:true});
      const r=await refresh(same);check(r.ok,'REFRESH');
      const renewed=await r.json(),j=await jose();
      const claims=await verifyToken(renewed.access_token,j,j.createRemoteJWKSet(new URL(oidc+'/certs')));
      check(claims.sub===u.id && claims.sid===tokens.claims.sid,'REFRESH_IDENTITY');
      const p=await callApi(renewed,'/api/profile',200);
      check(p.id===u.id && p.role===u.role,'API_PROFILE');
      await callApi(renewed,'/api/admin/users',u.role==='admin'?200:403);
      await callApi(renewed,'/api/security',['admin','auditor'].includes(u.role)?200:403);
      await callApi(renewed,'/api/team',['admin','manager'].includes(u.role)?200:403);
      if(u.role==='employee'){
        const other=s.staff.find(staff=>staff.role==='manager');
        const denial=await callApi(renewed,'/api/attendance?userId='+other.id,403,'NOT_OWNER');
        control('audit-evidence',denial.requestId);
        control('login-evidence',u.id+','+started);
      }
      await logout(renewed);
      await callApi(renewed,'/api/profile',401,'SSO_SESSION_ENDED');
      const ended=await refresh(renewed);
      check(ended.status===400 && (await ended.json()).error==='invalid_grant','LOGOUT_REFRESH_NOT_REJECTED');
      await page.context().close();
      console.log('ROLE_SSO_REFRESH_LOGOUT_PASS',u.role);
    }
  }
  const useLdap=['session-change','ldap-fault','exercise'].includes(mode);
  const page=await isolatedPage(browser),name=useLdap?'ldap-active':'lab-employee';
  const tokens=await authorize(page,name,s);
  if(useLdap){
    check(!tokens.claims.realm_access?.roles?.some(r=>['admin','auditor','employee','manager'].includes(r)),'LDAP_ELEVATION');
    await callApi(tokens,'/api/profile',403,'UNREGISTERED');
  }
  if(mode==='expiry'){
    await sleep((tokens.claims.exp-Math.floor(Date.now()/1000)+2)*1000);
    await callApi(tokens,'/api/profile',401,'INVALID_TOKEN');
    // Realm SSO maximum 900 s; allow the Keycloak idle-time grace window.
    await sleep(Math.max(0,(tokens.claims.iat+1025-Math.floor(Date.now()/1000))*1000));
    const ended=await refresh(tokens);
    check(ended.status===400 && (await ended.json()).error==='invalid_grant','EXPIRED_SESSION_REFRESHED');
  }else if(mode==='session-change' || mode==='ldap-fault'){
    const change=mode==='session-change';
    const adapter=backend('./keycloak-admin').keycloakAdmin({issuer,clientId:'lab-control',clientSecret:s.control});
    const read=()=>adapter.directoryUser(tokens.claims.sub,['/directory/employees']);
    check((await read()).sourceStatus==='active','LDAP_FAULT_BASELINE');
    control(change?'disable-fixture':'pause-ldap');
    try{
      const started=Date.now();
      let visible;
      try{visible=await read();}catch(e){
        check([400,404,500,503,504].includes(e.status)||e.name==='TimeoutError','LDAP_FAILURE_INCONCLUSIVE');
      }
      const stale=visible?.enabled && visible.sourceStatus==='active';
      console.log('SOURCE_LOOKUP_MS',Date.now()-started);
      const response=await refresh(tokens);
      const result=await response.json();
      check(!response.ok && !result.access_token && !result.refresh_token,'IAM_REFRESH_ISSUED_AFTER_SOURCE_CHANGE');
      check((response.status===400 && result.error==='invalid_grant') ||
        (!change && response.status===503 && ['temporarily_unavailable','server_error'].includes(result.error)),
        'INCONCLUSIVE_REFRESH');
      const q=new URL(oidc+'/auth'),state=random();
      q.search=new URLSearchParams({client_id:client,response_type:'code',scope:'openid',redirect_uri:callback,
        code_challenge:crypto.createHash('sha256').update(random()).digest('base64url'),code_challenge_method:'S256',state,prompt:'none'});
      await page.goto(q.href);
      const p=new URL(page.url());
      check(p.origin===new URL(callback).origin && p.searchParams.get('state')===state &&
        p.searchParams.has('error') && !p.searchParams.has('code'),'SSO_NOT_DENIED');
      check(!stale,'STALE_ACTIVE_LDAP_IDENTITY');
    }finally{control(change?'restore-fixture':'unpause-ldap');}
  }else if(mode==='audit-fault'){
    const db=new DatabaseSync(path.join(base,'state','attendance.sqlite'));
    try{
      check(db.prepare('SELECT instance FROM lab_identity').get().instance===s.instance,'LAB_DB_IDENTITY');
      db.exec("CREATE TRIGGER lab_reject_event BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT,'lab audit fault'); END");
      try{await callApi(tokens,'/api/profile',503,'AUDIT_UNAVAILABLE');}
      finally{db.exec('DROP TRIGGER lab_reject_event');}
    }finally{db.close();}
    control('pause-audit-service');
    let denial;
    try{
      denial=await callApi(tokens,'/api/admin/users',403);
      const db=new DatabaseSync(path.join(base,'state','attendance.sqlite'),{readOnly:true});
      try{check(db.prepare("SELECT 1 FROM audit_outbox WHERE delivered_at IS NULL AND json_extract(payload,'$.request_id')=?").get(denial.requestId),'OUTBOX_NOT_RETAINED');}
      finally{db.close();}
      const response=await request(api+'/api/profile',{headers:{Authorization:'Bearer '+tokens.access_token}});
      console.log(response.status===503?'CENTRAL_OUTAGE_DENY':'CENTRAL_OUTAGE_API_CONTINUES_WITH_LOCAL_AUDIT');
      check(response.status===503,'CENTRAL_OUTAGE_NOT_FAIL_CLOSED');
    }finally{control('unpause-audit-service');if(denial)control('audit-evidence',denial.requestId);}
  }
  await page.context().close();
}
async function main(){
  const mode=process.argv[2];check(['exercise','expiry','session-change','ldap-fault','audit-fault'].includes(mode),'LAB_MODE');
  const {chromium}=require(path.join(root,'.tools/playwright/driver/package'));
  const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
  try{await run(browser,credentials(),mode);}finally{await browser.close();}
}
if(require.main===module)main().catch(e=>{
  const blocked=!e.labCode || e.labCode.startsWith('CONTROL_') || e.labCode==='LAB_BACKEND_IDENTITY';
  console.error(blocked?'BLOCKED':'FAIL',e.labCode||e.name);
  process.exitCode=blocked?2:1;
});
module.exports={totp,base32,verifyToken,submitNegativeLogin,submitPasswordForMfa};

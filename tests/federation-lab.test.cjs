const {test}=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {runInNewContext}=require('node:vm');
const {base32,totp,verifyToken,submitNegativeLogin,submitPasswordForMfa}=require('../deploy/federation-lab/lab-exercise.cjs');
const {jose,issuer,proof,callback}=require('../deploy/federation-lab/common.cjs');
test('TOTP matches the RFC 6238 SHA1 vector truncated to six digits',()=>{
  const key=base32('GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ');
  assert.equal(totp(key,59000),'287082');
  assert.throws(()=>base32('invalid*'));
});
test('lab backend challenge is bound to both the instance credential and the nonce',()=>{
  const a={proofKey:'a'},b={proofKey:'b'};
  assert.notEqual(proof(a,'x'),proof(b,'x'));
  assert.notEqual(proof(a,'x'),proof(a,'y'));
});
test('lab verifier rejects wrong signing key, weak assurance and incorrect token lifetime',async()=>{
  const j=await jose(),keys=await j.generateKeyPair('RS256'),foreign=await j.generateKeyPair('RS256');
  const now=Math.floor(Date.now()/1000);
  async function token(overrides={}){
    return new j.SignJWT({iss:issuer,sub:'user',sid:'session',aud:'employee-api',azp:'employee-portal',
      iat:now,exp:now+300,acr:'2',amr:['pwd','otp'],...overrides}).setProtectedHeader({alg:'RS256'}).sign(keys.privateKey);
  }
  assert.equal((await verifyToken(await token(),j,keys.publicKey)).sub,'user');
  for(const override of [{iss:'other'},{aud:'other'},{exp:now-1},{exp:now+400},{acr:'1'},{amr:['pwd']}]){
    await assert.rejects(verifyToken(await token(override),j,keys.publicKey));
  }
  await assert.rejects(verifyToken(await token(),j,foreign.publicKey));
});

const login=issuer+'/login-actions/authenticate';
const denial='Invalid username or password.';
function element(innerText='',visible=true){
  return {innerText,getClientRects:()=>visible?[{}]:[],checkVisibility:()=>visible};
}
function loginDocument({errors={'#input-error-username':element(denial)},markers=[],method='post',action=login,
                        hasForm=true,missingField=''}={}){
  const fields=new Map(['#username','#password','#kc-login'].filter(s=>s!==missingField).map(s=>[s,element()]));
  const form={method,action,hasAttribute:name=>name==='action' && Boolean(action),querySelector:s=>fields.get(s)};
  return {
    querySelector(selector){
      if(selector==='form#kc-form-login')return hasForm?form:null;
      return selector.split(',').some(s=>markers.includes(s))?element():null;
    },
    querySelectorAll:selector=>selector.split(',').map(s=>errors[s]).filter(Boolean)
  };
}

// Run the actual Playwright polling predicate against successive, isolated document states.
function loginPage({url=login+'?execution=test',documentUrl,status=200,documents=[loginDocument()],response=true,
                    requests=[{method:'POST',url}],firstNavigation='newDocument',
                    navigationTimeout=false,afterNavigation=()=>{},afterPolling=()=>{}}={}){
  const page=new EventEmitter(),frame={url:()=>page.url()};
  page.mainFrame=()=>frame;
  page.url=()=>url;
  page.timeouts=[];
  page.polls=0;
  const cdp=new EventEmitter();
  cdp.send=async command=>{
    if(command==='Page.enable' || command==='Page.getLayoutMetrics')return {};
    assert.equal(command,'Page.getFrameTree');
    return {frameTree:{frame:{id:'root'}}};
  };
  cdp.detach=async()=>{page.detached=true;cdp.removeAllListeners();};
  page.cdp=cdp;
  page.navigate=(kind,target)=>{
    page.url=()=>target;
    if(kind==='newDocument')cdp.emit('Page.frameNavigated',{frame:{id:'root',url:target}});
    else cdp.emit('Page.navigatedWithinDocument',{frameId:'root',url:target});
    page.emit('framenavigated',frame);
  };
  page.context=()=>({newCDPSession:async target=>{assert.equal(target,page);return cdp;}});
  let displayed=documents[0];
  function evaluate(fn,arg){
    return runInNewContext('('+fn.toString()+')(arg)',{arg,document:displayed,location:new URL(documentUrl || page.url()),URL});
  }
  page.evaluate=async(fn,arg)=>evaluate(fn,arg);
  let finish;
  const timeout=()=>Object.assign(new Error('simulated timeout'),{name:'TimeoutError'});
  page.waitForNavigation=({waitUntil,timeout:ms})=>{
    assert.equal(waitUntil,'domcontentloaded');
    page.timeouts.push(ms);
    return new Promise((resolve,reject)=>{
      finish=()=>{
        if(navigationTimeout)return reject(timeout());
        page.navigate(firstNavigation,url);
        afterNavigation(page);
        const request=requests.reduce((previous,item)=>({
          url:()=>item.url,method:()=>item.method,redirectedFrom:()=>previous
        }),null);
        resolve(response?{url:()=>url,status:()=>status,request:()=>request}:null);
      };
    });
  };
  page.locator=selector=>({click:async options=>{
    assert.equal(selector,'#kc-login');
    page.timeouts.push(options.timeout);
    assert.equal(typeof finish,'function','wait for the submitted document before clicking');
    finish();
  }});
  page.waitForFunction=async(predicate,expected,{timeout:ms})=>{
    page.timeouts.push(ms);
    for(const document of documents){
      if(page.polls++)await new Promise(resolve=>setImmediate(resolve));
      displayed=document;
      const value=evaluate(predicate,expected);
      if(value){
        afterPolling(page);
        afterPolling=()=>{};
        return {jsonValue:async()=>value};
      }
    }
    throw timeout();
  };
  return page;
}

async function verifyLoginCase(options,expectedError){
  const page=loginPage(options);
  if(expectedError)await assert.rejects(submitNegativeLogin(page,'ldap-disabled'),{labCode:expectedError});
  else await submitNegativeLogin(page,'ldap-disabled');
  assert.equal(page.listenerCount('framenavigated'),0);
  assert.equal(page.detached,true);
  assert.ok(page.timeouts.every(ms=>ms>0 && ms<=10000));
  return page;
}

for(const [label,selector,message,status] of [
  ['inline username','#input-error-username',denial,200],
  ['inline password','#input-error-password','Invalid username.',401],
  ['legacy inline','#input-error',denial,200],
  ['explicit disabled account','.kc-feedback-text','Account is disabled, contact your administrator.',403]
]){
  test('negative login accepts visible '+label+' on the returned credential form',async()=>{
    await verifyLoginCase({status,documents:[loginDocument({errors:{[selector]:element(message)}})]});
  });
}
test('negative login waits for delayed inline rejection despite a preceding hidden message',async()=>{
  const hidden=element(denial,false);
  const page=await verifyLoginCase({documents:[
    loginDocument({errors:{}}),loginDocument({errors:{'#input-error-username':hidden}}),
    loginDocument({errors:{'#input-error-username':hidden,'#input-error-password':element(denial)}})
  ]});
  assert.equal(page.polls,3);
});
for(const [label,options,code] of [
  ['OTP alongside a credential error',{documents:[loginDocument({markers:['#otp']})]},'OTP'],
  ['TOTP enrollment alongside a credential error',{documents:[loginDocument({markers:['#totpSecret','#totp']})]},'ENROLLMENT'],
  ['required action page',{url:issuer+'/login-actions/required-action'},'UNEXPECTED_PAGE'],
  ['successful callback',{url:callback+'?code=test'},'CALLBACK'],
  ['error callback',{url:callback+'?error=access_denied'},'CALLBACK_ERROR'],
  ['empty callback',{url:callback},'CALLBACK'],
  ['HTTP 500 with explicit-looking rejection',{status:500},'HTTP_ERROR'],
  ['wrong realm',{url:login.replace('company-iam-federation-lab','elsewhere')},'UNEXPECTED_PAGE'],
  ['wrong origin',{url:login.replace(':28080',':18080')},'UNEXPECTED_PAGE'],
  ['wrong form destination',{documents:[loginDocument({action:callback})]},'UNEXPECTED_PAGE'],
  ['missing document response',{response:false},'NO_RESPONSE'],
  ['timeout on submission',{navigationTimeout:true},'TIMEOUT'],
  ['page without a form',{documents:[loginDocument({hasForm:false})]},'TIMEOUT'],
  ['missing credential field',{documents:[loginDocument({missingField:'#password'})]},'TIMEOUT'],
  ['non-POST form',{documents:[loginDocument({method:'get'})]},'TIMEOUT'],
  ['form with no action',{documents:[loginDocument({action:''})]},'TIMEOUT'],
  ['page without a rejection',{documents:[loginDocument({errors:{}})]},'TIMEOUT'],
  ['invisible rejection',{documents:[loginDocument({errors:{'#input-error-username':element(denial,false)}})]},'TIMEOUT'],
  ['unrelated error',{documents:[loginDocument({errors:{'.alert-error':element('Session expired. Please sign in again.')}})]},'TIMEOUT'],
  ['second navigation to the same URL',{afterPolling:p=>p.emit('framenavigated',p.mainFrame())},'UNEXPECTED_PAGE']
]){
  test('negative login rejects '+label,async()=>{await verifyLoginCase(options,'NEGATIVE_LOGIN_'+code);});
}
test('navigation and delayed rejection share one ten-second budget',async t=>{
  let now=100;
  t.mock.method(performance,'now',()=>now);
  const page=await verifyLoginCase({afterNavigation:()=>{now+=9000;},afterPolling:()=>{now+=1001;}},'NEGATIVE_LOGIN_TIMEOUT');
  assert.deepEqual(page.timeouts,[10000,10000,1000]);
});

// Only synthetic canaries. Capture exactly what the operator would see on stderr.
const canary='PRIVATE_FIXTURE_7';
async function failureRecord(t,page,name='ldap-disabled'){
  const output=t.mock.method(console,'error',()=>{});
  await assert.rejects(submitNegativeLogin(page,name),{labCode:'NEGATIVE_LOGIN_UNEXPECTED_PAGE'});
  assert.equal(output.mock.callCount(),1);
  const [prefix,line]=output.mock.calls[0].arguments;
  assert.equal(prefix,'NEGATIVE_LOGIN_DIAGNOSTIC');
  assert.doesNotMatch(line,/[?#<>\r\n]|PRIVATE_FIXTURE_7/);
  return JSON.parse(line);
}
test('unexpected response logs only approved fields, endpoints and the fixture case',async t=>{
  const secretUrl='https://'+canary+'.invalid/private/'+canary+'?code='+canary;
  const action=login.replace('127.0.0.1','user:'+canary+'@127.0.0.1')+'?session_code='+canary+'#'+canary;
  const document=loginDocument({action,errors:{'#input-error-username':element('<b>'+canary+'</b>')},markers:['#otp','#totpSecret']});
  const record=await failureRecord(t,loginPage({url:secretUrl,status:403,documents:[document]}),'ldap-shadow');
  assert.deepEqual(record,{caseName:'ldap-shadow',checks:['RESPONSE_ENDPOINT'],responseUrl:'OTHER',currentUrl:'OTHER',
    httpStatus:403,navigations:1,navigationCounts:{newDocument:1,sameDocument:0},pageType:'OTHER',
    dom:{documentUrl:'OTHER',formActionUrl:login,hasLoginForm:true,hasErrorElement:true,denial:false,otp:true,enrollment:true,callback:false}});
});
test('unexpected document location is distinguishable from the response endpoint',async t=>{
  const page=loginPage({documentUrl:callback+'?code='+canary,documents:[loginDocument({hasForm:false,errors:{}})]});
  const record=await failureRecord(t,page);
  assert.deepEqual(record.checks,['DOCUMENT_ENDPOINT']);
  assert.equal(record.responseUrl,login);
  assert.equal(record.dom.documentUrl,callback);
  assert.equal(record.dom.formActionUrl,null);
  assert.equal(record.dom.callback,true);
  assert.equal(record.pageType,'CALLBACK');
});
test('unexpected form action is independently identifiable and cannot disclose private path segments',async t=>{
  const page=loginPage({documents:[loginDocument({action:issuer+'/login-actions/'+canary})]});
  const record=await failureRecord(t,page,canary);
  assert.deepEqual(record.checks,['FORM_ACTION_ENDPOINT']);
  assert.equal(record.dom.formActionUrl,'OTHER');
  assert.equal(record.caseName,'OTHER');
  assert.equal(record.dom.denial,true);
});
test('a query change without observed history navigation cannot pass',async t=>{
  const page=loginPage({afterPolling:p=>{p.url=()=>login+'?code='+canary;}});
  const record=await failureRecord(t,page);
  assert.deepEqual(record.checks,['FINAL_URL']);
  assert.equal(record.currentUrl,record.responseUrl);
  assert.equal(record.caseName,'ldap-disabled');
  assert.equal(record.dom.denial,true);
  assert.equal(record.pageType,'LOGIN_FORM');
});
for(const updates of [1,3]){
  test('one POST document followed by '+updates+' in-document history updates passes on visible denial',async()=>{
    const page=await verifyLoginCase({afterPolling:p=>{
      p.cdp.emit('Page.frameNavigated',{frame:{id:'child',parentId:'root'}});
      p.cdp.emit('Page.navigatedWithinDocument',{frameId:'child'});
      for(let i=0;i<updates;i++)p.navigate('sameDocument',login+'?revision='+i);
    }});
    assert.equal(page.polls,2,'verify the form after the last history update');
  });
}
for(const destination of [login+'?execution=test',login+'?execution=second']){
  test('a second document is rejected even at the login endpoint '+destination.slice(login.length),async t=>{
    const page=loginPage({afterPolling:p=>p.navigate('newDocument',destination)});
    const record=await failureRecord(t,page);
    assert.ok(record.checks.includes('NEW_DOCUMENT_COUNT'));
    assert.equal(record.navigations,2);
    assert.deepEqual(record.navigationCounts,{newDocument:2,sameDocument:0});
  });
}
test('debugger and DOM read failures preserve the original error and redact exception messages',async t=>{
  const page=loginPage({url:issuer+'/login-actions/restart'});
  page.cdp.send=async()=>{throw Error(canary);};
  page.evaluate=()=>{throw Error(canary);};
  const record=await failureRecord(t,page);
  assert.deepEqual(record.checks,['RESPONSE_ENDPOINT']);
  assert.equal(record.navigationCounts,null);
  assert.equal(record.dom,null);
  assert.equal(record.pageType,'UNAVAILABLE');
  assert.equal(page.detached,true);
});
test('a visible denial requires conclusive document counts even if the URL stayed identical',async t=>{
  const page=loginPage();
  page.context=()=>{throw Error(canary);};
  const record=await failureRecord(t,page,'ldap-shadow');
  assert.deepEqual(record.checks,['NAVIGATION_UNVERIFIED']);
  assert.equal(record.navigationCounts,null);
});
test('the log boundary discards extra properties and raw values from diagnostic DOM data',async t=>{
  const page=loginPage({url:issuer+'/login-actions/required-action'});
  page.evaluate=async()=>({cookie:canary,html:'<p>'+canary+'</p>',otp:canary,denial:canary,
    documentUrl:login+'?code='+canary,formActionUrl:'https://'+canary+'.invalid/'});
  const record=await failureRecord(t,page);
  assert.equal(record.dom.documentUrl,login);
  assert.equal(record.dom.formActionUrl,'OTHER');
  assert.equal(record.dom.otp,false);
  assert.equal(record.dom.denial,false);
  assert.ok(!Object.hasOwn(record.dom,'cookie') && !Object.hasOwn(record.dom,'html'));
});
test('an unmatched navigation event remains unclassified',async t=>{
  const page=loginPage({afterPolling:p=>p.emit('framenavigated',p.mainFrame())});
  const record=await failureRecord(t,page);
  assert.deepEqual(record.checks,['NAVIGATION_UNVERIFIED']);
  assert.equal(record.navigations,2);
  assert.equal(record.navigationCounts,null);
});
for(const [marker,pageType] of [['#otp','OTP'],['#kc-totp-settings','ENROLLMENT']]){
  test('a final URL failure retains the '+pageType+' evidence',async t=>{
    const page=loginPage({documents:[loginDocument({markers:[marker]})],afterPolling:p=>{p.url=()=>login+'?execution=changed';}});
    const record=await failureRecord(t,page);
    assert.deepEqual(record.checks,['FINAL_URL']);
    assert.equal(record.pageType,pageType);
  });
}
for(const [label,target] of [
  ['other origin',login.replace(':28080',':18080')],
  ['other realm',login.replace('company-iam-federation-lab','other')],
  ['different path',issuer+'/login-actions/restart'],
  ['fragment',login+'#unexpected'],
  ['OIDC callback',callback+'?code='+canary]
]){
  test('history visiting '+label+' fails even after returning to the login URL',async t=>{
    const page=loginPage({afterNavigation:p=>{
      p.navigate('sameDocument',target);
      p.navigate('sameDocument',login+'?execution=test');
    }});
    const record=await failureRecord(t,page);
    assert.deepEqual(record.checks,['NAVIGATION_ENDPOINT']);
    assert.deepEqual(record.navigationCounts,{newDocument:1,sameDocument:2});
  });
}
test('history alone cannot substitute for a submitted document',async t=>{
  const record=await failureRecord(t,loginPage({firstNavigation:'sameDocument'}));
  assert.deepEqual(record.checks,['NEW_DOCUMENT_COUNT']);
  assert.deepEqual(record.navigationCounts,{newDocument:0,sameDocument:1});
});
test('a GET login form is not evidence of the password POST',async t=>{
  const record=await failureRecord(t,loginPage({requests:[{method:'GET',url:login}]}));
  assert.deepEqual(record.checks,['LOGIN_POST']);
});
test('a response redirected from the login POST may stay on the exact login endpoint',async()=>{
  await verifyLoginCase({requests:[{method:'POST',url:login+'?before'},{method:'GET',url:login+'?execution=test'}]});
});
test('a redirect chain leaving the login endpoint is rejected',async t=>{
  const record=await failureRecord(t,loginPage({requests:[
    {method:'POST',url:login},{method:'GET',url:issuer+'/login-actions/required-action'},{method:'GET',url:login}
  ]}));
  assert.deepEqual(record.checks,['LOGIN_POST']);
});
test('an earlier denial cannot hide an OTP challenge after a history update',async()=>{
  const documents=[loginDocument()];
  await verifyLoginCase({documents,afterPolling:p=>{
    documents[0]=loginDocument({markers:['#otp']});
    p.navigate('sameDocument',login+'?revision=2');
  }},'NEGATIVE_LOGIN_OTP');
});

const setupEndpoint=issuer+'/login-actions/required-action';
function mfaDocument({challenge=false,enrollment=false,loginError=false,field=true,visible=true,
                      readOnly=false,disabled=false,method='post',action=enrollment?setupEndpoint:login}={}){
  const form={method,action,getAttribute:key=>key==='action'?action:null};
  const input={...element('',visible),form,type:'text',readOnly,matches:()=>disabled};
  form.querySelectorAll=selector=>field && selector===(enrollment?'input#totp[name="totp"]':'input#otp[name="otp"]')?[input]:[];
  return {
    querySelector(selector){
      if(selector==='form#kc-otp-login-form')return challenge?form:null;
      if(selector==='form#kc-totp-settings-form')return enrollment?form:null;
      return null;
    },
    querySelectorAll:()=>loginError?[{...element(),textContent:canary}]:[]
  };
}

// Simulate main-frame submission and run the shipped DOM probe in a fresh browser-like JS context.
function mfaPage({url=login+'?session_code='+canary,status=200,screens=[mfaDocument({challenge:true})],
                  method='POST',navTimeout=false,onClick=()=>{},onSample=()=>{},onTrial=()=>{}}={}){
  const page=new EventEmitter(),main={};
  let currentUrl=issuer+'/protocol/openid-connect/auth',finish;
  page.mainFrame=()=>main;
  page.url=()=>currentUrl;
  page.samples=0;page.trials=0;page.timeouts=[];
  const expired=()=>Object.assign(Error(canary),{name:'TimeoutError'});
  page.respond=(target,code,frame=main,navigation=true)=>{
    const request={isNavigationRequest:()=>navigation,frame:()=>frame,method:()=>method,url:()=>login,redirectedFrom:()=>null};
    const r={url:()=>target,status:()=>code,request:()=>request};
    if(frame===main && navigation)currentUrl=target;
    page.emit('response',r);
    return r;
  };
  page.waitForNavigation=({waitUntil,timeout})=>{
    assert.equal(waitUntil,'domcontentloaded');
    page.timeouts.push(timeout);
    return new Promise((resolve,reject)=>{finish=r=>navTimeout?reject(expired()):resolve(r);});
  };
  page.locator=selector=>({
    selector,
    async click(options){
      page.timeouts.push(options.timeout);
      if(selector==='#kc-login'){
        assert.equal(typeof finish,'function');
        assert.equal(page.listenerCount('response'),1);
        onClick();
        finish(navTimeout?null:page.respond(url,status));
      }else{
        assert.equal(options.trial,true);
        page.trials++;
        onTrial(page,expired);
      }
    },
    async evaluate(probe,arg,{timeout}){
      assert.equal(selector,'html');
      page.timeouts.push(timeout);
      const root=screens[Math.min(page.samples++,screens.length-1)];
      const snapshot=runInNewContext('('+probe.toString()+')(root,arg)',{root,arg,location:new URL(currentUrl),URL});
      onSample(page);
      return snapshot;
    }
  });
  return page;
}

async function mfaFailure(t,page,type,options={missingOtp:true}){
  const log=t.mock.method(console,'error',()=>{});
  await assert.rejects(submitPasswordForMfa(page,'lab-employee',options),{labCode:'MFA_'+type});
  assert.equal(page.listenerCount('response'),0);
  assert.equal(log.mock.callCount(),1);
  const [prefix,line]=log.mock.calls[0].arguments;
  assert.equal(prefix,'MFA_DIAGNOSTIC');
  assert.doesNotMatch(line,/[?#<>\r\n]|PRIVATE_FIXTURE_7/);
  const record=JSON.parse(line);
  assert.deepEqual(Object.keys(record).sort(),['caseName','pageType','endpoint','httpStatus','elapsedMs','timeoutMs','domObserved',
    'otpForm','otpVisible','enrollment','loginError','callbackCode','callbackError'].sort());
  assert.equal(record.caseName,options.missingOtp?'missingOtp':'wrongOtp');
  assert.equal(record.pageType,type);
  assert.equal(record.timeoutMs,10000);
  assert.ok(record.elapsedMs>=0);
  for(const key of ['otpForm','otpVisible','enrollment','loginError','callbackCode','callbackError'])assert.equal(typeof record[key],'boolean');
  assert.ok(page.timeouts.every(ms=>ms>0 && ms<=10000));
  return record;
}
test('MFA waits through an empty post-password document and a disabled field until the real OTP is actionable',async()=>{
  const page=mfaPage({screens:[mfaDocument(),mfaDocument({challenge:true,disabled:true}),mfaDocument({challenge:true})]});
  const result=await submitPasswordForMfa(page,'lab-employee',{missingOtp:true});
  assert.equal(result.otp.selector,'form#kc-otp-login-form input#otp[name="otp"]');
  assert.equal(result.enrollment,false);
  assert.equal(page.samples,4);
  assert.equal(page.trials,1);
  assert.equal(page.listenerCount('response'),0);
});
test('MFA waits out an intercepted OTP field before proceeding',async()=>{
  const page=mfaPage({onTrial:(p,expired)=>{if(p.trials===1)throw expired();}});
  await submitPasswordForMfa(page,'lab-employee',{wrongOtp:true});
  assert.equal(page.trials,2);
});
test('the existing ldap-active enrollment path requires its own actionable setup form',async()=>{
  const page=mfaPage({url:setupEndpoint,screens:[mfaDocument({enrollment:true})]});
  const result=await submitPasswordForMfa(page,'ldap-active');
  assert.equal(result.enrollment,true);
  assert.equal(result.otp.selector,'form#kc-totp-settings-form input#totp[name="totp"]');
  assert.equal(page.trials,1);
});
for(const [label,settings,type,expected] of [
  ['unexpected enrollment',{url:setupEndpoint,screens:[mfaDocument({enrollment:true})]},'UNEXPECTED_ENROLLMENT',{enrollment:true}],
  ['credential rejection',{status:401,screens:[mfaDocument({loginError:true})]},'LOGIN_ERROR',{loginError:true,httpStatus:401}],
  ['login error alongside OTP',{screens:[mfaDocument({challenge:true,loginError:true})]},'LOGIN_ERROR',{loginError:true,otpVisible:true}],
  ['callback with code',{url:callback+'?code='+canary},'EARLY_CALLBACK',{endpoint:callback,callbackCode:true}],
  ['callback with error',{url:callback+'?error='+canary},'EARLY_CALLBACK',{endpoint:callback,callbackError:true}],
  ['bare callback',{url:callback},'EARLY_CALLBACK',{callbackCode:false,callbackError:false}],
  ['OTP-looking HTTP 500',{status:500},'HTTP_5XX',{httpStatus:500,otpForm:true,domObserved:true}],
  ['foreign origin',{url:'https://'+canary+'.invalid/login'},'UNKNOWN_PAGE',{endpoint:'OTHER'}],
  ['wrong realm',{url:login.replace('company-iam-federation-lab',canary)},'UNKNOWN_PAGE',{endpoint:'OTHER'}],
  ['other action',{url:issuer+'/login-actions/restart'},'UNKNOWN_PAGE',{endpoint:issuer+'/login-actions/restart'}],
  ['missing document response',{navTimeout:true},'TIMEOUT',{httpStatus:null,domObserved:false}],
  ['unrelated GET document',{method:'GET'},'UNKNOWN_PAGE',{otpForm:true}]
]){
  test('MFA rejects '+label+' with a redacted diagnostic',async t=>{
    const page=mfaPage(settings);
    const record=await mfaFailure(t,page,type,{wrongOtp:true});
    for(const [key,value] of Object.entries(expected))assert.equal(record[key],value);
    assert.equal(page.trials,0);
  });
}
for(const [label,options,expected] of [
  ['unrecognized document',{},'UNKNOWN_PAGE'],
  ['foreign form action',{challenge:true,action:'https://'+canary+'.invalid'},'UNKNOWN_PAGE'],
  ['GET challenge form',{challenge:true,method:'get'},'UNKNOWN_PAGE'],
  ['hidden OTP',{challenge:true,visible:false},'TIMEOUT'],
  ['read-only OTP',{challenge:true,readOnly:true},'TIMEOUT']
]){
  test('MFA deadline rejects '+label,async t=>{
    let now=0;
    t.mock.method(performance,'now',()=>now);
    const page=mfaPage({screens:[mfaDocument(options)],onClick:()=>{now=9000;},onSample:()=>{now=10000;}});
    const record=await mfaFailure(t,page,expected);
    assert.deepEqual(page.timeouts,[10000,10000,1000]);
    assert.equal(record.elapsedMs,10000);
    assert.equal(page.trials,0);
  });
}
test('MFA ignores subresources and child-frame errors when correlating the challenge response',async()=>{
  const page=mfaPage({onTrial:p=>{
    p.respond(callback+'?code='+canary,200,{});
    p.respond(login,500,p.mainFrame(),false);
  }});
  await submitPasswordForMfa(page,'lab-employee',{wrongOtp:true});
  assert.equal(page.trials,1);
});
test('MFA detects a main-frame callback arriving during the OTP trial',async t=>{
  const page=mfaPage({onTrial:p=>p.respond(callback+'?code='+canary,200)});
  const record=await mfaFailure(t,page,'EARLY_CALLBACK');
  assert.equal(record.callbackCode,true);
  assert.equal(record.otpForm,false);
  assert.equal(record.domObserved,false);
});

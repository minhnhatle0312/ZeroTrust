const fs=require('node:fs'),path=require('node:path');
const {chrome}=require('./capture_week8.cjs');
(async()=>{const browser=await chrome();try{
 const page=await browser.newPage({viewport:{width:1366,height:900}});
 await page.goto('http://localhost:15175/');
 for(let i=0;i<30;i++){if(await page.evaluate('!!document.querySelector("input[type=password]")'))break;await new Promise(r=>setTimeout(r,500));}
 const ok=await page.evaluate('!!document.querySelector("input[type=password]")');
 if(!ok)throw Error('LOGIN_FORM_NOT_READY');
 await page.screenshot({path:path.join(__dirname,'final_assets/login-live.png')});
 console.log('LIVE_LOGIN_CAPTURED; NO_CREDENTIALS_ENTERED');
}finally{await browser.close();}})().catch(()=>{console.error('LIVE_CAPTURE_FAILED');process.exitCode=1;});

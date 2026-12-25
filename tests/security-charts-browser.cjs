// Isolated React rendering with no server, user profile or IAM connection.
const assert = require('node:assert/strict')
const path = require('node:path')
const {build} = require('../web-unified/node_modules/esbuild')
const {chromium} = require(process.env.PLAYWRIGHT_DRIVER_PATH || 'playwright')
async function run(){
 const {dependencyAliases} = await import('../web-unified/dependencies.mjs')
 const bundle = await build({stdin:{loader:'jsx',resolveDir:path.resolve('web-unified'),contents:`
  import React from 'react'
  import {createRoot} from 'react-dom/client'
  import Charts from './src/SecurityCharts.jsx'
  const root=createRoot(document.querySelector('main'))
  const events=Array.from({length:50},(_,i)=>({decision:i%5===0||i===49?'DENY':'ALLOW'}))
  const alerts=Array.from({length:17},(_,i)=>({severity:i<1?'critical':i<5?'high':i<13?'medium':'low'}))
  window.draw=empty=>root.render(<Charts events={empty?[]:events} alerts={empty?[]:alerts} navigate={value=>window.last=value}/>)
  draw(false)`},bundle:true,alias:dependencyAliases,write:false,outdir:'out',define:{'process.env.NODE_ENV':'"production"'}})
 const browser=await chromium.launch({channel:'chrome',headless:true,chromiumSandbox:true})
 try {
  const page=await browser.newPage({viewport:{width:980,height:460}})
  await page.setContent('<style>body{background:#f2f6fa;color:#173454;font:16px Arial;margin:24px}.ui-panel{border:1px solid #d1e0e8;border-radius:18px}.ui-link-button{background:none;border:0;padding:0;font:600 15px Arial;color:#126b63}</style><main></main>')
  for(const f of bundle.outputFiles)if(f.path.endsWith('.css'))await page.addStyleTag({content:f.text});else await page.addScriptTag({content:f.text})
  await page.getByText('22%',{exact:false}).waitFor()
  if(process.env.CHART_SCREENSHOT)await page.screenshot({path:process.env.CHART_SCREENSHOT})
  await page.selectOption('select','20')
  await page.getByText('20%',{exact:false}).waitFor()
  await page.setViewportSize({width:360,height:800})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  for(const [i,value] of ['events','alerts'].entries()){
   await page.locator('button').nth(i).press('Enter')
   assert.equal(await page.evaluate(()=>window.last),value)
  }
  await page.evaluate(()=>draw(true))
  await page.getByText(/Chưa có sự kiện/).waitFor()
  assert.equal(await page.locator('.zt-ring,.zt-bars').count(),0)
  console.log('PASS charts desktop, mobile, keyboard, samples, empty')
 } finally {await browser.close()}
}
run().catch(e=>{console.error(e.message.slice(0,260));process.exitCode=1})

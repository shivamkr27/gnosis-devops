const {chromium}=require('../frontend/node_modules/playwright'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict')
const local=path.join(process.env.LOCALAPPDATA||'.','ms-playwright','chromium_headless_shell-1248','chrome-headless-shell-win64','chrome-headless-shell.exe')
;(async()=>{
 const browser=await chromium.launch({executablePath:fs.existsSync(local)?local:undefined})
 try{
 const p=await browser.newPage(), errors=[],counts={}
 p.on('console',m=>{if(m.type()==='error')errors.push('console')})
 p.on('pageerror',()=>errors.push('exception'))
 p.on('requestfailed',r=>errors.push(r.resourceType()))
 p.on('response',r=>{const t=r.request().resourceType();counts[t]=(counts[t]||0)+1;if(r.status()>=400)errors.push(t)})
 await p.goto('http://127.0.0.1:18086/',{waitUntil:'networkidle'})
 const info=await p.evaluate(async()=>{await document.fonts.ready
 return {fonts:[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family),broken:[...document.images].filter(i=>!i.naturalWidth).length}})
 console.log({counts,info,errors});assert.equal(info.broken,0);assert.equal(errors.length,0);assert(info.fonts.length && counts.font)
 } finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1})

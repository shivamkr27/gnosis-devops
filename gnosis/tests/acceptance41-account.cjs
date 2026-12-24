process.chdir(require('path').join(__dirname,'..'));require('fs').mkdirSync('acceptance41',{recursive:true});
const {chromium}=require('../frontend/node_modules/playwright'),fs=require('fs'),crypto=require('crypto'),path=require('path')
const root='http://127.0.0.1:18086',dir='acceptance41/',run=process.argv[2],pause=n=>new Promise(r=>setTimeout(r,n))
const local=path.join(process.env.LOCALAPPDATA||'.','ms-playwright','chromium_headless_shell-1248','chrome-headless-shell-win64','chrome-headless-shell.exe')
const log=(...a)=>{console.log(...a);fs.appendFileSync(dir+run+'.log',a.join(' ')+'\n')}
const make=()=>{const name='Study'+crypto.randomBytes(4).toString('hex');return {name,email:name+'@example.com',pass:crypto.randomBytes(10).toString('hex'),ans:crypto.randomBytes(6).toString('hex')}}
const a=make(),b=make()
let br
async function page(mobile=false){
 const p=await br.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:940},isMobile:mobile,hasTouch:mobile})
 p.setDefaultTimeout(5500)
 p.on('pageerror',e=>log('pageerror',e.name,e.message.slice(0,65).replace(/[\w.-]+@\S+|[\w-]{20,}/g,'***')))
 p.on('console',m=>{if(m.type()==='error')log('console',/Content Security|violates|policy/i.test(m.text())?'CSP':m.text().slice(0,52).replace(/[\w.-]+@\S+|[\w-]{20,}/g,'***'))})
 p.on('requestfailed',r=>log('failed',r.resourceType(),new URL(r.url()).hostname,r.failure()?.errorText))
 p.on('response',r=>{const u=new URL(r.url());if(r.status()>=400||u.pathname.startsWith('/api/auth/')&&r.request().method()==='POST')log('response',r.status(),u.pathname.replace(/[\w-]{24,}/g,'id'))})
 p.on('request',r=>{if(r.url().endsWith('/auth/register'))log('filled fields',Object.keys(r.postDataJSON()).filter(k=>!!r.postDataJSON()[k]).join(','))})
 await p.route('**/*',r=>r.request().url().startsWith(root+'/')?r.continue():r.abort())
 return p
}
const click=(p,t)=>p.getByText(t,{exact:true}).filter({visible:true}).first().click()
async function snap(p,n){
 await pause(650)
 const state=await p.evaluate(()=>({path:location.pathname.replace(/[\w-]{24,}/g,'id'),broken:[...document.images].filter(i=>!i.naturalWidth).length,images:document.images.length,overflow:document.documentElement.scrollWidth-innerWidth}))
 log(n,JSON.stringify(state))
 await p.screenshot({path:dir+run+'-'+n+'.png',fullPage:true,mask:[p.locator('input[type=password],input[type=email],input[name=securityAnswer]')]})
}
async function signup(p,u){
 if(!p.url().endsWith('/auth')) await p.goto(root+'/auth');await click(p,'Sign Up');await pause(500)
 const t=p.locator('input[type=text]');await t.first().fill(u.name);await p.locator('input[type=email]').fill(u.email)
 await p.locator('select').selectOption({index:1});await p.locator('[name=securityAnswer]').fill(u.ans);await p.locator('[name=password]').fill(u.pass)
 await p.locator('button[type=submit]').click();await pause(1700)
}
async function show(p){log((await p.locator('body').innerText()).replace(/[\w.-]+@\S+|Study\w+|[\da-f]{10,}/gi,'***').replace(/\n/g,' ').slice(0,620))}

const submit=p=>p.locator('button[type=submit]').click()
const at=async(p,path)=>{await p.waitForURL('**/'+path);await pause(850)}
const named=(p,n)=>p.locator('[name='+n+']')
const btn=(p,t)=>p.getByRole('button',{name:t}).first().click()
const menu=async p=>log('controls',JSON.stringify(await p.locator('button:visible,a:visible,input:visible').evaluateAll(xs=>xs.slice(0,25).map(x=>x.innerText?.trim().slice(0,32)||x.placeholder||x.title||x.querySelector('svg')?.getAttribute('class')?.split(' ')[1]))))
async function runCase(n,p,fn){try{await fn();log('PASS',n)}catch(e){log('FAIL',n,e.message.split('\n')[0].slice(0,105));await snap(p,'fail-'+n);await show(p);await menu(p)}}
async function login(p,u){await named(p,'email').fill(u.email);await named(p,'password').fill(u.pass);await submit(p);await at(p,'home')}
async function home(p,u){await signup(p,u);await at(p,'home');await p.getByText('AWS Cloud Mastery',{exact:false}).filter({visible:true}).first().waitFor()}
const nav=async(p,t)=>{await click(p,t);await pause(750)}
async function main(){const p=await page();await p.goto(root);await snap(p,'landing');await nav(p,'Start Learning Free')
 await runCase('signup',p,async()=>{await home(p,a);await snap(p,'dashboard');await menu(p);await p.reload();await at(p,'home');await nav(p,'Profile');await snap(p,'profile');await menu(p);await nav(p,'Logout');await p.goto(root+'/home');await at(p,'auth')})
 await runCase('recovery',p,async()=>{await click(p,'Forgot?');await named(p,'email').fill(a.email);await submit(p);await named(p,'securityAnswer').fill(a.ans);a.pass=make().pass;await named(p,'newPassword').fill(a.pass);await submit(p);await p.getByText(/Password reset successfully/i).waitFor();await login(p,a);await snap(p,'recovered')})
 await runCase('rank',p,async()=>{await nav(p,'Rank');await nav(p,'Weekly');await nav(p,'Friends');await nav(p,'Global');await snap(p,'rank');await menu(p)})
 await runCase('arena',p,async()=>{await nav(p,'Arena');await snap(p,'arena');await menu(p);await show(p)})
 await runCase('subject',p,async()=>{await nav(p,'Learn');await p.getByText('AWS Cloud Mastery',{exact:false}).filter({visible:true}).first().click();await snap(p,'subject');await menu(p);await show(p)})
}
;(async()=>{br=await chromium.launch({headless:true,executablePath:local});await main()})().catch(e=>{log('FAIL',e.message.split('\n')[0].replace(/[\w.-]+@\S+|[\w-]{20,}/g,'***'));process.exitCode=1}).finally(()=>br?.close())

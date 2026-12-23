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
async function main(){
const p=await page(),q=await page(true)
await runCase('mobile',q,async()=>{await q.goto(root);await snap(q,'landing-mobile');await home(q,b);await snap(q,'mobile-dashboard');await menu(q);
 for(const t of ['Profile','Rank','Arena','Learn']){await nav(q,t);await snap(q,'mobile-'+t)}
})
await home(p,a)
await runCase('settings',p,async()=>{await nav(p,'Profile');await btn(p,'Display settings');await p.getByRole('checkbox').check();await btn(p,'Done');await p.reload();await pause(900);if(!await p.locator('html.large-text').count())throw Error('setting');await btn(p,'Display settings');await p.getByRole('checkbox').uncheck();await btn(p,'Done')})
await runCase('feedback',p,async()=>{await nav(p,'Leave a Review');await menu(p);if(!await p.getByPlaceholder('e.g. Rahul S.').isEditable())log('account name read-only');await p.locator('textarea').fill('Local browser acceptance review only.');await btn(p,/Submit Review/);await pause(900);await snap(p,'feedback');await show(p);await p.getByText(/submitted and will appear/i).waitFor()})
await runCase('lesson',p,async()=>{
 await p.goto(root+'/home');await p.getByText('AWS Cloud Mastery',{exact:false}).filter({visible:true}).first().click();await click(p,'Continue');await pause(900);await menu(p);await snap(p,'question')
 const timer=p.getByText(/^\d+s$/).first(),before=await timer.innerText();await pause(1200);if(before===await timer.innerText())throw Error('timer frozen')
 for(let i=0;i<10;i++){
  if(i===4){await p.reload();await pause(800)}
  await p.locator('button:visible').filter({has:p.getByText('A',{exact:true})}).first().click()
  if(await p.getByRole('button',{name:'Submit Answer'}).count())await btn(p,'Submit Answer')
  await btn(p,'Continue')
 }
 await p.getByText('Progress saved',{exact:true}).first().waitFor({state:'attached'});await snap(p,'complete');await btn(p,'Review Answers');await p.getByText(/10 answered questions/).waitFor();await snap(p,'answers');await menu(p)
 p.once('dialog',d=>d.accept());await btn(p,/retake module/i);await p.getByText(/Practice \(no XP\)/).waitFor();await snap(p,'practice');await p.goto(root+'/home');await p.getByText('AWS Cloud Mastery',{exact:false}).filter({visible:true}).first().click();await p.getByText(/1 Day Streak/).first().waitFor();await p.getByText(/XP earned/).first().waitFor();await snap(p,'progress');await show(p);await p.locator('.lucide-bell').first().click();await at(p,'notifications');await snap(p,'notifications');await btn(p,/Back/);await pause(900)
})
}
;(async()=>{br=await chromium.launch({headless:true,executablePath:local});await main()})().catch(e=>{log('FAIL',e.message.split('\n')[0].replace(/[\w.-]+@\S+|[\w-]{20,}/g,'***'));process.exitCode=1}).finally(()=>br?.close())

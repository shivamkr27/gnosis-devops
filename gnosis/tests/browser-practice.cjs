process.chdir(require('path').join(__dirname,'..'));require('fs').mkdirSync('acceptance41',{recursive:true});
const {io}=require('../frontend/node_modules/socket.io-client'),{chromium}=require('../frontend/node_modules/playwright'),crypto=require('crypto'),fs=require('fs');
const root='http://127.0.0.1:18086',pause=ms=>new Promise(r=>setTimeout(r,ms)),check=(ok,label)=>{if(!ok)throw Error(label)},sockets=[];
let stage='init',failed=0;
async function test(name,fn){stage=name;try{await fn();console.log('PASS',name)}catch(e){failed++;console.log('FAIL',name,e.safe||e.message.split('\n')[0].replace(/https?:\/\/\S+|[A-Za-z0-9_-]{28,}/g,'[redacted]').slice(0,120))}}
async function api(path,u,data){let res=await fetch(root+'/api'+path,{method:data?'POST':'GET',headers:{'Content-Type':'application/json',...(u?{Authorization:'Bearer '+u.token}:{})},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(10000)});check(res.ok,path.split('/').slice(0,3).join('/')+' HTTP '+res.status);return res.json()}
function account(){const username='Lab'+crypto.randomBytes(5).toString('hex');return {username,email:username+'@example.invalid',password:crypto.randomBytes(18).toString('hex'),securityQuestion:'Synthetic lab question',securityAnswer:crypto.randomBytes(8).toString('hex')}}
let a=account(),b=account(),sub,level,qs,answers=[],xp=0;
const listen=(s,name,ms=11000)=>new Promise((resolve,reject)=>{let t=setTimeout(()=>{s.off(name,cb);reject(Error('timeout '+name))},ms);function cb(v){clearTimeout(t);resolve(v)}s.once(name,cb)});
async function connect(u){let s=io(root,{auth:{token:u.token},transports:['websocket'],forceNew:true,reconnection:false,extraHeaders:{Origin:root}});sockets.push(s);s.on('server:replica',h=>s.replica=h);s.on('connect_error',()=>console.log('socket connection error'));await listen(s,'connect');s.emit('user:identify',{userId:u.id,username:u.username});await pause(250);return s}
const keys=new Map();for(const f of fs.readdirSync('bank-reviewed').filter(x=>x.endsWith('.json')))for(const q of JSON.parse(fs.readFileSync('bank-reviewed/'+f)))keys.set(q.question_text+q.option_a,q.correct_options);
const correct=q=>keys.get(q.question_text+q.option_a)||['B'];

const {guard,docker,db,sql,assert}=require('./sandbox.cjs');
const cp=require('node:child_process');
const service=(op,name)=>{
 if(!['stop','start','restart'].includes(op)||!['content-service','progress-service','xp-service','battle-service','redis'].includes(name))throw Error('invalid test action');
 return docker([op,'gnosis5test-'+name+'-1']);
};
async function healthy(name){
 for(let i=0;i<40;i++){
   if(docker(['inspect','--format','{{.State.Health.Status}}','gnosis5test-'+name+'-1'])==='healthy')return;
   await pause(700)
 }
 throw Error('health timeout '+name)
}
async function signup(u){
 const registered=await api('/auth/register',null,u);
 const v=await api('/auth/login',null,{email:u.email,password:u.password});
 check(registered.userId===v.user.id,'registration');u.id=v.user.id;u.token=v.token;return u
}
async function status(path,user,body,code){
 const r=await fetch(root+'/api'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(user?{Authorization:'Bearer '+user.token}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(9000)});
 check(r.status===code,'expected '+code+', got '+r.status);await r.text();
}
const finish='/progress/complete-level';
async function setup(){
 guard();await signup(a);await signup(b);
 const subjects=await api('/content/subjects',a);
 check(subjects.length===25,'catalog');sub=await api('/content/subjects/'+subjects[0].id,a);level=sub.levels[0];
 await api('/auth/friend-request',a,{receiverId:b.id});await api('/auth/friend-request/respond',b,{requesterId:a.id,action:'accept'});
 check((await api('/auth/friends',a)).some(f=>f.id===b.id),'friends');
 console.log('PASS synthetic registration, login, subjects, friends')
}
const pathFor=()=>'/content/levels/'+level.id;
async function lesson(){
 const p=pathFor(),qpath=p+'/questions',answer=p+'/answer';
 const first=await Promise.all(Array.from({length:4},()=>api(qpath,a)));
 const attemptId=first[0].attemptId;
 check(first.every(v=>v.attemptId===attemptId)&&!!attemptId,'start conflict');
 check(!first[0].questions[0].correct_options&&first[0].questions[1]===null,'question release');
 await status(finish,a,{attemptId},409);
 await status(finish,b,{attemptId},404);
 await status(finish,a,{attemptId,xpEarned:0},400);
 await status('/xp/award',a,{amount:0},403);
 await status(qpath,null,null,401);
 console.log('PASS single concurrent start, incomplete, owner, contract, closed award route, login required');
 for(let i=0;i<10;i++){
  const snap=await api(qpath,a),q=snap.questions[i];
  check(snap.answers.length===i&&snap.attemptId===attemptId,'resume position');
  const payload={attemptId,questionId:q.id,selectedOptions:i?correct(q):[]};
  const r=await api(answer,a,payload);check(r.correct===!!i,'answer grade');xp+=r.xpEarned;
  if(i===0){
   const replay=await api(answer,a,payload);check(!replay.correct&&replay.xpEarned===0,'answer replay');
   await status(answer,a,{...payload,selectedOptions:correct(q)},409);
  }
  if(i===3){service('restart','content-service');await healthy('content-service');console.log('PASS interrupted lesson, content restarted after four answers')}
 }
 check((await api(qpath,a)).answers.length===10,'all persisted');
 const hist=()=>api('/xp/user/'+a.id+'/history',a);
 const progress=()=>api('/progress/'+a.id+'/subject/'+sub.id,a);
 service('stop','progress-service');
 try{await status(finish,a,{attemptId},502)}finally{service('start','progress-service');await healthy('progress-service')}
 check(!(await hist()).length,'no credit before recovery');
 console.log('PASS progress unavailable, no partial credit');
 // Hold the final ledger write beyond the configured application lock timeout.
 const lock=cp.spawn('docker',['exec',db,'psql','-XqAt','-U','postgres','-d','sandbox','-c',"BEGIN; LOCK TABLE xp_ledger IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(6); ROLLBACK;"],{stdio:'ignore',windowsHide:true});
 const done=new Promise(resolve=>lock.once('exit',resolve));
 let held=false;
 for(let i=0;i<10;i++){held=sql("select count(*) from pg_locks where relation='xp_ledger'::regclass and mode='AccessExclusiveLock' and granted")==='1';if(held)break;await pause(80)}
 check(held,'lock not acquired');
 await status(finish,a,{attemptId},503);check(await done===0,'lock cleanup');
 check(!(await hist()).length&&(await progress()).levels[0].status==='unlocked'&&(await api('/auth/me',a)).total_xp===0,'rollback');
 console.log('PASS forced mid-transaction failure, no award or progress mutation');
 service('stop','xp-service');
 let replies;
 try{
 replies=await Promise.all(Array.from({length:12},()=>api(finish,a,{attemptId})));
 }finally{service('start','xp-service');await healthy('xp-service')}
 check(replies.every(r=>r.xpEarned===xp&&r.attemptId===attemptId),'concurrent receipt');
 service('restart','progress-service');await healthy('progress-service');
 const again=await api(finish,a,{attemptId});
 const saved=await progress(),ledger=await hist();
 check(again.xpEarned===xp&&ledger.length===1&&ledger[0].amount===xp,'retry receipt');
 check(saved.levels[0].answers.length===10&&saved.levels[0].status==='complete'&&saved.levels[1].status==='unlocked','saved progress');
 const board=await api('/xp/leaderboard/global?currentUserId='+a.id,a);
 const friends=await api('/xp/leaderboard/friends?userId='+a.id+'&friendIds='+b.id,a);
 check(board.currentUserRank>=1&&friends.some(u=>u.userId===a.id&&u.total_xp===xp),'ranking');
 check(sql("select count(*) from daily_activity where user_id='"+a.id+"' and levels_completed=1")==='1','daily activity');
 console.log('PASS 12 concurrent completions with XP HTTP down, persisted retry after restart, ledger=1, daily=1, next level, saved answers and ranks, points',xp)
}
async function battles(){
 let x,y,roomCode;
 x=await connect(a);y=await connect(b);
 const data={subjectId:sub.id,levelId:level.id,subjectName:sub.name,levelNumber:1};
 let invite=listen(y,'challenge:received');x.emit('challenge:send',{...data,toUserId:b.id,toUsername:b.username});await invite;
 let accept=listen(x,'challenge:accepted');y.emit('challenge:respond',{...data,accepted:true,fromUserId:a.id});roomCode=(await accept).roomCode;
 let turns=[x,y].map(s=>listen(s,'quiz:question'));x.emit('room:join',{roomCode});await pause(350);y.emit('room:join',{roomCode});
 let scores=[0,0],final;
 for(let j=0;j<10;j++){
  let pair=await Promise.all(turns);turns=[];
  if(j===9)final=Promise.all([x,y].map(s=>listen(s,'quiz:results')));
  for(let [i,s] of [x,y].entries()){
   const q=pair[i].question;check(pair[i].qIndex===j+1,'index');
   if(j<9)turns.push(listen(s,'quiz:question'));
   let scored=listen(s,'quiz:answer_result');s.emit('quiz:answer',{roomCode,questionId:q.id,selectedOptions:i&&j===0?[]:correct(q)});scores[i]+=(await scored).xpEarned;await pause(130)
  }
 }
 const results=await final;check(results.every(r=>r.top3.length===2)&&scores.every(n=>n>0),'scoreboards');await pause(1400);
 for(let [i,u] of [a,b].entries()){
  const history=await api('/battle/history/'+u.id,u);const match=history.find(h=>h.room_code===roomCode);check(match,'missing history');
  let review=await api('/battle/history/review/'+match.id+'?userId='+u.id,u);check(review.answers.length===10,'battle review');check((await api('/auth/me',u)).total_xp===scores[i]+(i?0:xp),'battle XP')
 }console.log('duel scores',scores);

 console.log('PASS duel, ten answers per user, history, XP, review');
 const participants=[b];for(let i=0;i<9;i++)participants.push(await signup(account()));
 const clients=[y,...await Promise.all(participants.slice(1).map(connect))];
 const replicas=new Set([x,...clients].map(s=>s.replica).filter(Boolean));console.log('Distinct group replicas',replicas.size);check(replicas.size===2,'replica coverage');
 const prior=await Promise.all(participants.map(async u=>(await api('/auth/me',u)).total_xp));
 const created=listen(x,'group:created');
 x.emit('group:create',{quizName:'Capacity rehearsal',questions:[1,2].map(i=>({question_text:'2 + 2, round '+i,option_a:'4',option_b:'2',option_c:'1',option_d:'0',correct_options:['A']}))});
 const code=(await created).roomCode;
 const joins=clients.map(s=>listen(s,'room:joined'));
 for(const s of clients)s.emit('room:join',{roomCode:code});
 const joined=await Promise.all(joins);check(Math.max(...joined.map(q=>q.playerCount))===10,'group join');
 const denied=listen(y,'quiz:error');y.emit('host:start_quiz',{roomCode:code});await denied;
 let turns10=clients.map(s=>listen(s,'quiz:question'));x.emit('host:start_quiz',{roomCode:code});
 let first=await Promise.all(turns10);
 const send=(s,q)=>s.emit('quiz:answer',{roomCode:code,questionId:q.question.id,selectedOptions:['A']});
 clients[5].disconnect();clients[5]=await connect(participants[5]);
 const resumed=listen(clients[5],'quiz:question');clients[5].emit('room:join',{roomCode:code});
 check((await resumed).question.id===first[5].question.id,'reconnect');console.log('PASS active round reconnect');
 const scores10=clients.map(s=>listen(s,'quiz:answer_result'));
 const second=clients.map(s=>listen(s,'quiz:question'));
 const stale=listen(y,'quiz:answer_rejected');
 clients.forEach((s,i)=>send(s,first[i]));send(y,first[0]);
 await stale;check((await Promise.all(scores10)).every(q=>q.xpEarned===10),'round one');
 const qs2=await Promise.all(second);
 const end=Promise.all([listen(x,'quiz:full_scoreboard',20000),...clients.map(s=>listen(s,'quiz:results',20000))]);
 clients.forEach((s,i)=>send(s,qs2[i]));
 const [board,...events]=await end;
 check(board.allPlayers.length===10&&board.allPlayers.every(p=>p.score===20)&&events.length===10,'final scoreboard');
 const match=(await api('/battle/history/'+b.id,b)).find(row=>row.room_code===code);
 check(match&&match.results.length===10,'history');
 check(code.match(/^[0-9A-F]{6}$/),'bad code');
 const replay=`const {createClient}=require('redis');const {load,persistMatch}=require('./helpers/room');(async()=>{const r=createClient({url:process.env.REDIS_URL});await r.connect();const room=await load(r,'${code}');await Promise.all([persistMatch(room),persistMatch(room)]);process.exit(0)})().catch(()=>process.exit(1))`;
 docker(['exec','-w','/app/service','gnosis5test-battle-service-1','node','-e',replay]);
 const totals=await Promise.all(participants.map(async(u,i)=>{
  const h=await api('/xp/user/'+u.id+'/history',u);
  const t=(await api('/auth/me',u)).total_xp;
  const review=await api('/battle/history/review/'+match.id+'?userId='+u.id,u);
  return t-prior[i]===20&&h.filter(a=>a.scope==='event').length===1&&review.answers.length===2
 }));
 check(totals.every(Boolean),'ten users ledger and reviews');
 console.log('PASS group: host plus 10 authenticated clients, two concurrent rounds, nonhost rejected, stale answer rejected, 10 results, 10 single credits after two simultaneous settlement replays')
}
async function browser(){
 const path=require('path');
 const local=path.join(process.env.LOCALAPPDATA||'.','ms-playwright','chromium_headless_shell-1248','chrome-headless-shell-win64','chrome-headless-shell.exe');
 const br=await chromium.launch({headless:true,executablePath:fs.existsSync(local)?local:undefined});
 try{
 const page=await br.newPage();page.setDefaultTimeout(12500);
 await page.route('**/*',r=>r.request().url().startsWith(root+'/')?r.continue():r.abort());
 await page.goto(root+'/auth');await page.locator('input[type=email]').first().fill(a.email);await page.locator('input[type=password]').first().fill(a.password);
 await page.locator('button[type=submit]').first().click();await page.waitForURL('**/home');
 await page.getByText('AWS Cloud Mastery',{exact:false}).first().waitFor();
 let requests=0;page.on('request',r=>{if(r.url().endsWith('/xp/award'))requests++});
 const question=()=>page.waitForResponse(r=>r.url().endsWith('/levels/'+level.id+'/questions'));
 let upcoming=question();await page.goto(root+'/lesson/'+level.id);
 let points=0;
 for(let i=0;i<10;i++){
   if(i===4){await upcoming;upcoming=question();await page.reload()}
   const data=await (await upcoming).json(),q=data.questions[i];
   await page.getByText('Question '+(i+1)+' of 10',{exact:true}).first().waitFor();
   const scored=page.waitForResponse(r=>r.url().endsWith('/answer'),{timeout:12000});
   for(const choice of correct(q))await page.locator('button:visible').filter({has:page.getByText(choice,{exact:true})}).first().click();
   if(q.question_type==='multi_correct')await page.getByRole('button',{name:'Submit Answer'}).click();
   const row=await (await scored).json();check(row.correct,'browser scoring');points+=row.xpEarned;
   if(i<9)upcoming=question();
   await page.getByRole('button',{name:'Continue',exact:true}).click();
 }
 await page.waitForURL('**/complete');await page.getByText('Progress saved',{exact:true}).first().waitFor({state:'attached'});

 await api('/progress/reset-level',a,{levelId:level.id,subjectId:sub.id,userId:a.id});
 {
  let upcoming=question();await page.goto(root+'/lesson/'+level.id);
 let points=0;
 for(let i=0;i<10;i++){
   if(i===4){await upcoming;upcoming=question();await page.reload()}
   const data=await (await upcoming).json(),q=data.questions[i];
   await page.getByText('Question '+(i+1)+' of 10',{exact:true}).first().waitFor();
   const scored=page.waitForResponse(r=>r.url().endsWith('/answer'),{timeout:12000});
   for(const choice of correct(q))await page.locator('button:visible').filter({has:page.getByText(choice,{exact:true})}).first().click();
   if(q.question_type==='multi_correct')await page.getByRole('button',{name:'Submit Answer'}).click();
   const row=await (await scored).json();check(row.correct,'browser scoring');points+=row.xpEarned;
   if(i<9)upcoming=question();
   await page.getByRole('button',{name:'Continue',exact:true}).click();
 }
 await page.waitForURL('**/complete');await page.getByText('Progress saved',{exact:true}).first().waitFor({state:'attached'});

 await page.getByText('0 XP',{exact:true}).first().waitFor({state:'attached'});
 console.log('PASS browser retake shows 0 XP')
 }
 const weekly=page.waitForResponse(r=>r.url().endsWith('/leaderboard/weekly'));
 await page.goto(root+'/leaderboard');
 await page.getByRole('button',{name:'Weekly'}).click();
 const board=await (await weekly).json();
 check(board.leaderboard.some(x=>x.userId===a.id&&x.total_xp===points),'weekly UI score')
 await page.getByText(a.username,{exact:true}).first().waitFor();
 console.log('PASS weekly tab and synthetic score after practice');
 const history=await api('/xp/user/'+a.id+'/history',a);
 check(history.length===1&&history[0].amount===points,'retake credit');
 console.log('PASS only first completion credited in browser');
  }finally{await br.close()}
}
async function main(){
 await setup();
 const mode=process.argv[2]||'lesson';
 if(mode==='lesson')await lesson();
 if(mode==='battle')await battles();
 if(mode==='browser')await browser();
}
main().catch(e=>{failed++; console.log('FAIL',e.message.split('\n')[0].replace(/[0-9a-f-]{24,}|https?:\/\/\S+/gi,'[redacted]').slice(0,110))}).finally(()=>{sockets.forEach(s=>s.disconnect());process.exit(failed?1:0)})
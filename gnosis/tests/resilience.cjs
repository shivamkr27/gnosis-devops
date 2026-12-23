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
const dc=(...args)=>docker(['compose','--env-file','.env.test','-p','gnosis5test','-f','compose.test.yml',...args]);
async function run(){
 await setup();
 const u=await connect(a),v=await connect(b);
 const created=listen(u,'group:created');
 u.emit('group:create',{quizName:'Recovery',questions:[{question_text:'1+1?',option_a:'2',option_b:'1',option_c:'0',option_d:'3',correct_options:['A']}]});
 const {roomCode}=await created;check(/^[0-9A-F]{6}$/.test(roomCode),'room');
 const joined=Promise.all([listen(u,'room:joined'),listen(v,'room:joined')]);
 u.emit('room:host_join',{roomCode});v.emit('room:join',{roomCode});await joined;
 const started=Promise.all([listen(u,'quiz:question'),listen(v,'quiz:question')]);u.emit('host:start_quiz',{roomCode});
 const questions=await started;
 const lock=cp.spawn('docker',['exec',db,'psql','-XqAt','-U','postgres','-d','sandbox','-c',"BEGIN; LOCK TABLE xp_ledger IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(9); ROLLBACK;"],{stdio:'ignore',windowsHide:true});
 const done=new Promise(resolve=>lock.once('exit',resolve));
 let held=false;
 for(let i=0;i<8;i++){held=sql("select count(*) from pg_locks where relation='xp_ledger'::regclass and mode='AccessExclusiveLock' and granted")==='1';if(held)break;await pause(75)}
 check(held,'lock');
 const answers=Promise.all([listen(u,'quiz:answer_result'),listen(v,'quiz:answer_result')]);
 let published=false;u.once('quiz:results',()=>{published=true});
 [u,v].forEach((s,i)=>s.emit('quiz:answer',{roomCode,questionId:questions[i].question.id,selectedOptions:['A']}));
 await answers;await pause(2350);
 check(!published&&sql("select count(*) from battle_history where room_code='"+roomCode+"'")==='0','premature result');
 check(sql("select body->>'status' from match_state where code='"+roomCode+"'")==='settling','settlement not queued');
 service('stop','battle-service');
 await done;service('start','battle-service');await healthy('battle-service');
 let history=await api('/battle/history/'+a.id,a);
 check(history.some(h=>h.room_code===roomCode),'recovered battle');
 for(const user of [a,b])check((await api('/auth/me',user)).total_xp===10,'recovery totals');
 console.log('PASS group settlement blocked, no premature result, pending record recovered after battle restart, two credits');
 const path=pathFor(),get=()=>api(path+'/questions',a);
 let receipt,points=0;
 for(let i=0;i<10;i++){
  const state=await get(),q=state.questions[i];
  receipt={attemptId:state.attemptId};
  const result=await api(path+'/answer',a,{...receipt,questionId:q.id,selectedOptions:correct(q)});
  points+=result.xpEarned;
 }
 // Ignore the first successful completion response. Retry only after a complete stack stop/start.
 await status(finish,a,receipt,200);
 const ids=dc('ps','-q').split('\n').sort();
 check(ids.length===11,'service count');
 dc('stop');dc('start','--wait','--wait-timeout','140');
 check(JSON.stringify(ids)===JSON.stringify(dc('ps','-q').split('\n').sort()),'changed container');
 // Compose health is internal. Wait for Docker Desktop's published port and fresh HTTP connections.
 await pause(1200);
 let ready=false;
 for(let i=0;i<20;i++){
   try{
     const r=await fetch(root+'/api/health',{headers:{Connection:'close'},signal:AbortSignal.timeout(2500)});
     if(r.ok&&(await r.json()).status==='ok'){ready=true;break}
   }catch{}
   await pause(750)
 }
 check(ready,'external gateway health');
 console.log('PASS restarted host HTTP ready');
 const retry=await api(finish,a,receipt);
 const entries=await api('/xp/user/'+a.id+'/history',a);
 check(retry.xpEarned===points&&entries.length===2&&(await api('/auth/me',a)).total_xp===points+10,'post restart totals');
 check((await api('/progress/'+a.id+'/subject/'+sub.id,a)).levels[0].answers.length===10,'post restart answers');
 check((await api('/battle/history/'+a.id,a)).some(r=>r.room_code===roomCode),'post restart battle');
 console.log('PASS same eleven containers, ignored completion response, restart and retry; one lesson credit, saved answers and battle retained');
 const previous=receipt.attemptId;
 await api('/progress/reset-level',a,{levelId:level.id,subjectId:sub.id,userId:a.id});
 const fresh=await get();
 check(previous!==fresh.attemptId,'fresh retake');
 await api(finish,a,receipt);
 check((await get()).attemptId===fresh.attemptId&&(await api('/xp/user/'+a.id+'/history',a)).length===2,'old receipt after reset');
 console.log('PASS explicit retake gets new ID; old receipt cannot credit it');
}
run().catch(e=>{failed++;console.log('FAIL',e.cause?.code||'assertion',e.message.split('\n')[0].replace(/[0-9a-f-]{24,}|https?:\/\/\S+/gi,'[redacted]').slice(0,100))}).finally(()=>{sockets.forEach(s=>s.disconnect());process.exit(failed?1:0)})
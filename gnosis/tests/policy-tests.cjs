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
﻿async function extra(){
 await setup();
 await status('/content/admin/subjects',a,{},403)
 await status('/xp/user/'+b.id+'/history',a,null,403)
 await status('/auth/register',null,{...account(),password:'p'.repeat(73)},400)
 console.log('PASS admin denial, private history ownership and bcrypt byte bound')
 const path=pathFor(),get=()=>api(path+'/questions',a);
 const week=()=>api('/xp/leaderboard/weekly',a);
 let first=0
 for(let j=0;j<3;j++){
  if(j)await api('/progress/reset-level',a,{levelId:level.id,subjectId:sub.id,userId:a.id});
  let attemptId
  for(let i=0;i<10;i++){
   const state=await get(),q=state.questions[i];attemptId=state.attemptId
   await api(path+'/answer',a,{attemptId,questionId:q.id,selectedOptions:correct(q)})
  }
  const res=await Promise.all(Array.from({length:6},()=>api(finish,a,{attemptId})))
  if(!j)first=res[0].xpEarned;
  check(first>0&&res.every(r=>r.xpEarned===(j?0:first)&&r.practice===!!j),'practice')
 }
 check(sql("select count(*) from lesson_attempts where result is not null and user_id='"+a.id+"';select count(*) from xp_ledger where user_id='"+a.id+"';select levels_completed from daily_activity where user_id='"+a.id+"'")==='3\n1\n3','practice database')
 check((await api('/progress/'+a.id+'/streak',a)).streakCount===1,'streak')
 console.log('PASS two retakes, three stored attempts, six parallel completions each, one award, daily=3 streak=1')
 const redis=(...args)=>docker(['exec','gnosis5test-redis-1','redis-cli',...args])
 const key='gnosis:leaderboard:global'
 try{
  service('stop','redis')
  check((await week()).leaderboard.some(x=>x.userId===a.id&&x.total_xp===first),'weekly offline')
 }finally{service('start','redis');await healthy('redis')}
 redis('zadd',key,'0',a.id)
 let ok=false
 for(let i=0;i<12;i++){await pause(1000);if(Number(redis('zscore',key,a.id))===first){ok=true;break}}
 check(ok,'mirror repair')
 console.log('PASS weekly SQL during outage, Redis restart and deliberately stale synthetic score repaired')
 const res=sql(`BEGIN;
 SET SESSION AUTHORIZATION rc_battle;
 DO $$ DECLARE m uuid; u uuid:='${b.id}'; BEGIN FOR i IN 1..3 LOOP
 m:=gen_random_uuid();
 INSERT INTO battle_history(id,room_code,type,host_id,participants,results) VALUES(m,'RCLIM'||i,'group',u,'[]',jsonb_build_array(jsonb_build_object('userId',u,'score',100)));
 PERFORM post_credit('battle',m,u,100,'event','RCLIM'||i);
 END LOOP; END $$;
 RESET SESSION AUTHORIZATION;
 select string_agg(amount::text,',' order by amount) from xp_ledger where user_id='${b.id}';
 ROLLBACK;`)
 check(res==='0,30,30','cap')
 console.log('PASS 3 x 100 group scores limited to 30,30,0 in rolled back transaction')
}
extra().catch(e=>{console.log('FAIL',e.message.slice(0,90));process.exitCode=1})

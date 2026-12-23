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
﻿async function exercise(){
 await setup()
 let host=await connect(a),player=await connect(b)
 const created=listen(host,'group:created')
 host.emit('group:create',{quizName:'Restart round',questions:[{question_text:'2+3?',option_a:'5',option_b:'6',option_c:'7',option_d:'8',correct_options:['A']}]})
 const {roomCode}=await created
 const join=async(s,h)=>{const ack=listen(s,'room:joined');s.emit(h?'room:host_join':'room:join',{roomCode});await ack}
 await join(host,true);await join(player,false)
 const release=Promise.all([listen(host,'quiz:question'),listen(player,'quiz:question')])
 host.emit('host:start_quiz',{roomCode})
 const [question]=await release
 const names=[1,2].map(i=>'gnosis5test-battle-service-'+i)
 const target=names.find(n=>docker(['inspect','-f','{{.Config.Hostname}}',n])===player.replica)
 check(target,'serving replica')
 docker(['restart','-t','1',target])
 await pause(2300)
 host.disconnect();player.disconnect()
 host=await connect(a);player=await connect(b)
 const reconnect=async(s,h)=>{const q=listen(s,'quiz:question');await join(s,h);return await q}
 const recovered=await Promise.all([reconnect(host,true),reconnect(player,false)])
 check(recovered.every(row=>row.question.id===question.question.id&&row.timerSeconds>0&&row.timerSeconds<=question.timerSeconds),'recovery clock')
 const end=Promise.all([listen(host,'quiz:results'),listen(player,'quiz:results')])
 for(const s of [host,player])s.emit('quiz:answer',{roomCode,questionId:question.question.id,selectedOptions:['A']})
 await end
 check(sql("select count(*) from battle_history where room_code='"+roomCode+"';select count(*) from xp_ledger where room_id='"+roomCode+"'")==='1\n2','settlement')
 console.log('PASS active-match serving replica restart, both reconnect, identical question, preserved deadline, one settlement and two credits')
}
exercise().catch(e=>{console.log('FAIL',e.message.slice(0,85));process.exitCode=1}).finally(()=>sockets.forEach(s=>s.disconnect()))

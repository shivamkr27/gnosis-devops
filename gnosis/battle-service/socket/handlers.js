const axios=require('axios');
const crypto=require('node:crypto');
const {persistMatch,key,serial,load,save,create}=require('../helpers/room');
const {uuid,validChoices}=require('../../common/atomic');
const pool=require('../db');
const player=(userId,username,socketId='')=>({userId,username,socketId,score:0,answers:[],index:0,deadline:0});
const roster=r=>r.players.map(({userId,username,score})=>({userId,username,score,isHost:userId===r.host_id}));
const codeOK=c=>typeof c==='string'&&/^[0-9A-F]{6}$/.test(c);
const text=(x,n)=>typeof x==='string'&&x.trim().length>0&&x.length<=n;
const safeError=()=>console.error('Battle operation failed; no uncommitted results published');
module.exports=(io,redis)=>{
 const getSocket=id=>redis.get('gnosis:socket:'+id);
 const later=(code,ms,fn)=>setTimeout(()=>serial(code,async()=>{
   const room=await load(redis,code);if(room)await fn(room);
 }).catch(safeError),ms);
 async function settle(r){
   if(r.status!=='settling')return;
   try{
     const result=await persistMatch(r);
     r.status='complete';await save(redis,r);
     io.to(r.code).emit('quiz:results',{top3:result.players.slice(0,3),winnerId:result.winnerId,isDraw:result.isDraw});
     io.to(r.host_socket).emit('quiz:full_scoreboard',{allPlayers:result.players});
   }catch{
     safeError();
     later(r.code,2500,settle);
   }
 }
 function deliver(r,p){
   const q=r.questions[p.index];if(!q)return;
   const {correct_options,explanation,...question}=q;
   const ms=Math.max(0,p.deadline-Date.now());
   io.to(p.socketId).emit('quiz:question',{question,qIndex:p.index+1,total:r.questions.length,
        timerSeconds:Math.ceil(ms/1000),sentAt:Date.now()});
   later(r.code,ms+550,async fresh=>{
     const fp=fresh.players.find(x=>x.userId===p.userId);
     if(fresh.status==='active'&&fp&&fresh.questions[fp.index]?.id===q.id&&Date.now()>=fp.deadline)
        await grade(fresh,fp,[]);
   });
 }
 async function grade(r,p,choices){
   const q=r.questions[p.index];
   const selected=Date.now()>p.deadline+500?[]:[...choices].sort();
   const correct=selected.length>0&&selected.join()===q.correct_options.slice().sort().join();
   const xpEarned=correct?(q.question_type==='multi_correct'?15:10):0;
   const result={questionId:q.id,correct,xpEarned,correctOptions:q.correct_options,explanation:q.explanation||''};
   const {correct_options,...prompt}=q;
   p.answers.push({...prompt,...result,selectedOptions:selected});
   p.score+=xpEarned;p.index++;
   const next=r.questions[p.index];
   p.deadline=next?Date.now()+1500+next.timer_seconds*1000:0;
   if(r.players.every(x=>x.index===r.questions.length))r.status='settling';
   await save(redis,r);
   io.to(p.socketId).emit('quiz:answer_result',result);
   if(r.status==='settling')return settle(r);
   if(next)later(r.code,1500,async current=>{
     const currentPlayer=current.players.find(x=>x.userId===p.userId);
     if(current.status==='active'&&currentPlayer&&current.questions[currentPlayer.index]?.id===next.id)deliver(current,currentPlayer);
   });
   else io.to(p.socketId).emit('quiz:opponent_finishing',{opponentName:'Other players',secondsRemaining:Math.max(...r.players.map(x=>r.questions.slice(x.index).reduce((n,item)=>n+item.timer_seconds,0)))});
 }
 async function begin(r){
   if(r.status!=='waiting'||!r.players.length||r.players.some(p=>!p.socketId))return;
   r.status='starting';await save(redis,r);
   io.to(r.code).emit('quiz:starting',{totalQuestions:r.questions.length});
   later(r.code,1000,activate);
 }
 async function activate(r){
   if(r.status!=='starting')return;
   r.status='active';
   for(const p of r.players)p.deadline=Date.now()+r.questions[0].timer_seconds*1000;
   await save(redis,r);r.players.forEach(p=>deliver(r,p));
 }
 // A surviving replica can resume starting, expired and unsettled rooms.
 let scanning=false;
 async function scan(){
  if(scanning)return;
  scanning=true;
  try{
   const {rows}=await pool.query("SELECT code FROM match_state WHERE body->>'status' IN ('starting','active','settling') AND updated_at<now()-interval '1 second'");
   for(const {code} of rows)await serial(code,async()=>{
     const r=await load(redis,code);
     if(r.status==='settling')return settle(r);
     if(r.status==='starting')return activate(r);
     if(r.status==='active')for(const p of r.players)
      if(p.deadline&&Date.now()>p.deadline+550)await grade(r,p,[]);
   }).catch(safeError)
  }finally{scanning=false}
 }
 setInterval(()=>scan().catch(safeError),1500);
 io.on('connection',socket=>{
   socket.emit('server:replica',require('os').hostname());
   const id=socket.userId,username=socket.username;
   const on=(event,fn)=>socket.on(event,input=>Promise.resolve().then(()=>fn(input||{})).catch(()=>{
     safeError();socket.emit('quiz:error',{message:'Request failed. Please retry.'});
   }));
   const error=(message,event='room:error')=>socket.emit(event,{message});
   function inRoom(event,fn){
    on(event,input=>{
     if(!codeOK(input.roomCode))return error('Invalid room');
     return serial(input.roomCode,async()=>{
       const r=await load(redis,input.roomCode);
       if(!r)return error('Room not found');
       return fn(r,input);
     });
    });
   }
   const presence=async()=>{
     await redis.set('gnosis:socket:'+id,socket.id,{EX:3600});
     await redis.set('gnosis:online:'+id,'1',{EX:30});
   };
   on('user:identify',presence);on('user:heartbeat',presence);
   on('notification:relay',async({toUserId,message,type})=>{
     if(!uuid(toUserId)||!text(message,300))return;
     const target=await getSocket(toUserId);
     if(target)io.to(target).emit('notification:new',{id:crypto.randomUUID(),type:text(type,40)?type:'general',message,read:false,source:'local',fromUserId:id});
   });
   on('challenge:send',async({toUserId,subjectId,levelId})=>{
     if(!uuid(toUserId)||toUserId===id||!uuid(subjectId))return error('Invalid challenge','challenge:error');
     const target=await getSocket(toUserId);
     if(!target)return error('User offline','challenge:error');
     const {rows:[info]}=await pool.query(`SELECT s.name,l.id,l.level_number FROM subjects s JOIN levels l ON s.id=l.subject_id
        WHERE s.id=$1 AND (l.id=$2 OR $2 IS NULL) ORDER BY l.level_number LIMIT 1`,[subjectId,uuid(levelId)?levelId:null]);
     if(!info)return error('Invalid level','challenge:error');
     const data={fromUserId:id,fromUsername:username,subjectId,levelId:info.id,subjectName:info.name,levelNumber:info.level_number};
     await redis.set('gnosis:challenge:'+toUserId+':'+id,JSON.stringify(data),{EX:60});
     io.to(target).emit('challenge:received',data);
     io.to(target).emit('notification:new',{id:crypto.randomUUID(),type:'challenge',message:username+' challenged you',fromUserId:id,read:false});
     socket.emit('challenge:sent',{message:'Challenge sent'});
   });
   on('challenge:respond',async({accepted,fromUserId})=>{
     if(!uuid(fromUserId)||typeof accepted!=='boolean')return;
     const invite=await redis.getDel('gnosis:challenge:'+id+':'+fromUserId);
     const other=await getSocket(fromUserId);
     if(!invite||!other)return error('Challenge expired','challenge:error');
     if(!accepted)return io.to(other).emit('challenge:rejected',{by:username});
     const d=JSON.parse(invite);
     const {data:questions}=await axios.get(process.env.CONTENT_SERVICE_URL+'/content/levels/'+d.levelId+'/questions',
       {timeout:5000,headers:{'x-internal-service':'battle-service','x-internal-service-secret':process.env.INTERNAL_SERVICE_SECRET}});
     const r=await create(redis,{type:'1v1',host_id:fromUserId,host_socket:other,subject_name:d.subjectName,level_number:String(d.levelNumber),
        players:[player(fromUserId,d.fromUsername),player(id,username)],questions});
     io.to(other).emit('challenge:accepted',{roomCode:r.code,subjectName:d.subjectName});socket.emit('challenge:accepted',{roomCode:r.code});
   });
   on('group:create',async({quizName,questions})=>{
     if(!text(quizName,100)||!Array.isArray(questions)||!questions.length||questions.length>50||
       !questions.every(q=>q&&text(q.question_text,1000)&&['a','b','c','d'].every(k=>text(q['option_'+k],400))&&validChoices(q.correct_options)&&q.correct_options.length===1))
         return error('Invalid group questions','battle:error');
     const clean=questions.map(q=>({id:crypto.randomUUID(),question_text:q.question_text,option_a:q.option_a,option_b:q.option_b,
       option_c:q.option_c,option_d:q.option_d,correct_options:q.correct_options,question_type:'easy',timer_seconds:20,explanation:''}));
     const r=await create(redis,{type:'group',host_id:id,host_socket:socket.id,quiz_name:quizName,players:[],questions:clean});
     socket.join(r.code);socket.roomCode=r.code;socket.emit('group:created',{roomCode:r.code,quizName});
   });
   async function join(r,host){
     if(host&&r.host_id!==id)return error('Not host');
     if(r.host_id===id)r.host_socket=socket.id;
     let p=r.players.find(x=>x.userId===id);
     if(!p){
      if(r.type==='1v1'||r.status!=='waiting'||r.players.length>=10)return error('Room unavailable');
      p=player(id,username);r.players.push(p);
     }
     p.socketId=socket.id;await save(redis,r);socket.join(r.code);socket.roomCode=r.code;
     const players=roster(r);
     socket.emit('room:joined',{roomCode:r.code,type:r.type,quizName:r.quiz_name||r.subject_name,players,playerCount:players.length});
     io.to(r.host_socket).emit('room:player_joined',{players,newPlayer:{userId:id,username}});
     io.to(r.code).emit('room:players',{players});
     if(r.status==='active')deliver(r,p);
     if(r.status==='complete'){const result=await persistMatch(r);socket.emit('quiz:results',{top3:result.players.slice(0,3),winnerId:result.winnerId,isDraw:result.isDraw})}
     if(r.type==='1v1'&&r.players.every(p=>p.socketId))await begin(r);
   }
   inRoom('room:host_join',r=>join(r,true));inRoom('room:join',r=>join(r,false));
   inRoom('host:start_quiz',r=>{
     if(r.host_id!==id||r.host_socket!==socket.id||r.type!=='group'||!r.players.length)return error('Host and players required','quiz:error');
     return begin(r);
   });
   inRoom('quiz:answer',async(r,{questionId,selectedOptions})=>{
     const p=r.players.find(x=>x.userId===id&&x.socketId===socket.id);
     const q=p&&r.questions[p.index];
     if(r.status!=='active'||!q||questionId!==q.id||!validChoices(selectedOptions)||selectedOptions.length>1||Date.now()<p.deadline-q.timer_seconds*1000)
       return socket.emit('quiz:answer_rejected',{reason:'Invalid or stale answer',questionId});
     await grade(r,p,selectedOptions);
   });
   async function leave(r,cancel){
    if(!['waiting','starting','active'].includes(r.status))return;
    if(cancel&&r.host_id!==id)return;
    if(r.host_id===id||r.type==='1v1'&&r.players.some(p=>p.userId===id)){
      r.status='cancelled';await save(redis,r);io.to(r.code).emit('room:cancelled',{message:'Session cancelled'});
    }else if(r.status==='waiting'){
      r.players=r.players.filter(p=>p.userId!==id);await save(redis,r);io.to(r.code).emit('room:players',{players:roster(r)});
    }
    socket.leave(r.code);
   }
   inRoom('host:cancel',r=>leave(r,true));inRoom('room:leave',r=>leave(r,false));
   on('disconnect',async()=>{if(await getSocket(id)===socket.id)await redis.del(['gnosis:socket:'+id,'gnosis:online:'+id])});
 });
};
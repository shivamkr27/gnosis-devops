const crypto=require('node:crypto');
const pool=require('../db');
const {transaction}=require('../../common/atomic');

// A display code can be reused. A server-generated match UUID never is.
async function persistMatch(room){
 const players=room.players;
 const sorted=[...players].sort((a,b)=>b.score-a.score);
 const duel=room.type==='1v1';
 const winner=duel&&sorted[0].score>sorted[1].score?sorted[0].userId:null;
 const results=sorted.map(({userId,username,score,answers})=>({userId,username,score,answers}));
 const participants=players.map(({userId,username})=>({userId,username}));
 return transaction(pool,async db=>{
   const inserted=await db.query(`INSERT INTO battle_history(id,room_code,type,host_id,subject_name,level_number,participants,results,winner_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO NOTHING RETURNING id`,
       [room.matchId,room.code,room.type,room.host_id,room.subject_name||room.quiz_name||null,room.level_number||null,
        JSON.stringify(participants),JSON.stringify(results),winner]);
   if(inserted.rowCount){
     // Acquire account locks in a fixed order even if two matches end together.
     for(const p of [...players].sort((a,b)=>a.userId.localeCompare(b.userId))){
       if(p.score>0)await db.query("SELECT post_credit('battle',$1,$2,$3,$4,$5)",
           [room.matchId,p.userId,p.score,duel?'room':'event',room.code]);
       if(winner)await db.query(winner===p.userId?
         'UPDATE users SET battle_wins=coalesce(battle_wins,0)+1 WHERE id=$1':
         'UPDATE users SET battle_losses=coalesce(battle_losses,0)+1 WHERE id=$1',[p.userId]);
     }
   }
   const {rows:[saved]}=await db.query('SELECT results,winner_id FROM battle_history WHERE id=$1',[room.matchId]);
   return {players:saved.results.map(({answers,...p})=>p),winnerId:saved.winner_id,isDraw:duel&&!saved.winner_id};
 });
}
const key=code=>'gnosis:room:'+code;
// PostgreSQL is authoritative. CAS also fences workers after connection loss.
const {Pool}=require('pg');
const locks=new Pool({host:process.env.DB_HOST,database:process.env.DB_NAME,user:process.env.DB_USER,password:process.env.DB_PASSWORD,max:6});
async function serial(code,fn){
 const c=await locks.connect();
 try{
   await c.query('SELECT pg_advisory_lock(4004,hashtext($1))',[code]);
   return await fn();
 }finally{
   try{await c.query('SELECT pg_advisory_unlock(4004,hashtext($1))',[code]);c.release()}catch{c.release(true)}
 }
}
async function load(redis,code){
 const {rows:[row]}=await pool.query('SELECT body,version FROM match_state WHERE code=$1',[code]);
 return row?{...row.body,version:row.version}:null;
}
async function save(redis,r){
 const {version,...body}=r;
 const out=await pool.query('UPDATE match_state SET body=$1,version=version+1,updated_at=clock_timestamp() WHERE code=$2 AND version=$3',[body,r.code,version]);
 if(!out.rowCount)throw Error('Stale match');
 r.version++;
}
async function create(redis,data){
 for(let tries=0;tries<10;tries++){
   const code=crypto.randomBytes(3).toString('hex').toUpperCase();
   const r={...data,code,matchId:crypto.randomUUID(),status:'waiting'};
   if((await pool.query('INSERT INTO match_state(code,body) VALUES($1,$2) ON CONFLICT DO NOTHING',[code,r])).rowCount)return {...r,version:0};
 }
 throw Error('Room allocation failed');
}
module.exports={persistMatch,key,serial,load,save,create};

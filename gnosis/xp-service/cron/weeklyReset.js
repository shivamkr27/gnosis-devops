const pool=require('../db');
async function ranking(){
 return (await pool.query(`SELECT x.user_id AS "userId",u.username,sum(x.amount)::int AS total_xp
 FROM xp_ledger x JOIN users u ON u.id=x.user_id
 WHERE awarded_at>=date_trunc('week',now(),'UTC') AND awarded_at<date_trunc('week',now(),'UTC')+interval '7 days'
 GROUP BY x.user_id,u.username HAVING sum(x.amount)>0 ORDER BY total_xp DESC,x.user_id`)).rows
}
module.exports=client=>{
 let running=false;
 async function reconcile(){
  if(running||!client.isReady)return;
  running=true;
  try{
   const rows=await ranking(),key='gnosis:leaderboard:global';
   const tx=client.multi().del(key);
   if(rows.length)tx.zAdd(key,rows.map(r=>({score:r.total_xp,value:r.userId})));
   await tx.exec()
  }catch{console.warn('Weekly mirror pending retry')}finally{running=false}
 }
 client.on('ready',reconcile);setInterval(reconcile,5000);reconcile()
};
module.exports.ranking=ranking;

const pool=require('../db');
const {uuid,requireValue:check,principal,transaction,endpoint}=require('../../common/atomic');
module.exports=router=>{
 router.post('/complete-level',endpoint(async req=>{
   const user=principal(req),{attemptId}=req.body||{};
   check(uuid(attemptId),400,'Valid attemptId required');
   check(Object.keys(req.body).every(k=>k==='attemptId'),400,'Only attemptId is accepted');
   return transaction(pool,async db=>{
     // Lock progress before the attempt, matching resume/reset lock order.
     const {rows:[p]}=await db.query(`SELECT p.status,p.level_id,p.subject_id FROM user_progress p
       JOIN lesson_attempts a ON a.user_id=p.user_id AND a.level_id=p.level_id
       WHERE a.id=$1 AND p.user_id=$2 FOR UPDATE OF p`,[attemptId,user]);
     check(p,404,'Attempt not found');
     const {rows:[a]}=await db.query('SELECT * FROM lesson_attempts WHERE id=$1 AND user_id=$2 FOR UPDATE',[attemptId,user]);
     if(a.result)return a.result;
     check(!a.closed_at&&['unlocked','complete'].includes(p.status)&&a.answers.length===10,409,'Attempt incomplete or reset');
     const practice=p.status==='complete';
     const points=practice?0:a.answers.reduce((sum,x)=>sum+x.xpEarned,0);
     const {rows:[next]}=await db.query(`SELECT n.id,n.subject_id FROM levels l JOIN subjects s ON s.id=l.subject_id
       JOIN subjects t ON t.order_index=s.order_index+CASE WHEN l.level_number=4 THEN 1 ELSE 0 END
       JOIN levels n ON n.subject_id=t.id AND n.level_number=(l.level_number%4)+1 WHERE l.id=$1`,[p.level_id]);
     if(!practice)await db.query("UPDATE user_progress SET status='complete',completed_at=now(),answers=$1,xp_earned=$2 WHERE user_id=$3 AND level_id=$4",
       [JSON.stringify(a.answers),points,user,p.level_id]);
     if(!practice&&next)await db.query("UPDATE user_progress SET status='unlocked' WHERE status='locked' AND user_id=$1 AND level_id=$2",[user,next.id]);
     await db.query(`INSERT INTO daily_activity(user_id,activity_date,levels_completed) VALUES($1,(now() AT TIME ZONE 'UTC')::date,1)
       ON CONFLICT(user_id,activity_date) DO UPDATE SET levels_completed=daily_activity.levels_completed+1`,[user]);
     const {rows:[profile]}=await db.query(`UPDATE users SET streak_count=CASE
       WHEN last_active_date=day THEN streak_count WHEN last_active_date=day-1 THEN coalesce(streak_count,0)+1 ELSE 1 END,
       last_active_date=day FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS day) d WHERE id=$1 RETURNING streak_count`,[user]);
     if(!practice)await db.query("SELECT post_credit('lesson',$1,$2,$3,'global',NULL)",[a.id,user,points]);
     const result={practice,attemptId:a.id,xpEarned:points,currentStreak:profile.streak_count,
       nextLevelUnlocked:next?{levelId:next.id}:null,nextSubjectUnlocked:next&&next.subject_id!==p.subject_id?{subjectId:next.subject_id}:null};
     await db.query('UPDATE lesson_attempts SET result=$2,closed_at=now() WHERE id=$1',[a.id,JSON.stringify(result)]);
     return result;
   });
 }));
 router.post('/reset-level',endpoint(async req=>{
   const user=principal(req),{userId,levelId,subjectId}=req.body||{};
   check(user===userId&&uuid(subjectId)&&uuid(levelId),400,'Invalid reset');
   return transaction(pool,async db=>{
     const {rows:[p]}=await db.query(`SELECT p.status,l.level_number FROM user_progress p JOIN levels l ON p.level_id=l.id
        WHERE p.user_id=$1 AND p.level_id=$2 AND p.subject_id=$3 FOR UPDATE OF p`,[user,levelId,subjectId]);
     check(p&&p.status==='complete',409,'Retake requires a completed lesson');
     // Retakes keep the original completion. An open practice attempt resumes.
     return {levelId,resetFromLevelNumber:p.level_number};
   });
 }));
};
const {uuid,requireValue:check,principal,transaction,endpoint,validChoices}=require('../../common/atomic');
const pool=require('../db').pool;
const fields='id,question_text,option_a,option_b,option_c,option_d,question_type,timer_seconds,correct_options,explanation';
const publicQuestion=({correct_options,explanation,...safe})=>safe;
async function selectSet(db,level,duel=false){
  // Do not grade unresolved empty keys or ambiguous single-choice rows.
  const {rows}=await db.query(`SELECT ${fields} FROM questions WHERE level_id=$1
    AND jsonb_typeof(correct_options)='array'
    AND ((question_type='multi_correct' AND jsonb_array_length(correct_options)>1 AND NOT $2::boolean)
      OR (question_type<>'multi_correct' AND jsonb_array_length(correct_options)=1))
    ORDER BY random() LIMIT 10`,[level,duel]);
  check(rows.length===10&&rows.every(q=>validChoices(q.correct_options)),409,'Insufficient validated questions');
  return rows;
}
module.exports=(router,internal)=>{
 router.get('/levels/:levelId/questions',endpoint(async req=>{
  const level=req.params.levelId;
  check(uuid(level),400,'Invalid level');
  if(internal(req)) return selectSet(pool,level,true);
  const user=principal(req);
  return transaction(pool,async db=>{
    const {rows:[p]}=await db.query('SELECT status FROM user_progress WHERE user_id=$1 AND level_id=$2 FOR UPDATE',[user,level]);
    check(p&&['unlocked','complete'].includes(p.status),409,'Unlock the level or choose retake first');
    let {rows:[attempt]}=await db.query('SELECT * FROM lesson_attempts WHERE user_id=$1 AND level_id=$2 AND closed_at IS NULL FOR UPDATE',[user,level]);
    if(!attempt){
      const qs=await selectSet(db,level);
      attempt=(await db.query('INSERT INTO lesson_attempts(user_id,level_id,questions) VALUES ($1,$2,$3) RETURNING *',[user,level,JSON.stringify(qs)])).rows[0];
    }
    const index=attempt.answers.length;
    if(index<10&&!attempt.question_at){
      attempt.question_at=(await db.query('UPDATE lesson_attempts SET question_at=clock_timestamp() WHERE id=$1 RETURNING question_at',[attempt.id])).rows[0].question_at;
    }
    const remaining=index===10?0:Math.max(0,attempt.questions[index].timer_seconds-Math.floor((Date.now()-attempt.question_at.getTime())/1000));
    return {practice:p.status==='complete',attemptId:attempt.id,questions:attempt.questions.map((q,i)=>i<=index?publicQuestion(q):null),answers:attempt.answers,remaining};
  });
 }));
 router.post('/levels/:levelId/answer',endpoint(async req=>{
   const user=principal(req),level=req.params.levelId;
   const {attemptId,questionId,selectedOptions}=req.body||{};
   check([attemptId,level,questionId].every(uuid)&&validChoices(selectedOptions),400,'Invalid answer');
   return transaction(pool,async db=>{
     const {rows:[a]}=await db.query('SELECT * FROM lesson_attempts WHERE id=$1 AND user_id=$2 AND level_id=$3 FOR UPDATE',[attemptId,user,level]);
     check(a,404,'Attempt not found');
     const selected=[...selectedOptions].sort();
     const prior=a.answers.find(x=>x.questionId===questionId);
     if(prior){
       check(prior.selectedOptions.join()===selected.join(),409,'Already answered');
       return prior;
     }
     const q=a.questions[a.answers.length];
     check(!a.closed_at&&a.question_at&&q&&q.id===questionId,409,'Question is not current');
     check(q.question_type==='multi_correct'||selected.length<=1,400,'Choose one option');
     const elapsed=Math.max(0,Date.now()-a.question_at.getTime());
     const timedOut=elapsed>q.timer_seconds*1000+500;
     const correct=!timedOut&&selected.length>0&&selected.join()===q.correct_options.slice().sort().join();
     const xpEarned=correct?(q.question_type==='multi_correct'?15:10)+(elapsed<5000?5:elapsed<=8000?2:0):0;
     const result={questionId,question:publicQuestion(q),selectedOptions:selected,correct,correctOptions:q.correct_options,
       explanation:q.explanation,xpEarned,timedOut};
     await db.query('UPDATE lesson_attempts SET answers=answers || $2::jsonb,question_at=NULL WHERE id=$1',[a.id,JSON.stringify([result])]);
     return result;
   });
 }));
};
const {guard,sql,docker,assert,exec}=require('./sandbox.cjs');guard()
const rows=JSON.parse(sql(`SET ROLE rc_xp;SELECT json_agg(scores) FROM (SELECT user_id,sum(amount) AS points FROM xp_ledger WHERE awarded_at>=date_trunc('week',now() at time zone 'UTC') AND awarded_at<date_trunc('week',now() at time zone 'UTC')+interval '7 days' GROUP BY user_id HAVING sum(amount)>0) scores`))
const members=docker(['exec','gnosis5test-redis-1','redis-cli','--raw','zrange','gnosis:leaderboard:global','0','-1','withscores']).split('\n')
const cached=new Map();for(let i=0;i<members.length;i+=2)cached.set(members[i],Number(members[i+1]))
assert(rows.length===cached.size&&rows.every(r=>cached.get(r.user_id)===r.points))
console.log('PASS exact weekly membership and scores',rows.length)
const result=sql(`select count(*) from pg_roles where rolname in ('rc_auth','rc_battle','rc_content','rc_progress','rc_xp') and (rolsuper or rolbypassrls or has_table_privilege(rolname,'xp_ledger','insert') or (rolname<>'rc_auth' and has_column_privilege(rolname,'users','password_hash','select')));
select count(*) from users u where total_xp<>coalesce((select sum(amount) from xp_ledger where user_id=u.id),0);
select count(*) from (select user_id,level_id from lesson_attempts where result->>'practice'='false' group by 1,2 having count(*)>1)t;
select count(*) from match_state where body->>'status'='settling';
select count(*) from xp_ledger x left join credit_receipts c on c.ledger_id=x.id where c.ledger_id is null or x.amount<>c.amount;`)
assert.equal(result,'0\n0\n0\n0\n0')
console.log('PASS role boundaries, balances, lesson uniqueness, settlements, receipts')
exec(['pg_amcheck','--parent-check','--heapallindexed','-U','postgres','-d','sandbox','--install-missing'])
console.log('PASS test pg_amcheck')

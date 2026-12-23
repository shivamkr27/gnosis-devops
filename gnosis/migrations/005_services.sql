REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE TABLE match_state(code text PRIMARY KEY,body jsonb NOT NULL,version int NOT NULL DEFAULT 0,updated_at timestamptz DEFAULT now());
CREATE INDEX match_pending ON match_state(updated_at) WHERE body->>'status' IN ('starting','active','settling');
GRANT SELECT ON subjects,levels TO rc_auth,rc_content,rc_progress,rc_battle;
GRANT SELECT ON users,security_questions,friendships TO rc_auth;
GRANT INSERT(username,email,password_hash),UPDATE(password_hash) ON users TO rc_auth;
GRANT INSERT ON user_progress,security_questions,friendships TO rc_auth;
GRANT SELECT(user_id,level_id) ON user_progress TO rc_auth;
GRANT UPDATE(status),DELETE ON friendships TO rc_auth;
GRANT SELECT ON questions TO rc_content;
GRANT SELECT,INSERT,UPDATE ON reviews TO rc_content;
GRANT SELECT,INSERT,UPDATE(answers,question_at) ON lesson_attempts TO rc_content;
GRANT SELECT,UPDATE(status) ON user_progress TO rc_content;
GRANT SELECT,UPDATE(result,closed_at) ON lesson_attempts TO rc_progress;
GRANT SELECT,INSERT,UPDATE ON user_progress TO rc_progress;
GRANT SELECT,INSERT,UPDATE ON daily_activity TO rc_progress;
GRANT SELECT(id,streak_count,last_active_date),UPDATE(streak_count,last_active_date) ON users TO rc_progress;
GRANT SELECT ON friendships,xp_ledger TO rc_xp;
GRANT SELECT(id,username,total_xp) ON users TO rc_xp;
GRANT SELECT,INSERT,UPDATE ON match_state TO rc_battle;
GRANT SELECT,INSERT ON battle_history TO rc_battle;
GRANT SELECT(id,battle_wins,battle_losses),UPDATE(battle_wins,battle_losses) ON users TO rc_battle;
CREATE ROLE rc_credit NOLOGIN;
GRANT SELECT(id,username,total_xp),UPDATE(total_xp) ON users TO rc_credit;
GRANT SELECT,INSERT ON xp_ledger,credit_receipts TO rc_credit;
GRANT SELECT ON lesson_attempts,battle_history TO rc_credit;
CREATE UNIQUE INDEX one_lesson_award ON lesson_attempts(user_id,level_id) WHERE result IS NOT NULL AND result->>'practice'='false';
CREATE OR REPLACE FUNCTION post_credit(kind text, reference uuid, who uuid, points integer, category text, room text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE entry uuid; spent int;
BEGIN
 IF category IS NULL OR kind IS NULL OR points IS NULL OR points<0 OR points>2000 OR NOT (
 (session_user='rc_progress' AND kind='lesson' AND category='global' AND room IS NULL AND points<=200 AND EXISTS(
 SELECT FROM lesson_attempts a WHERE a.id=reference AND a.user_id=who AND jsonb_array_length(a.answers)=10 AND a.result IS NULL
 AND points=(select sum((x->>'xpEarned')::int) from jsonb_array_elements(a.answers)x)))
 OR (session_user='rc_battle' AND kind='battle' AND EXISTS(
 SELECT FROM battle_history b,jsonb_array_elements(b.results)x WHERE b.id=reference AND b.room_code=room
 AND x->>'userId'=who::text AND (x->>'score')::int=points AND category=CASE WHEN b.type='group' THEN 'event' ELSE 'room' END))
 ) THEN RAISE EXCEPTION 'Invalid source or score'; END IF;
 PERFORM 1 FROM users WHERE id=who FOR UPDATE;
 IF category='event' THEN
 SELECT coalesce(sum(amount),0) INTO spent FROM xp_ledger WHERE user_id=who AND scope='event' AND awarded_at>=date_trunc('day',now() AT TIME ZONE 'UTC');
 points:=greatest(0,least(points,30,60-spent));
 END IF;
 INSERT INTO xp_ledger(user_id,username,amount,source,scope,room_id)
 SELECT id,username,points,kind,category,room FROM users WHERE id=who RETURNING id INTO STRICT entry;
 INSERT INTO credit_receipts VALUES(kind,reference,who,points,entry);
 UPDATE users SET total_xp=coalesce(total_xp,0)+points WHERE id=who;
END $$;
ALTER FUNCTION post_credit(text,uuid,uuid,integer,text,text) OWNER TO rc_credit;
GRANT EXECUTE ON FUNCTION post_credit(text,uuid,uuid,integer,text,text) TO rc_progress,rc_battle;

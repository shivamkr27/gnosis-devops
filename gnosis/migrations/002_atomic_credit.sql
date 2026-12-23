-- Keep legacy rows byte-for-byte intact. New request keys live separately.
CREATE TABLE lesson_attempts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES users(id), level_id uuid NOT NULL REFERENCES levels(id),
 questions jsonb NOT NULL CHECK (jsonb_array_length(questions)=10),
 answers jsonb NOT NULL DEFAULT '[]', started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 question_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 result jsonb, closed_at timestamptz
);
CREATE UNIQUE INDEX one_open_lesson ON lesson_attempts(user_id,level_id) WHERE closed_at IS NULL;
CREATE TABLE credit_receipts (
 source text NOT NULL CHECK(source IN ('lesson','battle')),
 reference_id uuid NOT NULL, user_id uuid NOT NULL REFERENCES users(id),
 amount integer NOT NULL CHECK(amount>=0), ledger_id uuid UNIQUE NOT NULL REFERENCES xp_ledger(id),
 PRIMARY KEY (source,reference_id,user_id)
);
-- The receipt, ledger and account update are always part of the caller's transaction.
CREATE FUNCTION post_credit(kind text, reference uuid, who uuid, points integer, category text, room text)
 RETURNS void LANGUAGE plpgsql AS $$
DECLARE entry uuid;
BEGIN
 IF (kind='lesson' AND (category<>'global' OR room IS NOT NULL OR points>200))
 OR (kind='battle' AND (category NOT IN ('room','event') OR room IS NULL))
 OR points IS NULL OR points<0 THEN RAISE EXCEPTION 'Invalid award'; END IF;
 INSERT INTO xp_ledger(user_id,username,amount,source,scope,room_id)
 SELECT id,username,points,kind,category,room FROM users WHERE id=who RETURNING id INTO STRICT entry;
 INSERT INTO credit_receipts VALUES(kind,reference,who,points,entry);
 UPDATE users SET total_xp=coalesce(total_xp,0)+points WHERE id=who;
END $$;
REVOKE EXECUTE ON FUNCTION post_credit(text,uuid,uuid,integer,text,text) FROM PUBLIC;
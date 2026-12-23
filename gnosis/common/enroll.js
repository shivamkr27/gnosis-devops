module.exports = (db,user)=>db.query(`
 INSERT INTO user_progress(user_id,level_id,subject_id,status)
 SELECT $1,l.id,s.id,CASE WHEN s.order_index=(SELECT min(order_index) FROM subjects) AND l.level_number=1 THEN 'unlocked' ELSE 'locked' END
 FROM levels l JOIN subjects s ON s.id=l.subject_id
 ON CONFLICT (user_id,level_id) DO NOTHING`,[user]);
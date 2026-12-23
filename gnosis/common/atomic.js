const crypto = require('node:crypto');
const uuid = x => typeof x === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(x);
function requireValue(ok,status,message) {
  if(!ok) throw Object.assign(new Error(message),{http:status});
}
function principal(req){
  const key=process.env.INTERNAL_GATEWAY_SECRET, supplied=req.get('x-gateway-secret');
  const user=req.get('x-user-id');
  requireValue(key && supplied && Buffer.byteLength(key)===Buffer.byteLength(supplied)
    && crypto.timingSafeEqual(Buffer.from(key),Buffer.from(supplied)) && uuid(user),401,'Authentication required');
  return user;
}
async function transaction(pool,fn){
  const db=await pool.connect();
  try{
    await db.query('BEGIN');
    await db.query("SET LOCAL lock_timeout='2s'");
    const result=await fn(db);
    await db.query('COMMIT');
    return result;
  }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e}
  finally{db.release()}
}
function endpoint(fn){
  return async(req,res)=>{
    try{res.json(await fn(req))}
    catch(e){
      if(!e.http) console.error('Request transaction failed',e.code||'internal');
      res.status(e.http||503).json({error:e.http?e.message:'Temporary failure. Retry the same request.'});
    }
  }
}
function validChoices(xs){
 return Array.isArray(xs)&&xs.length<=4&&xs.every(v=>typeof v==='string'&&/^[A-D]$/.test(v))&&new Set(xs).size===xs.length;
}
module.exports={uuid,requireValue,principal,transaction,endpoint,validChoices};
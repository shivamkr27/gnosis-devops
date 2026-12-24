// Runs only against the named local Phase 5 projects. No historic dump or user import.
const {fs,sha,assert,docker}=require('./tests/sandbox.cjs'),path=require('node:path')
process.chdir(__dirname)
const test=process.argv.includes('--test'),project=test?'gnosis5test':process.argv.includes('--checkout')?'gnosis51verify':'gnosis5clean',db=test?'sandbox':'gnosis'
assert(!(test && process.argv.includes('--checkout')))
const file=f=>fs.readFileSync(f,'utf8').replace(/^\uFEFF/,'')
const local=process.argv.includes('--k3s')?require('./kube-local.cjs'):null
if(local){
 assert(!test&&!process.argv.includes('--checkout'))
 local.guard()
}
const env=local?Object.fromEntries(Object.entries(JSON.parse(local.kube(['get','secret','gnosis-runtime','-o','json'])).data).map(([k,v])=>[k,Buffer.from(v,'base64').toString()])):Object.fromEntries(file(test?'.env.test':'.env').trim().split(/\r?\n/).map(l=>{const k=l.indexOf('=');return [l.slice(0,k),l.slice(k+1)]}))
function guard(service,volume){
 if(local){
  const spec=JSON.parse(local.kube(['get','deployment',service,'-o','json'])).spec.template.spec
  assert.equal(spec.volumes[0].persistentVolumeClaim.claimName,service+'-data')
  return 'deployment/'+service
 }
 const name=project+'-'+service+'-1',c=JSON.parse(docker(['inspect',name]))[0]
 assert.equal(c.Config.Labels['com.docker.compose.project'],project)
 assert.equal(c.Mounts.length,1);assert.equal(c.Mounts[0].Name,project+'_'+volume)
 assert(!Object.keys(c.HostConfig.PortBindings||{}).length)
 return name
}
const pg=guard('postgres','pg_fresh'),redis=guard('redis','redis_fresh')
const sql=q=>(local?local.kube:docker)(['exec','-i',pg,...(local?['--']:[]),'psql','-XqAt','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'],q)
function verifyBank(dir){
 const files=fs.readdirSync(dir).filter(f=>f.endsWith('.json')).sort(),manifest=JSON.parse(file(dir+'.sha256.json'))
 assert.deepEqual(files,Object.keys(manifest));assert.equal(files.length,100)
 const rows=files.flatMap(f=>{const data=fs.readFileSync(path.join(dir,f));assert.equal(sha(data),manifest[f]);return JSON.parse(data)})
 assert.equal(rows.length,5000);return rows
}
verifyBank('questions')
const bank=verifyBank('bank-reviewed'),catalog=JSON.parse(file('catalog.json'))
assert.equal(new Set(bank.map(q=>q.id)).size,5000)
assert.equal(new Set(bank.map(q=>q.question_text.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase())).size,5000)
for(const q of bank){
 const keys=q.correct_options
 assert(q.timer_seconds>0&&q.explanation.trim()&&!/^sample question/i.test(q.question_text))
 assert(keys.length&&keys.every(k=>/^[A-D]$/.test(k))&&new Set(keys).size===keys.length&&((keys.length>1)===(q.question_type==='multi_correct')))
 assert(new Set(['a','b','c','d'].map(x=>q['option_'+x].trim())).size===4)
 const l=catalog.levels.find(l=>l.id===q.level_id);assert(l&&l.level_number===q.level_number&&catalog.subjects.some(s=>s.id===l.subject_id&&s.name===q.subject_name))
}
const scripts=fs.readdirSync('migrations').filter(f=>/^\d+_.*\.sql$/.test(f)).sort().map(f=>file('migrations/'+f)).map(s=>s+'\nSET search_path TO public; SET row_security TO on;')
const digest=sha(scripts.join('\n')+JSON.stringify(catalog)+JSON.stringify(bank))
if(!process.argv.includes('--check')){
 const ready=sql("select to_regclass('public.catalog_install') is not null")==='t'
 const q=["BEGIN; SELECT pg_advisory_xact_lock(5005);"]
 if(!ready){
 assert.equal(sql("select count(*) from pg_tables where schemaname='public'"),'0')
 for(const n of ['auth','progress','xp','battle','content']){
 const secret=env['DB_'+n];assert(/^[0-9a-f]{80}$/.test(secret))
 q.push("CREATE ROLE rc_"+n+" LOGIN PASSWORD '"+secret+"';")
 }
 q.push(...scripts,"CREATE TABLE catalog_install(digest text primary key); INSERT INTO catalog_install VALUES ('"+digest+"');")
 }else assert.equal(sql('select digest from catalog_install'),digest,'catalog or schema changed: explicit migration required')
 for(const [table,rows] of Object.entries({...catalog,questions:bank})){
 const data=JSON.stringify(rows);assert(!data.includes('$catalog$')&&!data.includes('$check5$'))
 const source='jsonb_populate_recordset(NULL::public.'+table+',$catalog$'+data+'$catalog$::jsonb)'
 q.push('INSERT INTO '+table+' SELECT * FROM '+source+' ON CONFLICT (id) DO NOTHING;')
 q.push("DO $check5$ BEGIN IF EXISTS (SELECT * FROM "+source+" EXCEPT SELECT * FROM "+table+") OR (SELECT count(*) FROM "+table+")<>"+rows.length+" THEN RAISE EXCEPTION 'Catalog mismatch'; END IF; END $check5$;")
 }
 sql(q.join('\n')+'\nCOMMIT;')
 console.log(local?'k3d-gnosis':project,ready?'repeat seed, exact rows verified':'fresh initialization',digest)
}
const counts={}
for(const t of ['subjects','levels','questions','users','security_questions','xp_ledger','user_progress','daily_activity','friendships','battle_history','reviews','lesson_attempts','credit_receipts','match_state'])counts[t]=Number(sql('select count(*) from '+t))
assert.deepEqual(Object.values(counts).slice(0,3),[25,100,5000])
const keys=Number((local?local.kube:docker)(['exec',redis,...(local?['--']:[]),'redis-cli','dbsize']))
console.log(local?'k3d-gnosis':project,JSON.stringify(counts),'Redis keys',keys)
if(process.argv.includes('--empty')){assert(Object.values(counts).slice(3).every(v=>v===0));assert.equal(keys,0)}


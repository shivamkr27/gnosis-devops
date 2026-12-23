const fs=require('node:fs'),crypto=require('node:crypto'),cp=require('node:child_process'),assert=require('node:assert/strict');
const db='gnosis5test-postgres-1',sha=x=>crypto.createHash('sha256').update(x).digest('hex');
function docker(args,input,raw=false){
 const r=cp.spawnSync('docker',args,{input,maxBuffer:64e6,windowsHide:true});
 if(r.status!==0){
  const e=String(r.stderr||'');const code=e.match(/ERROR:\s+(?:[a-z ]+)|FATAL: [a-z ]+|permission denied|not running|does not exist|already exists|syntax error|connection refused|no such file/i);
  throw Error('Docker '+args[0]+' failed '+r.status+' '+(code?.[0]||'details withheld'))
 }
 return raw?r.stdout:r.stdout.toString().trim()
}
function guard(){
 const info=JSON.parse(docker(['inspect',db]))[0];
 assert.equal(info.Config.Labels['com.docker.compose.project'],'gnosis5test');
 assert.equal(info.Mounts.length,1);assert.equal(info.Mounts[0].Name,'gnosis5test_pg_fresh');
 assert.equal(Object.keys(info.HostConfig.PortBindings||{}).length,0);
 assert.equal(docker(['network','inspect','gnosis5test_default','--format','{{.Internal}}']),'true')
}
const exec=(args,input,raw)=>docker(['exec','-i',db,...args],input,raw);
const sql=q=>exec(['psql','-XqAt','-U','postgres','-d','sandbox','-v','ON_ERROR_STOP=1'],q);
module.exports={fs,sha,crypto,assert,docker,db,guard,exec,sql}

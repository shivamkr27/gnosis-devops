const cp=require('node:child_process'),assert=require('node:assert/strict')
function kube(args,input){
 const r=cp.spawnSync('kubectl',['--context','k3d-gnosis','-n','gnosis',...args],{input,encoding:'utf8',maxBuffer:64e6})
 if(r.status!==0)throw Error('Gnosis kubectl '+args[0]+' failed: '+(r.stderr.match(/(NotFound|AlreadyExists|Forbidden|connection refused|timed out|syntax error|permission denied|does not exist)/i)?.[0]||'details suppressed'))
 return r.stdout.trim()
}
function guard(){
 assert.equal(kube(['config','view','--minify','-o','jsonpath={.clusters[0].cluster.server}']),'https://127.0.0.1:16550')
 assert.equal(kube(['get','nodes','-o','name']),'node/k3d-gnosis-server-0')
}
if(require.main===module){
 guard()
 const ns=kube(['get','namespace','gnosis','--ignore-not-found','-o','name'])
 if(!ns)kube(['create','namespace','gnosis'])
 if(!kube(['get','secret','gnosis-runtime','--ignore-not-found','-o','name'])){
  assert(!kube(['get','pvc','-o','name']),'Storage exists without credentials')
  const crypto=require('node:crypto'),{privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:3072})
  const stringData={}
  for(const line of require('fs').readFileSync(__dirname+'/.env.example','utf8').split(/\r?\n/)){
   const key=line.split('=')[0].trim()
   if(/^\w+$/.test(key))stringData[key]=crypto.randomBytes(40).toString('hex')
  }
  stringData.JWT_VERIFY_KEY=publicKey.export({type:'spki',format:'der'}).toString('base64')
  stringData.JWT_SIGN_KEY=privateKey.export({type:'pkcs8',format:'der'}).toString('base64')
  kube(['create','-f','-'],JSON.stringify({apiVersion:'v1',kind:'Secret',metadata:{name:'gnosis-runtime'},immutable:true,stringData}))
 }
 console.log('Local namespace and private runtime keys ready')
}
module.exports={guard,kube}

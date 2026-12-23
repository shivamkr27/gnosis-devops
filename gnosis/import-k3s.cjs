const {spawn,execFileSync}=require('node:child_process')
const node='k3d-gnosis-server-0'
const services=JSON.parse(require('fs').readFileSync(__dirname+'/compose.yml')).services
const images=Object.keys(services).filter(n=>services[n].build).map(n=>'gnosis5clean-'+n+':latest')
const save=spawn('docker',['image','save','--platform=linux/amd64',...images],{stdio:['ignore','pipe','inherit']})
const load=spawn('docker',['exec','-i',node,'ctr','-n','k8s.io','images','import','--platform','linux/amd64','-'],{stdio:['pipe','ignore','inherit']})
save.stdout.pipe(load.stdin)
load.stdin.on('error',()=>{process.exitCode=1})
for(const p of [save,load])p.on('close',code=>{if(code)process.exitCode=1})
load.on('close',()=>{
 const refs=JSON.parse(execFileSync('docker',['exec',node,'crictl','images','-o','json'])).images.flatMap(i=>i.repoTags)
 for(const image of images)if(!refs.some(r=>r.endsWith('/'+image)))throw Error('Missing '+image)
 console.log('Verified eight local application images in K3s')
})

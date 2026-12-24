// Local single-node K3s manifests. Keep the Compose service contract in one place.
const fs=require('node:fs'),path=require('node:path')
process.chdir(__dirname)
const services=JSON.parse(fs.readFileSync('compose.yml')).services
const out='../gitops/local'
fs.mkdirSync(out,{recursive:true})
const ns='gnosis', storage=[],apps=[]
function add(list,apiVersion,kind,name,spec,extra={}){
 list.push({apiVersion,kind,metadata:{namespace:ns,name,...extra},spec})
}
for(const [name,s] of Object.entries(services)){
 const data=['postgres','redis'].includes(name),web=name==='frontend',pg=name==='postgres'
 const list=data?storage:apps,port=Number(s.environment?.PORT)||(web?8080:pg?5432:6379)
 const labels={app:name},replicas=name==='battle-service'?2:1
 const env=Object.entries(s.environment||{}).map(([name,value])=>{
  const key=value.match(/^\$\{(\w+):\?required\}$/)?.[1]
  return key?{name,valueFrom:{secretKeyRef:{name:'gnosis-runtime',key}}}:{name,value:value.replace(/\$\{GNOSIS_PORT:-18085\}/g,'18088')}
 })
 if(pg)env.push({name:'PGDATA',value:'/var/lib/postgresql/data/pgdata'})
 const probe=data?{exec:{command:s.healthcheck.test.slice(1)}}:{httpGet:{port,path:web?'/':'/health'}}
 const resources={requests:{cpu:pg?'100m':'50m',memory:pg?'128Mi':'48Mi'},limits:{cpu:pg?'1':'500m',memory:pg?'512Mi':web?'96Mi':'256Mi'}}
 const container={name,image:s.image||'gnosis5clean-'+name+':latest',imagePullPolicy:'IfNotPresent',ports:[{containerPort:port}],env,resources,
 securityContext:{allowPrivilegeEscalation:false,...(!data?{capabilities:{drop:['ALL']}}:{})},
 readinessProbe:{...probe,periodSeconds:5,timeoutSeconds:3},startupProbe:{...probe,periodSeconds:4,failureThreshold:40,timeoutSeconds:3},
 livenessProbe:{tcpSocket:{port},periodSeconds:15,failureThreshold:4}}
 const pod={automountServiceAccountToken:false,enableServiceLinks:false,securityContext:{seccompProfile:{type:'RuntimeDefault'}},containers:[container]}
 if(data){
  const claimName=name+'-data'
  add(list,'v1','PersistentVolumeClaim',claimName,{accessModes:['ReadWriteOnce'],storageClassName:'local-path',resources:{requests:{storage:pg?'2Gi':'1Gi'}}})
  pod.volumes=[{name:'data',persistentVolumeClaim:{claimName}}]
  container.volumeMounts=[{name:'data',mountPath:s.volumes[0].split(':')[1]}]
  if(s.command)container.command=s.command
 }
 add(list,'v1','Service',name,{selector:labels,ports:[{name:data?'tcp':'http',port,targetPort:port}]})
 add(list,'apps/v1','Deployment',name,{replicas,...(data?{strategy:{type:'Recreate'}}:{}),selector:{matchLabels:labels},template:{metadata:{labels},spec:pod}})
 if(['api-gateway','content-service','battle-service'].includes(name)){
 add(list,'autoscaling/v2','HorizontalPodAutoscaler',name,{scaleTargetRef:{apiVersion:'apps/v1',kind:'Deployment',name},minReplicas:replicas,maxReplicas:replicas+2,metrics:[{type:'Resource',resource:{name:'cpu',target:{type:'Utilization',averageUtilization:70}}}],behavior:{scaleDown:{stabilizationWindowSeconds:90}}})
 }
}
for(const [name,port,peers] of [['postgres',5432,['auth-service','content-service','progress-service','xp-service','battle-service']],['redis',6379,['xp-service','battle-service','notification-service']]]){
 add(storage,'networking.k8s.io/v1','NetworkPolicy',name,{podSelector:{matchLabels:{app:name}},policyTypes:['Ingress'],ingress:[{from:[{podSelector:{matchExpressions:[{key:'app',operator:'In',values:peers}]}}],ports:[{protocol:'TCP',port}]}]})
}
add(apps,'networking.k8s.io/v1','Ingress','gnosis',{ingressClassName:'traefik',rules:[{http:{paths:[{path:'/',pathType:'Prefix',backend:{service:{name:'frontend',port:{number:8080}}}}]}}]})
for(const [file,items] of Object.entries({storage,apps})){
 const content=JSON.stringify({apiVersion:'v1',kind:'List',items},null,2)+'\n'
 const dest=out+'/'+file+'.yaml'
 if(process.argv.includes('--check'))require('node:assert/strict').equal(fs.readFileSync(dest,'utf8').replaceAll('\r\n','\n'),content)
 else fs.writeFileSync(dest,content)
}

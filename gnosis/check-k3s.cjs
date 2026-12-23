const {guard,kube}=require('./kube-local.cjs')
const assert=require('node:assert/strict')
guard()
const items=kind=>JSON.parse(kube(['get',kind,'-o','json'])).items
const ds=items('deployments')
assert.equal(ds.length,10)
for(const d of ds){
 assert.equal(d.status.availableReplicas,d.spec.replicas,d.metadata.name)
 for(const c of d.spec.template.spec.containers){
  for(const key of ['cpu','memory'])assert(c.resources.requests[key]&&c.resources.limits[key],d.metadata.name)
  assert(c.startupProbe&&c.readinessProbe&&c.livenessProbe)
 }
}
const pvcs=items('pvc')
assert.equal(pvcs.length,2)
assert(pvcs.every(p=>p.status.phase==='Bound'&&p.spec.storageClassName==='local-path'))
const endpoints=items('endpointslices')
for(const service of items('services')){
 assert.equal(service.spec.type,'ClusterIP')
 assert(endpoints.some(e=>e.metadata.labels['kubernetes.io/service-name']===service.metadata.name&&e.endpoints.some(x=>x.conditions.ready)),service.metadata.name)
}
const hpa=items('hpa')
assert.equal(hpa.length,3)
for(const h of hpa)assert(h.status.conditions.some(c=>c.type==='ScalingActive'&&c.status==='True'),h.metadata.name+' metrics pending')
async function test(){
 for(const [route,type] of [['/','text/html'],['/api/health','application/json'],['/socket.io/?EIO=4&transport=polling','text/plain']]){
  const r=await fetch('http://127.0.0.1:18088'+route,{signal:AbortSignal.timeout(8000)})
  assert(r.ok&&r.headers.get('content-type').includes(type),route)
  if(route.includes('socket'))assert((await r.text()).startsWith('0{'))
 }
 console.log('PASS deployments, limits, probes, endpoints, storage, CPU metrics, Traefik, API and Socket.IO handshake')
}
test().catch(err=>{console.error(err.message);process.exitCode=1})

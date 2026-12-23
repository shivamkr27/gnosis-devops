// Render the local K3s monitoring stack. No cloud targets or external receivers.
const {guard,kube}=require('../gnosis/kube-local.cjs')
guard()
const host=JSON.parse(kube(['get','nodes','-o','json'])).items[0].status.addresses.find(x=>x.type==='InternalIP').address
const items=[],ns='monitoring',sa='/var/run/secrets/kubernetes.io/serviceaccount/'
function add(kind,name,fields={},namespace=ns){
 const apiVersion=kind.includes('Role')?'rbac.authorization.k8s.io/v1':kind==='Deployment'?'apps/v1':'v1'
 items.push({apiVersion,kind,metadata:{name,...(namespace?{namespace}:{})},...fields})
}
add('Namespace',ns,{},null)
add('Namespace','kira',{},null)
function role(name,namespace,rules,scope){
 add('ServiceAccount',name,{},namespace)
 const kind=scope?'Role':'ClusterRole'
 add(kind,name,{rules},scope)
 add(kind+'Binding',name,{roleRef:{kind,name,apiGroup:'rbac.authorization.k8s.io'},subjects:[{kind:'ServiceAccount',name,namespace}]},scope)
}
role('gnosis-scrape',ns,[{apiGroups:[''],resources:['nodes/metrics'],verbs:['get']}],null)
role('kira-reader','kira',[{apiGroups:[''],resources:['pods'],verbs:['list']},{apiGroups:['apps'],resources:['deployments'],verbs:['list']}],'gnosis')
function service(name,image,port,probe,mem,args=[],mounts={},env={},serviceAccountName,namespace=ns){
 const labels={app:name}
 const volumeMounts=[],volumes=[]
 for(const [file,data] of Object.entries(mounts)){
  const key='config-'+volumes.length,cm=name+'-'+key
  add('ConfigMap',cm,{data:{config:JSON.stringify(data)}},namespace)
  volumes.push({name:key,configMap:{name:cm}})
  volumeMounts.push({name:key,mountPath:file,subPath:'config',readOnly:true})
 }
 const c={name,image,imagePullPolicy:name==='kira'?'Never':'IfNotPresent',args,ports:[{containerPort:port}],volumeMounts,
 env:Object.entries(env).map(([name,value])=>({name,value})),
 resources:{requests:{cpu:'30m',memory:'64Mi'},limits:{cpu:'600m',memory:mem+'Mi'}},
 securityContext:{allowPrivilegeEscalation:false,capabilities:{drop:['ALL']}},
 readinessProbe:{httpGet:{port,path:probe},periodSeconds:5,timeoutSeconds:3}}
 add('Service',name,{spec:{selector:labels,ports:[{port,targetPort:port}]}},namespace)
 add('Deployment',name,{spec:{replicas:1,selector:{matchLabels:labels},template:{metadata:{labels,annotations:{'gnosis/config':require('crypto').createHash('sha256').update(JSON.stringify(mounts)).digest('hex')}},spec:{serviceAccountName,automountServiceAccountToken:!!serviceAccountName,volumes,containers:[c],enableServiceLinks:false}}}},namespace)
}
const prom={global:{scrape_interval:'15s',evaluation_interval:'15s'},alerting:{alertmanagers:[{static_configs:[{targets:['alertmanager:9093']}]}]},rule_files:['/etc/gnosis/rules.yml'],scrape_configs:[
 {job_name:'prometheus',static_configs:[{targets:['localhost:9090']}]},
 {job_name:'cadvisor',metrics_path:'/metrics/cadvisor',scheme:'https',authorization:{credentials_file:sa+'token'},tls_config:{ca_file:sa+'ca.crt'},static_configs:[{targets:[host+':10250']}],metric_relabel_configs:[{source_labels:['__name__'],regex:'container_(cpu_usage_seconds_total|memory_working_set_bytes|fs_usage_bytes)',action:'keep'}]}]}
const rules={groups:[{name:'local',rules:[
 {alert:'Watchdog',expr:'vector(1)',labels:{severity:'none'},annotations:{summary:'Local alert delivery heartbeat'}},
 {alert:'GnosisTelemetryDown',expr:'up{job="cadvisor"} == 0',for:'1m',labels:{severity:'critical'}},
 {alert:'GnosisServiceMissing',expr:'count(count by(container)(container_memory_working_set_bytes{namespace="gnosis",container!="",container!="POD"})) < 10 or absent(container_memory_working_set_bytes{namespace="gnosis"})',for:'2m',labels:{severity:'warning'}}
]}]}
service('alertmanager','prom/alertmanager:v0.28.1',9093,'/-/ready',128,['--config.file=/etc/gnosis/alert.yml','--storage.path=/alertmanager','--cluster.listen-address='],{'/etc/gnosis/alert.yml':{route:{receiver:'local',group_wait:'5s'},receivers:[{name:'local'}]}})
service('prometheus','prom/prometheus:v3.5.0',9090,'/-/ready',384,['--config.file=/etc/gnosis/prom.yml','--storage.tsdb.path=/prometheus','--storage.tsdb.retention.time=6h','--storage.tsdb.retention.size=256MB'],{'/etc/gnosis/prom.yml':prom,'/etc/gnosis/rules.yml':rules},{},'gnosis-scrape')
const queries=['sum by(container) (rate(container_cpu_usage_seconds_total{namespace="gnosis",container!="",container!="POD"}[2m]))','sum by(container)(container_memory_working_set_bytes{namespace="gnosis",container!="",container!="POD"})','up','ALERTS{alertstate="firing"}']
const dashboard={title:'Gnosis local health',uid:'gnosis-local',schemaVersion:39,refresh:'15s',time:{from:'now-15m',to:'now'},panels:queries.map((expr,i)=>({id:i+1,type:'timeseries',title:['CPU cores','Working memory','Scrape health','Firing alerts'][i],gridPos:{x:i%2*12,y:Math.floor(i/2)*9,w:12,h:9},datasource:{uid:'prom',type:'prometheus'},targets:[{expr,refId:'A'}],fieldConfig:{defaults:{unit:['cores','bytes','short','short'][i]}}}))}
service('grafana','grafana/grafana:12.3.3',3000,'/api/health',320,[],{
 '/etc/grafana/provisioning/datasources/gnosis.yaml':{apiVersion:1,datasources:[{name:'Prometheus',uid:'prom',type:'prometheus',url:'http://prometheus:9090',access:'proxy',isDefault:true}]},
 '/etc/grafana/provisioning/dashboards/local.yaml':{apiVersion:1,providers:[{name:'local',type:'file',options:{path:'/dashboards'}}]},
 '/dashboards/gnosis.json':dashboard
},{GF_AUTH_ANONYMOUS_ENABLED:'true',GF_AUTH_ANONYMOUS_ORG_ROLE:'Viewer',GF_SECURITY_DISABLE_INITIAL_ADMIN_CREATION:'true',GF_ANALYTICS_REPORTING_ENABLED:'false',GF_ANALYTICS_CHECK_FOR_UPDATES:'false',GF_PLUGINS_PREINSTALL_DISABLED:'true'})
if(process.argv.includes('--kira'))service('kira','gnosis-kira:local',8501,'/_stcore/health',512,[],{},{PROMETHEUS_URL:'http://prometheus.monitoring.svc.cluster.local:9090',GNOSIS_NAMESPACE:'gnosis',KIRA_OFFLINE:'1'},'kira-reader','kira')
require('child_process').execFileSync('kubectl',['--context','k3d-gnosis','apply','--server-side','-f','-'],{input:JSON.stringify({kind:'List',apiVersion:'v1',items}),stdio:['pipe','inherit','inherit']})

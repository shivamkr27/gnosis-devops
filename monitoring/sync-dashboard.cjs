// One explicit local sync. No automated reconciliation, cloud credentials or pruning.
const {guard}=require('../gnosis/kube-local.cjs'),cp=require('node:child_process')
guard()
const sha=process.argv[2]
if(!/^[0-9a-f]{40}$/.test(sha||''))throw Error('Pass the reviewed commit SHA')
const repo='https://github.com/shivamkr27/gnosis-devops.git'
const remote=cp.execFileSync('git',['ls-remote',repo,'refs/heads/recovery/gnosis-v2'],{encoding:'utf8'})
if(remote.split('\t')[0]!==sha)throw Error('Remote review branch changed')
const namespace='argocd',name='gnosis-dashboard',destination={server:'https://kubernetes.default.svc',namespace:'monitoring'}
function kubectl(args,input){
 return cp.execFileSync('kubectl',['--context','k3d-gnosis','-n',namespace,...args],{encoding:'utf8',input})
}
function apply(kind,spec){
 const obj={apiVersion:'argoproj.io/v1alpha1',kind,metadata:{namespace,name},spec}
 kubectl(['apply','-f','-'],JSON.stringify(obj))
}
apply('AppProject',{sourceRepos:[repo],destinations:[destination],clusterResourceWhitelist:[],namespaceResourceWhitelist:[{group:'',kind:'ConfigMap'}]})
apply('Application',{project:name,source:{repoURL:repo,targetRevision:sha,path:'gitops/dashboard'},destination})
kubectl(['patch','application',name,'--type=merge','-p',JSON.stringify({operation:{initiatedBy:{username:'local-operator'},sync:{revision:sha,prune:false}}})])
console.log('Requested local dashboard sync',sha)

# Requires the local k3d-gnosis context and the accepted gnosis5clean images.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$env:KUBECONFIG = Join-Path $HOME '.gnosis-k3d/config'
function Invoke-GnosisLocalCommand {
  param([string]$Program,[string[]]$Arguments)
  & $Program @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Program failed" }
}
if ((kubectl config current-context) -ne 'k3d-gnosis') { throw 'Local cluster required' }
Invoke-GnosisLocalCommand node @('render-k3s.cjs','--check')
Invoke-GnosisLocalCommand node @('kube-local.cjs')
Invoke-GnosisLocalCommand kubectl @('apply','--dry-run=server','--validate=strict','-k','../gitops/local')
Invoke-GnosisLocalCommand node @('import-k3s.cjs')
Invoke-GnosisLocalCommand kubectl @('apply','-f','../gitops/local/storage.yaml')
foreach ($db in 'postgres','redis') {
  Invoke-GnosisLocalCommand kubectl @('-n','gnosis','rollout','status',"deployment/$db",'--timeout=180s')
}
Invoke-GnosisLocalCommand node @('init.cjs','--k3s')
Invoke-GnosisLocalCommand kubectl @('apply','-f','../gitops/local/apps.yaml')
Invoke-GnosisLocalCommand kubectl @('-n','gnosis','wait','deployment','--all','--for=condition=Available','--timeout=180s')
foreach ($target in 'api-gateway','battle-service','content-service') {
  Invoke-GnosisLocalCommand kubectl @('-n','gnosis','wait',"hpa/$target",'--for=condition=ScalingActive','--timeout=120s')
}
Invoke-GnosisLocalCommand node @('check-k3s.cjs')

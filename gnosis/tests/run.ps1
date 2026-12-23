Set-Location (Split-Path $PSScriptRoot -Parent)
$ErrorActionPreference='Stop'
New-Item -ItemType Directory -Force acceptance41 | Out-Null
function Invoke-GnosisRegression([string]$CaseName,[string[]]$NodeArgs) {
  node @NodeArgs | Tee-Object -FilePath ("acceptance41/reg-"+$CaseName+".log")
  if ($LASTEXITCODE -ne 0) { throw "$CaseName failed" }
  Write-Output "$CaseName exit $LASTEXITCODE"
}
Invoke-GnosisRegression 'browser' @('tests/rehearse.cjs','browser')
Invoke-GnosisRegression 'practice' @('tests/browser-practice.cjs','browser')
Invoke-GnosisRegression 'battle' @('tests/rehearse.cjs','battle')
Invoke-GnosisRegression 'lesson' @('tests/rehearse.cjs','lesson')
Invoke-GnosisRegression 'policy' @('tests/policy-tests.cjs')
Invoke-GnosisRegression 'interrupt' @('tests/interrupt.cjs')
Invoke-GnosisRegression 'resilience' @('tests/resilience.cjs')
Start-Sleep -Seconds 6
Invoke-GnosisRegression 'verify' @('tests/verify.cjs')
node init.cjs --check --empty | Tee-Object acceptance41/final-empty.txt

if ($LASTEXITCODE -ne 0) { throw "Clean verification failed" }

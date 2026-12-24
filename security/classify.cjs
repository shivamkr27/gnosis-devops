// node security/classify.cjs <baseline> <amd64> <arm64>
// Scan inputs use <service>.trivy.json and corresponding Syft <service>.spdx.json.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const [before, amd64, arm64] = process.argv.slice(2)
assert(before && amd64 && arm64)
const names = ['api-gateway','auth-service','content-service','progress-service','xp-service','battle-service','notification-service','frontend']
const services = new Map()
const rows = [['scan','image','image_id','type','package','installed','CVE','severity','fixed_versions','path_or_package','exposure_inference','exploitability','mitigation_or_residual_risk']]
const totals = [['scan','image','image_id','HIGH','CRITICAL','secret_findings','SBOM_packages']]
const key = (n,v) => [n,v.PkgName,v.VulnerabilityID].join('/')
let failed = false
const read = (dir,name) => JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'))
function exposure(v) {
  const p = v.PkgPath || ''
  if (p.includes('/lib/node_modules/npm/')) return 'npm CLI dependency, not called by service entrypoint'
  if (v.PkgName === 'nodemailer') return 'feedback SMTP path, disabled locally'
  if (['body-parser','proxy-addr','ip-address','http-proxy-middleware'].includes(v.PkgName)) return 'HTTP request processing'
  if (['socket.io-parser','engine.io','ws'].includes(v.PkgName)) return 'realtime connection or frame handling'
  if (['axios','form-data','follow-redirects'].includes(v.PkgName)) return 'outbound HTTP client, input control unverified'
  return p ? 'runtime dependency, reachability unverified' : 'Alpine package, affected function use unverified'
}
for (const [scan,dir] of [['amd64',amd64],['arm64',arm64],['baseline-amd64',before]]) {
  const baseline = dir === before
  const distinct = new Set()
  for (const n of names) {
    const report = read(dir,n+'.trivy.json')
    const sbom = read(dir,n+'.spdx.json')
    assert(report.ArtifactName.includes(n) && report.Metadata.ImageID && sbom.packages.length)
    assert(report.Results.some(r=>r.Class==='os-pkgs'))
    if(n!=='frontend') assert(report.Results.some(r=>r.Type==='node-pkg'))
    if(!baseline) {
      assert(!sbom.packages.some(p=>p.name==='promzard'||p.name==='npm'),n+' ships npm tooling')
      assert.equal(report.Metadata.ImageConfig.architecture,scan)
    }
    let high=0, critical=0, secrets=0
    for(const r of report.Results){
      secrets += (r.Secrets||[]).length
      for(const v of r.Vulnerabilities||[]){
        if(!['HIGH','CRITICAL'].includes(v.Severity)) continue
        if(v.Severity==='HIGH') high++; else critical++
        distinct.add(v.VulnerabilityID)
        if(!baseline) services.set(key(n,v),true)
        const risk = !baseline ? 'Release blocked, affected component remains' :
          services.has(key(n,v)) ? 'Still reported in a candidate' :
          v.PkgName==='promzard' ? 'No upstream fix listed. Removed npm from final images. Build stage still includes npm, use trusted locked inputs only.' :
          'Not detected in either replacement image. Running older images remain exposed until rollout.'
        rows.push([scan,n,report.Metadata.ImageID,r.Type,v.PkgName,v.InstalledVersion,v.VulnerabilityID,v.Severity,v.FixedVersion||'none listed',
          v.PkgPath?'/'+v.PkgPath:v.PkgIdentifier?.PURL||v.PkgID,exposure(v),'unverified, scanner match only',risk])
      }
    }
    totals.push([scan,n,report.Metadata.ImageID,high,critical,secrets,sbom.packages.length])
    if(!baseline && high+critical+secrets) failed=true
  }
  console.log(scan,distinct.size,'unique HIGH/CRITICAL')
}
for(const [file,data] of [['findings.csv',rows],['image-counts.csv',totals]]){
  const csv=data.map(row=>row.map(s=>'"'+String(s).replaceAll('"','""')+'"').join(',')).join('\n')
  fs.writeFileSync(path.join(__dirname,file),csv+'\n')
}
if(failed) process.exitCode=1

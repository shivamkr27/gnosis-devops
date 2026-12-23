const fs=require('fs'),crypto=require('crypto'),assert=require('node:assert/strict')
process.chdir(__dirname)
for(const dir of ['questions','bank-reviewed']){
 const hashes=JSON.parse(fs.readFileSync(dir+'.sha256.json','utf8').replace(/^\uFEFF/,''))
 const names=fs.readdirSync(dir).filter(n=>n.endsWith('.json')).sort()
 assert.deepEqual(names,Object.keys(hashes))
 assert.equal(names.length,100)
 let total=0
 for(const name of names){
  const raw=fs.readFileSync(dir+'/'+name)
  assert.equal(crypto.createHash('sha256').update(raw).digest('hex'),hashes[name])
  const rows=JSON.parse(raw);assert.equal(rows.length,50);total+=rows.length
 }
 assert.equal(total,5000);console.log(dir,total,'verified')
}

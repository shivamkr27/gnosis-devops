const fs=require('fs'),crypto=require('crypto')
const config=fs.readFileSync('compose.yml','utf8')
const keys=[...new Set([...config.matchAll(/\$\{(\w+)/g)].map(x=>x[1]).filter(k=>k!=="GNOSIS_PORT"))]
const {privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:3072})
const jwt={JWT_VERIFY_KEY:publicKey.export({type:'spki',format:'der'}),JWT_SIGN_KEY:privateKey.export({type:'pkcs8',format:'der'})}
fs.writeFileSync(process.argv.includes('--test')?'.env.test':'.env',keys.map(k=>k+'='+(jwt[k]?jwt[k].toString('base64'):crypto.randomBytes(40).toString('hex'))).join('\n')+'\n',{flag:'wx',mode:0o600})


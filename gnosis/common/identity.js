const crypto=require('node:crypto');
const verify=crypto.createPublicKey({key:Buffer.from(process.env.JWT_VERIFY_KEY,'base64'),type:'spki',format:'der'});
const options={issuer:'gnosis-auth',audience:'gnosis-web',algorithms:['RS256']};
module.exports={verify,options};

const {createHash}=require('node:crypto');
function accountVersion(user){
 return createHash('sha256').update(JSON.stringify(['id','name','email','team','role','disabled','revoked_before','governance_state','identity_source'].map(key=>user[key]??null))).digest('hex');
}
module.exports={accountVersion};

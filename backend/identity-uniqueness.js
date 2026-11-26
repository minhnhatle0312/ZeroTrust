// Local collision checks never establish an identity link.
function assertIdentityUnique(store,{username,email},exceptId='') {
  for(const [column,value] of [['username',username],['email',email]]) {
    if(value===undefined||value===null||value==='')continue;
    if(typeof value!=='string'||value!==value.trim()||/[\u0000-\u001f\u007f]/.test(value))
      throw Object.assign(new Error('Thông tin danh tính không hợp lệ.'),{status:400,code:'INVALID_IDENTITY'});
    if(store.one(`SELECT id FROM staff WHERE lower(trim(${column}))=lower(?) AND id<>?`,value,exceptId))
      throw Object.assign(new Error('Danh tính trùng hồ sơ hiện có; cần đối chiếu thủ công.'),{
        status:409,code:'DIRECTORY_CONFLICT',directoryReason:column==='email'?'EMAIL_COLLISION':'USERNAME_COLLISION'});
  }
}
module.exports={assertIdentityUnique};

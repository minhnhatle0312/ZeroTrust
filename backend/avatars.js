const {normalizePng}=require('./avatar-png');
const fs=require('node:fs'),path=require('node:path');
function isolatedStorage(store,avatarDatabase){
 const file=store.one("SELECT file FROM pragma_database_list WHERE name='main'")?.file;
 if(avatarDatabase){
   try{return !!file && path.resolve(file)===avatarDatabase && fs.realpathSync(file)===avatarDatabase && fs.statSync(file).nlink===1;}catch{return false;}
 }
 if(file==='')return true; // Test-owned in-memory database.
 if(!file)return false;
 const root=path.resolve('D:/ZeroTrust - Copy/.local/copy-dev');
 const inside=value=>{const relative=path.relative(root,value);return relative!==''&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative);};
 try{return inside(path.resolve(file))&&inside(fs.realpathSync(file))&&fs.realpathSync(root)===root;}catch{return false;}
}
function installSchema(db){db.exec(`CREATE TABLE employee_avatars (
 staff_id TEXT PRIMARY KEY REFERENCES staff(id), image BLOB CHECK(image IS NULL OR length(image)<=262144),
 revision INTEGER NOT NULL, window_start INTEGER NOT NULL, uploads INTEGER NOT NULL,
 updated_at TEXT NOT NULL);`);}
function registerAvatars(app,{store,avatarDatabase,send,mutate,fields,reject,now}) {
 function row(req){
  if(!isolatedStorage(store,avatarDatabase))reject(503,'AVATAR_STORAGE_NOT_ISOLATED',avatarDatabase?'Kho ảnh phải nằm trong vùng dữ liệu LAN đã xác minh.':'Kho ảnh phải nằm trong vùng dữ liệu copy-dev riêng.');
  if(!store.one("SELECT name FROM sqlite_schema WHERE type='table' AND name='employee_avatars'"))reject(503,'AVATAR_SCHEMA_PENDING','Kho ảnh đang chờ migration được phê duyệt.');
  return store.one('SELECT * FROM employee_avatars WHERE staff_id=?',req.staff.id);
 }
 const view=value=>({revision:value?.revision||0,image:value?.image?'data:image/png;base64,'+Buffer.from(value.image).toString('base64'):null});
 app.get('/api/me/avatar',(req,res)=>send(req,res,200,view(row(req)),'AVATAR_READ'));
 function write(remove){return (req,res)=>{
  fields(req.body,remove?['revision']:['revision','image']);
  if(!Number.isSafeInteger(req.body.revision)||req.body.revision<0)reject(400,'INVALID_AVATAR_VERSION','Cần phiên bản ảnh hiện tại.');
  const current=row(req),time=now().getTime();
  if((current?.revision||0)!==req.body.revision)reject(409,'AVATAR_CONFLICT','Ảnh đã thay đổi. Tải lại trước khi cập nhật.');
  if(!remove&&current&&time-current.window_start<3600000&&current.uploads>=5)reject(429,'AVATAR_RATE_LIMIT','Tối đa 5 lần tải ảnh mỗi giờ.');
  const image=remove?null:normalizePng(req.body.image);
  mutate(req,res,remove?'AVATAR_DELETED':'AVATAR_UPDATED',()=>{
   const latest=row(req);
   if((latest?.revision||0)!==req.body.revision)reject(409,'AVATAR_CONFLICT','Ảnh đã thay đổi.');
   const sameWindow=latest&&time-latest.window_start<3600000;
   store.run(`INSERT INTO employee_avatars(staff_id,image,revision,window_start,uploads,updated_at)
    VALUES(?,?,?,?,?,?) ON CONFLICT(staff_id) DO UPDATE SET image=excluded.image,revision=excluded.revision,
    window_start=excluded.window_start,uploads=excluded.uploads,updated_at=excluded.updated_at`,
    req.staff.id,image,req.body.revision+1,sameWindow?latest.window_start:time,(sameWindow?latest.uploads:0)+(remove?0:1),now().toISOString());
   // Replacing/deleting the blob is atomic with audit; no orphan filesystem objects.
   return view(row(req));
  });
 };}
 app.post('/api/me/avatar',write(false));
 app.delete('/api/me/avatar',write(true));
}
module.exports={installSchema,registerAvatars};

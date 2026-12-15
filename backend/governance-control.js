const {randomUUID}=require('node:crypto');
const scopes=['personnel','access','devices','directory','response'];
function installSchema(db){
 db.exec(`CREATE TABLE IF NOT EXISTS governance_tasks (
 id TEXT PRIMARY KEY,kind TEXT NOT NULL,reference_id TEXT NOT NULL,owner_id TEXT NOT NULL REFERENCES staff(id),
 due_at TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'open',note TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,
 created_by TEXT NOT NULL REFERENCES staff(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 UNIQUE(kind,reference_id));
 CREATE TABLE IF NOT EXISTS device_recovery_requests (
 id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES staff(id),note TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'pending',
 reviewer_id TEXT,verification TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE UNIQUE INDEX IF NOT EXISTS recovery_one_pending ON device_recovery_requests(user_id) WHERE state='pending';
 CREATE TABLE IF NOT EXISTS admin_mandates (
 id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES staff(id),scopes_json TEXT NOT NULL,expires_at TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending',creator_id TEXT NOT NULL REFERENCES staff(id),reviewer_id TEXT,
 note TEXT NOT NULL,created_at TEXT NOT NULL,reviewed_at TEXT);
 CREATE TABLE IF NOT EXISTS restricted_admins(user_id TEXT PRIMARY KEY REFERENCES staff(id));
 CREATE TABLE IF NOT EXISTS mutation_receipts(owner_id TEXT NOT NULL,request_key TEXT NOT NULL,path TEXT NOT NULL,state TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(owner_id,request_key));
 CREATE TABLE IF NOT EXISTS governance_reminders(task_id TEXT NOT NULL,day TEXT NOT NULL,PRIMARY KEY(task_id,day));`);
}
function installed(store){return !!store.one("SELECT 1 FROM sqlite_schema WHERE name='governance_tasks'");}
function scopeFor(path){
 if(path.startsWith('/api/security/control/recoveries'))return 'devices';
 if(path.startsWith('/api/security/control/mandates'))return 'authority';
 if(path.startsWith('/api/admin/users'))return /devices|recovery/.test(path)?'devices':/security|actions|remediate|sessions/.test(path)?'response':'personnel';
 if(path.startsWith('/api/security/governance/workflows'))return 'personnel';
 if(path.startsWith('/api/governance/requests'))return 'access';
 if(path==='/api/security/directory/sync')return 'directory';
 if(path.startsWith('/api/security/'))return 'response';
 return null;
}
function enforceScope(store,req,reject,now){
 if(req.method==='GET'||req.staff.role!=='admin'||!installed(store))return;
 const scope=scopeFor(req.originalUrl.split('?')[0]);if(!scope)return;
 if(!store.one('SELECT 1 FROM restricted_admins WHERE user_id=?',req.staff.id))return;
 if(scope==='authority')reject(403,'ADMIN_SCOPE_REQUIRED','Admin theo nhiệm vụ không được quản lý nhiệm vụ quản trị.');
 const grants=store.all("SELECT scopes_json FROM admin_mandates WHERE user_id=? AND state='approved' AND expires_at>?",req.staff.id,now().toISOString());
 if(!grants.some(r=>JSON.parse(r.scopes_json).includes(scope)))reject(403,'ADMIN_SCOPE_REQUIRED','Nhiệm vụ quản trị chưa được cấp hoặc đã hết hạn.');
 const age=Math.floor(now().getTime()/1000)-req.claims.auth_time;
 if(!req.claims.amr?.includes('otp')||!Number.isFinite(age)||age< -30||age>300)reject(401,'REAUTH_REQUIRED','Thao tác quản trị tạm thời cần OTP trong 5 phút gần nhất.');
}
function registerControl(app,c){
 const {store,identity,roles,send,mutate,fields,reject,text,now,readiness}=c;
 const stamp=()=>now().toISOString(),security=roles('admin','auditor'),admin=roles('admin');
 function fresh(req){const age=now().getTime()/1000-req.claims.auth_time;if(!req.claims.amr?.includes('otp')||!Number.isFinite(age)||age< -30||age>300)reject(401,'REAUTH_REQUIRED','Cần xác thực OTP trong 5 phút gần nhất cho thao tác này.');}
 const ready=(_req,_res,next)=>{if(!installed(store))reject(503,'GOVERNANCE_MIGRATION_REQUIRED','Cần cập nhật schema quản trị trước khi dùng.');next();};
 const user=id=>{const u=store.one('SELECT * FROM staff WHERE id=?',id);if(!u)reject(404,'NOT_FOUND','Không tìm thấy tài khoản.');return u;};
 const deadline=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)>now().getTime()&&Date.parse(v)<=now().getTime()+90*86400000;
 app.get('/api/security/control',security,ready,(req,res)=>send(req,res,200,{
  tasks:store.all('SELECT t.*,s.username AS owner FROM governance_tasks t JOIN staff s ON s.id=t.owner_id ORDER BY t.state,t.due_at LIMIT 200').map(t=>({...t,overdue:t.state!=='closed'&&t.due_at<stamp()})),
  recoveries:store.all('SELECT r.id,r.user_id,r.note,r.state,r.created_at,s.username FROM device_recovery_requests r JOIN staff s ON s.id=r.user_id ORDER BY r.created_at DESC LIMIT 100'),
  reviewers:store.all("SELECT id,username,role FROM staff WHERE role IN ('admin','auditor') AND disabled=0 AND governance_state='active' ORDER BY username"),
  mandates:req.staff.role==='admin'?store.all('SELECT m.*,s.username FROM admin_mandates m JOIN staff s ON s.id=m.user_id ORDER BY m.created_at DESC LIMIT 100').map(m=>({...m,scopes:JSON.parse(m.scopes_json),scopes_json:undefined,effective:m.state==='approved'&&m.expires_at>stamp()})):[],scopes,observedAt:stamp()
 }));
 app.post('/api/security/control/tasks',security,ready,(req,res)=>{
  fields(req.body,['kind','referenceId','ownerId','dueAt','note']);const b=req.body;
  const tables={review:'access_reviews',incident:'alerts',lifecycle:'lifecycle_workflows'};
  if(!Object.hasOwn(tables,b.kind)||!text(b.referenceId,1,100)||!deadline(b.dueAt)||!text(b.note,10,500))reject(400,'INVALID_TASK','Cần đối tượng, hạn trong 90 ngày và lý do 10–500 ký tự.');
  if(!store.one('SELECT id FROM '+tables[b.kind]+' WHERE id=?',b.referenceId))reject(404,'NOT_FOUND','Không tìm thấy đối tượng nguồn.');
  const owner=user(b.ownerId);if(!['admin','auditor'].includes(owner.role)||owner.disabled||owner.governance_state!=='active')reject(400,'INVALID_OWNER','Người phụ trách cần đang hoạt động và có quyền Security.');
  mutate(req,res,'GOVERNANCE_TASK_ASSIGNED',()=>{
   if(store.one('SELECT id FROM governance_tasks WHERE kind=? AND reference_id=?',b.kind,b.referenceId))reject(409,'TASK_EXISTS','Đã có việc xử lý cho đối tượng này.');
   const id=randomUUID();store.run('INSERT INTO governance_tasks(id,kind,reference_id,owner_id,due_at,note,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',id,b.kind,b.referenceId,owner.id,new Date(b.dueAt).toISOString(),b.note.trim(),req.staff.id,stamp(),stamp());
   store.notify({userId:owner.id,title:'Bạn được giao việc quản trị',body:b.note.trim(),section:'control',time:stamp()});return {id,message:'Đã giao việc và thông báo người phụ trách.'};
  },201);
 });
 app.post('/api/security/control/tasks/:id',security,ready,(req,res)=>{
  fields(req.body,['state','version','note']);const b=req.body;
  if(!['open','investigating','closed'].includes(b.state)||!Number.isSafeInteger(b.version)||!text(b.note,10,500))reject(400,'INVALID_TASK','Cần trạng thái, phiên bản và lý do.');
  mutate(req,res,'GOVERNANCE_TASK_UPDATED',()=>{
   const t=store.one('SELECT * FROM governance_tasks WHERE id=?',req.params.id);if(!t)reject(404,'NOT_FOUND','Không tìm thấy việc.');
   if(t.owner_id!==req.staff.id&&req.staff.role!=='admin')reject(403,'NOT_OWNER','Chỉ người phụ trách hoặc admin được xử lý.');
   if(t.version!==b.version)reject(409,'TASK_CONFLICT','Việc vừa thay đổi; hãy tải lại.');
   if(b.state==='closed'){
    if(t.kind==='review'){
     const review=store.one('SELECT complete FROM access_reviews WHERE id=?',t.reference_id);
     const pending=store.one("SELECT COUNT(*) AS n FROM access_review_items i LEFT JOIN access_requests a ON a.id=i.grant_id WHERE i.review_id=? AND (i.recommendation IS NULL OR i.recommendation='investigate' OR (i.recommendation='revoke' AND (i.grant_id IS NULL OR a.id IS NULL OR (a.state='approved' AND a.expires_at>?))))",t.reference_id,stamp()).n;
     if(!review?.complete||pending)reject(409,'REVIEW_INCOMPLETE','Còn kết luận/bằng chứng thu hồi chưa hoàn tất hoặc ảnh chụp chưa đầy đủ.');
    }
    if(t.kind==='lifecycle'&&store.one('SELECT state FROM lifecycle_workflows WHERE id=?',t.reference_id)?.state!=='synced')reject(409,'LIFECYCLE_INCOMPLETE','Quy trình chưa đồng bộ hoàn tất.');
    if(t.kind==='incident'){
     const row=store.one('SELECT * FROM alerts WHERE id=?',t.reference_id);
     if(!row||!require('./incidents').detail(store,row).resolution.verified)reject(409,'INCIDENT_INCOMPLETE','Cần hoàn tất sự cố bằng luồng kiểm chứng trước.');
    }
   }
   store.run('UPDATE governance_tasks SET state=?,note=?,version=version+1,updated_at=? WHERE id=?',b.state,b.note.trim(),stamp(),t.id);return {message:'Đã cập nhật công việc.'};
  });
 });
 app.get('/api/security/control/health',security,async(req,res)=>{
  const health=await readiness();let directory;
  try{directory=await app.locals.directory.observe();}catch{directory={available:false};}
  let backup={status:'unknown',restoreVerified:false},certificate={status:'unknown'};
  const fs=require('node:fs'),path=require('node:path'),root=path.resolve(__dirname,'../.local/copy-dev');
  try{const b=JSON.parse(fs.readFileSync(path.join(root,'backups/latest.json'),'utf8'));backup={status:b.encrypted?'encrypted':'unknown',createdAt:b.createdAt,restoreVerified:false,components:b.components};}catch{}
  try{const cert=new(require('node:crypto').X509Certificate)(fs.readFileSync(path.join(root,'lan/server-chain.pem')));certificate={status:Date.parse(cert.validTo)>now().getTime()?'valid':'expired',expiresAt:new Date(cert.validTo).toISOString(),daysRemaining:Math.floor((Date.parse(cert.validTo)-now().getTime())/86400000)};}catch{}
  send(req,res,200,{...health,directory,collector:app.locals.identityCollector?.state||null,audit:app.locals.centralAudit?.health(),certificate,
   partialActions:store.one("SELECT COUNT(*) AS n FROM actions WHERE state IN ('pending','partial')").n,
   schemaReady:installed(store),backup});
 });
 app.get('/api/security/control/reconcile/:id',security,async(req,res)=>{
  const u=user(req.params.id);let remote,sessions,source=null;
  try{[remote,sessions]=await Promise.all([identity.inspectUser(u.id),identity.sessions(u.id)]);
   if(u.identity_source==='ldap')source=await identity.directoryUser(app.locals.identityBindings.subject(u.id),app.locals.directory.configuration.mappings.map(m=>m.keycloakPath));
  }catch{reject(503,'IDENTITY_UNAVAILABLE','Chưa đọc được nguồn IAM; không suy ra tài khoản đã bị xóa.');}
  const differences=[];if(remote.enabled===!!u.disabled)differences.push('Trạng thái khóa không khớp');
  if(!remote.roles.includes(u.role)||remote.roles.length!==1)differences.push('Vai trò không khớp duy nhất');
  if(remote.identitySource!==u.identity_source)differences.push('Nguồn danh tính không khớp');
  if(u.identity_source==='ldap'&&u.directory_status!=='active')differences.push('Danh bạ LDAP chưa ở trạng thái hoạt động');
  if(source&&source.team!==u.team)differences.push('Phòng ban LDAP không khớp ứng dụng');
  if(source&&(source.providerId!==app.locals.directory.providerId||source.sourceStatus!=='active'))differences.push('Provider/trạng thái nguồn LDAP cần đối chiếu');
  const grants=store.one("SELECT COUNT(*) AS n FROM access_requests WHERE user_id=? AND state='approved' AND expires_at>?",u.id,stamp()).n;
  const devices=store.one("SELECT COUNT(*) AS n FROM devices WHERE owner_staff_id=? AND status<>'revoked'",u.id).n;
  send(req,res,200,{username:u.username,local:{role:u.role,disabled:!!u.disabled,source:u.identity_source,directoryStatus:u.directory_status,syncedAt:u.directory_synced_at},remote:{enabled:remote.enabled,roles:remote.roles,source:remote.identitySource},differences,
   offboarding:{accountLocked:!!u.disabled&&!remote.enabled,sessionsEnded:sessions.length===0,grantsRevoked:grants===0,devicesRevoked:devices===0},observedAt:stamp(),note:'Chỉ đọc hiện trạng; sửa tại nguồn và dùng quy trình đồng bộ/vòng đời đã kiểm soát.'});
 });
 app.get('/api/me/device-recovery',ready,(req,res)=>send(req,res,200,{items:store.all('SELECT id,note,state,created_at,updated_at FROM device_recovery_requests WHERE user_id=? ORDER BY created_at DESC LIMIT 20',req.staff.id)}));
 app.post('/api/me/device-recovery',ready,(req,res)=>{
  if(req.staff.role==='admin')reject(403,'PROTECTED_ADMIN','Tài khoản admin cần quy trình khôi phục riêng.');
  fields(req.body,['note']);if(!text(req.body.note,10,500))reject(400,'INVALID_RECOVERY','Cần lý do 10–500 ký tự, không chứa mật khẩu/OTP.');
  mutate(req,res,'DEVICE_RECOVERY_REQUESTED',()=>{
   if(store.one("SELECT id FROM device_recovery_requests WHERE user_id=? AND state='pending'",req.staff.id))reject(409,'RECOVERY_PENDING','Đã có yêu cầu đang chờ.');
   const id=randomUUID();store.run('INSERT INTO device_recovery_requests(id,user_id,note,created_at,updated_at) VALUES(?,?,?,?,?)',id,req.staff.id,req.body.note.trim(),stamp(),stamp());
   store.notify({audience:'security',title:'Yêu cầu khôi phục thiết bị',body:req.staff.username,section:'control',time:stamp()});return {id,message:'Đã gửi yêu cầu xác minh cho quản trị viên; khóa cũ chưa được thay đổi.'};
  },201);
 });
 app.post('/api/security/control/recoveries/:id',admin,ready,async(req,res)=>{
  fresh(req);
  fields(req.body,['decision','verification']);if(!['approve','reject'].includes(req.body.decision)||!text(req.body.verification,10,200))reject(400,'INVALID_RECOVERY','Cần quyết định và tham chiếu xác minh, không nhập bí mật.');
  const r=store.one('SELECT * FROM device_recovery_requests WHERE id=?',req.params.id);if(!r)reject(404,'NOT_FOUND','Không tìm thấy yêu cầu.');
  if(r.user_id===req.staff.id)reject(403,'SELF_APPROVAL','Không tự duyệt khôi phục.');
  await identity.managementTarget(r.user_id);
  mutate(req,res,'DEVICE_RECOVERY_REVIEWED',()=>{
   const owner=user(r.user_id);if(owner.role==='admin'||owner.disabled||owner.governance_state!=='active')reject(403,'PROTECTED_ADMIN','Không khôi phục thiết bị của tài khoản quản trị hoặc tài khoản bị chặn bằng luồng này.');
   if(store.one('SELECT state FROM device_recovery_requests WHERE id=?',r.id).state!=='pending')reject(409,'RECOVERY_CHANGED','Yêu cầu đã được xử lý.');
   if(req.body.decision==='approve'){
    const registry=require('./devices').createDeviceRegistry(store);
    for(const d of registry.list(r.user_id).filter(d=>d.status!=='revoked'))registry.revoke(r.user_id,d.id,{version:d.version});
    if(require('./device-policy').installed(store.db))store.run('DELETE FROM attendance_primary_devices WHERE owner=?',r.user_id);
   }
   store.run('UPDATE device_recovery_requests SET state=?,reviewer_id=?,verification=?,updated_at=? WHERE id=?',req.body.decision==='approve'?'approved':'rejected',req.staff.id,req.body.verification.trim(),stamp(),r.id);
   store.notify({userId:r.user_id,title:'Yêu cầu thiết bị đã được xử lý',body:req.body.decision==='approve'?'Khóa thiết bị cũ đã thu hồi. Đăng ký và liên kết thiết bị mới trong Thiết bị của tôi.':'Yêu cầu chưa được chấp thuận; liên hệ quản trị để xác minh.',section:'devices',time:stamp()});return {message:'Đã xử lý yêu cầu. Không tự cấp khóa mới hoặc bỏ qua đăng ký thiết bị.'};
  });
 });
 app.post('/api/security/control/mandates',admin,ready,(req,res)=>{
  fields(req.body,['userId','scopes','expiresAt','note']);const b=req.body,u=user(b.userId);
  if(u.role!=='admin'||u.disabled||!Array.isArray(b.scopes)||!b.scopes.length||b.scopes.some(s=>!scopes.includes(s))||!deadline(b.expiresAt)||Date.parse(b.expiresAt)>now().getTime()+8*3600000||!text(b.note,10,500))reject(400,'INVALID_MANDATE','Chọn admin đang hoạt động, phạm vi và thời hạn tối đa 8 giờ.');
  mutate(req,res,'ADMIN_MANDATE_REQUESTED',()=>{const id=randomUUID();store.run('INSERT INTO admin_mandates(id,user_id,scopes_json,expires_at,creator_id,note,created_at) VALUES(?,?,?,?,?,?,?)',id,u.id,JSON.stringify([...new Set(b.scopes)]),new Date(b.expiresAt).toISOString(),req.staff.id,b.note.trim(),stamp());return {id,message:'Chờ admin độc lập duyệt. Khi được duyệt, tài khoản chuyển sang quản trị theo phạm vi và thời hạn.'};},201);
 });
 app.post('/api/security/control/mandates/:id',admin,ready,(req,res)=>{
  fresh(req);
  fields(req.body,['decision']);if(!['approve','reject','revoke'].includes(req.body.decision))reject(400,'INVALID_DECISION','Quyết định không hợp lệ.');
  mutate(req,res,'ADMIN_MANDATE_DECISION',()=>{
   const m=store.one('SELECT * FROM admin_mandates WHERE id=?',req.params.id);if(!m)reject(404,'NOT_FOUND','Không tìm thấy nhiệm vụ.');
   if(m.creator_id===req.staff.id||m.user_id===req.staff.id)reject(403,'SELF_APPROVAL','Cần admin độc lập, khác người tạo và người nhận quyền.');
   if(m.state!==(req.body.decision==='revoke'?'approved':'pending'))reject(409,'MANDATE_CHANGED','Nhiệm vụ đã thay đổi.');
   if(req.body.decision==='approve'){
    if(m.expires_at<=stamp()||user(m.user_id).role!=='admin')reject(409,'MANDATE_EXPIRED','Nhiệm vụ hết hạn hoặc vai trò đã thay đổi.');
    if(store.one('SELECT 1 FROM restricted_admins WHERE user_id=?',req.staff.id))reject(403,'ADMIN_SCOPE_REQUIRED','Admin theo nhiệm vụ không được cấp nhiệm vụ cho người khác.');
    const combined=new Set([...JSON.parse(m.scopes_json),...store.all("SELECT scopes_json FROM admin_mandates WHERE user_id=? AND state='approved' AND expires_at>?",m.user_id,stamp()).flatMap(g=>JSON.parse(g.scopes_json))]);
    if(combined.has('personnel')&&combined.has('access'))reject(409,'CONFLICTING_DUTIES','Không kết hợp quản lý nhân sự và duyệt quyền trong các nhiệm vụ đang hiệu lực.');
    store.run('INSERT OR IGNORE INTO restricted_admins(user_id) VALUES(?)',m.user_id);
   }
   store.run('UPDATE admin_mandates SET state=?,reviewer_id=?,reviewed_at=? WHERE id=?',({approve:'approved',reject:'rejected',revoke:'revoked'})[req.body.decision],req.staff.id,stamp(),m.id);return {message:'Đã ghi nhận. Hết hạn/thu hồi không khôi phục quyền quản trị toàn phần.'};
  });
 });
 app.get('/api/security/control/conflicts',security,ready,(req,res)=>send(req,res,200,{items:[
  ...store.all("SELECT w.id,w.username FROM lifecycle_workflows w WHERE w.creator_id=w.reviewer_id AND w.approval='approved' LIMIT 100").map(r=>({...r,kind:'Tự duyệt vòng đời trong dữ liệu cũ',destination:'governance'})),
  ...store.all("SELECT a.id,s.username FROM access_requests a JOIN staff s ON s.id=a.user_id WHERE a.state='approved' AND a.expires_at>? AND (s.disabled=1 OR a.team<>s.team OR s.governance_state<>'active') LIMIT 100",stamp()).map(r=>({...r,kind:'Quyền bổ sung không còn đúng ngữ cảnh',destination:'access-review'}))
 ],note:'Tín hiệu cần rà soát, không tự quy kết vi phạm hoặc tự thu hồi.'}));
}
function remindOverdue(store,now=new Date()){
 if(!installed(store))return;
 const stamp=now.toISOString(),day=stamp.slice(0,10);
 store.tx(()=>{for(const t of store.all("SELECT * FROM governance_tasks WHERE state<>'closed' AND due_at<?",stamp)){
  if(store.run('INSERT OR IGNORE INTO governance_reminders VALUES(?,?)',t.id,day).changes){
   store.notify({userId:t.owner_id,title:'Công việc quản trị quá hạn',body:'Đối chiếu công việc '+t.kind+' trong Điều hành bảo mật.',section:'control',time:stamp});
  }
 }});
}
function mutationGuard(store,reject,now){return (req,res,next)=>{
 const path=req.originalUrl.split('?')[0],key=req.headers['idempotency-key'];
 if(req.method==='GET'||!key)return next();
 if(!installed(store))return next();
 if(typeof key!=='string'||!/^[a-f0-9-]{36}$/i.test(key))reject(400,'INVALID_REQUEST_KEY','Mã chống lặp không hợp lệ.');
 if(store.one('SELECT 1 FROM mutation_receipts WHERE owner_id=? AND request_key=?',req.staff.id,key))reject(409,'MUTATION_ALREADY_RECEIVED','Máy chủ đã nhận yêu cầu này. Tải lại trạng thái trước khi thao tác mới; không gửi lặp khi chưa rõ kết quả.');
 store.run('INSERT INTO mutation_receipts VALUES(?,?,?,?,?)',req.staff.id,key,path,'received',now().toISOString());
 res.on('finish',()=>{try{store.run('UPDATE mutation_receipts SET state=? WHERE owner_id=? AND request_key=?',res.statusCode<400?'responded':'rejected',req.staff.id,key);}catch{}});next();
};}
module.exports={installSchema,installed,enforceScope,registerControl,mutationGuard,remindOverdue};

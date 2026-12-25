const express = require('express');
const {attendanceRange,filterDays}=require('./attendance-query');
const {historicalStaffId}=require('./historical-identity');
const { randomUUID } = require('node:crypto');
const ROLES = ['employee','manager','admin','auditor'];
const {accountVersion}=require('./account-version');
const {remoteAuthority}=require('./account-protection');
function localDay(d=new Date()) { return new Date(d.getTime()+7*3600000).toISOString().slice(0,10); }
function lateMinutes(d) { const t=new Date(new Date(d).getTime()+7*3600000); return Math.max(0,t.getUTCHours()*60+t.getUTCMinutes()-480); }
class Rejection extends Error { constructor(status,code,message) { super(message); this.status=status; this.code=code; } }
function reject(status,code,message) { throw new Rejection(status,code,message); }
function fields(body, allowed) {
  if(!body || typeof body !== 'object' || Array.isArray(body)) reject(400,'INVALID_BODY','Dữ liệu phải là một đối tượng JSON.');
  if(Object.keys(body).some(k=>!allowed.includes(k))) reject(400,'FIELD_NOT_ALLOWED','Có trường dữ liệu không được phép.');
}
function text(v,min,max) { return typeof v==='string' && v.trim().length>=min && v.length<=max; }
function validDay(d) { return typeof d==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d; }
function createApp({store,avatarDatabase,attendancePolicy,attendanceQrPolicy,verify,identity,issuer=verify.issuer||'',origin='http://localhost:5173',checkSession,checkAccount,collectorOptions,centralAuditOptions={},directoryOptions={},now=()=>new Date(),rateLimit=120}) {
  const copyDevMfaDisabled=process.env.ZT_APP_PROFILE==='copy-dev'&&process.env.COPY_DEV_DISABLE_MFA==='true';
  const app=express(), buckets=new Map();
  if (store.one("SELECT 1 FROM sqlite_schema WHERE name='qr_lan_identity' COLLATE NOCASE")) {
    const marker=store.one('SELECT issuer,deployment_id FROM qr_lan_identity');
    if (!attendancePolicy || !marker || issuer!==marker.issuer || attendancePolicy.issuer!==issuer ||
        attendancePolicy.deploymentId!==marker.deployment_id) throw Error('QR_LAN_ATTENDANCE_POLICY_REQUIRED');
  }
  const {createIdentityBindings,localIdentity}=require('./identity-bindings');
  const bindings=createIdentityBindings({store,issuer,providerId:directoryOptions.providerId,now:()=>now().getTime()});
  const remoteIdentity=identity;
  identity=localIdentity(remoteIdentity,bindings);
  if(checkAccount){
    const remoteCheck=checkAccount;
    checkAccount=async id=>{const {principal}=bindings.forStaff(id);const value=await remoteCheck(principal.subject,issuer);bindings.unchanged(principal);return value;};
    checkAccount.invalidate=id=>{try{remoteCheck.invalidate?.(bindings.subject(id),issuer);}catch{remoteCheck.clear?.();}};
  }
  app.locals.identityBindings=bindings;
  const multiAttendance=attendanceQrPolicy?.multiPunch===true;
  const attendanceSessions=multiAttendance?require('./attendance-sessions'):null;
  if(attendanceQrPolicy){
    const marker=store.one("SELECT project,realm,deployment_id FROM copy_dev_identity");
    if(attendancePolicy||attendanceQrPolicy.profile!=='copy-dev'||attendanceQrPolicy.issuer!==issuer||
       !marker||marker.project!=='zt-copy-dev'||marker.realm!=='company-iam-copy-dev'||
       marker.deployment_id!==attendanceQrPolicy.deploymentId||
       !attendanceSessions.installed(store.db)||!require('./attendance-qr').installed(store.db)){
      throw Error('COPY_DEV_ATTENDANCE_QR_POLICY_REQUIRED');
    }
  }
  const directory=require('./directory').createDirectory({store,identity:remoteIdentity,bindings,now,checkAccount,...directoryOptions});
  app.locals.directory=directory;
  app.locals.centralAudit=require('./central-audit').createCentralAudit({store,identity,collectorOptions,...centralAuditOptions});
  const allowedOrigins=new Set(Array.isArray(origin)?origin:[origin]);
  app.disable('x-powered-by');
  app.set('trust proxy','loopback');
  app.use((req,res,next)=>{ req.requestId=randomUUID(); res.set({'X-Request-Id':req.requestId,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}); next(); });
  function send(req,res,status,body,reason='AUTHORIZED') { store.tx(()=>store.event(req,status,reason)); return res.status(status).json({...body,requestId:req.requestId}); }
  function mutate(req,res,action,fn,status=200,auditTarget) {
    const body=store.tx(()=>{
      const result=fn();
      store.event(req,status,action,auditTarget?.(result));
      return result;
    });
    return res.status(status).json({status:'ALLOW',...body,requestId:req.requestId});
  }
  app.use((req,res,next)=>{
    const from=req.headers.origin;
    if(from && !allowedOrigins.has(from)) return next(new Rejection(403,'ORIGIN_DENIED','Nguồn truy cập không được phép.'));
    if(from) res.set({'Access-Control-Allow-Origin':from,Vary:'Origin','Access-Control-Expose-Headers':'X-Request-Id,Retry-After'});
    if(req.method==='OPTIONS') {res.set({'Access-Control-Allow-Methods':'GET,POST,PATCH,PUT,DELETE,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type,Idempotency-Key'});return res.sendStatus(204);} next();
  });
  app.post('/api/community/news',express.json({limit:'1500kb',strict:true}));
  app.use('/api/me/avatar',express.json({limit:'360kb',strict:true}));
  app.use(express.json({limit:'16kb',strict:true}));
  app.get('/health',(_req,res)=>res.json({status:'OK',service:'Workspace API',version:10}));
  async function readiness() {
    const checks={database:false,keycloak:false};
    try{checks.database=store.one('SELECT 1 AS ready').ready===1;}catch{}
    try{checks.keycloak=await identity.ready()===true;}catch{}
    return {status:Object.values(checks).every(Boolean)?'ready':'unavailable',checks,checkedAt:now().toISOString()};
  }
  app.get('/ready',async(_req,res)=>{const result=await readiness();res.status(result.status==='ready'?200:503).json({status:result.status});});
  app.use('/api',async(req,res,next)=>{
    try {
      if(!/^Bearer \S+$/.test(req.headers.authorization || '')) reject(401,'MISSING_TOKEN','Vui lòng đăng nhập.');
      let p; try {p=await verify(req.headers.authorization.slice(7));} catch {reject(401,'INVALID_TOKEN','Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');}
      req.claims=p;
      const resolved=bindings.resolve(p.sub,p.iss===undefined&&!issuer?'':p.iss);
      req.staff=resolved?.staff;req.principal=resolved?.principal;
      if(req.staff&&req.staff.governance_state!=='active')reject(403,'GOVERNANCE_HOLD','Tài khoản đang xử lý vòng đời hoặc đã nghỉ việc. Liên hệ quản trị viên.');
      if(req.staff?.identity_source==='ldap'&&!req.staff.disabled) {
        try{req.staff=await directory.refresh(p.sub);}
        catch(e){
          if(e.code==='DIRECTORY_CONFLICT')reject(403,'DIRECTORY_CONFLICT','Liên kết hoặc hồ sơ LDAP có xung đột.');
          reject(503,'DIRECTORY_UNAVAILABLE','Chưa xác nhận được nguồn LDAP.');
        }
      }
      if(!req.staff) reject(403,'UNREGISTERED','Tài khoản chưa được cấp hồ sơ nhân viên.');
      if(req.staff.governance_state!=='active')reject(403,'GOVERNANCE_HOLD','Tài khoản đang xử lý vòng đời hoặc đã nghỉ việc. Liên hệ quản trị viên.');
      if(req.staff.disabled) reject(403,'ACCOUNT_DISABLED','Tài khoản đã bị khóa. Liên hệ quản trị viên.');
      if(req.staff.identity_source==='ldap'&&req.staff.directory_status!=='active')reject(403,'DIRECTORY_ACCESS_CHANGED','Nguồn LDAP bị khóa, chờ đồng bộ hoặc có xung đột. Liên hệ quản trị viên.');
      if(!Number.isInteger(p.iat) || p.iat<=req.staff.revoked_before) reject(401,'SESSION_REVOKED','Phiên đã bị thu hồi. Hãy đăng nhập lại.');
      const tokenRoles=Array.isArray(p.realm_access?.roles)?p.realm_access.roles:[];
      req.roles=tokenRoles.filter(r=>ROLES.includes(r) && r===req.staff.role);
      if(req.staff.identity_source==='ldap'&&tokenRoles.filter(r=>ROLES.includes(r)).length!==1)reject(403,'DIRECTORY_ACCESS_CHANGED','Quyền trên token không khớp một ánh xạ LDAP duy nhất. Hãy đăng nhập lại sau đồng bộ.');
      if(!req.roles.length) reject(403,'INSUFFICIENT_ROLE','Vai trò không khớp hồ sơ nhân viên.');
      if(p.azp==='security-dashboard') {
        if(!req.roles.some(r=>['admin','auditor'].includes(r))) reject(403,'DASHBOARD_ACCESS_DENIED','Web B chỉ dành cho quản trị viên và kiểm toán viên.');
        const permitted=/^\/api\/(profile|audit|notifications(?:\/read-all|\/[^/]+\/read)?|me\/(?:avatar|profile|sessions(?:\/revoke)?|security|access(?:\/.*)?)|governance(?:\/.*)?|security(?:\/.*)?|admin\/users(?:\/[^/]+(?:\/.*)?)?)$/.test(req.originalUrl.split('?')[0]);
        if(!permitted) reject(403,'CLIENT_SCOPE_DENIED','Token Web B không được dùng cho nghiệp vụ chấm công.');
      }
      if(checkAccount) {
        try{req.accountSecurity=await checkAccount(req.staff.id);}catch(error){
          const status=error?.status||error?.httpStatus;
          if(status===401||status===403)reject(503,'IDENTITY_ADMIN_PERMISSION_MISSING','Backend chưa có quyền đọc trạng thái tài khoản trong Keycloak.');
          reject(503,'IDENTITY_UNAVAILABLE','Chưa xác nhận được trạng thái bảo mật tài khoản.');
        }
        const security=req.accountSecurity;
        if(!security || typeof security.enabled!=='boolean' || typeof security.required!=='boolean' ||
           typeof security.configured!=='boolean' || !Array.isArray(security.requiredActions)){
          reject(503,'IDENTITY_UNAVAILABLE','Dữ liệu bảo mật tài khoản chưa đầy đủ.');
        }
        if(security.providerId!==req.principal.providerId)reject(403,'IDENTITY_LINK_CONFLICT','Nguồn tài khoản không khớp hồ sơ đã xác minh.');
        if(!security.enabled)reject(403,'ACCOUNT_DISABLED','Tài khoản đã bị vô hiệu hóa tại Keycloak.');
        if(!copyDevMfaDisabled&&(req.staff.mfa_required||security.required)&&!security.configured)reject(403,'MFA_SETUP_REQUIRED','Hoàn tất đăng ký OTP tại Keycloak trước khi sử dụng ứng dụng.');
        if(!copyDevMfaDisabled&&security.requiredActions.length)reject(403,'REQUIRED_ACTION_PENDING','Hoàn tất bước xác thực bắt buộc tại Keycloak trước khi sử dụng ứng dụng.');
      }
      if(checkSession) {
        let active;
        try { active=await checkSession(p); } catch { reject(503,'IDENTITY_UNAVAILABLE','Chưa xác nhận được phiên Keycloak. Vui lòng thử lại.'); }
        if(!active) reject(401,'SSO_SESSION_ENDED','Phiên đăng nhập chung đã kết thúc. Hãy đăng nhập lại.');
      }
      // Re-read containment after remote awaits so an admitted request does not
      // use a profile captured before a concurrent lifecycle transition.
      const currentStaff=bindings.unchanged(req.principal).staff;
      if(!currentStaff||currentStaff.governance_state!=='active')reject(403,'GOVERNANCE_HOLD','Trạng thái vòng đời vừa thay đổi. Hãy liên hệ quản trị viên.');
      if(currentStaff.disabled)reject(403,'ACCOUNT_DISABLED','Tài khoản vừa bị khóa.');
      if(p.iat<=currentStaff.revoked_before)reject(401,'SESSION_REVOKED','Phiên vừa bị thu hồi. Hãy đăng nhập lại.');
      if(currentStaff.identity_source==='ldap'&&currentStaff.directory_status!=='active')reject(403,'DIRECTORY_ACCESS_CHANGED','Nguồn LDAP vừa thay đổi trạng thái truy cập.');
      if(!copyDevMfaDisabled&&(currentStaff.mfa_required || req.accountSecurity?.required || currentStaff.identity_source==='ldap')){
        if(!req.accountSecurity)reject(503,'IDENTITY_UNAVAILABLE','Chưa xác minh được chính sách MFA.');
        if(p.acr!=='2' || !Array.isArray(p.amr) || !p.amr.every(method=>typeof method==='string') ||
           !p.amr.includes('pwd') || !(p.amr.includes('otp') ||
             (p.azp==='employee-portal' && typeof p.iss==='string' && p.iss.endsWith('/realms/company-iam-copy-dev') && p.amr.includes('nhip-browser')))){
          reject(403,'MFA_ASSURANCE_REQUIRED','Phiên phải xác thực bằng mật khẩu và OTP ở mức 2.');
        }
      }
      req.staff=currentStaff;req.roles=tokenRoles.filter(r=>ROLES.includes(r)&&r===currentStaff.role);
      if(!req.roles.length)reject(403,'INSUFFICIENT_ROLE','Vai trò tài khoản vừa thay đổi. Hãy đăng nhập lại.');
      if(p.azp==='security-dashboard'&&!req.roles.some(r=>['admin','auditor'].includes(r)))reject(403,'DASHBOARD_ACCESS_DENIED','Vai trò hiện tại không được dùng Web B.');
      const key=req.staff.id,current=Date.now();
      if(buckets.size>10000) for(const [k,v] of buckets) if(v.until<current) buckets.delete(k);
      let b=buckets.get(key);if(!b || b.until<current){b={count:0,until:current+60000};buckets.set(key,b);}
      if(++b.count>rateLimit){res.set('Retry-After','60');reject(429,'RATE_LIMIT','Quá nhiều yêu cầu. Thử lại sau 1 phút.');}next();
    }catch(e){next(e);}
  });
  // Express otherwise runs GET handlers for HEAD. Only explicitly supported
  // API methods may reach business handlers; preflight is handled above.
  app.use('/api',(req,_res,next)=>{
    if(!['GET','POST','PATCH','PUT','DELETE'].includes(req.method))return next(new Rejection(404,'NOT_FOUND','Không có chức năng này.'));
    next();
  });
  const defense=require('./defense');
  app.use('/api',defense.writeGuard(store,reject));
  app.use('/api',require('./governance-control').mutationGuard(store,reject,now));
  const roles=(...list)=>{
    const guard=async(req,_res,next)=>{
      if(!req.roles.some(r=>list.includes(r)))return next(new Rejection(403,'INSUFFICIENT_ROLE','Bạn không có quyền thực hiện thao tác này.'));
      const path=req.route.path;
      require('./governance-control').enforceScope(store,req,reject,now);
      const accountOperation=path.startsWith('/api/admin/users') || path.startsWith('/api/security/governance/workflows') ||
        path==='/api/governance/requests/:id/decision' || path==='/api/security/directory/sync' || path.startsWith('/api/security/control/');
      if(accountOperation && (req.method!=='GET'||path==='/api/admin/users/:id/reconciliation')){
        const effective=await remoteAuthority(remoteIdentity,req.principal);
        const {staff}=bindings.unchanged(req.principal);
        if(!effective.includes(req.staff.role)||staff.role!==req.staff.role||staff.team!==req.staff.team ||
            staff.disabled||staff.governance_state!=='active'||req.claims.iat<=staff.revoked_before)
          reject(403,'INSUFFICIENT_ROLE','Quyền quản trị hoặc trạng thái tài khoản vừa thay đổi.');
      }
      next();
    };
    guard.allowedRoles=Object.freeze([...list]);
    return guard;
  };
  function scope(req,target){if(req.roles.includes('admin') || (req.roles.includes('manager') && req.staff.team===target.team))return;reject(403,'CROSS_TEAM','Chỉ được truy cập nhân viên trong nhóm của mình.');}
  function month(req){const m=req.query.month || localDay(now()).slice(0,7);if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(m))reject(400,'INVALID_DATE','Tháng không hợp lệ.');return m;}
  const staffView=u=>({id:u.id,version:accountVersion(u),username:u.username,name:u.name,email:u.email || '',team:u.team,role:u.role,disabled:!!u.disabled,mfaRequired:!!u.mfa_required,securityUpdatedAt:u.security_updated_at || null,identitySource:u.identity_source || 'local',currentProvider:bindings.currentProvider(u.id),identityLink:u.identity_source==='ldap'?(bindings.currentProvider(u.id)?'verified':'unlinked'):'local',directoryStatus:u.directory_status || 'local',directorySyncedAt:u.directory_synced_at || null,governanceState:u.governance_state || 'active'});
  app.get('/api/profile',(req,res)=>send(req,res,200,{status:'ALLOW',...staffView(req.staff),roles:req.roles,serverTime:now().toISOString(),schedule:{start:'08:00',end:'17:00',timezone:'Asia/Ho_Chi_Minh'}}));
  const site = attendancePolicy && require('./attendance-location').validateSite(attendancePolicy.site);
  const proof = attendancePolicy && require('./attendance-proof').attendanceProof({store,policy:attendancePolicy,reject,now});
  const qrPolicy=attendancePolicy||attendanceQrPolicy;
  const qr = qrPolicy && require('./attendance-qr').attendanceQr({store,policy:qrPolicy,reject,now});
  const withSessions=record=>multiAttendance&&record?{...record,sessions:attendanceSessions.forDay(store,record.user_id,record.day)}:record;
  app.get('/api/attendance',(req,res)=>{
    const range=attendanceRange(req.query,reject);
    if(req.query.userId && req.query.userId!==req.staff.id)reject(403,'NOT_OWNER','Chỉ được xem bảng công của mình.');
    const review = proof && store.one(`SELECT request_id AS receipt,
      CASE reason WHEN 'CHECK_IN_MANUAL_REVIEW' THEN 'check-in' ELSE 'check-out' END AS action
      FROM events WHERE actor_id=? AND time>=? AND reason IN ('CHECK_IN_MANUAL_REVIEW','CHECK_OUT_MANUAL_REVIEW')
      ORDER BY time DESC,id DESC LIMIT 1`,req.staff.id,new Date(localDay(now())+'T00:00:00+07:00').toISOString());
    const records=filterDays(store.all('SELECT * FROM attendance WHERE user_id=? AND day LIKE ? ORDER BY day DESC',req.staff.id,month(req)+'%'),range).map(withSessions);
    const today=withSessions(store.one('SELECT * FROM attendance WHERE user_id=? AND day=?',req.staff.id,localDay(now()))||null);
    const week=store.all('SELECT * FROM attendance WHERE user_id=? AND day>=? ORDER BY day',req.staff.id,localDay(new Date(now().getTime()-6*86400000))).map(withSessions);
    send(req,res,200,{...(proof?{latestReview:review || null}:{}),records,today,week});
  });
  if (proof) app.post('/api/attendance/challenge',(req,res)=>{
    fields(req.body,['credentialId','action','location']);
    mutate(req,res,'ATTENDANCE_CHALLENGE',()=>{
      const assessment=require('./attendance-location').assessLocation(site,req.body.location,now().getTime(),reject);
      return proof.issue(req,assessment);
    },201,r=>r.deviceId);
  });
  if (qr) app.post('/api/attendance/qr',roles('admin'),(req,res)=>{
    fields(req.body,['action','location','supplementDay']);
    const day=req.body.supplementDay;
    if(day!==undefined&&(!validDay(day)||day>=localDay(now())||day<localDay(new Date(now().getTime()-31*86400000))||req.body.action!=='check-in'))
      reject(400,'INVALID_DATE','Chỉ tạo mã bổ sung cho 31 ngày trước hôm nay.');
    mutate(req,res,'ATTENDANCE_QR_ISSUED',()=>{
      return qr.issue(req,req.body.action);
    },201);
  });
  if (qr) app.post('/api/attendance/qr/monitor',roles('admin'),(req,res)=>{
    fields(req.body,['token']);
    const current=req.body.token ? qr.status(req,req.body.token,true) : null;
    send(req,res,200,{qr:current,scans:qr.history()});
  });
  if (qr) app.post('/api/attendance/qr/status',(req,res)=>{
    fields(req.body,['token']);
    send(req,res,200,{status:'ALLOW',qr:qr.status(req,req.body.token)});
  });
  function punch(action, verifier=req=>proof?.consume(req,action), allowed=proof ? ['challenge','signature'] : [], qrScan=false) {
    return (req,res)=>{
      if(multiAttendance&&!qrScan)reject(403,'QR_REQUIRED','Mỗi lượt chấm công cần mã QR dùng một lần.');
      fields(req.body,allowed);
      const result=store.tx(()=>{
        const verified=verifier(req);
        if (verified && verified.action && verified.action!==action) reject(409,'ATTENDANCE_QR_INVALID','Mã QR không dành cho thao tác này.');
        const at=now(), day=localDay(at), stamp=at.toISOString();
        if(multiAttendance&&attendanceSessions.nextAction(store,req.staff.id,day)!==action)
          reject(409,'INVALID_ATTENDANCE_SEQUENCE','Thao tác vào/ra không còn đúng thứ tự. Hãy tải mã mới.');
        const row=store.one('SELECT * FROM attendance WHERE user_id=? AND day=?',req.staff.id,day);
        if(!multiAttendance&&action==='check-in' && row)reject(409,'ALREADY_CHECKED_IN','Bạn đã chấm công vào hôm nay.');
        if(!multiAttendance&&action==='check-out'){
          if(!row)reject(409,'NO_CHECK_IN','Bạn chưa chấm công vào hôm nay.');
          if(row.check_out)reject(409,'ALREADY_CHECKED_OUT','Bạn đã chấm công ra hôm nay.');
          if(stamp<row.check_in)reject(409,'CLOCK_ERROR','Giờ máy chủ không hợp lệ.');
        }
        if(verified && verified.decision!=='within'){
          store.event(req,202,action==='check-in'?'CHECK_IN_MANUAL_REVIEW':'CHECK_OUT_MANUAL_REVIEW',verified.deviceId);
          return {http:202,outcome:'MANUAL_REVIEW',locationResult:verified.decision,
            reviewReasons:verified.reviewReasons||[],locationDiagnostics:verified.locationDiagnostics||null,
            message:'Cần xác minh thủ công. Giữ mã yêu cầu để đối soát; giờ công chưa được ghi.'};
        }
        const entering=action==='check-in';
        let record,sessionRow;
        if(multiAttendance){
          sessionRow=attendanceSessions.recordPunch(store,{userId:req.staff.id,day,action,stamp,lateMinutes:lateMinutes(at),reject});
          record=store.one('SELECT * FROM attendance WHERE user_id=? AND day=?',req.staff.id,day);
        }else{
          const id=entering?randomUUID():row.id;
          if(entering)store.run('INSERT INTO attendance(id,user_id,day,check_in,late_minutes,updated_at) VALUES(?,?,?,?,?,?)',id,req.staff.id,day,stamp,lateMinutes(at),stamp);
          else store.run('UPDATE attendance SET check_out=?,updated_at=? WHERE id=?',stamp,stamp,id);
          record=store.one('SELECT * FROM attendance WHERE id=?',id);
        }
        const http=entering?201:200;
        store.event(req,http,entering?'CHECK_IN':'CHECK_OUT',verified?.deviceId);
        return {http,message:entering?'Đã ghi nhận giờ vào.':'Đã ghi nhận giờ ra.',record,receipt:{name:req.staff.name,team:req.staff.team,username:req.staff.username,action,serverTime:stamp,deviceId:verified?.deviceId||null,locationVerified:false},...(sessionRow?{session:sessionRow}:{})};
      });
      const {http,...data}=result;
      res.status(http).json({status:'ALLOW',...data,requestId:req.requestId});
    };
  }
  app.post('/api/attendance/check-in',punch('check-in'));
  app.post('/api/attendance/check-out',punch('check-out'));
  if(qr)app.post('/api/attendance/qr/scan/supplement',(req,res)=>{
    fields(req.body,['token','credentialId','location','signature']);
    mutate(req,res,'ATTENDANCE_SUPPLEMENT_SCAN',()=>{
      const verified=qr.consume(req,req.body.token,req.body.credentialId,req.body.location);
      if(!verified.supplementDay)reject(409,'ATTENDANCE_QR_INVALID','Mã không dùng để bổ sung công.');
      return {supplementDay:verified.supplementDay,message:'Đã quét mã bổ sung. Hãy gửi giờ vào, giờ ra và lý do để quản lý duyệt.'};
    },201);
  });
  if (qr) for (const action of ['check-in','check-out']) {
    app.post('/api/attendance/qr/scan/'+action,
      punch(action,request=>qr.consume(request,request.body.token,request.body.credentialId,request.body.location),
        ['token','credentialId','location','signature'],true));
  }
  app.get('/api/corrections',(req,res)=>send(req,res,200,{requests:store.all('SELECT c.*,s.name AS reviewer_name FROM corrections c LEFT JOIN staff s ON s.id=c.reviewer_id WHERE c.user_id=? ORDER BY c.created_at DESC LIMIT 100',req.staff.id)}));
  app.post('/api/corrections',(req,res)=>{
    fields(req.body,['day','checkIn','checkOut','reason']);const {day,checkIn,checkOut,reason}=req.body;
    if(!validDay(day) || day>localDay(now()) || day<localDay(new Date(now().getTime()-31*86400000)))reject(400,'INVALID_DATE','Chỉ tạo đơn cho 31 ngày gần nhất, không dùng ngày tương lai.');
    if(![checkIn,checkOut].every(v=>typeof v==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)) || checkOut<=checkIn)reject(400,'INVALID_TIME','Giờ ra phải sau giờ vào trong cùng ngày.');
    if(!text(reason,10,500))reject(400,'INVALID_REASON','Lý do cần từ 10 đến 500 ký tự.');
    const i=new Date(`${day}T${checkIn}:00+07:00`).toISOString(),o=new Date(`${day}T${checkOut}:00+07:00`).toISOString();
    if(o>now().toISOString())reject(400,'FUTURE_TIME','Giờ đề nghị không được ở tương lai.');
    mutate(req,res,'CORRECTION_REQUEST',()=>{
      if(store.one("SELECT id FROM corrections WHERE user_id=? AND day=? AND status='pending'",req.staff.id,day))reject(409,'DUPLICATE_REQUEST','Đã có đơn đang chờ duyệt cho ngày này.');
      const id=randomUUID();store.run('INSERT INTO corrections(id,user_id,day,check_in,check_out,reason,created_at) VALUES(?,?,?,?,?,?,?)',id,req.staff.id,day,i,o,reason.trim(),now().toISOString());
      for(const reviewer of store.all("SELECT id FROM staff WHERE disabled=0 AND id<>? AND (role='admin' OR (role='manager' AND team=?))",req.staff.id,req.staff.team))store.notify({userId:reviewer.id,title:'Đơn điều chỉnh mới',body:req.staff.name+' · '+day,section:'team'});
      return {message:'Đã gửi đơn điều chỉnh.',id};
    },201);
  });
  require('./attendance-report').registerAttendanceReport(app,{store,roles,send,reject,now,localDay,multiAttendance});
  app.get('/api/team',roles('manager','admin'),(req,res)=>{
    const range=attendanceRange(req.query,reject);
    const m=month(req),members=req.roles.includes('admin')?store.all('SELECT * FROM staff ORDER BY name'):store.all('SELECT * FROM staff WHERE team=? ORDER BY name',req.staff.team),records=[],requests=[];
    if(req.query.userId&&!members.some(s=>s.id===req.query.userId))reject(403,'OUTSIDE_TEAM','Nhân viên nằm ngoài phạm vi quản lý được cấp.');
    for(const s of members.filter(s=>!req.query.userId||s.id===req.query.userId)){records.push(...store.all('SELECT a.*,s.name,s.team FROM attendance a JOIN staff s ON s.id=a.user_id WHERE a.user_id=? AND a.day LIKE ? ORDER BY day DESC',s.id,m+'%'));requests.push(...store.all("SELECT c.*,s.name,s.team FROM corrections c JOIN staff s ON s.id=c.user_id WHERE c.user_id=? AND c.status='pending' ORDER BY c.created_at DESC",s.id));}
    if(multiAttendance)for(const record of records)record.sessions=attendanceSessions.forDay(store,record.user_id,record.day);
    send(req,res,200,{members:members.map(staffView),records:filterDays(records,range),requests:filterDays(requests,range)});
  });
  app.patch('/api/corrections/:id',roles('manager','admin'),(req,res)=>{
    fields(req.body,['decision','note']);const {decision,note}=req.body;
    if(!['approved','rejected'].includes(decision) || !text(note,5,300))reject(400,'INVALID_REVIEW','Cần quyết định hợp lệ và ghi chú 5–300 ký tự.');
    mutate(req,res,'CORRECTION_'+decision.toUpperCase(),()=>{
      const row=store.one('SELECT c.*,s.team FROM corrections c JOIN staff s ON c.user_id=s.id WHERE c.id=?',req.params.id);
      if(!row)reject(404,'NOT_FOUND','Không tìm thấy đơn.');scope(req,row);
      if(row.user_id===req.staff.id)reject(403,'SELF_APPROVAL','Không được tự duyệt đơn của mình.');if(row.status!=='pending')reject(409,'ALREADY_REVIEWED','Đơn đã được xử lý.');
      const stamp=now().toISOString();store.run('UPDATE corrections SET status=?,reviewer_id=?,reviewed_at=?,review_note=? WHERE id=?',decision,req.staff.id,stamp,note.trim(),row.id);
      if(decision==='approved'){
        if(multiAttendance){
          store.run('DELETE FROM attendance_sessions WHERE user_id=? AND day=?',row.user_id,row.day);
          store.run('INSERT INTO attendance_sessions(id,user_id,day,check_in,check_out,late_minutes,updated_at) VALUES(?,?,?,?,?,?,?)',
            randomUUID(),row.user_id,row.day,row.check_in,row.check_out,lateMinutes(row.check_in),stamp);
          attendanceSessions.syncDailySummary(store,row.user_id,row.day,stamp);
        }else store.run(`INSERT INTO attendance(id,user_id,day,check_in,check_out,late_minutes,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,day) DO UPDATE SET check_in=excluded.check_in,check_out=excluded.check_out,late_minutes=excluded.late_minutes,updated_at=excluded.updated_at`,randomUUID(),row.user_id,row.day,row.check_in,row.check_out,lateMinutes(row.check_in),stamp);
      }
      store.notify({userId:row.user_id,title:decision==='approved'?'Đơn điều chỉnh đã được duyệt':'Đơn điều chỉnh bị từ chối',body:row.day+' · '+note.trim(),section:'requests'});
      return {message:decision==='approved'?'Đã duyệt và cập nhật bảng công.':'Đã từ chối đơn.'};
    });
  });
  app.get('/api/security',roles('admin','auditor'),(req,res)=>send(req,res,200,{openCount:store.one("SELECT COUNT(*) AS n FROM alerts WHERE status IN ('open','reviewing')").n,alerts:store.all('SELECT * FROM alerts ORDER BY updated_at DESC LIMIT 100'),events:store.all('SELECT * FROM events ORDER BY id DESC LIMIT 100'),actions:store.all('SELECT a.*,s.name AS target_name FROM actions a JOIN staff s ON s.id='+historicalStaffId(store,'a.target_id')+' ORDER BY time DESC LIMIT 30')}));
  require('./incidents').registerIncidents(app,{store,roles,send,fields,reject,text,now});
  require('./security-response').registerSecurityResponse(app,{store,roles,send});
  defense.register(app,{store,roles,send,now});
  app.get('/api/admin/users',roles('admin'),(req,res)=>send(req,res,200,{users:store.all('SELECT * FROM staff ORDER BY name').map(staffView)}));
  app.post('/api/admin/users/:id/actions',roles('admin'),async(req,res)=>{
    fields(req.body,['action','note','incidentId','incidentVersion','policyVersion','policyAccepted']);const {action,note}=req.body;
    if(!['revoke','disable','enable','require-mfa','revoke-devices'].includes(action) || !text(note,10,300))reject(400,'INVALID_ACTION','Cần thao tác hợp lệ và lý do ít nhất 10 ký tự.');
    if(action==='revoke-devices'&&(!req.body.incidentId||!require('./devices').schemaVersion(store.db)))reject(400,'DEVICE_RESPONSE_REQUIRED','Cần sự cố có bằng chứng và kho thiết bị sẵn sàng.');
    const target=store.one('SELECT * FROM staff WHERE id=?',req.params.id);
    if(!target)reject(404,'NOT_FOUND','Không tìm thấy tài khoản.');if(target.id===req.staff.id || target.role==='admin')reject(403,'PROTECTED_ADMIN','Tài khoản quản trị được bảo vệ; quản lý trực tiếp trong Keycloak.');
    if(target.governance_state!=='active')reject(409,'GOVERNANCE_HOLD','Xử lý qua quy trình vòng đời đang giữ chặn; không mở khóa bằng thao tác riêng.');
    if(target.identity_source==='ldap'){
      if(action==='require-mfa')reject(409,'DIRECTORY_READ_ONLY','Chính sách MFA của người dùng LDAP được quản lý tại nguồn; dùng khôi phục thiết bị khi cần.');
      if(action==='enable')await directory.allowEnable(target);
    }
    const responsePolicy=require('./security-response');
    responsePolicy.incidentForResponse(store,req.body,target,reject);
    const verified=await identity.managementTarget(target.id);
    if(accountVersion(verified.staff)!==accountVersion(target))reject(409,'ACCOUNT_CONFLICT','Trạng thái đích vừa thay đổi.');
    const id=randomUUID();let incidentVersion=null;
    store.tx(()=>{
      const actor=bindings.unchanged(req.principal).staff;
      if(actor.role!=='admin'||actor.disabled||actor.governance_state!=='active'||req.claims.iat<=actor.revoked_before)
        reject(403,'INSUFFICIENT_ROLE','Quyền xử lý vừa thay đổi. Hãy đăng nhập lại.');
      const latestTarget=store.one('SELECT * FROM staff WHERE id=?',target.id);
      if(!latestTarget||accountVersion(latestTarget)!==accountVersion(target))reject(409,'ACCOUNT_CONFLICT','Tài khoản vừa thay đổi. Tải lại trước khi xử lý.');
      const incident=responsePolicy.incidentForResponse(store,req.body,target,reject);
      if(store.one('SELECT governance_state FROM staff WHERE id=?',target.id)?.governance_state!=='active')reject(409,'GOVERNANCE_HOLD','Quy trình vòng đời vừa bắt đầu; không thực hiện thay đổi riêng.');
      if(store.one("SELECT id FROM actions WHERE target_id=? AND state='pending'",target.id))reject(409,'ACTION_PENDING','Tài khoản đang có thao tác xử lý. Vui lòng chờ.');
      if(action!=='enable')store.run('UPDATE staff SET revoked_before=?,disabled=?,mfa_required=?,security_updated_at=? WHERE id=?',Math.floor(now().getTime()/1000),action==='disable'?1:target.disabled,action==='require-mfa'?1:target.mfa_required,now().toISOString(),target.id);
      if(action==='revoke-devices'){
        const registry=require('./devices').createDeviceRegistry(store);
        for(const device of registry.list(target.id).filter(d=>d.status!=='revoked'))registry.revoke(target.id,device.id,{version:device.version});
      }
      store.run('INSERT INTO actions(id,actor_id,target_id,action,note,time,state) VALUES(?,?,?,?,?,?,?)',id,req.staff.id,target.id,action,note.trim(),now().toISOString(),'pending');store.event(req,202,'REMEDIATION_REQUESTED',target.id);
      if(incident){
        const update=require('./incidents').update(store,req,incident,{version:incident.version,status:'reviewing',
          note:responsePolicy.policy.version+' · '+note.trim(),actionRefs:['action:'+id]},{reject,now});
        incidentVersion=update.version;
        store.event(req,202,'SECURITY_RESPONSE_ACCEPTED',incident.id);
      }
    });
    let synced=false;try{await identity.remediate(target.id,action==='revoke-devices'?'revoke':action);if(action==='enable')await identity.managementTarget(target.id);synced=true;}catch{/* Keep local containment if Keycloak is unavailable. */}
    checkAccount?.invalidate?.(target.id);
    const message=synced?'Đã áp dụng trên ứng dụng và Keycloak.':'Keycloak chưa đồng bộ. Biện pháp chặn cục bộ vẫn giữ; hãy thử lại thao tác khi Keycloak sẵn sàng.';
    try{store.tx(()=>{if(synced && action==='enable')store.run('UPDATE staff SET disabled=0 WHERE id=?',target.id);store.run('UPDATE actions SET state=?,message=?,remote_state=?,updated_at=? WHERE id=?',synced?'synced':'partial',message,synced?'confirmed':'unknown',now().toISOString(),id);store.notify({userId:target.id,title:'Cập nhật quyền truy cập',body:note.trim(),section:'profile'});store.event(req,synced?200:202,synced?'REMEDIATION_SYNCED':'REMEDIATION_PARTIAL',target.id);});}
    catch(error){try{store.run("UPDATE actions SET state='partial',remote_state=?,message=? WHERE id=?",synced?'confirmed':'unknown','Cần đối chiếu Keycloak và ứng dụng trước khi xử lý lại.',id);}catch{}throw error;}
    res.status(synced?200:202).json({status:synced?'ALLOW':'PARTIAL',message,actionId:id,incidentVersion,requestId:req.requestId});
  });
  app.get('/api/security/keycloak',roles('admin','auditor'),async(req,res)=>{try{const [policy,events]=await Promise.all([identity.policy(),identity.events()]);send(req,res,200,{connected:true,policy,events});}catch{send(req,res,503,{connected:false,message:'Không đọc được Keycloak. Kiểm tra service account.'},'IDENTITY_UNAVAILABLE');}});
  app.get('/api/manager',roles('manager','admin'),(req,res)=>send(req,res,200,{status:'ALLOW',resource:'Manager Dashboard'}));
  app.get('/api/admin',roles('admin'),(req,res)=>send(req,res,200,{status:'ALLOW',resource:'Admin Resource'}));
  app.get('/api/audit',roles('admin','auditor'),(req,res)=>{const n=Number(req.query.limit || 20);if(!Number.isInteger(n)||n<1||n>100)reject(400,'INVALID_LIMIT','limit phải từ 1 đến 100.');send(req,res,200,{status:'ALLOW',events:store.all('SELECT * FROM events ORDER BY id DESC LIMIT ?',n)});});
  require('./avatars').registerAvatars(app,{store,avatarDatabase,send,mutate,fields,reject,now});
  require('./employee-profiles').registerEmployeeProfiles(app,{store,roles,send,mutate,fields,reject,validDay,now});
  require('./device-api').registerDevices(app,{store,roles,send,mutate,reject,now});
  require('./community').registerCommunity(app,{store,roles,send,mutate,fields,text,reject,now});
  require('./operations').registerOperations(app,{store,identity,roles,send,mutate,fields,reject,text,validDay,staffView,now,checkAccount,collectorOptions});
  require('./week5').registerWeek5(app,{store,identity,roles,send,mutate,fields,reject,text,staffView,now,checkAccount,readiness,multiAttendance,attendanceSessions});
  require('./directory').registerDirectory(app,{directory,store,roles,send,mutate,fields,reject,text});
  require('./governance').registerGovernance(app,{store,identity,roles,send,mutate,fields,reject,text,staffView,now,checkAccount});
  require('./governance-control').registerControl(app,{store,identity,roles,send,mutate,fields,reject,text,now,readiness});
  require('./central-audit').registerCentralAudit(app,{store,roles,send,fields,reject,text});
  app.use('/api',(_req,_res,next)=>next(new Rejection(404,'NOT_FOUND','Không có chức năng này.')));
  app.use((error,req,res,_next)=>{
    if(res.headersSent)return;let status=error.status || 503,code=error.code || 'SERVICE_UNAVAILABLE',message=error instanceof Rejection?error.message:'Dịch vụ tạm thời không sẵn sàng.';
    if(code==='PROTECTED_ADMIN')message='Tài khoản quản trị được bảo vệ.';
    if(code==='IDENTITY_UNAVAILABLE')message='Chưa xác minh được quyền hoặc trạng thái tài khoản tại Keycloak.';
    if(code==='IDENTITY_ADMIN_PERMISSION_MISSING')message='Admin01 đã đăng nhập, nhưng service account của Backend thiếu quyền đọc hoặc provisioning trong Keycloak. Cần quản trị Keycloak kiểm tra quyền service account; ứng dụng không tự nâng quyền.';
    if(error.type==='entity.parse.failed'){status=400;code='INVALID_JSON';message='JSON không hợp lệ.';}if(error.type==='entity.too.large'){status=413;code='BODY_TOO_LARGE';message='Dữ liệu vượt kích thước cho phép.';}
    if(req.qrAction&&['INVALID_ATTENDANCE_SEQUENCE','ALREADY_CHECKED_IN','ALREADY_CHECKED_OUT'].includes(code)){
      code='QR_DUPLICATE';message='Lượt chấm công trùng hoặc sai thứ tự. Kiểm tra giờ vào/ra.';
    }
    if(code==='UNREGISTERED'&&req.path.startsWith('/api/attendance/qr/')){status=404;code='NOT_FOUND';message='Not Found';}
    try{store.tx(()=>{
      if(code==='QR_DUPLICATE'&&req.qrAction)qr.duplicate(req);
      store.event(req,status,code);
    });}catch{status=503;code='AUDIT_UNAVAILABLE';message='Không thể ghi nhật ký. Thao tác bị từ chối.';}
    res.status(status).json({status:'DENY',code,message,requestId:req.requestId});
  });
  return app;
}
module.exports={createApp,localDay,lateMinutes};

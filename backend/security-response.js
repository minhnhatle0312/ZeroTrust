const policy={
  version:'ZT-RESP-2',
  terms:[
    'Đối chiếu tài khoản, thời điểm và bằng chứng trước khi kết luận; lỗi truy cập chưa tự chứng minh hành vi cố ý.',
    'Chỉ áp dụng biện pháp trong phạm vi được cấp; không xử lý chính mình hoặc tài khoản admin bằng luồng này.',
    'Ghi lý do rõ ràng, không nhập mật khẩu, token hoặc mã OTP vào ghi chú.',
    'Thu hồi phiên buộc đăng nhập lại; khóa tài khoản chặn truy cập. Trạng thái PARTIAL cần đối chiếu Keycloak.',
    'Không tự đóng sự cố sau khi bấm xử lý. Cần bằng chứng kiểm tra độc lập trước khi xác nhận đã khắc phục.',
    'Thu hồi thiết bị vô hiệu hóa toàn bộ khóa chấm công và liên kết đang chờ của tài khoản; người dùng cần đăng ký lại thiết bị.',
  ],
};
// An observed denial is a signal, never an automatic finding of malicious intent.
const rules={
 ADMIN_SCOPE_REQUIRED:['Thao tác ngoài nhiệm vụ quản trị','high'],CONFLICTING_DUTIES:['Yêu cầu nhiệm vụ xung đột quyền','high'],INDEPENDENT_APPROVAL_REQUIRED:['Quy trình thiếu phê duyệt độc lập','high'],
 ATTENDANCE_PRIMARY_REQUIRED:['Thiết bị phụ cố chấm công QR','high'],DEVICE_PRIMARY_CONFLICT:['Xung đột đổi thiết bị chính','medium'],
 ATTENDANCE_LOCATION_REQUIRED:['Thiếu bằng chứng vị trí khi chấm công','medium'],
 DIRECTORY_SYNC_FAILED:['Đồng bộ LDAP thất bại','high'],DIRECTORY_SYNC_PARTIAL:['Đồng bộ LDAP chưa đầy đủ','high'],
 DIRECTORY_UNAVAILABLE:['Không xác minh được nguồn LDAP','high'],DIRECTORY_CONFLICT:['Xung đột danh tính LDAP','high'],
 REMEDIATION_PARTIAL:['Biện pháp bảo vệ chưa đồng bộ IAM','high'],
 INSUFFICIENT_ROLE:['Vượt quyền chức năng','high'],CROSS_TEAM:['Truy cập khác nhóm','high'],NOT_OWNER:['Truy cập dữ liệu người khác','high'],
 INVALID_TOKEN:['Token không hợp lệ','medium'],SESSION_REVOKED:['Sử dụng phiên đã thu hồi','high'],ACCOUNT_DISABLED:['Tài khoản đã khóa','high'],
 FIELD_NOT_ALLOWED:['Chèn trường ngoài cho phép','medium'],RATE_LIMIT:['Tần suất truy cập cao','medium'],ORIGIN_DENIED:['Nguồn truy cập không cho phép','medium'],
 SELF_APPROVAL:['Tự duyệt đơn của mình','high'],CLIENT_SCOPE_DENIED:['Truy cập ngoài phạm vi ứng dụng','high'],DASHBOARD_ACCESS_DENIED:['Truy cập Web B trái quyền','high'],
 MFA_SETUP_REQUIRED:['Chưa hoàn tất thiết lập MFA','medium'],REQUIRED_ACTION_PENDING:['Chưa hoàn tất xác thực bắt buộc','medium'],
 MFA_ASSURANCE_REQUIRED:['Phiên không đủ mức xác thực OTP','high'],PROTECTED_ADMIN:['Thao tác vào tài khoản quản trị được bảo vệ','high'],
 DIRECTORY_ACCESS_CHANGED:['Quyền LDAP không khớp trạng thái hiện tại','high'],IDENTITY_LINK_CONFLICT:['Liên kết danh tính không khớp','high'],
 ATTENDANCE_QR_DEVICE_INVALID:['Chấm công bằng thiết bị không hợp lệ','high'],ATTENDANCE_QR_INVALID:['Mã hoặc chữ ký QR không hợp lệ','medium'],
 IDENTITY_ADMIN_PERMISSION_MISSING:['Dịch vụ IAM thiếu quyền quản trị cần thiết','high'],IDENTITY_UNAVAILABLE:['Chưa xác minh được dịch vụ danh tính','medium'],
 SERVICE_UNAVAILABLE:['Dịch vụ nghiệp vụ đang gián đoạn','medium'],
};
function incidentForResponse(store,body,target,reject){
 const linked=['incidentId','incidentVersion','policyVersion','policyAccepted'].some(k=>Object.hasOwn(body,k));
 if(!linked)return null;
 if(typeof body.incidentId!=='string'||!/^[A-Za-z0-9-]{1,150}$/.test(body.incidentId)||!Number.isSafeInteger(body.incidentVersion)||
    body.policyVersion!==policy.version||body.policyAccepted!==true)
   reject(400,'RESPONSE_TERMS_REQUIRED','Cần phiên bản sự cố và xác nhận điều khoản xử lý hiện tại.');
 const row=store.one('SELECT * FROM alerts WHERE id=?',body.incidentId);
 if(!row||!row.actor_id||row.actor_id!==target.id)reject(404,'INCIDENT_TARGET_MISMATCH','Sự cố không thuộc tài khoản được xử lý.');
 if(row.version!==body.incidentVersion)reject(409,'INCIDENT_CONFLICT','Sự cố vừa thay đổi. Tải lại và đối chiếu trước khi xử lý.');
 if(!['open','reviewing'].includes(row.status))reject(409,'INCIDENT_CLOSED','Cần mở lại điều tra trước khi áp dụng biện pháp.');
 if(!require('./incidents').evidence(store,row).items.length)reject(400,'EVIDENCE_REQUIRED','Cần bằng chứng nguồn trước khi xử lý tài khoản từ cảnh báo.');
 if(!require('./incidents').validText(body.note,10,300))reject(400,'INVALID_REVIEW','Lý do phải từ 10–300 ký tự và không chứa credential.');
 if(!['revoke','disable','require-mfa','revoke-devices'].includes(body.action))reject(400,'INVALID_RESPONSE_ACTION','Biện pháp ứng phó không hợp lệ.');
 return row;
}
function registerSecurityResponse(app,{store,roles,send}){
 app.get('/api/security/live-alerts',roles('admin','auditor'),(req,res)=>{
  const items=store.all("SELECT id,actor_id AS actorId,username,kind,severity,count,status,version,created_at AS createdAt,updated_at AS updatedAt FROM alerts WHERE status IN ('open','reviewing') ORDER BY updated_at DESC,id DESC LIMIT 50");
  const total=store.one("SELECT count(*) AS n FROM alerts WHERE status IN ('open','reviewing')").n;
  send(req,res,200,{items,total,truncated:total>items.length,pollAfterMs:3000,policy});
 });
}
module.exports={policy,rules,incidentForResponse,registerSecurityResponse};

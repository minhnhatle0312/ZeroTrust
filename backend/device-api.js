const { createDeviceRegistry, schemaVersion } = require('./devices');
const { createEnrollments } = require('./device-enrollments');
const { digest } = require('./device-credentials');

const errors = new Map([
  ['INVALID_DEVICE_FIELDS', [400, 'Thiếu trường bắt buộc hoặc có trường không được phép.']],
  ['INVALID_DEVICE_LABEL', [400, 'Tên thiết bị phải có từ 1 đến 100 ký tự hợp lệ.']],
  ['INVALID_DEVICE_VERSION', [400, 'Phiên bản thiết bị phải là số nguyên dương.']],
  ['INVALID_DEVICE_METADATA', [400, 'Thông tin nền tảng hoặc mô tả thiết bị không hợp lệ.']],
  ['DEVICE_NOT_FOUND', [404, 'Không tìm thấy thiết bị.']],
  ['DEVICE_VERSION_CONFLICT', [409, 'Phiên bản đã thay đổi. Hãy đọc lại hồ sơ thiết bị.']],
  ['DEVICE_REVOKED', [409, 'Thiết bị đã bị thu hồi.']],
  ['DEVICE_SCHEMA_MISMATCH', [503, 'Schema quản lý thiết bị không tương thích.']],
  ['ENROLLMENT_SCHEMA_PENDING', [503, 'Liên kết thiết bị đang chờ migration.']],
  ['ENROLLMENT_SCHEMA_MISMATCH', [503, 'Schema liên kết thiết bị không tương thích.']],
  ['ENROLLMENT_UNAVAILABLE', [404, 'Phiên liên kết không khả dụng.']],
  ['CHALLENGE_UNAVAILABLE', [409, 'Thử thách không còn khả dụng cho phiên này.']],
  ['CHALLENGE_IN_PROGRESS', [409, 'Đã có thử thách đang chờ xác nhận.']],
  ['INVALID_DEVICE_PUBLIC_KEY', [400, 'Khóa công khai không hợp lệ.']],
  ['INVALID_DEVICE_PROOF', [403, 'Chữ ký xác minh không hợp lệ.']],
  ['DEVICE_ALREADY_LINKED', [409, 'Thiết bị đã liên kết.']],
  ['DEVICE_KEY_UNAVAILABLE', [409, 'Khóa này không thể dùng để liên kết.']],
  ['CREDENTIAL_UNAVAILABLE', [404, 'Không tìm thấy khóa đang hoạt động.']],
]);

function registerDevices(app, { store, roles, send, mutate, reject, now }) {
  const registry = createDeviceRegistry(store);
  const personal = roles('employee', 'manager', 'admin', 'auditor');
  const base = '/api/me/devices';
  const item = base + '/:id';
  const auditTarget = result => result.device.id;
  const enrollment = createEnrollments(store, () => now().getTime());

  function route(handler) {
    return (req, res) => {
      try {
        if (Object.keys(req.query).length || (req.method === 'GET' && req.body !== undefined)) {
          reject(400, 'INVALID_DEVICE_FIELDS', 'API này không nhận tham số truy vấn hoặc nội dung trong yêu cầu GET.');
        }
        if (schemaVersion(store.db) !== 2) reject(503, 'DEVICE_SCHEMA_PENDING', 'Quản lý thiết bị đang chờ migration.');
        return handler(req, res);
      } catch (error) {
        const mapped = errors.get(error.code);
        if (mapped) reject(mapped[0], error.code, mapped[1]);
        throw error;
      }
    };
  }

  app.get(base, personal, route((req, res) =>
    send(req, res, 200, {devices: registry.list(req.staff.id)}, 'DEVICE_LISTED')));
  app.post(base, personal, route((req, res) =>
    mutate(req, res, 'DEVICE_CREATED', () => ({device: registry.create(req.staff.id, req.body)}), 201, auditTarget)));
  app.get(item, personal, route((req, res) =>
    send(req, res, 200, {device: registry.get(req.staff.id, req.params.id)}, 'DEVICE_READ')));
  app.patch(item, personal, route((req, res) =>
    mutate(req, res, 'DEVICE_RENAMED', () => ({device: registry.rename(req.staff.id, req.params.id, req.body)}), 200, auditTarget)));
  app.post(item + '/revoke', personal, route((req, res) =>
    mutate(req, res, 'DEVICE_REVOKED', () => ({device: registry.revoke(req.staff.id, req.params.id, req.body)}), 200, auditTarget)));

  function enrollmentRoute(path, keys, action, status, operation) {
    app.post(path, personal, route((req, res) => {
      const body = req.body;
      if (!body || Array.isArray(body) || typeof body !== 'object' || Object.keys(body).length !== keys.length
          || keys.some(k => !Object.hasOwn(body, k))) reject(400,'INVALID_DEVICE_FIELDS','Dữ liệu liên kết không hợp lệ.');
      return mutate(req,res,action,() => {
        const claims = req.claims;
        if (typeof claims.sid !== 'string' || !claims.sid || !Number.isInteger(claims.exp) || claims.exp <= now().getTime()/1000) {
          reject(401,'INVALID_TOKEN','Phiên xác thực không hợp lệ.');
        }
        const {staff} = app.locals.identityBindings.unchanged(req.principal);
        if (staff.disabled || staff.governance_state !== 'active' || staff.role !== req.staff.role
            || staff.mfa_required !== req.staff.mfa_required || claims.iat <= staff.revoked_before
            || (staff.identity_source === 'ldap' && staff.directory_status !== 'active')) {
          reject(403,'DEVICE_ACCESS_CHANGED','Trạng thái tài khoản vừa thay đổi.');
        }
        const session = digest(JSON.stringify([req.principal.issuer,claims.sub,claims.sid]));
        return operation(req.staff.id, req.params, body, session);
      },status,result => result.deviceId);
    }));
  }
  const flow = '/api/me/device-enrollments';
  enrollmentRoute(item+'/enrollments',['version'],'DEVICE_ENROLLMENT_ISSUED',201,
    (owner,p,b) => enrollment.issue(owner,p.id,b.version));
  enrollmentRoute(flow+'/inspect',['reference'],'DEVICE_ENROLLMENT_INSPECTED',200,
    (owner,p,b) => enrollment.inspect(owner,b.reference));
  enrollmentRoute(flow+'/challenge',['reference','publicKey'],'DEVICE_CHALLENGE_ISSUED',201,
    (owner,p,b,s) => enrollment.challenge(owner,s,b.reference,b.publicKey));
  enrollmentRoute(flow+'/complete',['reference','challenge','signature'],'DEVICE_ENROLLMENT_COMPLETED',200,
    (owner,p,b,s) => enrollment.complete(owner,s,b.reference,b.challenge,b.signature));
  enrollmentRoute(item+'/credentials/:keyId/revoke',['version'],'DEVICE_CREDENTIAL_REVOKED',200,
    (owner,p,b) => enrollment.revokeKey(owner,p.id,p.keyId,b.version));
}

module.exports = { registerDevices };

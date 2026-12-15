const { randomUUID } = require('node:crypto');
const enrollmentSchema = require('./device-enrollment-schema');
const { revokeDeviceKeys } = require('./device-credentials');

const timestampFormat = "'%Y-%m-%dT%H:%M:%fZ'";
const utcNow = `strftime(${timestampFormat}, 'now')`;
const lastUpdate = `max(updated_at, ${utcNow})`;
const platforms = ['android', 'ios', 'windows', 'macos', 'linux', 'unknown'];
const deviceTypes = ['mobile', 'tablet', 'desktop', 'unknown'];
const metadataFields = ['platform', 'device_type', 'device_model', 'os_version'];
const modelLimit = 100;
const osVersionLimit = 40;
function enumColumn(name, values) {
  return `${name} TEXT NOT NULL DEFAULT 'unknown' CHECK (${name} IN (${values.map(v => "'" + v + "'").join(', ')}))`;
}
function textColumn(name, limit) {
  return `${name} TEXT CHECK (length(${name}) BETWEEN 1 AND ${limit} AND ${name} = trim(${name}) AND instr(${name}, char(0)) = 0 AND ${name} NOT GLOB ('*[' || char(1) || '-' || char(31) || char(127) || ']*'))`;
}
const metadataColumns = [
  enumColumn('platform', platforms), enumColumn('device_type', deviceTypes),
  textColumn('device_model', modelLimit), textColumn('os_version', osVersionLimit),
  `last_seen_at TEXT CHECK (last_seen_at IS strftime(${timestampFormat}, last_seen_at, '+0 seconds'))`,
];
const baseColumns = `CREATE TABLE devices (
  id TEXT PRIMARY KEY NOT NULL CHECK (
    length(id) = 36 AND instr(id, char(0)) = 0
    AND id GLOB '????????-????-4???-[89ab]???-????????????'
    AND length(replace(id, '-', '')) = 32
    AND replace(id, '-', '') NOT GLOB '*[^0-9a-f]*'
  ),
  owner_staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  label TEXT NOT NULL CHECK (
    length(label) BETWEEN 1 AND 100 AND label = trim(label) AND instr(label, char(0)) = 0
    AND label NOT GLOB ('*[' || char(1) || '-' || char(31) || char(127) || ']*')
  ),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'revoked')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 9007199254740991),
  created_at TEXT NOT NULL DEFAULT (${utcNow}),
  updated_at TEXT NOT NULL DEFAULT (${utcNow}),
  revoked_at TEXT`;
const tableConstraints = `,
  CHECK (created_at IS strftime(${timestampFormat}, created_at, '+0 seconds')),
  CHECK (updated_at IS strftime(${timestampFormat}, updated_at, '+0 seconds') AND updated_at >= created_at),
  CHECK ((status = 'pending' AND revoked_at IS NULL) OR (status = 'revoked' AND revoked_at IS updated_at))
) STRICT`;
const legacyTableSql = baseColumns + tableConstraints;
// SQLite appends each ADD COLUMN after the last column and before table constraints.
const tableSql = [baseColumns, ...metadataColumns].join(', ') + tableConstraints;
const indexSql = 'CREATE INDEX devices_owner_status ON devices(owner_staff_id, status)';

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

function schemaVersion(db) {
  const objects = db.prepare(`SELECT name, sql FROM sqlite_schema WHERE
    (tbl_name = 'devices' COLLATE NOCASE AND sql IS NOT NULL)
    OR name COLLATE NOCASE IN ('devices', 'devices_owner_status')`).all();
  if (objects.length === 0) return 0;
  const schema = new Map(objects.map(row => [row.name, row.sql]));
  // SQLite preserves the original DDL text. Normalize insignificant formatting
  // so frozen legacy schemas remain recognizable after a source reformat.
  const normalizeSql = value => String(value).replace(/\s+/g, '').replace(/;$/, '').toLowerCase();
  if (objects.length === 2 && normalizeSql(schema.get('devices_owner_status')) === normalizeSql(indexSql)) {
    if (normalizeSql(schema.get('devices')) === normalizeSql(tableSql)) return 2;
    if (normalizeSql(schema.get('devices')) === normalizeSql(legacyTableSql)) return 1;
  }
  fail('DEVICE_SCHEMA_MISMATCH');
}

// Only the explicit initializer/migration calls this inside its transaction.
function installSchema(db) {
  const staffKey = db.prepare('PRAGMA table_info(staff)').all().filter(column => column.pk > 0);
  if (staffKey.length !== 1 || staffKey[0].name !== 'id' || staffKey[0].type.toUpperCase() !== 'TEXT') {
    fail('DEVICE_OWNER_SCHEMA_MISMATCH');
  }
  const version = schemaVersion(db);
  if (version === 2) return false;
  if (version === 0) {
    db.exec(tableSql);
    db.exec(indexSql);
  } else {
    for (const column of metadataColumns) db.exec('ALTER TABLE devices ADD COLUMN ' + column);
  }
  if (schemaVersion(db) !== 2) fail('DEVICE_SCHEMA_MISMATCH');
  return true;
}

function onlyFields(input, required, optional = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || required.some(key => !Object.hasOwn(input, key))
      || Object.keys(input).some(key => !required.includes(key) && !optional.includes(key))) fail('INVALID_DEVICE_FIELDS');
}

function boundedText(value, limit, code) {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/u.test(value)) fail(code);
  const trimmed = value.trim();
  if (!trimmed || Array.from(trimmed).length > limit) fail(code);
  return trimmed;
}

// The caller supplies the authenticated local staff ID separately from the
// untrusted input. All queries, including conflict resolution, use this owner.
function createDeviceRegistry(store) {
  // Join an existing business transaction without committing its other work.
  function write(fn) {
    if (!store.db.isTransaction) return store.tx(fn);
    store.db.exec('SAVEPOINT device_write');
    try {
      const result = fn();
      store.db.exec('RELEASE device_write');
      return result;
    } catch (error) {
      store.db.exec('ROLLBACK TO device_write; RELEASE device_write');
      throw error;
    }
  }

  function read(ownerStaffId, id) {
    const withKeys = enrollmentSchema.installed(store.db);
    const columns = withKeys ? 'd.*, c.id AS active_key' : 'd.*';
    const join = withKeys ? 'LEFT JOIN device_credentials c ON c.device_id=d.id AND c.revoked_at IS NULL' : '';
    const sql = `SELECT ${columns} FROM devices d ${join} WHERE d.owner_staff_id=?`;
    const rows = id === undefined ? store.all(sql+' ORDER BY d.created_at, d.id',ownerStaffId)
      : store.all(sql+' AND d.id=?',ownerStaffId,id);
    for (const device of rows) {
      if (device.active_key && device.status !== 'revoked') {
        device.status = 'linked';
        device.credential_id = device.active_key;
      }
      delete device.active_key;
    }
    return rows;
  }
  function get(ownerStaffId, id) {
    if (typeof id !== 'string') fail('DEVICE_NOT_FOUND');
    const [row] = read(ownerStaffId, id);
    if (!row) fail('DEVICE_NOT_FOUND');
    return row;
  }

  function change(ownerStaffId, id, version, assignments, values) {
    if (!Number.isSafeInteger(version) || version < 1) fail('INVALID_DEVICE_VERSION');
    return write(() => {
      const row = store.one(`UPDATE devices SET ${assignments}, updated_at = ${lastUpdate}, version = version + 1
        WHERE owner_staff_id = ? AND id = ? AND version = ? AND status = 'pending' RETURNING *`,
        ...values, ownerStaffId, id, version);
      if (row) {
        if (row.status === 'revoked' && enrollmentSchema.installed(store.db)) {
          revokeDeviceKeys(store, row.id, Date.parse(row.revoked_at));
        }
        return get(ownerStaffId, id);
      }
      const current = get(ownerStaffId, id);
      fail(current.status === 'revoked' ? 'DEVICE_REVOKED' : 'DEVICE_VERSION_CONFLICT');
    });
  }

  return {
    create(ownerStaffId, input) {
      onlyFields(input, ['label'], metadataFields);
      const label = boundedText(input.label, 100, 'INVALID_DEVICE_LABEL');
      const {platform = 'unknown', device_type = 'unknown', device_model = null, os_version = null} = input;
      if (!platforms.includes(platform) || !deviceTypes.includes(device_type)) fail('INVALID_DEVICE_METADATA');
      const model = device_model === null ? null : boundedText(device_model, modelLimit, 'INVALID_DEVICE_METADATA');
      const os = os_version === null ? null : boundedText(os_version, osVersionLimit, 'INVALID_DEVICE_METADATA');
      return write(() => store.one(`INSERT INTO devices(id, owner_staff_id, label, platform, device_type, device_model, os_version)
        VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`, randomUUID(), ownerStaffId, label, platform, device_type, model, os));
    },
    get,
    list(ownerStaffId) {
      return read(ownerStaffId);
    },
    rename(ownerStaffId, id, input) {
      onlyFields(input, ['label', 'version']);
      return change(ownerStaffId, id, input.version, 'label = ?', [boundedText(input.label, 100, 'INVALID_DEVICE_LABEL')]);
    },
    revoke(ownerStaffId, id, input) {
      onlyFields(input, ['version']);
      return change(ownerStaffId, id, input.version, `status = 'revoked', revoked_at = ${lastUpdate}`, []);
    },
  };
}

module.exports = { installSchema, schemaVersion, createDeviceRegistry };

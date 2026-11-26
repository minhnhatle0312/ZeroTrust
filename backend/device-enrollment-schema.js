// All objects form one migration. A partial or altered installation is never repaired at runtime.
const definitions = {
  device_enrollments: `CREATE TABLE device_enrollments (
    id TEXT PRIMARY KEY, device_id TEXT NOT NULL REFERENCES devices(id), owner_staff_id TEXT NOT NULL REFERENCES staff(id),
    device_version INTEGER NOT NULL CHECK(device_version > 0), reference_hash TEXT NOT NULL UNIQUE CHECK(length(reference_hash)=64),
    issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL CHECK(expires_at > issued_at AND expires_at <= issued_at + 180000),
    state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','cancelled','used')),
    UNIQUE(id,device_id)
  ) STRICT`,
  device_enrollments_open: "CREATE UNIQUE INDEX device_enrollments_open ON device_enrollments(device_id) WHERE state='open'",
  device_challenges: `CREATE TABLE device_challenges (
    hash TEXT PRIMARY KEY CHECK(length(hash)=64), enrollment_id TEXT NOT NULL REFERENCES device_enrollments(id),
    session_hash TEXT NOT NULL CHECK(length(session_hash)=64), public_jwk TEXT NOT NULL,
    issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL CHECK(expires_at > issued_at AND expires_at <= issued_at + 60000),
    state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','cancelled','used'))
  ) STRICT`,
  device_challenges_open: "CREATE UNIQUE INDEX device_challenges_open ON device_challenges(enrollment_id) WHERE state='open'",
  device_credentials: `CREATE TABLE device_credentials (
    id TEXT PRIMARY KEY, device_id TEXT NOT NULL REFERENCES devices(id), enrollment_id TEXT NOT NULL UNIQUE,
    thumbprint TEXT NOT NULL UNIQUE, public_jwk TEXT NOT NULL, linked_at INTEGER NOT NULL, revoked_at INTEGER,
    FOREIGN KEY(enrollment_id,device_id) REFERENCES device_enrollments(id,device_id)
  ) STRICT`,
  device_credentials_active: 'CREATE UNIQUE INDEX device_credentials_active ON device_credentials(device_id) WHERE revoked_at IS NULL',
};

function installed(db) {
  const names = Object.keys(definitions);
  const rows = db.prepare(`SELECT name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND
    (tbl_name COLLATE NOCASE IN ('device_enrollments','device_challenges','device_credentials')
    OR name COLLATE NOCASE IN (${names.map(() => '?').join(',')}))`).all(...names);
  if (!rows.length) return false;
  if (rows.length !== names.length || rows.some(row => definitions[row.name] !== row.sql)) {
    throw Object.assign(Error('ENROLLMENT_SCHEMA_MISMATCH'), {code:'ENROLLMENT_SCHEMA_MISMATCH'});
  }
  return true;
}

function installSchema(db) {
  if (installed(db)) return false;
  if (!db.isTransaction) throw Error('ENROLLMENT_MIGRATION_TRANSACTION_REQUIRED');
  for (const sql of Object.values(definitions)) db.exec(sql);
  return installed(db);
}

module.exports = { installed, installSchema };

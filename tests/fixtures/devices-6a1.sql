-- Frozen DDL from the 6A.1 installer, for migration fixtures only.
CREATE TABLE devices (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revoked_at TEXT,
  CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+0 seconds')),
  CHECK (updated_at IS strftime('%Y-%m-%dT%H:%M:%fZ', updated_at, '+0 seconds') AND updated_at >= created_at),
  CHECK ((status = 'pending' AND revoked_at IS NULL) OR (status = 'revoked' AND revoked_at IS updated_at))
) STRICT;
CREATE INDEX devices_owner_status ON devices(owner_staff_id, status);

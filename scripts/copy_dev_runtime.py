"""A0.2 runtime verification only. Never starts services or opens a business DB."""
import argparse
import base64
import hashlib
import json
import re
import sqlite3
import sys
import uuid
from pathlib import Path
from urllib.parse import quote

sys.path.insert(0, str(Path(__file__).resolve().parent))
import copy_dev as guard


def verify_acl(target):
    from copy_dev_prepare import command
    # Return a boolean only: no environment, secrets or raw ACL output.
    literal = str(target).replace("'", "''")
    script = ("$ErrorActionPreference='Stop';$p='"+literal+"';"
              "$u=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value;"
              "$a=Get-Acl -LiteralPath $p; $ok=$a.AreAccessRulesProtected;"
              "$items=@(Get-Item -LiteralPath $p)+@(Get-ChildItem -LiteralPath $p -Recurse -Force);"
              "foreach($i in $items){foreach($r in (Get-Acl -LiteralPath $i.FullName).Access){"
              "$s=$r.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value;"
              "if($r.AccessControlType -eq 'Allow' -and $s -notin @($u,'S-1-5-18','S-1-5-32-544')){$ok=$false}}};"
              "if($ok){'PASS'}else{'DENY'}")
    result = command(['C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe',
                      '-NoProfile', '-NonInteractive', '-Command', script])
    guard.require(result.strip() == 'PASS', 'RUNTIME_ACL_NOT_PRIVATE')


def verify_ignored():
    from copy_dev_prepare import command
    for relative in ['.local/copy-dev/compose.env','.local/copy-dev/private-credentials.json',
                     '.runtime/copy-dev/provision.json']:
        command(['git','check-ignore','--quiet','--',relative])


def parse_env(text):
    values = {}
    for line in text.splitlines():
        if not line or line.startswith('#'):
            continue
        key, sep, value = line.partition('=')
        guard.require(bool(sep) and key not in values, 'RUNTIME_ENV_FORMAT')
        values[key] = value
    return values


def check_ssha(value, password):
    guard.require(value.startswith('{SSHA}'), 'RUNTIME_LDAP_PASSWORD_HASH')
    raw = base64.b64decode(value[6:], validate=True)
    guard.require(len(raw) >= 36 and raw[:20] == hashlib.sha1(password.encode()+raw[20:]).digest(),
                  'RUNTIME_LDAP_PASSWORD_HASH')


def valid_uuid(value):
    try:
        return str(uuid.UUID(value)) == value
    except (ValueError, TypeError, AttributeError):
        return False


def validate_documents(files):
    from copy_dev_prepare import documents
    expected = documents()  # Fresh synthetic reference in memory, no writes/services.
    guard.require(set(expected).issubset(files), 'RUNTIME_FILES_INCOMPLETE')
    compose = parse_env(files['compose.env'])
    guard.require(set(compose) == set(guard.SECRET_NAMES), 'RUNTIME_CREDENTIAL_KEYS')
    backend = parse_env(files['backend.env'])
    reference = parse_env(expected['backend.env'])
    secrets = ['AUDIT_SERVICE_TOKEN', 'KEYCLOAK_ADMIN_CLIENT_SECRET']
    guard.require(set(backend) == set(reference), 'RUNTIME_BACKEND_KEYS')
    guard.require(all(backend[k] == reference[k] for k in reference if k not in secrets), 'RUNTIME_ENDPOINT_MISMATCH')
    values = [*compose.values(), backend['KEYCLOAK_ADMIN_CLIENT_SECRET']]
    guard.require(all(re.fullmatch(r'[A-Za-z0-9_-]{40,}', value) and len(set(value)) >= 12
                      and value not in guard.SYNTHETIC.values() for value in values)
                  and len(set(values)) == len(values), 'RUNTIME_CREDENTIAL_STRENGTH')
    guard.require(backend['AUDIT_SERVICE_TOKEN'] == compose['COPYDEV_AUDIT_SERVICE_TOKEN'], 'RUNTIME_AUDIT_CREDENTIAL')
    guard.require(json.loads(files['compose.json']) == json.loads(expected['compose.json']), 'RUNTIME_COMPOSE_SCOPE')
    guard.require(files['web-unified/.env'] == expected['web-unified/.env'], 'RUNTIME_FRONTEND_SCOPE')
    realm = json.loads(files['keycloak/realm.json'])
    target = json.loads(expected['keycloak/realm.json'])
    guard.require({k:v for k,v in realm.items() if k not in ['users','clients']} ==
                  {k:v for k,v in target.items() if k not in ['users','clients']}, 'RUNTIME_REALM_POLICY')
    target['clients'][1]['secret'] = backend['KEYCLOAK_ADMIN_CLIENT_SECRET']
    guard.require(realm['clients'] == target['clients'], 'RUNTIME_CLIENT_POLICY')
    staff = json.loads(files['backend/proposed-staff.json'])
    guard.require(len(staff) == len(target['users']) == len(realm['users']), 'RUNTIME_SYNTHETIC_USERS')
    guard.require(len({s['id'] for s in staff}) == len(staff), 'RUNTIME_DUPLICATE_ID')
    expected_staff = json.loads(expected['backend/proposed-staff.json'])
    for user, sample, record, expected_record in zip(realm['users'], target['users'], staff, expected_staff):
        sample['id'] = user['id']
        expected_record['id'] = user['id']
        guard.require(valid_uuid(user['id']) and user == sample,
                      'RUNTIME_SYNTHETIC_USER_POLICY')
        guard.require(record == expected_record and record['username'] == user['username']
                      and [record['role']] == user['realmRoles'], 'RUNTIME_PROPOSED_IDENTITY')
    private = json.loads(files['private-credentials.json'])
    guard.require(set(private) == {'ldap_reader', 'ldap_admin'} and
                  all(re.fullmatch(r'[A-Za-z0-9_-]{40,}', v) and len(set(v)) >= 12 for v in private.values()), 'RUNTIME_LDAP_CREDENTIAL')
    guard.require(len(set([*values,*private.values()])) == len(values)+len(private), 'RUNTIME_CREDENTIAL_REUSE')
    slapd = files['ldap/bootstrap/slapd.conf']
    hashes = re.findall(r'^rootpw (\S+)$', slapd, re.M)
    guard.require(len(hashes) == 1, 'RUNTIME_LDAP_CONFIG')
    check_ssha(hashes[0], private['ldap_admin'])
    normalize = lambda text: re.sub(r'^rootpw \S+$', 'rootpw CHECKED_HASH', text, flags=re.M)
    guard.require(normalize(slapd) == normalize(expected['ldap/bootstrap/slapd.conf']), 'RUNTIME_LDAP_CONFIG')
    ldif = files['ldap/bootstrap/bootstrap.ldif']
    hashes = re.findall(r'^userPassword:: (\S+)$', ldif, re.M)
    guard.require(len(hashes) == 1, 'RUNTIME_LDIF')
    check_ssha(base64.b64decode(hashes[0], validate=True).decode(), private['ldap_reader'])
    normalize_ldif = lambda text: re.sub(r'^userPassword:: \S+$', 'userPassword:: CHECKED_HASH', text, flags=re.M)
    guard.require(normalize_ldif(ldif) == normalize_ldif(expected['ldap/bootstrap/bootstrap.ldif']), 'RUNTIME_LDIF')
    plan = json.loads(files['private/federation-plan.json'])
    target_plan = json.loads(expected['private/federation-plan.json'])
    target_plan['provider']['config']['bindCredential'] = [private['ldap_reader']]
    guard.require(plan == target_plan, 'RUNTIME_FEDERATION_POLICY')
    manifest = json.loads(files['manifest.json'])
    guard.require(manifest['project'] == guard.PROJECT and manifest['realm'] == guard.REALM
                  and manifest['state'] == 'prepared-not-provisioned' and manifest['identityVerified'] is False
                  and valid_uuid(manifest['deploymentId']), 'RUNTIME_MANIFEST')
    return compose


def seal(target):
    entries = {}
    for file in target.rglob('*'):
        guard.checked_path(str(file))
        if file.is_file():
            entries[file.relative_to(target).as_posix()] = hashlib.sha256(file.read_bytes()).hexdigest()
    with (target/'prepared-files.json').open('x', encoding='utf-8') as stream:
        json.dump(entries, stream, indent=2)


RUNTIME_DATABASE = 'backend/attendance.sqlite'
RUNTIME_DATABASE_SUFFIXES = ('-wal', '-shm')
PROVISION_RESIDUE = re.compile(
    r'^backend/\.attendance\.sqlite\.provision-[0-9]+-[0-9a-f]{8}-'
    r'[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
    r'(?:-(?:wal|shm|journal))?$', re.I)


def verify_artifacts(target, paths):
    """Verify sealed inputs separately from explicitly named SQLite runtime files."""
    entries = json.loads((target/'prepared-files.json').read_text(encoding='utf-8'))
    observed = {f.relative_to(target).as_posix() for f in paths if f.is_file()}
    expected = set(entries) | {'prepared-files.json'}
    extra = observed - expected
    runtime_files = {RUNTIME_DATABASE, *(RUNTIME_DATABASE + suffix for suffix in RUNTIME_DATABASE_SUFFIXES)}
    if any(PROVISION_RESIDUE.fullmatch(relative) for relative in extra):
        guard.require(False, 'RUNTIME_PROVISION_RESIDUE_REQUIRES_REVIEW')
    if extra - runtime_files:
        guard.require(False, 'RUNTIME_ARTIFACT_SET_CHANGED')
    sidecars = extra & (runtime_files - {RUNTIME_DATABASE})
    if sidecars:
        guard.require(RUNTIME_DATABASE in observed, 'RUNTIME_DATABASE_SIDECAR_WITHOUT_MAIN')
    guard.require(expected <= observed, 'RUNTIME_ARTIFACT_SET_CHANGED')
    for relative, digest in entries.items():
        file = guard.checked_path(str(target/relative))
        guard.require(file.is_relative_to(target) and hashlib.sha256(file.read_bytes()).hexdigest() == digest,
                      'RUNTIME_ARTIFACT_CHANGED')


def validate_runtime_database(target, manifest):
    """Open SQLite read-only and validate deployment marker, required schema and integrity."""
    database = target / RUNTIME_DATABASE
    if not database.exists():
        return {'state': 'NOT_INITIALIZED'}
    database = guard.checked_path(str(database))
    uri = 'file:' + quote(str(database.resolve()).replace('\\', '/'), safe='/:') + '?mode=ro'
    try:
        connection = sqlite3.connect(uri, uri=True, timeout=5)
        try:
            connection.execute('PRAGMA query_only=ON')
            marker = connection.execute(
                'SELECT project,realm,deployment_id FROM copy_dev_identity').fetchall()
            guard.require(len(marker) == 1 and marker[0] ==
                          (manifest.get('project'), manifest.get('realm'), manifest.get('deploymentId')),
                          'RUNTIME_DATABASE_IDENTITY_MISMATCH')
            required = {
                'staff': {'id','username','role','team','governance_state','identity_source','mfa_required'},
                'attendance': {'id','user_id','day'}, 'corrections': {'id','user_id','status'},
                'attendance_sessions': {'id','user_id','day','check_in','check_out'},
                'attendance_qr_challenges': {'hash','owner','action','issued','expires','state'},
                'events': {'id','decision'}, 'identity_events': {'id','time','type'},
                'actions': {'id','state'}, 'employee_profiles': {'staff_id','updated_at'},
                'employee_avatars': {'staff_id','revision','image'}, 'audit_meta': {'key','value'},
                'audit_outbox': {'seq','payload'}, 'audit_delivery': {'id'},
                'collector_state': {'name'}, 'devices': {'id','owner_staff_id','status','version'},
                'device_enrollments': {'id','device_id','owner_staff_id','state'},
                'device_challenges': {'hash','enrollment_id','state'},
                'device_credentials': {'id','device_id','revoked_at'},
            }
            for table, columns in required.items():
                found = {row[1] for row in connection.execute(f'PRAGMA table_info("{table}")')}
                guard.require(columns <= found, 'RUNTIME_DATABASE_SCHEMA_MISMATCH')
            guard.require(connection.execute('SELECT 1 FROM staff LIMIT 1').fetchone() is not None,
                          'RUNTIME_DATABASE_EMPTY')
            meta = dict(connection.execute(
                "SELECT key,value FROM audit_meta WHERE key IN ('projection_version','instance')"))
            guard.require(meta.get('projection_version') == '2' and bool(meta.get('instance')),
                          'RUNTIME_DATABASE_AUDIT_SCHEMA')
            triggers = {row[0] for row in connection.execute(
                "SELECT name FROM sqlite_schema WHERE type='trigger'")}
            guard.require({'audit_events_insert','audit_identity_events_insert'} <= triggers,
                          'RUNTIME_DATABASE_AUDIT_SCHEMA')
            collectors = {row[0] for row in connection.execute('SELECT name FROM collector_state')}
            guard.require({'keycloak','keycloak-admin'} <= collectors,
                          'RUNTIME_DATABASE_COLLECTOR_SCHEMA')
            integrity = connection.execute('PRAGMA integrity_check').fetchone()
            guard.require(integrity and integrity[0] == 'ok', 'RUNTIME_DATABASE_INTEGRITY_FAILED')
            guard.require(connection.execute('PRAGMA foreign_key_check').fetchone() is None,
                          'RUNTIME_DATABASE_FOREIGN_KEY_FAILED')
            return {'state': 'VALIDATED_READ_ONLY'}
        finally:
            connection.close()
    except guard.Stop:
        raise
    except sqlite3.Error:
        guard.require(False, 'RUNTIME_DATABASE_READ_FAILED')


def check():
    from copy_dev_prepare import command, preflight
    preflight()  # Inherited environment, Docker identity/resources and current ports.
    target = guard.checked_path('.local/copy-dev')
    guard.require(target.is_dir(), 'RUNTIME_NOT_PREPARED')
    verify_ignored()
    # Reject redirects before ACL traversal, including descendants.
    paths = list(target.rglob('*'))
    for file in paths:
        guard.checked_path(str(file))
    verify_acl(target)
    verify_artifacts(target, paths)
    from copy_dev_prepare import documents
    files = {name:(target/name).read_text(encoding='utf-8') for name in documents()}
    credentials = validate_documents(files)
    database_state = validate_runtime_database(target, json.loads(files['manifest.json']))
    openssl = 'C:/Program Files/Git/usr/bin/openssl.exe'
    tls = target/'ldap/bootstrap'
    command([openssl,'verify','-CAfile',str(tls/'ca.crt'),'-verify_hostname','ldap',str(tls/'server.crt')])
    cert = command([openssl,'x509','-in',str(tls/'server.crt'),'-pubkey','-noout'])
    key = command([openssl,'pkey','-in',str(tls/'server.key'),'-pubout'])
    guard.require(cert.strip() == key.strip(), 'RUNTIME_TLS_KEY_MISMATCH')
    args = [guard.docker_executable(),'--context',guard.CONTEXT,'compose','--project-name',guard.PROJECT,
            '--project-directory',str(guard.ROOT),'--env-file',str(target/'compose.env'),
            '-f',str(target/'compose.json'),'config','--format','json']
    resolved = json.loads(command(args))  # Raw resolved secrets never printed or saved.
    guard.validate_resolved(json.loads(files['compose.json']), resolved, credentials)
    return {'status':'PASS','phase':'A0.2.2','project':guard.PROJECT,'docker_write':False,
            'runtime_identity':'prepared-not-provisioned','services_started':False,
            'database':database_state['state'],'requires_separate_approval':True}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['check'])
    parser.parse_args()
    try:
        print(json.dumps(check()))
    except Exception as error:
        print(json.dumps({'status':'BLOCKED','code':str(error) if isinstance(error,guard.Stop) else 'RUNTIME_CHECK_FAILED'}))
        raise SystemExit(1)

"""Configure same-origin login ONLY for the existing Copy-Dev realm; no resets."""
import argparse
import contextlib
import csv
import io
import json
import shutil
import sqlite3
from datetime import datetime, timezone
import uuid

import copy_dev as guard
from copy_dev_import_realm import admin_token, request
from copy_dev_prepare import command
from copy_dev_runtime import parse_env, verify_acl

OLD = 'http://localhost:18080/realms/' + guard.REALM
NEW = 'http://localhost:15175/realms/' + guard.REALM
RUNTIME = '.local/copy-dev-backups/reset-20261202T101458Z/backend-runtime.env'


def snapshot():
    folder = guard.checked_path('.local/copy-dev-backups') / ('local-login-' +
        datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + uuid.uuid4().hex[:8])
    command(['git', 'check-ignore', '--quiet', '--', folder.relative_to(guard.ROOT).as_posix() + '/realm.json'])
    folder.mkdir()
    who = command(['C:/Windows/System32/whoami.exe', '/user', '/fo', 'csv', '/nh'])
    sid = list(csv.reader(io.StringIO(who)))[0][1]
    guard.require(sid.startswith('S-1-') and all(c.isdigit() or c in 'S-' for c in sid), 'OWNER_INVALID')
    command(['C:/Windows/System32/icacls.exe', str(folder), '/inheritance:r', '/grant:r', '*' + sid + ':(OI)(CI)F'])
    verify_acl(folder)
    return folder


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    guard.require(args.apply, 'EXPLICIT_APPLY_REQUIRED')
    env_file = guard.checked_path(RUNTIME)
    verify_acl(env_file.parent)
    env_text = env_file.read_text(encoding='utf-8')
    env = parse_env(env_text)
    guard.require(env['KEYCLOAK_ISSUER'] == OLD, 'ALREADY_CHANGED_OR_UNEXPECTED_ISSUER')
    guard.require(env['KEYCLOAK_INTERNAL_ISSUER'] == 'http://127.0.0.1:18080/realms/' + guard.REALM, 'WRONG_TRANSPORT')
    token = admin_token(parse_env(guard.checked_path('.local/copy-dev/compose.env').read_text(encoding='utf-8')))
    base = '/admin/realms/' + guard.REALM
    status, realm = request(base, token=token)
    guard.require(status == 200 and realm['realm'] == guard.REALM, 'WRONG_REALM')
    folder = snapshot()
    (folder / 'realm.json').write_text(json.dumps(realm), encoding='utf-8')
    shutil.copyfile(env_file, folder / 'backend-runtime.env')
    database = guard.checked_path('.local/copy-dev/backend/attendance.sqlite')
    with contextlib.closing(sqlite3.connect(database)) as db:
        with contextlib.closing(sqlite3.connect(folder / 'attendance.sqlite')) as backup:
            db.backup(backup)
        rows = db.execute('SELECT DISTINCT issuer FROM staff_identity_bindings').fetchall()
        guard.require(all(row[0] == OLD for row in rows), 'BINDING_ISSUER_UNEXPECTED')
    verify_acl(folder)
    print('BACKUP=' + folder.relative_to(guard.ROOT).as_posix(), flush=True)
    # Verify exact Docker project and service before copying the theme.
    docker = [guard.docker_executable(), '--context', guard.CONTEXT]
    ids = command(docker + ['ps', '--filter', 'label=com.docker.compose.project=' + guard.PROJECT,
        '--filter', 'label=com.docker.compose.service=keycloak', '--format', '{{.ID}}']).split()
    guard.require(len(ids) == 1, 'KEYCLOAK_CONTAINER_COUNT')
    command(docker + ['cp', str(guard.checked_path('keycloak/themes/nhip-local')), ids[0] + ':/opt/keycloak/themes/nhip-local'])
    updated = dict(realm)
    updated['attributes'] = {**realm.get('attributes', {}), 'frontendUrl': 'http://localhost:15175'}
    updated.update(loginTheme='nhip-local', displayName='Nhịp Workspace', internationalizationEnabled=True,
                   defaultLocale='vi', supportedLocales=sorted(set(realm.get('supportedLocales', []) + ['vi', 'en'])))
    status, _ = request(base, token=token, method='PUT', body=json.dumps(updated).encode())
    guard.require(status in (200, 204), 'REALM_UPDATE_FAILED')
    try:
        with contextlib.closing(sqlite3.connect(database)) as db:
            with db:
                count = db.execute('UPDATE staff_identity_bindings SET issuer=? WHERE issuer=?', (NEW, OLD)).rowcount
        guard.require(env_text.count('KEYCLOAK_ISSUER=' + OLD) == 1, 'ENV_ISSUER_COUNT')
        env_file.write_text(env_text.replace('KEYCLOAK_ISSUER=' + OLD, 'KEYCLOAK_ISSUER=' + NEW), encoding='utf-8')
    except Exception:
        request(base, token=token, method='PUT', body=json.dumps(realm).encode())
        with contextlib.closing(sqlite3.connect(database)) as db:
            with db:
                db.execute('UPDATE staff_identity_bindings SET issuer=? WHERE issuer=?', (OLD, NEW))
        env_file.write_text(env_text, encoding='utf-8')
        raise guard.Stop('APPLY_FAILED_ROLLBACK_ATTEMPTED') from None
    (folder / 'receipt.json').write_text(json.dumps({'realm': guard.REALM, 'issuer': NEW,
        'bindingsUpdated': count, 'themeContainer': ids[0], 'runtimeEnv': RUNTIME}), encoding='utf-8')
    print('LOCAL_LOGIN_CONFIGURED bindings=' + str(count))


if __name__ == '__main__':
    try:
        main()
    except guard.Stop as error:
        print(str(error))
        raise SystemExit(1)
    except Exception:
        print('LOCAL_LOGIN_FAILED_DETAILS_SUPPRESSED')
        raise SystemExit(1)

"""Explicitly requested Copy-Dev reset. Never targets another Compose project.

Default: read-only plan. --reset: private backup, reset the verified three volumes,
then recreate infrastructure. Further configuration is a separate resumable step.
Outputs are allowlisted; Docker output and credentials never reach the terminal.
"""
import argparse
import csv
import io
import json
import shutil
import socket
import sqlite3
import subprocess
import sys
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import copy_dev as guard
from copy_dev_import_check import check, docker
from copy_dev_runtime import verify_acl
from copy_dev_prepare import command

ROOT = guard.ROOT
TARGET = ROOT / '.local/copy-dev'
VOLUMES = {'zt-copy-dev_iam_pg', 'zt-copy-dev_audit_pg', 'zt-copy-dev_ldap_data'}


def assert_volume_scope(volumes, containers):
    guard.require({v['Name'] for v in volumes} == VOLUMES, 'VOLUME_SET_MISMATCH')
    for volume in volumes:
        guard.require(volume.get('Labels', {}).get('com.docker.compose.project') == guard.PROJECT,
                      'FOREIGN_VOLUME')
    for container in containers:
        uses = {m.get('Name') for m in container.get('Mounts', [])} & VOLUMES
        if uses:
            guard.require(container.get('Config', {}).get('Labels', {}).get('com.docker.compose.project') == guard.PROJECT,
                          'FOREIGN_VOLUME_CONSUMER')


def plan():
    files, credentials = check()
    for port in (13001, 15175):
        with socket.socket() as probe:
            guard.require(probe.connect_ex(('127.0.0.1', port)) != 0, 'APPLICATION_MUST_BE_STOPPED')
    ids = docker(['ps', '-aq']).decode().split()
    containers = json.loads(docker(['inspect', *ids])) if ids else []
    volumes = json.loads(docker(['volume', 'inspect', *sorted(VOLUMES)]))
    assert_volume_scope(volumes, containers)
    guard.require(TARGET.resolve() == TARGET and not TARGET.is_symlink(), 'REDIRECTED_TARGET')
    print('RESET_SCOPE_PASS: zt-copy-dev only; three volumes and Copy-Dev SQLite')
    return files, credentials


def private_folder():
    folder = ROOT / '.local/copy-dev-backups' / ('reset-' + datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ'))
    guard.require(folder.resolve().is_relative_to(ROOT.resolve()), 'BACKUP_OUTSIDE_WORKSPACE')
    folder.mkdir(parents=True, exist_ok=False)
    rows = list(csv.reader(io.StringIO(command(['whoami.exe', '/user', '/fo', 'csv', '/nh']))))
    sid = rows[0][1]
    guard.require(sid.startswith('S-1-'), 'OWNER_SID_INVALID')
    command(['icacls.exe', str(folder), '/inheritance:r', '/grant:r', '*' + sid + ':(OI)(CI)F'])
    verify_acl(folder)
    return folder


def compose(*args):
    result = subprocess.run([guard.docker_executable(), '--context', guard.CONTEXT,
        'compose', '--project-name', guard.PROJECT, '--env-file', str(TARGET/'compose.env'),
        '-f', str(TARGET/'compose.json'), *args], cwd=ROOT, env=guard.child_env(),
        capture_output=True, timeout=180)
    guard.require(result.returncode == 0, 'COMPOSE_OPERATION_FAILED')


def reset():
    files, _ = plan()
    folder = private_folder()
    for relative, content in files.items():
        target = folder / 'artifacts' / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding='utf-8')
    for service, user, database in [('postgres','keycloak_copy_dev','keycloak_copy_dev'),
                                     ('audit-db','audit_copy_dev','audit_copy_dev')]:
        dump = docker(['exec', guard.PROJECT+'-'+service+'-1', 'pg_dump', '-Fc', '-U', user, '-d', database])
        guard.require(dump.startswith(b'PGDMP'), 'DATABASE_BACKUP_INVALID')
        (folder/(database+'.dump')).write_bytes(dump)
    ldap = docker(['exec', guard.PROJECT+'-ldap-1', 'slapcat', '-f', '/bootstrap/slapd.conf'])
    guard.require(b'dn:' in ldap, 'LDAP_BACKUP_INVALID')
    (folder/'directory.ldif').write_bytes(ldap)
    database = TARGET/'backend/attendance.sqlite'
    if database.exists():
        with closing(sqlite3.connect(database.as_uri()+'?mode=ro', uri=True)) as source:
            with closing(sqlite3.connect(folder/'attendance.sqlite')) as dest:
                source.backup(dest)
                guard.require(dest.execute('PRAGMA integrity_check').fetchone()[0] == 'ok', 'BACKUP_INTEGRITY')
    verify_acl(folder)
    state = {'project':guard.PROJECT,'backup':str(folder.relative_to(ROOT)), 'stage':'backup-complete'}
    state_file = folder/'reset-state.json'
    state_file.write_text(json.dumps(state), encoding='utf-8')
    # Revalidate every scope check immediately before deletion; no wildcard volumes.
    plan()
    compose('down', '--volumes')
    state['stage']='volumes-removed';state_file.write_text(json.dumps(state), encoding='utf-8')
    finish_reset(state_file)


def finish_reset(state_file):
    state_file=guard.checked_path(str(state_file))
    guard.require(state_file.is_relative_to(ROOT/'.local/copy-dev-backups') and state_file.name=='reset-state.json','INVALID_RESET_RECEIPT')
    folder=state_file.parent
    verify_acl(folder)
    state=json.loads(state_file.read_text())
    guard.require(state.get('project')==guard.PROJECT and state.get('stage')=='volumes-removed','RESET_RESUME_STATE')
    existing=set(docker(['volume','ls','--format','{{.Name}}']).decode().split())
    guard.require(not existing & VOLUMES,'RESET_VOLUMES_STILL_PRESENT')
    for port in (13001,15175):
        with socket.socket() as probe:
            guard.require(probe.connect_ex(('127.0.0.1',port))!=0,'APPLICATION_MUST_BE_STOPPED')
    for name in ('attendance.sqlite', 'attendance.sqlite-wal', 'attendance.sqlite-shm', 'staff.json'):
        target = guard.checked_path(str(TARGET/'backend'/name))
        if target.exists():
            guard.require(target.is_file() and not target.is_symlink(), 'UNSAFE_RUNTIME_FILE')
            if name == 'staff.json': shutil.copyfile(target, folder/name)
            target.unlink()
    compose('up', '-d')
    state['stage']='infrastructure-started';state_file.write_text(json.dumps(state), encoding='utf-8')
    print('RESET_INFRASTRUCTURE_STARTED')
    print('PRIVATE_BACKUP='+str(folder.relative_to(ROOT)))


if __name__ == '__main__':
    parser=argparse.ArgumentParser();group=parser.add_mutually_exclusive_group();group.add_argument('--reset',action='store_true');group.add_argument('--resume')
    args=parser.parse_args()
    try:
        finish_reset(args.resume) if args.resume else reset() if args.reset else plan()
    except Exception as error:
        print('BLOCKED',str(error) if isinstance(error,guard.Stop) else type(error).__name__)
        raise SystemExit(1)

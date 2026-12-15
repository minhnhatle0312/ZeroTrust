"""Explicit encrypted backup; does not stop services, prune snapshots or restore live data."""
import argparse
import hashlib
import json
import shutil
import sqlite3
import subprocess
import tempfile
import tarfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PRIVATE = ROOT / '.local' / 'copy-dev'

def command_to_file(args, target):
    with target.open('xb') as stream:
        result = subprocess.run(args, stdout=stream, stderr=subprocess.DEVNULL, timeout=600)
    if result.returncode or target.stat().st_size == 0:
        raise RuntimeError('BACKUP_COMPONENT_FAILED')

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--recipient', required=True, help='age public recovery recipient; never a private key')
    parser.add_argument('--keep-days', type=int, default=14, help='Mark older snapshots; never delete automatically')
    args = parser.parse_args()
    if not args.recipient.startswith('age1') or args.keep_days < 1 or args.keep_days > 3650:
        raise RuntimeError('INVALID_BACKUP_POLICY')
    age = shutil.which('age')
    if not age:
        raise RuntimeError('AGE_ENCRYPTION_TOOL_REQUIRED')
    source = PRIVATE / 'backend' / 'attendance.sqlite'
    if not source.is_file():
        raise RuntimeError('DATABASE_NOT_FOUND')
    manifest = json.loads((PRIVATE / 'manifest.json').read_text(encoding='utf-8-sig'))
    out = PRIVATE / 'backups'
    out.mkdir(exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    snapshot = out / (stamp + '.tar.age')
    # Plaintext temporary files stay within the private Copy-Dev tree, not the shared OS temp folder.
    with tempfile.TemporaryDirectory(prefix='backup-staging-', dir=PRIVATE) as tmp:
        stage = Path(tmp)
        with sqlite3.connect(source.resolve().as_uri() + '?mode=ro', uri=True) as src:
            rows = src.execute('SELECT project,realm,deployment_id FROM copy_dev_identity').fetchall()
            if rows != [('zt-copy-dev', 'company-iam-copy-dev', manifest['deploymentId'])]:
                raise RuntimeError('DATABASE_IDENTITY_MISMATCH')
            with sqlite3.connect(stage / 'attendance.sqlite') as dst:
                src.backup(dst)
        for component, container in [('iam', 'zt-copy-dev-postgres-1'), ('audit', 'zt-copy-dev-audit-db-1')]:
            command_to_file(['docker', '--context', 'desktop-linux', 'exec', container, 'sh', '-c',
                             'exec pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"'], stage / (component + '.dump'))
        command_to_file(['docker', '--context', 'desktop-linux', 'exec', 'zt-copy-dev-ldap-1', 'slapcat'], stage / 'directory.ldif')
        files = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in stage.iterdir()}
        metadata = {'schema': 1, 'createdAt': stamp, 'deploymentId': manifest['deploymentId'],
                    'consistency': 'per-service snapshots; not a distributed transaction', 'files': files,
                    'restoreVerified': False, 'configurationIncluded': False}
        (stage / 'manifest.json').write_text(json.dumps(metadata, indent=2), encoding='utf-8')
        archive = stage / 'snapshot.tar'
        with tarfile.open(archive, 'w') as tar:
            for name in [*files, 'manifest.json']:
                tar.add(stage / name, arcname=name)
        result = subprocess.run([age, '-r', args.recipient, '-o', str(snapshot), str(archive)],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=600)
        if result.returncode or not snapshot.is_file():
            raise RuntimeError('BACKUP_ENCRYPTION_FAILED')
    digest = hashlib.sha256(snapshot.read_bytes()).hexdigest()
    status = {'createdAt': datetime.now(timezone.utc).isoformat(), 'file': snapshot.name, 'sha256': digest, 'encrypted': True,
              'keepDays': args.keep_days, 'restoreVerified': False, 'components': ['business', 'iam', 'audit', 'ldap']}
    (out / (stamp + '.json')).write_text(json.dumps(status, indent=2), encoding='utf-8')
    pending = out / 'latest.pending.json'
    pending.write_text(json.dumps(status), encoding='utf-8')
    pending.replace(out / 'latest.json')
    print('ENCRYPTED_BACKUP_CREATED; RESTORE_NOT_VERIFIED')

if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        message = str(error)
        print(message if message.isupper() and message.replace('_', '').isalpha() else 'BACKUP_FAILED')
        raise SystemExit(1)

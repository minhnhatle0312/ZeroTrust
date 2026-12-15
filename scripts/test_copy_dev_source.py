"""Run only fixture suites: no dotenv, live sockets or existing database files."""
import os
from pathlib import Path
import subprocess
import sys
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
SUITES = ('operations', 'directory-errors', 'identity-bindings',
          'identity-bindings.integration', 'security', 'employee-profiles', 'avatars', 'sso', 'audit',
          'attendance-query', 'unified-access', 'api-policy', 'copy-dev-migrate', 'copy-dev-initialize', 'copy-dev-startup',
          'week5-10', 'incidents', 'phase2', 'devices', 'device-api', 'device-enrollments', 'device-credentials',
          'qr-lan-startup')

def main():
    args = sys.argv[1:]
    targeted = len(args) == 2 and args[0] == '--suite' and args[1] in SUITES
    if args not in [[], ['--matrix-only']] and not targeted:
        raise SystemExit('Allowed: --matrix-only or --suite <registered suite>')
    failed = 0
    folder = str(ROOT / ('.test-copy-source-' + uuid4().hex))
    os.mkdir(folder)  # Retain fixtures; never recursively remove paths in this runner.
    env = {key: value for key, value in os.environ.items()
           if key.upper() in {'PATH', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'COMSPEC', 'PATHEXT'}}
    env.update(IAM_TEST_ROOT=folder, NODE_ENV='test', TEMP=folder, TMP=folder)
    if sys.argv[1:] == ['--matrix-only']:
        result = subprocess.run(['node', '--require', str(ROOT/'tests/isolated-node.cjs'),
                                 str(ROOT/'scripts/export_api_matrix.cjs')], cwd=ROOT, env=env,
                                capture_output=True, text=True, encoding='utf-8', errors='replace')
        print(result.stdout, end='')
        if result.returncode:
            print(result.stderr)
        else:
            print('Matrix:', str(Path(folder)/'api-security-matrix.json'))
        return result.returncode
    for suite in ([args[1]] if targeted else SUITES):
        target = ROOT / 'backend' / (suite + '.test.js')
        if not target.is_file():
            print('MISSING suite:', suite, flush=True)
            failed += 1
            continue
        result = subprocess.run(['node', '--test-reporter=tap', '--require', str(ROOT / 'tests/isolated-node.cjs'), str(target)],
                                cwd=ROOT, env=env, check=False, capture_output=True, encoding='utf-8', errors='replace')
        print('SUITE:', suite, flush=True)
        for line in result.stdout.splitlines():
            if line.startswith(('# tests', '# pass', '# fail')) or result.returncode:
                print(line.encode('ascii', 'backslashreplace').decode(), flush=True)
        if result.returncode:
            print(result.stderr.encode('ascii','backslashreplace').decode(), flush=True)
        failed += result.returncode != 0
    return int(bool(failed))

if __name__ == '__main__':
    raise SystemExit(main())

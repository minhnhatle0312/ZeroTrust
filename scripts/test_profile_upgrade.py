"""Isolated frontend tests/build; never load application env or start services."""
import os
from pathlib import Path
import subprocess
import sys
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]

def main():
    if sys.argv[1:] not in [[], ['--unit-only'], ['--unified-browser-only'], ['--build-only'], ['--qr-lan-build-only']]:
        raise SystemExit('Allowed: --unit-only, --unified-browser-only, --build-only, --qr-lan-build-only')
    folder = ROOT / ('.test-profile-upgrade-' + uuid4().hex)
    folder.mkdir()
    env = {key: value for key, value in os.environ.items()
           if key.upper() in {'PATH', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT'}}
    env.update(IAM_TEST_ROOT=str(folder), TEMP=str(folder), TMP=str(folder), NODE_ENV='test')
    jobs = [
        ('profile-unit', ['node', 'tests/employee-profile.test.mjs']),
        ('unified-unit', ['node', 'tests/unified.test.mjs']),
        ('qr-lan-unit', ['node', 'tests/qr-lan-web.test.mjs']),
        ('artifact-unit', ['node', 'tests/unified-artifact.test.mjs']),
        ('device-ui-unit', ['node', 'tests/device-enrollment-ui.test.mjs']),
        ('workspace-unit', ['node', 'tests/workspace.test.mjs']),
        ('auth-unit', ['node', 'tests/auth-controller.test.mjs']),
        ('api-unit', ['node', 'tests/api-client.test.mjs']),
        ('session-unit', ['node', 'tests/session-monitor.test.mjs']),
        ('frontend-unit', ['node', 'tests/frontend.test.mjs']),
        ('security-view-unit', ['node', 'tests/security-view.test.mjs']),
        ('incident-editor-unit', ['node', 'tests/incident-editor.test.mjs']),
        ('jsx-syntax', ['node', 'tests/profile-jsx.cjs']),
        ('browser', ['node', '--require', str(ROOT/'tests/isolated-node.cjs'), 'tests/profile-browser.cjs']),
        ('unified-browser', ['node', '--require', str(ROOT/'tests/isolated-node.cjs'), 'tests/unified-browser.cjs']),
        ('build-both', ['node', 'tests/copy-dev-build.mjs']),
        ('qr-lan-build', ['node', 'tests/qr-lan-build.mjs']),
    ]
    failed = False
    for name, command in jobs:
        if sys.argv[1:] == ['--build-only'] and name != 'build-both':
            continue
        if sys.argv[1:] == ['--qr-lan-build-only'] and name != 'qr-lan-build':
            continue
        if sys.argv[1:] == ['--unified-browser-only'] and name != 'unified-browser':
            continue
        if sys.argv[1:] == ['--unit-only'] and name in {'browser', 'unified-browser', 'build-both', 'qr-lan-build'}:
            continue
        result = subprocess.run(command, cwd=ROOT, env=env, capture_output=True,
                                encoding='utf-8', errors='replace', timeout=180)
        status = 'PASS' if result.returncode == 0 else 'FAIL'
        if name == 'build-both' and result.returncode and 'web-unified BUILD BLOCKED:' in result.stdout:
            status = 'BLOCKED'
        if name == 'qr-lan-build' and result.returncode and 'QR_LAN_BUILD_BLOCKED_SPAWN_EPERM' in result.stderr:
            status = 'BLOCKED'
        print(name, status, flush=True)
        for line in (result.stdout + result.stderr).splitlines():
            if result.returncode or any(word in line for word in ['tests ', 'pass ', 'fail ', 'BUILD ', 'JSX syntax']):
                print(line.encode('ascii', 'backslashreplace').decode(), flush=True)
        failed |= result.returncode != 0
    return int(failed)

if __name__ == '__main__':
    raise SystemExit(main())

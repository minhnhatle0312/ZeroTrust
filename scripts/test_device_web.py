"""Build synthetic UI fixtures using the local esbuild CLI. No production build or IAM."""
import os
from pathlib import Path
import subprocess
import sys
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]


def main():
    if sys.argv[1:] not in ([], ['--views-only']):
        raise SystemExit('Allowed: --views-only')
    base = ROOT / '.runtime/device-web-tests'
    if base.resolve() != base:
        raise SystemExit('Fixture output must stay in the Copy workspace')
    base.mkdir(parents=True, exist_ok=True)
    folder = base / uuid4().hex
    folder.mkdir()
    modules = ROOT / 'web-unified/node_modules'
    if not (modules / 'vite/package.json').is_file():
        modules = ROOT / 'web-a/node_modules'
    esbuild = modules / ('@esbuild/win32-x64/esbuild.exe' if os.name == 'nt' else 'esbuild/bin/esbuild')
    env = {k: v for k, v in os.environ.items() if k.upper() in
           {'PATH', 'SYSTEMROOT', 'WINDIR', 'SYSTEMDRIVE', 'COMSPEC', 'PATHEXT', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'}}
    env.update(NODE_PATH=str(modules), IAM_TEST_ROOT=str(folder), TEMP=str(folder), TMP=str(folder),
               PLAYWRIGHT_BROWSERS_PATH=str(ROOT / '.tools/browsers'), NODE_ENV='test')

    def run(args):
        return subprocess.run(args, env=env, cwd=ROOT, check=False, timeout=100).returncode

    if run([str(esbuild), 'tests/device-views.test.jsx', '--bundle', '--platform=node', '--packages=external',
            '--loader:.css=empty', '--outfile='+str(folder/'views.cjs')]):
        return 1
    if run(['node', '--require', './tests/isolated-node.cjs', '--test-reporter=tap', str(folder/'views.cjs')]):
        return 1
    if sys.argv[1:]:
        return 0
    if run([str(esbuild), 'tests/fixtures/device-ui.jsx', '--bundle', '--platform=browser',
            '--define:process.env.NODE_ENV="production"', '--outfile='+str(folder/'phone.js')]):
        return 1
    return run(['node', '--require', './tests/isolated-node.cjs', '--test-reporter=tap', 'tests/device-mobile-browser.cjs'])


if __name__ == '__main__':
    raise SystemExit(main())

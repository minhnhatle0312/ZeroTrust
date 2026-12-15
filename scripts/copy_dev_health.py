"""Read-only, unauthenticated probes of fixed copy-dev endpoints; no redirects/proxy."""
import json
from pathlib import Path
import sys
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parent))
import copy_dev as guard

ISSUER = 'http://localhost:18080/realms/' + guard.REALM
TARGETS = {
    'iam': 'http://127.0.0.1:18080/realms/' + guard.REALM + '/.well-known/openid-configuration',
    'backend': 'http://127.0.0.1:13001/health',
    'audit': 'http://127.0.0.1:18090/health',
    'web-unified': 'http://127.0.0.1:15175/',
}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def verify_discovery(value):
    if value.get('issuer') != ISSUER or 'S256' not in value.get('code_challenge_methods_supported', []):
        return False
    for key, suffix in [('authorization_endpoint', '/protocol/openid-connect/auth'),
                        ('token_endpoint', '/protocol/openid-connect/token'),
                        ('jwks_uri', '/protocol/openid-connect/certs')]:
        if value.get(key) != ISSUER + suffix:
            return False
    return True


def probe(name, opener=None):
    guard.require(name in TARGETS, 'UNKNOWN_HEALTH_TARGET')
    opener = opener or urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    try:
        with opener.open(TARGETS[name], timeout=4) as response:
            content = response.read(65537)
            if response.status != 200 or len(content) > 65536:
                return 'FAIL'
            if name == 'iam' and not verify_discovery(json.loads(content)):
                return 'FAIL'
            return 'REACHABLE'  # Never label reachability as integration/authentication PASS.
    except Exception:
        return 'UNAVAILABLE'


def main():
    try:
        endpoint = json.loads(guard.read_command('context'))
        guard.require(endpoint == 'npipe:////./pipe/dockerDesktopLinuxEngine', 'WRONG_ENGINE_ENDPOINT')
        guard.read_command('engine')
    except guard.Stop as error:
        print(json.dumps({'status': 'BLOCKED', 'code': str(error), 'probes': 'NOT_RUN'}))
        return 1
    results = {name: probe(name) for name in TARGETS}
    print(json.dumps({'reachability': results, 'integration': 'NOT_VERIFIED'}))
    return int(any(value != 'REACHABLE' for value in results.values()))


if __name__ == '__main__':
    raise SystemExit(main())

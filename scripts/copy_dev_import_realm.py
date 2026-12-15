"""Create-only online import. Default performs artifact and stack inspection only."""
import argparse
import json
from pathlib import Path
import sys
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parent))
import copy_dev as guard
from copy_dev_health import NoRedirect, verify_discovery
from copy_dev_import_check import check


def request(path, *, body=None, token=None, form=False, method=None, created_location=False):
    headers = {}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    if body is not None:
        headers['Content-Type'] = 'application/x-www-form-urlencoded' if form else 'application/json'
    req = urllib.request.Request('http://127.0.0.1:18080' + path, data=body, headers=headers, method=method)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    try:
        with opener.open(req, timeout=30) as response:
            if created_location:
                return response.status, response.headers.get('Location')
            payload = response.read(1048577)
            guard.require(len(payload) <= 1048576, 'RESPONSE_TOO_LARGE')
            return response.status, json.loads(payload) if payload else None
    except urllib.error.HTTPError as error:
        return error.code, None


def admin_token(credentials):
    form = urllib.parse.urlencode({'grant_type': 'password', 'client_id': 'admin-cli',
                                  'username': 'copydev-bootstrap-admin',
                                  'password': credentials['COPYDEV_KC_ADMIN_PASSWORD']})
    status, auth = request('/realms/master/protocol/openid-connect/token', body=form.encode(), form=True)
    guard.require(status == 200 and auth and auth.get('access_token'), 'ADMIN_AUTH_FAILED')
    return auth['access_token']


def create_realm(files, credentials):
    realm_data = files['keycloak/realm.json']
    realm = json.loads(realm_data)
    guard.require(realm['realm'] == guard.REALM, 'WRONG_REALM')
    token = admin_token(credentials)
    base = '/admin/realms/' + guard.REALM
    status, _ = request(base, token=token)
    guard.require(status == 404, 'REALM_EXISTS' if status == 200 else 'REALM_ABSENCE_UNVERIFIED')
    # One create attempt. A lost response requires read-only inspection before any retry.
    print('CREATE_ATTEMPT', flush=True)
    status, _ = request('/admin/realms', body=realm_data.encode(), token=token)
    guard.require(status == 201, 'CREATE_NOT_CONFIRMED_REVIEW_LIVE_STATE')

    def get(suffix):
        status, value = request(base + suffix, token=token)
        guard.require(status == 200, 'POSTCHECK_READ_FAILED')
        return value

    verify_identities(realm, get)
    guard.require(get('/components?type=org.keycloak.storage.UserStorageProvider') == [], 'POSTCHECK_FEDERATION')
    status, discovery = request('/realms/' + guard.REALM + '/.well-known/openid-configuration')
    guard.require(status == 200 and verify_discovery(discovery), 'POSTCHECK_DISCOVERY')
    print('REALM_IMPORT_PASS')


def verify_identities(realm, get):
    settings = get('')
    for key in ('realm', 'enabled', 'registrationAllowed', 'bruteForceProtected', 'adminEventsEnabled',
                'adminEventsDetailsEnabled', 'eventsEnabled', 'duplicateEmailsAllowed'):
        guard.require(settings.get(key) == realm[key], 'POSTCHECK_REALM')
    roles = {role['name'] for role in get('/roles')}
    business_roles = {r['name'] for r in realm['roles']['realm']}
    guard.require(business_roles <= roles, 'POSTCHECK_ROLES')
    for expected in realm['clients']:
        matches = get('/clients?clientId=' + expected['clientId'])
        guard.require(len(matches) == 1, 'POSTCHECK_CLIENT_COUNT')
        client = get('/clients/' + matches[0]['id'])
        for key in expected.keys() - {'attributes', 'protocolMappers', 'secret', 'defaultClientScopes'}:
            guard.require(client.get(key) == expected[key], 'POSTCHECK_CLIENT')
        for key, value in expected.get('attributes', {}).items():
            guard.require(client.get('attributes', {}).get(key) == value, 'POSTCHECK_CLIENT_ATTRIBUTE')
        guard.require(set(expected.get('defaultClientScopes', [])) <= set(client.get('defaultClientScopes', [])),
                      'POSTCHECK_CLIENT_SCOPES')
        verify_client_mappers(expected, client, get)
    for expected in realm['users']:
        user = get('/users/' + expected['id'])
        verify_user_state(expected, user, get)
        assigned = {r['name'] for r in get('/users/' + expected['id'] + '/role-mappings/realm')}
        guard.require(assigned & business_roles == set(expected['realmRoles']), 'POSTCHECK_USER_ROLE')
    return settings


def verify_user_state(expected, user, get):
    guard.require(user.get('id') == expected['id'] and user.get('username') == expected['username'],
                  'POSTCHECK_USER')
    if expected['username'] == 'admin01' and user.get('enabled') is True:
        guard.require(user.get('requiredActions') in ([], ['UPDATE_PASSWORD']), 'POSTCHECK_USER')
        credentials = get('/users/'+expected['id']+'/credentials')
        guard.require(any(item.get('type') == 'otp' for item in credentials), 'POSTCHECK_USER')
        return
    guard.require(user.get('enabled') is False and
                  set(user.get('requiredActions', [])) == set(expected['requiredActions']),
                  'POSTCHECK_USER')


def verify_client_mappers(expected, client, get):
    observed = client.get('protocolMappers', [])
    for mapper in expected.get('protocolMappers', []):
        matches = [item for item in observed if item.get('name') == mapper['name']]
        if matches:
            guard.require(len(matches) == 1 and matches[0].get('protocolMapper') == mapper['protocolMapper']
                          and mapper['config'].items() <= matches[0].get('config', {}).items(),
                          'POSTCHECK_AUDIENCE')
            continue
        if mapper.get('name') != 'subject' or mapper.get('protocolMapper') != 'oidc-sub-mapper':
            guard.require(False, 'POSTCHECK_AUDIENCE')
        scopes = get('/clients/'+client['id']+'/default-client-scopes')
        basic_scopes = [scope for scope in scopes if scope.get('name') == 'basic']
        guard.require(len(basic_scopes) == 1, 'POSTCHECK_AUDIENCE')
        basic = basic_scopes[0]
        guard.require(bool(basic.get('id')), 'POSTCHECK_AUDIENCE')
        scope_mappers = get('/client-scopes/'+basic['id']+'/protocol-mappers/models')
        # Keycloak may expose the subject mapper on the standard basic scope.
        guard.require(any(item.get('protocolMapper') == 'oidc-sub-mapper' and
                          item.get('config', {}).get('access.token.claim') == 'true'
                          for item in scope_mappers), 'POSTCHECK_AUDIENCE')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(allow_abbrev=False)
    parser.add_argument('--create-realm', action='store_true')
    args = parser.parse_args()
    try:
        result = check()
        if args.create_realm:
            files, credentials = result
            create_realm(files, credentials)
    except Exception as error:
        print('BLOCKED', str(error) if isinstance(error, guard.Stop) else type(error).__name__)
        raise SystemExit(1)

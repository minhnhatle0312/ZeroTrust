"""Read-only evidence for A0.2.4.7. No provisioning or LDAP sync entry point."""
import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import copy_dev_missing_mappers as mm
from copy_dev_mapper_remediation import parse_people, people_report
from copy_dev import require, Stop

fed = mm.fed
FIELDS = ('dn', 'uid', 'mail', 'givenname', 'sn', 'cn', 'ou', 'employeetype', 'businesscategory')


def check_people(files, ldap, users):
    reader = json.loads(files['private-credentials.json'])['ldap_reader']
    raw = fed.docker(['exec', '-i', '-e', 'LDAPTLS_REQCERT=demand', '-e',
                      'LDAPTLS_CACERT=/bootstrap/ca.crt', fed.guard.PROJECT+'-ldap-1',
                      'ldapsearch', '-LLL', '-o', 'ldif-wrap=no', '-x', '-H', ldap['url'],
                      '-D', ldap['bindDn'], '-W', '-b', ldap['usersDn'], '-s', 'one',
                      '(objectClass=inetOrgPerson)', *FIELDS[1:]], (reader+'\n').encode())
    actual = parse_people(raw, FIELDS)
    expected = []
    for block in files['ldap/bootstrap/bootstrap.ldif'].strip().split('\n\n'):
        lines = [line for line in block.splitlines() if line.partition(':')[0].lower() in (*FIELDS, 'objectclass')]
        record, = parse_people('\n'.join(lines).encode(), (*FIELDS, 'objectclass'))
        if 'inetOrgPerson' in record['objectclass']:
            expected.append(record)
    require(len(actual) == len(expected) == 3 and
            mm.ldap_projection(actual, FIELDS) == mm.ldap_projection(expected, FIELDS),
            'LDAP_PEOPLE_DRIFT')
    require(people_report(actual, users)['pass'], 'LOGIN_ATTRIBUTE_CONFLICT')


def local_counts():
    # Avoid user list/search APIs that may import from an enabled federation.
    sql = """SELECT count(*) FILTER (WHERE service_account_client_link IS NULL),
                    count(*) FILTER (WHERE federation_link IS NOT NULL),
                    count(*) FILTER (WHERE service_account_client_link IS NOT NULL)
             FROM user_entity WHERE realm_id=(SELECT id FROM realm WHERE name='company-iam-copy-dev')"""
    result = fed.docker(['exec', '-e', 'PGOPTIONS=-c default_transaction_read_only=on',
                         fed.guard.PROJECT+'-postgres-1', 'psql', '-XAtw', '-v', 'ON_ERROR_STOP=1',
                         '-U', 'keycloak_copy_dev', '-d', 'keycloak_copy_dev', '-c', sql])
    require(result.strip() == b'6|0|1', 'IAM_USER_OR_SERVICE_ACCOUNT_DRIFT')


def check_roles(get, expected):
    business = {r['name'] for r in expected['roles']['realm']}
    management, = get('/clients?clientId=realm-management')
    require(fed.valid_uuid(management['id']), 'MANAGEMENT_CLIENT')
    for user in expected['users']:
        base = '/users/'+user['id']+'/role-mappings/'
        roles = {r['name'] for r in get(base+'realm/composite')}
        require(roles & business == set(user['realmRoles']), 'INHERITED_BUSINESS_ROLE')
        require(get(base+'clients/'+management['id']+'/composite') == [], 'USER_MANAGEMENT_GRANT')
    offset = 0
    accounts = []
    while True:
        clients = get('/clients?first='+str(offset)+'&max=100')
        accounts.extend(c['clientId'] for c in clients if c.get('serviceAccountsEnabled'))
        if len(clients) < 100:
            break
        offset += len(clients)
    require(accounts == ['copy-dev-control'], 'SERVICE_ACCOUNT_CLIENT_DRIFT')


def inventory():
    files, credentials = fed.check()
    plan = json.loads(files['private/federation-plan.json'])
    expected = json.loads(files['keycloak/realm.json'])
    ldap = fed.guard.read_json('deploy/copy-dev/identity.contract.json')['ldap']
    prefix = '/realms/'+fed.guard.REALM
    status, discovery = fed.request(prefix+'/.well-known/openid-configuration')
    require(status == 200 and fed.verify_discovery(discovery), 'OIDC_DISCOVERY')
    status, keys = fed.request(prefix+'/protocol/openid-connect/certs')
    require(status == 200 and any(k.get('use') == 'sig' and k.get('alg') == 'RS256'
            and k.get('kty') == 'RSA' and k.get('n') and k.get('e') for k in keys['keys']), 'JWKS_RS256')
    token = fed.admin_token(credentials)

    def get(path):
        status, data = fed.request(fed.BASE+path, token=token)
        require(status == 200, 'IAM_READ_HTTP_'+str(status))
        return data

    realm = get('')
    def check_provider():
        require(fed.provider_state(get, plan['provider'], realm['id']) == mm.PROVIDER, 'PROVIDER_DRIFT')

    check_provider()
    local_counts()
    fed.verify_identities(expected, get)
    check_roles(get, expected)
    fed.check_grants(get, fed.service_account_id(), realm)
    for action in ('UPDATE_PASSWORD', 'CONFIGURE_TOTP'):
        require(get('/authentication/required-actions/'+action)['enabled'] is True, 'REQUIRED_ACTION_DISABLED')
    ttl = realm['accessTokenLifespan']
    require(type(ttl) is int and ttl > 0, 'INVALID_REALM_ACCESS_TOKEN_LIFESPAN')
    client, = get('/clients?clientId=employee-portal')
    attrs = get('/clients/'+client['id']).get('attributes', {})
    require((attrs.get('access.token.signed.response.alg') or realm.get('defaultSignatureAlgorithm') or 'RS256')
            == 'RS256', 'ACCESS_TOKEN_ALGORITHM')
    override = attrs.get('access.token.lifespan')
    effective_ttl = ttl if override in (None, '', '0') else int(override)
    require(effective_ttl > 0, 'CLIENT_TOKEN_EXPIRY_REVIEW')
    require(mm.groups.inventory(get) == mm.GROUP_IDS, 'DIRECTORY_GROUP_DRIFT')
    rows = get('/components?parent='+mm.PROVIDER)
    states = mm.classify(rows, plan['mappers'])
    require(len(rows) == 11 and states == dict.fromkeys(mm.NAMES, 'MATCH'), 'MAPPER_DRIFT')
    groups = fed.verify_directory(files, plan['groupRoles'])
    require(groups == dict.fromkeys(('employees', 'managers', 'auditors'), 1), 'LDAP_GROUP_COUNTS')
    require(mm.verify_ldap(files, ldap) == {'people':3, 'groups':3}, 'LDAP_PLAN_DRIFT')
    users = [get('/users/'+u['id']) for u in expected['users']]
    check_people(files, ldap, users)
    check_provider()
    local_counts()
    print(json.dumps({'inventory':'PASS', 'realmTokenSeconds':ttl, 'clientTokenSeconds':effective_ttl,
                      'localUsers':6, 'federatedRows':0, 'serviceAccounts':1,
                      'mappers':11, 'directoryGroups':4, 'ldapUsers':3, 'ldapGroupSizes':groups,
                      'activation':'NO-GO_PENDING_INTEGRATION'}))


if __name__ == '__main__':
    argparse.ArgumentParser(allow_abbrev=False).parse_args()
    try:
        inventory()
    except Exception as error:
        print('BLOCKED', str(error) if isinstance(error, Stop) else type(error).__name__)
        raise SystemExit(1)

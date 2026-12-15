"""Inventory Copy-Dev IAM, or explicitly stage one disabled LDAP component."""
import argparse
import hashlib
from http.client import HTTPException
import json
from pathlib import Path
import re
import sys
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parent))
import copy_dev as guard
from copy_dev_health import verify_discovery
from copy_dev_import_check import check, docker
from copy_dev_import_realm import admin_token, request, verify_identities
from copy_dev_runtime import valid_uuid

BASE = '/admin/realms/' + guard.REALM
STORAGE = '/components?type=org.keycloak.storage.UserStorageProvider'


def ldap_group_counts(ldif, ldap, mappings):
    groups, members = {}, set()
    for block in ldif.strip().split('\n\n'):
        fields = {}
        for line in block.splitlines():
            key, sep, value = line.partition(': ')
            guard.require(sep and key in {'dn', 'cn', 'member'}, 'LDAP_GROUP_FORMAT')
            fields.setdefault(key, []).append(value.lower())
        names = fields.get('cn', [])
        guard.require(len(names) == 1 and names[0] in mappings and names[0] not in groups,
                      'LDAP_GROUP_UNEXPECTED')
        name = names[0]
        guard.require(fields.get('dn') == ['cn='+name+','+ldap['groupsDn'].lower()], 'LDAP_GROUP_DN')
        dns = fields.get('member', [])
        guard.require(dns and all(re.fullmatch(r'uid=ldap-[a-z0-9._-]+,'+re.escape(ldap['usersDn'].lower()), dn)
                                  for dn in dns) and not members.intersection(dns), 'LDAP_GROUP_MEMBERSHIP')
        members.update(dns)
        groups[name] = len(dns)
    guard.require(set(groups) == set(mappings), 'LDAP_GROUP_MISSING')
    return groups


def verify_directory(files, mappings):
    ca = guard.checked_path('.local/copy-dev/ldap/bootstrap/ca.crt').read_bytes()
    trusted = docker(['exec', guard.PROJECT+'-keycloak-1', 'cat', '/opt/keycloak/conf/trust/copy-dev-ldap-ca.crt'])
    guard.require(hashlib.sha256(trusted).digest() == hashlib.sha256(ca).digest(), 'KEYCLOAK_CA_MISMATCH')
    ldap = guard.read_json('deploy/copy-dev/identity.contract.json')['ldap']
    password = json.loads(files['private-credentials.json'])['ldap_reader']
    data = docker(['exec', '-i', '-e', 'LDAPTLS_REQCERT=demand', '-e', 'LDAPTLS_CACERT=/bootstrap/ca.crt',
                   guard.PROJECT+'-ldap-1', 'ldapsearch', '-LLL', '-o', 'ldif-wrap=no', '-x', '-H', ldap['url'],
                   '-D', ldap['bindDn'], '-W', '-b', ldap['groupsDn'], '-s', 'one', '(objectClass=groupOfNames)',
                   'cn', 'member'], (password+'\n').encode())
    return ldap_group_counts(data.decode(), ldap, mappings)


def service_account_id():
    # GET .../service-account-user can create a missing user in Keycloak 26.8.
    # Look up the existing client link in the already checked IAM database instead.
    sql = """SELECT u.id FROM user_entity u JOIN client c ON c.id=u.service_account_client_link
             JOIN realm r ON r.id=c.realm_id AND r.id=u.realm_id
             WHERE r.name='company-iam-copy-dev' AND c.client_id='copy-dev-control'
             AND u.username='service-account-copy-dev-control'"""
    value = docker(['exec', '-e', 'PGOPTIONS=-c default_transaction_read_only=on',
                    guard.PROJECT+'-postgres-1', 'psql', '-XAtw', '-v', 'ON_ERROR_STOP=1',
                    '-U', 'keycloak_copy_dev', '-d', 'keycloak_copy_dev', '-c', sql]).decode().strip()
    guard.require(valid_uuid(value), 'SERVICE_ACCOUNT_LINK_UNVERIFIED')
    return value


def check_grants(get, account, realm, *, require_client_scope=True):
    prefix = '/users/' + account
    guard.require(get(prefix + '/groups?max=1') == [], 'SERVICE_ACCOUNT_GROUP')
    effective = {role['name'] for role in get(prefix + '/role-mappings/realm/composite')}
    guard.require(effective <= {'default-roles-'+guard.REALM, 'offline_access', 'uma_authorization'},
                  'SERVICE_ACCOUNT_REALM_ROLE')
    matches = get('/clients?clientId=realm-management')
    guard.require(len(matches) == 1 and matches[0]['clientId'] == 'realm-management'
                  and valid_uuid(matches[0]['id']), 'MANAGEMENT_CLIENT')
    client = get('/clients/'+matches[0]['id'])
    guard.require(not realm.get('adminPermissionsEnabled') and not client.get('authorizationServicesEnabled'),
                  'FINE_GRAINED_ADMIN_REVIEW_REQUIRED')
    management_roles = '/role-mappings/clients/' + matches[0]['id']
    direct_management = get(prefix + management_roles)
    effective_management = get(prefix + management_roles + '/composite')
    allowed_management_direct = {'view-users', 'query-users', 'query-groups', 'manage-users'}
    direct_names = {role['name'] for role in direct_management}
    effective_names = {role['name'] for role in effective_management}
    expected_management_effective = {'view-users', 'query-users', 'query-groups'} \
        if 'view-users' in effective_names else set()
    if 'manage-users' in direct_names:
        expected_management_effective.add('manage-users')
    guard.require(direct_names <= allowed_management_direct and
                  (not direct_names.intersection({'query-users', 'query-groups'}) or
                   {'query-users', 'query-groups'} <= direct_names) and
                  ('manage-users' not in direct_names or 'view-users' in effective_names) and
                  effective_names == expected_management_effective and direct_names <= effective_names,
                  'SERVICE_ACCOUNT_MANAGEMENT_ROLE')
    offset = 0
    while True:
        clients = get('/clients?first='+str(offset)+'&max=100')
        for item in clients:
            guard.require(valid_uuid(item['id']), 'CLIENT_ID_INVALID')
            if item['id'] == matches[0]['id']:
                continue
            roles = get(prefix+'/role-mappings/clients/'+item['id']+'/composite')
            allowed = {'view-profile', 'manage-account', 'manage-account-links'} if item['clientId'] == 'account' else set()
            guard.require({r['name'] for r in roles} <= allowed, 'SERVICE_ACCOUNT_CLIENT_ROLE')
        if len(clients) < 100:
            break
        offset += len(clients)
    if require_client_scope:
        check_client_scope_grants(get, matches[0]['id'], require_manage_users=True)
    return matches[0]['id']


def check_client_scope_grants(get, management_id, *, require_manage_users):
    clients = get('/clients?clientId=copy-dev-control')
    guard.require(len(clients) == 1 and clients[0].get('clientId') == 'copy-dev-control'
                  and valid_uuid(clients[0].get('id')), 'SERVICE_ACCOUNT_CLIENT')
    control_id = clients[0]['id']
    client = get('/clients/'+control_id)
    guard.require(client.get('enabled') is True and client.get('serviceAccountsEnabled') is True and
                  client.get('publicClient') is False and client.get('fullScopeAllowed') is False and
                  client.get('standardFlowEnabled') is False and
                  client.get('directAccessGrantsEnabled') is False and
                  client.get('implicitFlowEnabled') is False and
                  not client.get('authorizationServicesEnabled'), 'SERVICE_ACCOUNT_CLIENT_POLICY')
    mapping = '/clients/'+control_id+'/scope-mappings/clients/'+management_id
    direct_names = {role['name'] for role in get(mapping)}
    effective_names = {role['name'] for role in get(mapping+'/composite')}
    allowed = {'view-users', 'query-users', 'query-groups', 'manage-users'}
    expected = {'view-users', 'query-users', 'query-groups'} if 'view-users' in effective_names else set()
    if 'manage-users' in effective_names:
        expected.add('manage-users')
    guard.require(direct_names <= allowed and
                  (not direct_names.intersection({'query-users', 'query-groups'}) or
                   {'query-users', 'query-groups'} <= direct_names) and
                  ('manage-users' not in effective_names or 'manage-users' in direct_names) and
                  (not require_manage_users or 'manage-users' in effective_names) and
                  'view-users' in effective_names and effective_names == expected and
                  direct_names <= effective_names, 'SERVICE_ACCOUNT_CLIENT_SCOPE')
    return control_id


def verified_manage_users_role(get, management_id):
    guard.require(valid_uuid(management_id), 'MANAGEMENT_CLIENT')
    role_path = '/clients/'+management_id+'/roles/manage-users'
    role = get(role_path)
    guard.require(role.get('name') == 'manage-users' and role.get('clientRole') is True and
                  role.get('composite') is False and valid_uuid(role.get('id')),
                  'MANAGE_USERS_ROLE_IDENTITY')
    guard.require(get(role_path+'/composites') == [], 'MANAGE_USERS_ROLE_COMPOSITE')
    return role


def grant_user_provisioning_role(get, post, account, management_id, role):
    guard.require(valid_uuid(account) and valid_uuid(management_id), 'SERVICE_ACCOUNT_ID_INVALID')
    mapping_path = '/users/'+account+'/role-mappings/clients/'+management_id
    direct_names = {item['name'] for item in get(mapping_path)}
    if 'manage-users' in direct_names:
        return False
    guard.require(direct_names <= {'view-users', 'query-users', 'query-groups'},
                  'SERVICE_ACCOUNT_MANAGEMENT_ROLE')
    print('MANAGE_USERS_GRANT_ATTEMPT', flush=True)
    guard.require(post(mapping_path, [role]) == 204, 'MANAGE_USERS_GRANT_UNCONFIRMED')
    return True


def grant_user_provisioning_scope(get, post, control_id, management_id, role):
    mapping_path = '/clients/'+control_id+'/scope-mappings/clients/'+management_id
    direct_names = {item['name'] for item in get(mapping_path)}
    if 'manage-users' in direct_names:
        return False
    guard.require(direct_names == {'view-users', 'query-users', 'query-groups'},
                  'SERVICE_ACCOUNT_CLIENT_SCOPE')
    print('MANAGE_USERS_SCOPE_ATTEMPT', flush=True)
    guard.require(post(mapping_path, [role]) == 204, 'MANAGE_USERS_SCOPE_UNCONFIRMED')
    return True


def grant_user_provisioning():
    files, credentials = check()
    realm = json.loads(files['keycloak/realm.json'])
    status, discovery = request('/realms/'+guard.REALM+'/.well-known/openid-configuration')
    guard.require(status == 200 and verify_discovery(discovery), 'DISCOVERY_FAILED')
    token = admin_token(credentials)

    def get(suffix):
        status, data = request(BASE+suffix, token=token)
        guard.require(status == 200, 'IAM_READ_FAILED_'+str(status))
        return data

    settings = get('')
    guard.require(settings.get('realm') == guard.REALM, 'REALM_CHANGED')
    verified = verify_identities(realm, get)
    guard.require(verified.get('id') == settings.get('id'), 'REALM_CHANGED')
    account = service_account_id()
    management_id = check_grants(get, account, settings, require_client_scope=False)
    control_id = check_client_scope_grants(get, management_id, require_manage_users=False)
    role = verified_manage_users_role(get, management_id)

    def post(suffix, roles):
        return request(BASE+suffix, body=json.dumps(roles).encode(), token=token)[0]

    grant_user_provisioning_role(get, post, account, management_id, role)
    grant_user_provisioning_scope(get, post, control_id, management_id, role)
    check_grants(get, account, settings)
    print('MANAGE_USERS_GRANT_PASS')


def provider_state(get, expected, parent):
    items = get(STORAGE)
    if items == []:
        return None
    guard.require(len(items) == 1, 'UNEXPECTED_STORAGE_PROVIDERS')
    item = items[0]
    guard.require(valid_uuid(item['id']) and item.get('parentId') == parent and
                  all(item.get(k) == expected[k] for k in ('name', 'providerId', 'providerType')),
                  'PROVIDER_CONFLICT')
    for key, value in expected['config'].items():
        actual = item['config'].get(key)
        if key == 'bindCredential' and actual == ['**********']:
            continue  # Keycloak masks stored secrets; bind was checked independently.
        guard.require(actual == value, 'PROVIDER_CONFIG_DRIFT')
    return item['id']


def stage(get, post, expected, parent, write):
    existing = provider_state(get, expected, parent)
    if existing:
        return existing
    if not write:
        return None
    component_id = str(uuid.uuid5(uuid.NAMESPACE_URL, guard.REALM+'/'+parent+'/copy-dev-ldap'))
    print('DISABLED_PROVIDER_CREATE_ATTEMPT', flush=True)
    try:
        status = post({**expected, 'id': component_id, 'parentId': parent})
    except (OSError, HTTPException, ValueError):
        raise guard.Stop('CREATE_UNCONFIRMED_INSPECT_BEFORE_RETRY') from None
    guard.require(status == 201, 'CREATE_HTTP_'+str(status)+'_INSPECT_BEFORE_RETRY')
    guard.require(provider_state(get, expected, parent) == component_id, 'PROVIDER_POSTCHECK_FAILED')
    return component_id


def group_review(get, lookup, mappings):
    guard.require(mappings == {'employees': 'employee', 'managers': 'manager', 'auditors': 'auditor'},
                  'GROUP_ROLE_POLICY')
    report = {}
    for path, role in [('/directory', None), *(('/directory/'+g, r) for g, r in mappings.items())]:
        if role:
            target = get('/roles/'+role)
            guard.require(target['name'] == role and target['composite'] is False
                          and target['clientRole'] is False, 'GROUP_TARGET_ROLE_UNSAFE')
        status, group = lookup('/group-by-path'+path)
        if status == 404:
            report[path] = 'ABSENT'
            continue
        guard.require(status == 200 and group['path'] == path and valid_uuid(group['id']), 'GROUP_LOOKUP')
        prefix = '/groups/'+group['id']+'/role-mappings'
        effective = {r['name'] for r in get(prefix+'/realm/composite')}
        guard.require(not get(prefix).get('clientMappings') and effective <= ({role} if role else set()),
                      'GROUP_UNEXPECTED_ROLES')
        report[path] = 'EXPECTED_ROLE' if effective else 'NO_ROLE'
    return report


def mapper_inventory(plan, children):
    # Only display known schema literals. Unknown config (including attribute defaults)
    # can contain credentials or directory values.
    allowed = {}
    for mapper in plan:
        for key, values in mapper['config'].items():
            allowed.setdefault(key, set()).update(values)
    for key in ('read.only', 'always.read.value.from.ldap', 'is.mandatory.in.ldap'):
        allowed.setdefault(key, set()).update(('true', 'false'))
    for key in ('ldap.attribute', 'user.model.attribute'):
        allowed.setdefault(key, set()).update(('cn', 'createTimestamp', 'modifyTimestamp'))
    names = {m['name'] for m in plan} | {'username', 'email', 'first name', 'last name',
             'creation date', 'modify date', 'Kerberos principal attribute mapper'}
    kinds = {'user-attribute-ldap-mapper', 'group-ldap-mapper', 'kerberos-principal-attribute-mapper'}
    observed = []
    for m in children:
        config = m['config']
        fields = {k: (config[k][0] if isinstance(config[k], list) and len(config[k]) == 1 and
                      config[k][0] in values else 'UNRECOGNIZED') for k, values in allowed.items() if k in config}
        observed.append({'id': m.get('id') if valid_uuid(m.get('id')) else None,
                         'name': m['name'] if m['name'] in names else 'UNRECOGNIZED',
                         'providerId': m['providerId'] if m['providerId'] in kinds else 'UNRECOGNIZED',
                         'recognizedAuxiliary': default_auxiliary(m),
                         'fields': fields, 'otherFieldCount': len(config.keys()-allowed.keys())})
    states, differences = {}, {}
    for expected in plan:
        attribute = expected['config'].get('user.model.attribute')
        matches = [i for i, m in enumerate(children) if m['name'] == expected['name'] or
                   (attribute and (m['config'].get('user.model.attribute') == attribute or
                                   m['config'].get('ldap.attribute') == expected['config']['ldap.attribute'])) or
                   (not attribute and m['providerId'] == 'group-ldap-mapper')]
        reasons = []
        if not matches:
            state = 'MISSING'
        elif len(matches) != 1:
            state = 'REVIEW_REQUIRED'
            reasons.append('MULTIPLE_CANDIDATES')
        else:
            child = children[matches[0]]
            if any(child.get(k) != expected[k] for k in ('providerId', 'providerType')):
                reasons.append('MAPPER_TYPE')
            reasons.extend(k for k,v in expected['config'].items() if child['config'].get(k) != v)
            if child['config'].keys() - expected['config'].keys():
                reasons.append('EXTRA_CONFIG')
            state = 'REVIEW_REQUIRED' if reasons else 'MATCH'
        states[expected['name']] = state
        differences[expected['name']] = {'observedIds': [observed[i]['id'] for i in matches],
                                         'differences': reasons, 'expected': expected['config']}
    return {'plannedMappers': states, 'comparison': differences, 'observedMappers': observed}


def mapper_review(plan, children):
    return mapper_inventory(plan, children)['plannedMappers']


def default_auxiliary(child):
    config = child['config']
    if child['providerId'] == 'kerberos-principal-attribute-mapper':
        return child['name'] == 'Kerberos principal attribute mapper' and not config
    stamp = {'creation date': 'createTimestamp', 'modify date': 'modifyTimestamp'}.get(child['name'])
    return bool(stamp and child['providerId'] == 'user-attribute-ldap-mapper' and config == {
        'user.model.attribute': [stamp], 'ldap.attribute': [stamp], 'read.only': ['true'],
        'always.read.value.from.ldap': ['true'], 'is.mandatory.in.ldap': ['false']})


def stage_mappers(get, post, expected, parent, provider, plan, groups):
    def inventory(created=None):
        guard.require(provider_state(get, expected, parent) == provider, 'PROVIDER_CHANGED')
        children = get('/components?parent='+provider)
        if created:
            guard.require(sum((m.get('id'), m['name']) == created for m in children) == 1,
                          'MAPPER_POSTCHECK_ID')
        guard.require(all(m.get('parentId') == provider and
                          m.get('providerType') == 'org.keycloak.storage.ldap.mappers.LDAPStorageMapper' and
                          (m['providerId'] in {'user-attribute-ldap-mapper', 'group-ldap-mapper'}
                           or default_auxiliary(m)) for m in children),
                      'UNEXPECTED_MAPPER_REQUIRES_REVIEW')
        auxiliary_names = [m['name'] for m in children if default_auxiliary(m)]
        guard.require(len(auxiliary_names) == len(set(auxiliary_names)), 'DUPLICATE_DEFAULT_MAPPER')
        known_attributes = [m['config']['user.model.attribute'] for m in plan
                            if m['providerId'] == 'user-attribute-ldap-mapper']
        for child in children:
            if child['providerId'] == 'user-attribute-ldap-mapper':
                config = child['config']
                attr = config.get('user.model.attribute')
                guard.require(attr in known_attributes or default_auxiliary(child),
                              'EXTRA_DEFAULT_MAPPER_REQUIRES_REVIEW')
        states = mapper_review(plan, children)
        guard.require('REVIEW_REQUIRED' not in states.values(), 'MAPPER_CONFLICT')
        return states

    states = inventory()
    for mapper in plan:
        if mapper['providerId'] == 'group-ldap-mapper' and states[mapper['name']] == 'MISSING':
            guard.require(groups['/directory'] == 'NO_ROLE', 'NEUTRAL_GROUP_ROOT_REQUIRED')
    for mapper in plan:
        name = mapper['name']
        if states[name] == 'MISSING':
            component_id = str(uuid.uuid5(uuid.NAMESPACE_URL, provider+'/'+name))
            print('MAPPER_CREATE_ATTEMPT', name, flush=True)
            guard.require(post({**mapper, 'parentId': provider, 'id': component_id}) == 201,
                          'MAPPER_CREATE_UNCONFIRMED')
            states = inventory((component_id, name))
            guard.require(states[name] == 'MATCH', 'MAPPER_POSTCHECK_FAILED')
    guard.require(all(state == 'MATCH' for state in inventory().values()), 'MAPPER_POSTCHECK_FAILED')


def run(write=False, write_mappers=False):
    guard.require(not (write and write_mappers), 'CHOOSE_ONE_STAGE')
    files, credentials = check()
    realm = json.loads(files['keycloak/realm.json'])
    plan = json.loads(files['private/federation-plan.json'])
    expected = plan['provider']
    guard.require(plan['realm'] == guard.REALM and expected['config']['enabled'] == ['false']
                  and expected['config']['editMode'] == ['READ_ONLY'], 'FEDERATION_POLICY')
    print(json.dumps({'ldapGroupCounts': verify_directory(files, plan['groupRoles'])}))
    status, discovery = request('/realms/'+guard.REALM+'/.well-known/openid-configuration')
    guard.require(status == 200 and verify_discovery(discovery), 'DISCOVERY_FAILED')
    token = admin_token(credentials)

    def get(suffix):
        status, data = request(BASE+suffix, token=token)
        guard.require(status == 200, 'IAM_READ_FAILED_'+str(status))
        return data

    def post(body):
        return request(BASE+'/components', body=json.dumps(body).encode(), token=token)[0]

    parent = get('')['id']
    guard.require(valid_uuid(parent), 'REALM_ID_INVALID')
    provider_state(get, expected, parent)  # Stop before user lookups if storage is active/foreign.
    settings = verify_identities(realm, get)
    guard.require(settings['id'] == parent, 'REALM_CHANGED')
    print(json.dumps({'verifiedUsers': {u['username']: u['id'] for u in realm['users']}}))
    check_grants(get, service_account_id(), settings)
    print('SERVICE_ACCOUNT_GRANTS_PASS')
    groups = group_review(get, lambda path: request(BASE+path, token=token), plan['groupRoles'])
    print(json.dumps({'groupReview': groups}))
    provider = stage(get, post, expected, parent, write)
    if provider:
        if write_mappers:
            stage_mappers(get, post, expected, parent, provider, plan['mappers'], groups)
        children = get('/components?parent='+provider)
        guard.require(all(item.get('parentId') == provider for item in children), 'MAPPER_PARENT')
        print(json.dumps({'disabledProviderId': provider, 'observedMapperCount': len(children),
                          **mapper_inventory(plan['mappers'], children)}))
    else:
        guard.require(not write_mappers, 'DISABLED_PROVIDER_REQUIRED')
        print('DISABLED_PROVIDER_ABSENT')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(allow_abbrev=False)
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--stage-disabled-provider', action='store_true')
    group.add_argument('--stage-missing-mappers', action='store_true')
    group.add_argument('--grant-user-provisioning', action='store_true')
    args = parser.parse_args()
    try:
        if args.grant_user_provisioning:
            grant_user_provisioning()
        else:
            run(args.stage_disabled_provider, args.stage_missing_mappers)
    except Exception as error:
        print('BLOCKED', str(error) if isinstance(error, guard.Stop) else type(error).__name__)
        raise SystemExit(1)

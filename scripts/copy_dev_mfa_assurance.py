"""Inspect or apply LoA2 MFA to employee-portal only in Copy-Dev."""
import argparse
import csv
import io
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
import uuid
from urllib.parse import quote

sys.path.insert(0, str(Path(__file__).resolve().parent))
import copy_dev as guard
import copy_dev_import_check
import copy_dev_import_realm

REALM_BASE = '/admin/realms/' + guard.REALM
SOURCE_FLOW = 'browser'
TARGET_FLOW = 'copy-dev-employee-portal-loa2'
CLIENT_ID = 'employee-portal'
LOA_PROVIDER = 'conditional-level-of-authentication'
LOA_ALIAS = 'copy-dev-employee-portal-loa2-condition'
PASSWORD_ALIAS = 'copy-dev-employee-portal-pwd-reference'
OTP_ALIAS = 'copy-dev-employee-portal-otp-reference'
MASKED_CONFIG_VALUE = '**********'
LOA_CONFIG = {'loa-condition-level': '2', 'loa-max-age': '3600'}
PASSWORD_CONFIG = {'default.reference.value': 'pwd', 'default.reference.maxAge': '3600'}
OTP_CONFIG = {'default.reference.value': 'otp', 'default.reference.maxAge': '3600'}


def api_for(token):
    def api(path, method='GET', value=None):
        body = json.dumps(value, separators=(',', ':')).encode('utf-8') if value is not None else None
        status, response = copy_dev_import_realm.request(
            REALM_BASE + path, body=body, token=token, method=method)
        accepted = {200} if method == 'GET' else ({200, 201, 204} if method == 'POST' else {200, 204})
        guard.require(status in accepted, 'KEYCLOAK_API_' + str(status))
        return response
    return api


def client_for(api):
    matches = api('/clients?clientId=' + CLIENT_ID)
    guard.require(isinstance(matches, list) and len(matches) == 1 and matches[0].get('id'),
                  'EMPLOYEE_PORTAL_CLIENT_COUNT')
    return api('/clients/' + matches[0]['id'])


def verify_client_contract(client, protocol_mappers):
    guard.require(client.get('clientId') == CLIENT_ID and client.get('enabled') is True and
                  client.get('standardFlowEnabled') is True, 'EMPLOYEE_PORTAL_CLIENT_POLICY')
    attributes = client.get('attributes', {})
    guard.require(attributes.get('minimum.acr.value') == '2' and
                  attributes.get('default.acr.values') == '2', 'EMPLOYEE_PORTAL_ACR_POLICY')
    try:
        loa_map = json.loads(attributes.get('acr.loa.map', '{}'))
    except (TypeError, ValueError):
        raise guard.Stop('EMPLOYEE_PORTAL_ACR_POLICY') from None
    guard.require(isinstance(loa_map, dict) and loa_map.get('2') == 2,
                  'EMPLOYEE_PORTAL_ACR_POLICY')
    amr = [item for item in protocol_mappers if item.get('protocolMapper') == 'oidc-amr-mapper']
    guard.require(len(amr) == 1 and amr[0].get('config', {}).get('access.token.claim') == 'true',
                  'EMPLOYEE_PORTAL_AMR_POLICY')


def flow_list(api):
    rows = api('/authentication/flows')
    guard.require(isinstance(rows, list), 'FLOW_LIST_INVALID')
    return rows


def flow_by_alias(api, alias):
    matches = [item for item in flow_list(api) if item.get('alias') == alias]
    guard.require(len(matches) <= 1, 'FLOW_ALIAS_DUPLICATE')
    return matches[0] if matches else None


def execution_rows(api, alias):
    return api('/authentication/flows/' + quote(alias, safe='') + '/executions')


def alias_for_flow_id(api, flow_id):
    flow = api('/authentication/flows/' + quote(flow_id, safe=''))
    guard.require(flow.get('id') == flow_id and flow.get('alias'), 'FLOW_PARENT_INVALID')
    return flow['alias']


def parent_flow_alias(api, executions, execution):
    index = next((i for i, item in enumerate(executions) if item.get('id') == execution.get('id')), None)
    guard.require(index is not None, 'FLOW_EXECUTION_INVALID')
    level = executions[index].get('level')
    guard.require(isinstance(level, int), 'FLOW_EXECUTION_INVALID')
    ancestors = [item for item in executions[:index]
                 if item.get('authenticationFlow') is True and
                 isinstance(item.get('level'), int) and item['level'] < level]
    if not ancestors:
        return TARGET_FLOW
    return alias_for_flow_id(api, ancestors[-1].get('flowId'))


def find_primary_executions(api):
    rows = execution_rows(api, TARGET_FLOW)
    passwords = [item for item in rows if item.get('providerId') == 'auth-username-password-form']
    otps = [item for item in rows if item.get('providerId') == 'auth-otp-form']
    guard.require(len(passwords) == 1 and len(otps) == 1, 'FLOW_CREDENTIAL_EXECUTIONS')
    password, otp = passwords[0], otps[0]
    guard.require(password.get('requirement') == 'REQUIRED' and
                  otp.get('requirement') == 'ALTERNATIVE', 'FLOW_CREDENTIAL_REQUIREMENTS')
    conditional_alias = parent_flow_alias(api, rows, otp)
    conditional_rows = execution_rows(api, conditional_alias)
    providers = [item.get('providerId') for item in conditional_rows]
    guard.require(providers.count('conditional-user-configured') == 1 and
                  providers.count('conditional-credential') == 1 and
                  providers.count('auth-otp-form') == 1, 'FLOW_2FA_STRUCTURE')
    guard.require(parent_flow_alias(api, rows, password) != conditional_alias,
                  'FLOW_2FA_STRUCTURE')
    return rows, conditional_alias, password, otp


def verify_authenticator_config(api, execution, expected_alias, expected_config):
    config_id = execution.get('authenticationConfig')
    guard.require(config_id, 'AUTHENTICATOR_CONFIG_MISSING')
    observed = api('/authentication/config/' + quote(config_id, safe=''))
    guard.require(observed.get('id') == config_id and observed.get('alias') == expected_alias and
                  isinstance(observed.get('config'), dict) and
                  set(observed['config']) == set(expected_config), 'AUTHENTICATOR_CONFIG_MISMATCH')
    redacted = False
    for key, expected in expected_config.items():
        value = observed['config'].get(key)
        if value == expected:
            continue
        if expected_alias in {PASSWORD_ALIAS, OTP_ALIAS, 'nhip-browser-amr'} and value == MASKED_CONFIG_VALUE:
            redacted = True
            continue
        guard.require(False, 'AUTHENTICATOR_CONFIG_MISMATCH')
    return redacted


def add_authenticator_config(api, execution, alias, config, rows_getter):
    if execution.get('authenticationConfig'):
        return verify_authenticator_config(api, execution, alias, config)
    api('/authentication/executions/' + quote(execution['id'], safe='') + '/config', 'POST',
        {'alias': alias, 'config': config})
    current = next((item for item in rows_getter() if item.get('id') == execution['id']), None)
    guard.require(current is not None, 'AUTHENTICATOR_CONFIG_POSTCHECK')
    return verify_authenticator_config(api, current, alias, config)


def ensure_loa_execution(api, conditional_alias):
    path = '/authentication/flows/' + quote(conditional_alias, safe='') + '/executions'
    rows = api(path)
    matches = [item for item in rows if item.get('providerId') == LOA_PROVIDER]
    guard.require(len(matches) <= 1, 'LOA_EXECUTION_DUPLICATE')
    if not matches:
        api(path + '/execution', 'POST', {'provider': LOA_PROVIDER})
        rows = api(path)
        matches = [item for item in rows if item.get('providerId') == LOA_PROVIDER]
    guard.require(len(matches) == 1, 'LOA_EXECUTION_POSTCHECK')
    execution = matches[0]
    if execution.get('requirement') != 'REQUIRED':
        api(path, 'PUT', {**execution, 'requirement': 'REQUIRED'})
        execution = next((item for item in api(path) if item.get('id') == execution.get('id')), None)
        guard.require(execution is not None and execution.get('requirement') == 'REQUIRED',
                      'LOA_REQUIREMENT_POSTCHECK')
    add_authenticator_config(api, execution, LOA_ALIAS, LOA_CONFIG, lambda: api(path))


def verify_flow(api):
    flow = flow_by_alias(api, TARGET_FLOW)
    guard.require(flow is not None and flow.get('topLevel') is True and
                  flow.get('builtIn') is False and flow.get('providerId') == 'basic-flow',
                  'TARGET_FLOW_POLICY')
    rows, conditional_alias, password, otp = find_primary_executions(api)
    conditional_rows = execution_rows(api, conditional_alias)
    loa = [item for item in conditional_rows if item.get('providerId') == LOA_PROVIDER]
    guard.require(len(loa) == 1 and loa[0].get('requirement') == 'REQUIRED',
                  'LOA_EXECUTION_POSTCHECK')
    verify_authenticator_config(api, loa[0], LOA_ALIAS, LOA_CONFIG)
    redacted = verify_authenticator_config(api, password, PASSWORD_ALIAS, PASSWORD_CONFIG)
    redacted = verify_authenticator_config(api, otp, OTP_ALIAS, OTP_CONFIG) or redacted
    return flow, redacted


def continue_existing_flow(api):
    rows, conditional_alias, password, otp = find_primary_executions(api)
    ensure_loa_execution(api, conditional_alias)
    rows = execution_rows(api, TARGET_FLOW)
    password = next(item for item in rows if item.get('providerId') == 'auth-username-password-form')
    otp = next(item for item in rows if item.get('providerId') == 'auth-otp-form')
    redacted = add_authenticator_config(api, password, PASSWORD_ALIAS, PASSWORD_CONFIG,
                                        lambda: execution_rows(api, TARGET_FLOW))
    redacted = add_authenticator_config(api, otp, OTP_ALIAS, OTP_CONFIG,
                                        lambda: execution_rows(api, TARGET_FLOW)) or redacted
    _, checked_redacted = verify_flow(api)
    return checked_redacted or redacted


def prepare_flow(api, allow_partial=False):
    existing = flow_by_alias(api, TARGET_FLOW)
    if existing:
        if allow_partial:
            redacted = continue_existing_flow(api)
        else:
            _, redacted = verify_flow(api)
        return existing, False, redacted
    source = flow_by_alias(api, SOURCE_FLOW)
    guard.require(source is not None and source.get('builtIn') is True,
                  'SOURCE_BROWSER_FLOW_UNEXPECTED')
    api('/authentication/flows/' + quote(SOURCE_FLOW, safe='') + '/copy', 'POST',
        {'newName': TARGET_FLOW})
    created = flow_by_alias(api, TARGET_FLOW)
    guard.require(created is not None, 'FLOW_COPY_POSTCHECK')
    _, conditional_alias, password, otp = find_primary_executions(api)
    ensure_loa_execution(api, conditional_alias)
    add_authenticator_config(api, password, PASSWORD_ALIAS, PASSWORD_CONFIG,
                             lambda: execution_rows(api, TARGET_FLOW))
    add_authenticator_config(api, otp, OTP_ALIAS, OTP_CONFIG,
                             lambda: execution_rows(api, TARGET_FLOW))
    _, redacted = verify_flow(api)
    return created, True, redacted


def binding_value(client):
    return client.get('authenticationFlowBindingOverrides', {}).get('browser')


def with_browser_binding(client, flow_id):
    overrides = dict(client.get('authenticationFlowBindingOverrides', {}))
    if flow_id is None:
        overrides.pop('browser', None)
    else:
        overrides['browser'] = flow_id
    return {**client, 'authenticationFlowBindingOverrides': overrides}


def snapshot_path():
    backup_root = guard.checked_path('.local/copy-dev-backups')
    guard.require(backup_root.is_dir(), 'BACKUP_DIRECTORY_MISSING')
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    folder = backup_root / ('copy-dev-mfa-assurance-before-' + stamp + '-' + uuid.uuid4().hex[:8])
    relative = folder.relative_to(guard.ROOT).as_posix()
    from copy_dev_prepare import command
    command(['git', 'check-ignore', '--quiet', '--', relative + '/realm-flow-state.json'])
    folder.mkdir(exist_ok=False)
    who = command(['C:/Windows/System32/whoami.exe', '/user', '/fo', 'csv', '/nh'])
    parsed = list(csv.reader(io.StringIO(who)))
    sid = parsed[0][1] if len(parsed) == 1 and len(parsed[0]) == 2 else ''
    guard.require(sid.startswith('S-1-') and all(char.isdigit() or char in 'S-' for char in sid),
                  'BACKUP_OWNER_UNAVAILABLE')
    command(['C:/Windows/System32/icacls.exe', str(folder), '/inheritance:r', '/grant:r',
             '*' + sid + ':(OI)(CI)F'])
    from copy_dev_runtime import verify_acl
    verify_acl(folder)
    return folder, verify_acl


def write_snapshot(folder, verify_acl, realm, client, previous_binding):
    value = {
        'schemaVersion': 1,
        'realm': guard.REALM,
        'realmId': realm.get('id'),
        'clientId': CLIENT_ID,
        'clientUuid': client.get('id'),
        'previousBrowserBindingPresent': 'browser' in client.get('authenticationFlowBindingOverrides', {}),
        'previousBrowserBinding': previous_binding,
        'targetFlowAlias': TARGET_FLOW,
        'createdAt': datetime.now(timezone.utc).isoformat(),
    }
    guard.require(value['realmId'] and value['clientUuid'], 'BACKUP_IDENTITY_MISSING')
    file = folder / 'realm-flow-state.json'
    with file.open('x', encoding='utf-8') as stream:
        json.dump(value, stream, indent=2)
        stream.write('\n')
    verify_acl(folder)
    return file


def load_snapshot(snapshot_file):
    file = guard.checked_path(snapshot_file)
    backup_root = guard.checked_path('.local/copy-dev-backups').resolve()
    guard.require(file.is_file() and file.resolve().is_relative_to(backup_root),
                  'ROLLBACK_SNAPSHOT_PATH')
    from copy_dev_runtime import verify_acl
    verify_acl(file.parent)
    value = json.loads(file.read_text(encoding='utf-8'))
    guard.require(value.get('schemaVersion') == 1 and value.get('realm') == guard.REALM and
                  value.get('clientId') == CLIENT_ID and value.get('targetFlowAlias') == TARGET_FLOW,
                  'ROLLBACK_SNAPSHOT_INVALID')
    return value


def bind_employee_portal(api, client, flow_id, previous_binding):
    current = api('/clients/' + quote(client['id'], safe=''))
    guard.require(current.get('clientId') == CLIENT_ID and
                  binding_value(current) in {previous_binding, flow_id},
                  'CLIENT_BINDING_CHANGED')
    if binding_value(current) != flow_id:
        api('/clients/' + quote(client['id'], safe=''), 'PUT',
            with_browser_binding(current, flow_id))
    updated = api('/clients/' + quote(client['id'], safe=''))
    guard.require(binding_value(updated) == flow_id, 'CLIENT_BINDING_POSTCHECK')


def apply(api, resume_snapshot=None):
    realm = api('')
    guard.require(realm.get('realm') == guard.REALM and realm.get('enabled') is True and
                  realm.get('browserFlow') == SOURCE_FLOW, 'REALM_BROWSER_FLOW_CHANGED')
    client = client_for(api)
    mappers = api('/clients/' + quote(client['id'], safe='') + '/protocol-mappers/models')
    verify_client_contract(client, mappers)
    previous_binding = binding_value(client)
    target = flow_by_alias(api, TARGET_FLOW)
    target_id = target.get('id') if target else None
    if resume_snapshot:
        saved = load_snapshot(resume_snapshot)
        guard.require(saved.get('realmId') == realm.get('id') and
                      saved.get('clientUuid') == client.get('id') and
                      saved.get('previousBrowserBindingPresent') is False and
                      saved.get('previousBrowserBinding') is None and target is not None,
                      'RESUME_SNAPSHOT_MISMATCH')
        previous_binding = None
        guard.require(binding_value(client) in {None, target_id}, 'CLIENT_BROWSER_OVERRIDE_EXISTS')
    else:
        guard.require(previous_binding in {None, target_id}, 'CLIENT_BROWSER_OVERRIDE_EXISTS')
    if previous_binding == target_id and target:
        verify_flow(api)
        print('EMPLOYEE_PORTAL_LOA2_ALREADY_APPLIED')
        return None
    if target and not resume_snapshot:
        verify_flow(api)
    backup = None
    if not resume_snapshot:
        folder, verify_acl = snapshot_path()
        backup = write_snapshot(folder, verify_acl, realm, client, previous_binding)
        print('ROLLBACK_SNAPSHOT=' + backup.relative_to(guard.ROOT).as_posix())
    target, _, redacted = prepare_flow(api, allow_partial=bool(resume_snapshot))
    flow_id = target.get('id')
    guard.require(flow_id, 'TARGET_FLOW_ID_MISSING')
    _, redacted = verify_flow(api)
    try:
        bind_employee_portal(api, client, flow_id, previous_binding)
        current = client_for(api)
        verify_client_contract(current, api('/clients/' + quote(current['id'], safe='') +
                                            '/protocol-mappers/models'))
        guard.require(binding_value(current) == flow_id, 'CLIENT_BINDING_POSTCHECK')
        _, postcheck_redacted = verify_flow(api)
        redacted = postcheck_redacted or redacted
    except Exception:
        current = client_for(api)
        if binding_value(current) == flow_id:
            restored = with_browser_binding(current, previous_binding)
            api('/clients/' + quote(current['id'], safe=''), 'PUT', restored)
            check = client_for(api)
            guard.require(binding_value(check) == previous_binding, 'AUTOMATIC_ROLLBACK_UNCONFIRMED')
        raise
    print('EMPLOYEE_PORTAL_LOA2_APPLIED')
    print('REALM_BROWSER_FLOW_UNCHANGED')
    print('OTHER_CLIENTS_UNCHANGED')
    if redacted:
        print('KEYCLOAK_REFERENCE_CONFIG_VALUES_REDACTED')
    return backup


def rollback(api, snapshot_file):
    value = load_snapshot(snapshot_file)
    realm = api('')
    guard.require(realm.get('id') == value.get('realmId'), 'ROLLBACK_REALM_CHANGED')
    client = api('/clients/' + quote(value['clientUuid'], safe=''))
    guard.require(client.get('clientId') == CLIENT_ID, 'ROLLBACK_CLIENT_CHANGED')
    target = flow_by_alias(api, TARGET_FLOW)
    guard.require(target is not None, 'ROLLBACK_TARGET_FLOW_MISSING')
    current_binding = binding_value(client)
    previous = value.get('previousBrowserBinding') if value.get('previousBrowserBindingPresent') else None
    guard.require(current_binding in {previous, target.get('id')}, 'ROLLBACK_BINDING_CHANGED')
    if current_binding != previous:
        api('/clients/' + quote(client['id'], safe=''), 'PUT', with_browser_binding(client, previous))
    restored = api('/clients/' + quote(client['id'], safe=''))
    guard.require(binding_value(restored) == previous, 'ROLLBACK_POSTCHECK')
    print('EMPLOYEE_PORTAL_BINDING_RESTORED')
    print('CUSTOM_FLOW_RETAINED_FOR_REVIEW')


def inspect(api):
    realm = api('')
    guard.require(realm.get('realm') == guard.REALM and
                  realm.get('browserFlow') == SOURCE_FLOW, 'REALM_BROWSER_FLOW_CHANGED')
    client = client_for(api)
    mappers = api('/clients/' + quote(client['id'], safe='') + '/protocol-mappers/models')
    verify_client_contract(client, mappers)
    target = flow_by_alias(api, TARGET_FLOW)
    binding = binding_value(client)
    redacted = False
    if target:
        guard.require(binding in {None, target.get('id')}, 'CLIENT_BROWSER_OVERRIDE_UNEXPECTED')
        _, redacted = verify_flow(api)
    print(json.dumps({
        'realm': realm.get('realm'),
        'realmBrowserFlow': realm.get('browserFlow'),
        'clientId': CLIENT_ID,
        'clientBrowserOverride': ('TARGET_FLOW' if target and binding == target.get('id')
                                  else 'ABSENT' if binding is None else 'OTHER'),
        'targetFlow': 'ABSENT' if not target else target.get('alias'),
        'targetFlowVerified': bool(target),
        'referenceConfigValuesRedacted': redacted,
    }, sort_keys=True))


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    actions = parser.add_mutually_exclusive_group()
    actions.add_argument('--apply', action='store_true')
    actions.add_argument('--resume', metavar='SNAPSHOT')
    actions.add_argument('--rollback', metavar='SNAPSHOT')
    args = parser.parse_args()
    try:
        _, credentials = copy_dev_import_check.check()
        api = api_for(copy_dev_import_realm.admin_token(credentials))
        if args.apply:
            apply(api)
        elif args.resume:
            apply(api, resume_snapshot=args.resume)
        elif args.rollback:
            rollback(api, args.rollback)
        else:
            inspect(api)
    except Exception as error:
        code = str(error) if isinstance(error, guard.Stop) else type(error).__name__
        print('BLOCKED', code)
        raise SystemExit(1)


if __name__ == '__main__':
    main()

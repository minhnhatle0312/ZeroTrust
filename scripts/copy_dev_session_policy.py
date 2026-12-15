"""Inspect/apply the one-hour authentication window in Copy-Dev only.

No users, credentials, roles, flow requirements or token lifetimes are changed.
Existing masked AMR reference values are never copied into a PUT request.
"""
import argparse
import json
import sys
from urllib.parse import quote

import copy_dev as guard
import copy_dev_import_realm
import copy_dev_mfa_assurance as mfa
from copy_dev_runtime import parse_env, verify_acl


def plan(api):
    realm = api('')
    guard.require(realm.get('realm') == guard.REALM, 'REALM_MISMATCH')
    client = mfa.client_for(api)
    mfa.verify_client_contract(client, api('/clients/' + client['id'] + '/protocol-mappers/models'))
    flow = mfa.flow_by_alias(api, mfa.TARGET_FLOW)
    guard.require(flow and mfa.binding_value(client) == flow['id'], 'MFA_FLOW_NOT_BOUND')
    rows, conditional, password, otp = mfa.find_primary_executions(api)
    loa = [r for r in mfa.execution_rows(api, conditional) if r.get('providerId') == mfa.LOA_PROVIDER]
    guard.require(len(loa) == 1 and loa[0].get('requirement') == 'REQUIRED', 'LOA_POLICY_CHANGED')
    changes = []
    for execution, alias, desired in (
        (loa[0], mfa.LOA_ALIAS, mfa.LOA_CONFIG),
        (password, mfa.PASSWORD_ALIAS, mfa.PASSWORD_CONFIG),
        (otp, mfa.OTP_ALIAS, mfa.OTP_CONFIG),
    ):
        config_id = execution.get('authenticationConfig')
        guard.require(config_id, 'MFA_CONFIG_MISSING')
        path = '/authentication/config/' + quote(config_id, safe='')
        current = api(path)
        config = current.get('config', {})
        guard.require(current.get('alias') == alias and set(config) == set(desired), 'MFA_CONFIG_CHANGED')
        for key, value in config.items():
            allowed = {desired[key], '300', '1800'} if key.endswith(('max-age', 'maxAge')) else {desired[key]}
            if alias in {mfa.PASSWORD_ALIAS, mfa.OTP_ALIAS}:
                allowed.add(mfa.MASKED_CONFIG_VALUE)
            guard.require(value in allowed, 'MFA_CONFIG_CHANGED')
        # Snapshot only fields known to contain policy, never raw realm/client data.
        changes.append((path, {'id': config_id, 'alias': alias, 'config': dict(desired)}))
    # Short-lived access tokens stay unchanged; refresh maintains active sessions.
    session = {'ssoSessionIdleTimeout': 3600, 'ssoSessionMaxLifespan': 3600,
               'clientSessionIdleTimeout': 3600, 'clientSessionMaxLifespan': 3600,
               'ssoSessionIdleTimeoutRememberMe': 3600, 'ssoSessionMaxLifespanRememberMe': 3600}
    attributes = client.get('attributes', {})
    overrides = {'client.session.idle.timeout': '3600', 'client.session.max.lifespan': '3600'}
    return realm, client, changes, session, {**attributes, **overrides}


def apply(api):
    realm, client, changes, session, attributes = plan(api)
    folder, verify_acl = mfa.snapshot_path()
    # Realm/client exports can contain secrets; save only non-secret policy values.
    snapshot = {'realm': guard.REALM, 'clientUuid': client['id'],
                'sessionBefore': {k: realm.get(k) for k in session},
                'clientSessionBefore': {k: client.get('attributes', {}).get(k) for k in
                    ('client.session.idle.timeout', 'client.session.max.lifespan')},
                'targetWindowSeconds': 3600,
                'note': 'AMR reference values may be masked by IAM; not exported. No automatic rollback.'}
    (folder / 'session-policy.json').write_text(json.dumps(snapshot, indent=2), encoding='utf-8')
    verify_acl(folder)
    for path, value in changes:
        api(path, 'PUT', value)
    api('', 'PUT', session)
    api('/clients/' + client['id'], 'PUT', {'attributes': attributes})
    mfa.verify_flow(api)
    observed = api('')
    guard.require(all(observed.get(k) == v for k, v in session.items()), 'SESSION_POLICY_POSTCHECK')
    observed_client = mfa.client_for(api)
    guard.require(all(observed_client.get('attributes', {}).get(k) == attributes[k] for k in
                      ('client.session.idle.timeout', 'client.session.max.lifespan')), 'CLIENT_SESSION_POSTCHECK')
    print('SESSION_POLICY_60_MINUTES_APPLIED')


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    try:
        root = guard.checked_path('.local/copy-dev')
        verify_acl(root)
        credentials = parse_env((root / 'compose.env').read_text(encoding='utf-8'))
        api = mfa.api_for(copy_dev_import_realm.admin_token(credentials))
        if args.apply:
            apply(api)
        else:
            plan(api)
            print('SESSION_POLICY_READY: MFA=3600s IDLE=3600s MAX=3600s; no changes')
    except Exception as error:
        print('BLOCKED', str(error) if isinstance(error, guard.Stop) else type(error).__name__)
        print('If apply was interrupted, keep IAM running and rerun this idempotent command.')
        sys.exit(1)


if __name__ == '__main__':
    main()

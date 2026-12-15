"""Build synthetic identity documents in memory; no network, DB or provisioning.

Account identifiers are proposed fixture IDs, not evidence of an imported realm.
Consumers must verify actual IAM IDs before publishing any runtime staff seed.
"""
import base64
import hashlib
import json
from pathlib import Path
import secrets
import uuid

ROOT = Path(__file__).resolve().parents[1]
REALM = 'company-iam-copy-dev'


def ldap_line(name, value):
    """Encode every value to prevent LDIF newline/DN attribute injection."""
    if not name.replace('-', '').isalnum():
        raise ValueError('Invalid LDIF attribute')
    return name + ':: ' + base64.b64encode(str(value).encode('utf-8')).decode('ascii')


def password_hash(password):
    if not isinstance(password, str) or len(password) < 32:
        raise ValueError('Fresh fixture credentials must have at least 32 characters')
    salt = secrets.token_bytes(16)
    return '{SSHA}' + base64.b64encode(hashlib.sha1(password.encode() + salt).digest() + salt).decode()


def build_bundle():
    """Return new fake records; never read existing profiles, .env or credentials."""
    contract = json.loads((ROOT / 'deploy/copy-dev/identity.contract.json').read_text(encoding='utf-8'))
    if contract['realm'] != REALM:
        raise ValueError('Unexpected fixture realm')
    clients = []
    for value in contract['clients']:
        clients.append({
            'clientId': value['clientId'], 'protocol': 'openid-connect', 'enabled': True,
            'publicClient': True, 'standardFlowEnabled': True,
            'directAccessGrantsEnabled': False, 'implicitFlowEnabled': False,
            'serviceAccountsEnabled': False,
            'redirectUris': value['redirectUris'], 'webOrigins': value['webOrigins'],
            'attributes': {'pkce.code.challenge.method': 'S256',
                           'post.logout.redirect.uris': '##'.join(value['postLogoutRedirectUris']),
                           'acr.loa.map': '{"2":2}',
                           'minimum.acr.value': '2', 'default.acr.values': '2'},
            'defaultClientScopes': ['basic', 'web-origins', 'acr', 'profile', 'roles', 'email'],
            'protocolMappers': [
                {'name': 'subject', 'protocol': 'openid-connect',
                 'protocolMapper': 'oidc-sub-mapper', 'consentRequired': False,
                 'config': {'access.token.claim': 'true', 'id.token.claim': 'true',
                            'userinfo.token.claim': 'true'}},
                {'name': 'authentication-method-reference', 'protocol': 'openid-connect',
                 'protocolMapper': 'oidc-amr-mapper', 'consentRequired': False,
                 'config': {'access.token.claim': 'true', 'id.token.claim': 'true',
                            'userinfo.token.claim': 'true'}},
                {'name': value['audience'] + '-audience', 'protocol': 'openid-connect',
                 'protocolMapper': 'oidc-audience-mapper', 'consentRequired': False,
                 'config': {'included.custom.audience': value['audience'],
                            'access.token.claim': 'true', 'id.token.claim': 'false'}}],
        })
    users, proposed_staff = [], []
    for username, role, team in [('admin01', 'admin', 'Fixture Admin'), ('manager01', 'manager', 'Fixture A'),
                                  ('employee01', 'employee', 'Fixture A'), ('auditor01', 'auditor', 'Fixture Audit'),
                                  ('manager02', 'manager', 'Fixture B'), ('employee02', 'employee', 'Fixture B')]:
        identity = str(uuid.uuid4())
        users.append({'id': identity, 'username': username, 'enabled': False,
                      'firstName': username, 'lastName': 'Synthetic',
                      'email': username + '@copy-dev.invalid', 'emailVerified': False,
                      'realmRoles': [role], 'requiredActions': ['UPDATE_PASSWORD', 'CONFIGURE_TOTP']})
        proposed_staff.append({'id': identity, 'username': username, 'name': 'Synthetic ' + username,
                               'role': role, 'team': team})
    realm = {'realm': REALM, 'enabled': True, 'registrationAllowed': False,
             'duplicateEmailsAllowed': False, 'bruteForceProtected': True,
             'eventsEnabled': True, 'adminEventsEnabled': True, 'adminEventsDetailsEnabled': False,
             'roles': {'realm': [{'name': r} for r in ['admin', 'manager', 'employee', 'auditor']]},
             'clients': clients, 'users': users}
    base = contract['ldap']['baseDn']
    entries = []

    def entry(dn, attributes):
        entries.append('\n'.join([ldap_line('dn', dn)] +
                                  [ldap_line(k, v) for k, v in attributes]) + '\n')

    entry(base, [('objectClass', 'top'), ('objectClass', 'domain'), ('dc', 'company')])
    for ou in ['people', 'groups', 'services']:
        entry('ou=' + ou + ',' + base, [('objectClass', 'organizationalUnit'), ('ou', ou)])
    reader_password = secrets.token_urlsafe(40)
    entry(contract['ldap']['bindDn'], [('objectClass', 'simpleSecurityObject'),
                                      ('objectClass', 'organizationalRole'), ('cn', 'keycloak-reader'),
                                      ('userPassword', password_hash(reader_password))])
    for role, group in [('employee', 'employees'), ('manager', 'managers'), ('auditor', 'auditors')]:
        username = 'ldap-' + role + '01'
        dn = 'uid=' + username + ',ou=people,' + base
        entry(dn, [('objectClass', 'inetOrgPerson'), ('uid', username), ('cn', 'Synthetic ' + role),
                   ('sn', 'Synthetic'), ('givenName', role), ('mail', username + '@copy-dev.invalid'),
                   ('ou', 'Fixture A'), ('employeeType', 'disabled'), ('businessCategory', 'true')])
        entry('cn=' + group + ',ou=groups,' + base,
              [('objectClass', 'groupOfNames'), ('cn', group), ('member', dn)])
    admin_password = secrets.token_urlsafe(40)
    slapd = (ROOT / 'directory/slapd.conf.template').read_text(encoding='utf-8')
    slapd = slapd.replace('@ADMIN_HASH@', password_hash(admin_password))
    return {'realm': realm, 'proposed_staff': proposed_staff, 'bootstrap_ldif': '\n'.join(entries),
            'slapd_conf': slapd, 'private_credentials': {'ldap_reader': reader_password, 'ldap_admin': admin_password},
            'readiness': {'ready': False, 'missing': ['fresh TLS certificates', 'verified imported identities',
                                                    'approved account activation', 'service account provisioning']}}

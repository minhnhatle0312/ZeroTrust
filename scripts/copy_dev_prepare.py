"""Fresh copy-dev preparation only. No Docker writes, IAM calls or database opens.

prepare requires a collision-free Engine preflight; existing sealed output is verified,
never overwritten. Incomplete preparation remains blocked for operator review.
Secrets are generated anew and written only after private directory ACL succeeds.
"""
import argparse
import csv
import io
import json
from pathlib import Path
import secrets
import subprocess
import sys
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parent))
import copy_dev as guard
from copy_dev_fixture import build_bundle


def documents():
    guard.validate_templates()
    source = guard.read_json('docker-compose.copy-dev.yml')
    guard.validate_source(source)
    bundle = build_bundle()
    credentials = {key: secrets.token_urlsafe(40) for key in guard.SECRET_NAMES}
    control_secret = secrets.token_urlsafe(40)
    # Explicit confidential service identity; grants still require observed verification.
    bundle['realm']['clients'].append({
        'clientId': 'copy-dev-control', 'protocol': 'openid-connect', 'enabled': True,
        'publicClient': False, 'secret': control_secret, 'serviceAccountsEnabled': True,
        'standardFlowEnabled': False, 'directAccessGrantsEnabled': False,
        'implicitFlowEnabled': False, 'fullScopeAllowed': False,
    })
    backend = guard.read_env_template('deploy/copy-dev/backend.env.example')
    backend.update(UNIFIED_FRONTEND_ORIGIN='http://localhost:15175',AUDIT_SERVICE_TOKEN=credentials['COPYDEV_AUDIT_SERVICE_TOKEN'],
                   KEYCLOAK_ADMIN_CLIENT_SECRET=control_secret)
    files = {
        'compose.env': '\n'.join(key+'='+value for key, value in credentials.items())+'\n',
        'backend.env': '\n'.join(key+'='+value for key, value in backend.items())+'\n',
        'keycloak/realm.json': json.dumps(bundle['realm'], indent=2),
        'backend/proposed-staff.json': json.dumps(bundle['proposed_staff'], indent=2),
        'ldap/bootstrap/bootstrap.ldif': bundle['bootstrap_ldif'],
        'ldap/bootstrap/slapd.conf': bundle['slapd_conf'],
        'private-credentials.json': json.dumps(bundle['private_credentials']),
    }
    ldap = guard.read_json('deploy/copy-dev/identity.contract.json')['ldap']
    provider = {'name': 'copy-dev-ldap', 'providerId': 'ldap',
                'providerType': 'org.keycloak.storage.UserStorageProvider',
                'config': {key: [value] for key, value in {
                    'enabled': 'false', 'priority': '10', 'editMode': 'READ_ONLY',
                    'importEnabled': 'true', 'syncRegistrations': 'false', 'vendor': 'other',
                    'usernameLDAPAttribute': 'uid', 'rdnLDAPAttribute': 'uid',
                    'uuidLDAPAttribute': 'entryUUID', 'userObjectClasses': 'inetOrgPerson',
                    'connectionUrl': ldap['url'], 'usersDn': ldap['usersDn'],
                    'authType': 'simple', 'bindDn': ldap['bindDn'],
                    'bindCredential': bundle['private_credentials']['ldap_reader'],
                    'searchScope': '1', 'useTruststoreSpi': 'always', 'connectionPooling': 'false',
                    'pagination': 'true', 'connectionTimeout': '5000', 'readTimeout': '5000',
                    'cachePolicy': 'NO_CACHE', 'fullSyncPeriod': '-1', 'changedSyncPeriod': '-1',
                    'batchSizeForSync': '100', 'removeInvalidUsersEnabled': 'false',
                    'customUserSearchFilter': '(uid=ldap-*)'}.items()}}
    attributes = {'username': 'uid', 'email': 'mail', 'firstName': 'givenName', 'lastName': 'sn',
                  'nhip.directory.team': 'ou', 'nhip.directory.status': 'employeeType',
                  'nhip.mfa.required': 'businessCategory'}
    mappers = [{'name': 'copy-dev-'+key, 'providerId': 'user-attribute-ldap-mapper',
                'providerType': 'org.keycloak.storage.ldap.mappers.LDAPStorageMapper',
                'config': {k: [v] for k, v in {'user.model.attribute': key, 'ldap.attribute': value,
                           'read.only': 'true', 'always.read.value.from.ldap': 'true',
                           'is.mandatory.in.ldap': 'true'}.items()}} for key, value in attributes.items()]
    mappers.append({'name': 'copy-dev-directory-groups', 'providerId': 'group-ldap-mapper',
                    'providerType': 'org.keycloak.storage.ldap.mappers.LDAPStorageMapper',
                    'config': {key: [value] for key, value in {
                        'groups.dn': ldap['groupsDn'], 'groups.path': '/directory',
                        'group.name.ldap.attribute': 'cn', 'group.object.classes': 'groupOfNames',
                        'membership.ldap.attribute': 'member', 'membership.attribute.type': 'DN',
                        'membership.user.ldap.attribute': 'uid', 'mode': 'READ_ONLY',
                        'preserve.group.inheritance': 'false', 'ignore.missing.groups': 'false',
                        'drop.non.existing.groups.during.sync': 'false',
                        'user.roles.retrieve.strategy': 'LOAD_GROUPS_BY_MEMBER_ATTRIBUTE'}.items()}})
    # This is deliberately outside the realm import mount: not a realm representation.
    files['private/federation-plan.json'] = json.dumps({
        'realm': guard.REALM, 'provider': provider, 'mappers': mappers,
        'groupRoles': {'employees': 'employee', 'managers': 'manager', 'auditors': 'auditor'},
        'requiresObservedParentIds': True, 'automaticApply': False}, indent=2)
    for app in ['web-unified']:
        files[app+'/.env'] = '\n'.join(k+'='+v for k, v in guard.expected_frontend(app).items())+'\n'
    # Resolve paths against approved workspace, not this generated Compose's directory.
    for service in source['services'].values():
        if 'build' in service:
            service['build']['context'] = str(guard.checked_path(service['build']['context']))
        for volume in service.get('volumes', []):
            if volume['type'] == 'bind':
                volume['source'] = str(guard.checked_path(volume['source']))
    keycloak = source['services']['keycloak']
    keycloak['command'] = ['start-dev', '--import-realm']
    keycloak['volumes'].append({'type': 'bind', 'source': str(guard.checked_path('.local/copy-dev/keycloak')),
                              'target': '/opt/keycloak/data/import', 'read_only': True,
                              'bind': {'create_host_path': False}})
    files['compose.json'] = json.dumps(source, indent=2)
    files['manifest.json'] = json.dumps({
        'project': guard.PROJECT, 'realm': guard.REALM, 'deploymentId': str(uuid.uuid4()),
        'state': 'prepared-not-provisioned', 'identityVerified': False,
        'pending': ['service-account role grants', 'LDAP federation and mapper verification',
                    'MFA enrollment and synthetic account activation', 'observed IAM IDs before staff seed',
                    'fresh database identity marker and migration', 'live integration acceptance'],
    }, indent=2)
    return files


def command(args):
    try:
        result = subprocess.run(args, cwd=guard.ROOT, env=guard.child_env(),
                                capture_output=True, timeout=30, check=False)
    except (OSError, subprocess.TimeoutExpired):
        raise guard.Stop('PREPARATION_COMMAND_UNAVAILABLE') from None
    guard.require(result.returncode == 0, 'PREPARATION_COMMAND_FAILED')
    return result.stdout.decode('utf-8', errors='replace')


def preflight():
    guard.require(not any(guard.INHERITED.match(key) for key in __import__('os').environ), 'INHERITED_ENVIRONMENT_DENIED')
    guard.validate_templates()
    model = guard.read_json('docker-compose.copy-dev.yml')
    guard.validate_source(model)
    guard.validate_resolved(model, json.loads(guard.read_command('compose')))
    guard.require(guard.port_check()['status'] == 'PASS', 'PORT_CONFLICT')
    guard.require(guard.metadata_check()['status'] == 'PASS', 'ENGINE_OR_RESOURCE_CONFLICT')


def prepare():
    preflight()  # No writes, including directories, before proving an unused namespace.
    target = guard.checked_path('.local/copy-dev')
    if target.exists():
        from copy_dev_runtime import check
        check()
        return {'status': 'ALREADY_PREPARED', 'project': guard.PROJECT, 'started': False, 'ready': False}
    openssl = Path('C:/Program Files/Git/usr/bin/openssl.exe')
    guard.require(openssl.is_file(), 'OPENSSL_UNAVAILABLE')
    from copy_dev_runtime import verify_ignored
    verify_ignored()
    files = documents()
    target.mkdir(parents=True, exist_ok=False)
    # Never fall back to inherited/shared permissions for generated secrets.
    who = command(['C:/Windows/System32/whoami.exe', '/user', '/fo', 'csv', '/nh'])
    rows = list(csv.reader(io.StringIO(who)))
    sid = rows[0][1] if len(rows) == 1 and len(rows[0]) == 2 else ''
    guard.require(sid.startswith('S-1-') and all(c.isdigit() or c in 'S-' for c in sid), 'OWNER_SID_UNAVAILABLE')
    command(['C:/Windows/System32/icacls.exe', str(target), '/inheritance:r', '/grant:r', '*'+sid+':(OI)(CI)F'])
    from copy_dev_runtime import verify_acl, seal, check
    verify_acl(target)
    for relative, content in files.items():
        destination = guard.checked_path('.local/copy-dev/'+relative)
        destination.parent.mkdir(parents=True, exist_ok=True)
        with destination.open('x', encoding='utf-8') as stream:
            stream.write(content)
    create_ldap_tls(target, openssl)
    seal(target)
    check()
    guard.checked_path('.runtime/copy-dev').mkdir(parents=True, exist_ok=True)
    return {'status': 'PREPARED', 'project': guard.PROJECT, 'started': False,
            'ready': False, 'note': 'No staff seed published; identity verification and grants required'}


def create_ldap_tls(target, openssl):
    tls = target/'ldap/bootstrap'
    private_tls = target/'tls-private'
    private_tls.mkdir(exist_ok=False)
    args = [str(openssl), 'req', '-x509', '-newkey', 'rsa:3072', '-sha256', '-nodes', '-days', '90']
    command(args+['-subj', '/CN=zt-copy-dev LDAP CA', '-keyout', str(private_tls/'ca.key'), '-out', str(tls/'ca.crt'),
                  '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign'])
    command([str(openssl), 'req', '-new', '-newkey', 'rsa:3072', '-nodes', '-subj', '/CN=ldap',
             '-keyout', str(tls/'server.key'), '-out', str(private_tls/'server.csr')])
    extension = private_tls/'server.ext'
    extension.write_text('subjectAltName=DNS:ldap\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n', encoding='ascii')
    command([str(openssl), 'x509', '-req', '-in', str(private_tls/'server.csr'), '-CA', str(tls/'ca.crt'),
             '-CAkey', str(private_tls/'ca.key'), '-CAserial', str(private_tls/'ca.srl'), '-CAcreateserial', '-days', '90', '-sha256',
             '-extfile', str(extension), '-out', str(tls/'server.crt')])
    command([str(openssl), 'verify', '-CAfile', str(tls/'ca.crt'), '-verify_hostname', 'ldap', str(tls/'server.crt')])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['prepare'])
    parser.parse_args()
    try:
        print(json.dumps(prepare()))
    except Exception as error:
        print(json.dumps({'status': 'BLOCKED', 'code': str(error) if isinstance(error, guard.Stop) else 'PREPARATION_FAILED'}))
        raise SystemExit(1)

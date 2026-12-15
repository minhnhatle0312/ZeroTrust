"""A0.1 read-only configuration launcher. No start/provision/mutation command.

Usage: python -I -B scripts/copy_dev.py check --metadata
Compose is resolved with synthetic in-memory values, never operational credentials.
Only a fixed set of metadata commands is executable; no shell or argument passthrough.
"""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).absolute().parents[1]
# The checked-out project is the approved Copy-Dev workspace for this machine.
# Keep this explicit so the guard cannot silently follow a different checkout.
APPROVED_ROOT = Path('D:/IAM-ZeroTrust')
PROJECT = 'zt-copy-dev'
CONTEXT = 'desktop-linux'
REALM = 'company-iam-copy-dev'
PORTS = (18080, 13001, 18090, 15175)
SERVICES = {'postgres', 'keycloak', 'ldap', 'audit-db', 'audit-service'}
VOLUMES = {'iam_pg', 'audit_pg', 'ldap_data'}
NETWORKS = {'iam-network', 'audit-network', 'audit-api'}
SECRET_NAMES = ('COPYDEV_IAM_DB_PASSWORD', 'COPYDEV_KC_ADMIN_PASSWORD',
                'COPYDEV_AUDIT_DB_PASSWORD', 'COPYDEV_AUDIT_SERVICE_TOKEN')
# Deliberately non-operational, used only by `compose config` in a child environment.
SYNTHETIC = {key: 'STATIC_CONFIG_CHECK_ONLY_NOT_FOR_LOGIN_' + str(i) * 12
             for i, key in enumerate(SECRET_NAMES)}
INHERITED = re.compile(
    r'^(COMPOSE_|DOCKER_|COPYDEV_|IAM_|KEYCLOAK_|VITE_|PG|AUDIT_|DIRECTORY_|'
    r'ATTENDANCE_DB$|STAFF_FILE$|PORT$|HOST$|API_AUDIENCE$|SECURITY_API_AUDIENCE$|'
    r'FRONTEND_ORIGIN$|SECURITY_FRONTEND_ORIGIN$|UNIFIED_FRONTEND_ORIGIN$|NODE_OPTIONS$|NODE_PATH$|PYTHONPATH$)', re.I)


class Stop(Exception):
    """Contains only a fixed error code, never raw command output or config."""


def require(condition, code):
    if not condition:
        raise Stop(code)


def same_path(a, b):
    return os.path.normcase(str(a)) == os.path.normcase(str(b))


def checked_path(relative):
    require(same_path(ROOT, APPROVED_ROOT), 'WORKSPACE_NOT_APPROVED')
    target = Path(os.path.abspath(ROOT / relative))
    require(target.is_relative_to(ROOT), 'PATH_OUTSIDE_WORKSPACE')
    for item in (target, *target.parents):
        if item.exists() or item.is_symlink():
            require(not (getattr(item.lstat(), 'st_file_attributes', 0) & 1024)
                    and not item.is_symlink(), 'REPARSE_PATH')
            require(same_path(item.resolve(), item), 'PATH_REDIRECTED')
        if same_path(item, ROOT):
            break
    return target


def read_json(relative):
    return json.loads(checked_path(relative).read_text(encoding='utf-8-sig'))


def read_env_template(relative):
    values = {}
    for raw in checked_path(relative).read_text(encoding='utf-8-sig').splitlines():
        line = raw.strip()
        if not line or line.startswith('#'):
            continue
        key, sep, value = line.partition('=')
        require(bool(sep) and key not in values, 'ENV_FORMAT_OR_DUPLICATE')
        values[key] = value
    return values


def child_env():
    # Docker may read its normal user context; endpoint/project selection is explicit.
    allowed = {'PATH', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'SYSTEMDRIVE',
               'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA',
               'PROGRAMFILES', 'PROGRAMFILES(X86)', 'OS'}
    return {key: value for key, value in os.environ.items() if key.upper() in allowed}


def docker_executable():
    candidates = [
        Path('C:/Program Files/Docker/Docker/resources/bin/docker.exe'),
        Path(os.environ.get('LOCALAPPDATA', '')) / 'Programs/DockerDesktop/resources/bin/docker.exe',
    ]
    for candidate in candidates:
        if candidate.is_file():
            return str(candidate)
    raise Stop('DOCKER_CLI_UNAVAILABLE')


def read_command(operation):
    """Fixed read operations only. Callers cannot pass flags, paths or a shell."""
    env = child_env()
    if operation == 'ports':
        executable = Path(env.get('SystemRoot', env.get('SYSTEMROOT', 'C:/Windows'))) / 'System32/netstat.exe'
        args = [str(executable), '-ano', '-p', 'tcp']
    else:
        args = [docker_executable(), '--context', CONTEXT]
        commands = {
            'context': ['context', 'inspect', CONTEXT, '--format', '{{json .Endpoints.docker.Host}}'],
            'engine': ['version', '--format', '{{json .Server.Version}}'],
            'containers': ['ps', '-a', '--format', '{{json .Names}}'],
            'project-containers': ['ps', '-a', '--filter', 'label=com.docker.compose.project=' + PROJECT,
                                   '--format', '{{json .Names}}'],
            'volumes': ['volume', 'ls', '--format', '{{json .Name}}'],
            'networks': ['network', 'ls', '--format', '{{json .Name}}'],
            'project-volumes': ['volume', 'ls', '--filter', 'label=com.docker.compose.project=' + PROJECT,
                                '--format', '{{json .Name}}'],
            'project-networks': ['network', 'ls', '--filter', 'label=com.docker.compose.project=' + PROJECT,
                                 '--format', '{{json .Name}}'],
            'compose': ['compose', '--project-name', PROJECT, '--project-directory', str(ROOT),
                        '--env-file', str(checked_path('deploy/copy-dev/compose.env.example')),
                        '-f', str(checked_path('docker-compose.copy-dev.yml')),
                        'config', '--format', 'json'],
        }
        require(operation in commands, 'READ_OPERATION_NOT_ALLOWED')
        args += commands[operation]
        if operation == 'compose':
            env.update(SYNTHETIC)
    try:
        result = subprocess.run(args, cwd=ROOT, env=env, capture_output=True,
                                text=True, encoding='utf-8', errors='replace', timeout=25,
                                shell=False)
    except (OSError, subprocess.TimeoutExpired):
        raise Stop('READ_COMMAND_UNAVAILABLE') from None
    if result.returncode:
        error = result.stderr.lower()
        code = ('ACCESS_DENIED' if 'denied' in error else
                'ENGINE_PIPE_MISSING' if 'cannot find' in error or 'not find' in error else
                'READ_COMMAND_FAILED')
        raise Stop(code)
    return result.stdout  # Consumed internally; never print raw config/errors.


def expected_frontend(app):
    return {
        'VITE_KEYCLOAK_URL': 'http://localhost:18080', 'VITE_KEYCLOAK_REALM': REALM,
        'VITE_KEYCLOAK_CLIENT_ID': 'employee-portal',
        'VITE_API_URL': 'http://localhost:13001',
        'VITE_SECURITY_URL': '#/security/overview', 'VITE_PORTAL_URL': '#/work/overview',
    }


def validate_templates():
    require(read_env_template('deploy/copy-dev/compose.env.example') == dict.fromkeys(SECRET_NAMES, ''),
            'COMPOSE_TEMPLATE_MUST_HAVE_EMPTY_CREDENTIALS')
    backend = read_env_template('deploy/copy-dev/backend.env.example')
    expected = {
        'PORT': '13001', 'KEYCLOAK_ISSUER': 'http://localhost:18080/realms/' + REALM,
        'KEYCLOAK_INTERNAL_ISSUER': 'http://127.0.0.1:18080/realms/' + REALM,
        'API_AUDIENCE': 'employee-api', 'SECURITY_API_AUDIENCE': 'security-api',
        'FRONTEND_ORIGIN': 'http://localhost:15175', 'SECURITY_FRONTEND_ORIGIN': 'http://localhost:15175',
        'ATTENDANCE_DB': checked_path('.local/copy-dev/backend/attendance.sqlite').as_posix(),
        'STAFF_FILE': checked_path('.local/copy-dev/backend/staff.json').as_posix(),
        'AUDIT_SERVICE_URL': 'http://127.0.0.1:18090', 'AUDIT_SERVICE_TOKEN': '',
        'KEYCLOAK_ADMIN_CLIENT_ID': 'copy-dev-control', 'KEYCLOAK_ADMIN_CLIENT_SECRET': '',
        'DIRECTORY_COMPONENT_ID': '', 'DIRECTORY_SYNC_ENABLED': 'false',
        'DIRECTORY_SYNC_INTERVAL_SECONDS': '300', 'AUDIT_RETENTION_DAYS': '0',
        'KEYCLOAK_EVENTS_RETENTION_DAYS': '7',
    }
    require(backend == expected, 'BACKEND_TEMPLATE_CONTRACT')
    identity = read_json('deploy/copy-dev/identity.contract.json')
    require(identity['realm'] == REALM and identity['publicIssuer'] == backend['KEYCLOAK_ISSUER']
            and identity['transportIssuer'] == backend['KEYCLOAK_INTERNAL_ISSUER'], 'ISSUER_CONTRACT')
    require(len(identity['clients']) == 1, 'CLIENT_COUNT')
    for app, client, audience, port in [('web-unified', 'employee-portal', 'employee-api', 15175)]:
        require(read_env_template('deploy/copy-dev/' + app + '.env.example') == expected_frontend(app),
                'FRONTEND_TEMPLATE_CONTRACT')
        entries = [c for c in identity['clients'] if c.get('clientId') == client]
        origin = 'http://localhost:' + str(port)
        require(entries == [{'clientId': client, 'audience': audience, 'publicClient': True,
                             'standardFlowEnabled': True, 'directAccessGrantsEnabled': False,
                             'implicitFlowEnabled': False, 'pkceMethod': 'S256',
                             'redirectUris': [origin + '/'], 'webOrigins': [origin],
                             'postLogoutRedirectUris': [origin + '/']}], 'OIDC_REDIRECT_PKCE_CONTRACT')
    require(identity['ldap'] == {
        'url': 'ldaps://ldap:636', 'baseDn': 'dc=company,dc=local',
        'usersDn': 'ou=people,dc=company,dc=local', 'groupsDn': 'ou=groups,dc=company,dc=local',
        'bindDn': 'cn=keycloak-reader,ou=services,dc=company,dc=local', 'editMode': 'READ_ONLY',
        'cachePolicy': 'NO_CACHE', 'uuidLDAPAttribute': 'entryUUID', 'backendSyncEnabled': False,
    }, 'LDAP_CONTRACT')


def validate_source(model):
    require(set(model) == {'name', 'services', 'volumes', 'networks'} and model['name'] == PROJECT,
            'COMPOSE_TOP_LEVEL')
    require(set(model['services']) == SERVICES, 'SERVICE_SET')
    require(model['volumes'] == {v: {'name': PROJECT + '_' + v} for v in VOLUMES}, 'VOLUME_SCOPE')
    expected_networks = {n: {'name': PROJECT + '_' + n, 'driver': 'bridge'} for n in NETWORKS}
    expected_networks['audit-network']['internal'] = True
    require(model['networks'] == expected_networks, 'NETWORK_SCOPE')
    memberships = {'postgres': {'iam-network'}, 'keycloak': {'iam-network'}, 'ldap': {'iam-network'},
                   'audit-db': {'audit-network'}, 'audit-service': {'audit-network', 'audit-api'}}
    mounts = {
        'postgres': [('volume', 'iam_pg', '/var/lib/postgresql/data')],
        'audit-db': [('volume', 'audit_pg', '/var/lib/postgresql/data')],
        'keycloak': [('bind', './.local/copy-dev/ldap/bootstrap/ca.crt', '/opt/keycloak/conf/trust/copy-dev-ldap-ca.crt')],
        'ldap': [('bind', './.local/copy-dev/ldap/bootstrap', '/bootstrap'), ('volume', 'ldap_data', '/var/lib/ldap')],
        'audit-service': [],
    }
    secret_fields = {'postgres': {'POSTGRES_PASSWORD': SECRET_NAMES[0]},
                     'keycloak': {'KC_DB_PASSWORD': SECRET_NAMES[0], 'KC_BOOTSTRAP_ADMIN_PASSWORD': SECRET_NAMES[1]},
                     'audit-db': {'POSTGRES_PASSWORD': SECRET_NAMES[2]},
                     'audit-service': {'PGPASSWORD': SECRET_NAMES[2], 'AUDIT_SERVICE_TOKEN': SECRET_NAMES[3]},
                     'ldap': {}}
    public_env = {
        'postgres': {'POSTGRES_DB': 'keycloak_copy_dev', 'POSTGRES_USER': 'keycloak_copy_dev'},
        'audit-db': {'POSTGRES_DB': 'audit_copy_dev', 'POSTGRES_USER': 'audit_copy_dev'},
        'keycloak': {'KC_DB': 'postgres', 'KC_DB_URL': 'jdbc:postgresql://postgres:5432/keycloak_copy_dev',
                     'KC_DB_USERNAME': 'keycloak_copy_dev', 'KC_BOOTSTRAP_ADMIN_USERNAME': 'copydev-bootstrap-admin',
                     'KC_HOSTNAME': 'http://localhost:18080', 'KC_HOSTNAME_STRICT': 'true', 'KC_HTTP_ENABLED': 'true',
                     'KC_TRUSTSTORE_PATHS': '/opt/keycloak/conf/trust/copy-dev-ldap-ca.crt'},
        'audit-service': {'PGHOST': 'audit-db', 'PGPORT': '5432', 'PGDATABASE': 'audit_copy_dev', 'PGUSER': 'audit_copy_dev'},
        'ldap': {},
    }
    allowed_keys = {'image', 'restart', 'environment', 'volumes', 'networks', 'healthcheck',
                    'command', 'ports', 'depends_on', 'build', 'stop_grace_period',
                    'read_only', 'tmpfs', 'cap_drop', 'security_opt'}
    images = {'postgres': 'postgres:17', 'audit-db': 'postgres:17',
              'keycloak': 'quay.io/keycloak/keycloak:26.8.0',
              'ldap': 'zt-copy-dev-ldap:local', 'audit-service': 'zt-copy-dev-audit:local'}
    for name, service in model['services'].items():
        require(set(service) <= allowed_keys and service['restart'] == 'no', 'SERVICE_UNREVIEWED_FIELD')
        require(service['image'] == images[name], 'IMAGE_CONTRACT')
        require(service.get('command', []) == (['start-dev'] if name == 'keycloak' else []), 'SERVICE_COMMAND')
        require(set(service['networks']) == memberships[name], 'SERVICE_NETWORK')
        require(service['networks'] == ({'iam-network': {'aliases': ['ldap']}} if name == 'ldap'
                else list(service['networks'])), 'NETWORK_OPTIONS')
        ports = service.get('ports', [])
        pair = {'keycloak': (8080, '18080'), 'audit-service': (8090, '18090')}.get(name)
        require(ports == ([{'target': pair[0], 'published': pair[1], 'host_ip': '127.0.0.1', 'protocol': 'tcp'}]
                          if pair else []), 'HOST_PORT_SCOPE')
        require([(v['type'], v['source'], v['target']) for v in service.get('volumes', [])] == mounts[name], 'MOUNT_SCOPE')
        for volume in service.get('volumes', []):
            if volume['type'] == 'bind':
                checked_path(volume['source'])
                require(set(volume) == {'type', 'source', 'target', 'read_only', 'bind'}
                        and volume['read_only'] is True and volume['bind'] == {'create_host_path': False}, 'BIND_OPTIONS')
            else:
                require(set(volume) == {'type', 'source', 'target'}, 'VOLUME_OPTIONS')
        env = dict(service.get('environment', {}))
        for key, variable in secret_fields[name].items():
            value = env.pop(key, '')
            require(re.fullmatch(r'\$\{' + variable + r':\?[^{}$\r\n]+\}', value) is not None, 'CREDENTIAL_REFERENCE')
        require(env == public_env[name], 'SERVICE_ENDPOINT_ENV')
        build_dir = {'ldap': 'directory', 'audit-service': 'audit'}.get(name)
        require(service.get('build') == ({'context': './' + build_dir, 'dockerfile': 'Dockerfile'} if build_dir else None), 'BUILD_SCOPE')
        if build_dir:
            checked_path(build_dir + '/Dockerfile')
        if name in ('postgres', 'audit-db'):
            db = 'keycloak_copy_dev' if name == 'postgres' else 'audit_copy_dev'
            require(service['healthcheck']['test'] == ['CMD-SHELL', f'pg_isready -U {db} -d {db}'], 'DB_HEALTHCHECK')
        else:
            require('healthcheck' not in service, 'UNREVIEWED_HEALTHCHECK')
    audit = model['services']['audit-service']
    require(audit.get('read_only') is True and audit.get('tmpfs') == ['/tmp']
            and audit.get('cap_drop') == ['ALL'] and audit.get('security_opt') == ['no-new-privileges:true'], 'AUDIT_HARDENING')


def validate_resolved(source, resolved, credentials=None):
    credentials = SYNTHETIC if credentials is None else credentials
    require(resolved['name'] == PROJECT and set(resolved['services']) == SERVICES, 'RESOLVED_PROJECT')
    for kind in ('volumes', 'networks'):
        require(set(resolved[kind]) == set(source[kind]), 'RESOLVED_RESOURCE_SET')
        for key, item in resolved[kind].items():
            require(item['name'] == PROJECT + '_' + key and not item.get('external', False), 'RESOLVED_RESOURCE_SCOPE')
    for name, item in resolved['services'].items():
        original = source['services'][name]
        require('container_name' not in item and 'network_mode' not in item, 'RESOLVED_CONTAINER_SCOPE')
        require(set(item['networks']) == set(original['networks']), 'RESOLVED_NETWORK_MEMBERSHIP')
        expected_env = {key: credentials[re.match(r'\$\{(\w+):', value)[1]] if value.startswith('${') else value
                        for key, value in original.get('environment', {}).items()}
        require(item.get('environment', {}) == expected_env, 'RESOLVED_ENV')
        expected_ports = [(p['host_ip'], str(p['published']), p['target'], p['protocol']) for p in original.get('ports', [])]
        require([(p['host_ip'], str(p['published']), p['target'], p['protocol']) for p in item.get('ports', [])] == expected_ports,
                'RESOLVED_PORTS')
        actual_mounts = item.get('volumes', [])
        require(len(actual_mounts) == len(original.get('volumes', [])), 'RESOLVED_MOUNTS')
        for before, after in zip(original.get('volumes', []), actual_mounts):
            require(after['type'] == before['type'] and after['target'] == before['target'], 'RESOLVED_MOUNT_TARGET')
            if before['type'] == 'bind':
                require(same_path(Path(after['source']), checked_path(before['source']))
                        and after.get('read_only') is True and not after.get('bind', {}).get('create_host_path', False), 'RESOLVED_BIND')
            else:
                require(after['source'] == before['source'], 'RESOLVED_VOLUME')
        if 'build' in original:
            require(same_path(Path(item['build']['context']), checked_path(original['build']['context'])), 'RESOLVED_BUILD_CONTEXT')


def port_check():
    rows = read_command('ports').splitlines()
    require(any('TCP' in line for line in rows), 'PORT_INVENTORY_UNCONFIRMED')
    occupied = set()
    for row in rows:
        parts = row.split()
        if len(parts) >= 5 and parts[0] == 'TCP' and parts[-2] == 'LISTENING':
            port = int(parts[1].rsplit(':', 1)[1])
            if port in PORTS:
                occupied.add(port)
    return {'status': 'BLOCKED' if occupied else 'PASS', 'checked_ports': list(PORTS), 'occupied_ports': sorted(occupied)}


def metadata_check():
    endpoint = json.loads(read_command('context'))
    require(endpoint == 'npipe:////./pipe/dockerDesktopLinuxEngine', 'DOCKER_CONTEXT_ENDPOINT')
    read_command('engine')
    collisions = []
    for kind, group in [('containers', SERVICES), ('volumes', VOLUMES), ('networks', NETWORKS)]:
        names = [json.loads(line) for line in read_command(kind).splitlines() if line.strip()]
        projected = [json.loads(line) for line in read_command('project-' + kind).splitlines() if line.strip()]
        if kind == 'containers':
            matches = [name for name in names if name.startswith(PROJECT + '-') or name.startswith(PROJECT + '_')]
        else:
            matches = [name for name in names if name in {PROJECT + '_' + key for key in group}]
        if matches or projected:
            collisions.append(kind)
    return {'status': 'BLOCKED' if collisions else 'PASS', 'context': CONTEXT,
            'existing_copy_dev_resource_groups': collisions, 'policy': 'never_reuse_existing_resources_in_A0.1'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['check'])
    parser.add_argument('--metadata', action='store_true', help='Read Docker context/engine/resource names and project labels only')
    args = parser.parse_args()
    report = {'phase': 'A0.1', 'project': PROJECT, 'runtime_ready': False, 'next_phase_requires_approval': True}
    overrides = sorted(key for key in os.environ if INHERITED.match(key))
    report['inherited_environment'] = {'status': 'BLOCKED' if overrides else 'PASS', 'variable_names_only': overrides}
    if overrides:
        print(json.dumps(report));return 2
    try:
        checked_path('scripts/copy_dev.py')
        validate_templates()
        source = read_json('docker-compose.copy-dev.yml')
        validate_source(source)
        report['static_contracts'] = {'status': 'PASS', 'credential_mode': 'empty_templates_only'}
        resolved = json.loads(read_command('compose'))
        validate_resolved(source, resolved)
        report['compose_resolved'] = {'status': 'PASS', 'credential_mode': 'synthetic_memory_only',
                                      'services': sorted(SERVICES), 'external_volumes': False,
                                      'container_name': False, 'binds_readonly_no_autocreate': True}
    except Stop as error:
        report['configuration'] = {'status': 'BLOCKED', 'code': str(error)}
        print(json.dumps(report));return 2
    for label, check in [('ports', port_check), *([('docker_metadata', metadata_check)] if args.metadata else [])]:
        try:
            report[label] = check()
        except Stop as error:
            report[label] = {'status': 'UNKNOWN', 'code': str(error)}
    report['provisioning'] = {'status': 'NOT_PERFORMED', 'writes_performed_by_checker': False,
                              'note': 'New credentials, LDAP bootstrap/CA, realm and compatible synthetic seed still required'}
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 2 if any(v.get('status') in ('UNKNOWN', 'BLOCKED') for v in report.values() if isinstance(v, dict)) else 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception:
        # Fail closed without leaking exception text, raw Docker output or configuration.
        print(json.dumps({'status': 'BLOCKED', 'code': 'CHECK_FAILED_NO_RAW_OUTPUT', 'runtime_ready': False}))
        sys.exit(2)

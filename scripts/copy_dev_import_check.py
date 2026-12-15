"""Read-only readiness checks for an already running Copy-Dev deployment."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import urllib.error
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parent))
import copy_dev as guard
from copy_dev_health import NoRedirect
from copy_dev_prepare import documents
from copy_dev_runtime import validate_documents, validate_runtime_database, verify_artifacts


def docker(args, stdin=None):
    result = subprocess.run([guard.docker_executable(), '--context', guard.CONTEXT, *args],
                            env=guard.child_env(), capture_output=True, input=stdin,
                            timeout=30, check=False)
    guard.require(result.returncode == 0, 'DOCKER_CHECK_FAILED')
    return result.stdout


def inspect_stack(model, credentials, realm_digest, *, allow_bootstrap_password_drift=False):
    guard.require(json.loads(guard.read_command('context')) ==
                  'npipe:////./pipe/dockerDesktopLinuxEngine', 'WRONG_ENGINE')
    names = {json.loads(line) for line in guard.read_command('project-containers').splitlines()}
    expected = {guard.PROJECT + '-' + service + '-1' for service in guard.SERVICES}
    guard.require(names == expected, 'UNEXPECTED_CONTAINERS')
    ids = {}
    for service, spec in model['services'].items():
        name = guard.PROJECT + '-' + service + '-1'
        item, = json.loads(docker(['inspect', '--type', 'container', name]))
        labels = item['Config']['Labels']
        guard.require(labels.get('com.docker.compose.project') == guard.PROJECT and
                      labels.get('com.docker.compose.service') == service and
                      item['Config']['Image'] == spec['image'], 'WRONG_CONTAINER')
        env = dict(entry.split('=', 1) for entry in item['Config']['Env'])
        verify_container_environment(service, env, spec.get('environment', {}), credentials,
                                     allow_bootstrap_password_drift=allow_bootstrap_password_drift)
        for volume in spec.get('volumes', []):
            if volume['type'] == 'volume':
                guard.require(any(m['Destination'] == volume['target'] and
                                  m.get('Name') == guard.PROJECT+'_'+volume['source']
                                  for m in item['Mounts']), 'WRONG_DATA_VOLUME')
        state = item['State']
        guard.require(state['Running'] and ('healthcheck' not in spec or
                      state.get('Health', {}).get('Status') == 'healthy'), 'SERVICE_UNHEALTHY')
        network = item['NetworkSettings']
        guard.require(set(network['Networks']) == {guard.PROJECT+'_'+n for n in spec['networks']},
                      'UNEXPECTED_NETWORKS')
        ports = {k:v for k,v in network['Ports'].items() if v}
        expected_ports = {str(p['target'])+'/tcp': [{'HostIp': '127.0.0.1', 'HostPort': p['published']}]
                          for p in spec.get('ports', [])}
        guard.require(ports == expected_ports, 'UNEXPECTED_PORT_BINDINGS')
        if service == 'keycloak':
            mount = any(m['Destination'] == '/opt/keycloak/data/import' and not m['RW']
                        for m in item['Mounts'])
            flag = '--import-realm' in (item['Config']['Cmd'] or [])
            observed = {'startupImportFlag': flag, 'readOnlyImportMount': mount}
            if mount:
                content = docker(['exec', item['Id'], 'cat', '/opt/keycloak/data/import/realm.json'])
                observed['mountedRealmHashMatches'] = hashlib.sha256(content).hexdigest() == realm_digest
                guard.require(observed['mountedRealmHashMatches'], 'IMPORT_MOUNT_HASH_MISMATCH')
            print(json.dumps(observed))
        ids[service] = item['Id']
    for name in model['networks']:
        network, = json.loads(docker(['network', 'inspect', guard.PROJECT+'_'+name]))
        members = {ids[s] for s, spec in model['services'].items() if name in spec['networks']}
        guard.require(network['Labels'].get('com.docker.compose.project') == guard.PROJECT and
                      set(network['Containers']) == members, 'UNEXPECTED_NETWORK_MEMBERS')
    return ids


def verify_container_environment(service, observed, expected, credentials, *,
                                 allow_bootstrap_password_drift):
    for key, value in expected.items():
        if (allow_bootstrap_password_drift and service == 'keycloak' and
                key == 'KC_BOOTSTRAP_ADMIN_PASSWORD'):
            continue
        expected_value = credentials[value[2:].split(':', 1)[0]] if value.startswith('${') else value
        guard.require(observed.get(key) == expected_value, 'RUNTIME_ENV_MISMATCH')


def audit_check(token):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    request = urllib.request.Request('http://127.0.0.1:18090/health')
    try:
        with opener.open(request, timeout=5):
            raise guard.Stop('AUDIT_ACCEPTED_ANONYMOUS')
    except urllib.error.HTTPError as error:
        guard.require(error.code == 401, 'AUDIT_AUTH_STATUS')
    request.add_header('Authorization', 'Bearer ' + token)
    with opener.open(request, timeout=5) as response:
        body = json.loads(response.read(65537))
        guard.require(response.status == 200 and body.get('connected') is True and
                      body.get('storage') == 'PostgreSQL', 'AUDIT_DB_HEALTH')


def check():
    root = guard.checked_path('.local/copy-dev')
    paths = [guard.checked_path(str(p)) for p in root.rglob('*')]
    verify_artifacts(root, paths)
    seal = guard.read_json(str(root/'prepared-files.json'))
    files = {}
    for name in documents():
        raw = guard.checked_path(str(root/name)).read_bytes()
        guard.require(hashlib.sha256(raw).hexdigest() == seal[name], 'ARTIFACT_CHANGED')
        files[name] = raw.decode('utf-8-sig').replace('\r\n', '\n')
    credentials = validate_documents(files)
    database_state = validate_runtime_database(root, json.loads(files['manifest.json']))
    print('ARTIFACT_PASS')
    print(json.dumps({'database':database_state['state']}))
    ids = inspect_stack(json.loads(files['compose.json']), credentials, seal['keycloak/realm.json'],
                        allow_bootstrap_password_drift=database_state['state'] == 'VALIDATED_READ_ONLY')
    print('DOCKER_PASS')
    audit_check(credentials['COPYDEV_AUDIT_SERVICE_TOKEN'])
    print('AUDIT_POSTGRES_PASS')
    ldap = guard.read_json('deploy/copy-dev/identity.contract.json')['ldap']
    password = json.loads(files['private-credentials.json'])['ldap_reader']
    identity = docker(['exec', '-i', '-e', 'LDAPTLS_REQCERT=demand', '-e',
                       'LDAPTLS_CACERT=/bootstrap/ca.crt', ids['ldap'], 'ldapwhoami',
                       '-x', '-H', ldap['url'], '-D', ldap['bindDn'], '-W'],
                      (password+'\n').encode())
    guard.require(identity.strip() == ('dn:'+ldap['bindDn']).encode(), 'LDAP_BIND_IDENTITY')
    print('LDAPS_BIND_PASS')
    return files, credentials


if __name__ == '__main__':
    try:
        check()
    except Exception as error:
        print('BLOCKED', str(error) if isinstance(error, guard.Stop) else type(error).__name__)
        raise SystemExit(1)

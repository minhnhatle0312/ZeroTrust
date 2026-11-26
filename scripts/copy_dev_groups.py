"""Inspect or explicitly create the four empty Copy-Dev directory groups."""
import argparse
from collections import deque
from http.client import HTTPException
import json
from pathlib import Path
import sys
from urllib.parse import quote, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
import copy_dev_federation as fed
from copy_dev_mapper_remediation import PROVIDER, inspect_mappers
from copy_dev import require, Stop

PATHS = {name: '/directory' + suffix for name, suffix in (
    ('directory', ''), ('employees', '/employees'), ('managers', '/managers'), ('auditors', '/auditors'))}


def inventory(get):
    wanted = {}
    seen = set()
    pending = deque([('/groups', None, '')])
    while pending:
        endpoint, parent, parent_path = pending.popleft()
        offset = 0
        while True:
            query = '?briefRepresentation=true&subGroupsCount=false&first='+str(offset)+'&max=100'
            page = get(endpoint+query+('&populateHierarchy=false' if parent is None else ''))
            require(isinstance(page, list), 'INVALID_GROUP_PAGE')
            if not page:
                break
            offset += len(page)
            for group in page:
                gid, name, path = group['id'], group['name'], group['path']
                require(isinstance(gid, str) and gid and gid not in ('.','..') and gid not in seen
                        and group.get('parentId') == parent, 'GROUP_TREE_DRIFT')
                seen.add(gid)
                detail = '/groups/'+quote(gid, safe='')
                pending.append((detail+'/children', gid, path))
                reserved = PATHS.get(name.strip().casefold())
                if reserved is None:
                    require(path not in PATHS.values() and parent_path not in PATHS.values(),
                            'UNEXPECTED_DIRECTORY_GROUP')
                    continue
                require(fed.valid_uuid(gid) and path == reserved == parent_path+'/'+name and
                        path not in wanted and (parent is None if path == '/directory'
                        else parent == wanted.get('/directory')), 'GROUP_NAME_OR_PATH_CONFLICT')
                observed = get(detail)
                require(all(observed.get(k) == group.get(k) for k in ('id','name','path','parentId')),
                        'GROUP_DETAIL_DRIFT')
                roles = get(detail+'/role-mappings')
                require(isinstance(roles, dict) and not roles.get('realmMappings') and
                        not roles.get('clientMappings'), 'DIRECTORY_GROUP_HAS_ROLES')
                require(get(detail+'/members?first=0&max=1') == [], 'DIRECTORY_GROUP_HAS_MEMBERS')
                wanted[path] = gid
    defaults = get('/default-groups')
    require(isinstance(defaults, list) and not set(wanted.values()).intersection(g['id'] for g in defaults),
            'DIRECTORY_GROUP_IS_DEFAULT')
    return wanted


def created_uuid(location):
    require(isinstance(location, str), 'GROUP_LOCATION_MISSING')
    uri = urlsplit(location)
    require((not uri.scheme and not uri.netloc) or (uri.scheme == 'http' and
            uri.netloc in ('localhost:18080', '127.0.0.1:18080')), 'GROUP_LOCATION_ORIGIN')
    prefix, _, gid = uri.path.rpartition('/')
    require(not uri.query and not uri.fragment and prefix == fed.BASE+'/groups' and fed.valid_uuid(gid),
            'GROUP_LOCATION_INVALID')
    return gid


def prepare(snapshot, create, write=False):
    state = snapshot()
    print(json.dumps({'groups': {p:state.get(p, 'ABSENT') for p in PATHS.values()}}))
    if not write:
        print('GROUP_INVENTORY_PASS')
        return
    for name, path in PATHS.items():
        if path in state:
            continue
        require(snapshot() == state, 'GROUP_PRE_WRITE_DRIFT')
        endpoint = '/groups' if path == '/directory' else '/groups/'+state['/directory']+'/children'
        print('GROUP_CREATE_ATTEMPT', path, flush=True)
        try:
            status, location = create(endpoint, {'name':name})
        except (OSError, HTTPException, ValueError):
            raise Stop('GROUP_CREATE_UNCONFIRMED_INSPECT_ONLY') from None
        require(status == 201, 'GROUP_CREATE_HTTP_'+str(status)+'_INSPECT_ONLY')
        gid = created_uuid(location)
        state = {**state, path:gid}
        require(snapshot() == state, 'GROUP_POSTCHECK_DRIFT')
        print('GROUP_VERIFIED', path, gid)
    require(snapshot() == state and set(state) == set(PATHS.values()), 'GROUP_FINAL_CHECK')
    print('DIRECTORY_GROUPS_VERIFIED')


def run(write=False):
    files, credentials = fed.check()
    realm = json.loads(files['keycloak/realm.json'])
    plan = json.loads(files['private/federation-plan.json'])
    require(plan['realm'] == fed.guard.REALM and plan['groupRoles'] ==
            {'employees':'employee','managers':'manager','auditors':'auditor'}, 'GROUP_PLAN_DRIFT')
    status, discovery = fed.request('/realms/'+fed.guard.REALM+'/.well-known/openid-configuration')
    require(status == 200 and fed.verify_discovery(discovery), 'DISCOVERY_FAILED')
    token = fed.admin_token(credentials)

    def get(path):
        status, data = fed.request(fed.BASE+path, token=token)
        require(status == 200, 'GROUP_READ_HTTP_'+str(status))
        return data

    parent = get('')['id']
    def identity_guard():
        require(fed.provider_state(get, plan['provider'], parent) == PROVIDER, 'PROVIDER_CHANGED')
        _, states, _ = inspect_mappers(get('/components?parent='+PROVIDER), plan['mappers'])
        require(set(states.values()) == {'AFTER'}, 'MAPPER_REMEDIATION_REQUIRED')

    identity_guard()
    settings = fed.verify_identities(realm, get)
    require(settings['id'] == parent, 'REALM_CHANGED')
    fed.check_grants(get, fed.service_account_id(), settings)
    fed.verify_directory(files, plan['groupRoles'])

    def snapshot():
        identity_guard()
        return inventory(get)

    def create(path, body):
        return fed.request(fed.BASE+path, token=token, body=json.dumps(body).encode(), created_location=True)

    prepare(snapshot, create, write)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(allow_abbrev=False)
    parser.add_argument('--create-directory-groups', action='store_true')
    try:
        run(parser.parse_args().create_directory_groups)
    except Exception as error:
        print('BLOCKED', str(error) if isinstance(error, Stop) else type(error).__name__)
        raise SystemExit(1)

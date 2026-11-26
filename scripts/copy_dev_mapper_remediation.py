"""Inspect Copy-Dev LDAP people and the three inventoried mapper UUIDs."""
import argparse
import base64
from collections import Counter
from copy import deepcopy
from http.client import HTTPException
import json
from pathlib import Path
import sys
import unicodedata

sys.path.insert(0, str(Path(__file__).resolve().parent))
import copy_dev_federation as fed
from copy_dev_federation import guard

PROVIDER = '4b791c84-fa67-51e0-adbc-e91ad0cd1300'
ALWAYS = 'always.read.value.from.ldap'
MANDATORY = 'is.mandatory.in.ldap'
# Only values in this inventory can transition to their sealed plan values.
TARGETS = {
    '38f5a619-61d6-4864-a02e-62fe772b5726': ('username', 'username', {ALWAYS: ['false']}),
    '5b0f8a09-4356-48ae-9df7-822b9cb1151b': ('email', 'email', {ALWAYS: ['false'], MANDATORY: ['false']}),
    '39e711b0-5b8b-4c0b-8cc4-16c7d9011619': ('first name', 'firstName', {'ldap.attribute': ['cn']}),
}


def parse_people(raw, allowed=('dn','uid','mail','givenname','sn','cn')):
    records = []
    for block in raw.decode('utf-8').replace('\r\n', '\n').strip('\n').split('\n\n'):
        fields = {}
        for line in block.splitlines():
            key, sep, value = line.partition(':')
            key = key.lower()
            guard.require(sep and key in allowed, 'LDAP_LDIF_FORMAT')
            if value.startswith(':'):
                value = base64.b64decode(value[1:].lstrip(' '), validate=True).decode('utf-8')
            else:
                guard.require(not value.startswith('<'), 'LDAP_EXTERNAL_VALUE')
                value = value.lstrip(' ')
            fields.setdefault(key, []).append(value)
        guard.require(len(fields.get('dn', [])) == 1, 'LDAP_INCOMPLETE_ENTRY')
        records.append(fields)
    return records


def canonical(text):
    return unicodedata.normalize('NFKC', text.strip()).casefold()


def people_report(records, local_users):
    local = {canonical(user[key]) for user in local_users for key in ('username', 'email')}
    counts = {k: Counter() for k in ('uid', 'mail')}
    missing = Counter()
    scoped = changed = collisions = 0
    for record in records:
        uids = record.get('uid', [])
        if len(uids) == 1 and uids[0].strip() and not canonical(uids[0]).startswith('ldap-'):
            continue
        scoped += 1
        values = {}
        for key in ('uid', 'mail', 'givenname', 'sn', 'cn'):
            field = record.get(key, [])
            if len(field) != 1 or not field[0].strip():
                missing[key] += 1
            else:
                values[key] = field[0]
        for key, counter in counts.items():
            if key in values:
                value = canonical(values[key])
                counter[value] += 1
                collisions += int(value in local)
        if 'cn' in values and 'givenname' in values:
            changed += int(values['cn'] != values['givenname'])
    duplicates = {key: sum(n > 1 for n in counter.values()) for key,counter in counts.items()}
    return {'scopedOrUnclassifiable': scoped, 'missingOrMultivalued': dict(missing),
            'duplicateValues': duplicates, 'iamLoginCollisions': collisions,
            'firstNameWouldChange': changed,
            'pass': bool(scoped and not missing and not any(duplicates.values()) and not collisions)}


def inspect_mappers(rows, plan):
    by_id = {row['id']: row for row in rows}
    guard.require(len(rows) == len(by_id) == 7 and TARGETS.keys() <= by_id.keys()
                  and all(row.get('parentId') == PROVIDER and fed.valid_uuid(row['id'])
                          and row.get('providerType') == 'org.keycloak.storage.ldap.mappers.LDAPStorageMapper'
                          for row in rows), 'MAPPER_INVENTORY_DRIFT')
    planned = {row['name']: row for row in plan}
    others = [row for row in rows if row['id'] not in TARGETS]
    guard.require({r['name'] for r in others} ==
                  {'last name','creation date','modify date','Kerberos principal attribute mapper'},
                  'PROTECTED_MAPPERS_DRIFT')
    for row in others:
        if row['name'] == 'last name':
            guard.require(row['providerId'] == 'user-attribute-ldap-mapper' and
                          row['config'] == planned['copy-dev-lastName']['config'], 'LAST_NAME_DRIFT')
        else:
            guard.require(fed.default_auxiliary(row), 'AUXILIARY_MAPPER_DRIFT')
    states, updates = {}, {}
    for mid, (name, attr, old) in TARGETS.items():
        row = by_id[mid]
        desired = planned['copy-dev-'+attr]['config']
        guard.require(row.get('name') == name and row.get('providerId') == 'user-attribute-ldap-mapper',
                      'TARGET_IDENTITY_DRIFT')
        states[attr] = ('BEFORE' if row['config'] == {**desired, **old} else
                        'AFTER' if row['config'] == desired else 'DRIFT')
        updates[mid] = {key: desired[key] for key in old}
    return by_id, states, updates


def remediate(snapshot, put, plan, apply):
    initial, states, updates = inspect_mappers(snapshot(), plan)
    print(json.dumps({'mapperStates': states}))
    before = set(states.values()) == {'BEFORE'}
    after = set(states.values()) == {'AFTER'}
    guard.require(before or (not apply and after), 'BASELINE_CHANGED_OR_PARTIAL')
    if not apply:
        return
    expected = deepcopy(initial)
    for mid, changes in updates.items():
        current, _, _ = inspect_mappers(snapshot(), plan)
        guard.require(current == expected, 'PRE_WRITE_DRIFT')
        # Keycloak 26.8 looks up provider metadata on the submitted representation
        # when sanitizing the admin event. Config itself is merged key by key.
        row = current[mid]
        body = {key: row[key] for key in ('id', 'name', 'providerId', 'providerType', 'parentId')}
        if 'subType' in row:
            body['subType'] = row['subType']
        body['config'] = changes
        print('UPDATE_ATTEMPT', mid, flush=True)
        try:
            status = put(mid, body)
        except (OSError, HTTPException, ValueError):
            raise guard.Stop('UPDATE_UNCONFIRMED_INSPECT_ONLY') from None
        guard.require(status == 204, 'UPDATE_HTTP_'+str(status)+'_INSPECT_ONLY')
        expected[mid]['config'].update(changes)
        guard.require(inspect_mappers(snapshot(), plan)[0] == expected, 'POSTCHECK_DRIFT_INSPECT_ONLY')
        print('UPDATE_VERIFIED', mid, flush=True)


def run(apply=False):
    files, credentials = fed.check()
    realm = json.loads(files['keycloak/realm.json'])
    plan = json.loads(files['private/federation-plan.json'])
    status, discovery = fed.request('/realms/'+guard.REALM+'/.well-known/openid-configuration')
    guard.require(status == 200 and fed.verify_discovery(discovery), 'DISCOVERY_FAILED')
    token = fed.admin_token(credentials)

    def get(path):
        status, data = fed.request(fed.BASE+path, token=token)
        guard.require(status == 200, 'IAM_READ_FAILED_'+str(status))
        return data

    parent = get('')['id']
    def snapshot():
        guard.require(fed.provider_state(get, plan['provider'], parent) == PROVIDER, 'PROVIDER_CHANGED')
        return get('/components?parent='+PROVIDER)

    snapshot()
    settings = fed.verify_identities(realm, get)
    guard.require(settings['id'] == parent, 'REALM_CHANGED')
    fed.check_grants(get, fed.service_account_id(), settings)
    fed.verify_directory(files, plan['groupRoles'])
    users = [get('/users/'+user['id']) for user in realm['users']]
    guard.require(len(users) == 6 and all(u['id'] == e['id'] and u['username'] == e['username']
                  and u['enabled'] is False and u.get('email') for u,e in zip(users,realm['users'])),
                  'LOCAL_IDENTITIES_UNVERIFIED')
    ldap = guard.read_json('deploy/copy-dev/identity.contract.json')['ldap']
    reader = json.loads(files['private-credentials.json'])['ldap_reader']
    # Scan one level without the uid prefix filter so a missing uid is observable.
    raw = fed.docker(['exec','-i','-e','LDAPTLS_REQCERT=demand','-e','LDAPTLS_CACERT=/bootstrap/ca.crt',
                      guard.PROJECT+'-ldap-1','ldapsearch','-LLL','-o','ldif-wrap=no','-x','-H',ldap['url'],
                      '-D',ldap['bindDn'],'-W','-b',ldap['usersDn'],'-s','one','(objectClass=inetOrgPerson)',
                      'uid','mail','givenName','sn','cn'], (reader+'\n').encode())
    report = people_report(parse_people(raw), users)
    print(json.dumps({'ldapPeople': report}))
    guard.require(report['pass'], 'LDAP_DATA_OR_IAM_COLLISION')

    def put(mid, body):
        guard.require(mid in TARGETS, 'UNAUTHORIZED_MAPPER')
        return fed.request(fed.BASE+'/components/'+mid, body=json.dumps(body).encode(),
                           token=token, method='PUT')[0]
    remediate(snapshot, put, plan['mappers'], apply)
    print('REMEDIATION_VERIFIED' if apply else 'READ_ONLY_CHECK_PASS')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(allow_abbrev=False)
    parser.add_argument('--apply-three-mappers', action='store_true')
    args = parser.parse_args()
    try:
        run(args.apply_three_mappers)
    except Exception as error:
        print('BLOCKED', str(error) if isinstance(error, guard.Stop) else type(error).__name__)
        raise SystemExit(1)

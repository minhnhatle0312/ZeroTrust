"""A0.2.4.6: inspect the pinned Copy-Dev deployment; explicitly create missing mappers only."""
import argparse
from http.client import HTTPException
import json
from pathlib import Path
import sys
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parent))
import copy_dev_federation as fed
import copy_dev_groups as groups
from copy_dev_mapper_remediation import PROVIDER, inspect_mappers, parse_people
from copy_dev import require, Stop

GROUP_IDS = {
    '/directory': '4635a468-23e7-4ea8-8ea7-d243736da3b3',
    '/directory/employees': '066b6d35-5ba4-4300-8a68-713a163a3033',
    '/directory/managers': '1c34e168-863d-4034-811a-77ba04506709',
    '/directory/auditors': 'cff44936-9728-4a75-8bc9-f9d02418b2cd',
}
NAMES = ('copy-dev-nhip.directory.team', 'copy-dev-nhip.directory.status',
         'copy-dev-nhip.mfa.required', 'copy-dev-directory-groups')
BASE_NAMES = {'username','email','first name','last name','creation date','modify date',
              'Kerberos principal attribute mapper'}
PERSON_FIELDS = ('dn','uid','ou','employeetype','businesscategory')
GROUP_FIELDS = ('dn','cn','member')


def ldap_projection(records, fields):
    result = {}
    for record in records:
        dn = record['dn'][0].casefold()
        require(dn not in result, 'LDAP_DUPLICATE_DN')
        attrs = {}
        for key in fields[1:]:
            values = record.get(key, [])
            require(values and all(v.strip() for v in values) and (key == 'member' or len(values) == 1),
                    'LDAP_FIELD_MISSING_OR_MULTIVALUED_'+key)
            attrs[key] = sorted(v.casefold() if key == 'member' else v for v in values)
        result[dn] = attrs
    return result


def verify_ldap(files, ldap):
    # The sealed bootstrap encodes values as LDIF base64. Project only nonsecret
    # fields needed here; never send credentials or raw search results to stdout.
    fields = set(PERSON_FIELDS + GROUP_FIELDS + ('objectclass',))
    lines = files['ldap/bootstrap/bootstrap.ldif'].splitlines()
    projected = '\n'.join(line for line in lines if not line or line.partition(':')[0].lower() in fields)
    reference = parse_people(projected.encode(), fields)
    reader = json.loads(files['private-credentials.json'])['ldap_reader']
    counts = {}
    searches = [('people', 'inetOrgPerson', ldap['usersDn'], 'one', '(&(objectClass=inetOrgPerson)(uid=ldap-*))', PERSON_FIELDS),
                ('groups', 'groupOfNames', ldap['groupsDn'], 'sub', '(objectClass=groupOfNames)', GROUP_FIELDS)]
    for label, object_class, base, scope, search_filter, attrs in searches:
        expected = ldap_projection([r for r in reference if object_class in r.get('objectclass', [])], attrs)
        raw = fed.docker(['exec','-i','-e','LDAPTLS_REQCERT=demand','-e','LDAPTLS_CACERT=/bootstrap/ca.crt',
                          fed.guard.PROJECT+'-ldap-1','ldapsearch','-LLL','-o','ldif-wrap=no','-x',
                          '-H',ldap['url'],'-D',ldap['bindDn'],'-W','-b',base,'-s',scope,search_filter,
                          *attrs[1:]], (reader+'\n').encode())
        actual = ldap_projection(parse_people(raw, attrs), attrs)
        require(expected and actual == expected, 'LDAP_PLAN_MISMATCH_'+label.upper())
        counts[label] = len(actual)
    return counts


def classify(rows, plan):
    planned = {m['name']:m for m in plan}
    baseline = [r for r in rows if r['name'] in BASE_NAMES]
    _, states, _ = inspect_mappers(baseline, plan)
    require(set(states.values()) == {'AFTER'}, 'BASELINE_NOT_AFTER')
    require(all(fed.valid_uuid(r['id']) and r['parentId'] == PROVIDER for r in rows)
            and len({r['id'] for r in rows}) == len(rows), 'MAPPER_ID_OR_PARENT')
    report = fed.mapper_inventory([planned[n] for n in NAMES], rows)
    matched_ids = {mid for item in report['comparison'].values() for mid in item['observedIds']}
    require(all(r['name'] in BASE_NAMES or r['id'] in matched_ids for r in rows), 'UNEXPECTED_MAPPER')
    return report['plannedMappers']


def prepare(snapshot, post, plan, write=False):
    planned = {m['name']:m for m in plan}
    current = snapshot()
    states = classify(list(current.values()), plan)
    safe_rows = fed.mapper_inventory(plan, list(current.values()))['observedMappers']
    print(json.dumps({'providerId': PROVIDER, 'observedMapperCount': len(current),
                      'verifiedBaseline': 'AFTER', 'mapperStates': states, 'observedMappers':safe_rows}))
    require('REVIEW_REQUIRED' not in states.values(), 'MAPPER_CONFLICT')
    if not write:
        print('MAPPER_INVENTORY_PASS')
        return
    for name in NAMES:
        if states[name] == 'MATCH':
            continue
        require(snapshot() == current, 'PRE_CREATE_DRIFT')
        mid = str(uuid.uuid5(uuid.NAMESPACE_URL, PROVIDER+'/'+name))
        require(mid not in current, 'MAPPER_UUID_CONFLICT')
        body = {**planned[name], 'parentId':PROVIDER, 'id':mid}
        print('MAPPER_CREATE_ATTEMPT', name, flush=True)
        try:
            status = post(body)
        except (OSError, HTTPException, ValueError):
            raise Stop('MAPPER_CREATE_UNCONFIRMED_INSPECT_ONLY') from None
        require(status == 201, 'MAPPER_HTTP_'+str(status)+'_INSPECT_ONLY')
        observed = snapshot()
        require(set(observed) == set(current) | {mid} and all(observed[k] == v for k,v in current.items())
                and all(observed[mid].get(k) == v for k,v in body.items()), 'MAPPER_POSTCHECK_DRIFT')
        states = classify(list(observed.values()), plan)
        require(states[name] == 'MATCH' and 'REVIEW_REQUIRED' not in states.values(), 'MAPPER_POSTCHECK_CONFIG')
        current = observed
        print('MAPPER_VERIFIED', name, mid)
    require(snapshot() == current and all(s == 'MATCH' for s in states.values()), 'FINAL_MAPPER_DRIFT')
    print('FOUR_MAPPERS_VERIFIED')


def run(write=False):
    files, credentials = fed.check()
    plan = json.loads(files['private/federation-plan.json'])
    ldap = fed.guard.read_json('deploy/copy-dev/identity.contract.json')['ldap']
    status, discovery = fed.request('/realms/'+fed.guard.REALM+'/.well-known/openid-configuration')
    require(status == 200 and fed.verify_discovery(discovery), 'DISCOVERY_FAILED')
    token = fed.admin_token(credentials)

    def get(path):
        status, value = fed.request(fed.BASE+path, token=token)
        require(status == 200, 'IAM_READ_HTTP_'+str(status))
        return value

    realm_id = get('')['id']
    def snapshot():
        require(fed.provider_state(get, plan['provider'], realm_id) == PROVIDER, 'PROVIDER_DRIFT')
        require(groups.inventory(get) == GROUP_IDS, 'DIRECTORY_GROUP_UUID_DRIFT')
        verify_ldap(files, ldap)
        rows = get('/components?parent='+PROVIDER)
        for name in NAMES:
            same_name = get('/components?name='+name)
            require(all(r['parentId'] == PROVIDER for r in same_name), 'FOREIGN_MAPPER_PARENT')
            require({r['id'] for r in same_name} == {r['id'] for r in rows if r['name'] == name},
                    'CONCURRENT_MAPPER_INVENTORY')
        require(len({r['id'] for r in rows}) == len(rows), 'DUPLICATE_COMPONENT_ID')
        return {r['id']:r for r in rows}

    require(fed.provider_state(get, plan['provider'], realm_id) == PROVIDER, 'PROVIDER_DRIFT')
    realm = fed.verify_identities(json.loads(files['keycloak/realm.json']), get)
    require(realm['id'] == realm_id, 'REALM_DRIFT')
    fed.check_grants(get, fed.service_account_id(), realm)
    fed.verify_directory(files, plan['groupRoles'])
    print(json.dumps({'ldapPlanMatches': verify_ldap(files, ldap)}))

    def post(body):
        return fed.request(fed.BASE+'/components', body=json.dumps(body).encode(), token=token)[0]

    prepare(snapshot, post, plan['mappers'], write)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(allow_abbrev=False)
    parser.add_argument('--create-missing-mappers', action='store_true')
    try:
        run(parser.parse_args().create_missing_mappers)
    except Exception as error:
        print('BLOCKED', str(error) if isinstance(error, Stop) else type(error).__name__)
        raise SystemExit(1)

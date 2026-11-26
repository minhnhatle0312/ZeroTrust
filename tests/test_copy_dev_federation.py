import json
import contextlib
import io
from pathlib import Path
import sys
import unittest
import uuid
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import copy_dev_federation as fed
from copy_dev_prepare import documents


class FederationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.plan = json.loads(documents()['private/federation-plan.json'])

    def setUp(self):
        self.provider = self.plan['provider']
        self.parent = str(uuid.uuid4())
        self.rows = []
        self.get = Mock(side_effect=lambda _: list(self.rows))

        def create(row):
            self.rows.append(row)
            return 201

        self.post = Mock(side_effect=create)

    def stage(self, write=True):
        with contextlib.redirect_stdout(io.StringIO()):
            return fed.stage(self.get, self.post, self.provider, self.parent, write)

    def test_inspect_and_repeated_create(self):
        self.assertIsNone(self.stage(False))
        self.post.assert_not_called()
        first = self.stage()
        self.assertEqual(self.stage(), first)
        self.assertEqual(self.rows[0]['config']['enabled'], ['false'])
        self.assertEqual(self.post.call_count, 1)

    def test_existing_duplicate_foreign_or_active_stops(self):
        self.stage()
        row = self.rows[0]
        for rows in ([row, row], [{**row, 'parentId': 'wrong'}],
                     [{**row, 'config': {**row['config'], 'enabled': ['true']}}]):
            self.rows = rows
            with self.assertRaises(fed.guard.Stop):
                self.stage()
        self.assertEqual(self.post.call_count, 1)

    def test_timeout_or_missing_postcondition_no_retry(self):
        for result in (TimeoutError(), 409, 201):
            self.post = Mock(side_effect=[result])
            with self.assertRaises((TimeoutError, fed.guard.Stop)):
                self.stage()
            self.post.assert_called_once()

    def test_timeout_after_commit_then_inspect_without_recreating(self):
        def lost_response(body):
            self.rows.append(body)
            raise TimeoutError()
        self.post.side_effect = lost_response
        with self.assertRaisesRegex(fed.guard.Stop, 'CREATE_UNCONFIRMED'):
            self.stage()
        self.rows[0]['config'] = {**self.rows[0]['config'], 'bindCredential': ['**********']}
        self.assertEqual(self.stage(False), self.rows[0]['id'])
        self.post.assert_called_once()

    def test_disabled_stage_writes_only_provider_and_reads_default_mappers(self):
        files = documents()
        plan = json.loads(files['private/federation-plan.json'])
        base = '/admin/realms/company-iam-copy-dev'
        writes = []
        def api(path, *, token=None, body=None):
            if body is not None:
                self.assertEqual(path, base+'/components')
                component = json.loads(body)
                writes.append(component)
                return 201, None
            if path == '/realms/company-iam-copy-dev/.well-known/openid-configuration':
                return 200, {}
            if path == base:
                return 200, {'id': self.parent}
            if path == base+fed.STORAGE:
                return 200, writes.copy()
            if writes and path == base+'/components?parent='+writes[0]['id']:
                default = {**plan['mappers'][0], 'name': 'username', 'parentId': writes[0]['id']}
                return 200, [default]
            self.fail('Unexpected API path')
        with contextlib.ExitStack() as stack:
            for name, value in [('check', (files, {})), ('verify_directory', {}), ('verify_discovery', True),
                                ('admin_token', 'fixture'), ('verify_identities', {'id': self.parent}),
                                ('service_account_id', str(uuid.uuid4())), ('check_grants', None),
                                ('group_review', {'/directory': 'ABSENT'})]:
                stack.enter_context(patch.object(fed, name, return_value=value))
            stack.enter_context(patch.object(fed, 'request', side_effect=api))
            output = stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
            fed.run(write=True)
        self.assertEqual(len(writes), 1)
        self.assertEqual(writes[0], {**plan['provider'], 'parentId': self.parent, 'id': writes[0]['id']})
        config = writes[0]['config']
        for key, value in {'enabled':'false', 'editMode':'READ_ONLY', 'cachePolicy':'NO_CACHE',
                           'uuidLDAPAttribute':'entryUUID', 'connectionUrl':'ldaps://ldap:636',
                           'syncRegistrations':'false', 'fullSyncPeriod':'-1', 'changedSyncPeriod':'-1'}.items():
            self.assertEqual(config[key], [value])
        self.assertIn('"observedMapperCount": 1', output.getvalue())
        self.assertNotIn(config['bindCredential'][0], output.getvalue())

    def test_default_mapper_semantics_and_conflict(self):
        desired, *others = self.plan['mappers']
        default = {**desired, 'name': 'Keycloak default'}
        states = fed.mapper_review([desired, *others], [default])
        self.assertEqual(states[desired['name']], 'MATCH')
        self.assertEqual(states[others[0]['name']], 'MISSING')
        self.assertEqual(fed.mapper_review([desired], [default, desired])[desired['name']], 'REVIEW_REQUIRED')

    def test_stage_mappers_requires_neutral_root_and_is_repeatable(self):
        provider = self.stage()
        children = []
        def get(path):
            return self.rows if path == fed.STORAGE else children.copy()
        def create(body):
            children.append(body)
            return 201
        post = Mock(side_effect=create)
        def stage(root):
            with contextlib.redirect_stdout(io.StringIO()):
                fed.stage_mappers(get, post, self.provider, self.parent, provider, self.plan['mappers'],
                                  {'/directory': root})
        with self.assertRaisesRegex(fed.guard.Stop, 'NEUTRAL_GROUP_ROOT_REQUIRED'):
            stage('ABSENT')
        post.assert_not_called()
        stage('NO_ROLE')
        stage('NO_ROLE')
        self.assertEqual(post.call_count, 8)
        children.append({**children[0], 'providerId': 'hardcoded-ldap-role-mapper'})
        with self.assertRaisesRegex(fed.guard.Stop, 'UNEXPECTED_MAPPER'):
            stage('NO_ROLE')
        self.assertEqual(post.call_count, 8)

    def test_group_allowlist_rejects_admin_or_composite(self):
        with self.assertRaisesRegex(fed.guard.Stop, 'GROUP_ROLE_POLICY'):
            fed.group_review(Mock(), Mock(), {'employees': 'admin'})
        with self.assertRaisesRegex(fed.guard.Stop, 'GROUP_TARGET_ROLE_UNSAFE'):
            fed.group_review(Mock(return_value={'name': 'employee', 'composite': True, 'clientRole': False}),
                             Mock(return_value=(404, None)), self.plan['groupRoles'])

    def test_seven_defaults_review_then_only_four_missing_after_resolution(self):
        plan = self.plan['mappers']
        provider = self.stage()
        def child(template, name, **updates):
            return {**template, 'name': name, 'parentId': provider, 'id': str(uuid.uuid4()),
                    'config': {**template['config'], **updates}}
        children = [child(plan[0], 'username', **{'always.read.value.from.ldap':['false']}),
                    child(plan[1], 'email', **{'always.read.value.from.ldap':['false'], 'is.mandatory.in.ldap':['false']}),
                    child(plan[2], 'first name', **{'ldap.attribute':['cn']}), child(plan[3], 'last name')]
        for name, stamp in [('creation date','createTimestamp'), ('modify date','modifyTimestamp')]:
            children.append(child(plan[0], name, **{'user.model.attribute':[stamp], 'ldap.attribute':[stamp],
                                                     'is.mandatory.in.ldap':['false']}))
        children.append({**child(plan[0], 'Kerberos principal attribute mapper'),
                         'providerId':'kerberos-principal-attribute-mapper', 'config':{}})
        report = fed.mapper_inventory(plan, children)
        self.assertEqual(list(report['plannedMappers'].values()), ['REVIEW_REQUIRED']*3+['MATCH']+['MISSING']*4)
        self.assertEqual(report['comparison'][plan[2]['name']]['differences'], ['ldap.attribute'])
        self.assertEqual(sum(row['recognizedAuxiliary'] for row in report['observedMappers']), 3)
        def create(body):
            children.append(body)
            return 201
        post = Mock(side_effect=create)
        def stage():
            with contextlib.redirect_stdout(io.StringIO()):
                fed.stage_mappers(lambda path: self.rows if path == fed.STORAGE else children.copy(),
                                  post, self.provider, self.parent, provider, plan, {'/directory':'NO_ROLE'})
        with self.assertRaisesRegex(fed.guard.Stop, 'MAPPER_CONFLICT'):
            stage()
        post.assert_not_called()
        for index in range(3):
            children[index]['config'] = plan[index]['config'].copy()
        stage()
        stage()
        self.assertEqual([call.args[0]['name'] for call in post.call_args_list], [m['name'] for m in plan[4:]])

    def test_unknown_config_is_redacted_and_not_a_match(self):
        desired = self.plan['mappers'][0]
        observed = {**desired, 'name': 'fixture-private-value',
                    'config': {**desired['config'], 'ldap.attribute': ['fixture-private-value'],
                               'attribute.default.value': ['fixture-private-value']}}
        report = fed.mapper_inventory([desired], [observed])
        self.assertNotIn('fixture-private-value', json.dumps(report))
        self.assertEqual(report['comparison'][desired['name']]['differences'], ['ldap.attribute', 'EXTRA_CONFIG'])

    def test_realm_management_allowlist_checks_direct_and_effective_roles(self):
        manager = {'id': str(uuid.uuid4()), 'clientId': 'realm-management'}
        other = {'id': str(uuid.uuid4()), 'clientId': 'copy-dev-control'}
        def check(direct, effective):
            responses = [[], [{'name': 'offline_access'}], [manager], {'authorizationServicesEnabled': False},
                         direct, effective, [manager, other], [], []]
            return fed.check_grants(Mock(side_effect=responses), self.parent, {})

        check([], [])  # No grant remains valid before the operator applies the approved read role.
        view = {'name': 'view-users'}
        view_effective = [view, {'name': 'query-users'}, {'name': 'query-groups'}]
        check([view], view_effective)
        check([], view_effective)  # Effective roles may arrive through an inherited mapping.

        rejected = [
            ([{'name': 'view-users'}, {'name': 'manage-users'}],
             [{'name': 'view-users'}, {'name': 'manage-users'}]),
            ([{'name': 'manage-users'}], [{'name': 'manage-users'}]),
            ([{'name': 'realm-admin'}], [{'name': 'realm-admin'}]),
            ([view], [*view_effective, {'name': 'manage-users'}]),
            ([view, {'name': 'query-users'}], view_effective),
            ([{'name': 'query-users'}], [{'name': 'query-users'}]),
        ]
        for direct, effective in rejected:
            with self.subTest(direct=direct, effective=effective):
                with self.assertRaisesRegex(fed.guard.Stop, 'SERVICE_ACCOUNT_MANAGEMENT_ROLE'):
                    check(direct, effective)

    def test_failed_preflight_never_authenticates(self):
        with patch.object(fed, 'check', side_effect=fed.guard.Stop('BLOCKED')), patch.object(fed, 'request') as http:
            with self.assertRaises(fed.guard.Stop):
                fed.run(True)
            http.assert_not_called()

    def test_uuid_mismatch_fails_identity_check(self):
        files = documents()
        realm = json.loads(files['keycloak/realm.json'])
        user = realm['users'][0]
        responses = [realm, realm['roles']['realm']]
        for client in realm['clients']:
            responses.extend([[{'id': 'fixture'}], client])
        responses.append({**user, 'id': str(uuid.uuid4())})
        with self.assertRaisesRegex(fed.guard.Stop, 'POSTCHECK_USER'):
            fed.verify_identities(realm, Mock(side_effect=responses))

    def test_ldap_missing_extra_or_overlapping_membership(self):
        ldap = fed.guard.read_json('deploy/copy-dev/identity.contract.json')['ldap']
        mappings = self.plan['groupRoles']
        blocks = [f"dn: cn={g},{ldap['groupsDn']}\ncn: {g}\nmember: uid=ldap-{r}01,{ldap['usersDn']}"
                  for g, r in mappings.items()]
        text = '\n\n'.join(blocks)
        self.assertEqual(fed.ldap_group_counts(text, ldap, mappings), dict.fromkeys(mappings, 1))
        for invalid in (blocks[0], text.replace('ldap-manager01', 'ldap-employee01'),
                        text.replace('cn: auditors', 'cn: admins')):
            with self.assertRaises(fed.guard.Stop):
                fed.ldap_group_counts(invalid, ldap, mappings)

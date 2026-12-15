"""Readiness probes use generated LDIF and in-memory Keycloak responses only."""
import io
import json
from contextlib import ExitStack, redirect_stdout
from pathlib import Path
import ssl
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import copy_dev_federation_readiness as ready
from copy_dev_prepare import documents


class ReadinessTests(unittest.TestCase):
    def setUp(self):
        self.files = documents()
        self.users = json.loads(self.files['keycloak/realm.json'])['users']
        self.ldap = ready.fed.guard.read_json('deploy/copy-dev/identity.contract.json')['ldap']
        self.plan = json.loads(self.files['private/federation-plan.json'])
        blocks = self.files['ldap/bootstrap/bootstrap.ldif'].strip().split('\n\n')
        self.raw = '\n\n'.join('\n'.join(line for line in block.splitlines()
            if line.partition(':')[0].lower() in ready.FIELDS) for block in blocks
            if 'employeeType::' in block).encode()

    def test_ldap_lookup_includes_all_planned_attributes_over_verified_tls(self):
        with patch.object(ready.fed, 'docker', return_value=self.raw) as search:
            ready.check_people(self.files, self.ldap, self.users)
        args, password = search.call_args.args
        self.assertIn('LDAPTLS_REQCERT=demand', args)
        self.assertIn('(objectClass=inetOrgPerson)', args)
        self.assertIn('one', args)
        self.assertNotIn(password.decode().strip(), args)

    def test_username_email_collision(self):
        record = ready.parse_people(self.raw, ready.FIELDS)[0]
        for key in ('uid','mail'):
            with self.subTest(key=key), patch.object(ready.fed,'docker',return_value=self.raw):
                with self.assertRaisesRegex(ready.Stop, 'CONFLICT'):
                    ready.check_people(self.files, self.ldap, [{'username':record[key][0], 'email':'fixture'}])

    def test_failed_directory_reads_then_clean_reinspection(self):
        for failure in (ConnectionRefusedError(), ssl.SSLCertVerificationError(), PermissionError(), TimeoutError()):
            with self.subTest(failure=type(failure)), patch.object(ready.fed,'docker',
                    side_effect=[failure, self.raw]) as docker:
                with self.assertRaises(type(failure)):
                    ready.check_people(self.files, self.ldap, self.users)
                self.assertEqual(docker.call_count, 1)
                ready.check_people(self.files, self.ldap, self.users)

    def test_unplanned_federated_rows_or_service_accounts(self):
        for result in (b'7|1|1', b'6|0|2', b'5|0|1'):
            with self.subTest(result=result), patch.object(ready.fed, 'docker', return_value=result) as db:
                with self.assertRaises(ready.Stop):
                    ready.local_counts()
                self.assertIn('PGOPTIONS=-c default_transaction_read_only=on', db.call_args.args[0])

    def test_audit_health_failure_stops_before_admin_auth(self):
        with patch.object(ready.fed,'check',side_effect=ready.Stop('AUDIT_DB_HEALTH')), \
                patch.object(ready.fed,'admin_token') as auth:
            with self.assertRaisesRegex(ready.Stop, 'AUDIT_DB_HEALTH'):
                ready.inventory()
            auth.assert_not_called()

    def test_reject_inherited_roles_management_grants_and_extra_service_clients(self):
        from unittest.mock import Mock
        realm = json.loads(self.files['keycloak/realm.json'])
        realm['users'] = realm['users'][:1]
        client = {'id':realm['users'][0]['id']}
        baseline = [{'clientId':'copy-dev-control','serviceAccountsEnabled':True}]
        def check(roles, mgmt, clients):
            ready.check_roles(Mock(side_effect=[[client], [{'name':r} for r in roles], mgmt, clients]), realm)
        check(['admin'], [], baseline)
        for args in [(['admin','manager'],[],baseline), (['admin'],[{'name':'view-users'}],baseline),
                     (['admin'],[],baseline+[{'clientId':'other','serviceAccountsEnabled':True}])]:
            with self.subTest(args=args), self.assertRaises(ready.Stop):
                check(*args)

    def simulate(self, enabled=False, failure=None):
        seen = []
        fed = ready.fed
        parent = 'fixture-realm'
        provider = {**self.plan['provider'], 'id':ready.mm.PROVIDER, 'parentId':parent}
        provider['config']['enabled'] = ['true' if enabled else 'false']
        def request(path, *, token=None):
            seen.append(path)
            if path.endswith('openid-configuration'):
                return 200, {}
            if path.endswith('/certs'):
                return 200, {'keys':[dict(use='sig',alg='RS256',kty='RSA',n='fixture',e='AQAB')]}
            if path == fed.BASE:
                return 200, {'id':parent,'accessTokenLifespan':300}
            if path == fed.BASE+fed.STORAGE:
                if isinstance(failure, Exception):
                    raise failure
                return (failure, None) if failure else (200,[provider])
            if path.startswith(fed.BASE+'/authentication/required-actions/'):
                return 200, {'enabled':True}
            if path.endswith('clientId=employee-portal'):
                return 200, [{'id':'portal'}]
            if path.endswith('/clients/portal'):
                return 200, {}
            if path.endswith('?parent='+ready.mm.PROVIDER):
                return 200, [{}]*11
            for user in self.users:
                if path == fed.BASE+'/users/'+user['id']:
                    return 200, user
            self.fail('Unexpected request')
        with ExitStack() as stack:
            for obj, name, value in [(fed,'check',(self.files,{})),(fed,'verify_discovery',True),
                    (fed,'admin_token','fixture'),(ready,'local_counts',None),(fed,'verify_identities',None),
                    (fed,'check_grants',None),(ready,'check_roles',None),(fed,'service_account_id','fixture'),
                    (ready.mm.groups,'inventory',ready.mm.GROUP_IDS),
                    (ready.mm,'classify',dict.fromkeys(ready.mm.NAMES,'MATCH')),
                    (fed,'verify_directory',dict.fromkeys(('employees','managers','auditors'),1)),
                    (ready.mm,'verify_ldap',{'people':3,'groups':3}),(fed,'docker',self.raw)]:
                stack.enter_context(patch.object(obj,name,return_value=value))
            stack.enter_context(patch.object(fed,'request',side_effect=request))
            out = stack.enter_context(redirect_stdout(io.StringIO()))
            try:
                ready.inventory()
            finally:
                self.seen = seen
            return json.loads(out.getvalue())

    def test_disabled_inventory_pass_is_not_activation_approval(self):
        self.assertEqual(self.simulate()['activation'], 'NO-GO_PENDING_INTEGRATION')

    def test_enabled_fake_provider_blocks_before_lookup(self):
        with self.assertRaisesRegex(ready.Stop, 'PROVIDER_CONFIG_DRIFT'):
            self.simulate(enabled=True)
        self.assertFalse(any('/users/' in path for path in self.seen))

    def test_http_denial_failure_or_timeout_before_lookup(self):
        for failure in (403,500,TimeoutError()):
            with self.subTest(failure=failure), self.assertRaises((ready.Stop,TimeoutError)):
                self.simulate(failure=failure)
            self.assertFalse(any('/users/' in path for path in self.seen))

import contextlib
import io
import json
from pathlib import Path
import runpy
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import copy_dev_import_check as checks
import copy_dev_import_realm as provision
from copy_dev_health import ISSUER
from copy_dev_prepare import documents
from copy_dev_runtime import validate_documents


class ImportTests(unittest.TestCase):
    def setUp(self):
        self.files = documents()
        self.credentials = validate_documents(self.files)

    def run_mock(self, replies):
        with patch.object(provision, 'request', side_effect=replies) as api:
            self.api = api
            with contextlib.redirect_stdout(io.StringIO()):
                provision.create_realm(self.files, self.credentials)

    def test_no_create_without_authoritative_absence(self):
        for status in (200, 301, 401, 403, 500):
            with self.subTest(status=status), self.assertRaises(checks.guard.Stop):
                self.run_mock([(200, {'access_token': 'fixture'}), (status, None)])
            self.assertEqual(self.api.call_count, 2)

    def test_no_retry_if_create_outcome_uncertain(self):
        for failure in [(409, None), TimeoutError()]:
            with self.assertRaises((TimeoutError, checks.guard.Stop)):
                self.run_mock([(200, {'access_token': 'fixture'}), (404, None), failure])
            self.assertEqual(self.api.call_count, 3)
            args, kwargs = self.api.call_args
            self.assertEqual(args, ('/admin/realms',))
            self.assertEqual(kwargs['body'], self.files['keycloak/realm.json'].encode())

    def test_created_requires_postcheck(self):
        with self.assertRaisesRegex(checks.guard.Stop, 'POSTCHECK_REALM'):
            self.run_mock([(200, {'access_token': 'fixture'}), (404, None), (201, None),
                           (200, {'realm': 'other'})])
        self.assertEqual(self.api.call_count, 4)

    def test_complete_postcheck_and_missing_mapper(self):
        realm = json.loads(self.files['keycloak/realm.json'])
        for omit_mapper in (False, True):
            replies = [(200, {'access_token': 'fixture'}), (404, None), (201, None),
                       (200, realm), (200, realm['roles']['realm'])]
            for client in realm['clients']:
                returned = {**client, 'id': 'fixture-client-id'}
                if omit_mapper:
                    returned['protocolMappers'] = []
                replies.extend([(200, [{'id': 'fixture-id'}]), (200, returned)])
                if omit_mapper and client['clientId'] == 'employee-portal':
                    replies.extend([(200, [{'id': 'basic-scope', 'name': 'basic'}]), (200, [])])
            for user in realm['users']:
                replies.extend([(200, user), (200, [{'name': user['realmRoles'][0]}])])
            oidc = ISSUER + '/protocol/openid-connect/'
            replies.extend([(200, []), (200, {'issuer': ISSUER, 'code_challenge_methods_supported': ['S256'],
                            'authorization_endpoint': oidc+'auth', 'token_endpoint': oidc+'token',
                            'jwks_uri': oidc+'certs'})])
            if omit_mapper:
                with self.assertRaisesRegex(checks.guard.Stop, 'POSTCHECK_AUDIENCE'):
                    self.run_mock(replies)
            else:
                self.run_mock(replies)
                self.assertEqual(self.api.call_count, len(replies))

    def test_subject_mapper_is_verified_from_basic_scope_when_not_client_local(self):
        realm = json.loads(self.files['keycloak/realm.json'])
        expected = next(mapper for client in realm['clients'] if client['clientId'] == 'employee-portal'
                        for mapper in client['protocolMappers'] if mapper['name'] == 'subject')
        client = {'id': 'fixture-client', 'protocolMappers': [
            mapper for mapper in next(c for c in realm['clients'] if c['clientId'] == 'employee-portal')
            ['protocolMappers'] if mapper['name'] != 'subject']}
        get = Mock(side_effect=[
            [{'id': 'fixture-scope', 'name': 'basic'}],
            [{'name': 'subject', 'protocolMapper': 'oidc-sub-mapper',
              'config': {'access.token.claim': 'true'}}],
        ])
        provision.verify_client_mappers({'protocolMappers': [expected]}, client, get)
        self.assertEqual(get.call_args_list[0].args[0], '/clients/fixture-client/default-client-scopes')

    def test_subject_mapper_scope_must_expose_access_token_subject(self):
        realm = json.loads(self.files['keycloak/realm.json'])
        expected = next(mapper for client in realm['clients'] if client['clientId'] == 'employee-portal'
                        for mapper in client['protocolMappers'] if mapper['name'] == 'subject')
        client = {'id': 'fixture-client', 'protocolMappers': []}
        get = Mock(side_effect=[
            [{'id': 'fixture-scope', 'name': 'basic'}],
            [{'name': 'subject', 'protocolMapper': 'oidc-sub-mapper',
              'config': {'access.token.claim': 'false'}}],
        ])
        with self.assertRaisesRegex(checks.guard.Stop, 'POSTCHECK_AUDIENCE'):
            provision.verify_client_mappers({'protocolMappers': [expected]}, client, get)

    def test_active_admin_requires_completed_actions_and_otp_credential(self):
        expected = json.loads(self.files['keycloak/realm.json'])['users'][0]
        active = {**expected, 'enabled': True, 'requiredActions': []}
        provision.verify_user_state(expected, active, Mock(return_value=[{'type': 'otp'}]))
        pending_password_change = {**active, 'requiredActions': ['UPDATE_PASSWORD']}
        provision.verify_user_state(expected, pending_password_change, Mock(return_value=[{'type': 'otp'}]))
        with self.assertRaisesRegex(checks.guard.Stop, 'POSTCHECK_USER'):
            provision.verify_user_state(
                {**expected, 'enabled': True, 'requiredActions': []},
                {**active, 'requiredActions': ['CONFIGURE_TOTP']},
                Mock(return_value=[{'type': 'otp'}]))
        with self.assertRaisesRegex(checks.guard.Stop, 'POSTCHECK_USER'):
            provision.verify_user_state(expected, active, Mock(return_value=[{'type': 'password'}]))

    def test_foreign_realm_never_authenticates(self):
        realm = json.loads(self.files['keycloak/realm.json'])
        realm['realm'] = 'master'
        self.files['keycloak/realm.json'] = json.dumps(realm)
        with self.assertRaises(checks.guard.Stop):
            self.run_mock([])
        self.api.assert_not_called()

    def test_wrong_engine_never_inspects_containers(self):
        with patch.object(checks.guard, 'read_command', return_value='"tcp://other"'), patch.object(checks, 'docker') as docker:
            with self.assertRaisesRegex(checks.guard.Stop, 'WRONG_ENGINE'):
                checks.inspect_stack({}, {}, 'fixture')
            docker.assert_not_called()

    def test_incomplete_create_flag_rejected_before_preflight(self):
        with patch.object(sys, 'argv', ['import', '--create']), patch.object(checks, 'check') as preflight:
            with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as stopped:
                runpy.run_path(provision.__file__, run_name='__main__')
            self.assertEqual(stopped.exception.code, 2)
            preflight.assert_not_called()

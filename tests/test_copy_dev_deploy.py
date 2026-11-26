import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
import copy_dev_prepare as prepare
import copy_dev_health as health


class DeployTests(unittest.TestCase):
    def test_documents_isolated_and_not_activated(self):
        files = prepare.documents()
        model = json.loads(files['compose.json'])
        self.assertEqual(model['name'], 'zt-copy-dev')
        self.assertEqual(model['services']['keycloak']['command'], ['start-dev', '--import-realm'])
        for service in model['services'].values():
            self.assertNotIn('container_name', service)
            for volume in service.get('volumes', []):
                if volume['type'] == 'bind':
                    self.assertTrue(Path(volume['source']).is_relative_to(ROOT/'.local/copy-dev'))
                    self.assertTrue(volume['read_only'])
                    self.assertFalse(volume['bind']['create_host_path'])
        self.assertNotIn('backend/staff.json', files)
        realm = json.loads(files['keycloak/realm.json'])
        self.assertEqual(realm['realm'], 'company-iam-copy-dev')
        self.assertTrue(all(not user['enabled'] for user in realm['users']))
        control = next(c for c in realm['clients'] if c['clientId'] == 'copy-dev-control')
        self.assertFalse(control['directAccessGrantsEnabled'])
        self.assertFalse(control['publicClient'])
        employee = next(c for c in realm['clients'] if c['clientId'] == 'employee-portal')
        self.assertIn('http://localhost:15175/', employee['redirectUris'])
        self.assertIn('http://localhost:15175', employee['webOrigins'])
        self.assertEqual(employee['redirectUris'], ['http://localhost:15175/'])
        self.assertEqual(employee['webOrigins'], ['http://localhost:15175'])
        self.assertEqual([c['clientId'] for c in realm['clients'] if c.get('publicClient')], ['employee-portal'])
        self.assertIn('web-unified/.env', files)
        self.assertNotIn('web-a/.env', files)
        self.assertNotIn('web-b/.env', files)
        self.assertIn('UNIFIED_FRONTEND_ORIGIN=http://localhost:15175', files['backend.env'])
        federation = json.loads(files['private/federation-plan.json'])
        self.assertEqual(federation['provider']['config']['connectionUrl'], ['ldaps://ldap:636'])
        self.assertEqual(federation['provider']['config']['enabled'], ['false'])
        self.assertEqual(len(federation['mappers']), 8)
        self.assertFalse(federation['automaticApply'])

    def test_fresh_credentials_and_deployment_ids(self):
        one, two = prepare.documents(), prepare.documents()
        self.assertNotEqual(one['compose.env'], two['compose.env'])
        self.assertNotEqual(json.loads(one['manifest.json'])['deploymentId'], json.loads(two['manifest.json'])['deploymentId'])
        self.assertIn('DIRECTORY_SYNC_ENABLED=false', one['backend.env'])

    def test_preflight_failure_prevents_all_writes(self):
        with patch.object(prepare, 'preflight', side_effect=prepare.guard.Stop('ENGINE_PIPE_MISSING')), patch.object(Path, 'mkdir') as mkdir:
            with self.assertRaises(prepare.guard.Stop):
                prepare.prepare()
            mkdir.assert_not_called()

    def test_health_identity_rejects_old_realm_and_foreign_endpoints(self):
        good = {'issuer': health.ISSUER, 'code_challenge_methods_supported': ['S256'],
                'authorization_endpoint': health.ISSUER+'/protocol/openid-connect/auth',
                'token_endpoint': health.ISSUER+'/protocol/openid-connect/token',
                'jwks_uri': health.ISSUER+'/protocol/openid-connect/certs'}
        self.assertTrue(health.verify_discovery(good))
        for key in ['issuer', 'authorization_endpoint', 'token_endpoint', 'jwks_uri']:
            self.assertFalse(health.verify_discovery({**good, key: 'http://localhost:8080/realms/company-iam'}))
        self.assertFalse(health.verify_discovery({**good, 'code_challenge_methods_supported': ['plain']}))

    def test_no_redirect_or_arbitrary_health_endpoint(self):
        self.assertIsNone(health.NoRedirect().redirect_request(None, None, 302, '', {}, 'http://localhost:8080'))
        with self.assertRaises(prepare.guard.Stop):
            health.probe('http://localhost:8080')


if __name__ == '__main__':
    unittest.main()

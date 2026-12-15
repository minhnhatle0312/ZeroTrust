import base64
import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('copy_fixture', ROOT / 'scripts/copy_dev_fixture.py')
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)


class FixtureTests(unittest.TestCase):
    def test_new_ids_each_run_with_consistent_proposed_links(self):
        one, two = fixture.build_bundle(), fixture.build_bundle()
        ids = {u['id'] for u in one['realm']['users']}
        self.assertEqual(ids, {u['id'] for u in one['proposed_staff']})
        self.assertFalse(ids & {u['id'] for u in two['realm']['users']})
        self.assertEqual(len(ids), 6)

    def test_no_account_is_activated_or_given_password(self):
        value = fixture.build_bundle()
        for user in value['realm']['users']:
            self.assertFalse(user['enabled'])
            self.assertNotIn('credentials', user)
            self.assertIn('CONFIGURE_TOTP', user['requiredActions'])
        self.assertFalse(value['readiness']['ready'])

    def test_oidc_clients_cannot_use_password_or_implicit_grant(self):
        for client in fixture.build_bundle()['realm']['clients']:
            self.assertFalse(client['directAccessGrantsEnabled'])
            self.assertFalse(client['implicitFlowEnabled'])
            self.assertEqual(client['attributes']['pkce.code.challenge.method'], 'S256')
            self.assertTrue(all('*' not in uri for uri in client['redirectUris']))

    def test_ldif_injection_is_encoded_as_one_value(self):
        payload = 'Fake\ndn: uid=other,dc=example'
        line = fixture.ldap_line('cn', payload)
        self.assertEqual(len(line.splitlines()), 1)
        self.assertEqual(base64.b64decode(line.split(':: ')[1]).decode(), payload)

    def test_credentials_not_embedded_in_ldif_or_config(self):
        value = fixture.build_bundle()
        for credential in value['private_credentials'].values():
            self.assertNotIn(credential, value['bootstrap_ldif'])
            self.assertNotIn(credential, value['slapd_conf'])
        self.assertNotIn('@ADMIN_HASH@', value['slapd_conf'])

    def test_weak_credentials_rejected(self):
        with self.assertRaises(ValueError):
            fixture.password_hash('short')


if __name__ == '__main__':
    unittest.main()

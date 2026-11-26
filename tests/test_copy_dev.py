"""Offline regression for isolation. No Docker, network, operational env or DB."""
import copy
import importlib.util
import os
from pathlib import Path
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('copy_dev', ROOT / 'scripts/copy_dev.py')
config = importlib.util.module_from_spec(spec)
spec.loader.exec_module(config)


class IsolationTests(unittest.TestCase):
    def setUp(self):
        self.source = config.read_json('docker-compose.copy-dev.yml')

    def test_reviewed_templates_and_compose(self):
        config.validate_templates()
        config.validate_source(self.source)

    def test_dangerous_resources_are_rejected(self):
        changes = [
            lambda d: d.update(name='other-project'),
            lambda d: d['volumes']['iam_pg'].update(external=True),
            lambda d: d['services']['keycloak'].update(container_name='iam-keycloak'),
            lambda d: d['services']['ldap'].update(network_mode='host'),
            lambda d: d['services']['ldap']['volumes'][0].update(source='../outside'),
            lambda d: d['services']['ldap']['volumes'][0]['bind'].update(create_host_path=True),
            lambda d: d['services']['keycloak']['ports'][0].update(published='8080'),
            lambda d: d['services']['keycloak']['ports'][0].update(host_ip='0.0.0.0'),
            lambda d: d['services']['keycloak']['environment'].update(KC_HOSTNAME='http://localhost:8080'),
            lambda d: d['services']['postgres'].update(env_file=['.env']),
        ]
        for index, change in enumerate(changes):
            with self.subTest(index=index):
                value = copy.deepcopy(self.source)
                change(value)
                with self.assertRaises(config.Stop):
                    config.validate_source(value)

    def test_inherited_overrides_never_reach_child(self):
        variables = {'COMPOSE_FILE': 'unsafe', 'DOCKER_HOST': 'unsafe',
                     'VITE_API_URL': 'unsafe', 'KEYCLOAK_ISSUER': 'unsafe',
                     'ATTENDANCE_DB': 'unsafe', 'STAFF_FILE': 'unsafe',
                     'NODE_OPTIONS': 'unsafe', 'PYTHONPATH': 'unsafe'}
        with patch.dict(os.environ, variables, clear=True):
            self.assertEqual(config.child_env(), {})
            self.assertTrue(all(config.INHERITED.match(k) for k in variables))

    def test_ipv6_listener_conflict_is_detected(self):
        with patch.object(config, 'read_command', return_value=' TCP [::]:18080 [::]:0 LISTENING 123\n'):
            self.assertEqual(config.port_check()['occupied_ports'], [18080])

    def test_unreadable_ports_are_not_success(self):
        with patch.object(config, 'read_command', return_value=''):
            with self.assertRaises(config.Stop):
                config.port_check()

    def test_existing_project_label_blocks_reuse(self):
        values = {'context': '"npipe:////./pipe/dockerDesktopLinuxEngine"', 'engine': '"test"',
                  'containers': '', 'volumes': '', 'networks': '',
                  'project-containers': '"unexpected-name"', 'project-volumes': '', 'project-networks': ''}
        with patch.object(config, 'read_command', side_effect=values.__getitem__):
            self.assertEqual(config.metadata_check()['status'], 'BLOCKED')

    def test_outside_paths_are_rejected(self):
        with self.assertRaises(config.Stop):
            config.checked_path('../outside')


if __name__ == '__main__':
    unittest.main()

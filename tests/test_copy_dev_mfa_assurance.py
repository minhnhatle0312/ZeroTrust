import json
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import copy_dev as guard
import copy_dev_mfa_assurance as mfa


class CopyDevMfaAssuranceTests(unittest.TestCase):
    def client(self):
        return {
            'id': 'portal-id',
            'clientId': mfa.CLIENT_ID,
            'enabled': True,
            'standardFlowEnabled': True,
            'attributes': {
                'minimum.acr.value': '2',
                'default.acr.values': '2',
                'acr.loa.map': json.dumps({'2': 2}),
            },
            'authenticationFlowBindingOverrides': {'clients': 'client-flow'},
        }

    def test_client_contract_requires_acr_and_access_token_amr(self):
        amr = [{'protocolMapper': 'oidc-amr-mapper',
                'config': {'access.token.claim': 'true'}}]
        mfa.verify_client_contract(self.client(), amr)
        for update in (
                {'attributes': {'minimum.acr.value': '1'}},
                {'enabled': False},
                {'standardFlowEnabled': False}):
            with self.subTest(update=update), self.assertRaises(guard.Stop):
                mfa.verify_client_contract({**self.client(), **update}, amr)
        with self.assertRaisesRegex(guard.Stop, 'EMPLOYEE_PORTAL_AMR_POLICY'):
            mfa.verify_client_contract(self.client(), [])

    def test_binding_changes_only_browser_override(self):
        original = self.client()
        updated = mfa.with_browser_binding(original, 'flow-id')
        self.assertEqual(updated['authenticationFlowBindingOverrides'],
                         {'clients': 'client-flow', 'browser': 'flow-id'})
        self.assertEqual(original['authenticationFlowBindingOverrides'], {'clients': 'client-flow'})
        restored = mfa.with_browser_binding(updated, None)
        self.assertEqual(restored['authenticationFlowBindingOverrides'], {'clients': 'client-flow'})

    def test_bind_updates_only_employee_portal_browser_override(self):
        state = self.client()
        writes = []

        def api(path, method='GET', value=None):
            if path == '/clients/portal-id' and method == 'GET':
                return state.copy()
            if path == '/clients/portal-id' and method == 'PUT':
                writes.append(value)
                state.update(value)
                return None
            raise AssertionError((path, method))

        mfa.bind_employee_portal(api, state, 'flow-id', None)
        self.assertEqual(len(writes), 1)
        self.assertEqual(writes[0]['authenticationFlowBindingOverrides'],
                         {'clients': 'client-flow', 'browser': 'flow-id'})
        self.assertEqual(state['attributes'], self.client()['attributes'])

    def test_bind_refuses_a_browser_override_changed_by_another_actor(self):
        state = self.client()
        state['authenticationFlowBindingOverrides']['browser'] = 'another-flow'
        api = Mock(return_value=state)
        with self.assertRaisesRegex(guard.Stop, 'CLIENT_BINDING_CHANGED'):
            mfa.bind_employee_portal(api, state, 'target-flow', None)
        self.assertEqual(api.call_count, 1)

    def test_parent_flow_lookup_selects_nearest_subflow(self):
        executions = [
            {'id': 'forms', 'level': 0, 'authenticationFlow': True, 'flowId': 'forms-id'},
            {'id': 'password', 'level': 1, 'providerId': 'auth-username-password-form'},
            {'id': 'conditional', 'level': 1, 'authenticationFlow': True, 'flowId': '2fa-id'},
            {'id': 'otp', 'level': 2, 'providerId': 'auth-otp-form'},
        ]
        api = Mock(side_effect=lambda path, *_: {
            '/authentication/flows/forms-id': {'id': 'forms-id', 'alias': 'forms'},
            '/authentication/flows/2fa-id': {'id': '2fa-id', 'alias': 'conditional-2fa'},
        }[path])
        self.assertEqual(mfa.parent_flow_alias(api, executions, executions[1]), 'forms')
        self.assertEqual(mfa.parent_flow_alias(api, executions, executions[3]), 'conditional-2fa')

    def test_flow_structure_requires_otp_in_conditional_2fa_subflow(self):
        executions = [
            {'id': 'forms', 'level': 0, 'authenticationFlow': True, 'flowId': 'forms-id'},
            {'id': 'password', 'level': 1, 'providerId': 'auth-username-password-form',
             'requirement': 'REQUIRED'},
            {'id': 'conditional', 'level': 1, 'authenticationFlow': True, 'flowId': '2fa-id'},
            {'id': 'otp', 'level': 2, 'providerId': 'auth-otp-form', 'requirement': 'ALTERNATIVE'},
        ]
        def api(path, *_):
            if path.endswith('/conditional-2fa/executions'):
                return [{'providerId': 'conditional-user-configured'},
                        {'providerId': 'conditional-credential'}]
            if path == '/authentication/flows/forms-id':
                return {'id': 'forms-id', 'alias': 'forms'}
            if path == '/authentication/flows/2fa-id':
                return {'id': '2fa-id', 'alias': 'conditional-2fa'}
            if path.endswith('/copy-dev-employee-portal-loa2/executions'):
                return executions
            raise AssertionError(path)
        with self.assertRaisesRegex(guard.Stop, 'FLOW_2FA_STRUCTURE'):
            mfa.find_primary_executions(api)

    def test_config_mismatch_blocks_overwrite(self):
        execution = {'authenticationConfig': 'config-id'}
        api = Mock(return_value={'id': 'config-id', 'alias': mfa.OTP_ALIAS,
                                 'config': {'default.reference.value': 'unexpected'}})
        with self.assertRaisesRegex(guard.Stop, 'AUTHENTICATOR_CONFIG_MISMATCH'):
            mfa.verify_authenticator_config(api, execution, mfa.OTP_ALIAS, mfa.OTP_CONFIG)

    def test_keycloak_reference_value_mask_is_accepted_but_not_loa_mask(self):
        masked = {key: mfa.MASKED_CONFIG_VALUE for key in mfa.PASSWORD_CONFIG}
        api = Mock(return_value={'id': 'config-id', 'alias': mfa.PASSWORD_ALIAS, 'config': masked})
        self.assertTrue(mfa.verify_authenticator_config(
            api, {'authenticationConfig': 'config-id'}, mfa.PASSWORD_ALIAS, mfa.PASSWORD_CONFIG))
        api.return_value = {'id': 'config-id', 'alias': mfa.LOA_ALIAS,
                            'config': {key: mfa.MASKED_CONFIG_VALUE for key in mfa.LOA_CONFIG}}
        with self.assertRaisesRegex(guard.Stop, 'AUTHENTICATOR_CONFIG_MISMATCH'):
            mfa.verify_authenticator_config(
                api, {'authenticationConfig': 'config-id'}, mfa.LOA_ALIAS, mfa.LOA_CONFIG)


if __name__ == '__main__':
    unittest.main()

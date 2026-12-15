import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
from copy_dev_prepare import documents
from copy_dev_missing_mappers import PROVIDER


class FederationProposalTests(unittest.TestCase):
    def test_candidate_is_offline_and_separate_from_disabled_bootstrap(self):
        proposal = json.loads((ROOT/'deploy/copy-dev/federation-enforcement.proposal.json').read_text())
        files = documents()
        plan = json.loads(files['private/federation-plan.json'])
        self.assertEqual(proposal['stage'], 'offline-review-only')
        self.assertEqual(proposal['realm'], plan['realm'])
        self.assertEqual(proposal['providerId'], PROVIDER)
        self.assertIs(proposal['providerEnabledDuringPreparation'], False)
        self.assertIs(proposal['automaticallyAssignRoles'], False)
        self.assertIs(proposal['automaticSync'], False)
        self.assertEqual(plan['provider']['config']['enabled'], ['false'])
        self.assertEqual(plan['provider']['config']['customUserSearchFilter'], ['(uid=ldap-*)'])
        self.assertEqual(proposal['candidateUserSearchFilter'],
                         '(&(uid=ldap-*)(employeeType=active)(!(employeeType=disabled)))')
        self.assertEqual(proposal['federatedAccountGate']['requireSingleValues'],
                         {'employeeType':'active','businessCategory':'true'})
        self.assertEqual(proposal['groupRoot'], '/directory')
        self.assertEqual(proposal['browserFlow']['accessTokenAmrMapper'], 'oidc-amr-mapper')

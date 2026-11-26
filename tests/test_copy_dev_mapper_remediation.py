import base64
from contextlib import redirect_stdout
from copy import deepcopy
import io
import json
from pathlib import Path
import sys
import unittest
import uuid
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import copy_dev_mapper_remediation as fix
from copy_dev_prepare import documents


class MapperRemediationTests(unittest.TestCase):
    def setUp(self):
        self.plan = json.loads(documents()['private/federation-plan.json'])['mappers']
        self.rows = []
        for index, (mid, (name, _, old)) in enumerate(fix.TARGETS.items()):
            self.rows.append({**self.plan[index], 'id':mid, 'parentId':fix.PROVIDER, 'name':name,
                              'config':{**self.plan[index]['config'], **old}})
        last = {**self.plan[3], 'name':'last name', 'id':str(uuid.uuid4()), 'parentId':fix.PROVIDER}
        self.rows.append(last)
        for name, stamp in [('creation date','createTimestamp'), ('modify date','modifyTimestamp')]:
            self.rows.append({**last, 'id':str(uuid.uuid4()), 'name':name, 'config':{
                **last['config'], 'ldap.attribute':[stamp], 'user.model.attribute':[stamp], fix.MANDATORY:['false']}})
        self.rows.append({**last, 'id':str(uuid.uuid4()), 'name':'Kerberos principal attribute mapper',
                          'providerId':'kerberos-principal-attribute-mapper','config':{}})
        self.put = Mock(side_effect=self.merge)
        self.person = {k:[v] for k,v in [('uid','ldap-a'), ('mail','a@example.invalid'),
                        ('givenname','A'), ('sn','Family'), ('cn','A Family')]}

    def merge(self, mid, body):
        row = next(r for r in self.rows if r['id'] == mid)
        metadata = {key: row[key] for key in ('id', 'name', 'providerId', 'providerType', 'parentId')}
        if 'subType' in row:
            metadata['subType'] = row['subType']
        self.assertEqual({key:value for key,value in body.items() if key != 'config'}, metadata)
        self.assertEqual(body['providerType'], 'org.keycloak.storage.ldap.mappers.LDAPStorageMapper')
        self.assertEqual(set(body['config']), set(fix.TARGETS[mid][2]))
        row['config'].update(body['config'])
        return 204

    def execute(self, apply=True):
        with redirect_stdout(io.StringIO()):
            fix.remediate(lambda: deepcopy(self.rows), self.put, self.plan, apply)

    def test_exact_changes_and_read_only_after(self):
        self.rows[0]['subType'] = 'fixture-subtype'
        protected = deepcopy(self.rows[3:])
        self.execute(False)
        self.put.assert_not_called()
        self.execute()
        self.assertEqual([call.args[0] for call in self.put.call_args_list], list(fix.TARGETS))
        self.assertEqual(self.rows[3:], protected)
        self.execute(False)
        with self.assertRaises(fix.guard.Stop):
            self.execute()
        self.assertEqual(self.put.call_count, 3)

    def test_drift_on_third_blocks_first(self):
        self.rows[2]['config']['read.only'] = ['false']
        with self.assertRaises(fix.guard.Stop):
            self.execute()
        self.put.assert_not_called()

    def test_invalid_component_metadata_blocks_all_writes(self):
        original = deepcopy(self.rows[2])
        for field, value in [('providerType', None), ('providerType', 'wrong-type'),
                             ('parentId', str(uuid.uuid4())), ('providerId', 'group-ldap-mapper'),
                             ('name', 'email'), ('id', str(uuid.uuid4()))]:
            with self.subTest(field=field, value=value):
                self.rows[2] = {**original, field:value}
                with self.assertRaises(fix.guard.Stop):
                    self.execute()
        self.rows[2] = original
        del self.rows[2]['providerType']
        with self.assertRaisesRegex(fix.guard.Stop, 'MAPPER_INVENTORY_DRIFT'):
            self.execute()
        self.put.assert_not_called()

    def test_timeout_after_commit_no_retry(self):
        def lost(mid, body):
            self.merge(mid, body)
            raise TimeoutError()
        self.put.side_effect = lost
        with self.assertRaisesRegex(fix.guard.Stop, 'UNCONFIRMED'):
            self.execute()
        with self.assertRaisesRegex(fix.guard.Stop, 'PARTIAL'):
            self.execute()
        self.put.assert_called_once()

    def test_204_without_effect_stops(self):
        self.put.side_effect = None
        self.put.return_value = 204
        with self.assertRaisesRegex(fix.guard.Stop, 'POSTCHECK'):
            self.execute()
        self.put.assert_called_once()

    def test_concurrent_change_stops_before_second_write(self):
        reads = 0
        def snapshot():
            nonlocal reads
            reads += 1
            if reads == 4:
                self.rows[1]['config']['ldap.attribute'] = ['other']
            return deepcopy(self.rows)
        with redirect_stdout(io.StringIO()), self.assertRaisesRegex(fix.guard.Stop, 'PRE_WRITE_DRIFT'):
            fix.remediate(snapshot, self.put, self.plan, True)
        self.put.assert_called_once()

    def test_http_failure_does_not_continue(self):
        self.put.side_effect = None
        for status in (403, 500):
            with self.subTest(status=status):
                self.put.reset_mock()
                self.put.return_value = status
                with self.assertRaisesRegex(fix.guard.Stop, 'UPDATE_HTTP_'+str(status)):
                    self.execute()
                self.put.assert_called_once()

    def test_ldif_unicode_and_difference(self):
        value = base64.b64encode('Đào'.encode())
        raw = b'dn: uid=ldap-a,ou=people\nuid: ldap-a\nmail: a@example.invalid\ngivenName:: '+value+b'\nsn: A\ncn: B\n'
        report = fix.people_report(fix.parse_people(raw), [])
        self.assertTrue(report['pass'])
        self.assertEqual(report['firstNameWouldChange'], 1)
        self.assertNotIn('example.invalid', json.dumps(report))

    def test_missing_multivalued_or_duplicate(self):
        for key in self.person:
            for values in ([], [' '], ['x', 'y']):
                with self.subTest(key=key, values=values):
                    report = fix.people_report([{**self.person, key:values}], [])
                    self.assertFalse(report['pass'])
                    self.assertEqual(report['missingOrMultivalued'][key], 1)
        other = {**self.person, 'uid':['LDAP-A'], 'mail':['A@EXAMPLE.INVALID']}
        self.assertEqual(fix.people_report([self.person, other], [])['duplicateValues'], {'uid':1,'mail':1})

    def test_local_collision(self):
        for user in [{'username':'LDAP-A','email':'other'}, {'username':'other','email':'A@example.invalid'}]:
            self.assertFalse(fix.people_report([self.person], [user])['pass'])

    def test_failed_stack_check_never_authenticates(self):
        with patch.object(fix.fed, 'check', side_effect=fix.guard.Stop('BLOCKED')), patch.object(fix.fed,'request') as http:
            with self.assertRaises(fix.guard.Stop):
                fix.run(True)
            http.assert_not_called()

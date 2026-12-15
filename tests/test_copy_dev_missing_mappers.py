import io
import json
from contextlib import redirect_stdout
from copy import deepcopy
from pathlib import Path
import sys
import unittest
import uuid
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import copy_dev_missing_mappers as mm
from copy_dev_mapper_remediation import TARGETS
from copy_dev_prepare import documents


class MissingTests(unittest.TestCase):
    def setUp(self):
        self.files = documents()
        self.plan = json.loads(self.files['private/federation-plan.json'])['mappers']
        self.rows = {}
        for index, m in enumerate(self.plan[:4]):
            mid = list(TARGETS)[index] if index < 3 else str(uuid.uuid4())
            name = TARGETS[mid][0] if index < 3 else 'last name'
            self.rows[mid] = {**m,'id':mid,'parentId':mm.PROVIDER,'name':name}
        for name, field in [('creation date','createTimestamp'), ('modify date','modifyTimestamp'),
                            ('Kerberos principal attribute mapper', None)]:
            mid = str(uuid.uuid4())
            row = {**self.plan[0], 'id':mid,'parentId':mm.PROVIDER,'name':name}
            if field:
                row['config'] = {**row['config'], 'user.model.attribute':[field], 'ldap.attribute':[field],
                                 'is.mandatory.in.ldap':['false']}
            else:
                row.update(config={}, providerId='kerberos-principal-attribute-mapper')
            self.rows[mid] = row
        self.post = Mock(side_effect=self.create)

    def create(self, body):
        self.assertIn(body['name'], mm.NAMES)
        self.assertNotIn(body['id'], self.rows)
        self.rows[body['id']] = deepcopy(body)
        return 201

    def prepare(self, write=True, snapshot=None):
        with redirect_stdout(io.StringIO()):
            mm.prepare(snapshot or (lambda: deepcopy(self.rows)), self.post, self.plan, write)

    def test_missing_then_matching_and_repeat(self):
        before = deepcopy(self.rows)
        self.prepare(False)
        self.post.assert_not_called()
        self.prepare()
        self.prepare()
        self.assertEqual(self.post.call_count, 4)
        self.assertEqual({k:self.rows[k] for k in before}, before)

    def test_mismatch_duplicate_parent_or_type(self):
        original = deepcopy(self.rows)
        for field, value in [('parentId', str(uuid.uuid4())), ('providerId','other'),
                             ('providerType','other'), ('config',{})]:
            with self.subTest(field=field):
                self.rows = deepcopy(original)
                mid = str(uuid.uuid4())
                self.rows[mid] = {**self.plan[4], 'id':mid, 'parentId':mm.PROVIDER, field:value}
                with self.assertRaises(mm.Stop):
                    self.prepare()
                self.post.assert_not_called()
        self.rows = original
        for _ in range(2):
            mid = str(uuid.uuid4())
            self.rows[mid] = {**self.plan[4], 'id':mid,'parentId':mm.PROVIDER}
        with self.assertRaisesRegex(mm.Stop, 'CONFLICT'):
            self.prepare()
        self.post.assert_not_called()

    def test_http_errors(self):
        for status in (403,409,500):
            self.post = Mock(return_value=status)
            with self.assertRaisesRegex(mm.Stop, str(status)):
                self.prepare()
            self.post.assert_called_once()

    def test_partial_timeout_and_reinspect(self):
        for committed in (False, True):
            with self.subTest(committed=committed):
                initial = deepcopy(self.rows)
                def interrupt(body):
                    if body['name'] == mm.NAMES[1]:
                        if committed:
                            self.create(body)
                        raise TimeoutError()
                    return self.create(body)
                self.post = Mock(side_effect=interrupt)
                with self.assertRaisesRegex(mm.Stop,'UNCONFIRMED'):
                    self.prepare()
                self.prepare(False)
                self.assertEqual(self.post.call_count, 2)
                self.post = Mock(side_effect=self.create)
                self.prepare()
                self.assertEqual(self.post.call_count, 2 if committed else 3)
                self.rows = initial

    def test_201_bad_postcheck(self):
        self.post = Mock(return_value=201)
        with self.assertRaisesRegex(mm.Stop, 'POSTCHECK'):
            self.prepare()
        self.post.assert_called_once()

    def test_concurrent_change_before_write(self):
        before = deepcopy(self.rows)
        after = deepcopy(before)
        after.pop(next(iter(after)))
        with self.assertRaisesRegex(mm.Stop, 'PRE_CREATE_DRIFT'):
            self.prepare(snapshot=Mock(side_effect=[before, after]))
        self.post.assert_not_called()

    def test_postcheck_detects_unexpected_existing_change(self):
        def changed(body):
            self.create(body)
            self.rows[next(iter(TARGETS))]['name'] = 'wrong'
            return 201
        self.post.side_effect = changed
        with self.assertRaisesRegex(mm.Stop, 'POSTCHECK'):
            self.prepare()
        self.post.assert_called_once()

    def directory(self, change=None):
        ldap = mm.fed.guard.read_json('deploy/copy-dev/identity.contract.json')['ldap']
        blocks = self.files['ldap/bootstrap/bootstrap.ldif'].strip().split('\n\n')
        def search(args, password):
            group = '(objectClass=groupOfNames)' in args
            fields = mm.GROUP_FIELDS if group else mm.PERSON_FIELDS
            projected = []
            for block in blocks:
                lines = [l for l in block.splitlines() if l.partition(':')[0].lower() in fields]
                if any(l.startswith('member::' if group else 'uid::') for l in lines) and (group or any(
                        l.startswith('employeeType::') for l in lines)):
                    projected.append('\n'.join(lines))
            raw = '\n\n'.join(projected)
            return (change(raw, group) if change else raw).encode()
        with patch.object(mm.fed,'docker',side_effect=search):
            return mm.verify_ldap(self.files, ldap)

    def test_ldap_sealed_people_and_memberships(self):
        self.assertEqual(self.directory(), {'people':3,'groups':3})

    def test_ldap_missing_or_multivalued(self):
        for attr in ('ou', 'employeeType', 'businessCategory'):
            for mode in ('missing','multiple'):
                def mutate(raw, group):
                    if group:
                        return raw
                    return '\n'.join((line+'\n'+line if mode == 'multiple' else '') if line.startswith(attr+'::')
                                     else line for line in raw.split('\n')).replace('\n\n\n','\n\n')
                with self.subTest(attr=attr,mode=mode), self.assertRaises(mm.Stop):
                    self.directory(mutate)

    def test_wrong_dn_membership_or_status(self):
        for attr in ('dn','member','employeeType','businessCategory'):
            def mutate(raw, group):
                if group != (attr in ('dn','member')):
                    return raw
                return '\n'.join(attr+': unexpected' if l.startswith(attr+'::') else l for l in raw.split('\n'))
            with self.subTest(attr=attr), self.assertRaises(mm.Stop):
                self.directory(mutate)

    def test_swapped_group_members_same_counts(self):
        def swap(raw, group):
            if not group:
                return raw
            lines = raw.splitlines()
            a,b,*_ = [i for i,line in enumerate(lines) if line.startswith('member::')]
            lines[a],lines[b] = lines[b],lines[a]
            return '\n'.join(lines)
        with self.assertRaisesRegex(mm.Stop, 'MISMATCH_GROUPS'):
            self.directory(swap)

from contextlib import redirect_stdout
import io
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlsplit
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import copy_dev_groups as groups


class GroupTests(unittest.TestCase):
    def setUp(self):
        self.rows = {}
        self.defaults = []
        self.roles = {}
        self.members = {}
        self.post = Mock(side_effect=self.create)

    def add(self, name, parent=None):
        gid = str(uuid.uuid4())
        path = self.rows[parent]['path'] if parent else ''
        self.rows[gid] = {'id':gid, 'name':name, 'path':path+'/'+name, 'parentId':parent}
        return gid

    def create(self, endpoint, body):
        self.assertEqual(set(body), {'name'})
        if body['name'] == 'directory':
            self.assertEqual(endpoint, '/groups')
            parent = None
        else:
            parent, = [g['id'] for g in self.rows.values() if g['path'] == '/directory']
            self.assertEqual(endpoint, '/groups/'+parent+'/children')
        gid = self.add(body['name'], parent)
        return 201, 'http://localhost:18080'+groups.fed.BASE+'/groups/'+gid

    def get(self, url):
        parts = urlsplit(url)
        path = parts.path
        if path == '/default-groups':
            return self.defaults
        if path == '/groups' or path.endswith('/children'):
            parent = None if path == '/groups' else path.split('/')[2]
            offset = int(parse_qs(parts.query)['first'][0])
            # Short pages exercise enumeration beyond the first response.
            return [r for r in self.rows.values() if r['parentId'] == parent][offset:offset+2]
        gid = path.split('/')[2]
        if path.endswith('/role-mappings'):
            return self.roles.get(gid, {})
        if path.endswith('/members'):
            return self.members.get(gid, [])
        self.assertEqual(path, '/groups/'+gid)
        return self.rows[gid]

    def execute(self, write=True):
        with redirect_stdout(io.StringIO()):
            groups.prepare(lambda: groups.inventory(self.get), self.post, write)

    def test_create_partial_tree_then_repeat(self):
        root = self.add('directory')
        self.add('managers', root)
        self.execute(False)
        self.post.assert_not_called()
        self.execute()
        self.execute()
        self.assertEqual([call.args[1]['name'] for call in self.post.call_args_list], ['employees','auditors'])
        self.assertEqual(set(groups.inventory(self.get)), set(groups.PATHS.values()))

    def test_create_empty_tree(self):
        self.execute()
        self.assertEqual(self.post.call_count, 4)

    def test_duplicate_name_or_other_branch_blocks_before_post(self):
        root = self.add('directory')
        self.add('employees', root)
        nested = self.add('other')
        conflict = self.add('EMPLOYEES', nested)
        with self.assertRaises(groups.Stop):
            self.execute()
        del self.rows[conflict]
        self.add('employees', root)
        with self.assertRaises(groups.Stop):
            self.execute()
        self.post.assert_not_called()

    def test_privileged_nonempty_or_default_group_stops(self):
        root = self.add('directory')
        for roles in [{'realmMappings':[{}]}, {'clientMappings':{'fixture':{}}}]:
            self.roles[root] = roles
            with self.assertRaisesRegex(groups.Stop, 'HAS_ROLES'):
                self.execute()
        self.roles.clear()
        self.members[root] = [{}]
        with self.assertRaisesRegex(groups.Stop, 'HAS_MEMBERS'):
            self.execute()
        self.members.clear()
        self.defaults = [{'id':root}]
        with self.assertRaisesRegex(groups.Stop, 'IS_DEFAULT'):
            self.execute()
        self.post.assert_not_called()

    def test_http_failure_no_retry(self):
        for status in (204, 403, 409, 500):
            self.post = Mock(return_value=(status, None))
            with self.assertRaisesRegex(groups.Stop, 'GROUP_CREATE_HTTP_'+str(status)):
                self.execute()
            self.post.assert_called_once()

    def test_timeout_after_child_commit_reinspect_then_finish(self):
        def lost(endpoint, body):
            result = self.create(endpoint, body)
            if body['name'] == 'employees':
                raise TimeoutError()
            return result
        self.post.side_effect = lost
        with self.assertRaisesRegex(groups.Stop, 'UNCONFIRMED'):
            self.execute()
        self.execute(False)
        self.assertEqual(self.post.call_count, 2)
        self.post.side_effect = self.create
        self.execute()
        self.assertEqual(self.post.call_count, 4)

    def test_wrong_location_or_postcondition(self):
        gid = str(uuid.uuid4())
        for location in (None, 'http://localhost:8080'+groups.fed.BASE+'/groups/'+gid,
                         '/admin/realms/master/groups/'+gid, groups.fed.BASE+'/groups/'+gid):
            self.post = Mock(return_value=(201, location))
            with self.assertRaises(groups.Stop):
                self.execute()
            self.post.assert_called_once()

    def test_actual_parent_and_path_verified(self):
        root = self.add('directory')
        child = self.add('auditors', root)
        for field, value in [('parentId',None), ('path','/wrong')]:
            with patch.dict(self.rows[child], {field:value}), self.assertRaises(groups.Stop):
                self.execute()
        self.post.assert_not_called()

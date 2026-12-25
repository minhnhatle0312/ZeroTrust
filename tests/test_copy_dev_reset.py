import unittest
from scripts.copy_dev_reset import assert_volume_scope, VOLUMES


class ResetScopeTests(unittest.TestCase):
    def volumes(self):
        return [{'Name':name,'Labels':{'com.docker.compose.project':'zt-copy-dev'}} for name in VOLUMES]

    def test_exact_scope(self):
        assert_volume_scope(self.volumes(), [])

    def test_missing_or_foreign_label_denied(self):
        with self.assertRaises(Exception): assert_volume_scope(self.volumes()[:-1], [])
        values=self.volumes();values[0]['Labels']['com.docker.compose.project']='other'
        with self.assertRaises(Exception): assert_volume_scope(values, [])

    def test_shared_volume_denied(self):
        with self.assertRaises(Exception):
            assert_volume_scope(self.volumes(), [{'Mounts':[{'Name':next(iter(VOLUMES))}],
                'Config':{'Labels':{'com.docker.compose.project':'other'}}}])


if __name__=='__main__': unittest.main()

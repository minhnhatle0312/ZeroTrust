import json
import shutil
import sqlite3
from pathlib import Path
import sys
import unittest
import uuid
from unittest.mock import patch, MagicMock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import copy_dev_prepare as prepare
import copy_dev_runtime as runtime
from copy_dev_fixture import password_hash


class RuntimeTests(unittest.TestCase):
    def sealed_target(self):
        target = prepare.guard.ROOT/('.test-runtime-'+uuid.uuid4().hex)
        target.mkdir()
        (target/'synthetic.txt').write_text('synthetic fixture only', encoding='utf-8')
        runtime.seal(target)
        return target

    def test_generated_documents_validate_without_service_or_database(self):
        files = prepare.documents()
        values = runtime.validate_documents(files)
        self.assertEqual(set(values), set(prepare.guard.SECRET_NAMES))
        self.assertNotIn('backend/attendance.sqlite', files)
        self.assertNotIn('backend/staff.json', files)

    def test_weak_or_reused_credentials_rejected(self):
        for weak in ['short', 'x'*42]:
            files = prepare.documents()
            values = runtime.parse_env(files['compose.env'])
            for key in values:
                values[key] = weak
            files['compose.env'] = '\n'.join(k+'='+v for k,v in values.items())
            with self.assertRaises(prepare.guard.Stop):
                runtime.validate_documents(files)

    def test_foreign_compose_mount_and_project_rejected(self):
        for change in ['project','mount']:
            files = prepare.documents()
            model = json.loads(files['compose.json'])
            if change == 'project':
                model['name'] = 'zerotrust'
            else:
                model['services']['keycloak']['volumes'][0]['source'] = 'D:/ZeroTrust/data'
            files['compose.json'] = json.dumps(model)
            with self.assertRaises(prepare.guard.Stop):
                runtime.validate_documents(files)

    def test_real_endpoint_or_password_grant_rejected(self):
        files = prepare.documents()
        files['backend.env'] = files['backend.env'].replace('localhost:18080','localhost:8080')
        with self.assertRaises(prepare.guard.Stop):
            runtime.validate_documents(files)
        files = prepare.documents()
        realm = json.loads(files['keycloak/realm.json'])
        realm['clients'][0]['directAccessGrantsEnabled'] = True
        files['keycloak/realm.json'] = json.dumps(realm)
        with self.assertRaises(prepare.guard.Stop):
            runtime.validate_documents(files)

    def test_account_activation_and_federation_write_rejected(self):
        for activate in [True, False]:
            files = prepare.documents()
            name = 'keycloak/realm.json' if activate else 'private/federation-plan.json'
            doc = json.loads(files[name])
            if activate:
                doc['users'][0]['enabled'] = True
            else:
                doc['provider']['config']['editMode'] = ['WRITABLE']
            files[name] = json.dumps(doc)
            with self.assertRaises(prepare.guard.Stop):
                runtime.validate_documents(files)

    def test_ldap_config_or_hash_tampering_rejected(self):
        files = prepare.documents()
        files['ldap/bootstrap/slapd.conf'] += '\ninclude /outside/config\n'
        with self.assertRaises(prepare.guard.Stop):
            runtime.validate_documents(files)
        with self.assertRaises(prepare.guard.Stop):
            runtime.check_ssha(password_hash('x'*40), 'y'*40)

    def test_repeat_prepare_verifies_without_rewriting(self):
        target = MagicMock()
        target.exists.return_value = True
        with patch.object(prepare,'preflight'), patch.object(prepare.guard,'checked_path',return_value=target), patch.object(runtime,'check') as check:
            self.assertEqual(prepare.prepare()['status'],'ALREADY_PREPARED')
            check.assert_called_once()
            target.mkdir.assert_not_called()

    def test_failed_preflight_prevents_runtime_read_or_write(self):
        with patch.object(prepare,'preflight',side_effect=prepare.guard.Stop('ACCESS_DENIED')), patch.object(runtime,'verify_acl') as acl:
            with self.assertRaises(prepare.guard.Stop):
                runtime.check()
            acl.assert_not_called()

    def test_private_acl_failure_is_closed(self):
        with patch.object(prepare,'command',return_value='DENY'):
            with self.assertRaises(prepare.guard.Stop):
                runtime.verify_acl(Path('D:/ZeroTrust - Copy/.local/copy-dev'))

    def test_seal_rejects_tampering_and_cannot_be_overwritten(self):
        target = self.sealed_target()
        try:
            file = target/'synthetic.txt'
            runtime.verify_artifacts(target, list(target.rglob('*')))
            with self.assertRaises(FileExistsError):
                runtime.seal(target)
            file.write_text('changed fixture', encoding='utf-8')
            with self.assertRaises(prepare.guard.Stop):
                runtime.verify_artifacts(target, list(target.rglob('*')))
        finally:
            shutil.rmtree(target)

    def test_runtime_sqlite_and_wal_sidecars_are_separate_from_sealed_inputs(self):
        target = self.sealed_target()
        try:
            backend = target/'backend'
            backend.mkdir()
            (backend/'attendance.sqlite').write_bytes(b'synthetic database placeholder')
            (backend/'attendance.sqlite-wal').write_bytes(b'synthetic wal placeholder')
            (backend/'attendance.sqlite-shm').write_bytes(b'synthetic shm placeholder')
            runtime.verify_artifacts(target, list(target.rglob('*')))
            (target/'synthetic.txt').write_text('tampered prepared input', encoding='utf-8')
            with self.assertRaises(prepare.guard.Stop) as caught:
                runtime.verify_artifacts(target, list(target.rglob('*')))
            self.assertEqual(str(caught.exception), 'RUNTIME_ARTIFACT_CHANGED')
        finally:
            shutil.rmtree(target)

    def test_orphan_runtime_sidecar_and_provision_residue_remain_blocked(self):
        target = self.sealed_target()
        try:
            backend = target/'backend'
            backend.mkdir()
            (backend/'attendance.sqlite-wal').write_bytes(b'fixture')
            with self.assertRaises(prepare.guard.Stop) as caught:
                runtime.verify_artifacts(target, list(target.rglob('*')))
            self.assertEqual(str(caught.exception), 'RUNTIME_DATABASE_SIDECAR_WITHOUT_MAIN')
            (backend/'attendance.sqlite-wal').unlink()
            residue = backend/'.attendance.sqlite.provision-1234-12345678-1234-1234-1234-123456789abc-shm'
            residue.write_bytes(b'fixture')
            with self.assertRaises(prepare.guard.Stop) as caught:
                runtime.verify_artifacts(target, list(target.rglob('*')))
            self.assertEqual(str(caught.exception), 'RUNTIME_PROVISION_RESIDUE_REQUIRES_REVIEW')
            residue.unlink()
            main = backend/'.attendance.sqlite.provision-1234-12345678-1234-1234-1234-123456789abc'
            main.write_bytes(b'fixture')
            with self.assertRaises(prepare.guard.Stop) as caught:
                runtime.verify_artifacts(target, list(target.rglob('*')))
            self.assertEqual(str(caught.exception), 'RUNTIME_PROVISION_RESIDUE_REQUIRES_REVIEW')
        finally:
            shutil.rmtree(target)

    def test_runtime_database_validator_is_read_only_and_checks_marker_schema_and_integrity(self):
        target = self.sealed_target()
        try:
            backend = target/'backend'
            backend.mkdir()
            dbfile = backend/'attendance.sqlite'
            manifest = {'project':prepare.guard.PROJECT,'realm':prepare.guard.REALM,
                        'deploymentId':'12345678-1234-1234-1234-123456789abc'}
            db = sqlite3.connect(dbfile)
            db.executescript('''
              PRAGMA foreign_keys=ON;
              CREATE TABLE copy_dev_identity(project TEXT,realm TEXT,deployment_id TEXT);
              INSERT INTO copy_dev_identity VALUES('zt-copy-dev','company-iam-copy-dev','12345678-1234-1234-1234-123456789abc');
              CREATE TABLE staff(id TEXT PRIMARY KEY,username TEXT,role TEXT,team TEXT,governance_state TEXT,identity_source TEXT,mfa_required INTEGER);
              INSERT INTO staff VALUES('synthetic','fixture','employee','A','active','local',1);
              CREATE TABLE attendance(id TEXT,user_id TEXT,day TEXT);
              CREATE TABLE attendance_sessions(id TEXT,user_id TEXT,day TEXT,check_in TEXT,check_out TEXT);
              CREATE TABLE attendance_qr_challenges(hash TEXT,owner TEXT,action TEXT,issued INTEGER,expires INTEGER,state TEXT);
              CREATE TABLE corrections(id TEXT,user_id TEXT,status TEXT);
              CREATE TABLE events(id INTEGER,decision TEXT);
              CREATE TABLE identity_events(id INTEGER,time TEXT,type TEXT);
              CREATE TABLE actions(id TEXT,state TEXT);
              CREATE TABLE employee_profiles(staff_id TEXT,updated_at TEXT);
              CREATE TABLE employee_avatars(staff_id TEXT,revision INTEGER,image BLOB);
              CREATE TABLE audit_meta(key TEXT,value TEXT);
              INSERT INTO audit_meta VALUES('projection_version','2'),('instance','synthetic-instance');
              CREATE TABLE audit_outbox(seq INTEGER,payload TEXT);
              CREATE TABLE audit_delivery(id INTEGER);
              CREATE TABLE collector_state(name TEXT PRIMARY KEY);
              INSERT INTO collector_state VALUES('keycloak'),('keycloak-admin');
              CREATE TABLE devices(id TEXT,owner_staff_id TEXT,status TEXT,version INTEGER);
              CREATE TABLE device_enrollments(id TEXT,device_id TEXT,owner_staff_id TEXT,state TEXT);
              CREATE TABLE device_challenges(hash TEXT,enrollment_id TEXT,state TEXT);
              CREATE TABLE device_credentials(id TEXT,device_id TEXT,revoked_at INTEGER);
              CREATE TRIGGER audit_events_insert AFTER INSERT ON events BEGIN SELECT 1; END;
              CREATE TRIGGER audit_identity_events_insert AFTER INSERT ON identity_events BEGIN SELECT 1; END;
            ''')
            db.commit(); db.close()
            writer = sqlite3.connect(dbfile)
            try:
                writer.execute('PRAGMA journal_mode=WAL')
                writer.execute("UPDATE staff SET username='fixture-wal-committed'")
                writer.commit()
                walfile=Path(str(dbfile)+'-wal')
                self.assertTrue(walfile.exists())
                before = dbfile.read_bytes()
                wal_before = walfile.read_bytes()
                self.assertEqual(runtime.validate_runtime_database(target, manifest), {'state':'VALIDATED_READ_ONLY'})
                self.assertEqual(dbfile.read_bytes(), before)
                self.assertEqual(walfile.read_bytes(), wal_before)
            finally:
                writer.close()
            change = sqlite3.connect(dbfile)
            try:
                change.execute("UPDATE copy_dev_identity SET realm='other'")
                change.commit()
            finally:
                change.close()
            with self.assertRaises(prepare.guard.Stop) as caught:
                runtime.validate_runtime_database(target, manifest)
            self.assertEqual(str(caught.exception), 'RUNTIME_DATABASE_IDENTITY_MISMATCH')
        finally:
            shutil.rmtree(target)

    def test_docker_context_excludes_runtime_secrets(self):
        for name in ['directory','audit']:
            rules = (prepare.guard.ROOT/name/'.dockerignore').read_text().splitlines()
            for pattern in ['.local','.env*','*.key','*.sqlite*','*.db*','credentials*.json']:
                self.assertIn(pattern, rules)


if __name__ == '__main__':
    unittest.main()

"""Offline tests for the integration-lab inputs and destructive-boundary checks."""
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import call, patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import federation_lab as lab
import federation_lab_fixture as fx


class IntegrationLabTests(unittest.TestCase):
    def test_namespaces_have_no_shared_ports_storage_network_or_build_tag(self):
        model=lab.static()
        other=lab.guard.read_json('docker-compose.copy-dev.yml')
        self.assertNotEqual(model['name'],other['name'])
        for key in ('networks','volumes'):
            self.assertTrue({v['name'] for v in model[key].values()}.isdisjoint(v['name'] for v in other[key].values()))
        ports=[]
        for service in model['services'].values():
            self.assertIn(lab.LABEL,service['labels'])
            for port in service.get('ports',[]):
                self.assertEqual(port['host_ip'],'127.0.0.1')
                ports.append(int(port['published']))
            for v in service.get('volumes',[]):
                if v['type']=='bind':
                    self.assertTrue((lab.COMPOSE.parent/v['source']).resolve().is_relative_to(lab.PRIVATE))
                    self.assertTrue(v['read_only'])
            if 'build' in service:
                self.assertTrue((lab.COMPOSE.parent/service['build']['context']).resolve().is_relative_to(lab.PRIVATE))
        self.assertEqual(set(ports),{28080,28090})
        self.assertEqual(model['services']['keycloak']['environment']['KC_HOSTNAME']+'/realms/'+fx.REALM,fx.ISSUER)
        self.assertFalse(set(lab.PORTS)&set(lab.guard.PORTS))

    def test_separate_databases_and_independent_credentials(self):
        a,ra,_=fx.fixtures()
        b,rb,_=fx.fixtures()
        self.assertNotEqual(a['instance'],b['instance'])
        for key in (*lab.KEYS,'control','reader','ldapAdmin'):
            self.assertNotEqual(a[key],b[key])
        self.assertNotEqual(ra['id'],rb['id'])
        self.assertEqual(ra['realm'],fx.REALM)
        self.assertNotEqual(fx.REALM,lab.guard.REALM)
        self.assertEqual(len({u['id'] for u in ra['users']}),len(ra['users']))
        self.assertTrue(all(u['id'] not in {v['id'] for v in rb['users']} for u in ra['users']))

    def test_federation_candidate_and_group_mapper(self):
        s,realm,ldif=fx.fixtures()
        provider,=realm['components'][fx.STORAGE]
        self.assertEqual(provider['id'],s['provider'])
        cfg=provider['config']
        for key,value in {'enabled':'true','editMode':'READ_ONLY','cachePolicy':'NO_CACHE','fullSyncPeriod':'-1',
                          'changedSyncPeriod':'-1','connectionUrl':'ldaps://ldap:636','usersDn':fx.PEOPLE,
                          'customUserSearchFilter':'(&(uid=ldap-*)(employeeType=active)(!(employeeType=disabled)))'}.items():
            self.assertEqual(cfg[key],[value])
        maps=provider['subComponents'][fx.MAPPER]
        self.assertEqual(len(maps),8)
        groups=next(m['config'] for m in maps if m['providerId']=='group-ldap-mapper')
        self.assertEqual(groups['groups.path'],['/directory'])
        self.assertEqual(groups['membership.attribute.type'],['DN'])
        records=lab.parse_people(ldif.encode(),('dn','objectclass','cn','dc','ou','uid','userpassword','sn','mail',
                                 'givenname','employeetype','businesscategory','member'))
        people={r['uid'][0]:r for r in records if 'uid' in r}
        self.assertEqual(people['ldap-disabled']['employeetype'],['disabled'])
        self.assertEqual(people['ldap-collision']['mail'],['lab-admin@lab.invalid'])
        self.assertIn('ldap-shadow',people)
        self.assertEqual({r['member'][0] for r in records if 'member' in r},
                         {people[u]['dn'][0] for u in ('ldap-active','ldap-disabled','ldap-collision')})
        self.assertFalse(any('realmRoles' in g for g in realm['groups'][0]['subGroups']))

    def test_mfa_flow_and_token_contract_are_native(self):
        _,realm,_=fx.fixtures()
        client,control=realm['clients']
        self.assertTrue(client['publicClient'])
        self.assertFalse(client['directAccessGrantsEnabled'])
        self.assertFalse(client['implicitFlowEnabled'])
        self.assertEqual(client['redirectUris'],[fx.CALLBACK])
        self.assertEqual(client['attributes']['pkce.code.challenge.method'],'S256')
        self.assertEqual(client['attributes']['minimum.acr.value'],'2')
        self.assertIn('oidc-amr-mapper',[m['protocolMapper'] for m in client['protocolMappers']])
        configs={c['alias']:c['config'] for c in realm['authenticatorConfig']}
        flow={f['alias']:f for f in realm['authenticationFlows']}
        self.assertEqual(flow[realm['clientAuthenticationFlow']]['providerId'],'client-flow')
        executions=flow['lab level two']['authenticationExecutions']
        self.assertEqual(executions[1]['authenticator'],'auth-otp-form')
        self.assertEqual(configs[executions[1]['authenticatorConfig']]['default.reference.value'],'otp')
        self.assertEqual(executions[1]['requirement'],'REQUIRED')
        self.assertNotIn('realm-admin',str(realm['users'][-1]['clientRoles']))

    def test_existing_names_block_start_before_compose(self):
        for existing in (fx.PROJECT+'-ldap-1',fx.PROJECT+'_iam_pg',fx.PROJECT+'_iam-network'):
            def listing(*args):
                kind='ps' if existing.endswith('-1') else ('volume' if existing.endswith('_iam_pg') else 'network')
                return existing if args[0]==kind and '--format' in args else ''
            with self.subTest(existing=existing),patch.object(lab,'engine'),patch.object(lab,'check_ports'), \
                    patch.object(lab,'docker',side_effect=listing),patch.object(lab,'compose') as compose:
                with self.assertRaises(lab.guard.Stop):
                    lab.main('start')
                compose.assert_not_called()

    def test_engine_or_port_failure_prevents_preparation(self):
        for probe in ('engine','check_ports'):
            with self.subTest(probe=probe),patch.object(lab,'engine') as engine,patch.object(lab,'check_ports') as ports, \
                    patch.object(lab,'prepare') as prepare:
                (engine if probe=='engine' else ports).side_effect=lab.guard.Stop('test')
                with self.assertRaises(lab.guard.Stop):
                    lab.main('prepare')
                prepare.assert_not_called()

    def test_foreign_label_blocks_stop_and_fault(self):
        names='\n'.join(fx.PROJECT+'-'+service+'-1' for service in lab.static()['services'])
        def docker(*args):
            if 'ps' in args:return names
            if args[:2]==('container','inspect'):
                return json.dumps([{'Config':{'Labels':{lab.LABEL:'foreign'}}}])
            self.fail('Unexpected command')
        with patch.object(lab,'engine'),patch.object(lab,'sealed',return_value={'instance':'owned'}), \
                patch.object(lab,'docker',side_effect=docker):
            for action in ('stop','pause-ldap'):
                with self.subTest(action=action),self.assertRaisesRegex(lab.guard.Stop,'FOREIGN_LAB_RESOURCE'):
                    lab.main(action)

    def test_disabled_import_stops_before_ldap_and_browser(self):
        with patch.object(lab,'owned',return_value={'postgres':'db','ldap':'ldap'}), \
                patch.object(lab,'docker',return_value='{"Running":true,"Paused":false}'), \
                patch.object(lab,'sql',side_effect=['realm-id','1']):
            with self.assertRaisesRegex(lab.guard.Stop,'FAIL_DISABLED_IMPORTED_ENABLED'):
                lab.runtime({},dict(realmId='realm-id'))

    def test_static_has_no_runtime_side_effects(self):
        with patch.object(lab,'docker') as docker,patch.object(lab,'prepare') as prepare:
            lab.main('static')
            docker.assert_not_called()
            prepare.assert_not_called()

    def test_prepared_start_requires_new_namespace_and_verified_seal(self):
        with patch.object(lab,'fresh') as fresh,patch.object(lab,'sealed') as sealed,patch.object(lab,'compose') as compose:
            sealed.side_effect=lab.guard.Stop('LAB_FILES_CHANGED')
            with self.assertRaises(lab.guard.Stop):
                lab.main('start')
            compose.assert_not_called()
            sealed.side_effect=None
            lab.main('start')
            self.assertEqual(fresh.call_count,2)
            self.assertEqual(compose.call_args_list,[call('config','--quiet'),call('up','-d','--build','--no-recreate')])

    def test_partial_stop_addresses_only_observed_ids(self):
        with patch.object(lab,'sealed'),patch.object(lab,'owned',return_value={'ldap':'fixture-id'}) as owned, \
                patch.object(lab,'docker') as docker,patch.object(lab,'compose') as compose:
            lab.main('stop')
            self.assertTrue(owned.call_args.kwargs['partial'])
            docker.assert_called_once_with('stop','fixture-id',timeout=180)
            compose.assert_not_called()

    def test_tls_negative_requires_a_hostname_error(self):
        with patch.object(lab,'command') as verify,patch.object(lab.subprocess,'run') as wrong:
            wrong.return_value.returncode=1
            wrong.return_value.stdout=b''
            wrong.return_value.stderr=b'certificate expired'
            with self.assertRaisesRegex(lab.guard.Stop,'NEGATIVE_CONTROL'):
                lab.verify_tls_files()
            wrong.return_value.stderr=b'hostname mismatch'
            lab.verify_tls_files()
            self.assertIn('ldap',verify.call_args.args[0])

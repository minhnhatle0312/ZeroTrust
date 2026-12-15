"""Configure freshly reset Copy-Dev only. No credential values on stdout.

Requires a reset receipt and an absent business database. Credentials are written
only into the receipt's private directory. No fallback to any other realm.
"""
import argparse
import base64
import hashlib
import json
import secrets
import subprocess
import sys
from pathlib import Path
from urllib.parse import quote

sys.path.insert(0,str(Path(__file__).resolve().parent))
import copy_dev as guard
from copy_dev_import_check import docker
from copy_dev_import_realm import admin_token, request
from copy_dev_runtime import parse_env, verify_acl
from copy_dev_mfa_assurance import api_for, apply as apply_mfa

ROOT=guard.ROOT
TARGET=ROOT/'.local/copy-dev'


def password():
    # Four short groups, no ambiguous I/l/1/O/0; unique for every account.
    alphabet='abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
    while True:
        value='-'.join(''.join(secrets.choice(alphabet) for _ in range(4)) for _ in range(4))
        if any(c.islower() for c in value) and any(c.isupper() for c in value) and any(c.isdigit() for c in value):
            return value


def load_receipt(value):
    path=guard.checked_path(value)
    guard.require(path.is_relative_to(ROOT/'.local/copy-dev-backups') and path.name=='reset-state.json', 'RECEIPT_PATH')
    verify_acl(path.parent)
    receipt=json.loads(path.read_text())
    guard.require(receipt.get('project')==guard.PROJECT and receipt.get('stage')=='infrastructure-started', 'RESET_RECEIPT_STATE')
    return path


def configure(receipt):
    path=load_receipt(receipt)
    guard.require(not (TARGET/'backend/attendance.sqlite').exists(), 'FRESH_DATABASE_REQUIRED')
    credentials=parse_env((TARGET/'compose.env').read_text())
    token=admin_token(credentials);api=api_for(token)
    expected=json.loads((TARGET/'keycloak/realm.json').read_text())
    users=api('/users?max=100')
    actual={u['username']:u for u in users if not u.get('serviceAccountClientId')}
    guard.require(set(actual)=={u['username'] for u in expected['users']} and
                  all(not u['enabled'] for u in actual.values()), 'NOT_FRESH_REALM')
    guard.require(api('/components?type=org.keycloak.storage.UserStorageProvider')==[], 'NOT_FRESH_DIRECTORY')
    management,=api('/clients?clientId=realm-management')
    control,=api('/clients?clientId=copy-dev-control')
    account=api('/clients/'+control['id']+'/service-account-user')
    roles=[api('/clients/'+management['id']+'/roles/'+r) for r in
           ['view-users','query-users','query-groups','manage-users','view-realm','view-events','manage-realm']]
    api('/users/'+account['id']+'/role-mappings/clients/'+management['id'],'POST',roles)
    api('/clients/'+control['id']+'/scope-mappings/clients/'+management['id'],'POST',roles)
    # Initialize while all six identities still have the disabled import state.
    result=subprocess.run(['node','scripts/copy_dev_initialize.js','--apply'],cwd=ROOT,capture_output=True,timeout=90)
    guard.require(result.returncode==0,'FRESH_DATABASE_INITIALIZATION_FAILED')
    print('FRESH_DATABASE_INITIALIZED',flush=True)
    apply_mfa(api)
    access={u['username']:password() for u in expected['users']}
    access['keycloak-admin']=password()
    for role in ('employee','manager','auditor'): access['ldap-'+role+'01']=password()
    private=path.parent/'tai-khoan-moi.json'
    private.write_text(json.dumps({'workspace':'http://localhost:15175',
        'keycloak':'http://localhost:18080/admin/master/console/', 'accounts':access},indent=2),encoding='utf-8')
    verify_acl(path.parent)
    for user in expected['users']:
        u=actual[user['username']]
        api('/users/'+u['id']+'/reset-password','PUT',{'type':'password','value':access[u['username']],'temporary':False})
        api('/users/'+u['id'],'PUT',{'enabled':True,'requiredActions':['CONFIGURE_TOTP'],
            'attributes':{'nhip.mfa.required':['true']}})
    # Realm administrators can also use the realm's Keycloak administration console.
    admin_role=api('/clients/'+management['id']+'/roles/realm-admin')
    api('/users/'+actual['admin01']['id']+'/role-mappings/clients/'+management['id'],'POST',[admin_role])

    def master(suffix,method='GET',body=None):
        status,data=request('/admin/realms/master'+suffix,token=token,method=method,
                            body=json.dumps(body).encode() if body is not None else None)
        guard.require(status in {200,201,204},'MASTER_ADMIN_OPERATION_'+str(status));return data
    guard.require(master('/users?username=keycloak-admin&exact=true')==[], 'ADMIN_ALREADY_EXISTS')
    master('/users','POST',{'username':'keycloak-admin','enabled':True,'requiredActions':['CONFIGURE_TOTP'],
        'credentials':[{'type':'password','value':access['keycloak-admin'],'temporary':False}]})
    master_user,=master('/users?username=keycloak-admin&exact=true')
    master('/users/'+master_user['id']+'/role-mappings/realm','POST',[master('/roles/admin')])
    print('LOCAL_ACCOUNTS_AND_KEYCLOAK_ADMIN_CREATED',flush=True)
    configure_directory(api,access,path.parent)
    receipt_data=json.loads(path.read_text());receipt_data['stage']='accounts-configured'
    path.write_text(json.dumps(receipt_data),encoding='utf-8')
    print('ACCOUNT_CONFIGURATION_PASS')
    print('PRIVATE_ACCOUNT_FILE='+str(private.relative_to(ROOT)))


def configure_directory(api,access,folder):
    plan=json.loads((TARGET/'private/federation-plan.json').read_text())
    ldap=guard.read_json('deploy/copy-dev/identity.contract.json')['ldap']
    secret=json.loads((TARGET/'private-credentials.json').read_text())['ldap_admin']
    blocks=[]
    for role in ('employee','manager','auditor'):
        username='ldap-'+role+'01';salt=secrets.token_bytes(16)
        hashed='{SSHA}'+base64.b64encode(hashlib.sha1(access[username].encode()+salt).digest()+salt).decode()
        blocks.append('dn: uid='+username+','+ldap['usersDn']+'\nchangetype: modify\nreplace: employeeType\nemployeeType: active\n-\nreplace: userPassword\nuserPassword: '+hashed+'\n')
    # Password travels via stdin, never command line, log or environment.
    docker(['exec','-i','-e','LDAPTLS_REQCERT=demand','-e','LDAPTLS_CACERT=/bootstrap/ca.crt',
            guard.PROJECT+'-ldap-1','ldapmodify','-x','-H',ldap['url'],'-D','cn=admin,'+ldap['baseDn'],'-W'],
           (secret+'\n'+'\n'.join(blocks)).encode())
    api('/groups','POST',{'name':'directory'})
    parent,=[g for g in api('/groups') if g['name']=='directory']
    for name,role in plan['groupRoles'].items():
        api('/groups/'+parent['id']+'/children','POST',{'name':name})
        children=api('/groups/'+parent['id']+'/children')
        group,=[g for g in children if g['name']==name]
        api('/groups/'+group['id']+'/role-mappings/realm','POST',[api('/roles/'+role)])
    provider=plan['provider'];provider['parentId']=api('')['id']
    api('/components','POST',provider)
    created,=api('/components?type=org.keycloak.storage.UserStorageProvider')
    provider_id=created['id']
    # Replace the generated attribute mapper targeting each intended model field.
    for mapper in plan['mappers']:
        children=api('/components?parent='+provider_id)
        attr=mapper.get('config',{}).get('user.model.attribute')
        matches=[m for m in children if attr and m.get('config',{}).get('user.model.attribute')==attr]
        guard.require(len(matches)<=1,'DUPLICATE_LDAP_MAPPER')
        mapper['parentId']=provider_id
        if matches:
            mapper['id']=matches[0]['id'];api('/components/'+mapper['id'],'PUT',mapper)
        else: api('/components','POST',mapper)
    created['config']['enabled']=['true'];api('/components/'+provider_id,'PUT',created)
    result=api('/user-storage/'+provider_id+'/sync?action=triggerFullSync','POST')
    guard.require(result.get('failed',0)==0,'LDAP_IMPORT_FAILED')
    users=[u for u in api('/users?max=100') if u.get('federationLink')==provider_id]
    guard.require({u['username'] for u in users}=={'ldap-'+r+'01' for r in ('employee','manager','auditor')},'LDAP_IMPORT_INCOMPLETE')
    evidence=[]
    for user in users:
        api('/users/'+user['id'],'PUT',{'enabled':True,'requiredActions':['CONFIGURE_TOTP']})
        user=api('/users/'+user['id'])
        entry=user.get('attributes',{}).get('LDAP_ID',[None])[0]
        guard.require(bool(entry),'LDAP_ENTRY_UUID_MISSING')
        evidence.append({'id':user['id'],'username':user['username'],'entryUuid':entry})
    (folder/'directory-evidence.json').write_text(json.dumps({'providerId':provider_id,'users':evidence}),encoding='utf-8')
    print('LDAP_IMPORT_PASS',flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--receipt',required=True);args=parser.parse_args()
    try: configure(args.receipt)
    except Exception as error:
        print('BLOCKED',str(error) if isinstance(error,guard.Stop) else type(error).__name__)
        raise SystemExit(1)

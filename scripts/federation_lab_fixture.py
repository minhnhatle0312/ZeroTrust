"""Synthetic Keycloak 26.8 and OpenLDAP inputs for the disposable federation lab."""
import json
import secrets
import uuid

from copy_dev_fixture import ldap_line, password_hash

PROJECT = 'zt-federation-lab'
REALM = 'company-iam-federation-lab'
BASE = 'dc=lab,dc=test'
PEOPLE = 'ou=people,' + BASE
GROUPS = 'ou=groups,' + BASE
READER = 'cn=lab-reader,ou=services,' + BASE
ISSUER = 'http://127.0.0.1:28080/realms/' + REALM
CALLBACK = 'http://127.0.0.1:25175/callback'
ROLES = ('employee', 'manager', 'auditor', 'admin')
STORAGE = 'org.keycloak.storage.UserStorageProvider'
MAPPER = 'org.keycloak.storage.ldap.mappers.LDAPStorageMapper'


def uid():
    return str(uuid.uuid4())


def strings(**config):
    return {key:[value] for key,value in config.items()}


def flow(alias, executions, top=False, kind='basic-flow'):
    return dict(alias=alias, providerId=kind, topLevel=top, builtIn=False,
                authenticationExecutions=[dict(priority=i*10, userSetupAllowed=False, **item)
                                          for i,item in enumerate(executions, 1)])


def authenticator(name, config=None, requirement='REQUIRED'):
    value = dict(authenticator=name, authenticatorFlow=False, requirement=requirement)
    if config:
        value['authenticatorConfig'] = config
    return value


def subflow(name, requirement):
    return dict(flowAlias=name, authenticatorFlow=True, requirement=requirement)


def fixtures():
    secret = {name:secrets.token_urlsafe(36) for name in
              ('IAM_DB_PASSWORD','KC_ADMIN_PASSWORD','AUDIT_DB_PASSWORD','AUDIT_SERVICE_TOKEN',
               'reader','ldapAdmin','control','proofKey')}
    secret.update(instance=uid(), provider=uid())
    users, credentials = [], {}
    for role in ROLES:
        name = 'lab-'+role
        password, otp = secrets.token_urlsafe(32), secrets.token_hex(16)
        credentials[name] = dict(password=password, otp=otp)
        users.append(dict(id=uid(), username=name, enabled=True, emailVerified=True, firstName='Lab',
                          lastName=role, email=name+'@lab.invalid', realmRoles=[role],
                          attributes={'nhip.mfa.required':['true']}, credentials=[
                              dict(type='password',value=password,temporary=False),
                              dict(type='otp',userLabel='Lab TOTP',secretData=json.dumps({'value':otp}),
                                   credentialData=json.dumps(dict(subType='totp',digits=6,period=30,
                                                                  algorithm='HmacSHA1',counter=0)))]))
    provider = dict(id=secret['provider'], name='lab-ldap', providerId='ldap',
                    config=strings(enabled='true',editMode='READ_ONLY',cachePolicy='NO_CACHE',
                        importEnabled='true',vendor='other',connectionUrl='ldaps://ldap:636',
                        usersDn=PEOPLE,bindDn=READER,bindCredential=secret['reader'],authType='simple',
                        usernameLDAPAttribute='uid',rdnLDAPAttribute='uid',uuidLDAPAttribute='entryUUID',
                        userObjectClasses='inetOrgPerson',searchScope='1',connectionTimeout='3000',readTimeout='3000',
                        useTruststoreSpi='always',syncRegistrations='false',fullSyncPeriod='-1',changedSyncPeriod='-1',
                        customUserSearchFilter='(&(uid=ldap-*)(employeeType=active)(!(employeeType=disabled)))'))
    attributes = dict(username='uid',email='mail',firstName='givenName',lastName='sn',
                      **{'nhip.directory.team':'ou','nhip.directory.status':'employeeType',
                         'nhip.mfa.required':'businessCategory'})
    mappers = [dict(id=uid(),name='lab-'+key,providerId='user-attribute-ldap-mapper',
                    config=strings(**{'user.model.attribute':key,'ldap.attribute':value,'read.only':'true',
                                      'always.read.value.from.ldap':'true','is.mandatory.in.ldap':'true'}))
               for key,value in attributes.items()]
    mappers.append(dict(id=uid(), name='lab-groups',providerId='group-ldap-mapper',config=strings(**{
        'groups.dn':GROUPS,'groups.path':'/directory','group.name.ldap.attribute':'cn',
        'group.object.classes':'groupOfNames','membership.ldap.attribute':'member','membership.attribute.type':'DN',
        'membership.user.ldap.attribute':'uid','mode':'READ_ONLY','preserve.group.inheritance':'false',
        'ignore.missing.groups':'false','drop.non.existing.groups.during.sync':'false',
        'user.roles.retrieve.strategy':'LOAD_GROUPS_BY_MEMBER_ATTRIBUTE'})))
    provider['subComponents'] = {MAPPER:mappers}
    portal = dict(clientId='employee-portal',protocol='openid-connect',publicClient=True,enabled=True,
                  standardFlowEnabled=True,directAccessGrantsEnabled=False,implicitFlowEnabled=False,
                  redirectUris=[CALLBACK],webOrigins=['http://127.0.0.1:25175'],
                  attributes={'pkce.code.challenge.method':'S256','minimum.acr.value':'2','default.acr.values':'2'},
                  defaultClientScopes=['profile','email','roles','acr'],
                  protocolMappers=[dict(name='amr',protocol='openid-connect',protocolMapper='oidc-amr-mapper',
                                        config={'access.token.claim':'true'}),
                                   dict(name='lab-audience',protocol='openid-connect',protocolMapper='oidc-audience-mapper',
                                        config={'included.custom.audience':'employee-api','access.token.claim':'true'})])
    control = dict(clientId='lab-control',protocol='openid-connect',enabled=True,publicClient=False,
                   serviceAccountsEnabled=True,secret=secret['control'],standardFlowEnabled=False,
                   directAccessGrantsEnabled=False)
    group_names = ('employees','managers','auditors')
    realm = dict(id=uid(),realm=REALM,enabled=True,sslRequired='external',registrationAllowed=False,
                 eventsEnabled=True,adminEventsEnabled=True,adminEventsDetailsEnabled=False,duplicateEmailsAllowed=False,
                 accessTokenLifespan=300,ssoSessionMaxLifespan=900,ssoSessionIdleTimeout=600,
                 roles={'realm':[{'name':r} for r in ROLES]}, clients=[portal,control],
                 groups=[dict(id=uid(),name='directory',subGroups=[dict(id=uid(),name=g) for g in group_names])],
                 users=users+[dict(id=uid(),username='ldap-shadow',enabled=False,email='shadow-local@lab.invalid'),
                              dict(id=uid(),username='service-account-lab-control',enabled=True,
                                   serviceAccountClientId='lab-control',clientRoles={'realm-management':[
                                       'view-users','view-events','view-realm','query-groups']})],
                 components={STORAGE:[provider]},browserFlow='lab browser',clientAuthenticationFlow='lab clients',
                 authenticationFlows=[
                     flow('lab clients',[authenticator('client-secret',requirement='ALTERNATIVE')],True,'client-flow'),
                     flow('lab browser',[authenticator('auth-cookie',requirement='ALTERNATIVE'),
                                         subflow('lab forms','ALTERNATIVE')],True),
                     flow('lab forms',[authenticator('auth-username-password-form','lab password'),
                                       subflow('lab level two','CONDITIONAL')]),
                     flow('lab level two',[authenticator('conditional-level-of-authentication','lab loa'),
                                           authenticator('auth-otp-form','lab otp')])],
                 authenticatorConfig=[dict(alias='lab loa',config={'loa-condition-level':'2','loa-max-age':'300'}),
                                      *[dict(alias='lab '+alias,config={'default.reference.value':value,
                                             'default.reference.maxAge':'300'}) for alias,value in
                                        [('password','pwd'),('otp','otp')]]])
    entries = []
    def entry(dn, pairs):
        entries.append('\n'.join(ldap_line(k,v) for k,v in [('dn',dn),*pairs]))
    entry(BASE,[('objectClass','domain'),('dc','lab')])
    for ou in ('people','groups','services'):
        entry('ou='+ou+','+BASE,[('objectClass','organizationalUnit'),('ou',ou)])
    entry(READER,[('objectClass','simpleSecurityObject'),('objectClass','organizationalRole'),
                  ('cn','lab-reader'),('userPassword',password_hash(secret['reader']))])
    for name, status in [('ldap-active','active'),('ldap-disabled','disabled'),('ldap-collision','active'),
                         ('ldap-shadow','active')]:
        password = secrets.token_urlsafe(36)
        credentials[name] = dict(password=password)
        email = 'lab-admin@lab.invalid' if name=='ldap-collision' else name+'@lab.invalid'
        entry('uid='+name+','+PEOPLE,[('objectClass','inetOrgPerson'),('uid',name),('cn','Lab '+name),
              ('givenName','Lab'),('sn',name),('mail',email),('ou','Lab Team'),('employeeType',status),
              ('businessCategory','true'),('userPassword',password_hash(password))])
    for group, member in zip(group_names,('ldap-active','ldap-disabled','ldap-collision')):
        entry('cn='+group+','+GROUPS,[('objectClass','groupOfNames'),('cn',group),('member','uid='+member+','+PEOPLE)])
    secret['users'] = credentials
    secret['staff'] = [dict(id=u['id'],username=u['username'],role=u['realmRoles'][0]) for u in users]
    secret['realmId'] = realm['id']
    directory,=realm['groups']
    secret['groups']={'/directory':directory['id'],**{'/directory/'+g['name']:g['id'] for g in directory['subGroups']}}
    return secret, realm, '\n\n'.join(entries)+'\n'

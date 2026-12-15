"""Windows operator entry point. No arguments defaults to offline static validation."""
import argparse
import csv
import hashlib
import io
import json
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
import uuid
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parent))
import copy_dev as guard
from copy_dev_health import NoRedirect
from copy_dev_prepare import command
from copy_dev_runtime import verify_acl
from copy_dev_mapper_remediation import parse_people
from federation_lab_fixture import PROJECT, REALM, ISSUER, READER, fixtures, password_hash, BASE

ROOT = guard.ROOT
PRIVATE = ROOT/'.local/federation-lab'
COMPOSE = ROOT/'deploy/federation-lab/compose.json'
LABEL = 'org.zerotrust.lab.instance'
DB = 'iam_lab'
PORTS = (28080,28090,23001,25175)
KEYS = ('IAM_DB_PASSWORD','KC_ADMIN_PASSWORD','AUDIT_DB_PASSWORD','AUDIT_SERVICE_TOKEN')
require = guard.require


def static():
    model = json.loads(guard.checked_path(COMPOSE).read_text())
    digest = hashlib.sha256(json.dumps(model,sort_keys=True).encode()).hexdigest()
    require(digest == '87b1fcf1014b724837f973ff30abd473d19490e9a6d0f5f0d38abc793f558cb5', 'LAB_COMPOSE_CHANGED')
    guard.checked_path(PRIVATE)
    return model


def docker(*args, stdin=None, timeout=40):
    r = subprocess.run([guard.docker_executable(),'--context','desktop-linux',*args],input=stdin,
                       env=guard.child_env(),cwd=ROOT,capture_output=True,timeout=timeout)
    require(r.returncode==0,'LAB_DOCKER_COMMAND_FAILED')
    return r.stdout.decode('utf-8').strip()


def engine():
    require(docker('context','inspect','desktop-linux','--format','{{.Endpoints.docker.Host}}') ==
            'npipe:////./pipe/dockerDesktopLinuxEngine','WRONG_ENGINE')


def check_ports(ports):
    sockets = []
    try:
        for port in ports:
            s = socket.socket()
            sockets.append(s)
            s.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
            s.bind(('127.0.0.1',port))
    except OSError:
        raise guard.Stop('LAB_PORT_CONFLICT') from None
    finally:
        for s in sockets:
            s.close()


def fresh(model):
    engine()
    check_ports(PORTS)
    kinds = [('container',['ps','-a'],'{{.Names}}'),('volume',['volume','ls'],'{{.Name}}'),
             ('network',['network','ls'],'{{.Name}}')]
    for kind, args, fmt in kinds:
        names = docker(*args,'--format',fmt).splitlines()
        require(not any(n.startswith(PROJECT) for n in names),'LAB_'+kind.upper()+'_COLLISION')
        require(not docker(*args,'--filter','label=com.docker.compose.project='+PROJECT,'-q'),'PROJECT_LABEL_COLLISION')
    tags=set(docker('image','ls','--format','{{.Repository}}:{{.Tag}}').splitlines())
    require(not tags.intersection(s['image'] for s in model['services'].values() if 'build' in s),'LAB_IMAGE_COLLISION')


def prepare():
    require(not PRIVATE.exists(),'LAB_ALREADY_PREPARED_OR_PARTIAL')
    command(['git','check-ignore','--quiet','--','.local/federation-lab/credentials.json'])
    PRIVATE.mkdir(parents=True)
    sid=list(csv.reader(io.StringIO(command(['whoami.exe','/user','/fo','csv','/nh']))))[0][1]
    require(sid.startswith('S-1-') and all(c in 'S-0123456789' for c in sid),'OWNER_SID')
    command(['icacls.exe',str(PRIVATE),'/inheritance:r','/grant:r','*'+sid+':(OI)(CI)F'])
    verify_acl(PRIVATE)
    secret,realm,ldif=fixtures()
    for folder in ['realm','ldap','tls-private','build/audit','build/directory','state']:
        (PRIVATE/folder).mkdir(parents=True)
    for folder,names in [('audit',['Dockerfile','requirements.txt','service.py','detection.py','detection_api.py',
                                   'incidents.py','incident-policy.json','schema.sql']),
                         ('directory',['Dockerfile','entrypoint.sh'])]:
        for name in names:
            shutil.copyfile(guard.checked_path(ROOT/folder/name),PRIVATE/'build'/folder/name)
    conf=(ROOT/'directory/slapd.conf.template').read_text().replace('dc=company,dc=local',BASE)
    conf=conf.replace('cn=keycloak-reader','cn=lab-reader').replace('@ADMIN_HASH@',password_hash(secret['ldapAdmin']))
    files={'credentials.json':json.dumps(secret),'realm/company-iam-federation-lab-realm.json':json.dumps(realm),
           'ldap/bootstrap.ldif':ldif,'ldap/slapd.conf':conf,
           'compose.env':'\n'.join('ZTLAB_'+key+'='+secret[key] for key in KEYS)+'\nZTLAB_INSTANCE='+secret['instance']+'\n'}
    for name,data in files.items():
        (PRIVATE/name).write_text(data,encoding='utf8')
    for status in ('active','disabled'):
        (PRIVATE/'ldap'/('set-'+status+'.ldif')).write_text(
            'dn: uid=ldap-active,ou=people,'+BASE+'\nchangetype: modify\nreplace: employeeType\n'
            +'employeeType: '+status+'\n',encoding='ascii')
    tls=PRIVATE/'ldap'
    key=PRIVATE/'tls-private/ca.key'
    ssl='C:/Program Files/Git/usr/bin/openssl.exe'
    command([ssl,'req','-x509','-newkey','rsa:3072','-nodes','-days','30','-sha256','-subj','/CN=Federation Lab CA',
             '-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign',
             '-keyout',str(key),'-out',str(tls/'ca.crt')])
    csr=PRIVATE/'tls-private/server.csr'
    command([ssl,'req','-new','-newkey','rsa:3072','-nodes','-subj','/CN=ldap','-keyout',str(tls/'server.key'),'-out',str(csr)])
    ext=PRIVATE/'tls-private/server.ext'
    ext.write_text('subjectAltName=DNS:ldap\nbasicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\n')
    command([ssl,'x509','-req','-in',str(csr),'-CA',str(tls/'ca.crt'),'-CAkey',str(key),
             '-CAserial',str(PRIVATE/'tls-private/ca.srl'),'-CAcreateserial','-days','30','-sha256',
             '-extfile',str(ext),'-out',str(tls/'server.crt')])
    command([ssl,'verify','-verify_hostname','ldap','-CAfile',str(tls/'ca.crt'),str(tls/'server.crt')])
    (PRIVATE/'seal.json').write_text(json.dumps(hashes()))
    sealed()


def hashes():
    result={}
    for p in PRIVATE.rglob('*'):
        guard.checked_path(p)
        if p.is_file() and p!=PRIVATE/'seal.json' and PRIVATE/'state' not in p.parents:
            result[p.relative_to(PRIVATE).as_posix()]=hashlib.sha256(p.read_bytes()).hexdigest()
    return result


def sealed():
    require(PRIVATE.is_dir(),'LAB_NOT_PREPARED')
    actual=hashes()
    verify_acl(PRIVATE)
    require(actual==json.loads((PRIVATE/'seal.json').read_text()),'LAB_FILES_CHANGED')
    return json.loads((PRIVATE/'credentials.json').read_text())


def verify_tls_files():
    ssl='C:/Program Files/Git/usr/bin/openssl.exe'
    args=[ssl,'verify','-CAfile',str(PRIVATE/'ldap/ca.crt'),'-verify_hostname']
    command([*args,'ldap',str(PRIVATE/'ldap/server.crt')])
    negative=subprocess.run([*args,'other.lab.invalid',str(PRIVATE/'ldap/server.crt')],
                            env=guard.child_env(),capture_output=True,timeout=10)
    require(negative.returncode!=0 and b'hostname mismatch' in (negative.stdout+negative.stderr).lower(),
            'LAB_TLS_NEGATIVE_CONTROL')

def compose(*args):
    return docker('compose','--project-name',PROJECT,'--env-file',str(PRIVATE/'compose.env'),
                  '-f',str(COMPOSE),*args,timeout=900)


def owned(model,secret,partial=False):
    engine()
    ids={}
    for kind,listing,field,expected in [
        ('container',['ps','-a'],'{{.Names}}',{PROJECT+'-'+s+'-1' for s in model['services']}),
        ('network',['network','ls'],'{{.Name}}',{s['name'] for s in model['networks'].values()}),
        ('volume',['volume','ls'],'{{.Name}}',{s['name'] for s in model['volumes'].values()})]:
        present=set(docker(*listing,'--filter','label=com.docker.compose.project='+PROJECT,'--format',field).splitlines())
        require(present<=expected if partial else present==expected,'LAB_INVENTORY_'+kind.upper())
        for name in present:
            item,=json.loads(docker(kind,'inspect',name))
            labels=item['Config']['Labels'] if kind=='container' else item['Labels']
            require(labels.get(LABEL)==secret['instance'],'FOREIGN_LAB_RESOURCE')
            lab_names={PROJECT+'-'+svc+'-1' for svc in ids}
            if kind=='network':
                require(all(c['Name'] in lab_names for c in (item.get('Containers') or {}).values()),
                        'FOREIGN_NETWORK_MEMBER')
            if kind=='volume':
                attached=docker('ps','-a','--filter','volume='+name,'--format','{{.Names}}').splitlines()
                require(set(attached)<=lab_names,'FOREIGN_VOLUME_USER')
            if kind=='container':
                service=labels['com.docker.compose.service']
                require(name==PROJECT+'-'+service+'-1' and service in model['services'],'LAB_SERVICE_DRIFT')
                spec=model['services'][service]
                require(item['Config']['Image']==spec['image'],'LAB_IMAGE_DRIFT')
                expected_mounts={v['target']:v for v in spec.get('volumes',[])}
                require(set(expected_mounts)=={v['Destination'] for v in item['Mounts']},'LAB_MOUNTS_DRIFT')
                for mount in item['Mounts']:
                    v=expected_mounts[mount['Destination']]
                    require(mount['Type']==v['type'],'LAB_MOUNT_TYPE')
                    if v['type']=='volume':
                        require(mount['Name']==model['volumes'][v['source']]['name'],'FOREIGN_VOLUME')
                    else:
                        source=str((COMPOSE.parent/v['source']).resolve()).replace('\\','/').lower()
                        actual=mount['Source'].replace('\\','/').lower()
                        require(not mount['RW'] and actual in {source,'/run/desktop/mnt/host/'+source.replace(':',''),
                                '/host_mnt/'+source.replace(':','')},'FOREIGN_BIND')
                networks={model['networks'][n]['name'] for n in spec['networks']}
                require(set(item['NetworkSettings']['Networks'])==networks,'LAB_NETWORK_DRIFT')
                expected_ports={str(p['target'])+'/tcp':[{'HostIp':'127.0.0.1','HostPort':p['published']}]
                                for p in spec.get('ports',[])}
                require((item['HostConfig']['PortBindings'] or {})==expected_ports,'LAB_PORT_DRIFT')
                ids[service]=item['Id']
    return ids


def sql(cid,stmt):
    return docker('exec','-e','PGOPTIONS=-c default_transaction_read_only=on',cid,'psql','-XAtw',
                  '-v','ON_ERROR_STOP=1','-U',DB,'-d',DB,'-c',stmt)


def runtime(model,s):
    ids=owned(model,s)
    for cid in ids.values():
        state=json.loads(docker('inspect','--format','{{json .State}}',cid))
        require(state['Running'] and not state['Paused'] and state.get('Health',{}).get('Status','healthy')=='healthy',
                'LAB_SERVICE_NOT_READY')
    actual=sql(ids['postgres'],"SELECT id FROM realm WHERE name='"+REALM+"'")
    require(actual==s['realmId'],'LAB_REALM_NOT_READY')
    linked=sql(ids['postgres'],"SELECT count(*) FROM user_entity WHERE realm_id='"+actual+
               "' AND username='ldap-disabled' AND enabled")
    require(linked=='0','FAIL_DISABLED_IMPORTED_ENABLED')
    verify_tls_files()
    response=docker('exec','-i','-e','LDAPTLS_REQCERT=demand','-e','LDAPTLS_CACERT=/bootstrap/ca.crt',
                    ids['ldap'],'ldapwhoami','-x','-H','ldaps://ldap:636','-D',READER,'-W',
                    stdin=(s['reader']+'\n').encode())
    require(response=='dn:'+READER,'LAB_LDAPS_BIND')
    trusted=docker('exec',ids['keycloak'],'cat','/opt/keycloak/conf/trust/lab-ldap-ca.crt')
    require(trusted==(PRIVATE/'ldap/ca.crt').read_text().strip(),'LAB_LDAP_CA_DRIFT')
    rows=docker('exec','-i','-e','LDAPTLS_REQCERT=demand','-e','LDAPTLS_CACERT=/bootstrap/ca.crt',
                ids['ldap'],'ldapsearch','-LLL','-o','ldif-wrap=no','-x','-H','ldaps://ldap:636','-D',READER,
                '-W','-b','ou=groups,'+BASE,'-s','one','(objectClass=groupOfNames)','cn','member',
                stdin=(s['reader']+'\n').encode())
    records=parse_people(rows.encode(),('dn','cn','member'))
    expected={'employees':'ldap-active','managers':'ldap-disabled','auditors':'ldap-collision'}
    require(len(records)==3 and all(any(row=={'dn':['cn='+g+',ou=groups,'+BASE],'cn':[g],
            'member':['uid='+u+',ou=people,'+BASE]} for row in records) for g,u in expected.items()),
            'LAB_GROUP_MEMBERSHIP')
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
    with opener.open(ISSUER+'/.well-known/openid-configuration',timeout=5) as r:
        require(json.load(r)['issuer']==ISSUER,'LAB_ISSUER')
    req=urllib.request.Request('http://127.0.0.1:28090/health',headers={'Authorization':'Bearer '+s['AUDIT_SERVICE_TOKEN']})
    with opener.open(req,timeout=5) as r:
        health=json.load(r)
        require(health.get('connected') is True and health.get('storage')=='PostgreSQL','LAB_AUDIT_DB')
    counts=sql(ids['postgres'],"SELECT count(*) FILTER (WHERE federation_link IS NULL AND service_account_client_link IS NULL),"
               "count(*) FILTER (WHERE federation_link IS NOT NULL),count(*) FILTER (WHERE service_account_client_link IS NOT NULL) "
               "FROM user_entity WHERE realm_id='"+actual+"'").split('|')
    require(len(counts)==3 and counts[0]=='5' and counts[1].isdecimal() and counts[2]=='1','LAB_USER_BASELINE')
    print(json.dumps({'project':PROJECT,'instance':s['instance'],'realm':REALM,'services':sorted(ids),
                      'localUsers':5,'federatedUsers':int(counts[1]),'serviceAccounts':1,
                      'ldapsBind':'PASS','groupMembership':'PASS','auditPostgres':'PASS'}),flush=True)
    return ids


def lab_control(action, model, s, value):
    ids=owned(model,s)
    if action=='check-disabled':
        count=sql(ids['postgres'],"SELECT count(*) FROM user_entity WHERE realm_id='"+s['realmId']+
                  "' AND username='ldap-disabled' AND enabled")
        require(count=='0','FAIL_DISABLED_IMPORTED_ENABLED')
    elif action=='check-collisions':
        admin=next(u['id'] for u in s['staff'] if u['role']=='admin')
        count=sql(ids['postgres'],"SELECT count(*) FILTER (WHERE username='lab-admin' AND id='"+admin+
                  "' AND email='lab-admin@lab.invalid' AND federation_link IS NULL),"
                  "count(*) FILTER (WHERE email='lab-admin@lab.invalid'),"
                  "count(*) FILTER (WHERE username='ldap-shadow' AND NOT enabled AND federation_link IS NULL),"
                  "count(*) FILTER (WHERE username='ldap-collision') FROM user_entity WHERE realm_id='"+s['realmId']+"'")
        require(count=='1|1|1|0','FAIL_COLLISION_CHANGED_IDENTITY')
    elif action in ('disable-fixture','restore-fixture'):
        status='disabled' if action=='disable-fixture' else 'active'
        docker('exec','-i','-e','LDAPTLS_REQCERT=demand','-e','LDAPTLS_CACERT=/bootstrap/ca.crt',
               ids['ldap'],'ldapmodify','-x','-H','ldaps://ldap:636','-D','cn=admin,'+BASE,'-W',
               '-f','/bootstrap/set-'+status+'.ldif',stdin=(s['ldapAdmin']+'\n').encode())
    elif action in ('audit-evidence','login-evidence'):
        if action=='audit-evidence':
            condition="decision='DENY' AND request_id='"+str(uuid.UUID(value))+"'"
        else:
            identity,started=value.split(',')
            stamp=int(started)
            require(0<=time.time()-stamp<3600,'INVALID_EVENT_WINDOW')
            condition=("source='keycloak' AND action='LOGIN' AND user_id='"+str(uuid.UUID(identity))+
                       "' AND timestamp>=to_timestamp("+str(stamp)+")")
        for _ in range(40):
            rows=docker('exec','-e','PGOPTIONS=-c default_transaction_read_only=on',ids['audit-db'],
                        'psql','-XAtw','-U','audit_lab','-d','audit_lab','-c',
                        'SELECT count(*) FROM audit_events WHERE '+condition)
            if rows.isdecimal() and int(rows)>0:
                return
            time.sleep(1)
        raise guard.Stop('AUDIT_CORRELATION_NOT_FOUND')
    else:
        op,service=action.split('-',1)
        cid=ids[service]
        paused=docker('inspect','--format','{{.State.Paused}}',cid)
        require(paused==('false' if op=='pause' else 'true'),'FAULT_STATE_CHANGED')
        docker(op,cid)


CONTROLS=('check-disabled','check-collisions','disable-fixture','restore-fixture','audit-evidence','login-evidence',
          'pause-ldap','unpause-ldap','pause-audit-service','unpause-audit-service')


def main(action,value=None):
    model=static()
    if action=='static':
        return
    if action in ('preflight','prepare','start'):
        fresh(model)
    if action=='preflight':
        return
    if action=='prepare':
        prepare()
        return
    s=sealed()
    if action in CONTROLS:
        lab_control(action,model,s,value)
    elif action=='start':
        compose('config','--quiet')
        compose('up','-d','--build','--no-recreate')
    elif action=='stop':
        ids=owned(model,s,partial=True)
        if ids:
            docker('stop',*ids.values(),timeout=180)
    elif action=='resume':
        ids=owned(model,s)
        require(all(docker('inspect','--format','{{.State.Running}}',cid)=='false' for cid in ids.values()),
                'LAB_RESUME_REQUIRES_STOPPED_STACK')
        check_ports(PORTS)
        compose('start')
    else:
        runtime(model,s)
        if action in ('backend','exercise','expiry','session-change','audit-fault','ldap-fault'):
            if action=='backend':
                check_ports([23001])
            script='lab-backend.cjs' if action=='backend' else 'lab-exercise.cjs'
            cmd=['node',str(COMPOSE.parent/script),action]
            # Child scripts only print fixed summaries; suppress third-party exception dumps.
            result=subprocess.run(cmd,cwd=ROOT,env={**guard.child_env(),'ZTLAB_PYTHON':sys.executable})
            require(result.returncode==0,'FAIL_LAB_ASSERTION' if result.returncode==1 else 'LAB_CHILD_BLOCKED')


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('action',nargs='?',default='static',choices=('static','preflight','prepare','start','inventory',
        'backend','exercise','expiry','session-change','audit-fault','ldap-fault','stop','resume',*CONTROLS))
    p.add_argument('--request-id',help=argparse.SUPPRESS)
    try:
        args=p.parse_args()
        action=args.action
        main(action,args.request_id)
        print('LAB_'+action.upper()+'_PASS')
    except Exception as error:
        code=str(error) if isinstance(error,guard.Stop) else type(error).__name__
        print('FAIL' if code.startswith('FAIL_') else 'BLOCKED',code)
        raise SystemExit(1)


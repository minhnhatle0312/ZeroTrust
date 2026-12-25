"""Windows machine 2. No connection to machine 1, no restore/reset option."""
import csv, datetime as dt, getpass, hashlib, io, json, os, re, subprocess as sp
import sys, time, urllib.request, uuid
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import copy_dev as g
import copy_dev_prepare as prep
import copy_dev_mfa_assurance as mfa
from copy_dev_runtime import verify_acl, parse_env
from copy_dev_import_realm import admin_token, request, NoRedirect

ROOT = g.ROOT
BASE = ROOT/'.local/copy-dev'
SSL = Path('C:/Program Files/Git/usr/bin/openssl.exe')
HOST = 'http://localhost:15175'
REALM = '/admin/realms/'+g.REALM
require = g.require

def docker(*args):
    result = sp.run([g.docker_executable(), '--context', 'desktop-linux', *args],
                    env=g.child_env(), capture_output=True, timeout=600)
    require(result.returncode == 0, 'DOCKER_'+args[0].upper()+'_FAILED')
    return result.stdout.decode('utf8', errors='replace').strip()

def compose(*args):
    return docker('compose','--env-file',str(BASE/'compose.env'),'-f',str(BASE/'compose.json'),*args)

def check():
    require(sys.version_info >= (3,11),'PYTHON_311_REQUIRED')
    require(ROOT == g.APPROVED_ROOT, 'EXTRACT_TO_D_IAM_ZEROTRUST')
    g.checked_path('.local/copy-dev')
    require(json.loads(g.read_command('context'))=='npipe:////./pipe/dockerDesktopLinuxEngine','LOCAL_DOCKER_REQUIRED')
    require(docker('info','--format','{{.OSType}}/{{.Architecture}}') in ('linux/x86_64','linux/amd64'),'LINUX_AMD64_REQUIRED')
    docker('compose','version')
    require(SSL.is_file(),'GIT_FOR_WINDOWS_REQUIRED')
    prep.command(['node','-e',"require('node:sqlite');require('./backend/server');if(Number(process.versions.node.split('.')[0])<22)process.exit(1)"])
    require((ROOT/'.runtime/qr-fix-build/index.html').is_file(),'WEB_BUILD_REQUIRED')
    g.validate_templates()
    g.validate_source(g.read_json('docker-compose.copy-dev.yml'))
    print('OK - Windows, Node, Docker Desktop, Compose, OpenSSL, Web, Backend')

def images():
    archive=ROOT/'docker-images.tar'
    with archive.open('rb') as f:
        require(hashlib.file_digest(f,'sha256').hexdigest()==(ROOT/'images.sha256').read_text().strip(),'IMAGE_CHECKSUM')
    names={s['image'] for s in g.read_json('docker-compose.copy-dev.yml')['services'].values()}
    existing=set(docker('image','ls','--format','{{.Repository}}:{{.Tag}}').splitlines())
    for name in names.intersection(existing):
        require(docker('image','inspect','--format','{{.Id}}',name) in g.read_json('image-ids.json')[name],'TAG_CONFLICT')
    if names.issubset(existing):
        print('OK - images already present')
        return
    docker('image','load','--input',str(archive))
    print('OK - 4 images loaded')

def documents():
    files=prep.documents()
    model=json.loads(files['compose.json'])
    ident=json.loads(files['manifest.json'])['deploymentId']
    model['name']='zt-m2-'+ident[:12]
    for kind in ['networks','volumes']:
        for key,item in model[kind].items():
            item['name']=model['name']+'_'+key
    for svc in model['services'].values():
        svc.pop('build',None)
        svc['pull_policy']='never'
    kc=model['services']['keycloak']
    kc['command']=['start-dev']
    kc['volumes']=[v for v in kc['volumes'] if v['target']!='/opt/keycloak/data/import']
    kc['volumes'].append(dict(type='bind',source=str(ROOT/'keycloak/themes/nhip-local'),
        target='/opt/keycloak/themes/nhip-local',read_only=True,bind={'create_host_path':False}))
    realm=json.loads(files['keycloak/realm.json'])
    realm.update(attributes={'frontendUrl':HOST},loginTheme='nhip-local',internationalizationEnabled=True,
                 defaultLocale='vi',supportedLocales=['vi','en'])
    env=parse_env(files['backend.env'])
    env['KEYCLOAK_ISSUER']=HOST+'/realms/'+g.REALM
    files['backend.env']=''.join(k+'='+v+'\n' for k,v in env.items())
    files['keycloak/realm.json']=json.dumps(realm)
    files['compose.json']=json.dumps(model)
    files['machine2.json']=json.dumps({'id':ident,'state':'creating'})
    return files

def private_write(files):
    BASE.mkdir(parents=True,exist_ok=False)
    who=prep.command(['C:/Windows/System32/whoami.exe','/user','/fo','csv','/nh'])
    sid=next(csv.reader(io.StringIO(who)))[1]
    require(re.fullmatch(r'S-1-[0-9-]+',sid),'INVALID_SID')
    prep.command(['C:/Windows/System32/icacls.exe',str(BASE),'/inheritance:r','/grant:r','*'+sid+':(OI)(CI)F'])
    verify_acl(BASE)
    for key,value in files.items():
        target=g.checked_path('.local/copy-dev/'+key)
        target.parent.mkdir(parents=True,exist_ok=True)
        with target.open('x',encoding='utf8',newline='\n') as f:
            f.write(value)
    prep.create_ldap_tls(BASE,SSL)
    verify_acl(BASE)

def wait(url, processes=()):
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
    for _ in range(100):
        require(all(p.poll() is None for p in processes),'NODE_PROCESS_STOPPED')
        try:
            with opener.open(url,timeout=3) as r:
                if r.status==200:return
        except OSError:pass
        time.sleep(2)
    raise g.Stop('LOCAL_SERVICE_NOT_READY')

def grants(api):
    def client(name):
        matches=api('/clients?clientId='+name)
        require(len(matches)==1 and matches[0]['clientId']==name,'CLIENT_MISSING')
        return '/clients/'+matches[0]['id']
    control=client('copy-dev-control')
    management=client('realm-management')
    service=api(control+'/service-account-user')
    roles=[api(management+'/roles/'+r) for r in ('view-realm','view-clients','view-users','query-users','view-events','query-groups')]
    api('/users/'+service['id']+'/role-mappings'+management,'POST',roles)
    api(control+'/scope-mappings'+management,'POST',roles)

def fresh():
    require(not BASE.exists(),'EXISTING_LOCAL_DATA')
    prep.preflight()
    for image in {s['image'] for s in g.read_json('docker-compose.copy-dev.yml')['services'].values()}:
        require(docker('image','inspect','--format','{{.Id}}',image) in g.read_json('image-ids.json')[image],'TAG_CONFLICT')
    require(sys.stdin.isatty(),'INTERACTIVE_CONSOLE_REQUIRED')
    print('NEW ISOLATED LAB ONLY. Do not use for migration. Creates volumes, six test identities, enables admin01 with mandatory OTP.')
    require(input('Type NEW LAB ADMIN01 to approve this local test: ')=='NEW LAB ADMIN01','CANCELLED')
    password=getpass.getpass('Temporary admin01 password (16+ characters): ')
    require(len(password)>=16 and password==getpass.getpass('Repeat: '),'PASSWORD_INPUT_INVALID')
    files=documents()
    private_write(files)
    compose('config','--quiet')
    print('Starting 5 local containers...')
    compose('up','-d','--no-build','--pull','never')
    wait('http://127.0.0.1:18080/realms/master/.well-known/openid-configuration')
    wait('http://127.0.0.1:18090/health')
    credentials=parse_env(files['compose.env'])
    token=admin_token(credentials)
    require(request(REALM,token=token)[0]==404,'REALM_NOT_EMPTY')
    require(request('/admin/realms',token=token,body=files['keycloak/realm.json'].encode(),method='POST')[0]==201,'REALM_IMPORT_FAILED')
    api=mfa.api_for(admin_token(credentials))
    grants(api)
    flow,_,_=mfa.prepare_flow(api)
    mfa.bind_employee_portal(api,mfa.client_for(api),flow['id'],None)
    api=mfa.api_for(admin_token(credentials))
    user=next(u for u in json.loads(files['keycloak/realm.json'])['users'] if u['username']=='admin01')
    path='/users/'+user['id']
    observed=api(path)
    require(observed.get('enabled') is False and observed['username']=='admin01','TEST_ACCOUNT_MISMATCH')
    api(path+'/reset-password','PUT',dict(type='password',value=password,temporary=True))
    api(path,'PUT',dict(enabled=True,requiredActions=['UPDATE_PASSWORD','CONFIGURE_TOTP']))
    lab=json.loads(files['machine2.json'])
    now=dt.datetime.now(dt.timezone.utc)
    approval=dict(project=g.PROJECT,realm=g.REALM,deploymentId=lab['id'],username='admin01',iamId=user['id'],
        artifactEnabled=False,observedEnabled=True,localEnabled=True,approvedBy=getpass.getuser(),
        approvalId=str(uuid.uuid4()),approvedAt=now.isoformat(),expiresAt=(now+dt.timedelta(minutes=10)).isoformat())
    with (BASE/'machine2-approval.json').open('x') as f:json.dump(approval,f)
    require(sp.run(['node','scripts/machine2_init.cjs'],env=dict(g.child_env(),M2_CONFIRM=lab['id'])).returncode==0,'DATABASE_INIT_BLOCKED')
    lab['state']='ready'
    (BASE/'machine2.json').write_text(json.dumps(lab),encoding='utf8')
    serve()

def existing():
    verify_acl(BASE)
    lab=g.read_json('.local/copy-dev/machine2.json')
    require(lab['state']=='ready' and lab['id']==g.read_json('.local/copy-dev/manifest.json')['deploymentId'],'NOT_READY')
    require(g.read_json('.local/copy-dev/compose.json')['name']=='zt-m2-'+lab['id'][:12],'WRONG_PROJECT')
    require(set(compose('ps','--all','--services').splitlines())==g.SERVICES,'CONTAINERS_MISSING')

def serve():
    env=dict(g.child_env(),IAM_BACKEND_ENV=str(BASE/'backend.env'),ZT_APP_PROFILE='copy-dev')
    children=[]
    try:
        for entry in ['backend/server.js','scripts/copy_dev_gateway.mjs']:
            children.append(sp.Popen(['node',entry],env=env,stdout=sp.DEVNULL,stderr=sp.DEVNULL))
        wait('http://127.0.0.1:13001/health',children)
        wait(HOST+'/',children)
        wait(HOST+'/realms/'+g.REALM+'/.well-known/openid-configuration',children)
        print('READY - http://localhost:15175   |   Ctrl+C to stop Node processes')
        while all(p.poll() is None for p in children):time.sleep(1)
        raise g.Stop('NODE_STOPPED')
    finally:
        for p in children:
            if p.poll() is None:p.terminate()
            p.wait()

def main(action):
    os.chdir(ROOT)
    check()
    if action=='check':return
    if action=='images':return images()
    if action=='fresh':return fresh()
    existing()
    if action=='stop':
        compose('stop')
        return
    require(action=='start' and not set(g.port_check()['occupied_ports']).intersection({13001,15175}),'STOP_CONFLICTING_SERVICES_FIRST')
    compose('start')
    wait('http://127.0.0.1:18080/realms/master/.well-known/openid-configuration')
    wait('http://127.0.0.1:18090/health')
    serve()

if __name__=='__main__':
    try:main(sys.argv[1] if len(sys.argv)==2 else 'check')
    except KeyboardInterrupt:print('Stopped.')
    except Exception as e:
        print('BLOCKED',str(e) if isinstance(e,g.Stop) else type(e).__name__)
        sys.exit(1)


"""Prepare/apply HTTPS LAN for existing Copy-Dev. Never initializes or resets data."""
import argparse, contextlib, ipaddress, json, shutil, sqlite3, csv, io
from datetime import datetime, timedelta, timezone
from pathlib import Path
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID, ExtendedKeyUsageOID
import copy_dev as guard
from copy_dev_import_realm import request, admin_token
from copy_dev_local_login import snapshot, RUNTIME
from copy_dev_runtime import parse_env, verify_acl
from copy_dev_prepare import command

def put(path, token, value):
    code,_=request(path,token=token,method='PUT',body=json.dumps(value).encode())
    guard.require(code in (200,204),'IAM_UPDATE_FAILED')

def main():
    p=argparse.ArgumentParser();p.add_argument('--ip',required=True);p.add_argument('--cidr',required=True);p.add_argument('--apply',action='store_true');args=p.parse_args()
    address=ipaddress.IPv4Address(args.ip);network=ipaddress.IPv4Network(args.cidr)
    allowed=[ipaddress.ip_network(n) for n in ['10.0.0.0/8','172.16.0.0/12','192.168.0.0/16']]
    guard.require(any(address in n and network.subnet_of(n) for n in allowed) and address in network and network.prefixlen>=16,'PRIVATE_NETWORK_REQUIRED')
    origin='https://'+str(address)+':15443'
    root=guard.checked_path('.local/copy-dev');lan=root/'lan'
    if not lan.exists():
        lan.mkdir()
        who=command(['C:/Windows/System32/whoami.exe','/user','/fo','csv','/nh'])
        sid=list(csv.reader(io.StringIO(who)))[0][1]
        guard.require(sid.startswith('S-1-') and all(c.isdigit() or c in 'S-' for c in sid),'OWNER_INVALID')
        command(['C:/Windows/System32/icacls.exe',str(lan),'/inheritance:r','/grant:r','*'+sid+':(OI)(CI)F'])
    verify_acl(lan)
    config={'origin':origin,'clientCidr':str(network)}
    existing=lan/'gateway.json'
    if existing.exists():guard.require(json.loads(existing.read_text())==config,'LAN_CONFIG_CHANGED_REQUIRES_REVIEW')
    if not (lan/'server-key.pem').exists():
        now=datetime.now(timezone.utc);ca=rsa.generate_private_key(public_exponent=65537,key_size=3072);key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
        name=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,'Nhip Copy-Dev LAN CA')])
        cert=x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(ca.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-timedelta(minutes=5)).not_valid_after(now+timedelta(days=365)).add_extension(x509.BasicConstraints(ca=True,path_length=0),critical=True).add_extension(x509.KeyUsage(False,False,False,False,False,True,True,False,False),critical=True).sign(ca,hashes.SHA256())
        leaf=x509.CertificateBuilder().subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,str(address))])).issuer_name(name).public_key(key.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-timedelta(minutes=5)).not_valid_after(now+timedelta(days=90)).add_extension(x509.SubjectAlternativeName([x509.IPAddress(address)]),critical=False).add_extension(x509.BasicConstraints(ca=False,path_length=None),critical=True).add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),critical=False).sign(ca,hashes.SHA256())
        (lan/'ca.crt').write_bytes(cert.public_bytes(serialization.Encoding.PEM))
        (lan/'ca-key.pem').write_bytes(ca.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
        (lan/'server-key.pem').write_bytes(key.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
        (lan/'server-chain.pem').write_bytes(leaf.public_bytes(serialization.Encoding.PEM)+cert.public_bytes(serialization.Encoding.PEM))
    existing.write_text(json.dumps(config),encoding='utf-8')
    override={'services':{'keycloak':{'environment':{'KC_HOSTNAME':origin,'KC_PROXY_HEADERS':'xforwarded'},
        'volumes':[str(guard.ROOT/'keycloak/themes/nhip-local').replace('\\','/')+':/opt/keycloak/themes/nhip-local:ro']}}}
    provider=guard.ROOT/'.runtime/remembered-browser/provider/nhip-browser.jar'
    if provider.is_file():
        override['services']['keycloak']['volumes'].append(str(provider).replace('\\','/')+':/opt/keycloak/providers/nhip-browser.jar:ro')
    (lan/'compose.override.json').write_text(json.dumps(override),encoding='utf-8')
    # Public CA only; this directory is never a web root.
    public=guard.ROOT/'deploy/copy-dev-lan';public.mkdir(exist_ok=True)
    shutil.copyfile(lan/'ca.crt',public/'ca.crt')
    verify_acl(lan)
    if not args.apply:print('LAN_PREPARED '+origin);return
    guard.require(not (lan/'applied.json').exists(),'LAN_ALREADY_APPLIED')
    envfile=guard.checked_path(RUNTIME);env=parse_env(envfile.read_text(encoding='utf-8'))
    old=env['KEYCLOAK_ISSUER'];new=origin+'/realms/'+guard.REALM
    guard.require(old=='http://localhost:15175/realms/'+guard.REALM,'UNEXPECTED_OLD_ISSUER')
    token=admin_token(parse_env((root/'compose.env').read_text(encoding='utf-8')));base='/admin/realms/'+guard.REALM
    status,realm=request(base,token=token);guard.require(status==200 and realm['realm']==guard.REALM,'REALM_UNAVAILABLE')
    status,clients=request(base+'/clients?clientId=employee-portal',token=token);guard.require(status==200 and len(clients)==1,'CLIENT_UNAVAILABLE')
    client=clients[0];backup=snapshot();dbfile=guard.checked_path('.local/copy-dev/backend/attendance.sqlite')
    for name,value in [('realm.json',realm),('client.json',client)]: (backup/name).write_text(json.dumps(value),encoding='utf-8')
    shutil.copyfile(envfile,backup/'backend-runtime.env')
    with contextlib.closing(sqlite3.connect(dbfile)) as db:
        guard.require(all(r[0]==old for r in db.execute('SELECT DISTINCT issuer FROM staff_identity_bindings')),'BINDING_ISSUER_MISMATCH')
        with contextlib.closing(sqlite3.connect(backup/'attendance.sqlite')) as target:db.backup(target)
    changed={**realm,'attributes':{**realm.get('attributes',{}),'frontendUrl':origin}}
    changed_client={**client,'redirectUris':[origin+'/'],'webOrigins':[origin],
      'attributes':{**client.get('attributes',{}),'post.logout.redirect.uris':origin+'/'}}
    try:
        put(base,token,changed);put(base+'/clients/'+client['id'],token,changed_client)
        with contextlib.closing(sqlite3.connect(dbfile)) as db:
            with db:db.execute('UPDATE staff_identity_bindings SET issuer=? WHERE issuer=?',(new,old))
        env.update(KEYCLOAK_ISSUER=new,FRONTEND_ORIGIN=origin,UNIFIED_FRONTEND_ORIGIN=origin,SECURITY_FRONTEND_ORIGIN=origin,COPY_DEV_LAN_ORIGIN=origin)
        (lan/'backend.env').write_text('\n'.join(k+'='+v for k,v in env.items())+'\n',encoding='utf-8')
        receipt={'origin':origin,'backup':str(backup.relative_to(guard.ROOT)),'oldIssuer':old,'newIssuer':new,'clientId':client['id']}
        (lan/'applied.json').write_text(json.dumps(receipt),encoding='utf-8');verify_acl(lan)
    except Exception:
        put(base,token,realm);put(base+'/clients/'+client['id'],token,client)
        with contextlib.closing(sqlite3.connect(dbfile)) as db:
            with db:db.execute('UPDATE staff_identity_bindings SET issuer=? WHERE issuer=?',(old,new))
        raise
    print('LAN_IAM_CONFIGURED '+origin+' backup='+str(backup.relative_to(guard.ROOT)))

if __name__=='__main__':
    try:main()
    except Exception:print('LAN_PREPARE_OR_APPLY_FAILED_DETAILS_SUPPRESSED');raise SystemExit(1)

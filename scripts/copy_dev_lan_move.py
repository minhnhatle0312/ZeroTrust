"""Move existing LAN deployment to another private network, preserving CA/data."""
import argparse, contextlib, ipaddress, json, sqlite3
from datetime import datetime, timedelta, timezone
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID, ExtendedKeyUsageOID
import copy_dev as guard
from copy_dev_local_login import snapshot
from copy_dev_runtime import verify_acl, parse_env
from copy_dev_import_realm import request, admin_token
from copy_dev_lan import put

def main():
    p=argparse.ArgumentParser();p.add_argument('--ip',required=True);p.add_argument('--cidr',required=True);p.add_argument('--apply',action='store_true');a=p.parse_args()
    guard.require(a.apply,'EXPLICIT_APPLY_REQUIRED')
    ip=ipaddress.IPv4Address(a.ip);network=ipaddress.IPv4Network(a.cidr)
    guard.require(ip in network and network.prefixlen>=16 and any(network.subnet_of(ipaddress.ip_network(n)) for n in ['10.0.0.0/8','172.16.0.0/12','192.168.0.0/16']),'PRIVATE_NETWORK_REQUIRED')
    root=guard.checked_path('.local/copy-dev');lan=guard.checked_path('.local/copy-dev/lan');verify_acl(lan)
    config=json.loads((lan/'gateway.json').read_text());env=parse_env((lan/'backend.env').read_text(encoding='utf-8'))
    origin='https://'+str(ip)+':15443';old=env['KEYCLOAK_ISSUER'];new=origin+'/realms/'+guard.REALM
    guard.require(old==config['origin']+'/realms/'+guard.REALM,'ISSUER_MISMATCH')
    ca=x509.load_pem_x509_certificate((lan/'ca.crt').read_bytes());now=datetime.now(timezone.utc)
    guard.require(ca.not_valid_after_utc>now+timedelta(days=1),'CA_EXPIRED_RENEW_TRUST_REQUIRED')
    ca_key=serialization.load_pem_private_key((lan/'ca-key.pem').read_bytes(),password=None)
    token=admin_token(parse_env((root/'compose.env').read_text(encoding='utf-8')));base='/admin/realms/'+guard.REALM
    status,realm=request(base,token=token);guard.require(status==200,'REALM_UNAVAILABLE')
    status,clients=request(base+'/clients?clientId=employee-portal',token=token);guard.require(status==200 and len(clients)==1,'CLIENT_UNAVAILABLE');client=clients[0]
    guard.require(realm.get('attributes',{}).get('frontendUrl')==config['origin'],'REMOTE_ORIGIN_CHANGED')
    backup=snapshot();names=['gateway.json','backend.env','server-key.pem','server-chain.pem','compose.override.json','applied.json']
    saved={n:(lan/n).read_bytes() for n in names}
    for n,b in saved.items():(backup/n).write_bytes(b)
    for n,b in [('realm.json',realm),('client.json',client)]:(backup/n).write_text(json.dumps(b),encoding='utf-8')
    database=guard.checked_path('.local/copy-dev/backend/attendance.sqlite')
    with contextlib.closing(sqlite3.connect(database)) as db:
        guard.require(all(r[0]==old for r in db.execute('SELECT DISTINCT issuer FROM staff_identity_bindings')),'BINDING_ISSUER_MISMATCH')
        with contextlib.closing(sqlite3.connect(backup/'attendance.sqlite')) as target:db.backup(target)
    key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
    cert=x509.CertificateBuilder().subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,str(ip))])).issuer_name(ca.subject).public_key(key.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-timedelta(minutes=5)).not_valid_after(min(now+timedelta(days=90),ca.not_valid_after_utc)).add_extension(x509.SubjectAlternativeName([x509.IPAddress(ip)]),False).add_extension(x509.BasicConstraints(ca=False,path_length=None),True).add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),False).sign(ca_key,hashes.SHA256())
    try:
        put(base,token,{**realm,'attributes':{**realm.get('attributes',{}),'frontendUrl':origin}})
        put(base+'/clients/'+client['id'],token,{**client,'redirectUris':[origin+'/'],'webOrigins':[origin],'attributes':{**client.get('attributes',{}),'post.logout.redirect.uris':origin+'/'}})
        with contextlib.closing(sqlite3.connect(database)) as db:
            with db:db.execute('UPDATE staff_identity_bindings SET issuer=? WHERE issuer=?',(new,old))
        env.update(KEYCLOAK_ISSUER=new,FRONTEND_ORIGIN=origin,UNIFIED_FRONTEND_ORIGIN=origin,SECURITY_FRONTEND_ORIGIN=origin,COPY_DEV_LAN_ORIGIN=origin)
        (lan/'backend.env').write_text('\n'.join(k+'='+v for k,v in env.items())+'\n',encoding='utf-8')
        (lan/'gateway.json').write_text(json.dumps({'origin':origin,'clientCidr':str(network)}),encoding='utf-8')
        (lan/'server-key.pem').write_bytes(key.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
        (lan/'server-chain.pem').write_bytes(cert.public_bytes(serialization.Encoding.PEM)+ca.public_bytes(serialization.Encoding.PEM))
        override=json.loads(saved['compose.override.json']);override['services']['keycloak']['environment']['KC_HOSTNAME']=origin
        override['services']['keycloak']['volumes']=[str(guard.ROOT/'keycloak/themes/nhip-local').replace('\\','/')+':/opt/keycloak/themes/nhip-local:ro']
        provider=guard.ROOT/'.runtime/remembered-browser/provider/nhip-browser.jar'
        if provider.is_file():override['services']['keycloak']['volumes'].append(str(provider).replace('\\','/')+':/opt/keycloak/providers/nhip-browser.jar:ro')
        (lan/'compose.override.json').write_text(json.dumps(override),encoding='utf-8')
        (lan/'applied.json').write_text(json.dumps({'origin':origin,'backup':str(backup.relative_to(guard.ROOT)),'oldIssuer':old,'newIssuer':new,'clientId':client['id']}),encoding='utf-8')
    except Exception:
        put(base,token,realm);put(base+'/clients/'+client['id'],token,client)
        with contextlib.closing(sqlite3.connect(database)) as db:
            with db:db.execute('UPDATE staff_identity_bindings SET issuer=? WHERE issuer=?',(old,new))
        for n,b in saved.items():(lan/n).write_bytes(b)
        raise
    print('LAN_NETWORK_UPDATED '+origin)

if __name__=='__main__':
    try:main()
    except Exception:print('LAN_MOVE_FAILED_DETAILS_SUPPRESSED');raise SystemExit(1)

"""Kiểm tra các mẫu QR LAN đã lưu. Chỉ đọc file, không nạp env hay gọi dịch vụ."""
import ipaddress
import json
import re
import sys
from pathlib import Path, PureWindowsPath
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PROJECT = "zt-qr-lan"
REALM = "company-iam-qr-lan"
WEB = "${QR_LAN_WEB_FQDN}"
IAM = "${QR_LAN_IAM_FQDN}"
RUNTIME = "${QR_LAN_RUNTIME_ROOT}"
ORIGIN = "https://" + WEB
ISSUER = "https://" + IAM + "/realms/" + REALM
INTERNAL = "https://127.0.0.1:38080/realms/" + REALM
SECRETS = {"QR_LAN_BOOTSTRAP_PASSWORD", "QR_LAN_IAM_PG_BOOTSTRAP_PASSWORD", "QR_LAN_AUDIT_PG_BOOTSTRAP_PASSWORD",
           "QR_LAN_IAM_DB_PASSWORD", "QR_LAN_AUDIT_DB_PASSWORD",
           "QR_LAN_AUDIT_TOKEN", "QR_LAN_CONTROL_SECRET"}
INPUTS = SECRETS | {"QR_LAN_WEB_FQDN", "QR_LAN_IAM_FQDN", "QR_LAN_BIND_IPV4", "QR_LAN_CLIENT_CIDR",
                    "QR_LAN_PROXY_PEER", "QR_LAN_RUNTIME_ROOT", "QR_LAN_BOOTSTRAP_USER"}
FILES = ("compose.yml", "proxy.json", "identity.contract.json", "web-unified.env.example",
         "backend.env.example", "inputs.env.example")
REF = re.compile(r"\$\{(QR_LAN_[A-Z0-9_]+)(?::\?required)?\}")


def check(condition, code):
    if not condition:
        raise ValueError(code)


def unique(pairs):
    result = {}
    for key, value in pairs:
        check(key not in result, "DUPLICATE_KEY")
        result[key] = value
    return result


def env_template(text):
    pairs = []
    for line in text.splitlines():
        if not line or line.startswith("#"):
            continue
        key, sep, value = line.partition("=")
        check(sep and re.fullmatch("[A-Z][A-Z_0-9]*", key), "ENV_SYNTAX")
        pairs.append((key, value))
    return unique(pairs)


def load():
    out = []
    for name in FILES:
        text = (HERE / name).read_text(encoding="utf-8")
        out.append(env_template(text) if name.endswith(".example") else json.loads(text, object_pairs_hook=unique))
    return out


def required(name):
    return "${" + name + ":?required}"


def template_inputs(data):
    compose, proxy, identity, web, backend, inputs = data
    check(set(inputs) == INPUTS and not any(inputs.values()), "INPUTS_MUST_BE_EMPTY")
    serialized = json.dumps(data[:-1])
    check(all(m.group() == required(m[1]) for m in REF.finditer(json.dumps(compose))), "COMPOSE_REQUIRED_INPUT")
    check("-----BEGIN" not in serialized and "://*" not in serialized
          and not re.search(r"://[^/\s\"]+@", serialized), "UNSAFE_LITERAL")
    for forbidden in ("company-iam-copy-dev", "zt-copy-dev", "federation-lab", ".local/copy-dev",
                      "insecure_skip_verify", "NODE_TLS_REJECT_UNAUTHORIZED"):
        check(forbidden.lower() not in serialized.lower(), "FOREIGN_OR_INSECURE_CONFIG")
    secret_fields = {
        "iam-db": {"POSTGRES_PASSWORD": "QR_LAN_IAM_PG_BOOTSTRAP_PASSWORD"},
        "keycloak": {"KC_DB_PASSWORD":"QR_LAN_IAM_DB_PASSWORD","KC_BOOTSTRAP_ADMIN_PASSWORD":"QR_LAN_BOOTSTRAP_PASSWORD"},
        "audit-db": {"POSTGRES_PASSWORD":"QR_LAN_AUDIT_PG_BOOTSTRAP_PASSWORD"},
        "audit-service": {"PGPASSWORD":"QR_LAN_AUDIT_DB_PASSWORD","AUDIT_SERVICE_TOKEN":"QR_LAN_AUDIT_TOKEN"},
    }
    for service, spec in compose["services"].items():
        fields = {k:v for k,v in spec["environment"].items() if re.search("PASSWORD|SECRET|TOKEN", k)}
        check(fields == {k:required(v) for k,v in secret_fields[service].items()}, "SECRET_REFERENCE")
    check({k:v for k,v in backend.items() if re.search("PASSWORD|SECRET|TOKEN", k)} ==
          {"KEYCLOAK_ADMIN_CLIENT_SECRET":"${QR_LAN_CONTROL_SECRET}", "AUDIT_SERVICE_TOKEN":"${QR_LAN_AUDIT_TOKEN}"},
          "BACKEND_SECRET_REFERENCE")
    check(set(REF.findall(serialized)) == INPUTS and "${" not in REF.sub("", serialized), "UNKNOWN_OR_MISSING_INPUT")


def isolation(data):
    compose, _, _, _, backend, _ = data
    check(set(compose) == {"name","services","networks","volumes"} and compose["name"] == PROJECT, "PROJECT")
    services = compose["services"]
    check(set(services) == {"keycloak","audit-service","iam-db","audit-db"}, "SERVICE_SET")
    check(compose["volumes"] == {"qr_iam_data":{},"qr_audit_data":{}}, "VOLUME_ISOLATION")
    networks = {"qr_iam_db":{"internal":True},"qr_audit_db":{"internal":True},"qr_iam_host":{},"qr_audit_host":{}}
    check(compose["networks"] == networks, "NETWORK_ISOLATION")
    allowed = {"image","command","environment","ports","volumes","networks","depends_on","healthcheck","build"}
    for name, service in services.items():
        check(set(service) <= allowed, "SERVICE_OVERRIDE")
        scope = "qr_iam" if name in ("keycloak","iam-db") else "qr_audit"
        wanted = [scope+"_db"] if name.endswith("-db") else [scope+"_db", scope+"_host"]
        check(set(service["networks"]) == set(wanted), "SERVICE_NETWORK")
        if name.endswith("-db"):
            check(service["volumes"] == [scope+"_data:/var/lib/postgresql/data"] and "ports" not in service, "DB_MOUNT_PORT")
            expected_db = "qr_lan_" + ("iam" if name == "iam-db" else "audit")
            check(service["environment"]["POSTGRES_DB"] == expected_db, "DB_NAME")
            check(service["image"] == "postgres:17" and service["environment"]["POSTGRES_USER"] == "postgres"
                  and set(service["environment"]) == {"POSTGRES_DB","POSTGRES_USER","POSTGRES_PASSWORD"}, "DB_AUTH")
    kc = services["keycloak"]
    check(kc["image"] == "quay.io/keycloak/keycloak:26.8.0" and kc["command"] == ["start"], "KEYCLOAK_MODE")
    mounts = [{"type":"bind","source":required("QR_LAN_RUNTIME_ROOT")+"/tls/iam-loopback-"+src+".pem",
               "target":"/run/qr-tls/"+target+".pem","read_only":True,"bind":{"create_host_path":False}}
              for src,target in (("chain","chain"),("key","key"))]
    check(kc["volumes"] == mounts and not services["audit-service"].get("volumes"), "PRIVATE_MOUNT")
    check(kc["environment"]["KC_DB_URL"] == "jdbc:postgresql://iam-db:5432/qr_lan_iam", "IAM_DB")
    check(kc["environment"]["KC_DB"] == "postgres" and kc["environment"]["KC_DB_USERNAME"] == "qr_lan_iam"
          and kc["environment"]["KC_BOOTSTRAP_ADMIN_USERNAME"] == required("QR_LAN_BOOTSTRAP_USER"), "IAM_DB_USER")
    audit = services["audit-service"]
    check(audit["environment"]["PGHOST"] == "audit-db" and audit["environment"]["PGDATABASE"] == "qr_lan_audit"
          and audit["environment"]["PGUSER"] == "qr_lan_audit" and audit["environment"]["PGPORT"] == "5432"
          and audit["build"] == {"context":"../../audit","dockerfile":"Dockerfile"}
          and audit["image"] == "zt-qr-lan-audit:local", "AUDIT_DB_BUILD")
    check(backend["ATTENDANCE_DB"] == RUNTIME+"/backend/attendance.sqlite" and backend["STAFF_FILE"] == RUNTIME+"/backend/staff.json"
          and backend["DIRECTORY_SYNC_ENABLED"] == "false" and backend["DIRECTORY_COMPONENT_ID"] == "", "RUNTIME_PATHS")


def port_map(data):
    compose, proxy, _, _, backend, _ = data
    expected = {"keycloak":(8443,38080), "audit-service":(8090,38090)}
    ports = [int(backend["PORT"]), 443]
    for name,(target,published) in expected.items():
        check(compose["services"][name]["ports"] ==
              [{"target":target,"published":str(published),"host_ip":"127.0.0.1","protocol":"tcp"}], "HOST_PORT")
        ports.append(published)
    check(backend["PORT"] == "33001" and proxy["apps"]["http"]["servers"]["qr_lan"]["listen"] ==
          ["${QR_LAN_BIND_IPV4}:443"], "LISTENER")
    reserved = {3001,5173,5174,8443,15173,15174}
    copy_dir = ROOT/"deploy/copy-dev"
    reserved.add(int(env_template((copy_dir/"backend.env.example").read_text(encoding="utf-8"))["PORT"]))
    contract = json.loads((copy_dir/"identity.contract.json").read_text(encoding="utf-8"))
    reserved.update(urlsplit(origin).port for client in contract["clients"] for origin in client["webOrigins"])
    lab = (ROOT/"scripts/federation_lab.py").read_text(encoding="utf-8")
    declared = re.search(r"^PORTS\s*=\s*\(([\d, ]+)\)", lab, re.M)
    check(declared is not None, "LAB_PORT_INVENTORY")
    reserved.update(int(s) for s in declared[1].split(",") if s.strip())
    for name in ("docker-compose.yml","deploy/docker-compose.production-like.yml","audit/compose.week8.yml","directory/compose.week6.yml"):
        text = (ROOT/name).read_text(encoding="utf-8-sig")
        matches = re.findall(r'"127\.0\.0\.1:(\d+):\d+"', text)
        check(bool(matches), "LEGACY_PORT_INVENTORY")
        reserved.update(map(int, matches))
    for path in (ROOT/"docker-compose.copy-dev.yml", ROOT/"deploy/federation-lab/compose.json"):
        stack = json.loads(path.read_text(encoding="utf-8-sig"))
        for service in stack["services"].values():
            reserved.update(int(p["published"]) for p in service.get("ports", []))
    check(len(set(ports)) == len(ports) and not reserved.intersection(ports), "PORT_COLLISION")


def identity_policy(data):
    compose, _, identity, web, backend, _ = data
    kc = compose["services"]["keycloak"]["environment"]
    check(kc["KC_HOSTNAME"] == "https://"+required("QR_LAN_IAM_FQDN") and kc["KC_HOSTNAME_STRICT"] == "true"
          and kc["KC_HTTP_ENABLED"] == "false" and kc["KC_HTTPS_PORT"] == "8443"
          and kc["KC_HTTPS_CERTIFICATE_FILE"] == "/run/qr-tls/chain.pem"
          and kc["KC_HTTPS_CERTIFICATE_KEY_FILE"] == "/run/qr-tls/key.pem"
          and kc["KC_PROXY_HEADERS"] == "xforwarded" and kc["KC_PROXY_TRUSTED_ADDRESSES"] == required("QR_LAN_PROXY_PEER"),
          "IAM_TLS")
    check(identity["project"] == PROJECT and identity["realm"] == REALM and identity["publicIssuer"] == ISSUER
          and identity["transportIssuer"] == INTERNAL and identity["webOrigin"] == ORIGIN, "ISSUER")
    check(identity["client"] == {"clientId":"employee-portal","publicClient":True,"standardFlowEnabled":True,
          "implicitFlowEnabled":False,"directAccessGrantsEnabled":False,"serviceAccountsEnabled":False,"pkceMethod":"S256",
          "audience":"employee-api","signatureAlgorithm":"RS256","webOrigins":[ORIGIN],"redirectUris":[ORIGIN+"/"],
          "postLogoutRedirectUris":[ORIGIN+"/"]}, "CLIENT_POLICY")
    check(web == {"VITE_KEYCLOAK_URL":"https://"+IAM,"VITE_KEYCLOAK_REALM":REALM,"VITE_KEYCLOAK_CLIENT_ID":"employee-portal",
          "VITE_DEVICE_ENROLLMENT_ORIGIN":ORIGIN,"VITE_API_URL":""}, "WEB_ORIGIN")
    check(all(backend[k] == ORIGIN for k in ("UNIFIED_FRONTEND_ORIGIN","FRONTEND_ORIGIN","SECURITY_FRONTEND_ORIGIN"))
          and backend["KEYCLOAK_ISSUER"] == ISSUER and backend["KEYCLOAK_INTERNAL_ISSUER"] == INTERNAL
          and backend["KEYCLOAK_ADMIN_CLIENT_ID"] == identity["backendClientId"] == "qr-lan-control"
          and backend["API_AUDIENCE"] == "employee-api" and backend["NODE_EXTRA_CA_CERTS"] == RUNTIME+"/tls/iam-loopback-ca.pem"
          and backend["AUDIT_SERVICE_URL"] == "http://127.0.0.1:38090", "BACKEND_IDENTITY")
    check(identity["syntheticStaffOnly"] is True and identity["ldapFederationEnabled"] is False and identity["enrollment"] ==
          {"referenceBytes":32,"singleUse":True,"ttlSeconds":180,"challengeMaxSeconds":60,"ownerAndSessionRequired":True,
           "curve":"P-256","privateKeyExtractable":False,"linkedImpliesTrusted":False}, "QR_POLICY")


def proxy_policy(data):
    _, proxy, _, _, _, _ = data
    check(set(proxy) == {"admin","logging","apps"} and proxy["admin"] == {"disabled":True}
          and set(proxy["apps"]) == {"http","tls"}, "PROXY_MODULES")
    check(proxy["logging"] == {"logs":{"default":{"level":"WARN","exclude":["http.log.access","http.log.error"]}}},
          "PROXY_LOGS")
    check(proxy["apps"]["tls"] == {"certificates":{"load_files":[{
          "certificate":RUNTIME+"/tls/edge-chain.pem","key":RUNTIME+"/tls/edge-key.pem"}]}}, "EDGE_CERT")
    servers = proxy["apps"]["http"]["servers"]
    check(set(servers) == {"qr_lan"} and set(proxy["apps"]["http"]) == {"servers"}, "EXTRA_SERVER")
    server = servers["qr_lan"]
    check(set(server) == {"listen","protocols","strict_sni_host","automatic_https","tls_connection_policies","routes"}
          and server["protocols"] == ["h1","h2"] and server["strict_sni_host"] is True
          and server["automatic_https"] == {"disable":True} and server["tls_connection_policies"] ==
          [{"match":{"sni":[WEB,IAM]},"protocol_min":"tls1.2"}], "EDGE_TLS")
    api, iam, shell, assets, deny = server["routes"]
    base = "/realms/"+REALM
    policies = [(api,WEB,["/api/*"]), (iam,IAM,[base+"/.well-known/openid-configuration",
                base+"/protocol/openid-connect/*",base+"/login-actions/*","/resources/*"]),
                (shell,WEB,["/","/enroll"]), (assets,WEB,["/assets/*"])]
    for route,host,paths in policies:
        matcher = {"host":[host],"remote_ip":{"ranges":["${QR_LAN_CLIENT_CIDR}"]},"path":paths}
        if route is shell or route is assets:
            matcher["method"] = ["GET","HEAD"]
        check(set(route) == {"match","handle","terminal"} and route["match"] == [matcher]
              and route["terminal"] is True, "LAN_ROUTE")
    check(deny == {"handle":[{"handler":"static_response","status_code":403}],"terminal":True}, "DEFAULT_DENY")
    for route,host,port in ((api,WEB,33001),(iam,IAM,38080)):
        handler, = route["handle"]
        keys = {"handler","upstreams","headers"}
        if route is iam:
            keys.add("transport")
            check(handler["transport"] == {"protocol":"http","tls":{"server_name":"127.0.0.1","ca":{"provider":"file",
                  "pem_files":[RUNTIME+"/tls/iam-loopback-ca.pem"]}}}, "UPSTREAM_TLS")
        remove = ["Forwarded","X-Real-IP"]
        if route is iam:
            remove.extend(["X-Forwarded-Prefix","X-Forwarded-Client-Cert"])
        check(set(handler) == keys and handler["handler"] == "reverse_proxy"
              and handler["upstreams"] == [{"dial":"127.0.0.1:"+str(port)}]
              and handler["headers"] == {"request":{"delete":remove,"set":{"Host":[host],
                  "X-Forwarded-For":["{http.request.remote.host}"],"X-Forwarded-Host":[host],
                  "X-Forwarded-Proto":["https"],"X-Forwarded-Port":["443"]}}}, "UPSTREAM_HEADERS")
    file_server = {"handler":"file_server","root":RUNTIME+"/web"}
    check(assets["handle"] == [file_server] and shell["handle"] == [
          {"handler":"headers","response":{"set":{"Cache-Control":["no-store"],"Referrer-Policy":["no-referrer"],
           "X-Content-Type-Options":["nosniff"],"Permissions-Policy":["geolocation=(self)"]}}},{"handler":"rewrite","uri":"/index.html"},
          dict(file_server,canonical_uris=False)], "STATIC_WEB_ROOT")


def runbook():
    txt = (HERE/"README.md").read_text(encoding="utf-8")
    for heading in ("Đầu vào cần duyệt","DNS và TLS","Điểm chặn của ứng dụng","Checklist triển khai",
                    "Nghiệm thu","Rollback","GO/NO-GO"):
        check("\n## "+heading+"\n" in txt, "RUNBOOK_SECTION")
    check((ROOT/"audit/Dockerfile").is_file() and (ROOT/"docs/KE_HOACH_6B_2E_HTTPS_LAN.md").is_file(), "SOURCE_REFERENCE")


def public_inputs(values):
    """Kiểm tra giá trị công khai trên giấy. Không phân giải DNS hoặc mở runtime root."""
    keys = {"QR_LAN_WEB_FQDN","QR_LAN_IAM_FQDN","QR_LAN_BIND_IPV4","QR_LAN_CLIENT_CIDR",
            "QR_LAN_PROXY_PEER","QR_LAN_RUNTIME_ROOT"}
    check(isinstance(values, dict) and set(values) == keys and all(isinstance(v, str) for v in values.values()),
          "PUBLIC_INPUT_KEYS")
    hosts = [values[k] for k in ("QR_LAN_WEB_FQDN","QR_LAN_IAM_FQDN")]
    label = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
    for host in hosts:
        check(len(host) <= 253 and re.fullmatch(r"(?:" + label + r"\.)+[a-z][a-z0-9-]*[a-z0-9]", host)
              and all(re.fullmatch(label, part) for part in host.split("."))
              and not host.endswith((".localhost",".local",".invalid",".test",".example")), "PUBLIC_DNS_NAME")
    check(hosts[0] != hosts[1], "DISTINCT_HOSTS")
    try:
        bind = ipaddress.IPv4Address(values["QR_LAN_BIND_IPV4"])
        net = ipaddress.IPv4Network(values["QR_LAN_CLIENT_CIDR"], strict=True)
        peer = ipaddress.IPv4Address(values["QR_LAN_PROXY_PEER"])
    except ValueError:
        raise ValueError("IP_OR_CIDR") from None
    private = [ipaddress.IPv4Network(n) for n in ("10.0.0.0/8","172.16.0.0/12","192.168.0.0/16")]
    check(any(net.subnet_of(n) for n in private) and bind in net
          and bind not in (net.network_address, net.broadcast_address), "WIFI_BOUNDARY")
    check(peer.is_loopback or any(peer in n for n in private), "PROXY_PEER")
    # Chỉ kiểm tra đường dẫn logic. Junction, ACL và mount phải đối chiếu trước triển khai.
    path = values["QR_LAN_RUNTIME_ROOT"]
    check(PureWindowsPath(path) == PureWindowsPath(ROOT, ".local", "qr-lan")
          and "\\" not in path and ".." not in PureWindowsPath(path).parts, "DEDICATED_RUNTIME_ROOT")


CHECKS = (template_inputs, isolation, port_map, identity_policy, proxy_policy)


def main():
    try:
        data = load()
        print("PASS parse_templates")
        for test in CHECKS:
            test(data)
            print("PASS", test.__name__)
        runbook()
        print("PASS runbook")
        if sys.argv[1:]:
            check(len(sys.argv) == 3 and sys.argv[1] == "--public-inputs", "USAGE")
            with open(sys.argv[2], encoding="utf-8-sig") as source:
                public_inputs(json.load(source, object_pairs_hook=unique))
            print("PASS public_inputs")
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
        # Không xuất dữ liệu hoặc nội dung ngoại lệ từ file.
        code = str(exc) if type(exc) is ValueError and re.fullmatch("[A-Z_]+", str(exc)) else type(exc).__name__
        print("FAIL", code)
        return 1
    print("PASS STATIC_ONLY")
    return 0


if __name__ == "__main__":
    sys.exit(main())

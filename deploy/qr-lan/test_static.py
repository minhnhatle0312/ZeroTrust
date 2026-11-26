"""Thử các sai lệch trên bản sao cấu hình trong bộ nhớ."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import check_static as policy


class TemplateTests(unittest.TestCase):
    def setUp(self):
        self.data = policy.load()
        self.compose, self.proxy, self.identity, self.web, self.backend, self.inputs = self.data
        self.services = self.compose["services"]
        self.routes = self.proxy["apps"]["http"]["servers"]["qr_lan"]["routes"]

    def rejected(self, fn, code):
        with self.assertRaisesRegex(ValueError, "^" + code + "$"):
            fn(self.data)

    def test_templates(self):
        for fn in policy.CHECKS:
            fn(self.data)
        policy.runbook()

    def test_duplicate_env_key(self):
        with self.assertRaisesRegex(ValueError, "DUPLICATE_KEY"):
            policy.env_template("A=1\nA=2")

    def test_prefilled_input(self):
        self.inputs["QR_LAN_IAM_FQDN"] = "iam.example.invalid"
        self.rejected(policy.template_inputs, "INPUTS_MUST_BE_EMPTY")

    def test_missing_secret_reference(self):
        self.services["keycloak"]["environment"]["KC_DB_PASSWORD"] = "INSPECT_ONLY"
        self.rejected(policy.template_inputs, "SECRET_REFERENCE")

    def test_external_volume(self):
        self.compose["volumes"]["qr_iam_data"] = {"external":True}
        self.rejected(policy.isolation, "VOLUME_ISOLATION")

    def test_external_network(self):
        self.compose["networks"]["qr_iam_db"] = {"external":True}
        self.rejected(policy.isolation, "NETWORK_ISOLATION")

    def test_audit_port_collision(self):
        self.services["audit-service"]["ports"][0]["published"] = "18090"
        self.rejected(policy.port_map, "HOST_PORT")

    def test_public_bind(self):
        self.services["keycloak"]["ports"][0]["host_ip"] = "0.0.0.0"
        self.rejected(policy.port_map, "HOST_PORT")

    def test_origin_wildcard(self):
        self.backend["FRONTEND_ORIGIN"] = "*"
        self.rejected(policy.identity_policy, "BACKEND_IDENTITY")

    def test_geolocation_limited_to_web_origin(self):
        self.routes[2]["handle"][0]["response"]["set"]["Permissions-Policy"] = ["geolocation=*"]
        self.rejected(policy.proxy_policy, "STATIC_WEB_ROOT")

    def test_redirect_drift(self):
        self.identity["client"]["redirectUris"] = [policy.ORIGIN + "/*"]
        self.rejected(policy.identity_policy, "CLIENT_POLICY")

    def test_issuer_drift(self):
        self.backend["KEYCLOAK_ISSUER"] = policy.INTERNAL
        self.rejected(policy.identity_policy, "BACKEND_IDENTITY")

    def test_unverified_tls(self):
        self.routes[1]["handle"][0]["transport"]["tls"]["insecure_skip_verify"] = True
        self.rejected(policy.proxy_policy, "UPSTREAM_TLS")

    def test_cidr_removed(self):
        del self.routes[0]["match"][0]["remote_ip"]
        self.rejected(policy.proxy_policy, "LAN_ROUTE")

    def test_iam_admin_exposed(self):
        self.routes[1]["match"][0]["path"].append("/admin/*")
        self.rejected(policy.proxy_policy, "LAN_ROUTE")

    def test_fallback_permits_unknown_route(self):
        self.routes[-1]["handle"][0]["status_code"] = 200
        self.rejected(policy.proxy_policy, "DEFAULT_DENY")

    def test_auto_trust(self):
        self.identity["enrollment"]["linkedImpliesTrusted"] = True
        self.rejected(policy.identity_policy, "QR_POLICY")

    def test_public_input_boundaries(self):
        # Giá trị tổng hợp chỉ dùng trong bộ nhớ, không hỏi DNS, mạng hay filesystem runtime.
        sample = dict(QR_LAN_WEB_FQDN="web.qr.home.arpa", QR_LAN_IAM_FQDN="iam.qr.home.arpa",
                      QR_LAN_BIND_IPV4="10.253.91.4", QR_LAN_CLIENT_CIDR="10.253.91.0/24",
                      QR_LAN_PROXY_PEER="127.0.0.1", QR_LAN_RUNTIME_ROOT=(policy.ROOT/".local/qr-lan").as_posix())
        policy.public_inputs(sample)
        for delta in ({"QR_LAN_CLIENT_CIDR":"0.0.0.0/0"}, {"QR_LAN_BIND_IPV4":"10.253.92.4"},
                      {"QR_LAN_WEB_FQDN":sample["QR_LAN_IAM_FQDN"]}, {"QR_LAN_WEB_FQDN":"bad/extra"},
                      {"QR_LAN_PROXY_PEER":"0.0.0.0/0"}, {"QR_LAN_RUNTIME_ROOT":"X:/other/copy-dev"},
                      {"QR_LAN_AUDIT_TOKEN":"INSPECT_ONLY"}):
            with self.subTest(keys=list(delta)), self.assertRaises(ValueError):
                policy.public_inputs(dict(sample, **delta))


if __name__ == "__main__":
    unittest.main()

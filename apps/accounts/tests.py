from datetime import timedelta
import base64
import hashlib
import json
import re
import secrets
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlsplit

from django.contrib.auth import get_user_model
from django.contrib.sessions.models import Session
from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.utils import timezone

import github_login

WEB = "http://127.0.0.1:8000"
DESKTOP = "http://tauri.localhost"
PUBLIC = "https://lineae.aminiam.com"


@override_settings(CLIENT_ORIGINS=[WEB, DESKTOP, PUBLIC], GITHUB_CLIENT_ID="")
class AccountTests(TestCase):
    def setUp(self):
        cache.clear()
        self.credentials = {"username": "admin", "password": secrets.token_urlsafe(24)}
        self.admin = get_user_model().objects.create_user(**self.credentials, is_staff=True)

    def call(self, route, data=None, token="", origin=WEB, **headers):
        return self.client.post("/api/v1/account/" + route, data or {}, content_type="application/json",
                                HTTP_ORIGIN=origin, HTTP_AUTHORIZATION="Bearer " + token, **headers)

    def test_test_clients_only(self):
        for origin in (PUBLIC, DESKTOP, "http://localhost:9000"):
            self.assertEqual(self.call("login", self.credentials, origin=origin).status_code, 403)
        self.assertEqual(self.call("me", origin=PUBLIC, HTTP_X_LINEAE_TEST="desktop").status_code, 403)
        self.assertEqual(self.call("login", self.credentials, origin=DESKTOP,
                                   HTTP_X_LINEAE_TEST="desktop").status_code, 200)
        self.assertFalse(self.call("me").json()["github"])
        self.assertEqual(self.call("github/start").status_code, 404)

    @override_settings(COLLAB_ORIGIN=PUBLIC)
    def test_public_site_cannot_be_enabled_as_a_room(self):
        for action in ("login", "me", "resolve"):
            self.assertEqual(self.call(action, self.credentials, origin=PUBLIC).status_code, 403)

    @override_settings(COLLAB_ORIGIN="https://room.test")
    def test_room_requires_existing_active_account(self):
        origin = "https://room.test"
        for route in ("register", "signup", "github/start"):
            self.assertEqual(self.call(route, self.credentials, origin=origin).status_code, 404)
        self.assertEqual(self.call("login", {**self.credentials, "username": "unknown"}, origin=origin).status_code, 401)
        self.assertEqual(get_user_model().objects.count(), 1)
        token = self.call("login", self.credentials, origin=origin).json()["token"]
        self.assertEqual(self.call("me", token=token, origin=origin).status_code, 200)
        member = get_user_model().objects.create_user(username="member")
        lookup = {"username": member.username}
        self.assertEqual(self.call("resolve", lookup, token, origin).json(),
                         {"id": str(member.pk), "username": member.username})
        self.assertEqual(self.call("resolve", lookup, token, WEB).status_code, 404)
        self.assertEqual(self.call("resolve", lookup, origin=origin).status_code, 401)
        member.is_active = False
        member.save()
        self.assertEqual(self.call("resolve", lookup, token, origin).status_code, 404)
        self.admin.is_active = False
        self.admin.save()
        self.assertEqual(self.call("me", token=token, origin=origin).status_code, 401)
        self.assertEqual(self.call("login", self.credentials, origin=origin).status_code, 401)

    def test_session(self):
        self.assertEqual(self.call("register", self.credentials).status_code, 404)
        self.assertEqual(self.call("login", self.credentials, origin="https://other.test").status_code, 403)
        self.assertEqual(self.call("me").status_code, 401)
        result = self.call("login", self.credentials)
        self.assertEqual(result["Cache-Control"], "no-store")
        self.assertFalse(result.cookies)
        token = result.json()["token"]
        self.assertEqual(self.call("me", token=token).json()["user"],
                         {"username": "admin", "admin": True, "id": str(self.admin.pk)})
        self.admin.username = "renamed"
        self.admin.save(update_fields=["username"])
        self.assertEqual(self.call("me", token=token).json()["user"],
                         {"username": "renamed", "admin": True, "id": str(self.admin.pk)})
        self.assertEqual(self.call("logout", token=token).status_code, 200)
        self.assertEqual(self.call("me", token=token).status_code, 401)

    def test_expiry_and_password_change(self):
        token = self.call("login", self.credentials).json()["token"]
        Session.objects.update(expire_date=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.call("me", token=token).status_code, 401)
        token = self.call("login", self.credentials).json()["token"]
        self.admin.set_unusable_password()
        self.admin.save()
        self.assertEqual(self.call("me", token=token).status_code, 401)

    @patch("accounts.time", return_value=120)
    def test_throttle(self, _time):
        invalid = dict(self.credentials, password="wrong")
        for _ in range(10):
            self.assertEqual(self.call("login", invalid).status_code, 401)
        self.assertEqual(self.call("login", invalid).status_code, 429)

    def github_flow(self):
        flow = self.call("github/start").json()
        host = {"HTTP_HOST": github_login.HOST}
        launch = self.client.get("/api/v1/account/github/authorize/" + flow["state"], **host)
        params = parse_qs(urlsplit(launch.url).query)
        self.assertEqual(params["code_challenge_method"], ["S256"])
        self.assertEqual(params["redirect_uri"], [github_login.REDIRECT])
        query = {"code": "example-code", "state": flow["state"]}
        self.assertEqual(Client().get(github_login.CALLBACK, query, **host).status_code, 400)
        response = self.client.get(github_login.CALLBACK, query, **host)
        self.assertEqual(response.status_code, 302)
        self.assertNotIn(flow["ticket"], response.url)
        self.assertNotIn(query["code"], response.url)
        self.assertTrue(response.url.startswith(WEB + "/account-return.html#" + flow["state"] + "."))
        flow["receipt"] = re.fullmatch(r"[0-9a-f]{64}\.([a-f0-9]{16})", urlsplit(response.url).fragment)[1]
        self.assertEqual(self.client.get(github_login.CALLBACK, query, **host).status_code, 400)
        return flow, params["code_challenge"][0]

    @override_settings(GITHUB_CLIENT_ID="test-client", GITHUB_CLIENT_SECRET="test-only",
                       GITHUB_BINDINGS={"72": 1})
    @patch("github_login.github_user_id")
    def test_github_cancellation_and_expiry(self, remote):
        host = {"HTTP_HOST": github_login.HOST}
        for cancel in (False, True):
            flow = self.call("github/start", origin=DESKTOP, HTTP_X_LINEAE_TEST="desktop").json()
            self.client.get("/api/v1/account/github/authorize/" + flow["state"], **host)
            query = {"state": flow["state"], "code": "example-code"}
            if cancel:
                query["error"] = "access_denied"
            response = self.client.get(github_login.CALLBACK, query, **host)
            self.assertEqual(response.status_code, 200)
            receipt = re.search("<code>(.*?)</code>", response.content.decode())[1]
            if cancel:
                self.assertEqual(receipt, "")
                continue
            self.assertRegex(receipt, "^[a-f0-9]{16}$")
            cache.delete("flow:" + flow["state"])
            self.assertEqual(self.call("github/finish", dict(flow, receipt=receipt), origin=DESKTOP,
                                       HTTP_X_LINEAE_TEST="desktop").status_code, 401)
        remote.assert_not_called()
        self.assertFalse(Session.objects.exists())

    @override_settings(GITHUB_CLIENT_ID="test-client", GITHUB_CLIENT_SECRET="test-only")
    @patch("github_login.build_opener")
    def test_github_bound_id_only(self, build):
        def reply(data):
            result = MagicMock()
            result.__enter__.return_value.read.return_value = json.dumps(data).encode()
            return result

        remote = build.return_value.open
        remote.side_effect = [reply({"access_token": "mock-provider-token", "scope": ""}),
                              reply({"id": 72, "login": "different-name"})]
        with self.settings(GITHUB_BINDINGS={"72": self.admin.pk}):
            flow, challenge = self.github_flow()
            invalid = dict(flow, ticket=secrets.token_hex(32))
            self.assertEqual(self.call("github/finish", invalid).status_code, 401)
            self.assertEqual(self.call("github/finish", flow, origin=DESKTOP,
                                       HTTP_X_LINEAE_TEST="desktop").status_code, 401)
            remote.assert_not_called()
            result = self.call("github/finish", flow)
            self.assertEqual(result.status_code, 200)
            self.assertNotIn(b"mock-provider-token", result.content)
            verifier = parse_qs(remote.call_args_list[0].args[0].data)[b"code_verifier"][0]
            digest = hashlib.sha256(verifier).digest()
            self.assertEqual(base64.urlsafe_b64encode(digest).decode().rstrip("="), challenge)
            token = result.json()["token"]
            self.assertEqual(self.call("me", token=token).json()["user"]["id"], str(self.admin.pk))
            self.assertEqual(self.call("github/finish", flow).status_code, 401)
            self.assertEqual(self.call("logout", token=token).status_code, 200)
            self.assertEqual(self.call("me", token=token).status_code, 401)
            remote.side_effect = [reply({"access_token": "mock-provider-token"}),
                                  reply({"id": 73, "login": "admin"})]
            self.assertEqual(self.call("github/finish", self.github_flow()[0]).status_code, 401)
            self.assertEqual(get_user_model().objects.count(), 1)
            self.assertFalse(Session.objects.exists())

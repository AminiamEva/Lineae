from datetime import timedelta
import secrets
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.sessions.models import Session
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone


@override_settings(CLIENT_ORIGINS=["https://editor.test"])
class AccountTests(TestCase):
    def setUp(self):
        cache.clear()
        self.credentials = {"username": "admin", "password": secrets.token_urlsafe(24)}
        self.admin = get_user_model().objects.create_user(**self.credentials, is_staff=True)

    def call(self, route, data=None, token="", origin="https://editor.test"):
        return self.client.post("/api/v1/account/" + route, data or {}, content_type="application/json",
                                HTTP_ORIGIN=origin, HTTP_AUTHORIZATION="Bearer " + token)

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

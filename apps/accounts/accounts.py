import json
import re
from functools import wraps
from time import time

from django.conf import settings
from django.contrib.auth import authenticate, get_user, get_user_model, login, logout
from django.contrib.sessions.backends.db import SessionStore
from django.core.cache import cache
from django.core.exceptions import RequestDataTooBig
from django.http import JsonResponse
from django.urls import path
from django.views.decorators.http import require_POST

import github_login

DESKTOP_TEST = {"http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"}
TEST_ORIGINS = github_login.WEB_TEST | DESKTOP_TEST


def client_boundary(view):
    # No ambient credentials. Only explicit bearer sessions are accepted.
    def handle(request):
        host = request.get_host()
        if request.method == "GET" and request.path.startswith("/api/v1/account/github/"):
            if host != github_login.HOST or not github_login.enabled():
                return JsonResponse({}, status=404)
            response = view(request)
            response["Cache-Control"] = "no-store"
            response["Referrer-Policy"] = "no-referrer"
            response["X-Frame-Options"] = "DENY"
            return response
        origin = request.headers.get("Origin")
        if origin == "https://lineae.aminiam.com":
            return JsonResponse({}, status=403)
        shared = origin and origin == settings.COLLAB_ORIGIN
        if shared:
            if request.path not in {"/api/v1/account/login", "/api/v1/account/me", "/api/v1/account/logout",
                                    "/api/v1/account/resolve"}:
                return JsonResponse({}, status=404)
        elif origin not in settings.CLIENT_ORIGINS or origin not in TEST_ORIGINS:
            return JsonResponse({}, status=403)
        if request.method == "OPTIONS":
            response = JsonResponse({})
            response["Access-Control-Allow-Methods"] = "POST"
            response["Access-Control-Allow-Headers"] = "Authorization, Content-Type, X-Lineae-Test"
        elif origin in DESKTOP_TEST and request.headers.get("X-Lineae-Test") != "desktop":
            return JsonResponse({}, status=403)
        elif request.content_type != "application/json":
            response = JsonResponse({}, status=415)
        else:
            response = view(request)
        response["Access-Control-Allow-Origin"] = origin
        response["Vary"] = "Origin"
        response["Cache-Control"] = "no-store"
        return response

    return handle


def identity(user):
    return {"id": str(user.pk), "username": user.get_username(), "admin": user.is_staff}


def issue_session(request, user):
    request.session = SessionStore()
    login(request, user)
    request.session.save()
    return JsonResponse({"user": identity(user), "token": request.session.session_key,
                         "expiresIn": request.session.get_expiry_age()})


@require_POST
def sign_in(request):
    try:
        data = json.loads(request.body.decode("utf-8"))
    except (ValueError, RecursionError, RequestDataTooBig):
        return JsonResponse({}, status=400)
    if not isinstance(data, dict) or set(data) != {"username", "password"}:
        return JsonResponse({}, status=400)
    username, password = data["username"], data["password"]
    if not (isinstance(username, str) and 0 < len(username) <= 150 and
            isinstance(password, str) and 0 < len(password) <= 1024):
        return JsonResponse({}, status=400)
    try:
        username.encode()
        password.encode()
    except UnicodeError:
        return JsonResponse({}, status=400)

    # Bound expensive password checks even for invented usernames. This small
    # deployment has one worker, so the budget is global.
    key = f"login:{int(time()) // 60}"
    cache.add(key, 0, 120)
    if cache.incr(key) > 10:
        return JsonResponse({}, status=429)
    user = authenticate(request, username=username, password=password)
    if user is None:
        return JsonResponse({}, status=401)
    return issue_session(request, user)


def authenticated(view):
    @wraps(view)
    def check(request):
        match = re.fullmatch(r"Bearer ([a-z0-9]{32})", request.headers.get("Authorization", ""))
        if not match:
            github = request.headers.get("Origin") != settings.COLLAB_ORIGIN and github_login.enabled()
            return JsonResponse({"github": github}, status=401)
        request.session = SessionStore(session_key=match[1])
        request.user = get_user(request)
        if not request.user.is_authenticated:
            return JsonResponse({}, status=401)
        return view(request)

    return check


@require_POST
@authenticated
def session(request):
    return JsonResponse({"user": identity(request.user)})


@require_POST
@authenticated
def resolve_member(request):
    # Loopback collaboration service only. Never proxy this route to the client.
    if not settings.COLLAB_ORIGIN or request.headers.get("Origin") != settings.COLLAB_ORIGIN:
        return JsonResponse({}, status=404)
    try:
        name = json.loads(request.body)["username"]
        if not isinstance(name, str) or not 0 < len(name) <= 150:
            raise ValueError
        name.encode()
    except (ValueError, KeyError, TypeError, RecursionError, RequestDataTooBig):
        return JsonResponse({}, status=400)
    user = get_user_model().objects.filter(username=name, is_active=True).first()
    if not user:
        return JsonResponse({}, status=404)
    return JsonResponse({"id": str(user.pk), "username": user.get_username()})


@require_POST
@authenticated
def sign_out(request):
    logout(request)
    return JsonResponse({})


urlpatterns = [
    path("api/v1/account/github/start", github_login.start),
    path("api/v1/account/github/authorize/<str:state>", github_login.authorize),
    path("api/v1/account/github/callback", github_login.callback),
    path("api/v1/account/github/finish", github_login.finish, {"issue_session": issue_session}),
    path("api/v1/account/login", sign_in),
    path("api/v1/account/me", session),
    path("api/v1/account/resolve", resolve_member),
    path("api/v1/account/logout", sign_out),
]

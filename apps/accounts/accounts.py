import json
import re
from functools import wraps
from time import time

from django.conf import settings
from django.contrib.auth import authenticate, get_user, login, logout
from django.contrib.sessions.backends.db import SessionStore
from django.core.cache import cache
from django.core.exceptions import RequestDataTooBig
from django.http import JsonResponse
from django.urls import path
from django.views.decorators.http import require_POST


def client_boundary(view):
    # No ambient credentials. Only explicit bearer sessions are accepted.
    def handle(request):
        request.get_host()
        origin = request.headers.get("Origin")
        if not origin or origin not in settings.CLIENT_ORIGINS:
            return JsonResponse({}, status=403)
        if request.method == "OPTIONS":
            response = JsonResponse({})
            response["Access-Control-Allow-Methods"] = "POST"
            response["Access-Control-Allow-Headers"] = "Authorization, Content-Type"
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
    # deployment has one worker and one account, so the budget is global.
    key = f"login:{int(time()) // 60}"
    cache.add(key, 0, 120)
    if cache.incr(key) > 10:
        return JsonResponse({}, status=429)
    user = authenticate(request, username=username, password=password)
    if user is None:
        return JsonResponse({}, status=401)
    request.session = SessionStore()
    login(request, user)
    request.session.save()
    return JsonResponse({"user": identity(user), "token": request.session.session_key,
                         "expiresIn": request.session.get_expiry_age()})


def authenticated(view):
    @wraps(view)
    def check(request):
        match = re.fullmatch(r"Bearer ([a-z0-9]{32})", request.headers.get("Authorization", ""))
        if not match:
            return JsonResponse({}, status=401)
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
def sign_out(request):
    logout(request)
    return JsonResponse({})


urlpatterns = [
    path("api/v1/account/login", sign_in),
    path("api/v1/account/me", session),
    path("api/v1/account/logout", sign_out),
]

"""GitHub OAuth for a trusted loopback test client. Single worker, just like the login limiter."""
import base64
import hashlib
import json
import re
import secrets
from http.client import HTTPException
from time import time
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.exceptions import RequestDataTooBig
from django.http import HttpResponse, HttpResponseRedirect, JsonResponse
from django.utils.html import format_html
from django.views.decorators.http import require_GET, require_POST

HOST = "127.0.0.1:18743"
WEB_TEST = {"http://127.0.0.1:8000", "http://localhost:8000"}
CALLBACK = "/api/v1/account/github/callback"
REDIRECT = "http://" + HOST + CALLBACK
TTL = 300


def enabled():
    return bool(settings.GITHUB_CLIENT_ID and settings.GITHUB_CLIENT_SECRET and settings.GITHUB_BINDINGS)


@require_POST
def start(request):
    if not enabled():
        return JsonResponse({}, status=404)
    key = f"github:start:{int(time()) // 60}"
    cache.add(key, 0, 120)
    if cache.incr(key) > 10:
        return JsonResponse({}, status=429)
    state = secrets.token_hex(32)
    ticket = secrets.token_hex(32)
    flow = {"origin": request.headers["Origin"], "ticket": ticket,
            "verifier": secrets.token_urlsafe(32), "browser": secrets.token_hex(32)}
    cache.set("flow:" + state, flow, TTL)
    return JsonResponse({"state": state, "ticket": ticket})


@require_GET
def authorize(request, state):
    flow = cache.get("flow:" + state) if re.fullmatch("[a-f0-9]{64}", state) else None
    if not flow or not cache.add("opened:" + state, True, TTL):
        return HttpResponse("Sign-in expired.", status=400)
    digest = hashlib.sha256(flow["verifier"].encode()).digest()
    params = urlencode({
        "client_id": settings.GITHUB_CLIENT_ID, "state": state, "redirect_uri": REDIRECT,
        "scope": "", "code_challenge_method": "S256",
        "code_challenge": base64.urlsafe_b64encode(digest).decode().rstrip("="),
    })
    response = HttpResponseRedirect("https://github.com/login/oauth/authorize?" + params)
    response.set_cookie("gh_" + state, flow["browser"], max_age=TTL, httponly=True,
                        samesite="Lax", path=CALLBACK)
    return response


@require_GET
def callback(request):
    state = request.GET.get("state", "")
    flow = cache.get("flow:" + state) if re.fullmatch("[a-f0-9]{64}", state) else None
    if not flow or not secrets.compare_digest(
        request.COOKIES.get("gh_" + state, "").encode(), flow["browser"].encode()
    ):
        return HttpResponse("Invalid or expired sign-in.", status=400)
    # Only the initiating editor holds the ticket. The callback returns a second,
    # single-use proof to that window, never a GitHub or Lineae access token.
    receipt = secrets.token_hex(8)
    code = request.GET.get("code", "")
    if request.GET.get("error") or not re.fullmatch(r"[a-zA-Z0-9._-]{1,512}", code):
        code = ""
    if not cache.add("result:" + state, (receipt, code), TTL):
        return HttpResponse("Sign-in already handled.", status=400)
    if flow["origin"] in WEB_TEST:
        # The opener can be severed by COOP. Return to the exact testing origin
        # and deliver the receipt via BroadcastChannel, outside the request URL.
        response = HttpResponseRedirect(
            flow["origin"] + "/account-return.html#" + state + "." + receipt + ("" if code else ".cancel")
        )
    else:
        response = HttpResponse(format_html(
            '<!doctype html><meta charset="utf-8"><title>Lineae</title>'
            '<main><h1>Lineae</h1><p>{}</p><code>{}</code></main>',
            "Enter this code only in your own Lineae window."
            if code else "GitHub sign-in cancelled. Return to Lineae.",
            receipt if code else "",
        ))
        response["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    response.delete_cookie("gh_" + state, path=CALLBACK)
    return response


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def github_user_id(code, verifier):
    opener = build_opener(ProxyHandler({}), NoRedirect())
    data = urlencode({"client_id": settings.GITHUB_CLIENT_ID, "client_secret": settings.GITHUB_CLIENT_SECRET,
                      "redirect_uri": REDIRECT, "code": code, "code_verifier": verifier}).encode()
    request = Request("https://github.com/login/oauth/access_token", data, {"Accept": "application/json"})
    with opener.open(request, timeout=5) as response:
        result = json.loads(response.read(65536))
    token = result.get("access_token") if isinstance(result, dict) else None
    if not isinstance(token, str) or not token or result.get("scope") or result.get("error"):
        return None
    request = Request("https://api.github.com/user", headers={
        "Accept": "application/vnd.github+json", "Authorization": "Bearer " + token,
        "User-Agent": "Lineae-Accounts",
    })
    with opener.open(request, timeout=5) as response:
        user = json.loads(response.read(65536))
    uid = user.get("id") if isinstance(user, dict) else None
    return str(uid) if type(uid) is int and uid > 0 else None


@require_POST
def finish(request, issue_session):
    if not enabled():
        return JsonResponse({}, status=404)
    try:
        data = json.loads(request.body.decode())
    except (ValueError, RecursionError, RequestDataTooBig):
        return JsonResponse({}, status=400)
    if not isinstance(data, dict) or any(
        not isinstance(data.get(k), str) or not re.fullmatch("[0-9a-f]{%d}" % size, data[k])
        for k, size in (("state", 64), ("ticket", 64), ("receipt", 16))
    ):
        return JsonResponse({}, status=400)
    state = data["state"]
    flow = cache.get("flow:" + state)
    receipt, code = cache.get("result:" + state, ("", ""))
    if (not flow or flow["origin"] != request.headers["Origin"]
            or not secrets.compare_digest(flow["ticket"], data["ticket"])
            or not secrets.compare_digest(receipt, data["receipt"])
            or not cache.delete("flow:" + state)):
        return JsonResponse({}, status=401)
    cache.delete("result:" + state)
    if not code:
        return JsonResponse({}, status=403)
    try:
        uid = github_user_id(code, flow["verifier"])
    except (OSError, HTTPException, ValueError, RecursionError):
        return JsonResponse({}, status=502)
    pk = settings.GITHUB_BINDINGS.get(uid)
    user = get_user_model().objects.filter(pk=pk, is_active=True).first() if pk else None
    if not user:
        return JsonResponse({}, status=401)
    return issue_session(request, user)

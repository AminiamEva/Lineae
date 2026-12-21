import os
from pathlib import Path

STATE = Path(os.environ["LINEAE_STATE"]).resolve()
SECRET_KEY = (STATE / "secret").read_text().strip()
if len(SECRET_KEY) < 50:
    raise ValueError("Generate a private Django secret before starting Lineae Accounts")

ALLOWED_HOSTS = os.environ.get("LINEAE_HOSTS", "127.0.0.1 localhost").split()
CLIENT_ORIGINS = os.environ.get("LINEAE_ORIGINS", "").split()
ROOT_URLCONF = "accounts"
INSTALLED_APPS = ["django.contrib.auth", "django.contrib.contenttypes", "django.contrib.sessions"]
DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": STATE / "accounts.sqlite3"}}
MIDDLEWARE = ["django.middleware.security.SecurityMiddleware", "accounts.client_boundary"]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 14}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]
SESSION_COOKIE_AGE = 3600
DATA_UPLOAD_MAX_MEMORY_SIZE = 4096
USE_TZ = True
DEBUG = False

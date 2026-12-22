"""Run once as the service user, with the same environment as Gunicorn."""
import getpass
import sys

import django
from django.contrib.auth import get_user_model, password_validation

django.setup()
User = get_user_model()
admin = User(username="admin", is_staff=True)
if User.objects.filter(username=admin.username).exists():
    sys.exit("Administrator already exists. Use django changepassword instead.")
if not sys.stdin.isatty():
    sys.exit("Use an interactive terminal.")
password = getpass.getpass("Administrator password: ")
if not password or password != getpass.getpass("Confirm password: "):
    sys.exit("Password confirmation failed.")
password_validation.validate_password(password, admin)
admin.set_password(password)
admin.save(force_insert=True)
print("Administrator created.")

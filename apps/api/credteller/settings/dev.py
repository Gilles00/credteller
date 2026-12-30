"""Settings for `pnpm api:dev`, with the development database on the same machine (scripts/dev-db.sh)."""

import os
import secrets

from credteller.messages.development import Page
from credteller.settings.base import *  # noqa: F403
from credteller.settings.base import MIDDLEWARE as OF_THE_API
from credteller.settings.env import APPS, Env, database_from_url

# No secret is needed to develop. The address can be changed with the variable DATABASE_URL.
env = Env({"DATABASE_URL": "postgresql://credteller_api@127.0.0.1:5433/postgres", **os.environ})

DEBUG = True
ALLOWED_HOSTS = ["127.0.0.1", "localhost"]
SECRET_KEY = secrets.token_urlsafe(50)  # A new one each time; nothing outside this machine uses it.
DATABASES = {"default": database_from_url(env, "DATABASE_URL", pool_max_size=2)}

# The browser tests have the apps on ports of their own (scripts/e2e-api.sh).
if "APP_ORIGINS" in os.environ:
    APP_ORIGINS = dict(zip(APPS, os.environ["APP_ORIGINS"].split(), strict=True))

# Emails go nowhere, and are shown on http://localhost:8000/dev/email.
EMAIL_CARRIERS = [Page()]
ROOT_URLCONF = "credteller.urls_dev"
MIDDLEWARE = ["credteller.messages.development.ShowStyles", *OF_THE_API]

env.check()

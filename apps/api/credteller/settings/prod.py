"""Settings on Vercel: staging and production, each its own Vercel project. Values come only from Vercel's variables."""

from credteller.settings.base import *  # noqa: F403
from credteller.settings.env import Env, database_from_url

env = Env()

APP_ENV = env.required("APP_ENV")
if APP_ENV not in {"staging", "production"}:
    env.problem("APP_ENV must be staging or production")
APP_VERSION = env.optional("APP_VERSION", "unknown")  # The commit, from the deploy workflow.

SECRET_KEY = env.required("DJANGO_SECRET_KEY", min_length=50)
DATABASES = {"default": database_from_url(env, "DATABASE_URL", pool_max_size=4)}

# Exact host names only.
ALLOWED_HOSTS = env.items("DJANGO_ALLOWED_HOSTS")
if not ALLOWED_HOSTS or any("*" in host or host.startswith(".") for host in ALLOWED_HOSTS):
    env.problem("DJANGO_ALLOWED_HOSTS must list exact host names")

# Vercel ends the HTTPS connection and sets this header itself.
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

env.check()

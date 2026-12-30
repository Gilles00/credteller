"""Settings on Vercel: staging and production, each its own Vercel project. Values come only from Vercel's variables."""

from credteller.settings.base import *  # noqa: F403
from credteller.settings.env import Env, carriers_from, database_from_url, origins_from, sentry_from_url

MIN_KEY_LENGTH = 32
MIN_SECRET_LENGTH = 50

env = Env()

APP_ENV = env.required("APP_ENV")
if APP_ENV not in {"staging", "production"}:
    env.problem("APP_ENV must be staging or production")
APP_VERSION = env.optional("APP_VERSION", "unknown")  # The commit, from the deploy workflow.

SECRET_KEY = env.required("DJANGO_SECRET_KEY", min_length=MIN_SECRET_LENGTH)
# The one before, while the key is being changed, so that a code that is on its way still works.
SECRET_KEY_FALLBACKS = env.items("DJANGO_SECRET_KEY_OLD")
if any(len(key) < MIN_SECRET_LENGTH for key in SECRET_KEY_FALLBACKS):
    env.problem(f"DJANGO_SECRET_KEY_OLD must be at least {MIN_SECRET_LENGTH} characters")
DATABASES = {"default": database_from_url(env, "DATABASE_URL", pool_max_size=4)}

# Exact host names only.
ALLOWED_HOSTS = env.items("DJANGO_ALLOWED_HOSTS")
if not ALLOWED_HOSTS or any("*" in host or host.startswith(".") for host in ALLOWED_HOSTS):
    env.problem("DJANGO_ALLOWED_HOSTS must list exact host names")

# Vercel ends the HTTPS connection and sets this header itself.
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

# Vercel's Python runtime puts the address that Vercel itself saw here. Never a header, because Python reads x_a and x-a
# as one name.
VISITOR_ADDRESS_META = "REMOTE_ADDR"
# The same key as VISITOR_SIGNING_KEY of the three apps. Two, with a comma between them, while it is being changed.
VISITOR_SIGNING_KEYS = env.items("VISITOR_SIGNING_KEYS")
if not VISITOR_SIGNING_KEYS or any(len(key) < MIN_KEY_LENGTH for key in VISITOR_SIGNING_KEYS):
    env.problem(f"VISITOR_SIGNING_KEYS must have keys of at least {MIN_KEY_LENGTH} characters")
# The same key as job_signing_key in Supabase's vault, and never one of the apps'. Two while it is being changed.
JOB_SIGNING_KEYS = env.items("JOB_SIGNING_KEYS")
if not JOB_SIGNING_KEYS or any(len(key) < MIN_KEY_LENGTH for key in JOB_SIGNING_KEYS):
    env.problem(f"JOB_SIGNING_KEYS must have keys of at least {MIN_KEY_LENGTH} characters")
if set(JOB_SIGNING_KEYS) & set(VISITOR_SIGNING_KEYS):
    env.problem("JOB_SIGNING_KEYS must not have a key of VISITOR_SIGNING_KEYS")

# Staging works without it, so that a first deployment can come before the account. Real lenders need us to know.
SENTRY = sentry_from_url(env, "SENTRY_DSN")
if SENTRY is None and APP_ENV == "production":
    env.problem("SENTRY_DSN is not set")

# Where the buttons in emails lead. The deployment hands it on from GitHub, like APP_VERSION.
APP_ORIGINS = origins_from(env, "APP_ORIGINS")
# Staging works without a company, for the same reason. Real people need two: a code has to arrive when one is down.
EMAIL_CARRIERS = carriers_from(env)
EMAIL_ONLY_TO = frozenset(env.items("EMAIL_ONLY_TO")) if APP_ENV != "production" else None
if APP_ENV == "production" and len(EMAIL_CARRIERS) < 2:  # noqa: PLR2004
    env.problem("EMAIL_CARRIERS must name two companies")
if APP_ENV == "production" and env.items("EMAIL_ONLY_TO"):
    env.problem("EMAIL_ONLY_TO is for staging")
if any(address != address.lower() or "+" in address for address in EMAIL_ONLY_TO or ()):
    env.problem("EMAIL_ONLY_TO must have addresses in small letters, without a +")

env.check()

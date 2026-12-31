"""Settings shared by every environment. What differs lives in dev.py, test.py and prod.py.

Django keeps no tables of its own: no auth, admin, sessions or contenttypes apps, and no Django migrations. The SQL
files in supabase/migrations own the database (docs/architecture/database.md).
"""

from pathlib import Path

from credteller.messages.carriers import Carrier
from credteller.settings.env import Sentry

BASE_DIR = Path(__file__).resolve().parent.parent.parent

DEBUG = False
ALLOWED_HOSTS: list[str] = []

INSTALLED_APPS = ["rest_framework", "drf_spectacular", "credteller.core"]

MIDDLEWARE = [
    "credteller.core.headers.RequestContextMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "credteller.core.headers.ApiHeadersMiddleware",
    "credteller.core.headers.RequestGuardMiddleware",
]

ROOT_URLCONF = "credteller.urls"
WSGI_APPLICATION = "credteller.wsgi.application"
TEMPLATES: list[dict[str, object]] = []

LANGUAGE_CODE = "en"
USE_I18N = False
# Times are stored and sent in UTC; screens show Africa/Kampala.
TIME_ZONE = "UTC"
USE_TZ = True

APPEND_SLASH = False
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# A request body above 1 MB is refused. Files go straight to storage through a signed link, never through the API.
API_MAX_BODY_BYTES = 1_048_576
DATA_UPLOAD_MAX_MEMORY_SIZE = API_MAX_BODY_BYTES

SECURE_HSTS_SECONDS = 63_072_000
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"

# Warnings of `manage.py check --deploy` that don't apply:
# - W002: X-Frame-Options is set by ApiHeadersMiddleware.
# - W003: our own check of where a request comes from replaces Django's form token (docs/architecture/sign-in.md).
# - W008: Vercel turns HTTP into HTTPS before a request reaches Django.
SILENCED_SYSTEM_CHECKS = ["security.W002", "security.W003", "security.W008"]

REST_FRAMEWORK = {
    # Closed by default: a view that says nothing can't be opened by anyone. Sign-in arrives with M1.
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_PERMISSION_CLASSES": ["credteller.core.permissions.DenyAll"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["credteller.core.parsers.PlainJsonParser"],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "credteller.core.errors.exception_handler",
    "DEFAULT_METADATA_CLASS": None,
    "UNAUTHENTICATED_USER": None,
    "UNAUTHENTICATED_TOKEN": None,  # nosec B105
    "TEST_REQUEST_DEFAULT_FORMAT": "json",
}

SPECTACULAR_SETTINGS = {
    "TITLE": "CredTeller API",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    # One name for what several fields can be. Without it there is a warning, and that stops the build on Vercel.
    "ENUM_NAME_OVERRIDES": {
        "HealthStatus": ["ok", "unavailable"],
        "Level": ["no", "see", "change"],
        "YesOrNo": ["no", "change"],
        "OnlyToSee": ["no", "see"],
    },
}

# Which environment this is: development, test, staging or production. Shown by GET /v1/health.
APP_ENV = "development"
APP_VERSION = "dev"

# Where the address of whoever calls the API stands, and the keys with which the apps sign their visitor's address
# (credteller/core/visitor.py). Without keys no app is believed.
VISITOR_ADDRESS_META = "REMOTE_ADDR"
VISITOR_SIGNING_KEYS: list[str] = []
# The keys with which the clock signs its calls (credteller/core/jobs.py). Without keys no call is answered.
JOB_SIGNING_KEYS: list[str] = []
# Where errors are told (credteller/core/problems.py). None: only in the log.
SENTRY: Sentry | None = None

# The companies that carry our email, the first one first. Without any, a message says that it wasn't sent.
EMAIL_CARRIERS: list[Carrier] = []
# On staging: the only addresses that get an email. None: everyone.
EMAIL_ONLY_TO: frozenset[str] | None = None
# Where the button in an email leads: the address of each app. On this machine they have these ports.
APP_ORIGINS = {"web": "http://localhost:3000", "lender": "http://localhost:3001", "console": "http://localhost:3002"}

LOGGING_CONFIG = None  # credteller.core.logging sets logging up once.

"""Settings for pytest. Database tests sign in as credteller_api, like production; conftest.py gives it a password."""

import secrets

from credteller.settings.base import *  # noqa: F403

ALLOWED_HOSTS = ["testserver"]
SECRET_KEY = secrets.token_urlsafe(50)
VISITOR_SIGNING_KEYS = [secrets.token_urlsafe(32), secrets.token_urlsafe(32)]
JOB_SIGNING_KEYS = [secrets.token_urlsafe(32), secrets.token_urlsafe(32)]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": "postgres",
        "USER": "credteller_api",
        "PASSWORD": "",  # nosec B105
        "HOST": "127.0.0.1",
        "PORT": "54322",
        "CONN_MAX_AGE": 0,
        "ATOMIC_REQUESTS": False,
        "OPTIONS": {
            "sslmode": "disable",
            "connect_timeout": 5,
            "prepare_threshold": None,
            # Two connections shared by many requests, as on the pooler.
            "pool": {"min_size": 0, "max_size": 2, "timeout": 10, "max_idle": 60},
        },
        "TEST": {"NAME": "postgres"},
    }
}

APP_ENV = "test"
APP_VERSION = "test"

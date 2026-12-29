import importlib
import sys

import pytest
from django.core.exceptions import ImproperlyConfigured

GOOD = {
    "APP_ENV": "staging",
    "DJANGO_SECRET_KEY": "k" * 50,
    "DJANGO_ALLOWED_HOSTS": "api.staging.credteller.test",
    "VISITOR_SIGNING_KEYS": "v" * 32,
    "JOB_SIGNING_KEYS": "j" * 32,
    "DATABASE_URL": "postgresql://credteller_api.abcdefghijklmnopqrst:pw@pooler.supabase.test:6543/postgres",
}

SENTRY = f"https://{'a' * 32}@o1.ingest.us.sentry.io/7"


def load(monkeypatch: pytest.MonkeyPatch, **changes: str) -> object:
    for name in (*GOOD, "SENTRY_DSN"):
        monkeypatch.delenv(name, raising=False)
    for name, value in {**GOOD, **changes}.items():
        monkeypatch.setenv(name, value)
    sys.modules.pop("credteller.settings.prod", None)
    return importlib.import_module("credteller.settings.prod")


def test_production_settings_are_strict(monkeypatch: pytest.MonkeyPatch) -> None:
    prod = load(monkeypatch)
    assert prod.DEBUG is False  # type: ignore[attr-defined]
    assert prod.VISITOR_ADDRESS_META == "HTTP_X_FORWARDED_FOR"  # type: ignore[attr-defined]
    assert prod.VISITOR_SIGNING_KEYS == ["v" * 32]  # type: ignore[attr-defined]
    assert prod.JOB_SIGNING_KEYS == ["j" * 32]  # type: ignore[attr-defined]
    options = prod.DATABASES["default"]["OPTIONS"]  # type: ignore[attr-defined]
    assert options["sslmode"] == "verify-full"
    assert options["prepare_threshold"] is None


@pytest.mark.parametrize(
    ("changes", "problem"),
    [
        ({"DJANGO_SECRET_KEY": "short"}, "DJANGO_SECRET_KEY must be at least"),
        ({"DJANGO_ALLOWED_HOSTS": "*"}, "exact host names"),
        ({"DJANGO_ALLOWED_HOSTS": ""}, "exact host names"),
        ({"VISITOR_SIGNING_KEYS": ""}, "VISITOR_SIGNING_KEYS must have"),
        ({"VISITOR_SIGNING_KEYS": "v" * 32 + ",short"}, "VISITOR_SIGNING_KEYS must have"),
        ({"JOB_SIGNING_KEYS": ""}, "JOB_SIGNING_KEYS must have"),
        ({"JOB_SIGNING_KEYS": "j" * 32 + ",short"}, "JOB_SIGNING_KEYS must have"),
        ({"JOB_SIGNING_KEYS": "j" * 32 + "," + "v" * 32}, "must not have a key of VISITOR_SIGNING_KEYS"),
        ({"APP_ENV": "production"}, "SENTRY_DSN is not set"),
        ({"SENTRY_DSN": SENTRY.replace(".us.", ".de.")}, "in the US"),
        ({"SENTRY_DSN": SENTRY.replace("https", "http")}, "in the US"),
        ({"SENTRY_DSN": SENTRY.replace("sentry.io", "sentry.io.evil.test")}, "in the US"),
        ({"APP_ENV": "prod"}, "APP_ENV must be"),
        ({"APP_ENV": "preview"}, "APP_ENV must be"),
        ({"DATABASE_URL": GOOD["DATABASE_URL"] + "?sslmode=disable"}, "weaker sslmode"),
        ({"DATABASE_URL": GOOD["DATABASE_URL"].replace("6543", "5432")}, "transaction pooler"),
        ({"DATABASE_URL": GOOD["DATABASE_URL"].replace("credteller_api", "postgres")}, "sign in as credteller_api"),
    ],
)
def test_a_weak_setting_stops_the_deployment(
    monkeypatch: pytest.MonkeyPatch, changes: dict[str, str], problem: str
) -> None:
    with pytest.raises(ImproperlyConfigured, match=problem) as error:
        load(monkeypatch, **changes)
    assert ":pw@" not in str(error.value)
    assert "a" * 32 not in str(error.value)


def test_where_errors_are_told(monkeypatch: pytest.MonkeyPatch) -> None:
    assert load(monkeypatch).SENTRY is None  # type: ignore[attr-defined]
    to = load(monkeypatch, APP_ENV="production", SENTRY_DSN=SENTRY).SENTRY  # type: ignore[attr-defined]
    assert (to.key, to.host, to.project) == ("a" * 32, "o1.ingest.us.sentry.io", "7")

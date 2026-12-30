import importlib
import json
import os
import shlex
import subprocess
import sys
from pathlib import Path

import pytest
from django.core.exceptions import ImproperlyConfigured

GOOD = {
    "APP_ENV": "staging",
    "DJANGO_SECRET_KEY": "k" * 50,
    "DJANGO_ALLOWED_HOSTS": "api.staging.credteller.test",
    "VISITOR_SIGNING_KEYS": "v" * 32,
    "JOB_SIGNING_KEYS": "j" * 32,
    "APP_ORIGINS": "https://web.test https://lender.test https://console.test",
    "DATABASE_URL": "postgresql://credteller_api.abcdefghijklmnopqrst:pw@pooler.supabase.test:6543/postgres",
}

EMAIL = {"EMAIL_CARRIERS": "mailjet,brevo", "EMAIL_FROM": "no-reply@credteller.test"}
EMAIL |= {"EMAIL_KEY_BREVO": "b" * 40, "EMAIL_KEY_MAILJET": "m" * 32 + ":" + "n" * 32}
SENTRY = f"https://{'a' * 32}@o1.ingest.us.sentry.io/7"


def load(monkeypatch: pytest.MonkeyPatch, **changes: str) -> object:
    for name in (*GOOD, *EMAIL, "DJANGO_SECRET_KEY_OLD", "EMAIL_ONLY_TO", "SENTRY_DSN"):
        monkeypatch.delenv(name, raising=False)
    for name, value in {**GOOD, **changes}.items():
        monkeypatch.setenv(name, value)
    sys.modules.pop("credteller.settings.prod", None)
    return importlib.import_module("credteller.settings.prod")


def test_production_settings_are_strict(monkeypatch: pytest.MonkeyPatch) -> None:
    prod = load(monkeypatch)
    assert prod.DEBUG is False  # type: ignore[attr-defined]
    assert prod.VISITOR_ADDRESS_META == "REMOTE_ADDR"  # type: ignore[attr-defined]
    assert prod.VISITOR_SIGNING_KEYS == ["v" * 32]  # type: ignore[attr-defined]
    assert prod.JOB_SIGNING_KEYS == ["j" * 32]  # type: ignore[attr-defined]
    options = prod.DATABASES["default"]["OPTIONS"]  # type: ignore[attr-defined]
    assert options["sslmode"] == "verify-full"
    assert options["prepare_threshold"] is None


@pytest.mark.parametrize(
    ("changes", "problem"),
    [
        ({"DJANGO_SECRET_KEY": "short"}, "DJANGO_SECRET_KEY must be at least"),
        ({"DJANGO_SECRET_KEY_OLD": "short"}, "DJANGO_SECRET_KEY_OLD must be at least"),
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
        ({"APP_ORIGINS": ""}, "APP_ORIGINS is not set"),
        ({"APP_ORIGINS": "https://web.test https://lender.test"}, "APP_ORIGINS must have"),
        ({"APP_ORIGINS": "https://web.test https://lender.test http://console.test"}, "APP_ORIGINS must have"),
        ({**EMAIL, "EMAIL_CARRIERS": "brevo,brevo"}, "each company once"),
        ({**EMAIL, "EMAIL_CARRIERS": "brevo,other"}, "each company once"),
        ({**EMAIL, "EMAIL_KEY_BREVO": ""}, "EMAIL_KEY_BREVO is not set"),
        ({**EMAIL, "EMAIL_KEY_MAILJET": "m" * 40}, "with a colon"),
        ({**EMAIL, "EMAIL_KEY_BREVO": "b" * 40 + "é"}, "only plain letters"),
        ({**EMAIL, "EMAIL_FROM": "CredTeller"}, "EMAIL_FROM must be"),
        ({**EMAIL, "EMAIL_ONLY_TO": "Nakato@example.com"}, "small letters"),
        ({**EMAIL, "APP_ENV": "production", "EMAIL_CARRIERS": "brevo"}, "two companies"),
        ({**EMAIL, "APP_ENV": "production", "EMAIL_ONLY_TO": "nakato@example.com"}, "is for staging"),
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
    assert "m" * 32 not in str(error.value)


def test_where_errors_are_told(monkeypatch: pytest.MonkeyPatch) -> None:
    assert load(monkeypatch).SENTRY is None  # type: ignore[attr-defined]
    to = load(monkeypatch, APP_ENV="production", SENTRY_DSN=SENTRY, **EMAIL).SENTRY  # type: ignore[attr-defined]
    assert (to.key, to.host, to.project) == ("a" * 32, "o1.ingest.us.sentry.io", "7")


def test_the_page_with_emails_is_only_for_development(monkeypatch: pytest.MonkeyPatch) -> None:
    prod = load(monkeypatch)
    assert prod.ROOT_URLCONF == "credteller.urls"  # type: ignore[attr-defined]
    assert not any("development" in name for name in prod.MIDDLEWARE)  # type: ignore[attr-defined]


def test_who_carries_email_and_to_whom(monkeypatch: pytest.MonkeyPatch) -> None:
    prod = load(monkeypatch)
    assert prod.SECRET_KEY_FALLBACKS == []  # type: ignore[attr-defined]
    assert prod.EMAIL_CARRIERS == []  # type: ignore[attr-defined]
    prod = load(monkeypatch, **EMAIL)
    assert [carrier.name for carrier in prod.EMAIL_CARRIERS] == ["mailjet", "brevo"]  # type: ignore[attr-defined]
    assert "b" * 40 not in repr(prod.EMAIL_CARRIERS)  # type: ignore[attr-defined]
    assert frozenset() == prod.EMAIL_ONLY_TO, "without a list, staging sends to nobody"  # type: ignore[attr-defined]
    assert prod.APP_ORIGINS["lender"] == "https://lender.test"  # type: ignore[attr-defined]
    prod = load(monkeypatch, APP_ENV="production", SENTRY_DSN=SENTRY, **EMAIL)
    assert prod.EMAIL_ONLY_TO is None  # type: ignore[attr-defined]


def test_the_build_on_vercel_passes() -> None:
    """The same command. A warning there stops a deployment, after everything else said yes."""
    api = Path(__file__).parents[1]
    command = shlex.split(json.loads((api / "vercel.json").read_text())["buildCommand"])
    assert command[0] == "python"
    build = subprocess.run(  # noqa: S603  # our own file
        [sys.executable, *command[1:]],
        cwd=api,
        env={"PATH": os.environ["PATH"], **GOOD, "DJANGO_SECRET_KEY": "made-up-" * 7},
        capture_output=True,
        text=True,
        check=False,
        timeout=60,
    )
    assert build.returncode == 0, build.stderr

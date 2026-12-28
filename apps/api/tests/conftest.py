"""Database tests run on a throwaway Postgres with every migration applied, signed in as credteller_api."""

from __future__ import annotations

import os
import secrets
from collections.abc import Iterator

import psycopg
import pytest
from django.conf import settings
from psycopg import sql

ADMIN_URL = os.environ.get("TEST_ADMIN_DATABASE_URL", "")


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    if ADMIN_URL:
        return
    if os.environ.get("CI"):
        raise pytest.UsageError("TEST_ADMIN_DATABASE_URL is missing: CI never skips the database tests")
    skip = pytest.mark.skip(reason="no test database here; CI runs this test")
    for item in items:
        if "database" in item.keywords:
            item.add_marker(skip)


@pytest.fixture(scope="session")
def _api_password() -> str:
    """A new password for credteller_api, for this run only."""
    host = psycopg.conninfo.conninfo_to_dict(ADMIN_URL).get("host")
    if host not in {"127.0.0.1", "localhost"}:
        raise pytest.UsageError("the tests only touch a database on this machine")
    password = secrets.token_urlsafe(32)
    with psycopg.connect(ADMIN_URL, autocommit=True) as admin:
        admin.execute(sql.SQL("alter role credteller_api password {}").format(sql.Literal(password)))
    return password


@pytest.fixture
def database(_api_password: str, django_db_blocker: pytest.FixtureRequest) -> Iterator[None]:
    """Real connections and real transactions, as in production. No test database is made."""
    from django.db import connection

    settings.DATABASES["default"]["PASSWORD"] = _api_password
    connection.settings_dict["PASSWORD"] = _api_password
    with django_db_blocker.unblock():  # type: ignore[attr-defined]
        yield
        connection.close()
        connection.close_pool()


@pytest.fixture
def admin_db() -> Iterator[psycopg.Connection[tuple[object, ...]]]:
    with psycopg.connect(ADMIN_URL, autocommit=True) as admin:
        yield admin

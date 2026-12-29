"""Database tests run on a throwaway Postgres with every migration applied, signed in as credteller_api."""

from __future__ import annotations

import json
import os
import secrets
import time
from collections.abc import Callable, Iterator
from email.message import Message
from typing import Any

import psycopg
import pytest
from django.conf import settings
from django.test import override_settings
from psycopg import sql

from credteller.core import problems
from credteller.settings.env import Sentry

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


class FakeSentry:
    """Stands in for the connection to Sentry."""

    def __init__(self) -> None:
        self.requests: list[dict[str, Any]] = []
        self.status = 200
        self.headers = Message()
        self.fails: Exception | None = None
        self.takes = 0.0
        self.when_asked: Callable[[], None] = lambda: None

    def __call__(self, host: str, *, timeout: float) -> FakeSentry:
        assert timeout <= 2
        self.host = host
        return self

    def request(self, method: str, url: str, *, body: bytes, headers: dict[str, str]) -> None:
        self.when_asked()
        time.sleep(self.takes)
        if self.fails:
            raise self.fails
        self.requests.append({"to": f"{method} {self.host}{url}", "body": body, "headers": headers})

    def getresponse(self) -> FakeSentry:
        return self

    def close(self) -> None:
        pass

    def message(self) -> dict[str, Any]:
        head, item, message = self.requests[-1]["body"].split(b"\n")
        assert json.loads(item) == {"type": "event"}
        found: dict[str, Any] = json.loads(message)
        assert json.loads(head) == {"event_id": found["event_id"]}
        return found


@pytest.fixture
def fake_sentry(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeSentry]:
    fake = FakeSentry()
    monkeypatch.setattr(problems, "HTTPSConnection", fake)
    monkeypatch.setattr(problems, "_memory", problems._Memory())
    with override_settings(SENTRY=Sentry(key="a" * 32, host="o1.ingest.us.sentry.io", project="7")):
        yield fake

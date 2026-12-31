"""Database tests run on a throwaway Postgres with every migration applied, signed in as credteller_api."""

from __future__ import annotations

import json
import os
import secrets
import time
from collections.abc import Callable, Iterator
from email.message import Message
from typing import Any
from uuid import UUID

import psycopg
import pytest
from django.conf import settings
from django.test import override_settings
from psycopg import sql

from credteller.core import problems
from credteller.core.sessions import token_hash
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


# The people of the examples in Figma, each signed in with the token of their name. None of them is real.
KATO = UUID("6f1e1c1e-0000-4000-8000-000000000001")
NTINDA = UUID("6f1e1c1e-0000-4000-8000-000000000002")
_PEOPLE = """
    insert into app.company (id, legal_name) values (%(kato)s, 'Kato Quick Loans'), (%(ntinda)s, 'Ntinda Small Loans');
    insert into app.branch (company_id, name)
      values (%(kato)s, 'Mbarara'), (%(kato)s, 'Ishaka'), (%(ntinda)s, 'Kampala');
    insert into app.user (company_id, is_owner, all_branches, status, name, email) values
      (%(kato)s, true, true, 'active', 'Brian Kato', 'brian@example.com'),
      (%(ntinda)s, true, true, 'active', 'Ritah Nankya', 'ritah@example.com');
    insert into app.user (company_id, role_id, status, name, email)
      select %(kato)s, id, 'active', 'Patience Atuhaire', 'patience@example.com' from app.role where name = 'Cashier';
    insert into app.user_branch (company_id, user_id, branch_id)
      select u.company_id, u.id, b.id from app.user u join app.branch b using (company_id)
      where u.name = 'Patience Atuhaire' and b.name = 'Mbarara';
    insert into app.staff_user (role_id, status, name, email)
      select r.id, 'active', p.name, p.email from (values ('Main admin', 'Sarah Nambi', 'sarah@example.com'),
        ('Finance officer', 'Peace Akello', 'peace@example.com'), ('Sales rep', 'Esther Nakimuli', 'esther@example.com')
      ) p (role, name, email) join app.staff_role r on r.name = p.role;
"""
SIGNED_IN = """
    insert into private.session (token_hash, user_id, staff_user_id)
    select %s, (select id from app.user where name = %s), (select id from app.staff_user where name = %s)
"""
_NOBODY = """
    alter table audit.entry disable trigger user; delete from audit.entry; alter table audit.entry enable trigger user;
    delete from private.session; delete from private.login_challenge; delete from private.password;
    delete from private.user_invitation;
    delete from private.spare_code; delete from private.authenticator;
    delete from vault.secrets where name like 'authenticator %';
    delete from app.user_branch; delete from app.user; delete from app.staff_user;
    delete from app.branch; delete from app.role where company_id is not null; delete from app.company;
    truncate private.rate_limit, private.idempotency_key, private.sign_in_try;
"""


def token_of(name: str) -> str:
    return (name.replace(" ", "-") + "-").ljust(43, "x")


APP_SECRET = "ab" * 20


@pytest.fixture
def has_app(people: None, admin_db: psycopg.Connection[tuple[object, ...]]) -> None:
    """Sarah, a main admin, has an authenticator app."""
    admin_db.execute(
        """
        insert into private.authenticator (staff_user_id, secret_id, challenge_id, proven_at)
        select id, vault.create_secret(%s, 'authenticator of Sarah'), gen_random_uuid(), now()
        from app.staff_user where name = 'Sarah Nambi'
        """,
        (APP_SECRET,),
    )


# The roles of the staff are there from the migrations, and a test can change them.
_KEEP_ROLES = """
    create temp table if not exists kept_role as select * from app.staff_role;
    create temp table if not exists kept_level as select * from app.staff_role_permission;
"""
_ROLES_AGAIN = """
    delete from app.staff_role; insert into app.staff_role select * from kept_role;
    insert into app.staff_role_permission select * from kept_level;
"""


@pytest.fixture
def people(database: None, admin_db: psycopg.Connection[tuple[object, ...]]) -> Iterator[None]:
    admin_db.execute(_KEEP_ROLES)
    with admin_db.transaction():
        for statement in _PEOPLE.split(";\n"):
            if statement.strip():
                admin_db.execute(statement, {"kato": KATO, "ntinda": NTINDA})
        names = admin_db.execute("select name from app.user union all select name from app.staff_user").fetchall()
        for (name,) in names:
            admin_db.execute(SIGNED_IN, (token_hash(token_of(str(name))), name, name))
    yield
    admin_db.execute(_NOBODY)
    admin_db.execute(_ROLES_AGAIN)

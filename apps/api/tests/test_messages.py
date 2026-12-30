"""Messages, with a real database: from the request that causes one to what became of it."""

from __future__ import annotations

import json
from collections.abc import Callable, Iterator
from typing import Any
from uuid import uuid4

import psycopg
import pytest
from django.db import DatabaseError, connection

from credteller.core import jobs
from credteller.core.db import Caller, execute, request_transaction
from tests.test_jobs import call, signed

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("database", "_empty")]

Admin = psycopg.Connection[tuple[object, ...]]


@pytest.fixture
def _empty(admin_db: Admin) -> Iterator[None]:
    def empty() -> None:
        admin_db.execute("truncate private.message, private.job_run, private.job_call, private.failed_work")
        admin_db.execute("truncate private.rate_limit, pgmq.q_codes, pgmq.q_notices, net.http_request_queue")
        admin_db.execute("delete from vault.secrets")
        admin_db.execute("drop function if exists private.ask_for_test()")

    empty()
    yield
    empty()


def put(admin_db: Admin, *, job: str = "send_notice", to: str = "nakato@example.com", kind: str = "test") -> str:
    row = admin_db.execute(
        "select private.put_message(%s, %s, %s, '{}', '15 minutes', %s)::text", (job, kind, to, uuid4())
    ).fetchone()
    assert row
    return str(row[0])


def work(queue: str = "notices") -> tuple[int, Any]:
    body = json.dumps({"queue": queue})
    return call(signed(body), url=f"/internal/jobs/{queue}", body=body)


def what(admin_db: Admin, message: str) -> tuple[object, ...] | None:
    return admin_db.execute("select state, reason, carrier from private.message where id = %s", (message,)).fetchone()


def as_visitor(*statements: str) -> None:
    with request_transaction(Caller()):
        for statement in statements:
            execute(statement)


def test_a_visitor_who_asks_for_a_code_has_the_api_called_at_once(admin_db: Admin) -> None:
    """With the sign-in that the API really has. Only the call for our own queue: another one is refused as before."""
    admin_db.execute("select vault.create_secret('https://api.credteller.example', 'api_origin')")
    admin_db.execute("select vault.create_secret(%s, 'job_signing_key')", ("k" * 32,))
    admin_db.execute(
        "create function private.ask_for_test() returns uuid language sql security definer set search_path = '' as"
        " $$ select private.put_message('send_code', 'test', 'nakato@example.com', '{}', '15 minutes') $$"
    )
    admin_db.execute("grant execute on function private.ask_for_test() to ct_public")
    ask, calls = "select private.ask_for_test()", "select url from net.http_request_queue"
    with pytest.raises(DatabaseError):
        as_visitor(ask, "select 1 / 0")
    assert admin_db.execute(calls).fetchall() == [], "nothing leaves when the request fails"
    as_visitor(ask)
    assert admin_db.execute(calls).fetchall() == [("https://api.credteller.example/internal/jobs/codes",)]
    with pytest.raises(DatabaseError) as refusal:
        as_visitor(ask, "select net.http_post('https://example.com')")
    # By our trigger here. On Supabase a visitor may not even run http_post.
    assert getattr(refusal.value.__cause__, "sqlstate", None) == "42501"


@pytest.mark.parametrize(("job", "queue"), [("send_code", "codes"), ("send_notice", "notices")])
def test_without_an_email_company_the_message_says_so(admin_db: Admin, job: str, queue: str) -> None:
    message = put(admin_db, job=job)
    assert work(queue) == (200, {"done": 1, "failed": 0})
    assert what(admin_db, message) == ("not_sent", "no_carrier", None)
    assert work(queue) == (200, {"done": 0, "failed": 0})


def test_no_transaction_is_open_while_a_company_is_asked(admin_db: Admin, monkeypatch: pytest.MonkeyPatch) -> None:
    seen = []

    def ask(_piece: jobs.Piece) -> Callable[[], object]:
        seen.append(connection.in_atomic_block)
        return lambda: seen.append(connection.in_atomic_block)

    monkeypatch.setitem(jobs.ASKS, "send_notice", ask)
    put(admin_db)
    assert work() == (200, {"done": 1, "failed": 0})
    assert seen == [False, True]


def test_a_company_that_does_not_answer_is_asked_again(admin_db: Admin, monkeypatch: pytest.MonkeyPatch) -> None:
    def away(_piece: jobs.Piece) -> Callable[[], object]:
        raise TimeoutError

    monkeypatch.setitem(jobs.ASKS, "send_notice", away)
    message = put(admin_db)
    assert work() == (200, {"done": 0, "failed": 1})
    assert what(admin_db, message) == ("waiting", None, None)
    assert admin_db.execute("select error from private.job_run").fetchall() == [("TimeoutError",)]
    waits = "select vt - clock_timestamp() between '55 seconds' and '1 minute' from pgmq.q_notices"
    assert admin_db.execute(waits).fetchone() == (True,)

"""Background work, with a real database: who may start it, and that each piece is done once or not at all."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import time
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from typing import Any
from uuid import uuid4

import psycopg
import pytest
from django.conf import settings
from django.db import connection
from django.test import Client

from credteller.core import jobs
from credteller.core.db import execute
from credteller.core.limits import Limit
from tests.conftest import FakeSentry

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("database", "_empty")]

Admin = psycopg.Connection[tuple[object, ...]]
ADMIN_URL = os.environ.get("TEST_ADMIN_DATABASE_URL", "")
URL = "/internal/jobs/nightly"
BODY = '{"queue": "nightly"}'


@pytest.fixture
def _empty(admin_db: Admin) -> Iterator[None]:
    def empty() -> None:
        admin_db.execute("delete from pgmq.q_nightly")
        admin_db.execute("truncate private.job_run, private.job_call, private.failed_work, private.rate_limit")

    empty()
    yield
    empty()


def signed(body: str = BODY, *, key: str | None = None, age: int = 0, once: str | None = None) -> str:
    key = settings.JOB_SIGNING_KEYS[0] if key is None else key
    start = f"{int(time.time()) - age};{once or uuid4()}"
    return f"{start};{hmac.new(key.encode(), f'credteller-job;{start};{body}'.encode(), hashlib.sha256).hexdigest()}"


def call(header: str | None = None, *, url: str = URL, body: str = BODY) -> tuple[int, Any]:
    headers = {"X-CredTeller-Job": signed() if header is None else header}
    response = Client().post(url, body, content_type="application/json", headers=headers)
    return response.status_code, json.loads(response.content)


def put(admin_db: Admin, pieces: int = 1) -> None:
    admin_db.execute(
        "select private.put_work('clean_up', jsonb_build_object('n', n)) from generate_series(1, %s) n", (pieces,)
    )


def one(admin_db: Admin, sql: str) -> object:
    [(value,)] = admin_db.execute(sql).fetchall()  # type: ignore[arg-type]
    return value


def together(times: int, header: str | None = None) -> list[tuple[int, Any]]:
    def send(_: int) -> tuple[int, Any]:
        try:
            return call(header)
        finally:
            connection.close()

    with ThreadPoolExecutor(times) as pool:
        return list(pool.map(send, range(times)))


WAITING = "select count(*)::int from pgmq.q_nightly"
RUNS = "select count(*)::int from private.job_run"


def test_the_call_that_the_database_makes_is_answered(admin_db: Admin) -> None:
    """Both sides of docs/contracts/jobs.md: the database signs, and the API checks."""
    put(admin_db)
    with admin_db.transaction(force_rollback=True):  # Nothing really calls that address.
        admin_db.execute("select vault.create_secret('https://api.credteller.example', 'api_origin')")
        admin_db.execute("select vault.create_secret(%s, 'job_signing_key')", (settings.JOB_SIGNING_KEYS[1],))
        admin_db.execute("select private.call_worker()")
        [(url, header, body)] = admin_db.execute(
            "select url, headers ->> 'X-CredTeller-Job', convert_from(body, 'UTF8') from net.http_request_queue"
            " order by id desc limit 1"
        ).fetchall()
    path = str(url).removeprefix("https://api.credteller.example")
    assert call(str(header), url=path, body=str(body)) == (200, {"done": 1, "failed": 0})
    assert one(admin_db, WAITING) == 0
    assert one(admin_db, "select ended_at is not null and error is null from private.job_run") is True


def test_a_call_that_the_clock_did_not_sign_is_not_answered(admin_db: Admin) -> None:
    put(admin_db)
    seconds, once, signature = signed().split(";")
    other = '{"queue": "other"}'
    bad: list[tuple[str, str, str]] = [
        ("", URL, BODY),
        (";;", URL, BODY),
        (f"{seconds};{once};", URL, BODY),
        (f"{seconds};{once};é", URL, BODY),
        (f"{seconds};{uuid4()};{signature}", URL, BODY),
        (f"{int(seconds) + 1};{once};{signature}", URL, BODY),
        (signed(key="another key"), URL, BODY),
        (signed(key=""), URL, BODY),
        (signed(key=settings.VISITOR_SIGNING_KEYS[0]), URL, BODY),
        (signed(age=301), URL, BODY),
        (signed(age=-302), URL, BODY),
        (signed(once="not-a-uuid"), URL, BODY),
        (signed(), URL, BODY + " "),
        (signed(other), URL, other),
        (signed(), "/internal/jobs/other", BODY),
        (signed(other), "/internal/jobs/other", other),
        (signed("[]"), URL, "[]"),
        (signed("{"), URL, "{"),
    ]
    answers = {json.dumps(call(header, url=url, body=body)) for header, url, body in bad}
    assert answers == {json.dumps((404, {"title": "Not found", "status": 404, "code": "NOT_FOUND"}))}
    assert (one(admin_db, WAITING), one(admin_db, RUNS)) == (1, 0)


def test_without_keys_no_call_is_answered(monkeypatch: pytest.MonkeyPatch) -> None:
    header = signed()
    monkeypatch.setattr(settings, "JOB_SIGNING_KEYS", [])
    assert call(header)[0] == 404


def test_a_call_works_once(admin_db: Admin) -> None:
    header = signed()
    assert call(header) == (200, {"done": 0, "failed": 0})
    put(admin_db)
    assert call(header)[0] == 404
    assert (one(admin_db, WAITING), one(admin_db, RUNS)) == (1, 0)


def test_the_same_call_at_the_same_moment_is_answered_once(admin_db: Admin) -> None:
    put(admin_db, 3)
    header = signed()
    assert sorted(status for status, _ in together(6, header)) == [200, 404, 404, 404, 404, 404]
    assert (one(admin_db, WAITING), one(admin_db, RUNS)) == (0, 3)


def test_a_stranger_cannot_use_up_the_limit_of_the_clock(admin_db: Admin, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(jobs.JobsView, "limit", Limit("jobs", per_address=2))
    put(admin_db)
    assert [call("")[0] for _ in range(4)] == [404, 404, 429, 429]
    assert call() == (200, {"done": 1, "failed": 0})


def test_work_that_fails_half_way_leaves_nothing_and_succeeds_on_the_next_try(
    admin_db: Admin, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    tries = []

    def half(piece: jobs.Piece) -> None:
        tries.append(piece.data)
        execute("select private.use_call(%s)", (uuid4(),))  # Something that it changes.
        if len(tries) == 1:
            raise ValueError("Nakato Grace is wrong")  # Words that the log's own search for numbers doesn't take out.

    monkeypatch.setitem(jobs.HANDLERS, "clean_up", half)
    put(admin_db)
    assert call() == (200, {"done": 0, "failed": 1})
    assert one(admin_db, "select count(*)::int from private.job_call") == 1  # The call's own, and not the work's.
    assert one(admin_db, "select error from private.job_run") == "ValueError"
    log = capsys.readouterr().out
    assert "job_failed" in log
    assert "Nakato" not in log
    assert call() == (200, {"done": 0, "failed": 0}), "not before a minute has gone by"
    admin_db.execute("update pgmq.q_nightly set vt = clock_timestamp()")
    assert call() == (200, {"done": 1, "failed": 0})
    assert one(admin_db, "select count(*)::int from private.job_call") == 4
    assert tries == [{"n": 1}, {"n": 1}]
    assert one(admin_db, WAITING) == 0


def test_work_that_fails_is_told_without_anything_private(
    admin_db: Admin, monkeypatch: pytest.MonkeyPatch, fake_sentry: FakeSentry
) -> None:
    def broken(_piece: jobs.Piece) -> None:
        execute("select %s::int", ("Nakato CM93022103XYZK",))  # Postgres quotes it in its error.

    monkeypatch.setitem(jobs.HANDLERS, "clean_up", broken)
    put(admin_db)
    assert call() == (200, {"done": 0, "failed": 1})
    [request] = fake_sentry.requests
    assert "Nakato" not in str(request)
    assert "CM93022103XYZK" not in str(request)
    message = fake_sentry.message()
    assert (message["level"], message["transaction"]) == ("warning", "clean_up")
    assert (message["tags"]["event"], message["tags"]["job"]) == ("job_failed", "clean_up")
    assert [value["type"] for value in message["exception"]["values"]] == ["InvalidTextRepresentation", "DataError"]


def test_one_piece_that_fails_does_not_stop_the_others(admin_db: Admin, monkeypatch: pytest.MonkeyPatch) -> None:
    def second_fails(piece: jobs.Piece) -> None:
        if piece.data["n"] == 2:
            execute("select 1 / 0")

    monkeypatch.setitem(jobs.HANDLERS, "clean_up", second_fails)
    put(admin_db, 3)
    assert call() == (200, {"done": 2, "failed": 1})
    assert one(admin_db, "select error from private.job_run where error is not null") == "DivisionByZero"


def test_data_that_cannot_be_read_does_not_stop_the_others(admin_db: Admin) -> None:
    admin_db.execute("select private.put_work('clean_up', jsonb_build_object('n', repeat('9', 5000)::numeric))")
    put(admin_db, 2)
    assert call() == (200, {"done": 2, "failed": 1})
    assert one(admin_db, "select error from private.job_run where error is not null") == "ValueError"


def test_a_piece_that_took_too_long_is_undone(admin_db: Admin, monkeypatch: pytest.MonkeyPatch) -> None:
    def another_takes_it(_piece: jobs.Piece) -> None:
        execute("select private.use_call(%s)", (uuid4(),))
        admin_db.execute("update pgmq.q_nightly set vt = clock_timestamp()")
        admin_db.execute("select private.take_work('nightly')")

    monkeypatch.setitem(jobs.HANDLERS, "clean_up", another_takes_it)
    put(admin_db)
    assert call() == (200, {"done": 0, "failed": 1})
    assert one(admin_db, "select count(*)::int from private.job_call") == 1
    assert one(admin_db, "select array_agg(coalesce(error, 'busy') order by id) from private.job_run") == [
        "BrokenOff",
        "busy",
    ]


def test_a_call_does_twenty_pieces_and_starts_nothing_late(admin_db: Admin, monkeypatch: pytest.MonkeyPatch) -> None:
    put(admin_db, 21)
    assert call() == (200, {"done": 20, "failed": 0})
    assert (one(admin_db, WAITING), one(admin_db, RUNS)) == (1, 20)
    monkeypatch.setattr(jobs, "START_NOTHING_AFTER_SECONDS", 0)
    assert call() == (200, {"done": 0, "failed": 0})
    assert (one(admin_db, WAITING), one(admin_db, RUNS)) == (1, 20)


def test_calls_at_the_same_moment_share_the_work(admin_db: Admin) -> None:
    put(admin_db, 12)
    answers = together(4)
    assert {status for status, _ in answers} == {200}
    assert (sum(body["done"] for _, body in answers), sum(body["failed"] for _, body in answers)) == (12, 0)
    assert (one(admin_db, WAITING), one(admin_db, RUNS)) == (0, 12)


def test_a_failure_waits_for_the_piece_before_it_holds_the_run(admin_db: Admin) -> None:
    """The same order as taking a piece. The other way round, the two would wait for each other."""
    put(admin_db)
    run = one(admin_db, "select run_id from private.take_work('nightly')")
    with psycopg.connect(ADMIN_URL) as holder, psycopg.connect(ADMIN_URL) as failing:
        holder.execute("select 1 from pgmq.q_nightly for update")
        with ThreadPoolExecutor(1) as pool:
            failed = pool.submit(failing.execute, "select private.fail_work(%s, 'X')", (run,))
            waits = "select wait_event_type = 'Lock' from pg_stat_activity where pid = %s"
            try:
                for _ in range(100):
                    if admin_db.execute(waits, (failing.info.backend_pid,)).fetchone() == (True,):
                        break
                    time.sleep(0.05)
                else:
                    pytest.fail("it doesn't wait for the piece")
                admin_db.execute("select 1 from private.job_run for update nowait")
            finally:
                holder.rollback()  # Also when the test fails: the pool waits for its thread.
            failed.result(timeout=10)


def test_the_code_and_the_database_know_the_same_work(admin_db: Admin) -> None:
    known = admin_db.execute("select name, queue from private.job").fetchall()
    assert {name for name, _ in known} == {*jobs.HANDLERS, *jobs.ASKS}
    assert not jobs.HANDLERS.keys() & jobs.ASKS.keys()
    assert {queue for _, queue in known} == jobs.QUEUES

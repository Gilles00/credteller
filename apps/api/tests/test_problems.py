"""What Sentry gets when something goes wrong, and above all what it never gets."""

from __future__ import annotations

import io
import logging
import time
from collections.abc import Iterator
from typing import Any

import psycopg
import pytest
from django.conf import settings
from django.db import DatabaseError, OperationalError, connections
from django.test import Client, override_settings
from django.urls import path
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.core import problems
from credteller.core.db import execute
from credteller.core.errors import ApiError
from credteller.core.limits import HEALTH
from credteller.core.logging import KindOnly
from credteller.core.views import Access, ApiView
from tests.conftest import FakeSentry

NIN = "CM93022103XYZK"
PHONE = "0772123456"
PRIVATE = (NIN, PHONE, "Nakato")


class Broken(ApiView):
    """A mistake made on purpose, with a person in all the places where one can be."""

    access = Access.PUBLIC
    limit = HEALTH
    uses_database = False
    safe_twice = "a test"

    def post(self, request: Request, person: str) -> Response:
        borrower = {"name": "Nakato", "nin": NIN, "phone": request.data["phone"], "person": person}
        kind = request.query_params["kind"]
        if kind == "known":
            raise ApiError("CONFLICT", detail=str(borrower))
        try:
            raise ValueError(f"duplicate key: {borrower}")
        except ValueError as cause:
            if kind == "database":
                raise DatabaseError(f"(nin)=({NIN})") from cause
            raise RuntimeError(f"{borrower} is wrong") from cause


urlpatterns = [path("v1/broken/<str:person>", Broken.as_view())]


@pytest.fixture(autouse=True)
def _broken(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(Broken, "_count_visitor", lambda *_: None)
    with override_settings(ROOT_URLCONF=__name__):
        yield


@pytest.fixture
def sentry(fake_sentry: FakeSentry, monkeypatch: pytest.MonkeyPatch) -> FakeSentry:
    """Without a database. The tests that count together with other copies use fake_sentry itself."""
    monkeypatch.setattr(problems, "_others_told_enough", lambda *_: False)
    return fake_sentry


def go_wrong(kind: str = "mistake") -> Any:
    client = Client(
        headers={"x-forwarded-for": "102.1.2.3", "cookie": f"session={PHONE}", "sec-fetch-site": "same-origin"}
    )
    url = f"/v1/broken/Nakato-{NIN}?kind={kind}&q={PHONE}"
    return client.post(url, {"phone": PHONE}, content_type="application/json")


@pytest.mark.parametrize(
    ("kind", "status", "event", "types"),
    [
        ("mistake", 500, "unhandled_error", ["ValueError", "RuntimeError"]),
        ("database", 503, "database_error", ["ValueError", "DatabaseError"]),
    ],
)
def test_a_mistake_arrives_without_anything_private(
    sentry: FakeSentry, kind: str, status: int, event: str, types: list[str]
) -> None:
    response = go_wrong(kind)
    assert response.status_code == status
    [request] = sentry.requests
    assert request["to"] == "POST o1.ingest.us.sentry.io/api/7/envelope/"
    everything = str(request)
    for private in (*PRIVATE, "102.1.2.3", "duplicate key", "is wrong", "session"):
        assert private not in everything
    message = sentry.message()
    assert message["transaction"] == "v1/broken/<str:person>"
    assert message["tags"] == {"event": event, "request_id": response["X-Request-Id"]}
    values = message["exception"]["values"]
    assert [value["type"] for value in values] == types, "the cause comes first"
    place = values[-1]["stacktrace"]["frames"][-1]
    assert (place["filename"], place["function"], place["in_app"]) == ("tests/test_problems.py", "Broken.post", True)


def test_only_these_fields_ever_leave(sentry: FakeSentry) -> None:
    """A new field is added here on purpose, in review: can it hold something about a person?"""
    go_wrong()
    message = sentry.message()
    assert set(message) == {
        "event_id", "timestamp", "platform", "level", "environment", "release", "server_name", "transaction", "tags",
        "exception",
    }  # fmt: skip
    for value in message["exception"]["values"]:
        assert set(value) == {"type", "stacktrace"}
        for frame in value["stacktrace"]["frames"]:
            assert set(frame) == {"filename", "function", "lineno", "in_app"}
            assert not frame["filename"].startswith("/")


def test_an_answer_that_we_give_on_purpose_is_no_problem(sentry: FakeSentry) -> None:
    assert go_wrong("known").status_code == 409
    assert sentry.requests == []


def test_an_error_outside_a_view_is_told_too(
    sentry: FakeSentry, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def broken(*_: object) -> None:
        raise RuntimeError(NIN)

    [ours] = [handler for handler in logging.getLogger().handlers if isinstance(handler.formatter, KindOnly)]
    written = io.StringIO()
    monkeypatch.setattr(ours, "stream", written)
    monkeypatch.setattr("credteller.core.headers.problem_response", broken)
    client = Client(raise_request_exception=False)
    assert client.get("/v1/health", headers={"host": "evil.example"}).status_code == 500
    assert NIN not in str(sentry.requests)
    assert sentry.message()["tags"]["event"] == "unhandled_error"
    assert written.getvalue() == "ERROR django.request RuntimeError\n", "a library's own words stay out of the log"
    assert NIN not in capsys.readouterr().out


def test_the_same_problem_is_told_once_in_a_while(sentry: FakeSentry) -> None:
    go_wrong()
    go_wrong()
    assert len(sentry.requests) == 1
    go_wrong("database")
    assert len(sentry.requests) == 2, "another problem doesn't wait for the first"


def test_work_that_is_given_up_is_told_after_the_same_work_failed(sentry: FakeSentry) -> None:
    for event in ("job_failed", "job_failed", "job_given_up"):
        problems.tell(ValueError(), event, job="clean_up")
    assert len(sentry.requests) == 2
    assert sentry.message()["tags"]["event"] == "job_given_up"


def test_two_queries_that_fail_are_two_problems(sentry: FakeSentry) -> None:
    """Both end at the same line, the one that runs every query."""

    def run() -> None:
        raise DatabaseError

    def loans() -> None:
        run()

    def borrowers() -> None:
        run()

    for query in (loans, borrowers):
        with pytest.raises(DatabaseError) as error:
            query()
        problems.tell(error.value, "database_error")
    assert len(sentry.requests) == 2


def test_one_copy_tells_no_more_than_its_share_of_a_day(sentry: FakeSentry) -> None:
    for number in range(problems.FROM_API.each + 5):
        problems.tell(ValueError(), "unhandled_error", route=str(number))
    assert len(sentry.requests) == problems.FROM_API.each


@pytest.mark.parametrize(
    ("asked", "least", "most"), [("2700", 2600, 2700), ("999999999", 3500, 3600), ("9" * 400, 50, 60), ("", 50, 60)]
)
def test_when_sentry_says_wait_we_are_quiet(sentry: FakeSentry, asked: str, least: int, most: int) -> None:
    sentry.status = 429
    sentry.headers["Retry-After"] = asked
    assert go_wrong().status_code == 500
    assert go_wrong("database").status_code == 503
    assert len(sentry.requests) == 1
    assert least < problems._memory.quiet_until[None] - time.monotonic() <= most


def test_what_did_not_arrive_may_be_told_again(sentry: FakeSentry) -> None:
    sentry.fails = TimeoutError()
    go_wrong()
    sentry.fails = None
    problems._memory.quiet_until.clear()
    go_wrong()
    assert len(sentry.requests) == 1


def test_nobody_waits_for_a_slow_sentry(sentry: FakeSentry, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(problems, "DEADLINE_SECONDS", 0.2)
    sentry.takes = 3
    started = time.monotonic()
    assert go_wrong().status_code == 500
    assert time.monotonic() - started < 1.5


@pytest.mark.parametrize(
    ("asked", "headers", "status"),
    [
        (("GET", "/v1/health?" + "a&" * 1001), {}, 400),
        (("POST", "/internal/jobs/nightly?" + "a&" * 1001), {}, 400),
        (("GET", "/v1/health"), {"content-length": "9" * 5000}, 413),
    ],
)
def test_a_stranger_cannot_make_us_tell_something(
    sentry: FakeSentry, monkeypatch: pytest.MonkeyPatch, asked: tuple[str, str], headers: dict[str, str], status: int
) -> None:
    monkeypatch.setattr(ApiView, "_count_visitor", lambda *_: None)
    with override_settings(ROOT_URLCONF="credteller.urls"):
        assert Client().generic(*asked, headers=headers).status_code == status
    assert sentry.requests == []


@pytest.mark.database
@pytest.mark.usefixtures("database")
def test_all_copies_together_stay_below_the_plan(
    fake_sentry: FakeSentry, admin_db: psycopg.Connection[tuple[object, ...]], monkeypatch: pytest.MonkeyPatch
) -> None:
    admin_db.execute("truncate private.rate_limit")

    def another_copy() -> None:
        monkeypatch.setattr(problems, "_memory", problems._Memory())

    for _ in range(4):
        another_copy()
        go_wrong()
    assert len(fake_sentry.requests) == problems.SAME_MOST
    monkeypatch.setattr(problems, "FROM_API", problems.Allowance("problems", together=5, each=20, alone=True))
    for number in range(9):
        another_copy()
        problems.tell(ValueError(), "unhandled_error", route=str(number))
    assert len(fake_sentry.requests) == 5
    admin_db.execute("truncate private.rate_limit")


def test_a_database_that_is_away_is_asked_once(fake_sentry: FakeSentry, monkeypatch: pytest.MonkeyPatch) -> None:
    asked = []

    def away(*_: object) -> None:
        asked.append(1)
        raise OperationalError

    monkeypatch.setattr(problems, "request_transaction", away)
    for route in ("one", "two"):
        problems.tell(ValueError(), "unhandled_error", route=route)
    problems.tell(OperationalError(), "database_error")
    assert (len(asked), len(fake_sentry.requests)) == (1, 3)


@pytest.mark.database
@pytest.mark.usefixtures("database")
def test_what_did_not_arrive_uses_up_nothing(
    fake_sentry: FakeSentry, admin_db: psycopg.Connection[tuple[object, ...]]
) -> None:
    admin_db.execute("truncate private.rate_limit")
    fake_sentry.fails = TimeoutError()
    for _ in range(problems.FROM_API.each + 5):
        problems._memory.quiet_until.clear()
        problems.tell(ValueError(), "unhandled_error", route="again")
    fake_sentry.fails = None
    problems._memory.quiet_until.clear()
    problems.tell(ValueError(), "unhandled_error", route="again")
    problems.tell(ValueError(), "job_given_up", job="clean_up")
    assert len(fake_sentry.requests) == 2
    assert problems._memory.today == {problems.FROM_API: 2}
    assert not problems._memory.counted
    admin_db.execute("truncate private.rate_limit")


def test_what_other_copies_told_takes_nothing_from_this_ones_share(
    fake_sentry: FakeSentry, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(problems, "_others_told_enough", lambda *_: True)
    for number in range(problems.FROM_API.each + 5):
        problems.tell(ValueError(), "unhandled_error", route=str(number))
    monkeypatch.setattr(problems, "_others_told_enough", lambda *_: False)
    problems.tell(ValueError(), "job_given_up", job="clean_up")
    assert len(fake_sentry.requests) == 1


@pytest.mark.parametrize(
    ("cause", "away"),
    [
        (psycopg.OperationalError("no connection"), True),
        (psycopg.errors.AdminShutdown(), True),
        (psycopg.errors.TooManyConnections(), True),
        (psycopg.errors.QueryCanceled(), False),
        (psycopg.errors.DeadlockDetected(), False),
    ],
)
def test_a_database_that_stopped_a_slow_query_still_counts(cause: Exception, away: bool) -> None:
    error = OperationalError()
    error.__cause__ = cause
    assert problems._is_away(error) is away


@pytest.mark.database
@pytest.mark.usefixtures("database")
def test_no_connection_to_the_database_is_held_while_sentry_answers(fake_sentry: FakeSentry) -> None:
    held: list[bool] = []
    fake_sentry.when_asked = lambda: held.append(main.connection is not None)
    main = connections["default"]
    execute("select 1")
    assert main.connection is not None
    problems.tell(ValueError(), "unhandled_error", route="held")
    assert held == [False]


@pytest.mark.parametrize("fails", [TimeoutError("slow"), ConnectionRefusedError(), RuntimeError("our own mistake")])
def test_the_answer_is_the_same_when_sentry_is_away(
    sentry: FakeSentry, fails: Exception, capsys: pytest.CaptureFixture[str]
) -> None:
    sentry.fails = fails
    response = go_wrong()
    assert (response.status_code, response.json()["code"]) == (500, "INTERNAL")
    log = capsys.readouterr().out
    assert "problem_not_sent" in log
    assert not any(private in log for private in PRIVATE)


def test_nothing_is_sent_where_no_address_is_set(sentry: FakeSentry) -> None:
    with override_settings(SENTRY=None):
        assert go_wrong().status_code == 500
    assert sentry.requests == []


def test_the_tests_and_development_never_send() -> None:
    assert settings.SENTRY is None

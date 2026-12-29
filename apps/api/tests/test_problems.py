"""What Sentry gets when something goes wrong, and above all what it never gets."""

from __future__ import annotations

import json
from collections.abc import Iterator
from email.message import Message
from typing import Any

import pytest
from django.conf import settings
from django.db import DatabaseError
from django.test import Client, override_settings
from django.urls import path
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.core import problems
from credteller.core.errors import ApiError
from credteller.core.limits import HEALTH
from credteller.core.views import Access, ApiView
from credteller.settings.env import Sentry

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


class FakeSentry:
    """Stands in for the connection to Sentry."""

    def __init__(self) -> None:
        self.requests: list[dict[str, Any]] = []
        self.status = 200
        self.headers = Message()
        self.fails: Exception | None = None

    def __call__(self, host: str, *, timeout: float) -> FakeSentry:
        assert timeout <= 2
        self.host = host
        return self

    def request(self, method: str, url: str, *, body: bytes, headers: dict[str, str]) -> None:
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
def sentry(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeSentry]:
    fake = FakeSentry()
    monkeypatch.setattr(problems, "HTTPSConnection", fake)
    monkeypatch.setattr(problems, "_told", {})
    monkeypatch.setattr(problems, "_quiet_until", 0.0)
    monkeypatch.setattr(Broken, "_count_visitor", lambda *_: None)
    to = Sentry(key="a" * 32, host="o1.ingest.us.sentry.io", project="7")
    with override_settings(SENTRY=to, ROOT_URLCONF=__name__):
        yield fake


def go_wrong(kind: str = "mistake") -> Any:
    client = Client(headers={"x-forwarded-for": "102.1.2.3", "cookie": f"session={PHONE}"})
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


def test_an_error_outside_a_view_is_told_too(sentry: FakeSentry, monkeypatch: pytest.MonkeyPatch) -> None:
    def broken(*_: object) -> None:
        raise RuntimeError(NIN)

    monkeypatch.setattr("credteller.core.headers.problem_response", broken)
    client = Client(raise_request_exception=False)
    assert client.get("/v1/health", headers={"host": "evil.example"}).status_code == 500
    assert NIN not in str(sentry.requests)
    assert sentry.message()["tags"]["event"] == "unhandled_error"


def test_the_same_problem_is_told_once_in_a_while(sentry: FakeSentry, monkeypatch: pytest.MonkeyPatch) -> None:
    go_wrong()
    go_wrong()
    assert len(sentry.requests) == 1
    go_wrong("database")
    assert len(sentry.requests) == 2, "another problem doesn't wait for the first"
    monkeypatch.setattr(problems, "SAME_AGAIN_SECONDS", 0)
    problems._told.clear()
    go_wrong()
    go_wrong()
    assert len(sentry.requests) == 4


def test_when_sentry_says_wait_we_are_quiet(sentry: FakeSentry) -> None:
    sentry.status = 429
    sentry.headers["Retry-After"] = "2700"
    assert go_wrong().status_code == 500
    assert go_wrong("database").status_code == 503
    assert len(sentry.requests) == 1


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

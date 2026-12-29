"""The way in that Vercel uses. Django's test client goes around it."""

from __future__ import annotations

import inspect
import json
from typing import Any

import pytest
from django.test import RequestFactory

from credteller.wsgi import application
from tests.conftest import FakeSentry


def test_vercel_can_see_what_kind_of_app_it_is() -> None:
    # Vercel counts what the app takes before it starts it: two is WSGI. It crashed on names that only mypy knew.
    assert list(inspect.signature(application).parameters) == ["environ", "start_response"]


def ask(content_type: str = "", query: str = "a=1", path: str = "/v1/nothing") -> tuple[int, dict[str, str], bytes]:
    answer: dict[str, Any] = {}

    def start(status: str, headers: list[tuple[str, str]], _exc: object = None) -> None:
        answer.update(status=int(status.split(maxsplit=1)[0]), headers=dict(headers))

    # Set afterwards, because the factory reads the request too.
    environ = RequestFactory().get("/v1/nothing").environ | {
        "QUERY_STRING": query,
        "CONTENT_TYPE": content_type,
        "PATH_INFO": path,
    }
    body = b"".join(application(environ, start))  # type: ignore[arg-type]
    return answer["status"], answer["headers"], body


@pytest.mark.parametrize("charset", ["zlib", "hex", "undefined", "rot13", "uu"])
def test_a_request_that_django_cannot_read_gets_our_own_answer(fake_sentry: FakeSentry, charset: str) -> None:
    status, headers, body = ask(f"text/plain; charset={charset}")
    assert (status, json.loads(body)["code"]) == (400, "BAD_REQUEST")
    assert headers["Content-Type"] == "application/problem+json"
    assert headers["X-Frame-Options"] == "DENY"
    assert len(headers["X-Request-Id"]) == 36
    assert fake_sentry.requests == [], "a stranger can't make us tell something"


@pytest.mark.parametrize("content_type", ["", "application/json", "application/json; charset=utf-8"])
def test_every_other_request_goes_on(content_type: str) -> None:
    assert ask(content_type)[0] == 404


@pytest.mark.parametrize("path", ["/v1/nothing", "/v1/€", "/v1/café", "/v1/\N{GRINNING FACE}"])
def test_an_unknown_address_gets_our_own_answer(path: str) -> None:
    # A web server hands the bytes of an address on as if they were Latin-1.
    status, headers, body = ask(path=path.encode().decode("latin-1"))
    assert (status, json.loads(body)["code"]) == (404, "NOT_FOUND")
    assert headers["Content-Type"] == "application/problem+json"
    assert len(headers["X-Request-Id"]) == 36


def test_an_error_outside_a_view_gets_our_own_answer(monkeypatch: pytest.MonkeyPatch) -> None:
    def broken(*_: object) -> None:
        raise RuntimeError("CM93022103XYZK")

    monkeypatch.setattr("credteller.core.views.ApiView.dispatch", broken)
    status, headers, body = ask(path="/v1/health")
    assert (status, json.loads(body)["code"]) == (500, "INTERNAL")
    assert headers["Content-Type"] == "application/problem+json"
    assert b"CM93022103XYZK" not in body

"""The way in that Vercel uses. Django's test client goes around it."""

from __future__ import annotations

import json
from typing import Any

import pytest
from django.test import RequestFactory

from credteller.wsgi import application
from tests.conftest import FakeSentry


def ask(content_type: str, query: str = "a=1") -> tuple[int, dict[str, str], bytes]:
    answer: dict[str, Any] = {}

    def start(status: str, headers: list[tuple[str, str]], _exc: object = None) -> None:
        answer.update(status=int(status.split(maxsplit=1)[0]), headers=dict(headers))

    # Set afterwards, because the factory reads the request too.
    environ = RequestFactory().get("/v1/nothing").environ | {"QUERY_STRING": query, "CONTENT_TYPE": content_type}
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

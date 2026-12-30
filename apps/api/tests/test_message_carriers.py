"""The two email companies, without a network: what we ask them, and what we make of their answers."""

from __future__ import annotations

import json
import time
from base64 import b64decode
from typing import Any

import pytest

from credteller.messages import carriers
from credteller.messages.carriers import Brevo, Mailjet, NotTakenError
from credteller.messages.words import Email

EMAIL = Email(subject="Your code", text="Type 123 456", html="<p>123 456</p>")
BREVO = Brevo(sender="no-reply@credteller.test", key="b" * 40)
MAILJET = Mailjet(sender="no-reply@credteller.test", key="public:private")


class Company:
    """Stands in for HTTPSConnection, and answers what a test wants."""

    def __init__(self, status: int, answer: object) -> None:
        self.status, self.answer, self.closed = status, answer, False
        self.asked: tuple[str, str, dict[str, Any], dict[str, str]] | None = None

    def __call__(self, host: str, *, timeout: float) -> Company:
        assert timeout <= 5
        self.host = host
        return self

    def request(self, method: str, path: str, body: str, headers: dict[str, str]) -> None:
        self.asked = (method, path, json.loads(body), headers)

    def getresponse(self) -> Company:
        return self

    def read(self, most: int) -> bytes:
        text = self.answer if isinstance(self.answer, str) else json.dumps(self.answer)
        return text.encode()[:most]

    def close(self) -> None:
        self.closed = True


@pytest.fixture
def company(monkeypatch: pytest.MonkeyPatch) -> Any:
    def answers(status: int, answer: object) -> Company:
        made = Company(status, answer)
        monkeypatch.setattr(carriers, "HTTPSConnection", made)
        return made

    return answers


def test_brevo_gets_the_message(company: Any) -> None:
    asked = company(201, {"messageId": "<1@smtp-relay.mailin.fr>"})
    assert BREVO.send("nakato@example.com", EMAIL) == "<1@smtp-relay.mailin.fr>"
    method, path, body, headers = asked.asked
    assert (asked.host, method, path, headers["api-key"]) == ("api.brevo.com", "POST", "/v3/smtp/email", "b" * 40)
    assert (body["to"], body["sender"]["email"]) == ([{"email": "nakato@example.com"}], "no-reply@credteller.test")
    assert (body["subject"], body["textContent"], body["htmlContent"]) == (EMAIL.subject, EMAIL.text, EMAIL.html)
    assert asked.closed


def test_mailjet_gets_the_message_and_follows_no_link(company: Any) -> None:
    asked = company(200, {"Messages": [{"Status": "success", "To": [{"MessageID": 456}]}]})
    assert MAILJET.send("nakato@example.com", EMAIL) == "456"
    method, path, body, headers = asked.asked
    assert (asked.host, method, path) == ("api.mailjet.com", "POST", "/v3.1/send")
    kind, proof = headers["Authorization"].split()
    assert (kind, b64decode(proof).decode()) == ("Basic", MAILJET.key)
    [message] = body["Messages"]
    assert (message["To"], message["TrackClicks"], message["TrackOpens"]) == (
        [{"Email": "nakato@example.com"}], "disabled", "disabled",
    )  # fmt: skip


@pytest.mark.parametrize("carrier", [BREVO, MAILJET])
@pytest.mark.parametrize(
    ("status", "refused"), [(400, True), (401, False), (403, False), (429, False), (500, False), (302, False)]
)
def test_a_company_that_does_not_take_it_says_so(company: Any, carrier: Any, status: int, refused: bool) -> None:
    asked = company(status, {"message": "nakato@example.com is not valid"})
    with pytest.raises(NotTakenError) as problem:
        carrier.send("nakato@example.com", EMAIL)
    assert (problem.value.status, problem.value.refused) == (status, refused)
    assert str(problem.value) == f"{carrier.name} answered {status}", "and never what it quotes"
    assert asked.closed


def test_mailjet_can_refuse_with_a_200(company: Any) -> None:
    company(200, {"Messages": [{"Status": "error", "Errors": [{"ErrorMessage": "nakato@example.com"}]}]})
    with pytest.raises(NotTakenError) as problem:
        MAILJET.send("nakato@example.com", EMAIL)
    assert problem.value.refused


@pytest.mark.parametrize("carrier", [BREVO, MAILJET])
@pytest.mark.parametrize(
    "answer",
    [
        "",
        "<html>",
        "null",
        "1",
        '"x"',
        [],
        {},
        {"Messages": []},
        {"Messages": [None]},
        {"Messages": ["x"]},
        {"Messages": [{"To": []}]},
    ],
)
def test_a_strange_answer_still_means_that_it_was_taken(company: Any, carrier: Any, answer: object) -> None:
    company(200, answer)
    assert carrier.send("nakato@example.com", EMAIL) is None


def test_no_key_shows_when_something_goes_wrong() -> None:
    assert "b" * 40 not in repr(BREVO)
    assert "private" not in repr(MAILJET)


def test_a_company_that_answers_drop_by_drop_does_not_hold_up_the_other(monkeypatch: pytest.MonkeyPatch) -> None:
    class Slow(Company):
        def read(self, most: int) -> bytes:
            time.sleep(1)
            return super().read(most)

    monkeypatch.setattr(carriers, "HTTPSConnection", Slow(200, {}))
    monkeypatch.setattr(carriers, "DEADLINE_SECONDS", 0.05)
    with pytest.raises(TimeoutError):
        BREVO.send("nakato@example.com", EMAIL)

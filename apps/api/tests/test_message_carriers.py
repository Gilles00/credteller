"""The two email companies, without a network: what we ask them, and what we make of their answers."""

from __future__ import annotations

import json
import time
from base64 import b64decode
from datetime import UTC, datetime
from typing import Any
from urllib.parse import parse_qs, urlsplit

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

    def request(self, method: str, path: str, body: str | None, headers: dict[str, str]) -> None:
        self.asked = (method, path, json.loads(body or "{}"), headers)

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


SINCE = datetime(2026, 12, 30, 9, tzinfo=UTC)


def test_brevo_says_what_became_of_its_emails(monkeypatch: pytest.MonkeyPatch) -> None:
    """It is asked for what we need and nothing else: anyone can open an email a thousand times, and hide the rest."""
    said = {"delivered": ["1", "2"], "hardBounces": ["3"], "softBounces": ["2", "4"], "blocked": ["5"]}
    asked = []

    class Events(Company):
        def request(self, method: str, path: str, body: str | None, headers: dict[str, str]) -> None:
            super().request(method, path, body, headers)
            kind = parse_qs(urlsplit(path).query)["event"][0]
            asked.append((method, kind))
            self.answer = {"events": [*({"messageId": number, "event": kind} for number in said[kind]), {}, None, "x"]}

    monkeypatch.setattr(carriers, "HTTPSConnection", Events(200, {}))
    monkeypatch.setattr(carriers, "_BREVO_PAUSE_SECONDS", 0)
    assert BREVO.news(SINCE) == {
        "1": "arrived", "2": "arrived", "3": "no_such_address", "4": "bounced", "5": "bounced",
    }  # fmt: skip
    assert asked == [("GET", kind) for kind in said]


def test_brevo_gets_a_few_seconds_for_all_its_questions_together(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(carriers, "HTTPSConnection", Company(200, {"events": []}))
    monkeypatch.setattr(carriers, "_BREVO_PAUSE_SECONDS", 0.2)
    monkeypatch.setattr(carriers, "_NEWS_SECONDS", 0.1)
    with pytest.raises(TimeoutError):
        BREVO.news(SINCE)


def test_mailjet_says_what_became_of_its_emails(company: Any) -> None:
    said = [("sent", 0), ("queued", 0), ("hardbounced", 1), ("hardbounced", 3), ("blocked", 10), ("opened", 0)]
    data = [{"ID": number, "Status": status, "StateID": state} for number, (status, state) in enumerate(said, 1)]
    asked = company(200, {"Data": [*data, {}, None, "x"]})
    assert MAILJET.news(SINCE) == {
        "1": "arrived", "3": "no_such_address", "4": "bounced", "5": "bounced", "6": "arrived",
    }  # fmt: skip
    assert asked.asked[:2] == ("GET", f"/v3/REST/message?FromTS={int(SINCE.timestamp()) - 600}&Limit=1000")


@pytest.mark.parametrize("carrier", [BREVO, MAILJET])
@pytest.mark.parametrize(
    "answer",
    [
        "",
        "null",
        "[" * 100_000,
        f'{{"Data": [{{"ID": 1, "Status": {"[" * 55_000 + "]" * 55_000}}}]}}',
        [],
        {},
        {"events": None, "Data": None},
        {"events": "x", "Data": "x"},
        *(
            {"Data": [{"ID": number, "Status": "sent"}], "events": [{"messageId": number}]}
            for number in ("a\x00", "\ud800", "n" * 201, " \n", [], {"a": 1})
        ),
    ],
)
def test_a_strange_answer_is_no_news(
    company: Any, carrier: Any, answer: object, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(carriers, "_BREVO_PAUSE_SECONDS", 0)
    company(200, answer)
    assert carrier.news(SINCE) == {}

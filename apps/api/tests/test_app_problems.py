"""What the apps may tell: only the fields of the contract, and never so much that the API's own don't arrive."""

from __future__ import annotations

import io
import json
import time
from pathlib import Path
from typing import Any

import psycopg
import pytest
import yaml
from django.db import OperationalError
from django.test import Client

from credteller.core import app_problems, problems
from credteller.core.parsers import PlainJsonParser
from tests.conftest import FakeSentry

CONTRACT = Path(__file__).resolve().parents[3] / "docs" / "contracts" / "http" / "openapi.yaml"
PLACES = [
    {"file": ".next/static/chunks/0a1b.js", "line": 1, "column": 2044},
    {"file": ".next/server/chunks/ssr/next_@edge-runtime_[[...path]].js", "line": 3, "column": 9},
]
GOOD: dict[str, Any] = {"app": "lender", "side": "browser", "kind": "TypeError", "places": PLACES}


@pytest.fixture
def sentry(fake_sentry: FakeSentry, monkeypatch: pytest.MonkeyPatch) -> FakeSentry:
    monkeypatch.setattr(problems, "_others_told_enough", lambda *_: False)
    monkeypatch.setattr(app_problems.AppProblemView, "_count_visitor", lambda *_: None)
    return fake_sentry


def tell(body: object) -> Any:
    return Client().post("/v1/problems", body, content_type="application/json")


def test_a_problem_of_an_app_arrives(sentry: FakeSentry) -> None:
    response = tell(GOOD)
    assert (response.status_code, response.content) == (204, b"")
    message = sentry.message()
    assert (message["platform"], message["server_name"]) == ("javascript", "lender")
    assert message["tags"] == {"event": "app_error", "app": "lender", "side": "browser"}
    [value] = message["exception"]["values"]
    assert value["type"] == "TypeError"
    files = [frame["filename"] for frame in value["stacktrace"]["frames"]]
    assert files == [PLACES[1]["file"], PLACES[0]["file"]], "the place that broke comes last"


def test_a_problem_without_a_place_arrives_too(sentry: FakeSentry) -> None:
    assert tell({**GOOD, "places": []}).status_code == 204
    assert sentry.message()["exception"]["values"] == [{"type": "TypeError"}]


@pytest.mark.parametrize(
    "wrong",
    [
        {"message": "Nakato CM93022103XYZK"},
        {"app": "other"},
        {"app": "Nakato CM93022103XYZK"},
        {"side": "0772123456"},
        {"app": ["Nakato"]},
        {"side": "phone"},
        {"kind": "Nakato CM93022103XYZK"},
        {"kind": "0772123456"},
        {"kind": "TypeError\n"},
        {"places": [{**PLACES[0], "url": "/borrowers/0772123456"}]},
        {"places": [{**PLACES[0], "file": "https://credteller.example/borrowers?q=Nakato"}]},
        {"places": [{**PLACES[0], "file": ".next/static/a.js?q=0772123456"}]},
        {"places": [{**PLACES[0], "line": 0}]},
        {"places": PLACES * 11},
    ],
)
def test_anything_else_is_refused_and_goes_nowhere(
    sentry: FakeSentry, wrong: dict[str, Any], capsys: pytest.CaptureFixture[str]
) -> None:
    response = tell({**GOOD, **wrong})
    assert (response.status_code, response.json()["code"]) == (422, "VALIDATION_FAILED")
    assert sentry.requests == []
    seen = capsys.readouterr().out + response.content.decode()
    assert not any(private in seen for private in ("Nakato", "CM93022103XYZK", "0772123456"))


DEEP = "[" * 6000 + "]" * 6000


@pytest.mark.parametrize(
    ("body", "status"),
    [
        (json.dumps(GOOD).replace("lender", "\\ud800"), 400),
        (json.dumps(GOOD).replace("lender", "\\u0000"), 400),
        (json.dumps(GOOD).replace('"kind"', '"\\ud800"'), 400),
        (json.dumps(GOOD).replace('"lender"', DEEP), 400),
        (json.dumps(GOOD).replace("2044", DEEP), 400),
        (DEEP, 400),
        ("[" * 80_000 + "]" * 80_000, 413),
        (json.dumps({**GOOD, "places": [{}] * 300_000}), 413),
        (json.dumps({**GOOD, "places": [{}] * 4000}), 422),
    ],
)
def test_nobody_can_break_it_with_an_odd_body(sentry: FakeSentry, body: str, status: int) -> None:
    started = time.monotonic()
    response = tell(body)
    assert response.status_code == status
    assert len(response.content) < 1000
    assert time.monotonic() - started < 1
    assert sentry.requests == [], "nor does it count as a problem of the API"


def test_an_answer_says_what_is_wrong_in_plain_words(sentry: FakeSentry) -> None:
    fields = tell({**GOOD, "places": [{**PLACES[0], "line": 0}, {"line": 0}]}).json()["fields"]
    assert fields == {"places": ["Ensure this value is greater than or equal to 1.", "This field is required."]}


def test_two_mistakes_on_one_long_line_are_two_problems(sentry: FakeSentry) -> None:
    for column in (10, 9000, 9000):
        tell({**GOOD, "places": [{**PLACES[0], "column": column}]})
    assert len(sentry.requests) == 2


def test_a_problem_of_an_app_that_does_not_arrive_leaves_the_api_its_voice(sentry: FakeSentry) -> None:
    sentry.fails = TimeoutError()
    tell(GOOD)
    sentry.fails = None
    problems.tell(ValueError(), "unhandled_error")
    assert sentry.message()["server_name"] == "api"
    sentry.status = 429
    tell({**GOOD, "kind": "RangeError"})
    assert len(sentry.requests) == 1, "the apps are still quiet"
    problems._memory.quiet_until.clear()
    tell({**GOOD, "kind": "RangeError"})
    problems.tell(KeyError(), "unhandled_error")
    assert len(sentry.requests) == 2, "too many holds for all"


def test_without_a_count_only_the_api_goes_on(fake_sentry: FakeSentry, monkeypatch: pytest.MonkeyPatch) -> None:
    def away(*_: object) -> None:
        raise OperationalError

    monkeypatch.setattr(problems, "request_transaction", away)
    monkeypatch.setattr(app_problems.AppProblemView, "_count_visitor", lambda *_: None)
    for kind in ("TypeError", "RangeError"):
        assert tell({**GOOD, "kind": kind}).status_code == 204
    assert fake_sentry.requests == []
    problems.tell(ValueError(), "unhandled_error")
    assert len(fake_sentry.requests) == 1
    # The database is back.
    monkeypatch.setattr(problems, "_others_told_enough", lambda *_: False)
    tell({**GOOD, "kind": "TypeError"})
    assert len(fake_sentry.requests) == 2, "what was refused may be told now"


def test_only_utf_8_is_read(sentry: FakeSentry) -> None:
    body = json.dumps({**GOOD, "kind": "é"}, ensure_ascii=False).encode()
    slow = b'"-' + b"a" * 16_000 + b'"'
    for charset, sent in (("latin-1", body), ("punycode", slow), ("utf-16", body)):
        content_type = f"application/json; charset={charset}"
        # `post` would write the body again in that encoding.
        response = Client().generic("POST", "/v1/problems", sent, content_type=content_type)
        assert response.status_code == 422, "read, and then refused for what it says"
    read = PlainJsonParser().parse(io.BytesIO('"é"'.encode()), None, {"encoding": "latin-1"})
    assert read == "é"


def test_what_is_no_problem_at_all_is_refused(sentry: FakeSentry) -> None:
    assert tell("{").status_code == 400
    assert tell([GOOD]).status_code == 422
    assert tell({}).status_code == 422
    assert sentry.requests == []


def test_the_apps_never_use_up_what_the_api_needs(sentry: FakeSentry) -> None:
    for number in range(problems.FROM_APPS.each + 5):
        assert tell({**GOOD, "kind": "E" * (number + 1)}).status_code == 204
    assert len(sentry.requests) == problems.FROM_APPS.each
    problems.tell(ValueError(), "unhandled_error")
    assert sentry.message()["server_name"] == "api"


def test_a_month_stays_within_the_free_plan() -> None:
    assert (problems.FROM_API.together + problems.FROM_APPS.together) * 31 < 5000


def test_the_code_takes_what_the_contract_says() -> None:
    schema = yaml.safe_load(CONTRACT.read_text())["components"]["schemas"]["AppProblem"]
    place = schema["properties"]["places"]["items"]
    assert set(schema["required"]) == set(schema["properties"]) == set(app_problems.AppProblemSerializer().fields)
    assert set(place["required"]) == set(place["properties"]) == set(app_problems.PlaceSerializer().fields)
    pattern = place["properties"]["file"]["pattern"].removeprefix("^").removesuffix("$")
    assert rf"\A{pattern}\Z" == app_problems.FILE


@pytest.mark.database
@pytest.mark.usefixtures("database")
def test_a_visitor_is_stopped_and_the_apps_have_their_own_count(
    fake_sentry: FakeSentry, admin_db: psycopg.Connection[tuple[object, ...]]
) -> None:
    admin_db.execute("truncate private.rate_limit")
    answers = [tell(GOOD).status_code for _ in range(12)]
    assert answers == [204] * 10 + [429] * 2
    assert len(fake_sentry.requests) == 1
    counted = admin_db.execute("select name from private.rate_limit order by name").fetchall()
    assert counted == [("app_problem",), ("app_problems",), ("app_problems_by_one",), ("problem",)]
    admin_db.execute("truncate private.rate_limit")


@pytest.mark.database
@pytest.mark.usefixtures("database")
def test_one_visitor_cannot_use_up_what_the_apps_may_tell(
    fake_sentry: FakeSentry, admin_db: psycopg.Connection[tuple[object, ...]], monkeypatch: pytest.MonkeyPatch
) -> None:
    admin_db.execute("truncate private.rate_limit")

    def another(number: int, address: str) -> None:
        body = {**GOOD, "kind": "E" * (number + 1)}
        Client(REMOTE_ADDR=address).post("/v1/problems", body, content_type="application/json")

    for number in range(8):
        another(number, "203.0.113.9")
    assert len(fake_sentry.requests) == problems.FROM_APPS.visitor
    # Refused for that visitor only. Another one who meets the same is heard, in this copy and in a new one.
    another(5, "198.51.100.7")
    assert len(fake_sentry.requests) == problems.FROM_APPS.visitor + 1
    for _ in range(3):
        monkeypatch.setattr(problems, "_memory", problems._Memory())
        another(6, "203.0.113.9")
    monkeypatch.setattr(problems, "_memory", problems._Memory())
    another(6, "198.51.100.7")
    assert len(fake_sentry.requests) == problems.FROM_APPS.visitor + 2
    admin_db.execute("truncate private.rate_limit")

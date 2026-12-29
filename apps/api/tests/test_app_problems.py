"""What the apps may tell: only the fields of the contract, and never so much that the API's own don't arrive."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import psycopg
import pytest
import yaml
from django.test import Client

from credteller.core import app_problems, problems
from tests.conftest import FakeSentry

CONTRACT = Path(__file__).resolve().parents[3] / "docs" / "contracts" / "http" / "openapi.yaml"
PLACES = [
    {"file": ".next/static/chunks/0a1b.js", "line": 1, "column": 2044},
    {"file": ".next/static/chunks/app/[[...path]]/page.js", "line": 3, "column": 9},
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
    assert counted == [("app_problem",), ("app_problems",), ("problem",)]
    admin_db.execute("truncate private.rate_limit")

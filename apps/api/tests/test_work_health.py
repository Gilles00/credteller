"""The two addresses that the outside check opens for background work. supabase/tests/003 tests when work is late."""

from collections.abc import Iterator

import psycopg
import pytest
from django.db import OperationalError, ProgrammingError
from django.test import Client

from credteller.core import health
from credteller.core.limits import Limit

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("database", "_empty")]

Admin = psycopg.Connection[tuple[object, ...]]
LENDER = "6f1e1c1e-0000-4000-8000-000000000001"


@pytest.fixture
def _empty(admin_db: Admin) -> Iterator[None]:
    def empty() -> None:
        admin_db.execute("delete from pgmq.q_nightly")
        admin_db.execute("truncate private.job_run, private.failed_work, private.rate_limit")

    empty()
    yield
    empty()


def ask() -> dict[str, tuple[int, object]]:
    answers = {name: Client().get(f"/v1/health/{name}") for name in ("late", "failed")}
    return {name: (answer.status_code, answer.json()) for name, answer in answers.items()}


OK = (200, {"status": "ok"})
TROUBLE = (503, {"status": "trouble"})


def test_all_is_well() -> None:
    assert ask() == {"late": OK, "failed": OK}


def test_each_address_has_a_count_of_its_own(admin_db: Admin, monkeypatch: pytest.MonkeyPatch) -> None:
    ask()
    counts = admin_db.execute("select name from private.rate_limit order by 1").fetchall()
    assert counts == [("work_failed",), ("work_late",)]
    monkeypatch.setattr(health.WorkLateView, "limit", Limit("work_late", per_address=1))
    refused = Client().get("/v1/health/late")
    assert (refused.status_code, refused.json()["code"]) == (429, "TOO_MANY_REQUESTS")
    assert ask()["failed"] == OK
    assert Client().get("/v1/health").status_code == 200


def test_work_that_nobody_takes_raises_only_its_own_alarm(admin_db: Admin) -> None:
    admin_db.execute("select private.put_work('clean_up')")
    admin_db.execute("update pgmq.q_nightly set vt = now() - interval '2 hours'")
    assert ask() == {"late": TROUBLE, "failed": OK}


def test_work_that_was_given_up_shows_until_someone_looked_at_it(admin_db: Admin) -> None:
    admin_db.execute(
        "insert into private.failed_work (job, company_id, data, error, put_at)"
        " values ('clean_up', %s, '{}', 'Broken', now())",
        (LENDER,),
    )
    assert ask() == {"late": OK, "failed": TROUBLE}  # The whole answer: nothing about the work or the lender.
    admin_db.execute("update private.failed_work set seen_at = now()")
    assert ask() == {"late": OK, "failed": OK}


@pytest.mark.parametrize("error", [OperationalError, ProgrammingError])
def test_a_database_error_is_never_all_is_well(monkeypatch: pytest.MonkeyPatch, error: type[Exception]) -> None:
    def refuse(*_: object) -> None:
        raise error('relation "pgmq.q_nightly" does not exist')

    monkeypatch.setattr(health, "execute", refuse)
    for name in ("late", "failed"):
        answer = Client(raise_request_exception=False).get(f"/v1/health/{name}")
        assert answer.status_code == 503
        assert "pgmq" not in answer.content.decode()

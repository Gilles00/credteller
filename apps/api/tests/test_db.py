"""The heart of the security design: what one lender can reach, and what a pooled connection remembers."""

from __future__ import annotations

from collections.abc import Iterator
from uuid import UUID, uuid4

import psycopg
import pytest
from django.core.exceptions import ImproperlyConfigured
from django.db import DatabaseError

from credteller.core.db import Caller, Role, coming_from, execute, request_transaction, system_task, system_transaction

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("database")]

KATO = UUID("6f1e1c1e-0000-4000-8000-000000000001")
MBABAZI = UUID("6f1e1c1e-0000-4000-8000-000000000002")


def user_of(company: UUID) -> Caller:
    return Caller(role=Role.LENDER, actor_id=uuid4(), company_id=company, session_id=uuid4())


@pytest.fixture
def _loans(admin_db: psycopg.Connection[tuple[object, ...]]) -> Iterator[None]:
    """A table like the real ones will be: the lender's id on each row, and access rules on."""
    admin_db.execute(
        """
        create table app.probe (id serial primary key, company_id uuid not null, borrower text not null);
        alter table app.probe enable row level security, force row level security;
        create policy lender on app.probe for all to ct_lender
          using (company_id = (select private.company_id()))
          with check (company_id = (select private.company_id()));
        grant select, insert on app.probe to ct_lender;
        grant usage on sequence app.probe_id_seq to ct_lender;
        """
    )
    admin_db.execute(
        "insert into app.probe (company_id, borrower) values (%s, 'Okello'), (%s, 'Namuli')", (KATO, MBABAZI)
    )
    yield
    admin_db.execute("drop table app.probe")


@pytest.mark.usefixtures("_loans")
def test_a_lender_sees_only_their_own_rows_without_any_filter_in_the_query() -> None:
    with request_transaction(user_of(KATO)):
        assert execute("select borrower from app.probe") == [("Okello",)]
    with request_transaction(user_of(MBABAZI)):
        assert execute("select borrower from app.probe") == [("Namuli",)]


@pytest.mark.usefixtures("_loans")
def test_a_lender_cannot_ask_for_or_write_another_lenders_row() -> None:
    with request_transaction(user_of(KATO)):
        assert execute("select borrower from app.probe where company_id = %s", (MBABAZI,)) == []
    with pytest.raises(DatabaseError), request_transaction(user_of(KATO)):
        execute("insert into app.probe (company_id, borrower) values (%s, 'x')", (MBABAZI,))


@pytest.mark.usefixtures("_loans")
@pytest.mark.parametrize("caller", [Caller(), Caller(Role.STAFF, uuid4()), Caller(Role.BORROWER, uuid4())])
def test_nobody_else_can_open_the_table(caller: Caller) -> None:
    with pytest.raises(DatabaseError), request_transaction(caller):
        execute("select borrower from app.probe")


@pytest.mark.usefixtures("_loans")
@pytest.mark.parametrize(
    "attack",
    [
        "Okello' or '1'='1",
        "'; drop table app.probe; --",
        "x' union select borrower from app.probe --",
        "\\'; set role ct_worker; --",
    ],
)
def test_text_from_a_person_is_never_run_as_sql(attack: str) -> None:
    with request_transaction(user_of(KATO)):
        assert execute("select borrower from app.probe where borrower = %s", (attack,)) == []
        execute("insert into app.probe (company_id, borrower) values (%s, %s)", (KATO, attack))
        assert execute("select borrower from app.probe where borrower = %s", (attack,)) == [(attack,)]
        assert execute("select count(*)::int from app.probe") == [(2,)]


def test_nothing_stays_on_the_connection_after_a_request() -> None:
    with request_transaction(user_of(KATO)):
        assert execute("select current_user::text, private.company_id()") == [("ct_lender", KATO)]
    rows = execute("select current_user::text, coalesce(current_setting('ct.company_id', true), '')")
    assert rows == [("credteller_api", "")]


def test_the_api_can_do_nothing_before_it_switches() -> None:
    with pytest.raises(DatabaseError):
        execute("select private.actor_id()")
    with pytest.raises(DatabaseError):
        execute("set role postgres")


def test_an_error_undoes_the_request() -> None:
    with pytest.raises(RuntimeError, match="stop"), request_transaction(Caller()):
        raise RuntimeError("stop")
    with request_transaction(Caller()):
        assert execute("select current_user::text") == [("ct_public",)]


def test_only_a_marked_job_can_act_as_the_worker() -> None:
    with pytest.raises(ImproperlyConfigured), system_transaction():
        pass

    @system_task
    def job() -> list[tuple[object, ...]]:
        with system_transaction():
            return execute("select current_user::text")

    assert job() == [("ct_worker",)]


def test_a_request_cannot_open_a_second_transaction_as_someone_else() -> None:
    with request_transaction(Caller()), pytest.raises(RuntimeError), request_transaction(user_of(KATO)):
        pass


@pytest.mark.database
@pytest.mark.usefixtures("database")
def test_an_internet_address_stays_with_its_own_request() -> None:
    def address() -> object:
        return execute("select current_setting('ct.visitor', true)")[0][0]

    def now() -> object:
        with request_transaction(Caller()):
            return address()

    @system_task
    def background_work() -> object:
        with system_transaction():
            return address()

    def fails() -> None:
        with coming_from("203.0.113.9"), request_transaction(Caller()):
            assert address() == "203.0.113.9"
            raise ZeroDivisionError

    with coming_from("203.0.113.9"):
        assert now() == "203.0.113.9"
        assert background_work() == "", "nobody's request"
    assert now() == ""
    with pytest.raises(ZeroDivisionError):
        fails()
    assert [now() for _ in range(4)] == [""] * 4, "on every shared connection"

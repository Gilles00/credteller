"""The record, with real transactions: a change and its line are both there, or neither is."""

from __future__ import annotations

from collections.abc import Iterator
from uuid import UUID

import psycopg
import pytest
from django.db import DatabaseError

from credteller.core.db import Caller, Role, execute, request_transaction
from credteller.core.record import write_down
from tests.conftest import KATO

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people", "_sample")]

Admin = psycopg.Connection[tuple[object, ...]]
_CHANGE = "select private.sample_change(%s)"


@pytest.fixture
def _sample(admin_db: Admin, people: None) -> Iterator[None]:
    """A kind of change, and a function that makes one."""
    remove = "drop function if exists private.sample_change(text)"
    admin_db.execute(remove)
    admin_db.execute(
        "insert into audit.kind (action, about, fields) values ('sample_changed', 'company', '{name}')"
        " on conflict do nothing"
    )
    admin_db.execute(
        "create function private.sample_change(p text) returns void language sql security definer set search_path = ''"
        " as $$ update app.company set legal_name = p where id = private.company_id() $$"
    )
    admin_db.execute("grant execute on function private.sample_change(text) to ct_lender")
    yield
    admin_db.execute(remove)


@pytest.fixture
def brian(people: None, admin_db: Admin) -> Caller:
    [(found,)] = admin_db.execute("select id from app.user where name = 'Brian Kato'").fetchall()
    assert isinstance(found, UUID)
    return Caller(role=Role.LENDER, actor_id=found, company_id=KATO)


def now(admin_db: Admin) -> tuple[object, list[tuple[object, ...]]]:
    [(name,)] = admin_db.execute("select legal_name::text from app.company where id = %s", (KATO,)).fetchall()
    return name, admin_db.execute("select user_id, action, old, new, reason from audit.entry").fetchall()


def test_a_change_and_its_line_are_saved_together(brian: Caller, admin_db: Admin) -> None:
    [(branch,)] = admin_db.execute("select id from app.branch where name = 'Mbarara'").fetchall()
    assert isinstance(branch, UUID)
    old, new = {"name": "Kato Quick Loans"}, {"name": "Kato Loans"}
    with request_transaction(brian):
        execute(_CHANGE, ("Kato Loans",))
        write_down("sample_changed", KATO, old=old, new=new, reason="shorter", branch=branch)
    line = (brian.actor_id, "sample_changed", old, new, "shorter")
    assert now(admin_db) == ("Kato Loans", [line])
    assert admin_db.execute("select branch_id, about_id from audit.entry").fetchall() == [(branch, KATO)]


def test_a_change_that_fails_leaves_no_line(brian: Caller, admin_db: Admin) -> None:
    def fails() -> None:
        with request_transaction(brian):
            execute(_CHANGE, ("Kato Loans",))
            write_down("sample_changed", KATO)
            raise ZeroDivisionError

    with pytest.raises(ZeroDivisionError):
        fails()
    assert now(admin_db) == ("Kato Quick Loans", [])


def test_a_command_that_writes_nothing_down_changes_nothing(brian: Caller, admin_db: Admin) -> None:
    with pytest.raises(DatabaseError, match="NOT_WRITTEN_DOWN"), request_transaction(brian):
        execute(_CHANGE, ("Kato Loans",))
    assert now(admin_db) == ("Kato Quick Loans", [])


def test_a_line_of_the_transaction_before_doesnt_count(brian: Caller, admin_db: Admin) -> None:
    with request_transaction(brian):
        write_down("sample_changed", KATO)
    with pytest.raises(DatabaseError, match="NOT_WRITTEN_DOWN"), request_transaction(brian):
        execute(_CHANGE, ("Kato Loans",))
    assert now(admin_db)[0] == "Kato Quick Loans"


def test_a_secret_has_no_way_in(brian: Caller, admin_db: Admin) -> None:
    with pytest.raises(DatabaseError, match="NOT_A_NAMED_FIELD"), request_transaction(brian):
        write_down("sample_changed", KATO, new={"password": "a kettle 9"})
    assert now(admin_db)[1] == []

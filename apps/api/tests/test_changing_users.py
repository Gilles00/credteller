"""An owner changes a user, at the same moment as something else. The rest is in supabase/tests/013."""

from __future__ import annotations

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor

import psycopg
import pytest

from credteller.core.sessions import token_hash
from tests.conftest import ADMIN_URL
from tests.test_codes import (
    PASSWORD,
    SUBJECT,
    Connection,
    alone,
    ask,
    meanwhile,
    sends,
    sent,
    signed_in,
    until_waiting,
)
from tests.test_invitations import by_owner

__all__ = ["sends"]
pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people")]

HERS = "(select id from app.user where name = 'Patience Atuhaire')"
TURN_OFF = f"select private.turn_off_user({HERS})"
TURN_ON = f"select private.turn_on_user({HERS})"
INVITE = """
    select state from private.invite_user('Allan Mugume', 'allan@example.com', null,
      (select id from app.role where name = 'Cashier' and company_id is null),
      array(select id from app.branch where name = 'Mbarara'))
"""
CHANGE = f"""
    select private.change_user({HERS}, (select id from app.role where name = %s and company_id is null),
      array(select id from app.branch where name = 'Mbarara'))
"""
LEFT = (
    f"select status, (select count(*) from private.session s where s.user_id = u.id) from app.user u where id = {HERS}"
)
START = f"select private.start_session('lender', {HERS}, %s)"
HALF_WAY = """
    insert into private.login_challenge (browser_hash, kind, purpose, step, subject, email)
    values (%s, %s, 'new_password', 'proven', %s, %s)
"""
SET_NEW = "select next_step from private.set_new_password(%s, %s, %s, %s)"


@pytest.fixture
def _no_email_left(admin_db: Connection) -> Iterator[None]:
    """Work that is left waiting is taken by a test of the jobs, instead of its own."""
    yield
    admin_db.execute("delete from private.message")
    admin_db.execute("truncate pgmq.q_notices")


RIGHT = """
    select next_step from private.code_was_right('lender', %s,
      (select id from private.login_challenge where browser_hash = %s), true, %s)
"""


def turn_off(there: Connection) -> object:
    return by_owner(there, TURN_OFF)


def test_turning_off_and_a_new_password_do_not_wait_for_each_other(admin_db: Connection) -> None:
    """Both want the lock and the row. With one of them the other way round, the database ends one: a deadlock."""
    admin_db.execute(HALF_WAY, (token_hash("forgot it"), "lender", SUBJECT, "patience@example.com"))
    values = ("lender", token_hash("forgot it"), PASSWORD, token_hash("new"))
    with ThreadPoolExecutor(2) as pool, psycopg.connect(ADMIN_URL) as working:
        signed_in(working, "Patience Atuhaire")
        assert ask(working, "select private.hold_session()") == (True,)
        off = pool.submit(alone, turn_off)
        until_waiting(admin_db, 1)
        new = pool.submit(alone, lambda there: ask(there, SET_NEW, *values)[0])
        until_waiting(admin_db, 2)
        working.commit()
        assert off.result() is True
        assert new.result() == "ended"
    assert ask(admin_db, LEFT) == ("off", 0)
    admin_db.execute("delete from private.login_challenge")


@pytest.mark.parametrize("what", ["turn off", "turn on", "new password", "new password of staff"])
def test_the_lock_comes_before_the_row(what: str, admin_db: Connection) -> None:
    """In all of them. Who has the lock can still take the row, so nobody waits in a circle."""
    kind, table, name, email = (
        ("staff", "staff_user", "Peace Akello", "peace@example.com")
        if what.endswith("staff")
        else ("lender", "user", "Patience Atuhaire", "patience@example.com")
    )
    admin_db.execute(HALF_WAY, (token_hash("forgot it"), kind, SUBJECT, email))
    values = (kind, token_hash("forgot it"), PASSWORD, token_hash("new"))
    if what == "turn on":
        admin_db.execute(f"update app.user set status = 'off' where id = {HERS}")  # type: ignore[arg-type]
    lock = f"select pg_advisory_xact_lock(private.sessions_lock(id)) from app.{table} where name = %s"
    row = f"select from app.{table} where name = %s for update nowait"
    with meanwhile(admin_db, lambda there: there.execute(lock, (name,))) as pool:  # type: ignore[arg-type]
        works = {"turn off": turn_off, "turn on": lambda there: by_owner(there, TURN_ON)}
        work = works.get(what, lambda there: ask(there, SET_NEW, *values)[0])
        done = pool.submit(alone, work)
        until_waiting(admin_db, 1)
        admin_db.execute(row, (name,))  # type: ignore[arg-type]
    assert done.result() in {True, "on", "ended", "signed_in"}


def test_a_phone_is_signed_out_once_its_request_is_done(admin_db: Connection) -> None:
    phone = f"(select id from private.session where user_id = {HERS})"
    with ThreadPoolExecutor(1) as pool, psycopg.connect(ADMIN_URL) as working:
        signed_in(working, "Patience Atuhaire")
        assert ask(working, "select private.hold_session()") == (True,)
        out = pool.submit(alone, lambda there: by_owner(there, f"select private.sign_out_phone({HERS}, {phone})"))
        until_waiting(admin_db, 1)
        assert ask(admin_db, LEFT) == ("active", 1)
        working.commit()
        assert out.result() is True
    assert ask(admin_db, LEFT) == ("active", 0)


def test_who_gets_in_while_they_are_turned_off_is_out_too(admin_db: Connection) -> None:
    with meanwhile(admin_db, lambda there: ask(there, START, token_hash("just now"))) as pool:
        off = pool.submit(alone, turn_off)
    assert off.result() is True
    assert ask(admin_db, LEFT) == ("off", 0)


def test_nobody_gets_in_after_they_were_turned_off(admin_db: Connection) -> None:
    with meanwhile(admin_db, turn_off) as pool:
        entered = pool.submit(alone, lambda there: ask(there, START, token_hash("just now"))[0])
    assert entered.result() is False
    assert ask(admin_db, LEFT) == ("off", 0)


def test_of_two_changes_each_line_has_the_value_of_before(admin_db: Connection) -> None:
    with meanwhile(admin_db, lambda there: by_owner(there, CHANGE, "Accountant")) as pool:
        second = pool.submit(alone, lambda there: by_owner(there, CHANGE, "Loan officer"))
    assert second.result() == "changed"
    lines = "select old ->> 'role', new ->> 'role' from audit.entry where action = 'user_changed' order by at"
    assert admin_db.execute(lines).fetchall() == [("Cashier", "Accountant"), ("Accountant", "Loan officer")]


def test_who_is_being_turned_off_can_get_another_role_and_stays_off(admin_db: Connection) -> None:
    with meanwhile(admin_db, turn_off) as pool:
        changed = pool.submit(alone, lambda there: by_owner(there, CHANGE, "Accountant"))
    assert changed.result() == "changed"
    assert ask(admin_db, LEFT) == ("off", 0)


@pytest.mark.usefixtures("_no_email_left")
@pytest.mark.parametrize(("first", "second"), [(TURN_ON, INVITE), (INVITE, TURN_ON)])
def test_the_last_place_goes_to_one(first: str, second: str, admin_db: Connection) -> None:
    """Whether the owner turns someone on or invites someone, at the same moment."""
    admin_db.execute(f"update app.user set status = 'off' where id = {HERS}")  # type: ignore[arg-type]
    fill = """
        insert into app.user (company_id, role_id, status, name, email)
        select c.id, r.id, 'invited', 'Someone', n || '@example.com'
        from app.company c, app.role r, private.places_of(c.id) p, generate_series(p.used + 2, p.most) n
        where c.legal_name = 'Kato Quick Loans' and r.name = 'Cashier' and r.company_id is null
    """
    admin_db.execute(fill)
    with meanwhile(admin_db, lambda there: by_owner(there, first)) as pool:
        late = pool.submit(alone, lambda there: by_owner(there, second))
    assert late.result() == "full"


def test_who_is_turned_on_twice_at_the_same_moment_is_on_once(admin_db: Connection) -> None:
    admin_db.execute(f"update app.user set status = 'off' where id = {HERS}")  # type: ignore[arg-type]
    with meanwhile(admin_db, lambda there: by_owner(there, TURN_ON)) as pool:
        second = pool.submit(alone, lambda there: by_owner(there, TURN_ON))
    assert second.result() == "not_there"
    assert ask(admin_db, "select count(*) from audit.entry where action = 'user_turned_on'") == (1,)


@pytest.mark.parametrize("what", ["a code", "a business", "a new password"])
def test_what_was_half_done_before_is_over_after_turning_on(what: str, sends: None, admin_db: Connection) -> None:
    old, new = token_hash("old"), token_hash("new")
    if what == "a code":
        begin = (
            "select state from private.start_challenge('lender', 'sign_in', 'patience@example.com', %s, '{}', %s, %s)"
        )
        assert ask(admin_db, begin, SUBJECT, old, token_hash("none")) == ("code",)
        sent(admin_db)
    else:
        purpose = "sign_in" if what == "a business" else "new_password"
        admin_db.execute(
            "insert into private.login_challenge (browser_hash, kind, purpose, step, subject, email)"
            " values (%s, 'lender', %s, 'proven', %s, 'patience@example.com')",
            (old, purpose, SUBJECT),
        )
    assert by_owner(admin_db, TURN_OFF) is True
    assert by_owner(admin_db, TURN_ON) == "on"
    if what == "a code":
        answer = ask(admin_db, RIGHT, old, old, new)
    elif what == "a business":
        answer = ask(admin_db, f"select private.choose_business(%s, {HERS}, %s)", old, new)
    else:
        answer = ask(admin_db, SET_NEW, "lender", old, PASSWORD, new)
    assert answer == ("ended",)
    assert ask(admin_db, LEFT) == ("active", 0)

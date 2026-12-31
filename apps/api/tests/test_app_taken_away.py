"""A main admin's authenticator app goes, at the same moment as something else. The rest is in supabase/tests/017."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

import psycopg
import pytest

from credteller.core.sessions import token_hash
from tests.conftest import ADMIN_URL
from tests.test_changing_staff import HOLD, START, WHO, by, gloria
from tests.test_codes import Connection, alone, ask, meanwhile, until_waiting

__all__ = ["gloria"]
pytestmark = [pytest.mark.database, pytest.mark.usefixtures("gloria")]

GLORIA, SARAH = "Gloria Atim", "Sarah Nambi"
TAKE = f"select private.take_app_away({WHO}, 'The phone was stolen.')"
OTHER = "select private.other_phone()"
APP = f"""
    with made as (select {WHO} as id)
    insert into private.authenticator (staff_user_id, secret_id, challenge_id, proven_at)
    select id, vault.create_secret('00', 'authenticator ' || id), id, now() from made
"""
LEFT = f"""
    select (select count(*) from private.session where staff_user_id = {WHO}),
      (select count(*) from private.authenticator where staff_user_id = {WHO}),
      (select count(*) from private.spare_code where staff_user_id = {WHO})
"""


@pytest.fixture(autouse=True)
def apps(gloria: None, admin_db: Connection) -> None:
    for name in (GLORIA, SARAH):
        admin_db.execute(APP, (name,))
        admin_db.execute(f"select private.new_spare_codes({WHO})", (name,))


def test_who_gets_in_with_that_app_at_that_moment_is_out_too(admin_db: Connection) -> None:
    with meanwhile(admin_db, lambda there: ask(there, START, GLORIA, token_hash("just now"))) as pool:
        done = pool.submit(alone, lambda there: by(there, SARAH, TAKE, GLORIA))
    assert done.result() == "gone"
    assert ask(admin_db, LEFT, GLORIA, GLORIA, GLORIA) == (0, 0, 0)


HALF_WAY = """
    insert into private.login_challenge (browser_hash, kind, purpose, step, subject, email, passed)
    select %s, 'staff', 'sign_in', 'app', repeat('a', 64), 'gloria@example.com', array(select id from private.password)
"""
PASSWORD = f"insert into private.password (staff_user_id, hash) values ({WHO}, 'argon2$argon2id$made-up')"
FREE = f"select pg_try_advisory_xact_lock(private.sessions_lock({WHO}))"


def test_who_is_half_way_in_is_waited_for_first(admin_db: Connection) -> None:
    """private.try_app holds what is half done and then wants the person, so nothing of the person is held by then."""
    admin_db.execute(PASSWORD, (GLORIA,))
    admin_db.execute(HALF_WAY, (token_hash("half way"),))
    with meanwhile(admin_db, lambda there: there.execute("select from private.login_challenge for update")) as pool:
        done = pool.submit(alone, lambda there: by(there, SARAH, TAKE, GLORIA))
        until_waiting(admin_db, 1)
        assert ask(admin_db, FREE, GLORIA) == (True,)
        admin_db.execute("select from app.staff_user where name = %s for update nowait", (GLORIA,))
    assert done.result() == "gone"
    assert ask(admin_db, "select count(*) from private.login_challenge") == (0,)


def test_who_starts_meanwhile_is_not_waited_for_and_gets_nowhere(admin_db: Connection) -> None:
    """Waiting for them with the person in hand would be a circle."""
    admin_db.execute(PASSWORD, (GLORIA,))
    [code] = ask(admin_db, f"select (private.new_spare_codes({WHO}))[1]", GLORIA)
    lock = f"select pg_advisory_xact_lock_shared(private.sessions_lock({WHO}))"
    with (
        ThreadPoolExecutor(1) as pool,
        psycopg.connect(ADMIN_URL) as request,
        psycopg.connect(ADMIN_URL) as starts,
    ):
        request.execute(lock, (GLORIA,))
        done = pool.submit(alone, lambda there: by(there, SARAH, TAKE, GLORIA))
        until_waiting(admin_db, 1)
        admin_db.execute(HALF_WAY, (token_hash("meanwhile"),))
        starts.execute("select from private.login_challenge for update")
        request.commit()
        assert done.result(timeout=4) == "gone"
        tried = ask(starts, "select state from private.try_app(%s, %s, %s)", token_hash("meanwhile"), code, b"x" * 32)
        assert tried == ("wrong",)
        starts.commit()
    assert ask(admin_db, LEFT, GLORIA, GLORIA, GLORIA) == (0, 0, 0)


@pytest.mark.parametrize("statement", ["for no key update", "for share"])
def test_nobody_waits_in_a_circle_with_who_is_asked_again(statement: str, admin_db: Connection) -> None:
    """private.try_again holds the session first and then the app. So the app is taken after the session."""
    with ThreadPoolExecutor(1) as pool, psycopg.connect(ADMIN_URL) as there:
        ask(there, f"select 1 from private.session where staff_user_id = {WHO} {statement}", GLORIA)
        done = pool.submit(alone, lambda other: by(other, SARAH, TAKE, GLORIA))
        until_waiting(admin_db, 1)
        there.execute(f"select from private.authenticator where staff_user_id = {WHO} for update nowait", (GLORIA,))
        there.commit()
    assert done.result() == "gone"


def test_two_who_take_each_others_app_away_leave_one(admin_db: Connection) -> None:
    """Each request holds its own session, as every request does. The second is told that someone is busy."""
    with ThreadPoolExecutor(1) as pool, psycopg.connect(ADMIN_URL) as sarah, psycopg.connect(ADMIN_URL) as other:
        assert by(sarah, SARAH, HOLD) is True
        assert by(other, GLORIA, HOLD) is True
        first = pool.submit(ask, sarah, TAKE, GLORIA)
        until_waiting(admin_db, 1)
        assert ask(other, TAKE, SARAH) == ("busy",)
        assert ask(other, OTHER) == ("busy",)
        other.commit()
        assert first.result() == ("gone",)
        sarah.commit()
    assert ask(admin_db, LEFT, SARAH, SARAH, SARAH)[1:] == (1, 8)

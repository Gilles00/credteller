"""Getting in, from more than one place at the same moment. The rest is in supabase/tests/008_codes.test.sql."""

from __future__ import annotations

import time
from collections import Counter
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from threading import Barrier
from uuid import UUID

import psycopg
import pytest

from credteller.core.sessions import token_hash
from tests.conftest import ADMIN_URL

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people")]

Connection = psycopg.Connection[tuple[object, ...]]
PASSWORD = "argon2$argon2id$made-up"
SUBJECT = "ab" * 32


def ask(there: Connection, statement: str, *values: object) -> tuple[object, ...]:
    [row] = there.execute(statement, values).fetchall()  # type: ignore[arg-type]
    return row


def start(there: Connection, browser: str, *, old: str = "", passed: object = None, purpose: str = "sign_in") -> object:
    given = [] if passed is None else [passed]
    if given:
        there.execute("select private.password_was_right('lender', %s)", (SUBJECT,))
    statement = (
        "select state from private.start_challenge('lender', %s, 'brian@example.com', %s, %s::uuid[], %s, %s, %s)"
    )
    return ask(there, statement, purpose, SUBJECT, given, token_hash(browser), token_hash(old), "cd" * 32)[0]


def right(there: Connection, browser: str) -> object:
    there.execute("select private.try_code('lender', %s, true)", (token_hash(browser),))
    return found_right(there, browser)


def found_right(there: Connection, browser: str) -> object:
    """The session has the browser's name as its token."""
    statement = """
        select next_step from private.login_challenge c,
          private.code_was_right('lender', c.browser_hash, c.id, true, c.browser_hash) where c.browser_hash = %s
    """
    found = there.execute(statement, (token_hash(browser),)).fetchall()
    return found[0][0] if found else "ended"


def new_password(there: Connection, browser: str) -> object:
    statement = "select next_step from private.set_new_password('lender', %s, %s, %s)"
    return ask(there, statement, token_hash(browser), PASSWORD, token_hash(browser + " after it"))[0]


def sent(admin_db: Connection) -> None:
    admin_db.execute("update private.message set tried_at = now() where tried_at is null")


def sessions(admin_db: Connection, *browsers: str) -> object:
    hashes = [token_hash(browser) for browser in browsers]
    return ask(admin_db, "select count(*) from private.session where token_hash = any (%s)", hashes)[0]


@pytest.fixture
def password(admin_db: Connection) -> Iterator[object]:
    """Brian's, who is an owner."""
    statement = "insert into private.password (user_id, hash) select id, %s from app.user where name = 'Brian Kato'"
    yield ask(admin_db, statement + " returning id", PASSWORD)[0]
    admin_db.execute("delete from private.message")
    admin_db.execute("select pgmq.purge_queue('codes')")


def until_waiting(admin_db: Connection, how_many: int) -> None:
    until = time.monotonic() + 4
    while ask(admin_db, "select count(*) < %s from pg_locks where not granted", how_many) == (True,):
        assert time.monotonic() < until, "it didn't wait"
        time.sleep(0.01)


@contextmanager
def meanwhile(admin_db: Connection, first: Callable[[Connection], object]) -> Iterator[ThreadPoolExecutor]:
    """What is done in this block starts when `first` is done and not saved. That is saved once the other one waits."""
    with ThreadPoolExecutor(1) as pool, psycopg.connect(ADMIN_URL) as there:
        first(there)
        yield pool
        until_waiting(admin_db, 1)
        there.commit()


def alone(work: Callable[[Connection], object]) -> object:
    with psycopg.connect(ADMIN_URL, autocommit=True) as there:
        return work(there)


@pytest.mark.parametrize("what", ["try_code('lender', %s, true)", "try_password('lender', 'brian@example.com', %s)"])
def test_fifty_tries_at_the_same_moment_count_as_fifty(what: str, admin_db: Connection, password: UUID) -> None:
    start(admin_db, "browser", passed=password)
    value = token_hash("browser") if "code" in what else SUBJECT
    barrier = Barrier(10)

    def tries(_: int) -> list[object]:
        with psycopg.connect(ADMIN_URL, autocommit=True) as there:
            barrier.wait()
            return [ask(there, f"select wait from private.{what}", value)[0] for _ in range(5)]

    with ThreadPoolExecutor(10) as pool:
        waits = [wait for some in pool.map(tries, range(10)) for wait in some]
    assert Counter(wait == 0 for wait in waits) == {True: 5, False: 45}
    counted = "select wrong, locked_until > now() from private.sign_in_try where subject = %s"
    assert ask(admin_db, counted, SUBJECT) == (50, True)


def test_a_new_password_also_ends_a_session_that_is_being_made(admin_db: Connection, password: UUID) -> None:
    """Someone with the old password and a right code, at the moment that the owner saves a new one."""
    start(admin_db, "thief", passed=password)
    start(admin_db, "owner", purpose="new_password")
    sent(admin_db)
    assert right(admin_db, "owner") == "new_password"
    with meanwhile(admin_db, lambda there: right(there, "thief")) as pool:
        saved = pool.submit(alone, lambda there: new_password(there, "owner"))
    assert saved.result() == "signed_in"
    assert (sessions(admin_db, "thief"), sessions(admin_db, "owner after it")) == (0, 1)


def test_a_new_password_waits_for_whatever_else_ends_sessions(admin_db: Connection, password: UUID) -> None:
    start(admin_db, "owner", purpose="new_password")
    sent(admin_db)
    assert right(admin_db, "owner") == "new_password"
    lock = "select pg_advisory_xact_lock(private.sessions_lock(id)) from app.user where name = 'Brian Kato'"
    with meanwhile(admin_db, lambda there: there.execute(lock)) as pool:
        saved = pool.submit(alone, lambda there: new_password(there, "owner"))
    assert saved.result() == "signed_in"


def test_of_two_new_passwords_at_the_same_moment_one_is_set(admin_db: Connection, password: UUID) -> None:
    for browser in ("one", "two"):
        start(admin_db, browser, purpose="new_password")
    sent(admin_db)
    assert [right(admin_db, browser) for browser in ("one", "two")] == ["new_password"] * 2
    barrier = Barrier(2)

    def save(browser: str) -> object:
        def work(there: Connection) -> object:
            barrier.wait()
            return new_password(there, browser)

        return alone(work)

    with ThreadPoolExecutor(2) as pool:
        assert sorted(map(str, pool.map(save, ("one", "two")))) == ["ended", "signed_in"]


def test_a_right_code_and_a_new_start_in_one_browser_do_not_stop_each_other(
    admin_db: Connection, password: UUID
) -> None:
    start(admin_db, "browser", passed=password)
    sent(admin_db)
    admin_db.execute("update private.login_challenge set created_at = now() - interval '1 minute'")
    ask(admin_db, "select private.count_try('lender', %s)", SUBJECT)
    with ThreadPoolExecutor(2) as pool, psycopg.connect(ADMIN_URL) as holder:
        holder.execute("lock table private.message in share mode")  # The new start comes as far as its email.
        again = pool.submit(alone, lambda there: start(there, "again", old="browser", passed=password))
        until_waiting(admin_db, 1)
        code = pool.submit(alone, lambda there: found_right(there, "browser"))
        until_waiting(admin_db, 2)
        holder.commit()
        assert (again.result(), code.result()) == ("code", "ended")


def test_who_is_turned_off_while_they_get_in_has_no_session(admin_db: Connection) -> None:
    get_in = "select private.start_session('lender', id, %s) from app.user where name = 'Patience Atuhaire'"
    turn_off = "update app.user set status = 'off' where name = 'Patience Atuhaire'"
    with meanwhile(admin_db, lambda there: ask(there, get_in, token_hash("new"))) as pool:
        pool.submit(alone, lambda there: there.execute(turn_off))
    assert sessions(admin_db, "new") == 0

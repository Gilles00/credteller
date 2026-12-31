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
from tests.conftest import ADMIN_URL, APP_SECRET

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
    statement = "select state from private.start_challenge('lender', %s, 'brian@example.com', %s, %s::uuid[], %s, %s)"
    return ask(there, statement, purpose, SUBJECT, given, token_hash(browser), token_hash(old))[0]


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
def sends(admin_db: Connection) -> Iterator[None]:
    """For a test that sends something: nothing of it stays for the next one."""
    yield
    admin_db.execute("delete from private.message")
    admin_db.execute("select pgmq.purge_queue('codes')")


@pytest.fixture
def password(sends: None, admin_db: Connection) -> object:
    """Brian's, who is an owner."""
    statement = "insert into private.password (user_id, hash) select id, %s from app.user where name = 'Brian Kato'"
    return ask(admin_db, statement + " returning id", PASSWORD)[0]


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


# The authenticator app, and asking again.

TRY_APP = "select state from private.try_app(%s, %s, %s)"
TRY_AGAIN = "select state from private.try_again(%s)"


@pytest.fixture
def app_of_sarah(has_app: None, admin_db: Connection) -> str:
    """Sarah, a main admin, is at the step of her app in the browser of that name. The code that it shows now."""
    password_of_sarah = """
        insert into private.password (staff_user_id, hash) select id, %s from app.staff_user where name = 'Sarah Nambi'
        returning id
    """
    [known] = ask(admin_db, password_of_sarah, PASSWORD)
    at_the_app = "select state from private.start_challenge('staff', 'sign_in', 'sarah@example.com', %s, %s, %s, null)"
    assert ask(admin_db, at_the_app, SUBJECT, [known], token_hash("browser")) == ("app",)
    now = "select private.app_code(decode(%s, 'hex'), floor(extract(epoch from now()) / 30)::bigint)"
    return str(ask(admin_db, now, APP_SECRET)[0])


def signed_in(there: Connection, name: str) -> None:
    """From here on this connection asks as that person, in the last session that they started."""
    statement = """
        select set_config('ct.actor_id', u.id::text, false), set_config('ct.session_id', s.id::text, false),
          set_config('ct.company_id', coalesce(u.company_id::text, ''), false)
        from private.session s join (
          select id, name, company_id from app.user union all select id, name, null from app.staff_user
        ) u on u.id = coalesce(s.user_id, s.staff_user_id)
        where u.name = %s order by s.created_at desc limit 1
    """
    ask(there, statement, name)


def at_the_same_moment(times: int, statement: str, *values: object, person: str | None = None) -> Counter[object]:
    barrier = Barrier(10)

    def some(_: int) -> list[object]:
        with psycopg.connect(ADMIN_URL, autocommit=True) as there:
            if person:
                signed_in(there, person)
            barrier.wait()
            return [ask(there, statement, *values)[0] for _ in range(times // 10)]

    with ThreadPoolExecutor(10) as pool:
        return Counter(state for states in pool.map(some, range(10)) for state in states)


def test_fifty_wrong_codes_of_the_app_at_the_same_moment_count_as_fifty(
    admin_db: Connection, app_of_sarah: str
) -> None:
    states = at_the_same_moment(50, TRY_APP, token_hash("browser"), "not a code", token_hash("new"))
    assert states == {"wrong": 5, "locked": 45}
    assert ask(admin_db, "select wrong from private.sign_in_try") == (50,)
    assert ask(admin_db, TRY_APP, token_hash("browser"), app_of_sarah, token_hash("new")) == ("locked",)


def test_a_code_of_the_app_works_once_also_at_the_same_moment(admin_db: Connection, app_of_sarah: str) -> None:
    assert at_the_same_moment(10, TRY_APP, token_hash("browser"), app_of_sarah, token_hash("new"))["right"] == 1
    assert sessions(admin_db, "new") == 1


def test_a_code_that_confirms_does_not_sign_in_at_the_same_moment(admin_db: Connection, app_of_sarah: str) -> None:
    def confirm(there: Connection) -> None:
        signed_in(there, "Sarah Nambi")
        assert ask(there, TRY_AGAIN, app_of_sarah) == ("right",)

    values = (token_hash("browser"), app_of_sarah, token_hash("new"))
    with meanwhile(admin_db, confirm) as pool:
        get_in = pool.submit(alone, lambda there: ask(there, TRY_APP, *values)[0])
    assert get_in.result() == "wrong"


def test_a_code_that_was_written_down_works_once_also_at_the_same_moment(
    admin_db: Connection, app_of_sarah: str
) -> None:
    write_down = "select (private.new_spare_codes(id))[1] from app.staff_user where name = 'Sarah Nambi'"
    [code] = ask(admin_db, write_down)
    assert at_the_same_moment(10, TRY_APP, token_hash("browser"), code, token_hash("new"))["right"] == 1
    assert sessions(admin_db, "new") == 1


def test_asked_again_fifty_wrong_ones_at_the_same_moment_count_as_fifty(
    admin_db: Connection, app_of_sarah: str
) -> None:
    states = at_the_same_moment(50, TRY_AGAIN, "not a code", person="Sarah Nambi")
    assert states == {"wrong": 5, "locked": 45}
    assert ask(admin_db, "select wrong from private.sign_in_try") == (50,)
    signed_in(admin_db, "Sarah Nambi")
    assert ask(admin_db, TRY_AGAIN, app_of_sarah) == ("locked",)


def test_turning_off_signing_in_and_asking_again_do_not_stop_each_other(
    admin_db: Connection, app_of_sarah: str
) -> None:
    turn_off = "update app.staff_user set status = 'off' where name = 'Sarah Nambi'"
    with ThreadPoolExecutor(2) as pool, psycopg.connect(ADMIN_URL) as asked_again:
        signed_in(asked_again, "Sarah Nambi")
        asked_again.execute("select private.confirming()")  # holds the session, as each request does
        off = pool.submit(alone, lambda there: there.execute(turn_off).rowcount)
        until_waiting(admin_db, 1)
        values = (token_hash("browser"), app_of_sarah, token_hash("new"))
        get_in = pool.submit(alone, lambda there: ask(there, TRY_APP, *values)[0])
        until_waiting(admin_db, 2)
        assert ask(asked_again, TRY_AGAIN, "not a code") == ("wrong",)
        asked_again.commit()
        assert (off.result(), get_in.result()) == (1, "ended")
    assert ask(
        admin_db,
        "select count(*) from private.session s join app.staff_user u on u.id = staff_user_id"
        " where name = 'Sarah Nambi'",
    ) == (0,)


@pytest.mark.usefixtures("sends")
def test_a_new_password_and_a_code_for_asking_again_do_not_stop_each_other(admin_db: Connection) -> None:
    """Brian has no password yet, so both go by email."""
    start(admin_db, "forgot it", purpose="new_password")
    sent(admin_db)
    assert right(admin_db, "forgot it") == "new_password"
    signed_in(admin_db, "Brian Kato")
    assert ask(admin_db, "select state from private.ask_again()") == ("code",)
    sent(admin_db)
    with ThreadPoolExecutor(1) as pool, psycopg.connect(ADMIN_URL) as asked_again:
        signed_in(asked_again, "Brian Kato")
        asked_again.execute("select private.confirming()")
        new = pool.submit(alone, lambda there: new_password(there, "forgot it"))
        until_waiting(admin_db, 1)
        [code] = ask(asked_again, "select id from private.try_again('')")
        assert ask(asked_again, "select private.was_right_again(%s)", code) == (True,)
        asked_again.commit()
        assert new.result() == "signed_in"


SET_UP = "select encode(secret, 'hex') from private.set_up_app(%s)"


def half_way(admin_db: Connection, browser: str, step: str, purpose: str = "sign_in") -> None:
    """Another browser of the person in the fixture, at that step."""
    statement = """
        insert into private.login_challenge (id, browser_hash, kind, purpose, step, subject, email, passed)
        select gen_random_uuid(), %s, kind, %s, %s, subject, email, passed from private.login_challenge
        where browser_hash = %s
    """
    admin_db.execute(statement, (token_hash(browser), purpose, step, token_hash("browser")))


@pytest.mark.usefixtures("app_of_sarah")
def test_two_browsers_that_set_up_the_app_of_one_person_wait_for_each_other(admin_db: Connection) -> None:
    admin_db.execute("delete from private.authenticator")
    half_way(admin_db, "one", "set_up")
    half_way(admin_db, "another", "set_up")
    with meanwhile(admin_db, lambda there: ask(there, SET_UP, token_hash("one"))) as pool:
        second = pool.submit(alone, lambda there: ask(there, SET_UP, token_hash("another"))[0])
    kept = "select decrypted_secret from vault.decrypted_secrets s join private.authenticator a on a.secret_id = s.id"
    assert ask(admin_db, kept) == (second.result(),)


@pytest.mark.usefixtures("app_of_sarah")
def test_an_app_that_is_proven_at_this_moment_is_not_shown_again(admin_db: Connection) -> None:
    admin_db.execute("delete from private.authenticator")
    half_way(admin_db, "one", "set_up")
    half_way(admin_db, "another", "set_up")
    [secret] = ask(admin_db, SET_UP, token_hash("one"))
    now = "select private.app_code(decode(%s, 'hex'), floor(extract(epoch from now()) / 30)::bigint)"
    [code] = ask(admin_db, now, secret)
    values = (token_hash("one"), code, token_hash("new"))
    with meanwhile(admin_db, lambda there: ask(there, TRY_APP, *values)) as pool:
        second = pool.submit(alone, lambda there: there.execute(SET_UP, (token_hash("another"),)).fetchall())
    assert second.result() == []
    assert sessions(admin_db, "new") == 1


@pytest.mark.usefixtures("app_of_sarah")
def test_setting_up_the_app_and_a_new_password_do_not_stop_each_other(admin_db: Connection) -> None:
    admin_db.execute("delete from private.authenticator")
    half_way(admin_db, "forgot it", "proven", "new_password")
    set_new = "select next_step from private.set_new_password('staff', %s, %s, %s)"
    values = (token_hash("forgot it"), PASSWORD, token_hash("new"))

    def set_up(there: Connection) -> object:
        there.execute("set lock_timeout = '2s'")  # and not until the new password is there
        return ask(there, SET_UP, token_hash("just started"))[0]

    with ThreadPoolExecutor(1) as pool, psycopg.connect(ADMIN_URL) as holder:
        signed_in(holder, "Sarah Nambi")
        holder.execute("select private.confirming()")
        new = pool.submit(alone, lambda there: ask(there, set_new, *values)[0])
        until_waiting(admin_db, 1)
        half_way(admin_db, "just started", "set_up")
        assert alone(set_up)
        holder.commit()
        assert new.result() == "set_up_app"
    # Who started meanwhile showed the old password, so they start again.
    assert admin_db.execute(SET_UP, (token_hash("just started"),)).fetchall() == []
    tried = ask(admin_db, "select state from private.try_app(%s, '123456', %s)", token_hash("just started"), b"x" * 32)
    assert tried == ("ended",)


@pytest.mark.usefixtures("app_of_sarah", "sends")
def test_who_becomes_a_main_admin_while_they_sign_in_sets_up_the_app(admin_db: Connection) -> None:
    role = (
        "update app.staff_user set role_id = (select id from app.staff_role where name = %s) where name = 'Sarah Nambi'"
    )
    admin_db.execute("delete from private.authenticator")
    admin_db.execute(role, ("Finance officer",))
    half_way(admin_db, "code", "code")
    put = "select private.put_message('send_code', 'staff_sign_in_code', 'sarah@example.com', '{}', '1 hour')"
    [message] = ask(admin_db, put)
    admin_db.execute("update private.login_challenge set message_id = %s where step = 'code'", (message,))
    sent(admin_db)
    found = """
        select next_step from private.login_challenge c,
          private.code_was_right('staff', c.browser_hash, c.id, true, c.browser_hash) where c.browser_hash = %s
    """
    with meanwhile(admin_db, lambda there: there.execute(role, ("Main admin",))) as pool:
        step = pool.submit(alone, lambda there: ask(there, found, token_hash("code"))[0])
    assert step.result() == "set_up_app"
    assert sessions(admin_db, "code") == 0


@pytest.mark.usefixtures("sends")
def test_two_taps_at_the_same_moment_send_one_code(admin_db: Connection) -> None:
    def tap(there: Connection) -> object:
        signed_in(there, "Patience Atuhaire")
        return ask(there, "select state from private.ask_again()")[0]

    with meanwhile(admin_db, tap) as pool:
        second = pool.submit(alone, tap)
    assert second.result() == "too_soon"
    assert ask(admin_db, "select count(*) from private.message where kind = 'confirm_code'") == (1,)

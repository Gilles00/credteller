"""A main admin changes staff, at the same moment as something else. The rest is in supabase/tests/015."""

from __future__ import annotations

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor

import psycopg
import pytest

from credteller.core.sessions import token_hash
from tests.conftest import ADMIN_URL, SIGNED_IN, token_of
from tests.test_codes import SUBJECT, Connection, alone, ask, meanwhile, signed_in, until_waiting

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("gloria")]

WHO = "(select id from app.staff_user where name = %s)"
ROLE = "(select id from app.staff_role where name = %s)"
TURN_OFF = f"select private.turn_off_staff({WHO}, 'Left CredTeller.')"
TURN_ON = f"select private.turn_on_staff({WHO}, 'Came back.')"
CHANGE = f"select private.change_staff_role({WHO}, {ROLE}, 'Another job.')"
INVITE = f"select state from private.invite_staff('Isaac Opio', 'isaac@example.com', null, {ROLE})"
HOLD = "select private.hold_session()"
START = f"select private.start_session('staff', {WHO}, %s)"
ADMINS = """
    select u.name from app.staff_user u join app.staff_role r on r.id = u.role_id
    where r.is_main_admin and u.status = 'active' order by u.name
"""


@pytest.fixture
def gloria(people: None, admin_db: Connection) -> Iterator[None]:
    """A second main admin, next to Sarah."""
    admin_db.execute(
        "insert into app.staff_user (role_id, status, name, email)"
        " select id, 'active', 'Gloria Atim', 'gloria@example.com' from app.staff_role where is_main_admin"
    )
    name = "Gloria Atim"
    admin_db.execute(SIGNED_IN, (token_hash(token_of(name)), name, name))
    yield
    admin_db.execute("delete from private.message")
    admin_db.execute("select pgmq.purge_queue('notices')")


def by(there: Connection, who: str, statement: str, *values: object) -> object:
    signed_in(there, who)
    return ask(there, statement, *values)[0]


def left(admin_db: Connection, name: str) -> tuple[object, ...]:
    statement = "select status, (select count(*) from private.session s where s.staff_user_id = u.id)"
    return ask(admin_db, f"{statement} from app.staff_user u where name = %s", name)


@pytest.mark.parametrize("statement", [TURN_OFF, CHANGE])
def test_two_main_admins_who_turn_each_other_off_leave_one(statement: str, admin_db: Connection) -> None:
    """Each request holds on to its own session, as every request does. The second is told that someone is busy."""
    more = ("Viewer",) if statement == CHANGE else ()
    with ThreadPoolExecutor(1) as pool, psycopg.connect(ADMIN_URL) as sarah, psycopg.connect(ADMIN_URL) as gloria:
        assert by(sarah, "Sarah Nambi", HOLD) is True
        assert by(gloria, "Gloria Atim", HOLD) is True
        first = pool.submit(ask, sarah, statement, "Gloria Atim", *more)
        until_waiting(admin_db, 1)
        assert ask(gloria, statement, "Sarah Nambi", *more) == ("busy",)
        gloria.commit()
        assert first.result() in {("off",), ("changed",)}
        sarah.commit()
    assert admin_db.execute(ADMINS).fetchall() == [("Sarah Nambi",)]


def test_who_was_turned_off_a_moment_ago_turns_nobody_off(admin_db: Connection) -> None:
    with psycopg.connect(ADMIN_URL) as gloria:
        signed_in(gloria, "Gloria Atim")
        assert by(admin_db, "Sarah Nambi", TURN_OFF, "Gloria Atim") == "off"
        with pytest.raises(psycopg.errors.InsufficientPrivilege, match="ONLY_A_MAIN_ADMIN"):
            ask(gloria, TURN_OFF, "Sarah Nambi")
    assert admin_db.execute(ADMINS).fetchall() == [("Sarah Nambi",)]


@pytest.mark.parametrize(("statement", "status"), [(TURN_OFF, "off"), (CHANGE, "active")])
def test_who_gets_in_at_that_moment_is_out_too(statement: str, status: str, admin_db: Connection) -> None:
    more = ("Viewer",) if statement == CHANGE else ()
    with meanwhile(admin_db, lambda there: ask(there, START, "Peace Akello", token_hash("just now"))) as pool:
        done = pool.submit(alone, lambda there: by(there, "Sarah Nambi", statement, "Peace Akello", *more))
    assert done.result() in {"off", "changed"}
    assert left(admin_db, "Peace Akello") == (status, 0)


@pytest.mark.parametrize("statement", [TURN_OFF, CHANGE])
def test_the_lock_comes_before_the_row(statement: str, admin_db: Connection) -> None:
    """As in tests/test_changing_users.py. Who has the lock can still take the row, so nobody waits in a circle."""
    more = ("Viewer",) if statement == CHANGE else ()
    lock = f"select pg_advisory_xact_lock(private.sessions_lock({WHO}))"
    with meanwhile(admin_db, lambda there: there.execute(lock, ("Peace Akello",))) as pool:
        done = pool.submit(alone, lambda there: by(there, "Sarah Nambi", statement, "Peace Akello", *more))
        until_waiting(admin_db, 1)
        admin_db.execute("select from app.staff_user where name = 'Peace Akello' for update nowait")
    assert done.result() in {"off", "changed"}


def test_what_was_half_done_is_waited_for_and_over_after_turning_on(admin_db: Connection) -> None:
    """Otherwise a right code that comes at that moment lets them in once they are on (private.go_on)."""
    assert by(admin_db, "Sarah Nambi", TURN_OFF, "Peace Akello") == "off"
    admin_db.execute(
        "insert into private.login_challenge (browser_hash, kind, purpose, step, subject, email)"
        " values (%s, 'staff', 'sign_in', 'proven', %s, 'peace@example.com')",
        (token_hash("half way"), SUBJECT),
    )
    with meanwhile(admin_db, lambda there: there.execute("select from private.login_challenge for update")) as pool:
        turned = pool.submit(alone, lambda there: by(there, "Sarah Nambi", TURN_ON, "Peace Akello"))
    assert turned.result() == "on"
    assert ask(admin_db, "select count(*) from private.login_challenge") == (0,)


def test_of_two_invitations_to_one_address_one_is_sent(admin_db: Connection) -> None:
    with psycopg.connect(ADMIN_URL) as first:
        assert by(first, "Sarah Nambi", INVITE, "Support") == "invited"
        assert alone(lambda there: by(there, "Gloria Atim", INVITE, "Viewer")) == "busy"
        first.commit()
    assert alone(lambda there: by(there, "Gloria Atim", INVITE, "Viewer")) == "email_taken"
    assert ask(admin_db, "select count(*) from private.message where kind = 'staff_invitation'") == (1,)


SAVE = f"""
    select state from private.save_staff_role({ROLE}, 'Help desk', '{{}}', '{{}}', 'Less work.',
      (select private.staff_role_version(id) from app.staff_role where name = 'Support'))
"""
TAKE = f"select private.take_staff_role_away({ROLE}, 'Not needed.')"


def test_a_role_that_someone_gets_at_that_moment_is_not_taken_away(admin_db: Connection) -> None:
    admin_db.execute("insert into app.staff_role (name) values ('Helper')")
    with psycopg.connect(ADMIN_URL) as first:
        assert by(first, "Sarah Nambi", INVITE, "Helper") == "invited"
        assert alone(lambda there: by(there, "Gloria Atim", TAKE, "Helper")) == "busy"
        assert alone(lambda there: by(there, "Gloria Atim", SAVE, "Support")) == "busy"
        first.commit()
    assert alone(lambda there: by(there, "Gloria Atim", TAKE, "Helper")) == "in_use"
    assert alone(lambda there: by(there, "Gloria Atim", SAVE, "Support")) == "saved"

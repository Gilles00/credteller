"""Joining with an invitation: two at the same moment. The rest is in supabase/tests/010_invitations.test.sql."""

from __future__ import annotations

from collections.abc import Iterator

import psycopg
import pytest

from tests.test_codes import Connection, alone, ask, meanwhile

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people", "sends")]

INVITE = "select private.send_invitation('staff', id, '{}') from app.staff_user where name = 'Isaac Mugisha'"
FIRST = "select private.invite_first_main_admin('Sarah Nambi', %s)"


@pytest.fixture
def sends(people: None, admin_db: Connection) -> Iterator[None]:
    """For a test that sends something: nothing of it stays for the next one."""
    yield
    admin_db.execute("delete from private.message")
    admin_db.execute("select pgmq.purge_queue('notices')")


@pytest.fixture
def link(sends: None, admin_db: Connection) -> object:
    """Isaac's, who is invited."""
    admin_db.execute(
        "insert into app.staff_user (role_id, name, email)"
        " select id, 'Isaac Mugisha', 'isaac@example.com' from app.staff_role where name = 'Support'"
    )
    admin_db.execute(INVITE)
    return waiting(admin_db)


@pytest.fixture
def nobody(sends: None, admin_db: Connection) -> None:
    """A new environment, without any staff."""
    admin_db.execute("delete from private.session")
    admin_db.execute("delete from app.staff_user")


def waiting(admin_db: Connection) -> object:
    return ask(admin_db, "select id from private.user_invitation")[0]


def join(there: Connection, link: object, chosen: str = "first") -> object:
    return ask(there, "select private.join_staff(%s, %s)", link, f"argon2$argon2id${chosen}")[0]


def staff(admin_db: Connection) -> list[tuple[object, ...]]:
    statement = """
        select u.email, u.status, (select count(*) from private.user_invitation i where i.staff_user_id = u.id),
          (select hash from private.password p where p.staff_user_id = u.id)
        from app.staff_user u where u.status = 'invited' or u.email in ('isaac@example.com', 'sarah@example.com')
        order by u.email
    """
    return admin_db.execute(statement).fetchall()


def isaac(admin_db: Connection) -> tuple[object, ...]:
    [found] = [row for row in staff(admin_db) if row[0] == "isaac@example.com"]
    return found[1:]


def test_of_two_with_one_link_one_joins_and_keeps_their_password(admin_db: Connection, link: object) -> None:
    with meanwhile(admin_db, lambda there: join(there, link, "first")) as pool:
        second = pool.submit(alone, lambda there: join(there, link, "second"))
    assert second.result() is False
    assert isaac(admin_db) == ("active", 0, "argon2$argon2id$first")


def test_nobody_joins_with_a_link_that_is_being_replaced(admin_db: Connection, link: object) -> None:
    with meanwhile(admin_db, lambda there: there.execute(INVITE)) as pool:
        joined = pool.submit(alone, lambda there: join(there, link))
    assert joined.result() is False
    assert isaac(admin_db) == ("invited", 1, None)
    assert waiting(admin_db) != link


def test_nor_while_they_are_turned_off(admin_db: Connection, link: object) -> None:
    turn_off = "update app.staff_user set status = 'off' where name = 'Isaac Mugisha'"
    with meanwhile(admin_db, lambda there: there.execute(turn_off)) as pool:
        joined = pool.submit(alone, lambda there: join(there, link))
    assert joined.result() is False
    assert isaac(admin_db) == ("off", 0, None)


def test_who_is_joining_gets_no_other_invitation(admin_db: Connection, link: object) -> None:
    with meanwhile(admin_db, lambda there: join(there, link)) as pool:
        invited = pool.submit(alone, lambda there: there.execute(INVITE))
    with pytest.raises(psycopg.errors.InvalidParameterValue, match="NOT_INVITED"):
        invited.result()
    assert isaac(admin_db) == ("active", 0, "argon2$argon2id$first")


@pytest.mark.usefixtures("nobody")
def test_two_first_main_admins_are_one(admin_db: Connection) -> None:
    with meanwhile(admin_db, lambda there: there.execute(FIRST, ("other@example.com",))) as pool:
        second = pool.submit(alone, lambda there: there.execute(FIRST, ("sarah@example.com",)))
    second.result()
    assert staff(admin_db) == [("sarah@example.com", "invited", 1, None)]


@pytest.mark.usefixtures("nobody")
def test_there_is_no_other_first_main_admin_while_one_joins(admin_db: Connection) -> None:
    admin_db.execute(FIRST, ("sarah@example.com",))
    link = waiting(admin_db)
    with meanwhile(admin_db, lambda there: join(there, link)) as pool:
        second = pool.submit(alone, lambda there: there.execute(FIRST, ("mallory@example.com",)))
    with pytest.raises(psycopg.errors.ObjectNotInPrerequisiteState, match="THERE_IS_A_MAIN_ADMIN"):
        second.result()
    assert staff(admin_db) == [("sarah@example.com", "active", 0, "argon2$argon2id$first")]

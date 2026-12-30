"""Joining with an invitation: two at the same moment. The rest is in supabase/tests, 010 and 012."""

from __future__ import annotations

from collections.abc import Iterator

import psycopg
import pytest

from credteller.core.sessions import token_hash
from tests.conftest import KATO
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


# A lender's users.

INVITE_USER = """
    select state from private.invite_user(%s, %s, null, (select id from app.role where name = 'Cashier'),
      array(select id from app.branch where name = 'Mbarara'))
"""
BY_OWNER = """
    select set_config('ct.company_id', %s, false), set_config('ct.actor_id', id::text, false)
    from app.user where name = 'Brian Kato'
"""
STATUS = """
    select status, (select count(*) from private.session s where s.user_id = u.id) from app.user u where email = %s
"""


def by_owner(there: Connection, statement: str, *values: object) -> object:
    ask(there, BY_OWNER, str(KATO))
    return ask(there, statement, *values)[0]


def invite(there: Connection, who: str) -> object:
    return by_owner(there, INVITE_USER, who, f"{who.lower()}@example.com")


def join_lender(there: Connection, link: object, browser: str = "browser") -> object:
    return ask(there, "select private.join_lender(%s, %s)", link, token_hash(browser))[0]


@pytest.fixture
def grace(sends: None, admin_db: Connection) -> object:
    """The link of someone who is invited at Kato Quick Loans."""
    assert invite(admin_db, "Grace") == "invited"
    return waiting(admin_db)


def test_of_two_for_the_last_place_one_is_invited(admin_db: Connection) -> None:
    for who in ("Grace", "Moses", "Norah"):  # Brian and Patience are there, and 2 branches have 6 places.
        assert invite(admin_db, who) == "invited"
    with meanwhile(admin_db, lambda there: invite(there, "Allan")) as pool:
        second = pool.submit(alone, lambda there: invite(there, "Joan"))
    assert second.result() == "full"
    assert ask(admin_db, "select count(*) from app.user where company_id = %s", KATO) == (6,)


def test_of_two_with_one_address_one_is_invited(admin_db: Connection) -> None:
    with meanwhile(admin_db, lambda there: invite(there, "Grace")) as pool:
        second = pool.submit(alone, lambda there: invite(there, "Grace"))
    assert second.result() == "email_taken"


def test_of_two_with_one_link_one_joins_a_lender(admin_db: Connection, grace: object) -> None:
    with meanwhile(admin_db, lambda there: join_lender(there, grace, "first")) as pool:
        second = pool.submit(alone, lambda there: join_lender(there, grace, "second"))
    assert second.result() is False
    assert ask(admin_db, STATUS, "grace@example.com") == ("active", 1)


def test_nobody_joins_a_lender_while_the_invitation_is_sent_again(admin_db: Connection, grace: object) -> None:
    again = "select private.invite_again((select id from app.user where name = 'Grace'), 'grace@example.com')"
    with meanwhile(admin_db, lambda there: by_owner(there, again)) as pool:
        joined = pool.submit(alone, lambda there: join_lender(there, grace))
    assert joined.result() is False
    assert ask(admin_db, STATUS, "grace@example.com") == ("invited", 0)


CANCEL = "select private.cancel_invitation((select id from app.user where name = 'Grace'))"


def test_nor_while_it_is_cancelled(admin_db: Connection, grace: object) -> None:
    with meanwhile(admin_db, lambda there: by_owner(there, CANCEL)) as pool:
        joined = pool.submit(alone, lambda there: join_lender(there, grace))
    assert joined.result() is False
    assert admin_db.execute(STATUS, ("grace@example.com",)).fetchall() == []


def test_who_is_joining_a_lender_is_not_cancelled(admin_db: Connection, grace: object) -> None:
    with meanwhile(admin_db, lambda there: join_lender(there, grace)) as pool:
        cancelled = pool.submit(alone, lambda there: by_owner(there, CANCEL))
    assert cancelled.result() is False
    assert ask(admin_db, STATUS, "grace@example.com") == ("active", 1)


def test_an_invitation_that_is_being_cancelled_is_not_sent(admin_db: Connection, grace: object) -> None:
    [message] = ask(admin_db, "select message_id from private.user_invitation where id = %s", grace)
    to_send = "select count(*) from private.message_to_send(%s, 10, 100)"
    with meanwhile(admin_db, lambda there: by_owner(there, CANCEL)) as pool:
        taken = pool.submit(alone, lambda there: ask(there, to_send, message)[0])
    assert taken.result() == 0
    state = "select state, reason, tried_at from private.message where id = %s"
    assert ask(admin_db, state, message) == ("not_sent", "replaced", None)

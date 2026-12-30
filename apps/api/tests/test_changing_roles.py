"""An owner changes a role while someone gets it. The rest is in supabase/tests/014."""

from __future__ import annotations

import pytest

from tests.test_changing_users import HERS
from tests.test_codes import Connection, alone, ask, meanwhile
from tests.test_invitations import by_owner

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people")]

READY = "(select id from app.role where name = '{}' and company_id is null)"
OWN = "(select id from app.role where company_id is not null)"
GIVE = "select private.change_user({}, {}, array(select id from app.branch where name = 'Mbarara'))"
SAVE = "select state from private.save_role({}, %s, %s)"
TAKE_AWAY = f"select private.take_role_away({OWN})"
ROLE = f"select r.name, r.company_id is null from app.user u join app.role r on r.id = u.role_id where u.id = {HERS}"


def copy_accountant(there: Connection) -> object:
    return by_owner(there, SAVE.format(READY.format("Accountant")), "Accountant", '{"billing": "see"}')


def give_accountant(there: Connection) -> object:
    return by_owner(there, GIVE.format(HERS, READY.format("Accountant")))


def test_nobody_gets_a_ready_made_role_while_it_is_copied(admin_db: Connection) -> None:
    with meanwhile(admin_db, copy_accountant) as pool:
        given = pool.submit(alone, give_accountant)
    assert given.result() == "no_such_role"
    assert ask(admin_db, ROLE) == ("Cashier", True)


def test_who_just_got_a_ready_made_role_goes_along_to_the_copy(admin_db: Connection) -> None:
    with meanwhile(admin_db, give_accountant) as pool:
        copied = pool.submit(alone, copy_accountant)
    assert copied.result() == "saved"
    assert ask(admin_db, ROLE) == ("Accountant", False)


def test_a_role_that_someone_just_got_stays(admin_db: Connection) -> None:
    assert by_owner(admin_db, SAVE.format("null"), "Teller", '{"collections": "change"}') == "saved"
    with meanwhile(admin_db, lambda there: by_owner(there, GIVE.format(HERS, OWN))) as pool:
        gone = pool.submit(alone, lambda there: by_owner(there, TAKE_AWAY))
    assert gone.result() == "in_use"
    assert ask(admin_db, ROLE) == ("Teller", False)


def test_of_two_roles_with_one_name_there_is_one(admin_db: Connection) -> None:
    with meanwhile(admin_db, lambda there: by_owner(there, SAVE.format("null"), "Teller", "{}")) as pool:
        second = pool.submit(alone, lambda there: by_owner(there, SAVE.format("null"), "teller", "{}"))
    assert second.result() == "name_taken"

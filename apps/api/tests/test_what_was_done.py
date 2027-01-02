"""What was done, for a lender, and the audit log, for staff: who sees which lines, the pages, and what a line says."""

from __future__ import annotations

from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
import yaml

from credteller.audit.what_was_done import LENDER_KINDS, STAFF_KINDS, LenderLines, StaffLines
from credteller.core.sessions import token_hash
from tests.conftest import KATO, NTINDA, SIGNED_IN, token_of
from tests.test_sign_in import Browser, _no_leaks, _no_messages, post
from tests.test_users import Admin, SignedIn, _no_notices, ids, says

__all__ = ["_no_leaks", "_no_messages", "_no_notices", "post"]
pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people", "_no_messages", "_no_leaks", "_no_notices")]

HERE = "/v1/what-was-done"
LOG = "/v1/staff/audit-log"
NOT_ALLOWED = (403, "NOT_ALLOWED")
NOT_SIGNED_IN = (401, "NOT_SIGNED_IN")
NOT_FOUND = (404, "NOT_FOUND")
WRONG = (422, "VALIDATION_FAILED")
CONTRACT = Path(__file__).resolve().parents[3] / "docs" / "contracts" / "http" / "openapi.yaml"
_LINE = """
    insert into audit.entry (at, company_id, branch_id, user_id, staff_user_id, action, about_id, reason)
    values (coalesce(%s::timestamptz, now()), %s, (select id from app.branch where name = %s),
      (select id from app.user where name = %s), (select id from app.staff_user where name = %s), %s, %s, %s)
    returning id
"""
NOON = "2026-12-18T12:00:00Z"


def put(admin_db: Admin, reason: str, *, branch: str | None = None, company: UUID = KATO, at: str | None = None) -> str:
    """A line of a lender, by its owner. Of a kind made here, because no real one has a branch yet."""
    admin_db.execute(
        "insert into audit.kind (action, about) values ('sample_at_branch', 'company') on conflict do nothing"
    )
    who = "Brian Kato" if company == KATO else "Ritah Nankya"
    values = (at, company, branch, who, None, "sample_at_branch", company, reason)
    [(number,)] = admin_db.execute(_LINE, values).fetchall()
    return str(number)


@pytest.fixture
def grace(admin_db: Admin) -> SignedIn:
    """A branch manager at Mbarara."""
    admin_db.execute(
        "insert into app.user (company_id, role_id, status, name, email) select %s, id, 'active', 'Grace Ainebyona',"
        " 'grace@example.com' from app.role where name = 'Branch manager'",
        (KATO,),
    )
    admin_db.execute(
        "insert into app.user_branch (company_id, user_id, branch_id) select u.company_id, u.id, b.id"
        " from app.user u join app.branch b using (company_id) where u.name = 'Grace Ainebyona' and b.name = 'Mbarara'"
    )
    admin_db.execute(SIGNED_IN, (token_hash(token_of("Grace Ainebyona")), "Grace Ainebyona", None))
    return SignedIn("Grace Ainebyona")


def asked(who: Browser, address: str = HERE, **query: Any) -> Any:
    answer = who.get(address, query)
    assert answer.status_code == 200, answer.content
    return answer.json()


def reasons(who: Browser, address: str = HERE, **query: Any) -> list[str]:
    return [line["reason"] for line in asked(who, address, **query)["lines"]]


def test_every_kind_of_line_is_named_here_and_in_the_contract(admin_db: Admin) -> None:
    """The apps don't compile without words for each of the contract's. So a new kind can't be forgotten."""
    schemas = yaml.safe_load(CONTRACT.read_text())["components"]["schemas"]
    table = {
        action for (action,) in admin_db.execute("select action from audit.kind where action !~ '^sample_'").fetchall()
    }
    assert table == set(LENDER_KINDS) | set(STAFF_KINDS)
    assert not set(LENDER_KINDS) & set(STAFF_KINDS)
    assert set(schemas["LenderAction"]["enum"]) == set(LENDER_KINDS)
    assert set(schemas["StaffAction"]["enum"]) == set(STAFF_KINDS)
    assert schemas["LenderLines"]["enum"] == list(LenderLines)
    assert schemas["StaffLines"]["enum"] == list(StaffLines)


def test_the_owner_sees_who_did_what_to_whom(admin_db: Admin) -> None:
    patience = ids(admin_db, "user", "Patience Atuhaire")
    brian = SignedIn()
    role = {"role": ids(admin_db, "role", "Accountant"), "branches": [ids(admin_db, "branch", "Ishaka")]}
    assert brian.send(f"users/{patience}/role", role).status_code == 204
    found = asked(brian)
    [line] = found["lines"]
    assert found["next"] is None
    assert line.pop("id")
    assert line.pop("at").endswith("Z")
    assert line == {
        "who": "Brian Kato",
        "action": "user_changed",
        "about": {"name": "Patience Atuhaire", "opens": patience},
        "old": {"role": "Cashier", "branches": ["Mbarara"]},
        "new": {"role": "Accountant", "branches": ["Ishaka"]},
        "reason": None,
    }


def test_an_invitation_keeps_the_name_of_who_is_gone(admin_db: Admin) -> None:
    brian = SignedIn()
    new = {
        "name": "Moses Tugume",
        "email": "moses@example.com",
        "role": ids(admin_db, "role", "Cashier"),
        "branches": [ids(admin_db, "branch", "Ishaka")],
    }
    moses = brian.send("users", new).json()["id"]
    assert asked(brian)["lines"][0]["about"] == {"name": "Moses Tugume", "opens": None}
    assert brian.send(f"users/{moses}/invitation", {"email": "tugume@example.com"}).status_code == 204
    assert brian.send(f"users/{moses}/invitation/cancel").status_code == 204
    cancelled, again, invited = asked(brian)["lines"]
    assert cancelled["about"] == invited["about"] == {"name": "Moses Tugume", "opens": None}
    assert again["about"] == {"name": "Moses Tugume", "opens": None}
    # Where the link went. The others don't send an email that no page shows.
    assert (again["old"], again["new"]) == (
        {"email": "moses@example.com"},
        {"name": "Moses Tugume", "email": "tugume@example.com"},
    )
    assert cancelled["old"] == {"name": "Moses Tugume"}
    assert invited["new"] == {"name": "Moses Tugume", "role": "Cashier", "branches": ["Ishaka"]}


def test_a_branch_manager_gets_nothing_of_another_branch(grace: SignedIn, admin_db: Admin) -> None:
    mine = put(admin_db, "at Mbarara", branch="Mbarara")
    other = put(admin_db, "at Ishaka", branch="Ishaka")
    business = put(admin_db, "of the business")
    theirs = put(admin_db, "at Kampala", branch="Kampala", company=NTINDA)
    assert reasons(grace) == ["at Mbarara"]
    branches = {name: ids(admin_db, "branch", name) for name in ("Mbarara", "Ishaka", "Kampala")}
    assert reasons(grace, branch=branches["Mbarara"]) == ["at Mbarara"]
    for name in ("Ishaka", "Kampala"):
        assert reasons(grace, branch=branches[name]) == []
    for line in (other, business, theirs, str(uuid4())):
        assert says(grace.get(HERE, {"after": line})) == NOT_FOUND
    assert reasons(grace, after=mine) == []
    # The name of who did it is there, but no page of a user opens for them.
    assert asked(grace)["lines"][0]["who"] == "Brian Kato"
    assert set(reasons(SignedIn())) == {"at Mbarara", "at Ishaka", "of the business"}
    assert reasons(SignedIn(), branch=branches["Ishaka"]) == ["at Ishaka"]


def test_another_lender_sees_only_their_own(admin_db: Admin) -> None:
    kato = put(admin_db, "at Kato")
    put(admin_db, "at Ntinda", company=NTINDA)
    ritah = SignedIn("Ritah Nankya")
    assert reasons(ritah) == ["at Ntinda"]
    assert says(ritah.get(HERE, {"after": kato})) == NOT_FOUND
    assert b"Kato" not in ritah.get(HERE).content


@pytest.mark.parametrize(
    ("who", "address", "answer"),
    [
        ("Patience Atuhaire", HERE, NOT_ALLOWED),  # a cashier
        ("Sarah Nambi", HERE, NOT_SIGNED_IN),  # the session of staff is none for a lender
        (None, HERE, NOT_SIGNED_IN),
        ("Peace Akello", LOG, NOT_ALLOWED),
        ("Esther Nakimuli", LOG, NOT_ALLOWED),
        ("Brian Kato", LOG, NOT_SIGNED_IN),
        (None, LOG, NOT_SIGNED_IN),
    ],
)
def test_nobody_else_may_ask(who: str | None, address: str, answer: tuple[int, str]) -> None:
    assert says((SignedIn(who) if who else Browser()).get(address)) == answer


def test_the_pages_miss_nothing_while_new_lines_come_in(admin_db: Admin) -> None:
    # Some of one moment, which only their ids keep apart.
    for at in ("2026-12-18T12:00:00.000001Z", NOON, NOON, NOON, NOON, "2026-12-17T12:00:00Z", "2026-12-16T12:00:00Z"):
        put(admin_db, "before", at=at)
    brian = SignedIn()
    everything = [line["id"] for line in asked(brian)["lines"]]
    assert len(everything) == 7
    seen: list[str] = []
    after: dict[str, str] = {}
    while True:
        page = asked(brian, lines=2, **after)
        seen += [line["id"] for line in page["lines"]]
        put(admin_db, "meanwhile")
        if page["next"] is None:
            break
        assert page["next"] == seen[-1]
        after = {"after": page["next"]}
    assert seen == everything
    assert len(asked(brian, lines=7 + 4)["lines"]) == 11
    assert asked(brian, lines=11)["next"] is None


def test_a_chip_shows_its_kinds_only(admin_db: Admin) -> None:
    patience = ids(admin_db, "user", "Patience Atuhaire")
    brian = SignedIn()
    for what in ("turn-off", "turn-on"):
        assert brian.send(f"users/{patience}/{what}").status_code == 204
    admin_db.execute(_LINE, (None, KATO, None, "Patience Atuhaire", None, "user_new_password", patience, None))
    actions = ["user_new_password", "user_turned_on", "user_turned_off"]
    assert [line["action"] for line in asked(brian)["lines"]] == actions
    assert [line["action"] for line in asked(brian, only="users")["lines"]] == actions
    assert [line["action"] for line in asked(brian, only="cancelled_or_changed")["lines"]] == actions[1:]


@pytest.mark.parametrize(
    "query",
    [
        {"only": "money"},
        {"lines": "0"},
        {"lines": "501"},
        {"after": "x"},
        {"branch": "' or true --"},
        {"company": str(NTINDA)},
        {"person": str(KATO)},
    ],
)
def test_a_wrong_question_is_refused(query: dict[str, str]) -> None:
    answer = SignedIn().get(HERE, query)
    assert says(answer) == WRONG
    assert b"or true" not in answer.content


def test_too_many_people_in_one_question_are_refused() -> None:
    sarah = SignedIn("Sarah Nambi")
    assert says(sarah.get(LOG, {"person": [str(uuid4()) for _ in range(31)]})) == WRONG
    assert says(sarah.get(LOG, {"branch": str(KATO)})) == WRONG


def test_a_main_admin_sees_what_staff_did_and_finds_a_person(admin_db: Admin) -> None:
    put(admin_db, "of a lender")
    people = {name: ids(admin_db, "staff_user", name) for name in ("Sarah Nambi", "Peace Akello", "Esther Nakimuli")}
    sarah = SignedIn("Sarah Nambi")
    for name in ("Peace Akello", "Esther Nakimuli"):
        admin_db.execute(_LINE, (None, None, None, None, "Sarah Nambi", "staff_turned_off", people[name], "On leave."))
    joined = (None, None, None, None, "Peace Akello", "staff_joined", people["Peace Akello"], None)
    admin_db.execute(_LINE, joined)
    found = asked(sarah, LOG)
    assert sorted(person["name"] for person in found["people"]) == sorted(people)
    assert {(line["who"], line["action"], line["about"]["name"], line["reason"]) for line in found["lines"]} == {
        ("Peace Akello", "staff_joined", "Peace Akello", None),
        ("Sarah Nambi", "staff_turned_off", "Peace Akello", "On leave."),
        ("Sarah Nambi", "staff_turned_off", "Esther Nakimuli", "On leave."),
    }
    assert {line["about"]["opens"] for line in found["lines"]} == {people["Peace Akello"], people["Esther Nakimuli"]}

    def lines(*names: str) -> int:
        return len(asked(sarah, LOG, person=[people[name] for name in names])["lines"])

    assert (lines("Peace Akello"), lines("Esther Nakimuli"), lines("Sarah Nambi")) == (2, 1, 2)
    assert lines(*people) == 3
    assert asked(sarah, LOG, person=[str(uuid4())])["lines"] == []


def test_a_viewer_reads_the_log_and_opens_nobody(admin_db: Admin) -> None:
    peace = ids(admin_db, "staff_user", "Peace Akello")
    admin_db.execute(
        "update app.staff_user set role_id = (select id from app.staff_role where name = 'Viewer') where id = %s",
        (peace,),
    )
    admin_db.execute(_LINE, (None, None, None, None, "Sarah Nambi", "staff_turned_on", peace, "Back."))
    # Another role signed them out.
    admin_db.execute(SIGNED_IN, (token_hash(token_of("Peace Akello")), None, "Peace Akello"))
    [line] = asked(SignedIn("Peace Akello"), LOG)["lines"]
    assert line["about"] == {"name": "Peace Akello", "opens": None}


def test_only_a_main_admin_reads_where_a_link_went(admin_db: Admin) -> None:
    peace = ids(admin_db, "staff_user", "Peace Akello")
    for action, old, new in (
        ("staff_invited", None, '{"name": "Peace Akello", "email": "peace@example.com", "role": "Viewer"}'),
        ("staff_invited_again", '{"email": "peace@example.com"}', '{"email": "akello@example.com"}'),
    ):
        admin_db.execute(
            "insert into audit.entry (staff_user_id, action, about_id, old, new)"
            " select id, %s, %s, %s::jsonb, %s::jsonb from app.staff_user where name = 'Sarah Nambi'",
            (action, peace, old, new),
        )
    invited, again = sorted(asked(SignedIn("Sarah Nambi"), LOG)["lines"], key=lambda line: line["action"])
    assert (again["old"], again["new"]) == (
        {"email": "peace@example.com"},
        {"name": "Peace Akello", "email": "akello@example.com"},
    )
    assert invited["new"] == {"name": "Peace Akello", "role": "Viewer"}
    admin_db.execute(
        "update app.staff_user set role_id = (select id from app.staff_role where name = 'Viewer') where id = %s",
        (peace,),
    )
    admin_db.execute(SIGNED_IN, (token_hash(token_of("Peace Akello")), None, "Peace Akello"))
    viewer = SignedIn("Peace Akello").get(LOG)
    assert len(viewer.json()["lines"]) == 2
    assert b"@" not in viewer.content


def test_a_line_by_staff_has_no_name_for_a_lender_and_breaks_nothing(admin_db: Admin) -> None:
    staff = ids(admin_db, "staff_user", "Sarah Nambi")
    put(admin_db, "by the owner")
    admin_db.execute(
        "insert into audit.entry (company_id, staff_user_id, action, about_id, reason)"
        " values (%s, %s, 'sample_at_branch', %s, 'by staff')",
        (KATO, staff, KATO),
    )
    found = asked(SignedIn())
    assert {(line["who"], line["reason"]) for line in found["lines"]} == {
        ("Brian Kato", "by the owner"),
        (None, "by staff"),
    }


def test_the_mark_of_the_other_kind_of_people_is_unknown(admin_db: Admin) -> None:
    lender = put(admin_db, "of a lender")
    sarah = ids(admin_db, "staff_user", "Sarah Nambi")
    [(staff,)] = admin_db.execute(
        _LINE, (None, None, None, None, "Sarah Nambi", "staff_joined", sarah, None)
    ).fetchall()
    assert says(SignedIn("Sarah Nambi").get(LOG, {"after": lender})) == NOT_FOUND
    assert says(SignedIn().get(HERE, {"after": str(staff)})) == NOT_FOUND


def test_the_internet_address_is_not_sent(admin_db: Admin) -> None:
    put(admin_db, "x")
    [line] = asked(SignedIn())["lines"]
    assert set(line) == {"id", "at", "who", "action", "about", "old", "new", "reason"}

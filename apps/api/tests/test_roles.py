"""An owner and the roles of their business, through the API: the list, making, changing, taking away."""

from __future__ import annotations

from typing import Any
from uuid import uuid4

import pytest

from credteller.accounts.roles import _LEVELS
from credteller.core.access import Feature
from tests.test_users import Admin, SignedIn, ids, says

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people")]

CASHIER = {"collections": "change", "borrowers": "see", "loans": "see"}
TELLER = {"name": "Teller", "access": {"collections": "change"}}
GONE = (409, "CONFLICT")


def roles(who: str = "Brian Kato") -> dict[str, Any]:
    answer = SignedIn(who).get("/v1/roles")
    assert answer.status_code == 200, answer.content
    return {role["name"]: role for role in answer.json()["roles"]}


def level(who: str, feature: str) -> object:
    return SignedIn(who).get("/v1/me").json()["access"][feature]


@pytest.fixture
def cashier(admin_db: Admin) -> str:
    return ids(admin_db, "role", "Cashier")


def test_the_owner_sees_the_roles(cashier: str) -> None:
    assert SignedIn().get("/v1/roles").json()["features"] == list(Feature)
    found = roles()
    assert list(found) == ["Branch manager", "Loan officer", "Cashier", "Accountant"]
    assert found["Cashier"] == {
        "id": cashier,
        "name": "Cashier",
        "access": {feature: CASHIER.get(feature, "no") for feature in Feature},
        "ready_made": True,
        "made_from": None,
        "users": 1,
        "users_off": 0,
    }


def test_nobody_else_reaches_the_roles(cashier: str) -> None:
    everything = (("roles", TELLER), (f"roles/{cashier}", TELLER), (f"roles/{cashier}/take-away", None))
    for who, refusal in (("Patience Atuhaire", (403, "NOT_ALLOWED")), ("Sarah Nambi", (401, "NOT_SIGNED_IN"))):
        assert says(SignedIn(who).get("/v1/roles")) == refusal
        for path, body in everything:
            assert says(SignedIn(who).send(path, body)) == refusal, (who, path)
    assert roles()["Cashier"]["ready_made"], "and nothing changed"


def test_the_owner_shows_who_they_are_first(cashier: str, admin_db: Admin) -> None:
    admin_db.execute("update private.session set confirmed_at = now() - interval '11 minutes'")
    for path, body in (("roles", TELLER), (f"roles/{cashier}", TELLER), (f"roles/{cashier}/take-away", None)):
        assert says(SignedIn().send(path, body)) == (403, "NOT_CONFIRMED"), path


def test_a_new_role_can_be_given_and_goes_when_nobody_has_it(admin_db: Admin) -> None:
    key = uuid4()
    made = SignedIn().send("roles", TELLER, key=key)
    assert made.status_code == 201
    assert SignedIn().send("roles", TELLER, key=key).json() == made.json(), "sent twice, made once"
    assert says(SignedIn().send("roles", {**TELLER, "name": " teller "})) == (409, "ROLE_NAME_IN_USE")
    role = made.json()["id"]
    given = {"role": role, "branches": [ids(admin_db, "branch", "Mbarara")]}
    patience = ids(admin_db, "user", "Patience Atuhaire")
    assert SignedIn().send(f"users/{patience}/role", given).status_code == 204
    assert (level("Patience Atuhaire", "collections"), level("Patience Atuhaire", "loans")) == ("change", "no")
    assert says(SignedIn().send(f"roles/{role}/take-away")) == (409, "ROLE_IN_USE")
    given["role"] = ids(admin_db, "role", "Accountant")
    assert SignedIn().send(f"users/{patience}/role", given).status_code == 204
    assert SignedIn().send(f"roles/{role}/take-away").status_code == 204
    assert says(SignedIn().send(f"roles/{role}/take-away")) == GONE
    assert "Teller" not in roles()


def test_two_lenders_who_change_a_role_do_not_see_each_others(cashier: str) -> None:
    for who, access in (("Brian Kato", {"loans": "change"}), ("Ritah Nankya", {"billing": "see"})):
        answer = SignedIn(who).send(f"roles/{cashier}", {"name": "Cashier", "access": access})
        assert answer.status_code == 200, answer.content
        assert answer.json()["id"] != cashier
    kato, ntinda = roles()["Cashier"], roles("Ritah Nankya")["Cashier"]
    assert (kato["made_from"], kato["ready_made"], kato["users"], ntinda["users"]) == ("Cashier", False, 1, 0)
    assert (kato["access"]["loans"], kato["access"]["billing"]) == ("change", "no")
    assert (ntinda["access"]["loans"], ntinda["access"]["billing"]) == ("no", "see")
    assert level("Patience Atuhaire", "loans") == "change", "on her next request"
    assert says(SignedIn("Ritah Nankya").send(f"roles/{kato['id']}", TELLER)) == GONE
    assert says(SignedIn("Ritah Nankya").send(f"roles/{kato['id']}/take-away")) == GONE


def test_a_ready_made_role_stays(cashier: str) -> None:
    assert says(SignedIn().send(f"roles/{cashier}/take-away")) == GONE


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"name": "Teller"},
        {"name": "", "access": {}},
        {"name": "Tel\nler", "access": {}},
        {"name": "Tel\u202eler", "access": {}},
        {"name": "Owner\u200c", "access": {}},
        {"name": "Cash\u200dier", "access": {}},
        {"name": "x" * 101, "access": {}},
        {"name": "Teller", "access": []},
        {"name": "Teller", "access": {"users": "change"}},
        {"name": "Teller", "access": {"loans": "all"}},
        {"name": "Teller", "access": {"loans": None}},
        {"name": "Teller", "access": {"reports": "change"}},
        {"name": "Teller", "access": {"approve": "see"}},
        {"name": "Teller", "access": {}, "is_owner": True},
    ],
)
def test_what_is_not_a_role(body: object) -> None:
    assert says(SignedIn().send("roles", body)) == (422, "VALIDATION_FAILED")


@pytest.mark.parametrize("name", ["owner", " Owner ", "Loan  officer", "loan\u00a0officer"])
def test_nobody_takes_a_name_that_there_is(name: str) -> None:
    assert says(SignedIn().send("roles", {"name": name, "access": {}})) == (409, "ROLE_NAME_IN_USE")


def test_a_lender_has_at_most_fifty_roles_of_their_own(admin_db: Admin) -> None:
    admin_db.execute(
        "insert into app.role (company_id, kind, name)"
        " select id, 'loans_and_network', 'Role ' || n from app.company, generate_series(1, 50) n"
        " where legal_name = 'Kato Quick Loans'"
    )
    assert says(SignedIn().send("roles", TELLER)) == (409, "TOO_MANY_ROLES")
    assert SignedIn("Ritah Nankya").send("roles", TELLER).status_code == 201


@pytest.fixture
def _a_smaller_plan(admin_db: Admin) -> Any:
    """What the plan has comes with M7. Until then, a database that says so."""
    [(before,)] = admin_db.execute("select pg_get_functiondef('private.features_of(uuid)'::regprocedure)").fetchall()
    admin_db.execute(
        "create or replace function private.features_of(p_company uuid) returns text[]"
        " language sql stable set search_path = '' as $$ select array['collections'] $$"
    )
    yield
    admin_db.execute(str(before))  # type: ignore[arg-type]


@pytest.mark.usefixtures("_a_smaller_plan")
def test_a_role_can_not_get_what_the_plan_does_not_have(cashier: str) -> None:
    assert SignedIn().get("/v1/roles").json()["features"] == ["collections"]
    assert roles()["Cashier"]["access"]["loans"] == "no", "it has it, and it doesn't work"
    more = {"name": "Teller", "access": {"collections": "see", "loans": "see"}}
    for path in ("roles", f"roles/{cashier}"):
        assert says(SignedIn().send(path, more)) == (422, "VALIDATION_FAILED"), path
    assert SignedIn().send("roles", TELLER).status_code == 201


def test_every_level_that_can_be_sent_is_one_that_the_table_takes() -> None:
    for number, (feature, levels) in enumerate(_LEVELS.items()):
        for one in levels:
            body = {"name": f"Role {number} {one}", "access": {feature: one}}
            assert SignedIn().send("roles", body).status_code == 201, body

"""A main admin and the roles of CredTeller's staff, through the API: the list, making, changing, taking away."""

from __future__ import annotations

from typing import Any
from uuid import uuid4

import pytest

from credteller.accounts import staff_roles as roles_api
from credteller.core.access import StaffFeature
from credteller.core.limits import Limit
from tests.test_messages import Company
from tests.test_sign_in import _no_leaks, _no_messages, post
from tests.test_staff import CONFLICT, NOT_ALLOWED, NOT_SIGNED_IN, last_email, sarah
from tests.test_users import Admin, SignedIn, _no_notices, ids, says

__all__ = ["_no_leaks", "_no_messages", "_no_notices", "post"]
pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people", "_no_messages", "_no_leaks", "_no_notices")]

HELPER: dict[str, Any] = {
    "name": "Regional support",
    "access": {"lenders": "change", "flags": "change"},
    "rights": ["suspend_lender"],
}
REASON = {"reason": "More work."}
WRONG = (422, "VALIDATION_FAILED")


def roles() -> dict[str, Any]:
    answer = sarah().get("/v1/staff/roles")
    assert answer.status_code == 200, answer.content
    return {role["name"]: role for role in answer.json()["roles"]}


@pytest.fixture
def finance(admin_db: Admin) -> str:
    """The role of Peace."""
    return ids(admin_db, "staff_role", "Finance officer")


@pytest.fixture
def helper() -> str:
    answer = sarah().send("staff/roles", HELPER)
    assert answer.status_code == 201, answer.content
    return str(answer.json()["id"])


def everything(role: str) -> tuple[tuple[str, dict[str, Any]], ...]:
    return (
        ("staff/roles", HELPER),
        (f"staff/roles/{role}", {**HELPER, **REASON}),
        (f"staff/roles/{role}/take-away", REASON),
    )


def test_a_main_admin_sees_the_roles(helper: str) -> None:
    found = roles()
    assert list(found) == [
        "Main admin",
        "Verification officer",
        "Disputes and consent officer",
        "Finance officer",
        "Support",
        "Sales rep",
        "Viewer",
        "Regional support",
    ]
    assert found["Regional support"] == {
        "id": helper,
        "name": "Regional support",
        "ready_made": None,
        "is_main_admin": False,
        "access": {feature: HELPER["access"].get(feature, "no") for feature in StaffFeature},
        "rights": ["suspend_lender"],
        "users": 0,
        "users_off": 0,
    }


def test_nobody_else_reaches_the_roles(finance: str) -> None:
    for who, refusal in (("Peace Akello", NOT_ALLOWED), ("Brian Kato", NOT_SIGNED_IN)):
        assert says(SignedIn(who).get("/v1/staff/roles")) == refusal
        for path, body in everything(finance):
            assert says(SignedIn(who).send(path, body)) == refusal, (who, path)
    assert "Finance officer" in roles(), "and nothing changed"


def test_a_main_admin_is_asked_again_first(finance: str, admin_db: Admin) -> None:
    admin_db.execute("update private.session set confirmed_at = now() - interval '11 minutes'")
    for path, body in everything(finance):
        assert says(sarah().send(path, body)) == (403, "NOT_CONFIRMED"), path


def test_a_role_is_made_once_given_and_goes_when_nobody_has_it(admin_db: Admin) -> None:
    key = uuid4()
    made = sarah().send("staff/roles", HELPER, key=key)
    assert sarah().send("staff/roles", HELPER, key=key).json() == made.json(), "sent twice, made once"
    assert says(sarah().send("staff/roles", {**HELPER, "name": " regional  SUPPORT "})) == (409, "ROLE_NAME_IN_USE")
    role = made.json()["id"]
    peace = ids(admin_db, "staff_user", "Peace Akello")
    assert sarah().send(f"staff/users/{peace}/role", {"role": role, **REASON}).status_code == 204
    assert says(sarah().send(f"staff/roles/{role}/take-away", REASON)) == (409, "ROLE_IN_USE")
    viewer = {"role": ids(admin_db, "staff_role", "Viewer"), **REASON}
    assert sarah().send(f"staff/users/{peace}/role", viewer).status_code == 204
    assert sarah().send(f"staff/roles/{role}/take-away", REASON).status_code == 204
    assert says(sarah().send(f"staff/roles/{role}/take-away", REASON)) == CONFLICT
    assert "Regional support" not in roles()


def test_a_change_works_at_once_and_who_has_the_role_hears_it(finance: str, post: Company) -> None:
    changed = {"name": "Finance", "access": {"payments": "see"}, "rights": ["see_full_nin"], **REASON}
    answer = sarah().send(f"staff/roles/{finance}", changed)
    assert (answer.status_code, answer.json()) == (200, {"id": finance})
    me = SignedIn("Peace Akello").get("/v1/staff/me").json()
    assert (me["role"], me["access"]["payments"], me["access"]["plans"]) == ("Finance", "see", "no")
    assert me["rights"] == ["see_full_nin"]
    assert roles()["Finance"]["ready_made"] == "finance_officer"
    to, subject, text = last_email(post)
    assert (to, subject) == ("peace@example.com", "What your role at CredTeller can do changed")
    assert "the role Finance, which you have" in text
    assert "More work" not in text


def test_the_role_of_a_main_admin_stays_as_it_is(admin_db: Admin) -> None:
    role = ids(admin_db, "staff_role", "Main admin")
    assert says(sarah().send(f"staff/roles/{role}", {**HELPER, **REASON})) == CONFLICT
    assert says(sarah().send(f"staff/roles/{role}/take-away", REASON)) == CONFLICT
    assert sarah().get("/v1/staff/me").json()["is_main_admin"] is True


def test_a_ready_made_role_stays(admin_db: Admin) -> None:
    support = ids(admin_db, "staff_role", "Support")
    assert says(sarah().send(f"staff/roles/{support}/take-away", REASON)) == CONFLICT


@pytest.mark.parametrize(
    ("field", "wrong"),
    [
        ("name", ""),
        ("name", "Hel\nper"),
        ("name", "Main admin\u200c"),
        ("name", "x" * 101),
        ("access", []),
        ("access", {"users": "change"}),
        ("access", {"flags": "all"}),
        ("access", {"flags": None}),
        ("access", {"network": "change"}),
        ("access", {"audit_log": "change"}),
        ("rights", None),
        ("rights", "see_full_nin"),
        ("rights", ["main_admin"]),
        ("rights", ["see_full_nin"] * 5),
        ("is_main_admin", True),
    ],
)
def test_what_is_wrong_is_named(finance: str, field: str, wrong: object) -> None:
    for path, body in everything(finance)[:2]:
        answer = sarah().send(path, {**body, field: wrong})
        assert says(answer) == WRONG, path
        assert list(answer.json()["fields"]) == ["unknown" if field == "is_main_admin" else field]


def test_who_suspends_lenders_can_change_flags(finance: str) -> None:
    for path, body in everything(finance)[:2]:
        answer = sarah().send(path, {**body, "access": {"flags": "see"}})
        assert (says(answer), list(answer.json()["fields"])) == (WRONG, ["rights"])


def test_a_change_needs_a_reason_and_a_new_role_has_none(finance: str) -> None:
    for path, body in everything(finance)[1:]:
        for reason in ({"reason": "  "}, {"reason": None}, {}):
            answer = sarah().send(path, {**{k: v for k, v in body.items() if k != "reason"}, **reason})
            assert (says(answer), list(answer.json()["fields"])) == (WRONG, ["reason"]), path
    assert says(sarah().send("staff/roles", {**HELPER, **REASON})) == WRONG


@pytest.mark.parametrize(("most", "second"), [(1, 429), (3, 429), (4, 200)])
def test_each_email_counts_for_the_main_admin(
    finance: str, monkeypatch: pytest.MonkeyPatch, admin_db: Admin, most: int, second: int
) -> None:
    """Two people have the role. One change always goes, also when it sends more emails than there may be in a day."""
    admin_db.execute(
        "insert into app.staff_user (role_id, status, name, email)"
        " values (%s, 'active', 'Ruth Nabirye', 'ruth@example.com')",
        (finance,),
    )
    monkeypatch.setattr(roles_api, "EMAILS", Limit("staff_emails", per_address=600, per_user=most, seconds=86400))
    body = {"name": "Finance", "access": {}, "rights": [], **REASON}
    assert sarah().send(f"staff/roles/{finance}", body).status_code == 200
    admin_db.execute("update private.message set created_at = now() - interval '61 minutes'")
    assert sarah().send(f"staff/roles/{finance}", {**body, "name": "Money"}).status_code == second
    assert ("Finance" in roles()) is (second == 429), "refused is not changed"


def test_there_are_at_most_fifty_of_their_own(admin_db: Admin) -> None:
    admin_db.execute("insert into app.staff_role (name) select 'Role ' || n from generate_series(1, 50) n")
    assert says(sarah().send("staff/roles", HELPER)) == (409, "TOO_MANY_ROLES")


def test_while_another_main_admin_is_busy_nothing_changes(helper: str, admin_db: Admin) -> None:
    changes = (("", {**HELPER, **REASON, "name": "Helper"}), ("/take-away", REASON))
    with admin_db.transaction():
        admin_db.execute("select pg_advisory_xact_lock(hashtextextended('staff', 0))")
        assert says(sarah().send("staff/roles", {**HELPER, "name": "One more"})) == CONFLICT
        for path, body in changes:
            assert says(sarah().send(f"staff/roles/{helper}{path}", body)) == CONFLICT
    for path, body in changes:
        assert sarah().send(f"staff/roles/{helper}{path}", body).status_code in {200, 204}

"""A main admin and CredTeller's staff, through the API: the list, inviting, another role, access off and on."""

from __future__ import annotations

import re
from typing import Any
from uuid import uuid4

import pytest

from credteller.accounts import staff as staff_api
from tests.test_messages import Company, work
from tests.test_sign_in import Browser, _no_leaks, _no_messages, post
from tests.test_users import Admin, SignedIn, _no_notices, ids, says

__all__ = ["_no_leaks", "_no_messages", "_no_notices", "post"]
pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people", "_no_messages", "_no_leaks", "_no_notices")]

ISAAC = "isaac@example.com"
CONFLICT = (409, "CONFLICT")
NOT_ALLOWED = (403, "NOT_ALLOWED")
NOT_SIGNED_IN = (401, "NOT_SIGNED_IN")
PASSWORD = "a long enough 1"


def sarah() -> SignedIn:
    return SignedIn("Sarah Nambi")


@pytest.fixture
def new(admin_db: Admin) -> dict[str, object]:
    return {
        "name": "Isaac Opio",
        "email": ISAAC,
        "phone": "0772 555 209",
        "role": ids(admin_db, "staff_role", "Support"),
    }


@pytest.fixture
def isaac(new: dict[str, object]) -> str:
    """He is invited."""
    answer = sarah().send("staff/users", new)
    assert answer.status_code == 201, answer.content
    return str(answer.json()["id"])


@pytest.fixture
def peace(admin_db: Admin) -> str:
    return ids(admin_db, "staff_user", "Peace Akello")


@pytest.fixture
def viewer(admin_db: Admin) -> dict[str, object]:
    return {"role": ids(admin_db, "staff_role", "Viewer"), "reason": "Another job."}


def staff() -> Any:
    answer = sarah().get("/v1/staff/users")
    assert answer.status_code == 200, answer.content
    return answer.json()


def link(post: Company) -> str:
    assert work()[0] == 200
    found = re.search(r"http://localhost:3002/join#(\S+)", post.got[-1][1].text)
    assert found
    return found.group(1)


def last_email(post: Company) -> tuple[str, str, str]:
    assert work()[0] == 200
    to, email = post.got[-1]
    return to, email.subject, email.text


def test_a_main_admin_sees_the_staff_and_the_roles(isaac: str, admin_db: Admin) -> None:
    found = staff()
    assert [(user["name"], user["status"], user["is_me"]) for user in found["users"]] == [
        ("Isaac Opio", "invited", False),
        ("Sarah Nambi", "active", True),
        ("Esther Nakimuli", "active", False),
        ("Peace Akello", "active", False),
    ]
    invited = found["users"][0]
    invitation = invited.pop("invitation")
    assert invited == {
        "id": isaac,
        "name": "Isaac Opio",
        "email": ISAAC,
        "phone": "0772 ••• 209",
        "is_me": False,
        "role_id": ids(admin_db, "staff_role", "Support"),
        "status": "invited",
        "last_sign_in_at": None,
    }
    assert invitation.pop("sent_at")
    assert invitation == {"email": ISAAC, "delivery": "waiting", "reason": None}
    assert [role["ready_made"] for role in found["roles"]] == [
        "main_admin",
        "verification_officer",
        "disputes_and_consent_officer",
        "finance_officer",
        "support",
        "sales_rep",
        "viewer",
    ]
    admin, _, disputes, finance, support, _, _ = found["roles"]
    assert (admin["is_main_admin"], admin["access"]["payments"], admin["access"]["audit_log"]) == (
        True,
        "change",
        "see",
    )
    assert disputes["rights"] == ["see_full_nin"]
    assert (finance["access"]["payments"], finance["access"]["disputes"], finance["users"]) == ("change", "no", 1)
    assert (support["users"], support["users_off"]) == (1, 0), "who is invited counts"


def test_nobody_else_does_anything_here(
    isaac: str, peace: str, new: dict[str, object], viewer: dict[str, object], admin_db: Admin
) -> None:
    why = {"reason": "x"}
    everything = (
        ("staff/users", new),
        (f"staff/users/{peace}/role", viewer),
        (f"staff/users/{peace}/turn-off", why),
        (f"staff/users/{peace}/turn-on", why),
        (f"staff/users/{isaac}/invitation", {"email": ISAAC}),
        (f"staff/users/{isaac}/invitation/cancel", None),
        (f"staff/users/{peace}/take-app-away", why),
        ("staff/me/app/other-phone", None),
        ("staff/me/app/codes", None),
        ("staff/me/app/codes/seen", {"code": "x"}),
    )
    before = admin_db.execute("select count(*) from audit.entry").fetchone()
    for who, refusal in (
        ("Peace Akello", NOT_ALLOWED),
        ("Esther Nakimuli", NOT_ALLOWED),
        ("Brian Kato", NOT_SIGNED_IN),
    ):
        browser = SignedIn(who)
        assert says(browser.get("/v1/staff/users")) == refusal
        assert says(browser.get(f"/v1/staff/users/{peace}")) == refusal
        for path, body in everything:
            assert says(browser.send(path, body)) == refusal, (who, path)
    for path, body in everything:
        assert says(sarah().send(path, body, **{"Sec-Fetch-Site": "cross-site"})) == NOT_ALLOWED, path
    for origin in ("http://localhost:3000", "http://localhost:3001"):
        for path, body in everything:
            assert says(sarah().send(path, body, Origin=origin)) == NOT_ALLOWED, (origin, path)
    assert Browser().get("/v1/staff/users").status_code == 401
    assert admin_db.execute("select count(*) from audit.entry").fetchone() == before


def test_a_main_admin_is_asked_again_first(
    isaac: str, peace: str, new: dict[str, object], viewer: dict[str, object], admin_db: Admin
) -> None:
    admin_db.execute("update private.session set confirmed_at = now() - interval '11 minutes'")
    for path, body in (
        ("staff/users", {**new, "email": "x@example.com"}),
        (f"staff/users/{peace}/role", viewer),
        (f"staff/users/{peace}/turn-off", {"reason": "x"}),
        (f"staff/users/{peace}/turn-on", {"reason": "x"}),
        (f"staff/users/{isaac}/invitation", {"email": ISAAC}),
        (f"staff/users/{isaac}/invitation/cancel", None),
    ):
        assert says(sarah().send(path, body)) == (403, "NOT_CONFIRMED"), path
    assert len(staff()["users"]) == 4, "the list is there, and nothing changed"


def test_staff_are_nowhere_at_a_lender(isaac: str) -> None:
    found = SignedIn().users()
    assert found["places"]["used"] == 2
    assert {user["name"] for user in found["users"]} == {"Brian Kato", "Patience Atuhaire"}


# Inviting.


@pytest.mark.parametrize(
    ("field", "wrong"),
    [
        ("name", "Isaac \u202eoipO"),
        ("name", "x" * 101),
        ("email", "isaac"),
        ("phone", "0772"),
        ("role", str(uuid4())),
        ("is_main_admin", True),
    ],
)
def test_what_is_wrong_is_named(new: dict[str, object], admin_db: Admin, field: str, wrong: object) -> None:
    answer = sarah().send("staff/users", {**new, field: wrong})
    assert says(answer) == (422, "VALIDATION_FAILED")
    assert list(answer.json()["fields"]) == [field if field in new else "unknown"]
    assert admin_db.execute("select count(*) from private.message").fetchone() == (0,)


def test_an_invitation_sent_twice_is_one(new: dict[str, object], admin_db: Admin) -> None:
    key = uuid4()
    first, second = sarah().send("staff/users", new, key=key), sarah().send("staff/users", new, key=key)
    assert (first.status_code, first.json()) == (201, second.json())
    assert admin_db.execute("select count(*) from private.message").fetchone() == (1,)
    assert says(sarah().send("staff/users", {**new, "email": "ISAAC@Example.com"})) == (409, "EMAIL_IN_USE")


def test_one_person_gets_five_in_a_day(isaac: str, new: dict[str, object]) -> None:
    again = f"staff/users/{isaac}/invitation"
    assert [sarah().send(again, {"email": ISAAC}).status_code for _ in range(5)] == [204] * 4 + [429]
    assert sarah().send(f"{again}/cancel").status_code == 204
    assert sarah().send("staff/users", new).status_code == 429, "also when they are added anew"


def test_one_inbox_is_one_person(new: dict[str, object]) -> None:
    many = [sarah().send("staff/users", {**new, "email": f"isaac+{n}@example.com"}).status_code for n in range(6)]
    assert many == [201] * 5 + [429]


def test_one_main_admin_sends_only_so_many(new: dict[str, object], peace: str, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(staff_api, "EMAILS", staff_api.Limit("staff_emails", per_address=600, per_user=2, seconds=60))
    many = [sarah().send("staff/users", {**new, "email": f"{n}@example.com"}).status_code for n in range(3)]
    assert many == [201, 201, 429]
    assert sarah().send(f"staff/users/{peace}/turn-off", {"reason": "x"}).status_code == 204, "this always works"
    assert sarah().send(f"staff/users/{peace}/turn-on", {"reason": "x"}).status_code == 429


def test_who_is_invited_joins_and_the_old_link_does_not_work(isaac: str, post: Company, admin_db: Admin) -> None:
    before = link(post)
    assert sarah().send(f"staff/users/{isaac}/invitation", {"email": "isaac.opio@example.com"}).status_code == 204
    after = link(post)
    assert post.got[-1][0] == "isaac.opio@example.com"
    assert says(Browser().ask("staff/join", proof=before, password=PASSWORD)) == (410, "INVITATION_ENDED")
    assert Browser().ask("staff/join", proof=after, password=PASSWORD).status_code == 204
    assert says(sarah().send(f"staff/users/{isaac}/invitation/cancel")) == CONFLICT, "too late"
    found = sarah().get(f"/v1/staff/users/{isaac}").json()
    assert (found["status"], found["added_by"], found["latest"][0]["action"]) == (
        "active",
        "Sarah Nambi",
        "staff_joined",
    )


def test_who_is_cancelled_does_not_join(isaac: str, post: Company) -> None:
    proof = link(post)
    assert sarah().send(f"staff/users/{isaac}/invitation/cancel").status_code == 204
    assert says(Browser().ask("staff/join", proof=proof, password=PASSWORD)) == (410, "INVITATION_ENDED")
    assert len(staff()["users"]) == 3


def test_who_invited_them_hears_that_it_did_not_arrive(isaac: str, post: Company, admin_db: Admin) -> None:
    link(post)
    admin_db.execute(
        "select private.message_news(carrier, jsonb_build_object(carrier_ref, 'no_such_address')) from private.message"
    )
    invitation = staff()["users"][0]["invitation"]
    assert (invitation["delivery"], invitation["reason"]) == ("did_not_arrive", "no_such_address")
    to, subject, text = last_email(post)
    assert (to, subject) == ("sarah@example.com", "An invitation did not arrive")
    assert "your invitation to Isaac Opio did not arrive" in text
    assert "http://localhost:3002/users\n" in text


# One member of staff.


def test_one_member_of_staff(peace: str, isaac: str, admin_db: Admin) -> None:
    found = sarah().get(f"/v1/staff/users/{peace}").json()
    assert found.pop("added_at")
    assert len(found.pop("roles")) == 7
    assert found == {
        "id": peace,
        "name": "Peace Akello",
        "email": "peace@example.com",
        "phone": None,
        "is_me": False,
        "role_id": ids(admin_db, "staff_role", "Finance officer"),
        "status": "active",
        "added_by": None,
        "last_sign_in_at": None,
        "has_app": False,
        "latest": [],
    }
    me = sarah().get(f"/v1/staff/users/{ids(admin_db, 'staff_user', 'Sarah Nambi')}").json()
    assert (me["is_me"], [done["action"] for done in me["latest"]]) == (True, ["staff_invited"])
    for nobody in (isaac, str(uuid4()), ids(admin_db, "user", "Brian Kato")):
        assert says(sarah().get(f"/v1/staff/users/{nobody}")) == (404, "NOT_FOUND")


def test_another_role_signs_them_out_and_tells_them(
    peace: str, viewer: dict[str, object], post: Company, admin_db: Admin
) -> None:
    assert SignedIn("Peace Akello").get("/v1/staff/me").status_code == 200
    assert sarah().send(f"staff/users/{peace}/role", viewer).status_code == 204
    assert says(SignedIn("Peace Akello").get("/v1/staff/me")) == NOT_SIGNED_IN
    to, subject, text = last_email(post)
    assert (to, subject) == ("peace@example.com", "Your role at CredTeller changed")
    assert "It is now Viewer." in text
    assert "Another job" not in text
    line = "select reason from audit.entry where action = 'staff_role_changed'"
    assert admin_db.execute(line).fetchall() == [("Another job.",)]


def test_access_off_and_on(peace: str, post: Company) -> None:
    here = f"staff/users/{peace}"
    assert says(sarah().send(f"{here}/turn-on", {"reason": "x"})) == CONFLICT, "it isn't off"
    assert sarah().send(f"{here}/turn-off", {"reason": "Left us."}).status_code == 204
    assert says(SignedIn("Peace Akello").get("/v1/staff/me")) == NOT_SIGNED_IN
    assert last_email(post)[:2] == ("peace@example.com", "Your access to CredTeller is off")
    assert "Left us" not in post.got[-1][1].text
    assert says(sarah().send(f"{here}/turn-off", {"reason": "x"})) == CONFLICT, "a second time"
    assert [user["status"] for user in staff()["users"]] == ["active", "active", "off"]
    assert sarah().send(f"{here}/turn-on", {"reason": "Came back."}).status_code == 204
    assert last_email(post)[:2] == ("peace@example.com", "Your access to CredTeller is on again")
    assert says(SignedIn("Peace Akello").get("/v1/staff/me")) == NOT_SIGNED_IN, "and signs in anew"


def test_every_change_of_a_day_reaches_them(
    peace: str, viewer: dict[str, object], post: Company, admin_db: Admin
) -> None:
    here = f"staff/users/{peace}"
    support = {**viewer, "role": ids(admin_db, "staff_role", "Support")}
    for role in (viewer, support, viewer):
        assert sarah().send(f"{here}/role", role).status_code == 204
    for path, expected in (("turn-off", 204), ("turn-on", 204), ("turn-off", 204), ("turn-on", 429)):
        assert sarah().send(f"{here}/{path}", {"reason": "x"}).status_code == expected
    assert sarah().send(f"{here}/role", support).status_code == 429
    assert last_email(post)[1] == "Your access to CredTeller is off"
    assert [to for to, _ in post.got] == ["peace@example.com"] * 6


def test_nobody_changes_themselves(viewer: dict[str, object], admin_db: Admin) -> None:
    here = f"staff/users/{ids(admin_db, 'staff_user', 'Sarah Nambi')}"
    assert says(sarah().send(f"{here}/role", viewer)) == CONFLICT
    assert says(sarah().send(f"{here}/turn-off", {"reason": "x"})) == CONFLICT
    assert sarah().get("/v1/staff/me").json()["is_main_admin"] is True


@pytest.mark.parametrize("reason", [None, "", "   ", "x" * 501, "\u200b", "\u202egnorw", "..."])
def test_nothing_without_a_reason(peace: str, viewer: dict[str, object], reason: object) -> None:
    for path, body in (("role", viewer), ("turn-off", {}), ("turn-on", {})):
        answer = sarah().send(f"staff/users/{peace}/{path}", {**body, "reason": reason})
        assert (says(answer), list(answer.json()["fields"])) == ((422, "VALIDATION_FAILED"), ["reason"]), path


def test_while_another_main_admin_is_busy_nothing_changes(
    peace: str, viewer: dict[str, object], admin_db: Admin
) -> None:
    with admin_db.transaction():
        admin_db.execute("select pg_advisory_xact_lock(hashtextextended('staff', 0))")
        assert says(sarah().send(f"staff/users/{peace}/role", viewer)) == CONFLICT
    assert sarah().send(f"staff/users/{peace}/role", viewer).status_code == 204

"""An owner and the users of their business, through the API: the list, inviting, sending again, cancelling, joining."""

from __future__ import annotations

import re
from collections.abc import Iterator
from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest
from rest_framework.serializers import ValidationError

from credteller.accounts.users import hidden, phone_number
from credteller.core.sessions import COOKIE
from credteller.messages.codes import token_of as proof_of
from tests.conftest import KATO, token_of
from tests.test_messages import Company, work
from tests.test_sign_in import OWN, Browser, _no_leaks, _no_messages, other, post

__all__ = ["_no_leaks", "_no_messages", "post"]
pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people", "_no_messages", "_no_leaks", "_no_notices")]

Admin = psycopg.Connection[tuple[object, ...]]
ENDED = (410, "INVITATION_ENDED")
CODE_ENDED = (410, "CODE_ENDED")
GRACE = "grace@example.com"


@pytest.fixture
def _no_notices(admin_db: Admin) -> Iterator[None]:
    admin_db.execute("truncate pgmq.q_notices")
    yield
    admin_db.execute("truncate pgmq.q_notices")


class SignedIn(Browser):
    """The page of someone who is signed in."""

    def __init__(self, who: str = "Brian Kato") -> None:
        super().__init__()
        self.cookies[COOKIE] = token_of(who)

    def send(self, path: str, body: object = None, *, key: UUID | None = None, **headers: str) -> Any:
        given = {**OWN, "Idempotency-Key": str(key or uuid4()), **headers}
        return self.post(f"/v1/{path}", body, content_type="application/json", headers=given)

    def users(self) -> Any:
        answer = self.get("/v1/users")
        assert answer.status_code == 200, answer.content
        return answer.json()


def says(answer: Any) -> tuple[int, object]:
    return answer.status_code, answer.json().get("code") if answer.content else None


def ids(admin_db: Admin, table: str, name: str) -> str:
    found = admin_db.execute(f"select id from app.{table} where name = %s", (name,)).fetchone()  # type: ignore[arg-type]
    assert found
    return str(found[0])


@pytest.fixture
def new(admin_db: Admin) -> dict[str, object]:
    return {
        "name": "Grace Ainebyona",
        "email": GRACE,
        "phone": "0782 640 114",
        "role": ids(admin_db, "role", "Loan officer"),
        "branches": [ids(admin_db, "branch", "Ishaka")],
    }


@pytest.fixture
def grace(new: dict[str, object]) -> str:
    """She is invited."""
    answer = SignedIn().send("users", new)
    assert answer.status_code == 201, answer.content
    return str(answer.json()["id"])


def link(post: Company) -> str:
    """The proof in the last invitation that went out."""
    assert work()[0] == 200
    found = re.search(r"http://localhost:3001/join#(\S+)", post.got[-1][1].text)
    assert found
    return found.group(1)


def code(post: Company) -> str:
    assert work("codes")[0] == 200
    found = re.search(r"\b\d{3} \d{3}\b", post.got[-1][1].text)
    assert found
    return found.group().replace(" ", "")


def opened(proof: str) -> tuple[int, object]:
    return says(Browser().ask("invitation", proof=proof))


def asked(browser: Browser, proof: str) -> tuple[int, object]:
    return says(browser.ask("invitation/code", proof=proof))


def of_her(users: Any) -> Any:
    [found] = [user for user in users["users"] if user["name"].startswith("Grace")]
    return found


# The list.


def test_the_owner_sees_the_users_the_places_and_the_roles(admin_db: Admin, grace: str) -> None:
    admin_db.execute("update app.user set phone = '+256772640905' where name = 'Brian Kato'")
    found = SignedIn().users()
    assert found["places"] == {"used": 3, "most": 6, "each_branch": 3, "branches": 2}
    assert [user["name"] for user in found["users"]] == ["Grace Ainebyona", "Brian Kato", "Patience Atuhaire"]
    invited, owner, cashier = found["users"]
    invitation = invited.pop("invitation")
    assert invited == {
        "id": grace,
        "name": "Grace Ainebyona",
        "phone": "0782 ••• 114",
        "is_owner": False,
        "role": "Loan officer",
        "branches": ["Ishaka"],
        "status": "invited",
        "last_sign_in_at": None,
    }
    assert invitation.pop("sent_at")
    assert invitation == {"email": GRACE, "delivery": "waiting", "reason": None}
    assert (owner["role"], owner["branches"], owner["is_owner"], owner["phone"]) == (
        "Owner",
        None,
        True,
        "0772 ••• 905",
    )
    assert (cashier["branches"], cashier["phone"], cashier["invitation"]) == (["Mbarara"], None, None)
    assert [role["name"] for role in found["roles"]] == ["Branch manager", "Loan officer", "Cashier", "Accountant"]
    [levels] = [role["access"] for role in found["roles"] if role["name"] == "Cashier"]
    assert (levels["collections"], levels["loans"], levels["reports"]) == ("change", "see", "no")


def test_nobody_else_does_anything_here(grace: str, new: dict[str, object], admin_db: Admin) -> None:
    everything = (
        ("users", new),
        (f"users/{grace}/invitation", {"email": GRACE}),
        (f"users/{grace}/invitation/cancel", None),
    )
    for who, refusal in (("Patience Atuhaire", (403, "NOT_ALLOWED")), ("Sarah Nambi", (401, "NOT_SIGNED_IN"))):
        browser = SignedIn(who)
        assert says(browser.get("/v1/users")) == refusal
        for path, body in everything:
            assert says(browser.send(path, body)) == refusal, (who, path)
            assert says(browser.send(path, body, **{"Sec-Fetch-Site": "cross-site"})) == (403, "NOT_ALLOWED"), path
    assert Browser().get("/v1/users").status_code == 401
    assert ids(admin_db, "user", "Grace Ainebyona") == grace


def test_another_owner_reaches_nothing(grace: str, new: dict[str, object], admin_db: Admin) -> None:
    ritah = SignedIn("Ritah Nankya")
    assert [user["name"] for user in ritah.users()["users"]] == ["Ritah Nankya"]
    assert says(ritah.send(f"users/{grace}/invitation", {"email": "mallory@example.com"})) == (409, "CONFLICT")
    assert says(ritah.send(f"users/{grace}/invitation/cancel")) == (409, "CONFLICT")
    refused = ritah.send("users", new)
    assert (says(refused), list(refused.json()["fields"])) == ((422, "VALIDATION_FAILED"), ["branches"]), (
        "Kato's branch"
    )
    here = {**new, "branches": [ids(admin_db, "branch", "Kampala")]}
    assert ritah.send("users", here).status_code == 201, "who works for both has two users"


def test_the_owner_is_asked_again_first(grace: str, new: dict[str, object], admin_db: Admin) -> None:
    admin_db.execute("update private.session set confirmed_at = now() - interval '11 minutes'")
    brian, late = SignedIn(), (403, "NOT_CONFIRMED")
    assert says(brian.send("users", {**new, "email": "x@example.com"})) == late
    assert says(brian.send(f"users/{grace}/invitation", {"email": GRACE})) == late
    assert says(brian.send(f"users/{grace}/invitation/cancel")) == late
    assert len(brian.users()["users"]) == 3, "the list is there, and nothing changed"


# Inviting.


def test_an_invitation_sent_twice_is_one(new: dict[str, object], post: Company, admin_db: Admin) -> None:
    brian, key = SignedIn(), uuid4()
    first, second = brian.send("users", new, key=key), brian.send("users", new, key=key)
    assert (first.status_code, first.json()) == (201, second.json())
    assert admin_db.execute("select count(*) from private.message").fetchone() == (1,)
    assert says(brian.send("users", new)) == (409, "EMAIL_IN_USE")
    assert says(brian.send("users", {**new, "email": "GRACE@Example.com"})) == (409, "EMAIL_IN_USE")


@pytest.mark.parametrize(
    ("field", "wrong"),
    [
        ("name", "  "),
        ("name", "Grace\nAinebyona"),
        ("name", "x" * 101),
        ("name", "\u200b"),
        ("name", "\u200d"),
        ("name", "\u3164"),
        ("name", "12 - 3"),
        ("name", "Grace \u202eanoybeniA"),
        ("name", "Grace \U000e0041"),
        ("email", "grace"),
        ("email", "grace@example.com, mallory@example.com"),
        ("phone", "0772"),
        ("role", str(uuid4())),
        ("branches", []),
        ("branches", [str(uuid4())]),
        ("status", "active"),
        ("is_owner", True),
    ],
)
def test_what_is_wrong_is_named(new: dict[str, object], admin_db: Admin, field: str, wrong: object) -> None:
    answer = SignedIn().send("users", {**new, field: wrong})
    assert says(answer) == (422, "VALIDATION_FAILED")
    assert list(answer.json()["fields"]) == [field if field in new else "unknown"]
    assert admin_db.execute("select count(*) from private.message").fetchone() == (0,)


def test_when_all_places_are_taken_nobody_is_added(new: dict[str, object], grace: str) -> None:
    brian = SignedIn()
    for number in range(3):
        assert brian.send("users", {**new, "email": f"{number}@example.com"}).status_code == 201
    assert says(brian.send("users", {**new, "email": "last@example.com"})) == (409, "NO_USERS_LEFT")
    assert brian.send(f"users/{grace}/invitation/cancel").status_code == 204
    assert brian.send("users", {**new, "email": "last@example.com"}).status_code == 201, (
        "a cancelled one frees its place"
    )


def test_one_person_gets_five_in_a_day(new: dict[str, object], grace: str) -> None:
    brian, again = SignedIn(), f"users/{grace}/invitation"
    assert [brian.send(again, {"email": GRACE}).status_code for _ in range(5)] == [204, 204, 204, 204, 429]
    assert brian.send(f"users/{grace}/invitation/cancel").status_code == 204
    assert says(brian.send("users", new)) == (429, "TOO_MANY_REQUESTS"), "also when they are added anew"
    assert len(brian.users()["users"]) == 2, "and then nothing is saved"


def test_nor_does_another_address_each_time_give_more(grace: str) -> None:
    brian = SignedIn()
    answers = [brian.send(f"users/{grace}/invitation", {"email": f"{n}@example.com"}).status_code for n in range(6)]
    assert answers == [204] * 4 + [429] * 2, "the first one went out when they were added"


def test_what_one_lender_sent_is_not_counted_for_another(new: dict[str, object], grace: str, admin_db: Admin) -> None:
    brian = SignedIn()
    assert [brian.send(f"users/{grace}/invitation", {"email": GRACE}).status_code for _ in range(5)][-1] == 429
    here = {**new, "branches": [ids(admin_db, "branch", "Kampala")]}
    assert SignedIn("Ritah Nankya").send("users", here).status_code == 201


def test_sending_again_twice_with_one_key_sends_one(grace: str, admin_db: Admin) -> None:
    brian, key = SignedIn(), uuid4()
    sent = [brian.send(f"users/{grace}/invitation", {"email": GRACE}, key=key).status_code for _ in range(6)]
    assert sent == [204] * 6, "it counts once"
    assert admin_db.execute("select count(*) from private.message").fetchone() == (2,)


def test_one_lender_sends_only_so_many(new: dict[str, object], monkeypatch: pytest.MonkeyPatch) -> None:
    from credteller.accounts import users

    monkeypatch.setattr(users, "INVITATIONS", users.Limit("invitations", per_address=600, per_lender=2, seconds=60))
    brian = SignedIn()
    assert [brian.send("users", {**new, "email": f"{n}@example.com"}).status_code for n in range(3)] == [201, 201, 429]


def test_a_name_cannot_put_a_link_in_the_email(new: dict[str, object], post: Company, admin_db: Admin) -> None:
    admin_db.execute("update app.company set legal_name = 'Win money at evil.example' where id = %s", (KATO,))
    admin_db.execute("update app.branch set name = 'www.evil.example/pay' where name = 'Ishaka'")
    assert SignedIn().send("users", {**new, "name": "Call +256 772 123 456"}).status_code == 201
    proof = link(post)
    [(to, email)] = post.got
    assert to == GRACE
    assert email.subject == "Brian Kato invited you to Win money at evil example"
    for part in (email.subject, email.text, email.html):
        assert not re.search(r"evil\.example|772", part.replace(proof, ""))
    assert re.findall(r'href="([^"]*)', email.html) == [f"http://localhost:3001/join#{proof}"]


# What became of the email.


def test_the_owner_sees_and_hears_that_it_did_not_arrive(grace: str, post: Company, admin_db: Admin) -> None:
    link(post)
    assert of_her(SignedIn().users())["invitation"]["delivery"] == "sent"
    admin_db.execute(
        "select private.message_news(carrier, jsonb_build_object(carrier_ref, 'no_such_address')) from private.message"
    )
    invitation = of_her(SignedIn().users())["invitation"]
    assert (invitation["delivery"], invitation["reason"]) == ("did_not_arrive", "no_such_address")
    assert work()[0] == 200
    to, email = post.got[-1]
    assert (to, email.subject) == ("brian@example.com", "An invitation did not arrive")
    assert "your invitation to Grace Ainebyona did not arrive" in email.text
    assert "http://localhost:3001/settings/users\n" in email.text


# Joining.


def test_the_link_and_a_code_let_her_in(grace: str, post: Company) -> None:
    proof, browser = link(post), Browser()
    browser.defaults["HTTP_USER_AGENT"] = "Mozilla/5.0 (Linux; Android 10; K) Chrome/149.0.0.0 Mobile Safari/537.36"
    answer = browser.ask("invitation", proof=proof)
    assert (answer.status_code, answer.json()) == (
        200,
        {
            "name": "Grace Ainebyona",
            "email": GRACE,
            "business": "Kato Quick Loans",
            "role": "Loan officer",
            "branches": ["Ishaka"],
            "added_by": "Brian Kato",
        },
    )
    assert answer.headers["Cache-Control"] == "no-store"
    sent = browser.ask("invitation/code", proof=proof)
    assert (sent.status_code, sent.json()) == (200, {"wait": 45})
    typed = code(post)
    assert post.got[-1][0] == GRACE
    assert browser.ask("invitation/code", proof=proof).json()["wait"] in {44, 45}
    assert browser.next("sign-in/code", code=other(typed)) == (422, "WRONG_CODE")
    assert browser.next("sign-in/code", code=typed) == "signed_in"
    me = browser.get("/v1/me").json()
    assert (me["name"], me["role"], [branch["name"] for branch in me["branches"]]) == (
        "Grace Ainebyona",
        "Loan officer",
        ["Ishaka"],
    )
    assert (opened(proof), asked(Browser(), proof)) == (ENDED, ENDED), "it works once"
    her = of_her(SignedIn().users())
    assert (her["status"], her["invitation"]) == ("active", None)
    assert her["last_sign_in_at"]
    [phone] = SignedIn().get(f"/v1/users/{grace}").json()["phones"]
    assert phone["device"] == "Chrome on Android"


def test_a_link_that_was_passed_on_lets_nobody_in(grace: str, post: Company, admin_db: Admin) -> None:
    proof, thief = link(post), Browser()
    assert asked(thief, proof)[0] == 200
    typed = code(post)
    assert post.got[-1][0] == GRACE, "the code goes to her"
    assert Browser().next("sign-in/code", code=typed) == CODE_ENDED, "and is worth nothing in another browser"
    tries = [thief.next("sign-in/code", code=other(typed)) for _ in range(6)]
    assert tries == [(422, "WRONG_CODE")] * 5 + [(429, "LOCKED")]
    assert thief.next("sign-in/code", code=typed) == (429, "LOCKED")
    assert thief.next("sign-in", email=GRACE) == (429, "LOCKED"), "signing in and joining share one count"
    assert admin_db.execute("select status from app.user where email = %s", (GRACE,)).fetchone() == ("invited",)


def test_an_old_link_does_not_work(grace: str, post: Company, admin_db: Admin) -> None:
    before, half_way = link(post), Browser()
    assert asked(half_way, before)[0] == 200
    typed = code(post)
    assert SignedIn().send(f"users/{grace}/invitation", {"email": "grace.a@example.com"}).status_code == 204
    after = link(post)
    assert (opened(before), asked(Browser(), before)) == (ENDED, ENDED)
    assert half_way.next("sign-in/code", code=typed) == CODE_ENDED
    assert opened(after)[0] == 200
    admin_db.execute("update private.user_invitation set good_until = now()")
    assert (opened(after), asked(Browser(), after)) == (ENDED, ENDED), "after 3 days"
    assert of_her(SignedIn().users())["invitation"]["delivery"] == "ended"


def test_nor_one_that_was_cancelled_or_made_up(grace: str, post: Company, admin_db: Admin) -> None:
    proof = link(post)
    [(invitation,)] = admin_db.execute("select id from private.user_invitation").fetchall()
    assert isinstance(invitation, UUID)
    for wrong in (
        proof[:-4],
        str(invitation),
        proof_of("staff_invitation", invitation),
        proof_of("join_code", invitation),
    ):
        assert (opened(wrong), asked(Browser(), wrong)) == (ENDED, ENDED), wrong
    assert says(Browser().ask("staff/invitation", proof=proof)) == ENDED, "nor is it one of staff"
    assert SignedIn().send(f"users/{grace}/invitation/cancel").status_code == 204
    assert (opened(proof), asked(Browser(), proof)) == (ENDED, ENDED)


def test_who_holds_a_link_stops_nobody_from_signing_in(grace: str, post: Company) -> None:
    proof = link(post)
    asks = [asked(Browser(), proof)[0] for _ in range(11)]
    assert asks == [200] * 10 + [429]
    assert Browser().next("sign-in", email=GRACE) == "code"


def test_an_invited_address_gets_no_code_to_sign_in(grace: str, post: Company) -> None:
    link(post)
    emails = len(post.got)
    assert Browser().next("sign-in", email=GRACE) == "code", "and the answer doesn't say so"
    assert work("codes")[0] == 200
    assert len(post.got) == emails


# A phone number.


@pytest.mark.parametrize(
    ("typed", "kept"),
    [
        ("0772 640 318", "+256772640318"),
        ("+256 (0)772-640-318", "+256772640318"),
        ("256772640318", "+256772640318"),
        ("+254 712 345 678", "+254712345678"),
    ],
)
def test_a_phone_number_is_kept_in_one_form(typed: str, kept: str) -> None:
    assert phone_number(typed) == kept


@pytest.mark.parametrize(
    "typed", ["", "0772", "+2567726403181", "772640318", "call me", "+0772640318", "+٢٥٤٧١٢٣٤٥٦٧٨", "0" + "\u0667" * 9]
)
def test_anything_else_is_no_phone_number(typed: str) -> None:
    with pytest.raises(ValidationError):
        phone_number(typed)


def test_the_middle_of_a_phone_number_is_hidden() -> None:
    assert [hidden(phone) for phone in ("+256772640318", "+254712345678", None)] == [
        "0772 ••• 318",
        "+254 ••• 678",
        None,
    ]

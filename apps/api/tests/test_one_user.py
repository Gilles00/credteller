"""An owner and one user, through the API: the page, another role or branch, access off, one phone signed out."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import pytest
from django.test import RequestFactory

from credteller.core.device import device_of
from credteller.core.sessions import COOKIE, token_hash
from tests.test_users import Admin, SignedIn, ids, says

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people", "_a_second_phone")]

GONE = (409, "CONFLICT")
OTHER = "patience's other phone".ljust(43, "x").replace("'", "-").replace(" ", "-")


@pytest.fixture
def _a_second_phone(people: None, admin_db: Admin) -> Iterator[None]:
    admin_db.execute(
        "insert into private.session (token_hash, user_id, device, last_used_at)"
        " select %s, id, 'Chrome on Android', now() - interval '1 hour' from app.user where name = 'Patience Atuhaire'",
        (token_hash(OTHER),),
    )
    return


@pytest.fixture
def patience(admin_db: Admin) -> str:
    return ids(admin_db, "user", "Patience Atuhaire")


@pytest.fixture
def manager(admin_db: Admin) -> dict[str, object]:
    """Another role, at another branch."""
    return {
        "role": ids(admin_db, "role", "Branch manager"),
        "branches": [ids(admin_db, "branch", "Ishaka")],
    }


def on_her_other_phone() -> SignedIn:
    browser = SignedIn("Patience Atuhaire")
    browser.cookies[COOKIE] = OTHER
    return browser


def one(user: str, who: str = "Brian Kato") -> Any:
    return SignedIn(who).get(f"/v1/users/{user}")


def access(browser: SignedIn) -> Any:
    answer = browser.get("/v1/me")
    return answer.json()["access"]["approve"] if answer.status_code == 200 else says(answer)


def test_the_owner_sees_one_user(patience: str, admin_db: Admin) -> None:
    admin_db.execute("update app.user set phone = '+256772640905' where id = %s", (patience,))
    found = one(patience).json()
    assert found.pop("added_at")
    phones = found.pop("phones")
    levels = found.pop("access")
    assert found == {
        "id": patience,
        "name": "Patience Atuhaire",
        "email": "patience@example.com",
        "phone": "0772 ••• 905",
        "role": "Cashier",
        "role_id": ids(admin_db, "role", "Cashier"),
        "branches": ["Mbarara"],
        "branch_ids": [ids(admin_db, "branch", "Mbarara")],
        "status": "active",
        "last_sign_in_at": None,
        "latest": [],
    }
    assert (levels["collections"], levels["loans"], levels["reports"]) == ("change", "see", "no")
    assert [phone["device"] for phone in phones] == [None, "Chrome on Android"], "the one of now comes first"
    assert set(phones[0]) == {"id", "device", "last_used_at"}, "and nothing that lets anyone in"


def test_and_the_last_three_things_that_they_did(patience: str, admin_db: Admin) -> None:
    done = (
        "insert into audit.entry (company_id, user_id, action, about_id, at)"
        " select company_id, id, %s, id, now() - make_interval(mins => %s) from app.user where name = %s"
    )
    for minutes in range(5):
        admin_db.execute(done, ("user_joined", minutes, "Brian Kato"))
        admin_db.execute(done, ("user_new_password", minutes + 10, "Patience Atuhaire"))
    latest = one(patience).json()["latest"]
    assert [done["action"] for done in latest] == ["user_new_password"] * 3, "hers, and not the newer ones of Brian"
    assert latest == sorted(latest, key=lambda done: done["at"], reverse=True)


def test_nobody_else_reaches_a_user(patience: str, manager: dict[str, object], admin_db: Admin) -> None:
    phone = one(patience).json()["phones"][0]["id"]
    everything = (
        (f"users/{patience}/role", manager),
        (f"users/{patience}/turn-off", None),
        (f"users/{patience}/turn-on", None),
        (f"users/{patience}/phones/{phone}/sign-out", None),
    )
    for who, refusal in (("Patience Atuhaire", (403, "NOT_ALLOWED")), ("Sarah Nambi", (401, "NOT_SIGNED_IN"))):
        assert says(one(patience, who)) == refusal
        for path, body in everything:
            assert says(SignedIn(who).send(path, body)) == refusal, (who, path)
    ritah = SignedIn("Ritah Nankya")
    assert says(one(patience, "Ritah Nankya")) == (404, "NOT_FOUND")
    assert [says(ritah.send(path, body)) for path, body in everything] == [GONE] * 4
    assert access(on_her_other_phone()) == "no", "she is still in, and still a cashier"


def test_the_owner_is_not_a_user_here(manager: dict[str, object], admin_db: Admin) -> None:
    brian = ids(admin_db, "user", "Brian Kato")
    assert says(one(brian)) == (404, "NOT_FOUND")
    assert says(SignedIn().send(f"users/{brian}/role", manager)) == GONE
    assert says(SignedIn().send(f"users/{brian}/turn-off")) == GONE
    assert SignedIn().users()["places"]["used"] == 2


def test_the_owner_shows_who_they_are_first(patience: str, manager: dict[str, object], admin_db: Admin) -> None:
    phone = one(patience).json()["phones"][0]["id"]
    admin_db.execute("update private.session set confirmed_at = now() - interval '11 minutes'")
    brian, late = SignedIn(), (403, "NOT_CONFIRMED")
    assert says(brian.send(f"users/{patience}/role", manager)) == late
    assert says(brian.send(f"users/{patience}/turn-off")) == late
    assert says(brian.send(f"users/{patience}/turn-on")) == late
    assert says(brian.send(f"users/{patience}/phones/{phone}/sign-out")) == late
    assert len(one(patience).json()["phones"]) == 2, "the page is there, and nothing changed"


def test_another_role_works_on_the_next_request(patience: str, manager: dict[str, object]) -> None:
    hers = SignedIn("Patience Atuhaire")
    assert access(hers) == "no"
    assert says(SignedIn().send(f"users/{patience}/role", manager)) == (204, None)
    me = hers.get("/v1/me").json()
    assert (me["role"], me["access"]["approve"]) == ("Branch manager", "change"), "with the same token"
    assert [branch["name"] for branch in me["branches"]] == ["Ishaka"]


@pytest.mark.parametrize(
    ("field", "wrong", "named"),
    [
        ("role", str(uuid4()), "role"),
        ("role", None, "role"),
        ("branches", [], "branches"),
        ("branches", [str(uuid4())], "branches"),
        ("is_owner", True, "unknown"),
    ],
)
def test_what_is_wrong_is_named(
    patience: str, manager: dict[str, object], field: str, wrong: object, named: str
) -> None:
    refused = SignedIn().send(f"users/{patience}/role", {**manager, field: wrong})
    assert (says(refused), list(refused.json()["fields"])) == ((422, "VALIDATION_FAILED"), [named])
    assert one(patience).json()["role"] == "Cashier"


def test_who_is_turned_off_is_out_on_both_phones(patience: str) -> None:
    phones = SignedIn("Patience Atuhaire"), on_her_other_phone()
    assert [access(phone) for phone in phones] == ["no", "no"]
    key = uuid4()
    assert says(SignedIn().send(f"users/{patience}/turn-off", key=key)) == (204, None)
    assert [access(phone) for phone in phones] == [(401, "NOT_SIGNED_IN")] * 2
    assert says(SignedIn().send(f"users/{patience}/turn-off", key=key)) == (204, None), "sent twice is once"
    assert says(SignedIn().send(f"users/{patience}/turn-off")) == GONE
    found = one(patience).json()
    assert (found["name"], found["status"], found["phones"]) == ("Patience Atuhaire", "off", [])
    assert SignedIn().users()["places"]["used"] == 1


def test_who_is_turned_on_again_signs_in_anew(patience: str) -> None:
    hers, path = SignedIn("Patience Atuhaire"), f"users/{patience}/turn-on"
    assert says(SignedIn().send(path)) == GONE, "she isn't off"
    assert says(SignedIn().send(f"users/{patience}/turn-off")) == (204, None)
    assert says(SignedIn("Ritah Nankya").send(path)) == GONE, "not by another lender"
    key = uuid4()
    assert says(SignedIn().send(path, key=key)) == (204, None)
    assert says(SignedIn().send(path, key=key)) == (204, None), "sent twice is once"
    found = one(patience).json()
    assert (found["status"], found["role"], found["branches"], found["phones"]) == (
        "active",
        "Cashier",
        ["Mbarara"],
        [],
    )
    assert access(hers) == (401, "NOT_SIGNED_IN"), "the session of before stays gone"
    assert SignedIn().users()["places"]["used"] == 2


def test_nobody_is_turned_on_without_a_place(patience: str, admin_db: Admin) -> None:
    assert says(SignedIn().send(f"users/{patience}/turn-off")) == (204, None)
    admin_db.execute(
        "insert into app.user (company_id, role_id, status, name, email)"
        " select u.company_id, u.role_id, 'invited', 'Someone', n || '@example.com'"
        " from app.user u, generate_series(1, 5) n where u.id = %s",
        (patience,),
    )
    assert says(SignedIn().send(f"users/{patience}/turn-on")) == (409, "NO_USERS_LEFT")
    assert one(patience).json()["status"] == "off"


def test_one_phone_is_signed_out_and_the_other_is_not(patience: str) -> None:
    [_, other] = one(patience).json()["phones"]
    path = f"users/{patience}/phones/{other['id']}/sign-out"
    assert says(SignedIn().send(path)) == (204, None)
    assert access(on_her_other_phone()) == (401, "NOT_SIGNED_IN")
    assert access(SignedIn("Patience Atuhaire")) == "no"
    assert says(SignedIn().send(path)) == GONE
    assert says(SignedIn().send(f"users/{patience}/phones/{uuid4()}/sign-out")) == GONE


def test_an_owners_own_phone_is_not_signed_out_here(patience: str, admin_db: Admin) -> None:
    brian = ids(admin_db, "user", "Brian Kato")
    [phone] = admin_db.execute("select id from private.session where user_id = %s", (brian,)).fetchall()[0]
    for user in (brian, patience):
        assert says(SignedIn().send(f"users/{user}/phones/{phone}/sign-out")) == GONE
    assert SignedIn().users()


ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/149.0.0.0 Mobile Safari/537.36"
WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/149.0.0.0 Safari/537.36"


@pytest.mark.parametrize(
    ("said", "device"),
    [
        (ANDROID, "Chrome on Android"),
        (ANDROID.replace("Chrome/", "SamsungBrowser/29.0 Chrome/"), "Samsung Internet on Android"),
        (WINDOWS, "Chrome on Windows"),
        (WINDOWS + " Edg/149.0.0.0", "Edge on Windows"),
        (
            "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)"
            " Version/19.1 Mobile/15E148 Safari/604.1",
            "Safari on iPhone",
        ),
        ("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", "Firefox on Linux"),
        ("Windows", "Windows"),
        ("curl/8.5.0", ""),
        ("CM12345678ABCD <script>", ""),
        ("x" * 1000 + ANDROID, ""),
    ],
)
def test_a_device_has_a_name_from_our_list(said: str, device: str) -> None:
    assert device_of(RequestFactory().get("/", headers={"User-Agent": said})) == device
    assert device_of(RequestFactory().get("/")) == ""

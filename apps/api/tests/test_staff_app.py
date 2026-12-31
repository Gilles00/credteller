"""The authenticator app of a main admin after it is set up, through the API: taken away, another phone, new codes."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from uuid import UUID, uuid4

import psycopg
import pytest

from credteller.core.sessions import COOKIE, token_hash
from tests.conftest import ADMIN_URL, token_of
from tests.test_codes import until_waiting
from tests.test_messages import Company, work
from tests.test_second_step import SARAH, WRONG_APP, forget_step, phone, with_app
from tests.test_sign_in import OUT, PASSWORD, Browser, _no_leaks, _no_messages, emailed, post, with_password
from tests.test_users import Admin, SignedIn, _no_notices, ids, says

__all__ = ["_no_leaks", "_no_messages", "_no_notices", "post", "with_password"]
pytestmark = [
    pytest.mark.database,
    pytest.mark.usefixtures("people", "_no_messages", "_no_leaks", "_no_notices", "with_password"),
]

CONFLICT = (409, "CONFLICT")
NOT_ALLOWED = (403, "NOT_ALLOWED")
NOT_CONFIRMED = (403, "NOT_CONFIRMED")
NOT_SIGNED_IN = (401, "NOT_SIGNED_IN")
REASON = {"reason": "The phone was stolen."}
ASKED = ("staff/me/app/other-phone", "staff/me/app/codes")
SEEN = "staff/me/app/codes/seen"
MINE = (*ASKED, SEEN)
BODY = {SEEN: {"code": "x"}}


@pytest.fixture
def ruth(admin_db: Admin) -> str:
    """Another main admin, who is signed in."""
    admin_db.execute(
        "insert into app.staff_user (role_id, status, name, email)"
        " select id, 'active', 'Ruth Nabirye', 'ruth@example.com' from app.staff_role where is_main_admin"
    )
    admin_db.execute(
        "insert into private.session (staff_user_id, token_hash, confirmed_at)"
        " select id, %s, now() from app.staff_user where name = 'Ruth Nabirye'",
        (token_hash(token_of("Ruth Nabirye")),),
    )
    return ids(admin_db, "staff_user", "Ruth Nabirye")


@pytest.fixture
def sarah(admin_db: Admin) -> str:
    return ids(admin_db, "staff_user", "Sarah Nambi")


def page_of(browser: Browser) -> SignedIn:
    """The same browser, once it is signed in."""
    page = SignedIn("Sarah Nambi")
    page.cookies = browser.cookies
    return page


def test_who_lost_the_phone_gets_in_with_a_code_by_email_and_a_new_app(
    ruth: str, sarah: str, post: Company, admin_db: Admin
) -> None:
    browser, secret, codes = with_app(post)
    other = SignedIn("Ruth Nabirye")
    found = other.get(f"/v1/staff/users/{sarah}").json()
    assert (found["has_app"], other.get(f"/v1/staff/users/{ruth}").json()["has_app"]) == (True, False)
    half = Browser()
    assert half.next("staff/sign-in", email=SARAH, password=PASSWORD) == "app"

    key = uuid4()
    for _ in range(2):
        assert says(other.send(f"staff/users/{sarah}/take-app-away", REASON, key=key)) == (204, None)
    assert says(other.send(f"staff/users/{sarah}/take-app-away", REASON)) == CONFLICT, "there is none any more"
    assert other.get(f"/v1/staff/users/{sarah}").json()["has_app"] is False
    assert says(browser.get("/v1/staff/me")) == NOT_SIGNED_IN
    forget_step(admin_db)
    for code in (phone(secret), codes[0]):
        assert half.next("staff/sign-in/app", code=code) == OUT, "what was half done is over"

    work()
    [email] = [sent for to, sent in post.got if to == SARAH and "taken away" in sent.subject]
    assert "stolen" not in str(email)
    post.got.clear()
    new = Browser()
    assert new.next("staff/sign-in", email=SARAH, password=PASSWORD) == "code"
    assert new.next("staff/sign-in/app", code=codes[0]) == OUT, "before the code"
    assert new.next("staff/sign-in/code", code=emailed(post)[0]) == "set_up_app"
    again = new.ask("staff/sign-in/app/new").json()["secret"]
    assert again != secret
    assert new.next("staff/sign-in/app", code=phone(again)) == "signed_in"


def test_another_phone_for_oneself(sarah: str, post: Company, admin_db: Admin) -> None:
    browser, _, codes = with_app(post)
    page = page_of(browser)
    answer = page.send("staff/me/app/other-phone")
    assert says(answer) == (204, None)
    assert answer.cookies[COOKIE]["max-age"] == 0
    assert says(page.get("/v1/staff/me")) == NOT_SIGNED_IN
    post.got.clear()
    new = Browser()
    assert new.next("staff/sign-in", email=SARAH, password=PASSWORD) == "code"
    assert new.next("staff/sign-in/code", code=emailed(post)[0]) == "set_up_app"
    new.ask("staff/sign-in/app/new")
    assert new.next("staff/sign-in/app", code=codes[0]) == WRONG_APP
    lines = admin_db.execute("select staff_user_id from audit.entry where action = 'staff_other_phone'").fetchall()
    assert lines == [(UUID(sarah),)]


def test_another_phone_does_not_hold_the_session(sarah: str, post: Company, admin_db: Admin) -> None:
    """A new password holds what is half done and then wants the session. Each would wait for the other."""
    browser, _, _ = with_app(post)
    page = page_of(browser)
    assert Browser().next("staff/sign-in", email=SARAH, password=PASSWORD) == "app"
    with ThreadPoolExecutor(1) as pool, psycopg.connect(ADMIN_URL) as new_password:
        new_password.execute("select from private.login_challenge for update")

        def goes_on() -> object:
            until_waiting(admin_db, 1)
            lock = "select pg_try_advisory_xact_lock(private.sessions_lock(%s))"
            free = new_password.execute(lock, (sarah,)).fetchone()
            new_password.commit()
            return free

        free = pool.submit(goes_on)
        assert says(page.send("staff/me/app/other-phone")) == (204, None)
        assert free.result() == (True,)


def test_new_codes_to_write_down(ruth: str, post: Company, admin_db: Admin, capfd: pytest.CaptureFixture[str]) -> None:
    browser, _, old = with_app(post)
    page = page_of(browser)
    assert page.get("/v1/staff/me/app").json() == {"codes_left": 8, "codes_seen": False, "main_admins": 2}
    assert says(page.send(SEEN, {"code": old[0]})) == (204, None)
    assert page.get("/v1/staff/me/app").json()["codes_seen"] is True
    key = uuid4()
    first, second = (page.send("staff/me/app/codes", key=key) for _ in range(2))
    assert (first.status_code, first.headers["Cache-Control"]) == (200, "no-store")
    codes = second.json()["write_down"]
    assert len({*old, *first.json()["write_down"], *codes}) == 24
    # Of the ones that came first, on another page, or of nothing at all.
    for wrong in (old[0], first.json()["write_down"][0], "", "123456", "horse battery 99"):
        assert says(page.send(SEEN, {"code": wrong}))[0] in {409, 422}
    assert page.get("/v1/staff/me/app").json()["codes_seen"] is False
    kept = admin_db.execute("select count(*) from private.idempotency_key where key = %s", (key,)).fetchone()
    assert kept == (0,), "the codes are only in the answer"
    for code, works in ((old[0], WRONG_APP), (first.json()["write_down"][0], WRONG_APP), (codes[0], "signed_in")):
        lost = Browser()
        lost.ask("staff/sign-in", email=SARAH, password=PASSWORD)
        assert lost.next("staff/sign-in/app", code=code) == works
    assert page.get("/v1/staff/me/app").json() == {"codes_left": 7, "codes_seen": False, "main_admins": 2}
    work()
    told = [sent for _, sent in post.got if sent.subject == "You have new codes for a lost phone"]
    assert len(told) == 1, "one in an hour, so that they never take the place of another email"
    record = str(admin_db.execute("select old, new, reason from audit.entry").fetchall())
    everywhere = str(post.got) + record + "".join(capfd.readouterr())
    assert [code for code in (*first.json()["write_down"], *codes) if code in everywhere] == []


def test_without_an_app_there_are_no_codes(people: None) -> None:
    page = SignedIn("Sarah Nambi")
    assert page.get("/v1/staff/me/app").json() == {"codes_left": 0, "codes_seen": False, "main_admins": 1}
    assert [says(page.send(path, BODY.get(path))) for path in MINE] == [CONFLICT] * 3
    assert says(page.get("/v1/staff/me"))[0] == 200, "still signed in"


def test_only_a_main_admin_and_never_their_own_with_a_reason(ruth: str, sarah: str, post: Company) -> None:
    with_app(post)
    take = f"staff/users/{sarah}/take-app-away"
    for who, refused in (("Peace Akello", NOT_ALLOWED), ("Brian Kato", NOT_SIGNED_IN)):
        page = SignedIn(who)
        assert [says(page.send(path, BODY.get(path))) for path in MINE] == [refused] * 3
        assert says(page.send(take, REASON)) == refused
        assert says(page.get("/v1/staff/me/app")) == refused
    assert [says(Browser().ask(path)) for path in (*MINE, take)] == [NOT_SIGNED_IN] * 4
    assert says(SignedIn("Sarah Nambi").send(take, REASON)) == CONFLICT
    for body in ({}, {"reason": " "}, {**REASON, "staff": ruth}):
        assert says(SignedIn("Ruth Nabirye").send(take, body)) == (422, "VALIDATION_FAILED")
    assert SignedIn("Ruth Nabirye").get(f"/v1/staff/users/{sarah}").json()["has_app"] is True


def test_who_did_not_show_a_moment_ago_that_it_is_them_is_asked(
    ruth: str, sarah: str, post: Company, admin_db: Admin
) -> None:
    with_app(post)
    pages = (SignedIn("Sarah Nambi"), SignedIn("Ruth Nabirye"))
    admin_db.execute("update private.session set confirmed_at = now() - interval '11 minutes'")
    assert [says(pages[0].send(path)) for path in ASKED] == [NOT_CONFIRMED] * 2
    assert says(pages[1].send(f"staff/users/{sarah}/take-app-away", REASON)) == NOT_CONFIRMED
    assert pages[0].get("/v1/staff/me/app").json()["codes_left"] == 8

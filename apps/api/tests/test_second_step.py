"""The authenticator app of a main admin, and asking again before something important, as an app does it."""

from __future__ import annotations

import base64
import hashlib
import hmac
import re
import struct
import time
from concurrent.futures import ThreadPoolExecutor
from threading import BoundedSemaphore
from typing import Any
from urllib.parse import parse_qs, urlsplit

import psycopg
import pytest
from django.db import connection
from django.test import RequestFactory
from rest_framework.response import Response

from credteller.accounts import confirm as confirm_views
from credteller.accounts import passwords, sign_in
from credteller.accounts.passwords import which
from credteller.core.access import Only, by_method
from credteller.core.db import execute
from credteller.core.limits import Limit
from credteller.core.sessions import COOKIE
from credteller.core.views import Access, ApiView
from credteller.messages.codes import code_of
from credteller.messages.send import MOST_A_DAY
from tests.conftest import ADMIN_URL, token_of
from tests.test_codes import signed_in as asks_as
from tests.test_codes import until_waiting
from tests.test_messages import Company, work
from tests.test_sign_in import (
    NEW,
    OUT,
    OWN,
    PASSWORD,
    Browser,
    _no_leaks,
    _no_messages,
    emailed,
    other,
    post,
    with_password,
)

__all__ = ["_no_leaks", "_no_messages", "post", "with_password"]
pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people", "_no_messages", "_no_leaks", "with_password")]

Admin = psycopg.Connection[tuple[object, ...]]
WRONG = (422, "WRONG_CODE")
WRONG_APP = (422, "WRONG_APP_CODE")
WRONG_OWN = (422, "WRONG_OWN_PASSWORD")
SARAH = "sarah@example.com"


def phone(secret: str, steps: int = 0) -> str:
    """What an authenticator app shows, worked out by itself from RFC 6238 and not with our own function."""
    count = struct.pack(">Q", int(time.time()) // 30 + steps)
    mac = hmac.new(base64.b32decode(secret), count, hashlib.sha1).digest()
    number = struct.unpack(">I", mac[mac[-1] & 15 :][:4])[0] & 0x7FFFFFFF
    return str(number % 1_000_000).zfill(6)


def forget_step(admin_db: Admin) -> None:
    """Half a minute goes by."""
    admin_db.execute("update private.authenticator set last_step = 0")


def with_app(post: Company) -> tuple[Browser, str, list[str]]:
    """Sarah sets up her app: her browser, the secret and the codes to write down."""
    browser = Browser()
    assert browser.next("staff/sign-in", email=SARAH, password=PASSWORD) == "code"
    assert browser.next("staff/sign-in/code", code=emailed(post)[0]) == "set_up_app"
    secret = browser.ask("staff/sign-in/app/new").json()["secret"]
    answer = browser.ask("staff/sign-in/app", code=phone(secret))
    assert (answer.status_code, answer.json()["next"]) == (200, "signed_in")
    return browser, secret, answer.json()["write_down"]


# The authenticator app.


def test_a_main_admin_sets_up_the_app_the_first_time(post: Company, capfd: pytest.CaptureFixture[str]) -> None:
    browser = Browser()
    assert browser.next("staff/sign-in/app/new") == OUT
    browser.ask("staff/sign-in", email=SARAH, password=PASSWORD)
    assert browser.next("staff/sign-in/app/new") == OUT, "before the code"
    assert browser.next("staff/sign-in/app", code="123456") == OUT
    assert browser.next("staff/sign-in/code", code=emailed(post)[0]) == "set_up_app"
    assert browser.get("/v1/staff/me").status_code == 401
    # Whoever uses this browser next doesn't have what the page got with the code, and gets no app of their own.
    browser.ticket, ticket = None, browser.ticket
    assert browser.next("staff/sign-in/app/new") == OUT
    assert browser.next("staff/sign-in/app/new", ticket="x" * 64) == OUT
    empty = browser.post("/v1/staff/sign-in/app/new", "", content_type="application/json", headers=OWN)
    assert (empty.status_code, empty.json()["code"]) == OUT, "without a body"
    browser.ticket = ticket
    shown = browser.ask("staff/sign-in/app/new")
    assert browser.ask("staff/sign-in/app/new").json() == shown.json()
    assert shown.headers["Cache-Control"] == "no-store"
    address, secret = urlsplit(shown.json()["address"]), shown.json()["secret"]
    assert (address.scheme, address.netloc, address.path) == ("otpauth", "totp", "/CredTeller:sarah%40example.com")
    assert parse_qs(address.query) == {"secret": [secret], "issuer": ["CredTeller"]}
    assert browser.next("staff/sign-in/app", code=other(phone(secret))) == WRONG_APP
    answer = browser.ask("staff/sign-in/app", code=phone(secret))
    assert answer.json()["next"] == "signed_in"
    codes = answer.json()["write_down"]
    assert [bool(re.fullmatch(r"([0-9a-f]{4}-){4}[0-9a-f]{4}", code)) for code in codes] == [True] * 8
    cookie = answer.cookies[COOKIE]
    assert (cookie["secure"], cookie["httponly"], cookie["samesite"]) == (True, True, "Lax")
    assert browser.get("/v1/staff/me").json()["is_main_admin"] is True
    assert browser.next("staff/sign-in/app/new") == OUT
    out, err = capfd.readouterr()
    assert [found for found in (secret, *codes) if found in out + err] == []


def test_from_then_on_only_the_app_lets_them_in(post: Company, admin_db: Admin) -> None:
    browser = Browser()
    assert browser.next("staff/sign-in", email=SARAH, password=PASSWORD) == "code"
    assert browser.next("staff/sign-in/code", code=emailed(post)[0]) == "set_up_app"
    secret = browser.ask("staff/sign-in/app/new").json()["secret"]
    used = phone(secret)
    codes = browser.ask("staff/sign-in/app", code=used).json()["write_down"]
    emails = len(post.got)
    browser = Browser()
    browser.cookies[COOKIE] = token_of("Peace Akello")
    assert browser.next("staff/sign-in", email=SARAH, password=PASSWORD) == "app"
    assert browser.next("staff/sign-in/app/new") == OUT
    assert browser.next("staff/sign-in/app", code=used) == WRONG_APP, "it was used"
    forget_step(admin_db)
    assert Browser().next("staff/sign-in/app", code=phone(secret)) == OUT, "in another browser"
    answer = browser.ask("staff/sign-in/app", code=phone(secret))
    assert answer.json() == {"next": "signed_in", "write_down": []}
    assert admin_db.execute(
        "select count(*) from private.session s join app.staff_user u on u.id = s.staff_user_id"
        " where u.name = 'Peace Akello'"
    ).fetchone() == (0,), "the session that this browser had stops"
    assert browser.next("staff/sign-in/app", code=phone(secret, 1)) == OUT
    lost = Browser()
    lost.ask("staff/sign-in", email=SARAH, password=PASSWORD)
    assert lost.next("staff/sign-in/app", code=codes[0].upper()) == "signed_in"
    lost.ask("staff/sign-in", email=SARAH, password=PASSWORD)
    assert lost.next("staff/sign-in/app", code=codes[0]) == WRONG_APP
    work("codes")
    assert len(post.got) == emails, "no email went out"


def test_only_the_page_where_the_password_was_typed_goes_on_with_the_app(post: Company, admin_db: Admin) -> None:
    _, secret, codes = with_app(post)
    forget_step(admin_db)
    browser = Browser()
    assert browser.next("staff/sign-in", email=SARAH, password=PASSWORD) == "app"
    # Whoever uses this browser next has the cookie, and not what the page got.
    browser.ticket, ticket = None, browser.ticket
    for code in (phone(secret), codes[0]):
        assert browser.next("staff/sign-in/app", code=code) == OUT
        assert browser.next("staff/sign-in/app", code=code, ticket="x" * 64) == OUT
        assert browser.next("staff/sign-in/app", code=code, ticket="") == (422, "VALIDATION_FAILED")
    elsewhere = Browser()
    assert elsewhere.next("staff/sign-in", email=SARAH, password=PASSWORD) == "app"
    assert browser.next("staff/sign-in/app", code=codes[0], ticket=elsewhere.ticket) == OUT, "of another browser"
    assert browser.get("/v1/staff/me").status_code == 401
    assert browser.next("staff/sign-in/app", code=codes[0], ticket=ticket) == "signed_in", "nothing was used up"


@pytest.mark.parametrize("by", ["code", "link"])
def test_a_new_password_by_email_does_not_pass_the_app(post: Company, admin_db: Admin, by: str) -> None:
    _, secret, _ = with_app(post)
    browser = Browser()
    browser.ask("staff/forgot-password", email=SARAH)
    code, proof = emailed(post)
    typed = {"code": code} if by == "code" else {"proof": proof}
    assert browser.next(f"staff/sign-in/{by}", **typed) == "new_password"
    assert browser.next("staff/new-password", password=NEW) == "app"
    assert browser.next("staff/sign-in/app/new") == OUT
    assert browser.get("/v1/staff/me").status_code == 401
    forget_step(admin_db)
    assert browser.next("staff/sign-in/app", code=phone(secret)) == "signed_in"


def test_five_wrong_codes_of_the_app_lock_the_address(post: Company, admin_db: Admin) -> None:
    _, secret, codes = with_app(post)
    forget_step(admin_db)
    browser = Browser()
    browser.ask("staff/sign-in", email=SARAH, password=PASSWORD)
    assert [browser.next("staff/sign-in/app", code="nothing") for _ in range(6)] == [WRONG_APP] * 5 + [(429, "LOCKED")]
    refused = browser.ask("staff/sign-in/app", code=phone(secret))
    assert (refused.status_code, refused.json()["code"]) == (429, "LOCKED")
    assert 890 <= int(refused.headers["Retry-After"]) <= 900
    assert browser.next("staff/sign-in/app", code=codes[0]) == (429, "LOCKED")
    assert Browser().next("staff/sign-in", email=SARAH, password=PASSWORD) == (429, "LOCKED")


@pytest.fixture
def seen(monkeypatch: pytest.MonkeyPatch) -> list[object]:
    """Every value that the endpoints send to the database."""
    values: list[object] = []

    def and_kept(statement: str, given: tuple[object, ...] = ()) -> Any:
        values.extend(given)
        return execute(statement, given)

    for module in (sign_in, confirm_views):
        monkeypatch.setattr(module, "execute", and_kept)
    return values


def test_a_password_typed_in_the_wrong_place_does_not_reach_the_database(
    a_while_ago: None, has_app: None, post: Company, seen: list[object]
) -> None:
    assert confirm(signed_in("Brian Kato"), PASSWORD) == 204
    assert confirm(signed_in("Sarah Nambi"), PASSWORD, "staff/confirm") == WRONG_APP
    browser = Browser()
    browser.ask("staff/sign-in", email=SARAH, password=PASSWORD)
    assert browser.next("staff/sign-in/app", code=PASSWORD) == WRONG_APP
    assert seen
    assert [value for value in seen if PASSWORD in str(value)] == []


def test_signing_in_again_and_a_request_of_the_session_before_it_do_not_stop_each_other(
    post: Company, admin_db: Admin
) -> None:
    browser, secret, _ = with_app(post)
    forget_step(admin_db)
    browser.ask("staff/sign-in", email=SARAH, password=PASSWORD)
    with ThreadPoolExecutor(1) as pool, psycopg.connect(ADMIN_URL) as asked_again:
        asks_as(asked_again, "Sarah Nambi")
        asked_again.execute("select private.confirming()")  # holds the session, as each request does
        get_in = pool.submit(browser.next, "staff/sign-in/app", code=phone(secret))
        until_waiting(admin_db, 1)
        assert asked_again.execute("select state from private.try_again('')").fetchone() == ("wrong",)
        asked_again.commit()
        assert get_in.result() == "signed_in"
    sessions = (
        "select count(*) from private.session s join app.staff_user u on u.id = s.staff_user_id where u.name = %s"
    )
    assert admin_db.execute(sessions, ("Sarah Nambi",)).fetchone() == (2,), "the new one, and the one of the fixture"


# Asking again.


def important(name: str | None, method: str = "POST", **more: object) -> object:
    """What an endpoint for something important answers. Only its POST is."""
    parts = {
        "access": Access.LENDER,
        "limit": Limit("test-important", per_address=1000, per_user=1000, per_lender=1000),
        "needs": by_method(get=Only.SIGNED_IN, post=Only.SIGNED_IN),
        "safe_twice": "it does nothing",
        "asks_again": frozenset({"post"}),
        "get": lambda *_: Response({}),
        "post": lambda *_: Response({}),
        **more,
    }
    headers = OWN if name is None else OWN | {"Cookie": f"{COOKIE}={token_of(name)}"}
    answer = type("Important", (ApiView,), parts).as_view()(RequestFactory().generic(method, "/x", headers=headers))
    return answer.status_code if answer.status_code == 200 else (answer.status_code, answer.data["code"])


def signed_in(name: str) -> Browser:
    browser = Browser()
    browser.cookies[COOKIE] = token_of(name)
    return browser


def confirm(browser: Browser, typed: str, path: str = "confirm") -> object:
    answer = browser.ask(path, typed=typed)
    return 204 if answer.status_code == 204 else (answer.status_code, answer.json()["code"])


@pytest.fixture
def a_while_ago(people: None, admin_db: Admin) -> None:
    admin_db.execute("update private.session set confirmed_at = now() - interval '10 minutes'")


ASKED = (403, "NOT_CONFIRMED")


def test_who_just_signed_in_is_not_asked() -> None:
    assert important("Brian Kato") == 200
    assert important(None) == (401, "NOT_SIGNED_IN")


def test_an_owner_types_the_password_again(a_while_ago: None, admin_db: Admin) -> None:
    browser = signed_in("Brian Kato")
    assert important("Brian Kato") == ASKED
    assert browser.ask("confirm/start").json() == {"how": "password"}
    assert confirm(browser, "not this 1") == WRONG_OWN
    assert important("Brian Kato") == ASKED
    assert confirm(browser, PASSWORD) == 204
    assert important("Brian Kato") == 200
    assert important("Ritah Nankya") == ASKED, "nobody else"
    assert admin_db.execute("select wrong from private.sign_in_try").fetchall() == [(1,)], "the wrong one is counted"


def test_someone_without_a_password_gets_a_code(
    a_while_ago: None, post: Company, admin_db: Admin, seen: list[object]
) -> None:
    browser = signed_in("Patience Atuhaire")
    assert confirm(browser, "123456") == OUT
    assert browser.ask("confirm/start").json() == {"how": "code"}
    assert browser.ask("confirm/start").json() == {"how": "code"}, "a second tap says the same"
    row = admin_db.execute("select id from private.login_challenge where purpose = 'confirm'").fetchone()
    assert row
    assert confirm(browser, code_of("confirm_code", row[0])) == WRONG, "nobody can know it before the email went out"
    work("codes")
    assert len(post.got) == 1, "and sends nothing"
    text = post.got[-1][1].text
    code = re.search(r"\b\d{3} ?\d{3}\b", text)
    assert code
    seen.clear()
    assert "#" not in text, "no link that proves something"
    right = code.group().replace(" ", "")
    assert post.got[-1][0] == "patience@example.com"
    assert confirm(browser, other(right)) == WRONG
    assert confirm(signed_in("Brian Kato"), right) == WRONG_OWN
    assert Browser().next("sign-in/code", code=right) == OUT, "it signs nobody in"
    assert confirm(browser, f" {right[:3]} {right[3:]} ") == 204
    assert seen
    assert right not in seen, "the database doesn't hear it"
    assert important("Patience Atuhaire") == 200
    assert confirm(browser, right) == OUT


def test_a_main_admin_uses_the_app_again(post: Company, admin_db: Admin) -> None:
    browser, secret, codes = with_app(post)
    forget_step(admin_db)
    admin_db.execute("update private.session set confirmed_at = now() - interval '10 minutes'")
    assert browser.ask("staff/confirm/start").json() == {"how": "app"}
    assert confirm(browser, PASSWORD, "staff/confirm") == WRONG_APP
    now = phone(secret)
    assert confirm(browser, now, "staff/confirm") == 204
    assert confirm(browser, now, "staff/confirm") == WRONG_APP
    assert confirm(browser, codes[0].upper(), "staff/confirm") == 204, "one that was written down, once"
    assert confirm(browser, codes[0], "staff/confirm") == WRONG_APP


def test_only_the_method_that_is_important_asks_again(a_while_ago: None) -> None:
    assert [important("Brian Kato", method) for method in ("GET", "HEAD", "POST")] == [200, 200, ASKED]
    gets = frozenset({"get"})
    assert [important("Brian Kato", method, asks_again=gets) for method in ("GET", "HEAD", "POST")] == [
        ASKED,
        ASKED,
        200,
    ]


def test_an_endpoint_with_transactions_of_its_own_can_not_forget_to_ask(a_while_ago: None) -> None:
    assert important("Brian Kato", own_transactions="it works for a while") == ASKED
    assert confirm(signed_in("Brian Kato"), PASSWORD) == 204
    assert important("Brian Kato", own_transactions="it works for a while") == 200


def test_the_ten_minutes_may_end_while_an_endpoint_works(admin_db: Admin) -> None:
    def works_for_a_while(view: ApiView, _: object) -> Response:
        with view.transaction():
            pass
        admin_db.execute("update private.session set confirmed_at = now() - interval '10 minutes'")
        with view.transaction():
            return Response({})

    more: dict[str, object] = {"own_transactions": "it works for a while", "post": works_for_a_while}
    assert [important("Brian Kato", **more) for _ in range(2)] == [200, ASKED]


def test_who_is_in_stays_in_when_the_old_session_can_not_be_ended(
    post: Company, admin_db: Admin, monkeypatch: pytest.MonkeyPatch, capfd: pytest.CaptureFixture[str]
) -> None:
    browser, secret, _ = with_app(post)
    forget_step(admin_db)
    browser.ask("staff/sign-in", email=SARAH, password=PASSWORD)
    monkeypatch.setattr(sign_in, "_END_OLD_SESSION", "select private.no_such_function(%s)")
    assert browser.next("staff/sign-in/app", code=phone(secret)) == "signed_in"
    assert browser.get("/v1/staff/me").status_code == 200
    out, err = capfd.readouterr()
    assert "old_session_not_ended" in out + err


def test_a_password_that_nobody_could_look_at_is_no_try(a_while_ago: None, monkeypatch: pytest.MonkeyPatch) -> None:
    browser = signed_in("Brian Kato")
    with monkeypatch.context() as busy:
        busy.setattr(passwords, "_ROOM_SECONDS", 0.01)
        busy.setattr(passwords, "_ROOM", BoundedSemaphore(1))
        with passwords._ROOM:
            assert [confirm(browser, PASSWORD) for _ in range(6)] == [(503, "UNAVAILABLE")] * 6
    assert confirm(browser, PASSWORD) == 204


def test_a_quarter_of_a_day_is_for_one_lender() -> None:
    limit = confirm_views.EMAILS
    assert ((limit.per_lender or 0) * 4, limit.seconds) == (MOST_A_DAY, 24 * 3600)


@pytest.mark.parametrize(("per_user", "per_lender"), [(2, 100), (100, 2)])
def test_one_person_and_one_lender_get_only_so_many_emails_for_it(
    per_user: int, per_lender: int, a_while_ago: None, admin_db: Admin, monkeypatch: pytest.MonkeyPatch
) -> None:
    limit = Limit("confirm_emails", per_address=1, per_user=per_user, per_lender=per_lender)
    monkeypatch.setattr(confirm_views, "EMAILS", limit)

    def start(name: str) -> object:
        admin_db.execute("delete from private.login_challenge")  # 45 seconds go by
        found = signed_in(name).ask("confirm/start").json()
        return found.get("how") or found["code"]

    assert [start("Brian Kato") for _ in range(3)] == ["password"] * 3, "which needs no email"
    assert [start("Patience Atuhaire") for _ in range(3)] == ["code", "code", "TOO_MANY_REQUESTS"]
    assert admin_db.execute("select count(*) from private.message").fetchone() == (2,), "the third sends nothing"


def test_who_is_signed_out_while_the_password_is_compared_confirms_nothing(
    a_while_ago: None, admin_db: Admin, monkeypatch: pytest.MonkeyPatch
) -> None:
    held = []

    def and_then_signed_out(typed: str, known: Any) -> Any:
        held.append(connection.connection)
        admin_db.execute("delete from private.session")
        return which(typed, known)

    monkeypatch.setattr(confirm_views, "which", and_then_signed_out)
    assert confirm(signed_in("Brian Kato"), PASSWORD) == (401, "NOT_SIGNED_IN")
    assert held == [None], "and nobody waited for a connection meanwhile"


def test_a_code_that_ends_while_it_is_compared_confirms_nothing(
    a_while_ago: None, post: Company, admin_db: Admin, monkeypatch: pytest.MonkeyPatch
) -> None:
    browser = signed_in("Patience Atuhaire")
    browser.ask("confirm/start")
    work("codes")
    monkeypatch.setattr(
        confirm_views, "is_code_of", lambda *_: bool(admin_db.execute("delete from private.login_challenge"))
    )
    assert confirm(browser, "123456") == OUT
    assert important("Patience Atuhaire") == ASKED


def test_five_wrong_ones_lock_asking_again_and_nothing_else(a_while_ago: None) -> None:
    browser = signed_in("Brian Kato")
    assert [confirm(browser, "not this 1") for _ in range(6)] == [WRONG_OWN] * 5 + [(429, "LOCKED")]
    refused = browser.ask("confirm", typed=PASSWORD)
    assert refused.status_code == 429
    assert 890 <= int(refused.headers["Retry-After"]) <= 900
    assert browser.next("confirm/start") == (429, "LOCKED")
    assert important("Brian Kato") == ASKED
    assert browser.get("/v1/me").status_code == 200
    assert Browser().next("sign-in", email="brian@example.com", password=PASSWORD) == "code"


def test_a_stranger_who_locks_the_address_does_not_stop_who_is_signed_in(
    a_while_ago: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(sign_in, "FOR_ONE", Limit("sign_in_for_one", per_address=1000))
    for _ in range(6):
        Browser().ask("sign-in", email="brian@example.com", password="not this 1")
    assert Browser().next("sign-in", email="brian@example.com", password=PASSWORD) == (429, "LOCKED")
    assert confirm(signed_in("Brian Kato"), PASSWORD) == 204


@pytest.mark.parametrize("path", ["confirm", "confirm/start", "staff/confirm", "staff/confirm/start"])
def test_only_who_is_signed_in_on_their_own_side_is_asked(path: str) -> None:
    body: dict[str, Any] = {} if path.endswith("start") else {"typed": "x"}
    out = (401, "NOT_SIGNED_IN")
    assert Browser().next(path, **body) == out
    assert signed_in("Brian Kato" if path.startswith("staff") else "Peace Akello").next(path, **body) == out


def test_only_an_endpoint_for_who_is_signed_in_can_ask_again() -> None:
    parts = {"access": Access.PUBLIC, "limit": Limit("x", per_address=1), "asks_again": frozenset({"post"})}
    with pytest.raises(TypeError, match="nobody is signed in"):
        type("Nobody", (ApiView,), parts)
    with pytest.raises(TypeError, match="a method that it doesn't have"):
        important("Brian Kato", asks_again=frozenset({"patch"}))

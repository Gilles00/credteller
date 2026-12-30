"""Getting in through the API, as an app does: what works, and above all what must not."""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from threading import BoundedSemaphore
from typing import Any

import psycopg
import pytest
from django.db import OperationalError, connection
from django.test import Client

from credteller.accounts import passwords, sign_in
from credteller.accounts.passwords import hash_of
from credteller.accounts.sign_in import BROWSER
from credteller.core import views
from credteller.core.limits import Limit
from credteller.core.sessions import COOKIE
from credteller.messages import send
from tests.conftest import NTINDA, token_of
from tests.test_messages import Company, work

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people", "_no_messages", "_no_leaks")]

Admin = psycopg.Connection[tuple[object, ...]]
OWN = {"Sec-Fetch-Site": "same-origin"}
PASSWORD = "blue kettle 7 hills"
NEW = "green ladder 8 rivers"
NOBODY = "nobody@example.com"
OUT = (410, "CODE_ENDED")


@pytest.fixture
def _no_messages(admin_db: Admin) -> Iterator[None]:
    def empty() -> None:
        admin_db.execute("truncate private.message, private.job_run, private.job_call, private.failed_work")
        admin_db.execute("truncate pgmq.q_codes, net.http_request_queue")

    empty()
    yield
    empty()


@pytest.fixture
def _no_leaks(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(passwords, "_is_leaked", lambda _: False)


@pytest.fixture
def post(settings: Any) -> Company:
    """The email company."""
    company = Company("mailjet")
    settings.EMAIL_CARRIERS = [company]
    return company


@pytest.fixture
def with_password(people: None, admin_db: Admin) -> None:
    for table, column in (("app.user", "user_id"), ("app.staff_user", "staff_user_id")):
        who = "is_owner" if table == "app.user" else "true"
        admin_db.execute(
            f"insert into private.password ({column}, hash) select id, %s from {table} where {who}",  # type: ignore[arg-type]
            (hash_of(PASSWORD),),
        )


class Browser(Client):
    """Keeps its cookies, and comes from an internet address of its own. As a page does, it gives a ticket back."""

    count = 0
    ticket: str | None = None

    def __init__(self) -> None:
        Browser.count += 1
        super().__init__(REMOTE_ADDR=f"198.51.100.{Browser.count % 250 + 1}")

    def ask(self, path: str, **body: object) -> Any:
        if self.ticket and path.endswith(("new-password", "sign-in/business", "sign-in/app", "app/new")):
            body = {"ticket": self.ticket, **body}
        answer = self.post(f"/v1/{path}", body, content_type="application/json", headers=OWN)
        if answer.status_code == 200:
            self.ticket = answer.json().get("ticket", self.ticket)
        return answer

    def next(self, path: str, **body: object) -> object:
        """What comes next, or the status and the code of the refusal."""
        answer = self.ask(path, **body)
        found = answer.json()
        return found["next"] if answer.status_code == 200 else (answer.status_code, found["code"])


def emailed(post: Company) -> tuple[str, str]:
    """The code and the proof of the link in the last email that went out."""
    assert work("codes")[0] == 200
    text = post.got[-1][1].text
    code, proof = re.search(r"\b\d{3} ?\d{3}\b", text), re.search(r"/sign-in/link#(\S+)", text)
    assert code
    assert proof
    return code.group().replace(" ", ""), proof.group(1)


def other(code: str) -> str:
    return str((int(code) + 1) % 1_000_000).zfill(6)


def later(admin_db: Admin, seconds: int) -> None:
    for column in ("created_at", "good_until"):
        admin_db.execute(
            f"update private.login_challenge set {column} = {column} - make_interval(secs => %s)",  # type: ignore[arg-type]
            (seconds,),
        )


def protection(cookie: Any) -> tuple[object, ...]:
    """Without the first two and the path a browser takes no cookie of this name, and with a domain neither."""
    return tuple(cookie[part] for part in ("secure", "httponly", "samesite", "path", "domain", "max-age"))


# Getting in.


def test_the_code_from_the_email_lets_someone_in_once(post: Company) -> None:
    browser = Browser()
    assert browser.next("sign-in", email="Patience@Example.com") == "code"
    code, _ = emailed(post)
    assert [to for to, _ in post.got] == ["patience@example.com"]
    before = browser.cookies[BROWSER].value
    answer = browser.ask("sign-in/code", code=code)
    assert (answer.status_code, answer.json()) == (200, {"next": "signed_in", "businesses": []})
    assert protection(answer.cookies[COOKIE]) == (True, True, "Lax", "/", "", 30 * 24 * 3600)
    assert answer.cookies[BROWSER].value == ""
    assert answer.headers["Cache-Control"] == "no-store"
    assert browser.get("/v1/me").json()["name"] == "Patience Atuhaire"
    browser.cookies[BROWSER] = before
    assert browser.next("sign-in/code", code=code) == OUT


def test_the_link_works_only_in_the_browser_that_asked_and_nobody_else_uses_it_up(post: Company) -> None:
    browser, scanner = Browser(), Browser()
    browser.ask("sign-in", email="patience@example.com")
    code, proof = emailed(post)
    assert scanner.next("sign-in/link", proof=proof) == OUT
    assert scanner.next("sign-in/code", code=code) == OUT
    scanner.ask("sign-in", email="patience@example.com")  # Also when it asked for one itself.
    emailed(post)
    assert scanner.next("sign-in/link", proof=proof) == OUT
    assert browser.next("sign-in/link", proof=proof) == "signed_in"
    assert browser.next("sign-in/link", proof=proof) == OUT


def test_an_owner_needs_the_password_and_the_code(post: Company, with_password: None) -> None:
    browser = Browser()
    assert browser.next("sign-in", email="brian@example.com", password=PASSWORD + "x") == (422, "WRONG_PASSWORD")
    assert BROWSER not in browser.cookies
    asked = browser.ask("sign-in", email="brian@example.com", password=PASSWORD)
    assert asked.json()["next"] == "code"
    assert protection(asked.cookies[BROWSER]) == (True, True, "Lax", "/", "", 1800)
    code, _ = emailed(post)
    assert browser.get("/v1/me").status_code == 401
    assert browser.next("sign-in/code", code=other(code)) == (422, "WRONG_CODE")
    assert browser.next("sign-in/code", code=code) == "signed_in"
    assert browser.get("/v1/me").json()["name"] == "Brian Kato"


@pytest.mark.usefixtures("has_app")
def test_a_main_admin_has_no_use_for_an_email(post: Company, with_password: None, admin_db: Admin) -> None:
    browser = Browser()
    assert browser.next("staff/sign-in", email="sarah@example.com", password=PASSWORD) == "app"
    assert admin_db.execute("select count(*) from private.message").fetchone() == (0,)
    assert browser.next("staff/sign-in/code", code="123456") == OUT
    assert browser.get("/v1/staff/me").status_code == 401


def test_staff_and_lenders_have_nothing_of_each_other(post: Company, with_password: None) -> None:
    browser = Browser()
    assert browser.next("sign-in", email="peace@example.com", password=PASSWORD) == (422, "WRONG_PASSWORD")
    assert browser.next("staff/sign-in", email="peace@example.com", password=PASSWORD) == "code"
    code, proof = emailed(post)
    assert browser.next("sign-in/code", code=code) == OUT
    assert browser.next("sign-in/link", proof=proof) == OUT
    assert browser.next("staff/sign-in/code", code=code) == "signed_in"
    assert browser.get("/v1/me").status_code == 401
    assert browser.get("/v1/staff/me").json()["name"] == "Peace Akello"


def test_someone_with_two_lenders_chooses(post: Company, admin_db: Admin) -> None:
    [(second,)] = admin_db.execute(
        "insert into app.user (company_id, role_id, status, name, email) select %s, id, 'active', 'Patience Atuhaire',"
        " 'patience@example.com' from app.role where name = 'Cashier' returning id::text",
        (NTINDA,),
    )
    browser = Browser()
    browser.ask("sign-in", email="patience@example.com")
    code, _ = emailed(post)
    assert browser.next("sign-in/business", id=second) == OUT
    answer = browser.ask("sign-in/code", code=code)
    assert answer.json()["next"] == "choose"
    assert [each["name"] for each in answer.json()["businesses"]] == ["Kato Quick Loans", "Ntinda Small Loans"]
    assert COOKIE not in browser.cookies
    [(stranger,)] = admin_db.execute("select id::text from app.user where name = 'Ritah Nankya'")
    assert browser.next("sign-in/business", id=stranger) == OUT
    # Whoever knows the id and uses this browser next doesn't have what the page got with the code.
    browser.ticket, ticket = None, browser.ticket
    assert browser.next("sign-in/business", id=second) == OUT
    assert browser.next("sign-in/business", id=second, ticket="x" * 64) == OUT
    assert browser.next("sign-in/business", id=second, ticket=ticket) == "signed_in"
    assert browser.get("/v1/me").status_code == 200
    assert browser.next("sign-in/business", id=second) == OUT


def test_the_session_that_the_browser_had_stops(post: Company, admin_db: Admin) -> None:
    browser = Browser()
    browser.cookies[COOKIE] = token_of("Ritah Nankya")
    browser.ask("sign-in", email="patience@example.com")
    assert browser.get("/v1/me").json()["name"] == "Ritah Nankya"
    assert browser.next("sign-in/code", code=emailed(post)[0]) == "signed_in"
    left = "select count(*) from private.session s join app.user u on u.id = s.user_id where u.name = 'Ritah Nankya'"
    assert admin_db.execute(left).fetchone() == (0,)


# Only for a while, and only the last one.


def test_an_older_code_stops_when_a_new_one_is_sent(post: Company, admin_db: Admin) -> None:
    browser = Browser()
    browser.ask("sign-in", email="patience@example.com")
    old, proof = emailed(post)
    again = browser.ask("sign-in", email="patience@example.com")
    assert (again.status_code, again.json()["code"]) == (429, "TOO_MANY_REQUESTS")
    assert 40 <= int(again.headers["Retry-After"]) <= 45
    later(admin_db, 46)
    assert browser.next("sign-in", email="patience@example.com") == "code"
    new, _ = emailed(post)
    if old != new:  # Once in a million times.
        assert browser.next("sign-in/code", code=old) == (422, "WRONG_CODE")
    assert browser.next("sign-in/link", proof=proof) == OUT
    assert browser.next("sign-in/code", code=new) == "signed_in"


@pytest.mark.parametrize("what", ["code", "proof"])
def test_after_fifteen_minutes_nothing_works(what: str, post: Company, admin_db: Admin) -> None:
    browser = Browser()
    browser.ask("sign-in", email="patience@example.com")
    code, proof = emailed(post)
    later(admin_db, 15 * 60)
    path, body = ("sign-in/code", {"code": code}) if what == "code" else ("sign-in/link", {"proof": proof})
    assert browser.next(path, **body) == OUT


def test_a_code_that_never_went_out_is_guessed_and_wrong(post: Company, admin_db: Admin) -> None:
    from credteller.messages.codes import code_of, token_of

    browser = Browser()
    browser.ask("sign-in", email="patience@example.com")
    [(challenge,)] = admin_db.execute("select id from private.login_challenge")
    assert browser.next("sign-in/code", code=code_of("sign_in_code", challenge)) == (422, "WRONG_CODE")  # type: ignore[arg-type]
    assert browser.next("sign-in/link", proof=token_of("sign_in_code", challenge)) == OUT  # type: ignore[arg-type]


# Nobody gets in by trying.


def many(times: int, ask: Callable[[], object]) -> Counter[object]:
    def one(_: int) -> object:
        try:
            return ask()
        finally:
            connection.close()

    with ThreadPoolExecutor(10) as pool:
        return Counter(pool.map(one, range(times)))


def test_of_fifty_wrong_codes_at_the_same_moment_five_are_looked_at(post: Company, admin_db: Admin) -> None:
    browser = Browser()
    browser.ask("sign-in", email="patience@example.com")
    code, proof = emailed(post)

    def wrong() -> object:
        same = Browser()  # From many computers, each with the cookie of this browser.
        same.cookies[BROWSER] = browser.cookies[BROWSER].value
        return same.next("sign-in/code", code=other(code))

    assert many(50, wrong) == {(422, "WRONG_CODE"): 5, (429, "LOCKED"): 45}
    assert admin_db.execute("select wrong from private.sign_in_try").fetchall() == [(50,)]
    refused = browser.ask("sign-in/code", code=code)
    assert (refused.status_code, refused.json()["code"]) == (429, "LOCKED")
    assert 890 <= int(refused.headers["Retry-After"]) <= 900
    assert browser.next("sign-in/link", proof=proof) == (429, "LOCKED")
    assert Browser().next("sign-in", email="patience@example.com") == (429, "LOCKED")


def test_of_fifty_wrong_passwords_at_the_same_moment_five_are_looked_at(
    with_password: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(sign_in, "FOR_ONE", Limit("sign_in_for_one", per_address=1000))
    looked: list[int] = []
    which = sign_in.which
    monkeypatch.setattr(sign_in, "which", lambda *args: looked.append(1) or which(*args))
    answers = many(50, lambda: Browser().next("sign-in", email="brian@example.com", password="not this 1"))
    assert answers == {(422, "WRONG_PASSWORD"): 5, (429, "LOCKED"): 45}
    assert len(looked) == 5
    assert Browser().next("sign-in", email="brian@example.com", password=PASSWORD) == (429, "LOCKED")


def test_one_address_can_be_asked_for_ten_times_an_hour_from_wherever(
    admin_db: Admin, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert [Browser().next("sign-in", email="patience@example.com") for _ in range(10)] == ["code"] * 10
    monkeypatch.setattr(sign_in, "execute", None)  # Before anything else is looked at.
    for path in ("sign-in", "forgot-password", "staff/sign-in"):
        assert Browser().next(path, email="PATIENCE@example.com") == (429, "TOO_MANY_REQUESTS")
    assert admin_db.execute("select count(*) from private.message").fetchone() == (10,)


@pytest.mark.parametrize(
    ("path", "most", "body"),
    [
        ("sign-in", 30, {"email": "nobody"}),
        ("forgot-password", 30, {"email": "nobody"}),
        ("sign-in/code", 60, {"code": "123456"}),
        ("sign-in/link", 60, {"proof": "x"}),
        ("sign-in/business", 60, {"id": "x"}),
        ("new-password", 20, {"password": "x"}),
        ("sign-in/forget", 60, {}),
    ],
)
@pytest.mark.parametrize("prefix", ["", "staff/"])
def test_one_internet_address_has_a_limit_a_minute(prefix: str, path: str, most: int, body: dict[str, object]) -> None:
    if prefix and path == "sign-in/business":
        return
    browser = Browser()
    answers = Counter(browser.ask(prefix + path, **body).status_code for _ in range(most + 1))
    assert answers[429] == 1
    assert Browser().ask(prefix + path, **body).status_code != 429


# Nobody hears who has an account.


@pytest.mark.usefixtures("post", "with_password")
@pytest.mark.parametrize(
    ("path", "body", "emails"),
    [
        ("sign-in", {}, ["patience@example.com", NOBODY, "brian@example.com", "sarah@example.com"]),
        ("sign-in", {"password": "not this 1"}, ["brian@example.com", NOBODY, "patience@example.com"]),
        ("staff/sign-in", {}, ["peace@example.com", NOBODY, "sarah@example.com", "brian@example.com"]),
        ("staff/sign-in", {"password": "not this 1"}, ["peace@example.com", NOBODY, "sarah@example.com"]),
        ("forgot-password", {}, ["brian@example.com", NOBODY, "patience@example.com"]),
        ("staff/forgot-password", {}, ["sarah@example.com", NOBODY, "brian@example.com"]),
    ],
)
def test_every_address_gets_the_same_answer_for_the_same_work(
    path: str, body: dict[str, str], emails: list[str], admin_db: Admin, monkeypatch: pytest.MonkeyPatch
) -> None:
    done: list[object] = []
    execute, encode, verify = sign_in.execute, passwords._HASHER.encode, passwords._HASHER.verify
    monkeypatch.setattr(sign_in, "execute", lambda *args: done.append(args[0]) or execute(*args))
    monkeypatch.setattr(passwords._HASHER, "encode", lambda *args: done.append("hash") or encode(*args))
    monkeypatch.setattr(passwords._HASHER, "verify", lambda *args: done.append("hash") or verify(*args))
    trail = """
        select (select count(*) from private.message), (select count(*) from pgmq.q_codes),
          (select count(*) from private.login_challenge), (select max(wrong) from private.sign_in_try)
    """

    def everything(email: str) -> object:
        done.clear()
        browser = Browser()
        answer = browser.ask(path, email=email, **body)
        headers = {name: value for name, value in answer.headers.items() if name.lower() != "x-request-id"}
        cookies = {name: (len(each.value), each["max-age"]) for name, each in answer.cookies.items()}
        left = admin_db.execute(trail).fetchall()
        # And what the alarm that anyone can open says once the worker came by, and what a wrong code gives.
        worker = work("codes")
        alarm = Browser().get("/v1/health/failed")
        code = browser.next(
            f"{path.removesuffix('sign-in').removesuffix('forgot-password')}sign-in/code", code="000000"
        )
        admin_db.execute("truncate private.message, private.login_challenge, private.sign_in_try")
        return (answer.status_code, answer.content, headers, cookies), tuple(done), left, worker, alarm.content, code

    hashes = admin_db.execute("select count(*) from private.password").fetchone()
    assert hashes == (5,), "two owners and three of the staff"
    first, *others = [everything(email) for email in emails]
    assert done.count("hash") == len(body)
    for email, found in zip(emails[1:], others, strict=True):
        assert found == first, email


def test_nothing_of_it_is_in_the_log(post: Company, with_password: None, capfd: pytest.CaptureFixture[str]) -> None:
    browser = Browser()
    browser.ask("sign-in", email="brian@example.com", password=PASSWORD)
    code, proof = emailed(post)
    browser.ask("sign-in/code", code=other(code))
    browser.ask("sign-in/link", proof=proof)
    browser.ask("forgot-password", email="brian@example.com")
    browser.ask("sign-in/code", code=emailed(post)[0])
    assert browser.next("new-password", password=NEW) == "signed_in"
    out, err = capfd.readouterr()
    assert "v1/sign-in/link" in out
    assert "v1/new-password" in out
    secrets = [
        PASSWORD,
        NEW,
        browser.ticket,
        code,
        other(code),
        proof,
        "brian",
        *(each.value for each in browser.cookies.values() if each.value),
    ]
    assert [secret for secret in secrets if secret in out + err] == []


# A new password.


def test_who_goes_back_after_the_code_leaves_nothing_for_the_next_one_at_that_browser(
    post: Company, with_password: None, admin_db: Admin
) -> None:
    browser = Browser()
    assert browser.next("forgot-password", email="brian@example.com") == "code"
    assert browser.next("sign-in/code", code=emailed(post)[0]) == "new_password"
    for _ in range(2):
        assert browser.ask("sign-in/forget").status_code == 204
        assert browser.next("new-password", password=NEW) == OUT
    assert Browser().next("sign-in", email="brian@example.com", password=PASSWORD) == "code"
    # Asking again works as ever, and nobody is signed out by it.
    assert browser.next("forgot-password", email="brian@example.com") == "code"
    assert browser.next("sign-in/code", code=emailed(post)[0]) == "new_password"
    assert browser.next("new-password", password=NEW) == "signed_in"
    assert browser.ask("sign-in/forget").status_code == 204
    assert browser.get("/v1/me").status_code == 200


@pytest.mark.parametrize("prefix", ["", "staff/"])
def test_a_new_password_needs_what_only_the_page_of_the_code_knows(
    prefix: str, post: Company, with_password: None, admin_db: Admin, settings: Any
) -> None:
    def right_code(browser: Browser) -> str:
        email = "peace@example.com" if prefix else "brian@example.com"
        admin_db.execute("truncate private.message, private.login_challenge")
        assert "ticket" not in browser.ask(f"{prefix}forgot-password", email=email).json()
        answer = browser.ask(f"{prefix}sign-in/code", code=emailed(post)[0]).json()
        assert answer["next"] == "new_password"
        return str(answer["ticket"])

    browser, other_one = Browser(), Browser()
    stranger, ticket = right_code(other_one), right_code(browser)
    assert ticket != stranger
    hashes = admin_db.execute("select count(*) from private.password").fetchone()
    # The page is gone, and someone else sits at that browser. Its cookie is still good.
    for given in (None, "", stranger, ticket[:-1], "\u0661" * 64, browser.cookies[BROWSER].value):
        browser.ticket = given
        body = {} if given is None else {"ticket": given}
        refused = browser.next(f"{prefix}new-password", password=NEW, **body)
        assert refused == ((422, "VALIDATION_FAILED") if given == "" else OUT), given
    assert admin_db.execute("select count(*) from private.password").fetchone() == hashes
    # It says nothing by itself either.
    assert Browser().next(f"{prefix}new-password", password=NEW, ticket=ticket) == OUT
    # The key may change in between.
    settings.SECRET_KEY_FALLBACKS, settings.SECRET_KEY = [settings.SECRET_KEY], "x" * 60
    assert browser.next(f"{prefix}new-password", password=NEW, ticket=ticket) == "signed_in"


def test_a_browser_forgets_the_code_also_when_the_database_is_away(monkeypatch: pytest.MonkeyPatch) -> None:
    def away(*_: object) -> None:
        raise OperationalError

    monkeypatch.setattr(views, "count_visitor", away)
    browser = Browser()
    browser.cookies[BROWSER] = "x" * 43
    assert browser.next("sign-in/code", code="123456") == (503, "UNAVAILABLE")
    answer = browser.ask("sign-in/forget")
    assert answer.status_code == 204
    gone = answer.cookies[BROWSER]
    assert (gone.value, gone["max-age"], gone["path"], gone["secure"], gone["samesite"]) == ("", 0, "/", True, "Lax")


def test_a_new_password_signs_out_everywhere_and_the_old_one_stops(
    post: Company, with_password: None, admin_db: Admin
) -> None:
    phone, browser = Browser(), Browser()
    phone.cookies[COOKIE] = token_of("Brian Kato")
    assert phone.get("/v1/me").status_code == 200
    assert browser.next("new-password", password=NEW) == OUT
    assert browser.next("forgot-password", email="brian@example.com") == "code"
    assert browser.next("new-password", password=NEW) == OUT, "before the code"
    assert browser.next("sign-in/code", code=emailed(post)[0]) == "new_password"
    assert browser.get("/v1/me").status_code == 401
    assert browser.next("new-password", password=NEW) == "signed_in"
    assert browser.next("new-password", password=PASSWORD) == OUT
    assert browser.get("/v1/me").json()["name"] == "Brian Kato"
    assert phone.get("/v1/me").status_code == 401
    assert Browser().next("sign-in", email="brian@example.com", password=PASSWORD) == (422, "WRONG_PASSWORD")
    assert Browser().next("sign-in", email="brian@example.com", password=NEW) == "code"
    hashes = admin_db.execute("select hash from private.password").fetchall()
    assert NEW not in str(hashes)


def test_a_new_password_that_is_no_good_can_be_tried_again(
    post: Company, with_password: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    browser = Browser()
    browser.ask("staff/forgot-password", email="peace@example.com")
    assert browser.next("staff/sign-in/link", proof=emailed(post)[1]) == "new_password"
    short = browser.ask("staff/new-password", password="eleven char")
    assert (short.status_code, short.json()["fields"]) == (
        422,
        {"password": ["At least 12 characters.", "At least one number."]},
    )
    assert browser.next("new-password", password=NEW) == OUT, "of the other kind"
    monkeypatch.setattr(passwords, "_is_leaked", lambda _: True)
    assert browser.next("staff/new-password", password=NEW) == (422, "LEAKED_PASSWORD")

    def away(_: str) -> bool:
        raise TimeoutError

    monkeypatch.setattr(passwords, "_is_leaked", away)
    assert browser.next("staff/new-password", password=NEW) == (503, "UNAVAILABLE")
    monkeypatch.setattr(passwords, "_is_leaked", lambda _: False)
    assert browser.next("staff/new-password", password=NEW) == "signed_in"


@pytest.mark.usefixtures("has_app")
def test_a_main_admin_with_a_new_password_still_needs_the_app(post: Company, with_password: None) -> None:
    browser = Browser()
    browser.ask("staff/forgot-password", email="sarah@example.com")
    assert browser.next("staff/sign-in/code", code=emailed(post)[0]) == "new_password"
    assert browser.next("staff/new-password", password=NEW) == "app"
    assert browser.get("/v1/staff/me").status_code == 401


# What isn't as it should be.


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("sign-in", {}),
        ("sign-in", {"email": "brian"}),
        ("sign-in", {"email": "brian@example.com,thief@example.com"}),
        ("sign-in", {"email": "brian@example.com\nthief@example.com"}),
        ("sign-in", {"email": "bri\u0430n@example.com"}),
        ("sign-in", {"email": "brian@example.com", "password": ""}),
        ("sign-in", {"email": "brian@example.com", "password": "x" * 201}),
        ("sign-in", {"email": "brian@example.com", "kind": "staff"}),
        ("sign-in/code", {"code": "12345"}),
        ("sign-in/code", {"code": "12345\u0661"}),
        ("sign-in/code", {"code": "123456\n"}),
        ("sign-in/link", {}),
        ("sign-in/business", {"id": "1"}),
        ("new-password", {"password": "x" * 201 + "1"}),
    ],
)
def test_what_does_not_fit_is_refused(path: str, body: dict[str, object], admin_db: Admin) -> None:
    assert Browser().next(path, **body) == (422, "VALIDATION_FAILED")
    assert admin_db.execute("select count(*) from private.sign_in_try").fetchone() == (0,)


@pytest.mark.parametrize(
    "path", ["sign-in", "sign-in/code", "sign-in/link", "sign-in/business", "sign-in/forget", "new-password"]
)
def test_another_site_can_not_sign_someone_in(path: str) -> None:
    for headers in ({"Sec-Fetch-Site": "cross-site"}, {"Origin": "https://example.com"}, {}):
        answer = Browser().post(f"/v1/{path}", {}, content_type="application/json", headers=headers)
        assert (answer.status_code, answer.json()["code"]) == (403, "NOT_ALLOWED")


def test_an_old_browser_signs_in_only_from_its_own_app(settings: Any) -> None:
    paths = ["sign-in", "sign-in/code", "sign-in/link", "sign-in/forget", "forgot-password", "new-password"]
    of_staff = [f"staff/{path}" for path in [*paths, "sign-in/app", "sign-in/app/new", "invitation", "join"]]
    for path in [*paths, "sign-in/business", *of_staff]:
        app = "console" if path.startswith("staff") else "lender"
        for other_app, origin in settings.APP_ORIGINS.items():
            answer = Browser().post(f"/v1/{path}", {}, content_type="application/json", headers={"Origin": origin})
            # Those two take nothing, and nothing waits here.
            empty = 410 if path.endswith("app/new") else 204 if path.endswith("forget") else 422
            assert answer.status_code == (empty if other_app == app else 403), path


# What a stranger could use up.


def test_nobody_holds_a_connection_while_a_password_is_looked_at(
    post: Company, with_password: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    held = []

    def looks(name: str, module: Any) -> None:
        real = getattr(module, name)
        monkeypatch.setattr(module, name, lambda *given: held.append((name, connection.connection)) or real(*given))

    looks("which", sign_in)
    looks("check_new", sign_in)
    looks("hash_of", sign_in)
    browser = Browser()
    browser.ask("sign-in", email="brian@example.com", password="not this 1")
    browser.ask("forgot-password", email="brian@example.com")
    browser.ask("sign-in/code", code=emailed(post)[0])
    assert browser.next("new-password", password=NEW) == "signed_in"
    assert held == [("which", None), ("check_new", None), ("hash_of", None)]


def test_nothing_slow_is_done_for_a_browser_that_may_not_set_a_password(
    post: Company, with_password: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(sign_in, "check_new", None)
    monkeypatch.setattr(sign_in, "hash_of", None)
    made_up, waiting, only_in = Browser(), Browser(), Browser()
    made_up.cookies[BROWSER] = "A" * 43
    assert made_up.next("new-password", password=NEW) == OUT
    waiting.ask("forgot-password", email="brian@example.com")
    assert waiting.next("new-password", password=NEW) == OUT
    only_in.ask("sign-in", email="patience@example.com")
    only_in.ask("sign-in/code", code=emailed(post)[0])
    assert only_in.next("new-password", password=NEW) == OUT


def test_a_right_password_is_no_wrong_try_when_the_rest_fails(
    with_password: None, admin_db: Admin, monkeypatch: pytest.MonkeyPatch
) -> None:
    wrong = "select coalesce(max(wrong), 0) from private.sign_in_try"
    admin_db.execute("select pgmq.send('codes', '{}') from generate_series(1, 500)")
    busy = [Browser().next("sign-in", email="brian@example.com", password=PASSWORD) for _ in range(6)]
    assert busy == [(503, "UNAVAILABLE")] * 6
    assert admin_db.execute(wrong).fetchone() == (0,)
    monkeypatch.setattr(passwords, "_ROOM_SECONDS", 0.01)
    monkeypatch.setattr(passwords, "_ROOM", BoundedSemaphore(1))
    with passwords._ROOM:
        for given in (PASSWORD, "not this 1"):
            answer = Browser().next("sign-in", email="brian@example.com", password=given)
            assert answer == (503, "UNAVAILABLE")
    assert admin_db.execute(wrong).fetchone() == (0,), "nobody looked at it"


def test_what_was_asked_for_an_address_does_not_show_who_got_in(post: Company, admin_db: Admin) -> None:
    asked = "select coalesce(sum(hits), 0) from private.rate_limit where name = 'sign_in_for_one'"
    browser = Browser()
    browser.ask("sign-in", email="patience@example.com")
    assert admin_db.execute(asked).fetchone() == (1,)
    assert browser.next("sign-in/code", code=emailed(post)[0]) == "signed_in"
    assert admin_db.execute(asked).fetchone() == (0,)


@pytest.mark.parametrize("path", ["sign-in", "forgot-password", "staff/sign-in", "staff/forgot-password"])
@pytest.mark.parametrize("email", ["patience@example.com", "brian@example.com", "peace@example.com", NOBODY])
def test_one_internet_address_asks_for_only_so_many_codes_whoever_has_them(
    path: str, email: str, with_password: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(sign_in, "CODES", Limit("sign_in_codes", per_address=3, seconds=24 * 3600))
    browser = Browser()
    for _ in range(2):
        assert browser.next(path, email=email) in {"code", (429, "TOO_MANY_REQUESTS")}
    for _ in range(2):
        assert browser.next("sign-in", email="brian@example.com", password="not this 1") == (422, "WRONG_PASSWORD")
    browser.cookies.clear()
    assert browser.next(path, email=email) == "code", "wrong passwords ask for no code"
    refused = browser.ask(path, email=email)
    assert (refused.status_code, refused.json()["code"]) == (429, "TOO_MANY_REQUESTS")
    assert 86300 < int(refused.headers["Retry-After"]) <= 86400
    assert Browser().next(path, email=email) == "code"
    browser.cookies.clear()
    assert browser.next("sign-in", email="brian@example.com", password=PASSWORD) == "code", "who has a password goes on"


@pytest.mark.usefixtures("with_password", "has_app")
def test_right_passwords_have_a_count_of_their_own(monkeypatch: pytest.MonkeyPatch) -> None:
    for limit in (sign_in.CODES, sign_in.CODES_WITH_PASSWORD):
        assert (limit.per_address * 4, limit.seconds) == (send.MOST_A_DAY, 24 * 3600), "a quarter of a day"
    monkeypatch.setattr(sign_in, "CODES_WITH_PASSWORD", Limit("sign_in_codes_with_password", per_address=1))
    browser = Browser()
    assert browser.next("sign-in", email="brian@example.com", password=PASSWORD) == "code"
    assert browser.next("staff/sign-in", email="peace@example.com", password=PASSWORD) == (429, "TOO_MANY_REQUESTS")
    assert browser.next("staff/sign-in", email="peace@example.com", password="not this 1") == (422, "WRONG_PASSWORD")
    assert browser.next("sign-in", email="patience@example.com") == "code"
    assert browser.next("staff/sign-in", email="sarah@example.com", password=PASSWORD) == "app", "without an email"


def test_a_full_internet_address_uses_up_nothing_of_an_email_address(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sign_in, "CODES", Limit("sign_in_codes", per_address=1, seconds=24 * 3600))
    browser = Browser()
    browser.ask("sign-in", email=NOBODY)
    for _ in range(12):
        assert browser.next("sign-in", email="patience@example.com") == (429, "TOO_MANY_REQUESTS")
    assert Browser().next("sign-in", email="patience@example.com") == "code"

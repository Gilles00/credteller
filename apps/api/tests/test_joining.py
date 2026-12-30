"""Joining through the API, as the console does it. Two at the same moment are in tests/test_invitations.py."""

from __future__ import annotations

import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import psycopg
import pytest
from django.db import connection

from credteller.accounts import invitations, passwords
from credteller.messages.codes import token_of as proof_of
from tests.test_messages import Company, work
from tests.test_sign_in import NEW, OUT, OWN, PASSWORD, Browser, _no_leaks, _no_messages, emailed, post
from tests.test_visitor import signed

__all__ = ["_no_leaks", "_no_messages", "post"]
pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people", "_no_messages", "_no_leaks", "_no_notices")]

Admin = psycopg.Connection[tuple[object, ...]]
ENDED = (410, "INVITATION_ENDED")
ISAAC = "isaac@example.com"
_INVITE = """
    select private.send_invitation('staff', u.id, jsonb_build_object('person', u.name, 'role', r.name))
    from app.staff_user u join app.staff_role r on r.id = u.role_id where u.email = %s
"""


@pytest.fixture
def _no_notices(admin_db: Admin) -> None:
    admin_db.execute("truncate pgmq.q_notices")


@pytest.fixture
def isaac(people: None, _no_messages: None, _no_notices: None, admin_db: Admin) -> None:
    """He is invited."""
    admin_db.execute(
        "insert into app.staff_user (role_id, name, email)"
        " select id, 'Isaac Mugisha', %s from app.staff_role where name = 'Support'",
        (ISAAC,),
    )
    admin_db.execute(_INVITE, (ISAAC,))


def link(post: Company) -> str:
    """The proof in the last invitation that went out."""
    assert work()[0] == 200
    to, email = post.got[-1]
    found = re.search(r"http://localhost:3002/join#(\S+)", email.text)
    assert found, to
    return found.group(1)


def says(answer: Any) -> tuple[int, object]:
    return answer.status_code, answer.json().get("code") if answer.content else None


def join(proof: str, password: str = PASSWORD) -> tuple[int, object]:
    return says(Browser().ask("staff/join", proof=proof, password=password))


def opened(proof: str) -> tuple[int, object]:
    return says(Browser().ask("staff/invitation", proof=proof))


def status(admin_db: Admin, email: str = ISAAC) -> object:
    [found] = admin_db.execute("select status from app.staff_user where email = %s", (email,)).fetchall()
    return found[0]


@pytest.mark.usefixtures("isaac")
def test_who_was_invited_chooses_a_password_and_then_signs_in(post: Company, admin_db: Admin) -> None:
    proof, browser = link(post), Browser()
    [(to, email)] = post.got
    assert to == ISAAC
    assert "Hello Isaac Mugisha, you were added to CredTeller's staff. Your role is Support." in email.text
    answer = browser.ask("staff/invitation", proof=proof)
    assert (answer.status_code, answer.json()) == (200, {"name": "Isaac Mugisha", "role": "Support"})
    assert answer.headers["Cache-Control"] == "no-store"
    assert status(admin_db) == "invited", "looking changes nothing"
    joined = browser.ask("staff/join", proof=proof, password=PASSWORD)
    assert (joined.status_code, dict(joined.cookies)) == (204, {}), "and the link signs nobody in"
    assert browser.get("/v1/staff/me").status_code == 401
    assert (opened(proof), join(proof, "another kettle 9")) == (ENDED, ENDED), "it works once"
    assert browser.next("staff/sign-in", email=ISAAC, password="another kettle 9") == (422, "WRONG_PASSWORD")
    assert browser.next("staff/sign-in", email=ISAAC, password=PASSWORD) == "code"
    assert browser.next("staff/sign-in/code", code=emailed(post)[0]) == "signed_in"
    assert browser.get("/v1/staff/me").json()["role"] == "Support"


@pytest.mark.usefixtures("isaac")
def test_the_record_has_the_address_that_the_app_signed(post: Company, admin_db: Admin) -> None:
    proof = link(post)
    signed_one = {"X-CredTeller-Visitor": signed("203.0.113.9")}
    for sent_from, headers, address in (
        ("198.51.100.7", signed_one, "203.0.113.9/32"),
        ("198.51.100.7", {}, "198.51.100.7/32"),
        ("198.51.100.7", {"X-CredTeller-Visitor": signed("2001:db8:1:2:aaaa::1")}, "2001:db8:1:2::/64"),
        ("", {}, None),  # Unknown: the line is written all the same.
    ):
        body = {"proof": proof, "password": PASSWORD}
        answer = Browser().post(
            "/v1/staff/join",
            body,
            content_type="application/json",
            headers={**OWN, **headers, "X-Forwarded-For": "192.0.2.66"},
            REMOTE_ADDR=sent_from,
        )
        assert answer.status_code == 204
        lines = admin_db.execute("select action, text(ip) from audit.entry order by at desc limit 1").fetchall()
        assert lines == [("staff_joined", address)]
        admin_db.execute("update app.staff_user set status = 'invited' where email = %s", (ISAAC,))
        admin_db.execute(_INVITE, (ISAAC,))
        proof = link(post)


@pytest.mark.usefixtures("isaac")
def test_a_new_one_stops_the_one_before(post: Company, admin_db: Admin) -> None:
    before = link(post)
    admin_db.execute(_INVITE, (ISAAC,))
    after = link(post)
    assert (opened(before), join(before)) == (ENDED, ENDED)
    assert (opened(after)[0], join(after)) == (200, (204, None))


@pytest.mark.usefixtures("isaac")
def test_nobody_joins_without_the_link(post: Company, admin_db: Admin) -> None:
    proof = link(post)
    [(invitation,)] = admin_db.execute("select id from private.user_invitation").fetchall()
    for wrong in (
        proof[:-4],
        proof[:22] + "A" * 42,
        str(invitation),
        proof_of("invitation", invitation),  # That of a lender's user.
        proof_of("staff_sign_in_code", invitation),
    ):
        assert (opened(wrong), join(wrong)) == (ENDED, ENDED), wrong
    assert Browser().next("staff/sign-in/link", proof=proof) == OUT, "nor does it sign anybody in"
    assert status(admin_db) == "invited"
    elsewhere = Browser().post(
        "/v1/staff/join",
        {"proof": proof, "password": PASSWORD},
        content_type="application/json",
        headers={**OWN, "Sec-Fetch-Site": "cross-site"},
    )
    assert says(elsewhere) == (403, "NOT_ALLOWED"), "from another website"


@pytest.mark.usefixtures("isaac")
def test_before_they_joined_there_is_no_other_way_in(post: Company, admin_db: Admin) -> None:
    link(post)
    emails = len(post.got)
    browser = Browser()
    assert browser.next("staff/forgot-password", email=ISAAC) == "code"
    assert browser.next("staff/sign-in", email=ISAAC) == "code"
    assert work("codes")[0] == 200
    assert (len(post.got), status(admin_db)) == (emails, "invited"), "no code goes out, and the answer doesn't say so"


@pytest.mark.usefixtures("isaac")
@pytest.mark.parametrize(
    "password", ["", "short 1", "elevenchar1", "only letters here", "123456789012", "x1" * 101], ids=len
)
def test_a_password_that_is_too_easy_uses_nothing_up(post: Company, admin_db: Admin, password: str) -> None:
    proof = link(post)
    answer = Browser().ask("staff/join", proof=proof, password=password)
    assert says(answer) == (422, "VALIDATION_FAILED")
    assert list(answer.json()["fields"]) == ["password"]
    assert status(admin_db) == "invited"
    assert join(proof) == (204, None)


@pytest.mark.usefixtures("isaac")
def test_nor_does_one_from_a_leak(post: Company, admin_db: Admin, monkeypatch: pytest.MonkeyPatch) -> None:
    proof = link(post)
    monkeypatch.setattr(passwords, "_is_leaked", lambda _: True)
    assert join(proof) == (422, "LEAKED_PASSWORD")

    def no_answer(_: str) -> bool:
        raise OSError

    monkeypatch.setattr(passwords, "_is_leaked", no_answer)
    assert join(proof) == (503, "UNAVAILABLE")
    assert status(admin_db) == "invited"


@pytest.mark.usefixtures("isaac")
def test_of_two_at_the_same_moment_one_joins(post: Company, admin_db: Admin) -> None:
    proof = link(post)
    with ThreadPoolExecutor(2) as pool:
        answers = list(pool.map(lambda password: join(proof, password), [PASSWORD, "another kettle 9"]))
    assert sorted(answers, key=str) == [(204, None), ENDED]
    assert admin_db.execute("select count(*) from private.password").fetchone() == (1,)


@pytest.mark.usefixtures("isaac")
def test_who_was_invited_gets_their_account_back_from_someone_else_with_the_link(post: Company) -> None:
    proof, browser = link(post), Browser()
    assert join(proof, "another kettle 9") == (204, None)
    assert Browser().next("staff/sign-in", email=ISAAC, password="another kettle 9") == "code", "which goes to Isaac"
    assert opened(proof) == ENDED
    assert browser.next("staff/forgot-password", email=ISAAC) == "code"
    assert browser.next("staff/sign-in/code", code=emailed(post)[0]) == "new_password"
    assert browser.next("staff/new-password", password=NEW) == "signed_in"
    assert Browser().next("staff/sign-in", email=ISAAC, password="another kettle 9") == (422, "WRONG_PASSWORD")


# What a stranger could use up.


@pytest.mark.usefixtures("isaac")
def test_nobody_holds_a_connection_while_the_password_is_looked_at(
    post: Company, monkeypatch: pytest.MonkeyPatch
) -> None:
    held, proof = [], link(post)

    def looks(name: str) -> None:
        real = getattr(invitations, name)
        monkeypatch.setattr(
            invitations, name, lambda *given: held.append((name, connection.connection)) or real(*given)
        )

    looks("check_new")
    looks("hash_of")
    assert join(proof) == (204, None)
    assert held == [("check_new", None), ("hash_of", None)]


@pytest.mark.usefixtures("isaac")
def test_nothing_slow_is_done_for_a_link_that_has_ended(post: Company, monkeypatch: pytest.MonkeyPatch) -> None:
    proof = link(post)
    assert join(proof) == (204, None)
    monkeypatch.setattr(invitations, "check_new", None)
    monkeypatch.setattr(invitations, "hash_of", None)
    assert (join(proof), join("made up")) == (ENDED, ENDED)


@pytest.mark.parametrize(("path", "most"), [("staff/invitation", 60), ("staff/join", 20)])
def test_one_internet_address_has_a_limit_a_minute_and_sends_little(path: str, most: int) -> None:
    browser, body = Browser(), {"proof": "x"} if path.endswith("invitation") else {"proof": "x", "password": "x"}
    assert Browser().ask(path, **{**body, "proof": "x" * 2048}).status_code == 413
    answers = Counter(browser.ask(path, **body).status_code for _ in range(most + 1))
    assert answers == {410: most, 429: 1}
    assert Browser().ask(path, **body).status_code == 410

"""Who is signed in, and what opens for them. Everything goes through a request, as an app sends it."""

from __future__ import annotations

import json
import re
import time
from collections.abc import Callable, Mapping
from concurrent.futures import Future, ThreadPoolExecutor
from typing import Any

import psycopg
import pytest
from django.conf import settings
from django.db import connection
from django.http.response import HttpResponseBase
from django.test import Client, RequestFactory
from rest_framework.response import Response

from credteller.core import views
from credteller.core.access import Feature, Need, Only, Right, StaffFeature, by_method, change, see
from credteller.core.limits import Limit
from credteller.core.sessions import COOKIE, token_hash
from credteller.core.views import Access, ApiView
from tests.conftest import ADMIN_URL, KATO, SIGNED_IN, token_of
from tests.test_static_rules import endpoints, get_resolver

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("people")]

Admin = psycopg.Connection[tuple[object, ...]]
OWN = {"Sec-Fetch-Site": "same-origin"}


def as_(name: str | None) -> Client:
    client = Client()
    if name is not None:
        client.cookies[COOKIE] = token_of(name)
    return client


def sign_out(name: str, path: str = "/v1/sign-out", headers: Mapping[str, str] = OWN) -> Any:
    return as_(name).generic("POST", path, headers=headers)  # Without a body. Django's own post() sends an empty form.


def opens(name: str | None, need: Need, access: Access = Access.LENDER, method: str = "GET") -> int:
    """What a made-up endpoint with this need answers."""
    parts = {
        "access": access,
        "limit": Limit("test-opens", per_address=1000, per_user=1000, per_lender=1000),
        "needs": by_method(get=need, post=need),
        "safe_twice": "it does nothing",
        "get": lambda *_: Response({}),
        "post": lambda *_: Response({}),
    }
    signed_in = {} if name is None else {"Cookie": f"{COOKIE}={token_of(name)}"}
    request = RequestFactory().generic(method, "/x", headers=OWN | signed_in)
    return type("Opened", (ApiView,), parts).as_view()(request).status_code


def me(name: str, path: str = "/v1/me") -> Any:
    response = as_(name).get(path)
    assert response.status_code == 200, response.content
    return response.json()


# Who is it?


def test_an_owner_sees_their_business_and_has_everything() -> None:
    answer = me("Brian Kato")
    assert answer.pop("id") == me("Brian Kato")["id"] != me("Patience Atuhaire")["id"]
    branches = answer.pop("branches")
    assert [branch["name"] for branch in branches] == ["Ishaka", "Mbarara"]
    assert answer.pop("access") == {feature: "see" if feature == "reports" else "change" for feature in Feature}
    assert answer == {
        "name": "Brian Kato",
        "role": "Owner",
        "is_owner": True,
        "owner": "Brian Kato",
        "business": "Kato Quick Loans",
    }


def test_another_user_has_the_levels_of_their_role_and_their_own_branch() -> None:
    answer = me("Patience Atuhaire")
    assert [branch["name"] for branch in answer["branches"]] == ["Mbarara"]
    assert (answer["role"], answer["is_owner"], answer["owner"]) == ("Cashier", False, "Brian Kato")
    levels = {feature: level for feature, level in answer["access"].items() if level != "no"}
    assert levels == {"collections": "change", "borrowers": "see", "loans": "see"}
    assert set(answer["access"]) == set(Feature)


def test_another_lender_gets_only_their_own() -> None:
    answer = me("Ritah Nankya")
    assert answer["business"] == "Ntinda Small Loans"
    assert [branch["name"] for branch in answer["branches"]] == ["Kampala"]


def test_staff() -> None:
    admin = me("Sarah Nambi", "/v1/staff/me")
    assert (admin["role"], admin["is_main_admin"]) == ("Main admin", True)
    assert admin["id"] == me("Sarah Nambi", "/v1/staff/me")["id"] != me("Peace Akello", "/v1/staff/me")["id"]
    assert admin["rights"] == ["see_full_nin", "suspend_lender", "turn_network_off"]
    assert set(admin["access"]) == set(StaffFeature)
    finance = me("Peace Akello", "/v1/staff/me")
    assert (finance["role"], finance["is_main_admin"], finance["main_admin"]) == (
        "Finance officer",
        False,
        "Sarah Nambi",
    )
    assert (finance["access"]["payments"], finance["access"]["disputes"], finance["rights"]) == ("change", "no", [])
    rep = me("Esther Nakimuli", "/v1/staff/me")
    assert (set(rep["access"].values()), rep["rights"]) == ({"no"}, ["work_as_sales_rep"])


def test_the_answer_has_what_the_contract_says() -> None:
    import yaml

    from tests.test_contract import CONTRACT

    schemas = yaml.safe_load(CONTRACT.read_text())["components"]["schemas"]
    for name, path, schema, access in (
        ("Patience Atuhaire", "/v1/me", "Me", "LenderAccess"),
        ("Peace Akello", "/v1/staff/me", "StaffMe", "StaffAccess"),
    ):
        answer = me(name, path)
        assert set(answer) == set(schemas[schema]["required"]) == set(schemas[schema]["properties"])
        assert set(answer["access"]) == set(schemas[access]["required"]) == set(schemas[access]["properties"])
    assert schemas["StaffRight"]["enum"] == list(Right)


# Nobody.


def test_signed_out_every_address_is_closed() -> None:
    """Also the ones that come later: the list is the API's own."""
    tried = 0
    for route, view in endpoints(get_resolver()):
        for method in getattr(view, "needs", {}):
            for client in (as_(None), as_("someone who never was")):
                path = "/" + re.sub(r"<uuid:\w+>", str(KATO), route)
                response = client.generic(method.upper(), path, headers=OWN)
                assert (response.status_code, response.json()["code"]) == (401, "NOT_SIGNED_IN"), route
                tried += 1
    assert tried >= 8


@pytest.mark.parametrize("token", ["", "x", "é" * 43, "x" * 44, "x" * 5000, "' or true --".ljust(43, "x")])
def test_something_that_is_no_token_asks_the_database_nothing(token: str, monkeypatch: pytest.MonkeyPatch) -> None:
    from credteller.core import sessions

    monkeypatch.setattr(sessions, "execute", None)
    request = RequestFactory().get("/v1/me", headers={"Cookie": f"{COOKIE}={token}"})
    assert sessions.who_is_it(request, sessions.Role.LENDER) is None


ODD = ["\u2000", "\u00a0", "\u0085", "\u3000", "\x1f", "\x0b", "x", "__host-ct=x; X"]


@pytest.mark.parametrize("odd", ODD)
@pytest.mark.parametrize("as_the_server_reads_it", [True, False])
def test_a_cookie_that_only_looks_like_ours_is_not_ours(odd: str, as_the_server_reads_it: bool) -> None:
    """A browser lets another site of our domain set one with such a name: to its eyes it has no `__Host-`."""
    if as_the_server_reads_it:
        odd = odd.encode().decode("latin-1")
    ours, theirs = f"{COOKIE}={token_of('Brian Kato')}", f"{odd}{COOKIE}={token_of('Ritah Nankya')}"
    for cookies in (f"{ours}; {theirs}", f"{theirs}; {ours}", f"{ours};{theirs}", f"a=b; {ours}; {theirs}; c"):
        answer = Client().get("/v1/me", headers={"Cookie": cookies})
        assert (answer.status_code, answer.json().get("name")) == (200, "Brian Kato"), cookies
    assert Client().get("/v1/me", headers={"Cookie": theirs}).status_code == 401


def test_two_cookies_of_our_name_are_nobodys() -> None:
    brian, ritah = (f"{COOKIE}={token_of(name)}" for name in ("Brian Kato", "Ritah Nankya"))
    for cookies in (f"{brian}; {ritah}", f"{brian}; {COOKIE}=x", f"{COOKIE}; {brian}", f"{brian}; {brian}"):
        assert Client().get("/v1/me", headers={"Cookie": cookies}).status_code == 401, cookies


def test_a_lenders_token_opens_nothing_of_staff_nor_the_other_way_round() -> None:
    assert as_("Brian Kato").get("/v1/staff/me").status_code == 401
    assert as_("Sarah Nambi").get("/v1/me").status_code == 401
    assert sign_out("Sarah Nambi").status_code == 401
    assert as_("Sarah Nambi").get("/v1/staff/me").status_code == 200


@pytest.mark.parametrize("status", ["off", "paused", "invited"])
def test_someone_who_is_turned_off_is_out_on_the_next_request(status: str, admin_db: Admin) -> None:
    client = as_("Patience Atuhaire")
    assert client.get("/v1/me").status_code == 200
    admin_db.execute("update app.user set status = %s where name = 'Patience Atuhaire'", (status,))
    assert client.get("/v1/me").status_code == 401
    admin_db.execute("update app.user set status = 'active' where name = 'Patience Atuhaire'")
    assert client.get("/v1/me").status_code == 401


@pytest.mark.parametrize(
    ("name", "path", "unused", "age", "status"),
    [
        ("Brian Kato", "/v1/me", "11 hours 59 minutes", "1 day", 200),
        ("Brian Kato", "/v1/me", "12 hours", "1 day", 401),
        ("Brian Kato", "/v1/me", "0 minutes", "30 days", 401),
        ("Sarah Nambi", "/v1/staff/me", "29 minutes", "1 day", 200),
        ("Sarah Nambi", "/v1/staff/me", "30 minutes", "1 day", 401),
        ("Sarah Nambi", "/v1/staff/me", "0 minutes", "30 days", 401),
    ],
)
def test_a_session_ends_by_itself(  # noqa: PLR0917 - one line of the table above
    name: str, path: str, unused: str, age: str, status: int, admin_db: Admin
) -> None:
    admin_db.execute(
        "update private.session set last_used_at = now() - %s::interval, created_at = now() - %s::interval",
        (unused, age),
    )
    assert as_(name).get(path).status_code == status


# What opens.


@pytest.mark.parametrize(
    ("name", "need", "status"),
    [
        ("Patience Atuhaire", see(Feature.LOANS), 200),
        ("Patience Atuhaire", change(Feature.LOANS), 403),
        ("Patience Atuhaire", change(Feature.COLLECTIONS), 200),
        ("Patience Atuhaire", see(Feature.APPROVE), 403),
        ("Patience Atuhaire", Only.IN_CHARGE, 403),
        ("Patience Atuhaire", Only.SIGNED_IN, 200),
        ("Brian Kato", Only.IN_CHARGE, 200),
        ("Brian Kato", change(Feature.LOAN_SETTINGS), 200),
        (None, Only.SIGNED_IN, 401),
    ],
)
@pytest.mark.parametrize("method", ["GET", "HEAD", "POST"])
def test_a_role_opens_what_it_says(name: str | None, need: Need, status: int, method: str) -> None:
    assert opens(name, need, method=method) == status


@pytest.mark.parametrize(
    ("name", "need", "status"),
    [
        ("Peace Akello", change(StaffFeature.PAYMENTS), 200),
        ("Peace Akello", change(StaffFeature.LENDERS), 403),
        ("Peace Akello", Right.SEE_FULL_NIN, 403),
        ("Peace Akello", Only.IN_CHARGE, 403),
        ("Sarah Nambi", Right.SEE_FULL_NIN, 200),
        ("Sarah Nambi", Right.WORK_AS_SALES_REP, 403),
        ("Sarah Nambi", Only.IN_CHARGE, 200),
        ("Esther Nakimuli", Right.WORK_AS_SALES_REP, 200),
        ("Esther Nakimuli", see(StaffFeature.LENDERS), 403),
        ("Brian Kato", Only.SIGNED_IN, 401),
    ],
)
def test_the_same_for_staff(name: str, need: Need, status: int) -> None:
    assert opens(name, need, Access.STAFF) == status


def test_a_role_that_changes_works_on_the_next_request(admin_db: Admin) -> None:
    assert opens("Patience Atuhaire", change(Feature.CHECKS)) == 403
    checker = "update app.user set role_id = (select id from app.role where name = 'Checker') where name = %s"
    admin_db.execute(checker, ("Patience Atuhaire",))
    assert opens("Patience Atuhaire", change(Feature.CHECKS)) == 200
    assert opens("Patience Atuhaire", see(Feature.LOANS)) == 403


def test_a_refused_request_counts_for_the_person(admin_db: Admin) -> None:
    assert opens("Patience Atuhaire", change(Feature.LOANS)) == 403
    counted = "select counted_by from private.rate_limit where name = 'test-opens' order by 1"
    assert admin_db.execute(counted).fetchall() == [("address",), ("lender",), ("user",)]


def test_a_borrowers_endpoint_stays_closed_until_they_have_accounts() -> None:
    assert opens("Brian Kato", Only.SIGNED_IN, Access.BORROWER) == 403


def test_asking_what_an_address_can_do_gets_no_answer() -> None:
    assert as_("Brian Kato").options("/v1/me").status_code == 405


# Where it comes from.

LENDER_APP = settings.APP_ORIGINS["lender"]


@pytest.mark.parametrize(
    ("headers", "status"),
    [
        ({"Sec-Fetch-Site": "same-origin"}, 204),
        ({"Sec-Fetch-Site": "same-origin", "Origin": LENDER_APP}, 204),
        ({"Origin": LENDER_APP}, 204),
        ({}, 403),
        ({"Sec-Fetch-Site": "cross-site"}, 403),
        ({"Sec-Fetch-Site": "same-site"}, 403),
        ({"Sec-Fetch-Site": "none"}, 403),
        ({"Sec-Fetch-Site": ""}, 403),
        ({"Sec-Fetch-Site": "cross-site", "Origin": LENDER_APP}, 403),
        ({"Sec-Fetch-Site": "same-origin", "Origin": settings.APP_ORIGINS["console"]}, 403),
        ({"Sec-Fetch-Site": "same-origin", "Origin": "https://a-preview.example"}, 204),
        ({"Sec-Fetch-Site": "cross-site", "Origin": "https://a-preview.example"}, 403),
        ({"Origin": "https://evil.example"}, 403),
        ({"Origin": "null"}, 403),
        ({"Origin": ""}, 403),
        ({"Origin": settings.APP_ORIGINS["console"]}, 403),
        ({"Origin": LENDER_APP + ".evil.example"}, 403),
        ({"Referer": LENDER_APP}, 403),
    ],
)
def test_a_change_comes_only_from_our_own_app(headers: Mapping[str, str], status: int, admin_db: Admin) -> None:
    response = sign_out("Brian Kato", headers=headers)
    assert response.status_code == status
    if status == 403:
        assert response.json()["code"] == "NOT_ALLOWED"
        assert as_("Brian Kato").get("/v1/me").status_code == 200


@pytest.mark.parametrize("newer", [True, False])
@pytest.mark.parametrize(("app", "status"), [("console", 204), ("lender", 403), ("web", 403)])
def test_staff_change_things_only_from_the_console(app: str, status: int, newer: bool) -> None:
    """An old browser says only which app it is on, without Sec-Fetch-Site."""
    headers = {"Origin": settings.APP_ORIGINS[app]} | ({"Sec-Fetch-Site": "same-origin"} if newer else {})
    assert sign_out("Peace Akello", "/v1/staff/sign-out", headers).status_code == status


def test_that_is_looked_at_before_anything_else(admin_db: Admin) -> None:
    before = admin_db.execute("select last_used_at from private.session order by id").fetchall()
    admin_db.execute("update private.session set last_used_at = last_used_at - interval '5 minutes'")
    assert sign_out("Brian Kato", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert admin_db.execute("select count(*) from private.rate_limit").fetchall() == [(0,)]
    after = admin_db.execute("select last_used_at + interval '5 minutes' from private.session order by id").fetchall()
    assert after == before


@pytest.mark.parametrize("content_type", ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data", ""])
def test_a_form_of_another_site_is_no_json(content_type: str) -> None:
    response = as_("Brian Kato").generic("POST", "/v1/sign-out", '{"a": 1}', content_type=content_type, headers=OWN)
    assert (response.status_code, response.json()["code"]) == (400, "BAD_REQUEST")
    assert as_("Brian Kato").get("/v1/me").status_code == 200


# Signing out.


def cookie(response: HttpResponseBase) -> dict[str, Any]:
    morsel = response.cookies[COOKIE]
    return {"value": morsel.value} | {
        name: morsel[name] for name in ("max-age", "path", "secure", "samesite", "domain")
    }


@pytest.mark.parametrize(
    ("name", "path"), [("Patience Atuhaire", "/v1/sign-out"), ("Peace Akello", "/v1/staff/sign-out")]
)
def test_signing_out_ends_this_session_and_no_other(name: str, path: str, admin_db: Admin) -> None:
    response = sign_out(name, path)
    assert (response.status_code, response.content) == (204, b"")
    # A browser only believes this for a `__Host-` cookie when all of it is right.
    assert cookie(response) == {"value": "", "max-age": 0, "path": "/", "secure": True, "samesite": "Lax", "domain": ""}
    # With the same token as before, as someone who had copied it.
    assert sign_out(name, path).status_code == 401
    assert admin_db.execute("select count(*) from private.session").fetchall() == [(5,)]


def test_signing_out_six_times_at_the_same_moment() -> None:
    def send(_: int) -> int:
        try:
            status: int = sign_out("Brian Kato").status_code
            return status
        finally:
            connection.close()

    with ThreadPoolExecutor(6) as pool:
        answers = list(pool.map(send, range(6)))
    assert 204 in answers
    assert set(answers) <= {204, 401}


# At the same moment.

TURN = "update app.user set status = %s where name = 'Patience Atuhaire'"
SIGN_OUT = "delete from private.session where user_id = (select id from app.user where name = 'Patience Atuhaire')"


def working(work: Callable[[], None]) -> type[ApiView]:
    """An endpoint of which the work takes long enough for something else to happen."""

    def post(*_: object) -> Response:
        work()
        return Response({})

    parts = {
        "access": Access.LENDER,
        "limit": Limit("test-working", per_address=1000, per_user=1000, per_lender=1000),
        "needs": by_method(post=change(Feature.COLLECTIONS)),
        "safe_twice": "it does nothing",
        "post": post,
    }
    return type("Working", (ApiView,), parts)


@pytest.mark.parametrize(("ends", "values"), [(TURN, ("off",)), (TURN, ("paused",)), (SIGN_OUT, ())])
def test_work_does_not_start_for_someone_who_just_went_out(
    ends: str, values: tuple[str, ...], admin_db: Admin, monkeypatch: pytest.MonkeyPatch
) -> None:
    """After the server saw who it is, and before the work."""
    count = views.count_person

    def and_then_they_go_out(*args: Any) -> None:
        count(*args)
        admin_db.execute(ends, values)

    monkeypatch.setattr(views, "count_person", and_then_they_go_out)
    done: list[str] = []
    headers = OWN | {"Cookie": f"{COOKIE}={token_of('Patience Atuhaire')}"}
    answer = working(lambda: done.append("work")).as_view()(RequestFactory().generic("POST", "/x", headers=headers))
    assert (answer.status_code, done) == (401, [])


def test_an_app_that_asks_who_it_is_at_that_moment_hears_nobody(
    admin_db: Admin, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(views, "count_person", lambda *_: admin_db.execute(TURN, ("off",)))
    assert as_("Patience Atuhaire").get("/v1/me").status_code == 401


def test_turning_off_waits_for_work_that_started(admin_db: Admin) -> None:
    waited: list[str] = []

    def at_once(statement: str, values: tuple[str, ...] = ()) -> None:
        with admin_db.transaction():
            admin_db.execute("set local lock_timeout = '100ms'")
            admin_db.execute(statement, values)

    def work() -> None:
        for ends, values in ((TURN, ("off",)), (SIGN_OUT, ())):
            with pytest.raises(psycopg.errors.LockNotAvailable):
                at_once(ends, values)
            waited.append(ends)
        # Another request of the same person doesn't wait: also not to write down that the session was used.
        at_once("update private.session set last_used_at = now()")

    headers = OWN | {"Cookie": f"{COOKIE}={token_of('Patience Atuhaire')}"}
    answer = working(work).as_view()(RequestFactory().generic("POST", "/x", headers=headers))
    assert (answer.status_code, len(waited)) == (200, 2)
    admin_db.execute(TURN, ("off",))
    assert as_("Patience Atuhaire").get("/v1/me").status_code == 401


def go_out() -> None:
    """Signing out, on a connection of its own: the API has only two here."""
    with psycopg.connect(ADMIN_URL) as phone:
        phone.execute(
            "select set_config('ct.actor_id', user_id::text, true), set_config('ct.session_id', id::text, true)"
            " from private.session where token_hash = %s",
            (token_hash(token_of("Patience Atuhaire")),),
        )
        phone.execute("select private.end_session()")


def turn_off() -> None:
    with psycopg.connect(ADMIN_URL, autocommit=True) as owner:
        owner.execute(TURN, ("off",))


@pytest.mark.parametrize("ends", [turn_off, go_out])
def test_a_later_request_does_not_pass_a_sign_out_that_waits(ends: Callable[[], Any], admin_db: Admin) -> None:
    """Or someone could stay signed in by always having the next request on its way."""

    def and_let_go(ask: Callable[[], Any]) -> Any:
        try:
            return ask()
        finally:
            connection.close()

    def until_waiting(how_many: int, unless: Future[Any]) -> None:
        until = time.monotonic() + 4
        while admin_db.execute("select count(*) >= %s from pg_locks where not granted", (how_many,)).fetchall() == [
            (False,)
        ]:
            assert not unless.done(), f"it didn't wait: {unless.exception() or unless.result()}"
            assert time.monotonic() < until
            time.sleep(0.01)

    later: list[Future[Any]] = []

    def work() -> None:
        ending = pool.submit(and_let_go, ends)
        until_waiting(1, unless=ending)
        later.append(pool.submit(and_let_go, lambda: as_("Patience Atuhaire").get("/v1/me").status_code))
        until_waiting(2, unless=later[0])

    headers = OWN | {"Cookie": f"{COOKIE}={token_of('Patience Atuhaire')}"}
    with ThreadPoolExecutor(2) as pool:
        first = working(work).as_view()(RequestFactory().generic("POST", "/x", headers=headers))
        assert (first.status_code, later[0].result()) == (200, 401)


def test_who_is_turned_off_while_the_server_looks_is_nobody(admin_db: Admin) -> None:
    admin_db.execute("update private.session set last_used_at = now() - interval '5 minutes'")

    def ask() -> int:
        try:
            status: int = as_("Patience Atuhaire").get("/v1/me").status_code
            return status
        finally:
            connection.close()

    with ThreadPoolExecutor(1) as pool:
        with admin_db.transaction():
            admin_db.execute(TURN, ("off",))
            answer = pool.submit(ask)
            until = time.monotonic() + 4
            while admin_db.execute("select count(*) from pg_locks where not granted").fetchall() == [(0,)]:
                assert time.monotonic() < until, "the request didn't wait"
                time.sleep(0.01)
        assert answer.result() == 401


def test_a_session_that_was_being_made_does_not_come_back(admin_db: Admin) -> None:
    with psycopg.connect(ADMIN_URL) as late:
        late.execute(SIGNED_IN, (token_hash(token_of("late")), "Patience Atuhaire", ""))
        admin_db.execute(TURN, ("off",))  # It can't see the one that isn't there yet.
    assert as_("late").get("/v1/me").status_code == 401
    admin_db.execute(TURN, ("active",))
    assert as_("late").get("/v1/me").status_code == 401


def test_no_answer_and_no_line_in_the_log_has_the_token(capfd: pytest.CaptureFixture[str]) -> None:
    client = as_("Brian Kato")
    answers = [client.get("/v1/me"), client.get("/v1/staff/me"), sign_out("Brian Kato")]
    out, err = capfd.readouterr()
    assert json.loads(out.splitlines()[-1])["route"] == "v1/sign-out"
    for text in (out, err, *(answer.content.decode() + str(answer.headers) for answer in answers)):
        assert token_of("Brian Kato") not in text

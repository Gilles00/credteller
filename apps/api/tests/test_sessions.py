"""Who is signed in, and what opens for them. Everything goes through a request, as an app sends it."""

from __future__ import annotations

import json
from collections.abc import Mapping
from typing import Any

import psycopg
import pytest
from django.conf import settings
from django.http.response import HttpResponseBase
from django.test import Client, RequestFactory
from rest_framework.response import Response

from credteller.core.access import Feature, Need, Only, Right, StaffFeature, by_method, change, see
from credteller.core.limits import Limit
from credteller.core.sessions import COOKIE
from credteller.core.views import Access, ApiView
from tests.conftest import token_of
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
    request = RequestFactory().generic(method, "/x", headers=OWN)
    if name is not None:
        request.COOKIES[COOKIE] = token_of(name)
    return type("Opened", (ApiView,), parts).as_view()(request).status_code


def me(name: str, path: str = "/v1/me") -> Any:
    response = as_(name).get(path)
    assert response.status_code == 200, response.content
    return response.json()


# Who is it?


def test_an_owner_sees_their_business_and_has_everything() -> None:
    answer = me("Brian Kato")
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
                response = client.generic(method.upper(), "/" + route, headers=OWN)
                assert (response.status_code, response.json()["code"]) == (401, "NOT_SIGNED_IN"), route
                tried += 1
    assert tried >= 8


@pytest.mark.parametrize("token", ["", "x", "é" * 43, "x" * 44, "x" * 5000, "' or true --".ljust(43, "x")])
def test_something_that_is_no_token_asks_the_database_nothing(token: str, monkeypatch: pytest.MonkeyPatch) -> None:
    from credteller.core import sessions

    monkeypatch.setattr(sessions, "execute", None)
    request = RequestFactory().get("/v1/me")
    request.COOKIES[COOKIE] = token
    assert sessions.who_is_it(request, sessions.Role.LENDER) is None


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


@pytest.mark.parametrize(("app", "status"), [("console", 204), ("lender", 403), ("web", 403)])
def test_staff_change_things_only_from_the_console(app: str, status: int) -> None:
    """A browser that says only which app it is on, without Sec-Fetch-Site."""
    headers = {"Origin": settings.APP_ORIGINS[app]}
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


def test_no_answer_and_no_line_in_the_log_has_the_token(capfd: pytest.CaptureFixture[str]) -> None:
    client = as_("Brian Kato")
    answers = [client.get("/v1/me"), client.get("/v1/staff/me"), sign_out("Brian Kato")]
    out, err = capfd.readouterr()
    assert json.loads(out.splitlines()[-1])["route"] == "v1/sign-out"
    for text in (out, err, *(answer.content.decode() + str(answer.headers) for answer in answers)):
        assert token_of("Brian Kato") not in text

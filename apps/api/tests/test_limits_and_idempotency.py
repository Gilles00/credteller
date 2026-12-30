"""Too many requests are stopped, and one that is sent again changes nothing. With a real database and real threads."""

from __future__ import annotations

import io
import json
from collections import Counter
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest
from django.db import OperationalError, connection
from django.test import Client, RequestFactory
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.core import health, views
from credteller.core.access import Only, Person, by_method
from credteller.core.db import Caller, Role, execute
from credteller.core.errors import ApiError
from credteller.core.limits import Limit
from credteller.core.views import Access, ApiView

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("database", "_probe")]

Admin = psycopg.Connection[tuple[object, ...]]
KATO = UUID("6f1e1c1e-0000-4000-8000-000000000001")


def someone(company: UUID = KATO) -> Caller:
    return Caller(role=Role.LENDER, actor_id=uuid4(), company_id=company, session_id=uuid4())


class PayView(ApiView):
    """A repayment, as M4 will have it: one new row, and its number as the answer."""

    access = Access.LENDER
    limit = Limit("test-pay", per_address=1000, per_user=1000, per_lender=1000)
    needs = by_method(post=Only.SIGNED_IN, put=Only.SIGNED_IN)
    who = someone()

    def caller(self, _request: Request) -> Caller:
        self.person = Person(self.who, in_charge=False, levels={}, rights=frozenset())
        return self.who

    def post(self, request: Request) -> Response:
        # Slow, so that requests really are there at the same moment.
        [(number, _)] = execute(
            "insert into app.probe (company_id, amount) values (%s, %s) returning id, pg_sleep(0.1)::text",
            (self.who.company_id, request.data["amount"]),
        )
        if request.data["amount"] == 13:
            raise ApiError("VALIDATION_FAILED")
        if request.data["amount"] == 14:
            return Response({"a mistake": "in the endpoint"}, status=422)
        return Response({"receipt": number}, status=201)

    put = post


@pytest.fixture
def _probe(admin_db: Admin, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(
        views, "hold_session", lambda: True
    )  # These people have no session. tests/test_sessions.py has.
    admin_db.execute(
        """
        create table app.probe (id serial primary key, company_id uuid not null, amount bigint not null);
        alter table app.probe enable row level security, force row level security;
        create policy lender on app.probe for all to ct_lender
          using (company_id = (select private.company_id()))
          with check (company_id = (select private.company_id()));
        grant select, insert on app.probe to ct_lender;
        grant usage on sequence app.probe_id_seq to ct_lender;
        """
    )
    yield
    admin_db.execute("drop table app.probe")
    admin_db.execute("truncate private.rate_limit, private.idempotency_key")


def pay(
    body: dict[str, Any], key: str | None, view: type[ApiView] = PayView, path: str = "/pay", method: str = "POST"
) -> tuple[int, Any]:
    headers = {"Sec-Fetch-Site": "same-origin"} | ({} if key is None else {"Idempotency-Key": key})
    request = RequestFactory().generic(method, path, json.dumps(body), content_type="application/json", headers=headers)
    response = view.as_view()(request)
    response.render()  # type: ignore[attr-defined]
    return response.status_code, json.loads(response.content)


def as_(caller: Caller) -> type[ApiView]:
    return type("PayAs", (PayView,), {"access": Access.LENDER, "who": caller})


def rows(admin_db: Admin) -> int:
    [(count,)] = admin_db.execute("select count(*)::int from app.probe").fetchall()
    assert isinstance(count, int)
    return count


def test_fifty_requests_with_one_key_at_the_same_moment_change_one_row(admin_db: Admin) -> None:
    key = str(uuid4())

    def send(_: int) -> tuple[int, Any]:
        try:
            return pay({"amount": 5000}, key)
        finally:
            connection.close()

    with ThreadPoolExecutor(50) as pool:
        answers = list(pool.map(send, range(50)))
    assert rows(admin_db) == 1
    assert Counter(json.dumps(answer) for answer in answers) == {json.dumps(answers[0]): 50}
    assert answers[0][0] == 201


class Phone(io.BytesIO):
    """A body as it comes in from a phone. Says whether the request already held a connection to the database."""

    def __init__(self, body: bytes, *, breaks_off: bool = False) -> None:
        super().__init__(body)
        self.breaks_off = breaks_off
        self.held: list[bool] = []

    def read(self, *args: Any) -> bytes:
        self.held.append(connection.connection is not None)
        if self.breaks_off:
            raise OSError("the phone is gone")
        return super().read(*args)


@pytest.mark.parametrize(("breaks_off", "status"), [(False, 201), (True, 400)])
def test_a_slow_body_never_holds_a_connection(breaks_off: bool, status: int, admin_db: Admin) -> None:
    body = b'{"amount": 5000}'
    phone = Phone(body, breaks_off=breaks_off)
    request = RequestFactory().post(
        "/pay",
        body,
        content_type="application/json",
        headers={"Idempotency-Key": str(uuid4()), "Sec-Fetch-Site": "same-origin"},
        **{"wsgi.input": phone},  # type: ignore[arg-type]
    )
    assert PayView.as_view()(request).status_code == status
    assert phone.held
    assert not any(phone.held)
    assert rows(admin_db) == (status == 201)


def test_two_keys_are_two_repayments(admin_db: Admin) -> None:
    assert pay({"amount": 5000}, str(uuid4())) != pay({"amount": 5000}, str(uuid4()))
    assert rows(admin_db) == 2


def test_a_key_belongs_to_one_request(admin_db: Admin) -> None:
    key = str(uuid4())
    assert pay({"amount": 5000}, key)[0] == 201
    for status, answer in (
        pay({"amount": 9000}, key),
        pay({"amount": 5000}, key, path="/pay?loan=2"),
        pay({"amount": 5000}, key, method="PUT"),
    ):
        assert (status, answer["code"]) == (409, "CONFLICT")
    assert rows(admin_db) == 1


def test_a_request_that_failed_can_be_sent_again_with_the_same_key(admin_db: Admin) -> None:
    key = str(uuid4())
    assert pay({"amount": 13}, key)[0] == 422
    assert rows(admin_db) == 0
    assert pay({"amount": 15}, key)[0] == 201


def test_an_error_that_is_returned_and_not_raised_saves_nothing(admin_db: Admin) -> None:
    key = str(uuid4())
    assert pay({"amount": 14}, key)[0] == 500
    assert rows(admin_db) == 0
    assert pay({"amount": 15}, key)[0] == 201


def test_a_key_in_capitals_is_the_same_key(admin_db: Admin) -> None:
    key = str(uuid4())
    assert pay({"amount": 5000}, key.upper()) == pay({"amount": 5000}, key)
    assert rows(admin_db) == 1


def test_another_person_with_the_same_key_gets_nothing_of_the_first(admin_db: Admin) -> None:
    key = str(uuid4())
    first = pay({"amount": 5000}, key)
    other = pay({"amount": 5000}, key, as_(someone(uuid4())))
    assert other[0] == 201
    assert other != first
    assert rows(admin_db) == 2


@pytest.mark.parametrize(
    "key", [None, "", "1", "{6f1e1c1e-0000-4000-8000-000000000001}", "6f1e1c1e00004000800000000001"]
)
def test_a_change_without_a_good_key_is_refused(key: str | None, admin_db: Admin) -> None:
    status, answer = pay({"amount": 5000}, key)
    assert (status, answer["code"]) == (400, "BAD_REQUEST")
    assert rows(admin_db) == 0


@pytest.mark.parametrize("counted", ["per_address", "per_user", "per_lender"])
def test_each_count_stops_a_request_even_when_the_ones_before_failed(counted: str, admin_db: Admin) -> None:
    numbers = {"per_address": 100, "per_user": 100, "per_lender": 100, counted: 2}

    class Limited(as_(someone())):  # type: ignore[misc]
        access = Access.LENDER
        limit = Limit(f"test-{counted}", **numbers)

    assert [pay({"amount": 13}, str(uuid4()), Limited)[0] for _ in range(4)] == [422, 422, 429, 429]


def test_users_of_one_lender_share_its_count_and_another_lender_has_its_own() -> None:
    shared = Limit("test-shared", per_address=100, per_user=100, per_lender=2)
    lenders = [as_(someone()), as_(someone()), as_(someone()), as_(someone(uuid4()))]
    for view in lenders:
        view.limit = shared
    assert [pay({"amount": 5000}, str(uuid4()), view)[0] for view in lenders] == [201, 201, 429, 201]


def test_without_a_count_only_an_endpoint_that_needs_no_database_goes_on(
    client: Client, monkeypatch: pytest.MonkeyPatch, admin_db: Admin
) -> None:
    def refuse(*_: object) -> None:
        raise OperationalError("no connection")

    monkeypatch.setattr(views, "count_visitor", refuse)
    status, answer = pay({"amount": 5000}, str(uuid4()))
    assert (status, answer["code"]) == (503, "UNAVAILABLE")
    assert rows(admin_db) == 0
    assert client.get("/v1/health").json()["status"] == "ok"


def test_many_at_the_same_moment_are_counted_one_by_one(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(health.HealthView, "limit", Limit("test-health", per_address=5))

    def ask(_: int) -> int:
        try:
            return Client().get("/v1/health").status_code
        finally:
            connection.close()

    with ThreadPoolExecutor(20) as pool:
        assert Counter(pool.map(ask, range(20))) == {200: 5, 429: 15}


def test_writing_another_address_does_not_help(
    client: Client, monkeypatch: pytest.MonkeyPatch, admin_db: Admin
) -> None:
    monkeypatch.setattr(health.HealthView, "limit", Limit("test-forged", per_address=2))
    names = ("X-Forwarded-For", "X-Real-IP", "X-CredTeller-Visitor")
    answers = [client.get("/v1/health", headers=dict.fromkeys(names, f"203.0.113.{n}")) for n in range(3)]
    assert [answer.status_code for answer in answers] == [200, 200, 429]
    assert 1 <= int(answers[2]["Retry-After"]) <= 60
    assert answers[2].json()["code"] == "TOO_MANY_REQUESTS"
    # The address itself is nowhere in the database.
    [(subject,)] = admin_db.execute("select subject from private.rate_limit where name = 'test-forged'").fetchall()
    assert "127.0.0.1" not in str(subject)
    assert len(str(subject)) == 64

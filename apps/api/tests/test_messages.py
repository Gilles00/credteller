"""Messages, with a real database: from the request that causes one to what became of it."""

from __future__ import annotations

import json
import re
from collections.abc import Callable, Iterator
from datetime import datetime
from typing import Any
from uuid import uuid4

import psycopg
import pytest
from django.db import DatabaseError, connection
from django.test import Client

from credteller.core import jobs, problems
from credteller.core.db import Caller, execute, request_transaction
from credteller.messages import development, send
from credteller.messages.carriers import NotTakenError
from credteller.messages.codes import code_of, token_of
from credteller.messages.send import may_go_to
from credteller.messages.words import Email
from credteller.settings.env import Sentry
from tests.test_jobs import call, signed

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("database", "_empty")]

Admin = psycopg.Connection[tuple[object, ...]]


@pytest.fixture
def _empty(admin_db: Admin) -> Iterator[None]:
    def empty() -> None:
        admin_db.execute(
            "truncate private.carrier, private.message, private.job_run, private.job_call, private.failed_work"
        )
        admin_db.execute("truncate private.rate_limit, pgmq.q_codes, pgmq.q_notices, net.http_request_queue")
        admin_db.execute("delete from vault.secrets")
        admin_db.execute("drop function if exists private.ask_for_test()")

    empty()
    yield
    empty()


def put(admin_db: Admin, *, job: str = "send_notice", to: str = "nakato@example.com", kind: str = "test") -> str:
    row = admin_db.execute(
        "select private.put_message(%s, %s, %s, '{\"person\": \"Nakato\"}', '15 minutes', %s)::text",
        (job, kind, to, uuid4()),
    ).fetchone()
    assert row
    return str(row[0])


def work(queue: str = "notices") -> tuple[int, Any]:
    body = json.dumps({"queue": queue})
    return call(signed(body), url=f"/internal/jobs/{queue}", body=body)


def what(admin_db: Admin, message: str) -> tuple[object, ...] | None:
    return admin_db.execute("select state, reason, carrier from private.message where id = %s", (message,)).fetchone()


def as_visitor(*statements: str) -> None:
    with request_transaction(Caller()):
        for statement in statements:
            execute(statement)


def test_a_visitor_who_asks_for_a_code_has_the_api_called_at_once(admin_db: Admin) -> None:
    """With the sign-in that the API really has. Only the call for our own queue: another one is refused as before."""
    admin_db.execute("select vault.create_secret('https://api.credteller.example', 'api_origin')")
    admin_db.execute("select vault.create_secret(%s, 'job_signing_key')", ("k" * 32,))
    admin_db.execute(
        "create function private.ask_for_test() returns uuid language sql security definer set search_path = '' as"
        " $$ select private.put_message('send_code', 'test', 'nakato@example.com', '{}', '15 minutes') $$"
    )
    admin_db.execute("grant execute on function private.ask_for_test() to ct_public")
    ask, calls = "select private.ask_for_test()", "select url from net.http_request_queue"
    with pytest.raises(DatabaseError):
        as_visitor(ask, "select 1 / 0")
    assert admin_db.execute(calls).fetchall() == [], "nothing leaves when the request fails"
    as_visitor(ask)
    assert admin_db.execute(calls).fetchall() == [("https://api.credteller.example/internal/jobs/codes",)]
    with pytest.raises(DatabaseError) as refusal:
        as_visitor(ask, "select net.http_post('https://example.com')")
    # By our trigger here. On Supabase a visitor may not even run http_post.
    assert getattr(refusal.value.__cause__, "sqlstate", None) == "42501"


@pytest.mark.parametrize(("job", "queue"), [("send_code", "codes"), ("send_notice", "notices")])
def test_without_an_email_company_the_message_says_so(admin_db: Admin, job: str, queue: str) -> None:
    message = put(admin_db, job=job)
    assert work(queue) == (200, {"done": 1, "failed": 0})
    assert what(admin_db, message) == ("not_sent", "no_carrier", None)
    assert work(queue) == (200, {"done": 0, "failed": 0})


def test_no_transaction_is_open_while_a_company_is_asked(admin_db: Admin, monkeypatch: pytest.MonkeyPatch) -> None:
    seen = []

    def ask(_piece: jobs.Piece) -> Callable[[], object]:
        seen.append(connection.in_atomic_block)
        return lambda: seen.append(connection.in_atomic_block)

    monkeypatch.setitem(jobs.ASKS, "send_notice", ask)
    put(admin_db)
    assert work() == (200, {"done": 1, "failed": 0})
    assert seen == [False, True]


def test_a_company_that_does_not_answer_is_asked_again(admin_db: Admin, monkeypatch: pytest.MonkeyPatch) -> None:
    def away(_piece: jobs.Piece) -> Callable[[], object]:
        raise TimeoutError

    monkeypatch.setitem(jobs.ASKS, "send_notice", away)
    message = put(admin_db)
    assert work() == (200, {"done": 0, "failed": 1})
    assert what(admin_db, message) == ("waiting", None, None)
    assert admin_db.execute("select error from private.job_run").fetchall() == [("TimeoutError",)]
    waits = "select vt - clock_timestamp() between '55 seconds' and '1 minute' from pgmq.q_notices"
    assert admin_db.execute(waits).fetchone() == (True,)


class Company:
    """Stands in for an email company: keeps what it gets, or fails as it is told."""

    def __init__(self, name: str, problem: Exception | None = None, news: dict[str, str] | None = None) -> None:
        self.name, self.problem, self.says = name, problem, news or {}
        self.got: list[tuple[str, Email]] = []

    def news(self, _since: datetime) -> dict[str, str]:
        assert connection.connection is None, "nobody waits for us while we wait for a company"
        if self.problem:
            raise self.problem
        return self.says

    def send(self, to: str, email: Email) -> str | None:
        assert connection.connection is None, "nobody waits for us while we wait for a company"
        if self.problem:
            raise self.problem
        self.got.append((to, email))
        return "<1@company>"


@pytest.fixture
def told(settings: Any, monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    """What Sentry gets."""
    messages: list[dict[str, Any]] = []
    settings.SENTRY = Sentry(key="a" * 32, host="o1.ingest.us.sentry.io", project="7")
    monkeypatch.setattr(problems, "_memory", type(problems._memory)())
    monkeypatch.setattr(problems, "_post", lambda message, _to: messages.append(message) or (200, ""))
    return messages


def refused(name: str) -> NotTakenError:
    return NotTakenError(name, 400, refused=True)


@pytest.mark.parametrize(
    "problem", [NotTakenError("brevo", 503), refused("brevo"), TimeoutError(), ConnectionResetError(), ValueError()]
)
def test_when_the_first_company_fails_the_second_gets_it(admin_db: Admin, settings: Any, problem: Exception) -> None:
    first, second = Company("brevo", problem), Company("mailjet")
    settings.EMAIL_CARRIERS = [first, second]
    message = put(admin_db, job="send_code", kind="sign_in_code")
    assert work("codes") == (200, {"done": 1, "failed": 0})
    assert what(admin_db, message) == ("sent", None, "mailjet")
    assert [to for to, _ in second.got] == ["nakato@example.com"]


def test_the_second_company_gets_nothing_when_the_first_took_it(admin_db: Admin, settings: Any) -> None:
    first, second = Company("brevo"), Company("mailjet")
    settings.EMAIL_CARRIERS = [first, second]
    message = put(admin_db, kind="sign_in_code")
    assert work() == (200, {"done": 1, "failed": 0})
    assert what(admin_db, message) == ("sent", None, "brevo")
    assert second.got == []


def test_when_both_are_away_it_is_tried_again(admin_db: Admin, settings: Any) -> None:
    settings.EMAIL_CARRIERS = [Company("brevo", refused("brevo")), Company("mailjet", NotTakenError("mailjet", 503))]
    message = put(admin_db, kind="sign_in_code")
    assert work() == (200, {"done": 0, "failed": 1})
    assert what(admin_db, message) == ("waiting", None, None)


def test_when_both_refuse_the_message_it_is_not_sent_and_we_are_told(
    admin_db: Admin, settings: Any, told: list[dict[str, Any]]
) -> None:
    settings.EMAIL_CARRIERS = [Company("brevo", refused("brevo")), Company("mailjet", refused("mailjet"))]
    message = put(admin_db, kind="sign_in_code")
    assert work() == (200, {"done": 1, "failed": 0})
    assert what(admin_db, message) == ("not_sent", "refused", None)
    assert [each["tags"]["event"] for each in told] == ["email_not_taken_by_brevo", "email_not_taken_by_mailjet"]


@pytest.mark.parametrize(
    ("to", "goes"),
    [
        ("nakato@example.com", True),
        ("Nakato+borrower@Example.com", True),
        ("other@example.com", False),
        ("nakato@example.com.evil.test", False),
        ("other+nakato@example.com", False),
        ("nakato+,other@example.com", False),
        ("nakato+x>,<other@example.com", False),
        ("na\u212aato@example.com", False),
    ],
)
def test_on_staging_only_the_list_gets_email(admin_db: Admin, settings: Any, to: str, goes: bool) -> None:
    company = Company("brevo")
    settings.EMAIL_CARRIERS, settings.EMAIL_ONLY_TO = [company], frozenset({"nakato@example.com"})
    message = put(admin_db, kind="sign_in_code", to=to)
    assert work() == (200, {"done": 1, "failed": 0})
    assert what(admin_db, message) == (("sent", None, "brevo") if goes else ("not_sent", "may_not_go_there", None))
    assert len(company.got) == goes


def test_an_address_that_can_not_be_gets_nothing(settings: Any) -> None:
    settings.EMAIL_ONLY_TO = None
    assert [may_go_to(to) for to in ("nakato@example.com", "nobody@credteller.invalid", "a@b", "a@b.com,c@d.com")] == [
        True,
        False,
        False,
        False,
    ]


def test_we_hear_it_once_when_half_of_the_day_is_used(
    admin_db: Admin, settings: Any, told: list[dict[str, Any]], monkeypatch: pytest.MonkeyPatch
) -> None:
    settings.EMAIL_CARRIERS = [Company("mailjet")]
    monkeypatch.setattr(send, "MOST_A_DAY", 6)
    heard = []
    for number in range(1, 5):
        put(admin_db, job="send_code", kind="sign_in_code", to=f"nakato+{number}@example.com")
        work("codes")
        heard.append(["ManyEmailsError" in str(message) for message in told])
    assert heard == [[], [], [True], [True]]


def test_a_code_is_in_no_table_queue_log_or_error_report(
    admin_db: Admin, settings: Any, capfd: pytest.CaptureFixture[str], told: list[dict[str, Any]]
) -> None:
    company = Company("mailjet")
    settings.EMAIL_CARRIERS = [Company("brevo", NotTakenError("brevo", 500)), company]
    message = put(admin_db, job="send_code", kind="sign_in_code")
    assert work("codes") == (200, {"done": 1, "failed": 0})
    row = admin_db.execute("select secret_id from private.message where id = %s", (message,)).fetchone()
    assert row
    code, token = code_of("sign_in_code", row[0]), token_of("sign_in_code", row[0])
    [(_, email)] = company.got
    assert token in email.text, "the email itself has it"
    tables = admin_db.execute(
        "select format('%I.%I', schemaname, tablename) from pg_tables"
        " where schemaname in ('app', 'private', 'register', 'audit', 'pgmq', 'net')"
    ).fetchall()
    assert ("private.message",) in tables
    text = "".join(str(admin_db.execute(f"select t::text from {name} t").fetchall()) for (name,) in tables)
    out = "".join(capfd.readouterr())
    assert "email_not_taken" in out
    assert len(told) == 1
    for place in (text, out, json.dumps(told)):
        assert token not in place
        assert f"{code[:3]} {code[3:]}" not in place
        assert not re.search(rf"(?<![0-9a-f.-]){code}(?![0-9a-f-])", place)
    assert "nakato@example.com" not in out + json.dumps(told)


def test_in_development_a_page_does_the_work_and_shows_the_email(admin_db: Admin, settings: Any) -> None:
    assert Client().get("/dev/email").status_code == 404, "nowhere else"
    settings.EMAIL_CARRIERS, settings.ROOT_URLCONF = [development.Page()], "credteller.urls_dev"
    settings.MIDDLEWARE = ["credteller.messages.development.ShowStyles", *settings.MIDDLEWARE]
    client = Client()  # A new one, because it reads the settings once.
    message = put(admin_db, job="send_code", kind="sign_in_code", to="a&b@example.com")
    page = client.get("/dev/email")
    assert what(admin_db, message) == ("sent", None, "page")
    assert "To a&amp;b@example.com" in page.text
    link = re.search(r'href="(/dev/email/\d+)"', page.text)
    assert link
    email = client.get(link[1])
    assert "Hello Nakato," in email.text
    assert email.headers["Content-Security-Policy"] == "default-src 'none'; style-src 'unsafe-inline'"
    assert client.get("/dev/email/999").status_code == 404
    assert client.get("/dev/email", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert "unsafe" not in client.get("/v1/health").headers["Content-Security-Policy"]


def test_a_company_that_failed_comes_last_for_a_while(admin_db: Admin, settings: Any) -> None:
    first, second = Company("brevo", TimeoutError()), Company("mailjet")
    settings.EMAIL_CARRIERS = [first, second]
    put(admin_db, kind="sign_in_code")
    assert work() == (200, {"done": 1, "failed": 0})
    first.problem = None
    put(admin_db, kind="sign_in_code", to="grace@example.com")
    assert work() == (200, {"done": 1, "failed": 0})
    assert (len(first.got), len(second.got)) == (0, 2), "nobody else waits for the one that is away"
    admin_db.execute("update private.carrier set last_until = now()")
    put(admin_db, kind="sign_in_code", to="brian@example.com")
    assert work() == (200, {"done": 1, "failed": 0})
    assert (len(first.got), len(second.got)) == (1, 2)


def test_when_both_come_last_the_one_that_only_failed_for_a_moment_is_first(admin_db: Admin, settings: Any) -> None:
    first, second = Company("mailjet"), Company("brevo")
    settings.EMAIL_CARRIERS = [first, second]
    admin_db.execute("select private.carrier_last('mailjet', '1 hour'), private.carrier_last('brevo', '5 minutes')")
    put(admin_db, kind="sign_in_code")
    assert work() == (200, {"done": 1, "failed": 0})
    assert (len(first.got), len(second.got)) == (0, 1)


def test_a_company_that_refuses_one_message_keeps_its_place(admin_db: Admin, settings: Any) -> None:
    settings.EMAIL_CARRIERS = [Company("brevo", refused("brevo")), Company("mailjet")]
    put(admin_db, kind="sign_in_code")
    assert work() == (200, {"done": 1, "failed": 0})
    assert admin_db.execute("select count(*) from private.carrier").fetchone() == (0,)


def sent(admin_db: Admin, *numbers: str, carrier: str = "brevo") -> None:
    for number in numbers:
        admin_db.execute(
            "insert into private.message (kind, sent_to, good_until, state, carrier, carrier_ref, sent_at, tried_at)"
            " values ('test', %s, now(), 'sent', %s, %s, now(), now())",
            (f"{number}@example.com", carrier, number),
        )


def states(admin_db: Admin) -> dict[object, object]:
    return dict(admin_db.execute("select carrier_ref, concat_ws(' ', state, reason) from private.message").fetchall())


def test_the_companies_say_what_became_of_an_email(admin_db: Admin, settings: Any) -> None:
    sent(admin_db, "1", "2", "3")
    settings.EMAIL_CARRIERS = [Company("brevo", news={"1": "arrived", "2": "no_such_address", "x": "bounced"})]
    admin_db.execute("select private.put_ask_news()")
    assert work() == (200, {"done": 1, "failed": 0})
    assert states(admin_db) == {"1": "arrived", "2": "did_not_arrive no_such_address", "3": "sent"}


def test_a_company_that_gives_no_news_does_not_stop_the_other(
    admin_db: Admin, settings: Any, told: list[dict[str, Any]]
) -> None:
    sent(admin_db, "1")
    sent(admin_db, "2", carrier="mailjet")
    settings.EMAIL_CARRIERS = [Company("brevo", TimeoutError()), Company("mailjet", news={"2": "arrived"})]
    admin_db.execute("select private.put_ask_news()")
    assert work() == (200, {"done": 1, "failed": 0})
    assert states(admin_db) == {"1": "sent", "2": "arrived"}
    assert [each["tags"]["event"] for each in told] == ["no_news_from_brevo"]


def test_when_emails_stop_arriving_the_other_company_comes_first_and_we_are_told(
    admin_db: Admin, settings: Any, told: list[dict[str, Any]]
) -> None:
    """R28."""
    sent(admin_db, "1", "2", "3", "4")
    admin_db.execute(
        "insert into private.message (kind, sent_to, good_until, state, carrier, sent_at)"
        " select kind, sent_to, good_until, 'arrived', 'brevo', now() - interval '1 day' from private.message"
    )
    first, second = Company("brevo", news=dict.fromkeys("123", "bounced")), Company("mailjet")
    settings.EMAIL_CARRIERS = [first, second]
    for _ in range(2):
        admin_db.execute("select private.put_ask_news()")
        assert work() == (200, {"done": 1, "failed": 0})
    assert [each["tags"]["event"] for each in told] == ["emails_do_not_arrive_with_brevo"], "once"
    put(admin_db, kind="sign_in_code")
    assert work() == (200, {"done": 1, "failed": 0})
    assert (len(first.got), len(second.got)) == (0, 1)


def test_strange_news_of_one_company_does_not_stop_the_other(admin_db: Admin, settings: Any) -> None:
    sent(admin_db, "1")
    sent(admin_db, "2", carrier="mailjet")
    settings.EMAIL_CARRIERS = [Company("brevo", ValueError()), Company("mailjet", news={"2": "arrived"})]
    admin_db.execute("select private.put_ask_news()")
    assert work() == (200, {"done": 1, "failed": 0})
    assert states(admin_db) == {"1": "sent", "2": "arrived"}

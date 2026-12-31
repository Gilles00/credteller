"""Sends what private.put_message put in: codes, invitations, notices (docs/architecture/jobs-and-services.md)."""

from __future__ import annotations

import functools
import json
import re
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from http.client import HTTPException
from typing import TYPE_CHECKING

import structlog
from django.conf import settings

from credteller.core.db import execute, system_transaction
from credteller.core.problems import tell
from credteller.messages.carriers import NotTakenError
from credteller.messages.words import write

if TYPE_CHECKING:
    from credteller.core.jobs import Piece

# As browsers check it. No comma, bracket, quote or letter of another script, with which one address can become two.
ADDRESS = re.compile(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+")

log = structlog.get_logger("credteller.messages")

MOST_TO_ONE_AN_HOUR = 10
_NOT_LAST = datetime.min.replace(tzinfo=UTC)
LAST_AFTER_A_FAILURE = timedelta(minutes=5)  # So that not everyone who waits for a code waits for that company too.
MOST_A_DAY = 180  # What the smallest free plan takes (Mailjet's 200), less a few to try things with.
MOST_NOTICES_A_DAY = MOST_A_DAY // 2  # The rest is for codes, so that everyone can still sign in.

_TO_SEND = "select kind, sent_to, names::text, secret_id from private.message_to_send(%s, %s, %s)"
_USED = "select private.emails_today()"
_SENT = "select private.message_sent(%s, %s, %s)"
_NOT_SENT = "select private.message_not_sent(%s, %s)"
_COME_LAST = "select carrier, until from private.carriers_last()"
_PUT_LAST = "select private.carrier_last(%s, %s)"
_TO_ASK = "select carrier, since from private.carriers_to_ask()"
_NEWS = "select private.message_news(%s, %s)"
_WEIGH = "select private.weigh_carriers(%s)"


def _nothing() -> None:
    """The message was sent before, or the database wrote down why it isn't sent."""


def inbox_of(address: str) -> str:
    """name+anything@… is the same inbox as name@…, at the companies where it works. So it counts as the same one."""
    name, _, domain = address.lower().rpartition("@")
    return f"{name.partition('+')[0]}@{domain}"


def may_go_to(address: str) -> bool:
    """On staging only the addresses on a list get an email: name@…, and name+anything@… which is the same inbox."""
    # No address ends in .invalid (RFC 2606). A code for an email address that nobody has goes there, so that it takes
    # the same way and the same time (private.start_challenge).
    if not ADDRESS.fullmatch(address) or address.endswith(".invalid"):
        return False
    return settings.EMAIL_ONLY_TO is None or inbox_of(address) in settings.EMAIL_ONLY_TO


class ManyEmailsError(Exception):
    """Half of what a day may have is used. When all of it is, nobody who needs a code gets in until tomorrow."""


def send(piece: Piece) -> Callable[[], object]:
    message = piece.data["message"]
    most_a_day = MOST_A_DAY if piece.job == "send_code" else MOST_NOTICES_A_DAY
    with system_transaction():
        found = execute(_TO_SEND, (message, MOST_TO_ONE_AN_HOUR, most_a_day))
        last = dict(execute(_COME_LAST))
        [(used,)] = execute(_USED)
    if not found:
        return _nothing
    not_sent = functools.partial(functools.partial, execute, _NOT_SENT)
    kind, address, names, secret_id = found[0]
    if not settings.EMAIL_CARRIERS:
        return not_sent((message, "no_carrier"))
    if not may_go_to(address):
        return not_sent((message, "may_not_go_there"))
    email = write(kind, json.loads(names), secret_id)
    problems: list[tuple[str, Exception]] = []
    done: Callable[[], object] | None = None
    # Those that come last, the one that failed for a moment before the one whose emails don't arrive.
    for carrier in sorted(settings.EMAIL_CARRIERS, key=lambda each: last.get(each.name, _NOT_LAST)):
        try:
            number = carrier.send(address, email)
        except (NotTakenError, HTTPException, OSError, ValueError) as problem:
            status = problem.status if isinstance(problem, NotTakenError) else type(problem).__name__
            log.warning("email_not_taken", carrier=carrier.name, status=status)
            problems.append((carrier.name, problem))
        else:
            done = functools.partial(execute, _SENT, (message, carrier.name, number))
            break
    away = [name for name, each in problems if not (isinstance(each, NotTakenError) and each.refused)]
    if away:
        with system_transaction():
            for name in away:
                execute(_PUT_LAST, (name, LAST_AFTER_A_FAILURE))
    if done is None and all(isinstance(each, NotTakenError) and each.refused for _, each in problems):
        done = not_sent((message, "refused"))
    if done is None:
        raise problems[-1][1]  # It comes back by itself, and we are told.
    for name, each in problems:  # After the email has gone: a person waits for that, and not for this.
        tell(each, f"email_not_taken_by_{name}", job=piece.job, level="warning")
    if used == MOST_A_DAY // 2:
        tell(ManyEmailsError(), "many_emails_today", job=piece.job, level="warning")
    return done


class EmailsDoNotArriveError(Exception):
    """Emails of a company don't arrive. It comes last if another can take over, and somebody has to look."""


def ask_news(piece: Piece) -> Callable[[], object]:
    """Asks each company what became of its emails. One that doesn't answer is asked again by the clock, in a minute."""
    with system_transaction():
        since = dict(execute(_TO_ASK))
    for carrier in settings.EMAIL_CARRIERS:
        if carrier.name not in since:
            continue
        try:
            news = carrier.news(since[carrier.name])
        except (NotTakenError, HTTPException, OSError, ValueError) as problem:
            log.warning("no_news", carrier=carrier.name, error=type(problem).__name__)
            tell(problem, f"no_news_from_{carrier.name}", job=piece.job, level="warning")
        else:
            with system_transaction():
                execute(_NEWS, (carrier.name, json.dumps(news)))
    with system_transaction():
        failing = [name for (name,) in execute(_WEIGH, ([carrier.name for carrier in settings.EMAIL_CARRIERS],))]
    for name in failing:
        log.error("emails_do_not_arrive", carrier=name)
        tell(EmailsDoNotArriveError(), f"emails_do_not_arrive_with_{name}", job=piece.job)
    return _nothing

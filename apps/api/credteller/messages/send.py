"""Sends what private.put_message put in: codes, invitations, notices (docs/architecture/jobs-and-services.md)."""

from __future__ import annotations

import functools
import json
import re
from collections.abc import Callable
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
_ADDRESS = re.compile(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+")

log = structlog.get_logger("credteller.messages")

MOST_TO_ONE_AN_HOUR = 10
MOST_A_DAY = 180  # What the smallest free plan takes (Mailjet's 200), less a few to try things with.
MOST_NOTICES_A_DAY = MOST_A_DAY // 2  # The rest is for codes, so that everyone can still sign in.

_TO_SEND = "select kind, sent_to, names::text, secret_id from private.message_to_send(%s, %s, %s)"
_SENT = "select private.message_sent(%s, %s, %s)"
_NOT_SENT = "select private.message_not_sent(%s, %s)"


def _nothing() -> None:
    """The message was sent before, or the database wrote down why it isn't sent."""


def may_go_to(address: str) -> bool:
    """On staging only the addresses on a list get an email: name@…, and name+anything@… which is the same inbox."""
    if not _ADDRESS.fullmatch(address):
        return False
    if settings.EMAIL_ONLY_TO is None:
        return True
    name, _, domain = address.lower().rpartition("@")
    return f"{name.partition('+')[0]}@{domain}" in settings.EMAIL_ONLY_TO


def send(piece: Piece) -> Callable[[], object]:
    message = piece.data["message"]
    most_a_day = MOST_A_DAY if piece.job == "send_code" else MOST_NOTICES_A_DAY
    with system_transaction():
        found = execute(_TO_SEND, (message, MOST_TO_ONE_AN_HOUR, most_a_day))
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
    for carrier in settings.EMAIL_CARRIERS:
        try:
            number = carrier.send(address, email)
        except (NotTakenError, HTTPException, OSError, ValueError) as problem:
            status = problem.status if isinstance(problem, NotTakenError) else type(problem).__name__
            log.warning("email_not_taken", carrier=carrier.name, status=status)
            problems.append((carrier.name, problem))
        else:
            done = functools.partial(execute, _SENT, (message, carrier.name, number))
            break
    if done is None and all(isinstance(each, NotTakenError) and each.refused for _, each in problems):
        done = not_sent((message, "refused"))
    if done is None:
        raise problems[-1][1]  # It comes back by itself, and we are told.
    for name, each in problems:  # After the email has gone: a person waits for that, and not for this.
        tell(each, f"email_not_taken_by_{name}", job=piece.job, level="warning")
    return done

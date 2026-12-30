"""Sends what private.put_message put in: codes, invitations, notices (docs/architecture/jobs-and-services.md)."""

from __future__ import annotations

import functools
from collections.abc import Callable
from typing import TYPE_CHECKING

from credteller.core.db import execute, system_transaction

if TYPE_CHECKING:
    from credteller.core.jobs import Piece

MOST_TO_ONE_AN_HOUR = 10
MOST_A_DAY = 280  # What the smallest free plan takes, less a few to try things with.
MOST_NOTICES_A_DAY = MOST_A_DAY // 2  # The rest is for codes, so that everyone can still sign in.

_TO_SEND = "select kind, sent_to, names::text, secret_id from private.message_to_send(%s, %s, %s)"
_NOT_SENT = "select private.message_not_sent(%s, %s)"


def _nothing() -> None:
    """The message was sent before, or the database wrote down why it isn't sent."""


def send(piece: Piece) -> Callable[[], object]:
    message = piece.data["message"]
    most_a_day = MOST_A_DAY if piece.job == "send_code" else MOST_NOTICES_A_DAY
    with system_transaction():
        found = execute(_TO_SEND, (message, MOST_TO_ONE_AN_HOUR, most_a_day))
    if not found:
        return _nothing
    return functools.partial(execute, _NOT_SENT, (message, "no_carrier"))

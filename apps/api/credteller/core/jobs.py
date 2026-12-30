"""Background work: the clock calls, and the API does what waits in the queue (docs/architecture/jobs-and-services.md).

The clock is in the database and has no session. It signs its call instead (docs/contracts/jobs.md), and each call works
once. A piece of work is done and taken out of the queue in one transaction: both are saved, or neither.
"""

from __future__ import annotations

import functools
import json
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any
from uuid import UUID

import structlog
from django.conf import settings
from django.db import DatabaseError
from django.http import HttpRequest
from drf_spectacular.utils import extend_schema
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.core.db import execute, system_task, system_transaction
from credteller.core.errors import ApiError
from credteller.core.limits import Limit
from credteller.core.problems import tell
from credteller.core.signing import is_fresh, is_signed
from credteller.core.views import Access, ApiView
from credteller.messages.send import ask_news, send

log = structlog.get_logger("credteller.jobs")

HEADER = "X-CredTeller-Job"
MOST_PIECES = 20
# The database waits for every call it makes before it makes the next ones, so a long call would hold up a code. What is
# left comes with the clock's next call. Vercel stops us after 60 seconds, and that counts as a try.
START_NOTHING_AFTER_SECONDS = 5

_USE_CALL = "select private.use_call(%s)"
_TAKE = "select run_id, job, company_id, actor_id, data::text from private.take_work(%s)"
_FINISH = "select private.finish_work(%s)"
_FAIL = "select private.fail_work(%s, %s)"
_CLEAN_UP = "select private.clean_up()"


@dataclass(frozen=True, slots=True)
class Piece:
    """One piece of work, with the lender and the person it was put in for. `data` holds ids and numbers only."""

    run_id: int
    job: str
    company_id: UUID | None
    actor_id: UUID | None
    data: Mapping[str, Any]


def clean_up(_piece: Piece) -> None:
    execute(_CLEAN_UP)


# One function for each row of private.job, with the same name. It runs inside the transaction of its piece.
HANDLERS: dict[str, Callable[[Piece], None]] = {"clean_up": clean_up}
# Work that asks another company something, which can take seconds. It runs outside any transaction, so that it keeps no
# connection from others meanwhile, and gives back what then writes the outcome down, inside the transaction of its
# piece. When that breaks off, the company is asked again: only for work where twice is better than never.
ASKS: dict[str, Callable[[Piece], Callable[[], object]]] = {
    "send_code": send,
    "send_notice": send,
    "ask_news": ask_news,
}
QUEUES = frozenset({"nightly", "codes", "notices"})


def signed_call(request: HttpRequest, queue: str) -> UUID | None:
    """The one-time value of a call that the clock signed for this queue, or None when it can't be believed."""
    try:
        seconds, once, signature = request.headers.get(HEADER, "").split(";")
        message = f"credteller-job;{seconds};{once};".encode() + request.body
        if not is_signed(message, signature, settings.JOB_SIGNING_KEYS) or not is_fresh(seconds):
            return None
        return UUID(once) if json.loads(request.body) == {"queue": queue} else None
    except ValueError:
        return None


def _do(run_id: int, job: str, company_id: UUID | None, actor_id: UUID | None, data: str) -> bool:
    try:
        piece = Piece(run_id, job, company_id, actor_id, json.loads(data))
        work = ASKS[job](piece) if job in ASKS else functools.partial(HANDLERS[job], piece)
        with system_transaction():
            work()
            execute(_FINISH, (run_id,))
    except Exception as exc:  # noqa: BLE001 - one piece that fails doesn't stop the others, and comes back by itself
        # The kind only: an error's own words can quote a person's data.
        kind = type(exc.__cause__ if isinstance(exc, DatabaseError) and exc.__cause__ else exc).__name__
        with system_transaction():
            [(given_up,)] = execute(_FAIL, (run_id, kind))
        event = "job_given_up" if given_up else "job_failed"
        log.error(event, job=job, error=kind)
        tell(exc, event, job=job, level="error" if given_up else "warning")
        return False
    return True


@system_task
def answer_call(call: UUID, queue: str) -> dict[str, int]:
    """Does up to 20 pieces, one by one, so that a piece that never got its turn doesn't count as tried."""
    # Saved before the work starts: a call that breaks off half way can't be sent again either.
    with system_transaction():
        [(first_time,)] = execute(_USE_CALL, (call,))
    if not first_time:
        raise ApiError("NOT_FOUND")
    count = {"done": 0, "failed": 0}
    started = time.monotonic()
    while sum(count.values()) < MOST_PIECES and time.monotonic() - started < START_NOTHING_AFTER_SECONDS:
        with system_transaction():
            taken = execute(_TAKE, (queue,))
        if not taken:
            break
        count["done" if _do(*taken[0]) else "failed"] += 1
    return count


class JobsView(ApiView):
    access = Access.CLOCK
    limit = Limit("jobs", per_address=60)
    safe_twice = "a signed call works once"
    signed: UUID | None = None
    call: UUID

    def _count_visitor(self, request: HttpRequest) -> None:
        # Only calls that nobody signed count. Otherwise a stranger who shares an address with the clock could use up
        # its limit, and stop all work. A signed call works once, which is limit enough.
        queue = self.kwargs["queue"]
        self.signed = signed_call(request, queue) if queue in QUEUES else None
        if self.signed is None:
            super()._count_visitor(request)

    def check_permissions(self, _request: Request) -> None:
        # Everything that is wrong gets the same answer, so that a stranger learns nothing.
        if self.signed is None:
            raise ApiError("NOT_FOUND")
        self.call = self.signed

    @extend_schema(exclude=True)  # Its contract is docs/contracts/jobs.md: no app ever calls it.
    def post(self, _request: Request, queue: str) -> Response:
        return Response(answer_call(self.call, queue))

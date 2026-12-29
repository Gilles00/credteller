"""Tells Sentry about an error, so that we know before a lender calls (docs/architecture/jobs-and-services.md).

Everything that is sent is put together here, from a fixed list: the kind of error, the places in the code, the route's
pattern and the request's id. An error's own words, the values of variables, addresses and bodies are never read, so
they can't slip through. Sentry's own package collects all of those unless each is switched off, and sends them later,
from a thread that Vercel stops.
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
import threading
import time
import traceback
import uuid
from datetime import UTC, datetime
from http.client import HTTPSConnection
from pathlib import Path
from typing import Any

import structlog
from django.conf import settings
from django.db import DatabaseError, InterfaceError, OperationalError
from django.db import connection as db
from psycopg_pool import PoolTimeout

from credteller.core.db import Caller, execute, request_transaction
from credteller.settings.env import Sentry

log = structlog.get_logger("credteller.problems")

DEADLINE_SECONDS = 2
WAIT_SECONDS = 60
LONGEST_WAIT_SECONDS = 3600
# The free plan has 5,000 a month. All copies of the API together tell the same problem twice an hour, and 150 in a day.
# Each copy also counts by itself, for when the database is what is broken.
SAME_AGAIN_SECONDS = 3600
SAME_MOST = 2
DAY_SECONDS = 86_400
MOST_A_DAY = 150
MOST_A_DAY_EACH = 20
MOST_REMEMBERED = 200
MOST_CAUSES = 5
MOST_FRAMES = 50  # Sentry takes no more.

_lock = threading.Lock()
_COUNT = "select private.count_request(%s, 'address', %s, %s, %s)"


class _Memory:
    """What this running copy of the API told, and until when it is quiet."""

    def __init__(self) -> None:
        self.told: dict[str, float] = {}
        self.quiet_until = 0.0
        self.no_count_until = 0.0
        self.day_ends = 0.0
        self.today = 0
        self.counted: set[str] = set()  # Counted for all copies together, but it didn't arrive yet.


_memory = _Memory()


def _file(path: str) -> tuple[str, bool]:
    """The file as it is in the repository or in a package, and whether it is ours."""
    if "site-packages/" in path:
        return path.rsplit("site-packages/", 1)[1], False
    if Path(path).is_relative_to(settings.BASE_DIR):
        return str(Path(path).relative_to(settings.BASE_DIR)), True
    return Path(path).name, False


def _frames(exc: BaseException) -> list[dict[str, Any]]:
    frames = []
    for frame, line in traceback.walk_tb(exc.__traceback__):
        name, ours = _file(frame.f_code.co_filename)
        frames.append({"filename": name, "function": frame.f_code.co_qualname, "lineno": line, "in_app": ours})
    return frames[-MOST_FRAMES:]


def _causes(exc: BaseException) -> list[BaseException]:
    """The error and what caused it, the oldest first."""
    chain: list[BaseException] = []
    current: BaseException | None = exc
    while current is not None and current not in chain and len(chain) < MOST_CAUSES:
        chain.append(current)
        current = current.__cause__ or (None if current.__suppress_context__ else current.__context__)
    return chain[::-1]


def _message(exc: BaseException, event: str, *, route: str | None, job: str | None, level: str) -> dict[str, Any]:
    values: list[dict[str, Any]] = []
    for error in _causes(exc):
        value: dict[str, Any] = {"type": type(error).__name__}
        if frames := _frames(error):
            value["stacktrace"] = {"frames": frames}
        values.append(value)
    tags = {"event": event, "job": job, "request_id": structlog.contextvars.get_contextvars().get("request_id")}
    return {
        "event_id": uuid.uuid4().hex,
        "timestamp": datetime.now(UTC).isoformat(),
        "platform": "python",
        "level": level,
        "environment": settings.APP_ENV,
        "release": settings.APP_VERSION,
        "server_name": "api",
        "transaction": route or job or "",
        "tags": {name: value for name, value in tags.items() if value},
        "exception": {"values": values},
    }


def _same(message: dict[str, Any]) -> str:
    """One code for each problem: what happened, and the way through our own code that led to it."""
    last = message["exception"]["values"][-1]
    frames = last.get("stacktrace", {}).get("frames", [])
    way = [(frame["filename"], frame["lineno"]) for frame in frames if frame["in_app"]]
    parts = (message["tags"]["event"], last["type"], message["transaction"], way)
    return hashlib.sha256(json.dumps(parts).encode()).hexdigest()


def _is_new(same: str) -> bool:
    """False when this copy told the same a short time ago, told a lot today, or has to be quiet."""
    now = time.monotonic()
    with _lock:
        if now >= _memory.day_ends:
            _memory.day_ends, _memory.today = now + DAY_SECONDS, 0
        if now < _memory.quiet_until or now < _memory.told.get(same, 0.0) or _memory.today >= MOST_A_DAY_EACH:
            return False
        if len(_memory.told) >= MOST_REMEMBERED:
            _memory.told.clear()
        _memory.told[same] = now + SAME_AGAIN_SECONDS
    return True


def _take_a_share() -> bool:
    """One of this copy's messages of the day. Only for one that is really sent now."""
    with _lock:
        if _memory.today >= MOST_A_DAY_EACH:
            return False
        _memory.today += 1
    return True


def _others_told_enough(same: str) -> bool:
    """Counts for all copies together, in the database. One that is away makes only the first problem wait for it."""
    if same in _memory.counted or time.monotonic() < _memory.no_count_until:
        return False
    try:
        with request_transaction(Caller()):
            if execute(_COUNT, ("problem", SAME_MOST, SAME_AGAIN_SECONDS, same)) != [(0,)]:
                return True
            return execute(_COUNT, ("problems", MOST_A_DAY, DAY_SECONDS, "all")) != [(0,)]
    except DatabaseError, PoolTimeout:
        _memory.no_count_until = time.monotonic() + WAIT_SECONDS
        return False


def _not_sent(same: str, wait: int) -> None:
    """Quiet for a while, and then the same problem may try again."""
    with _lock:
        _memory.quiet_until = time.monotonic() + min(wait, LONGEST_WAIT_SECONDS)
        _memory.told.pop(same, None)
        _memory.today = max(0, _memory.today - 1)
        if len(_memory.counted) >= MOST_REMEMBERED:
            _memory.counted.clear()
        _memory.counted.add(same)


def _is_away(exc: BaseException) -> bool:
    """The database can't be reached or takes nobody more. One that only stopped a slow query can still count."""
    if isinstance(exc, InterfaceError | PoolTimeout):
        return True
    state = getattr(exc.__cause__, "sqlstate", None)
    return isinstance(exc, OperationalError) and (state is None or state.startswith(("08", "53", "57P")))


def _post(message: dict[str, Any], to: Sentry) -> tuple[int, str]:
    parts = ({"event_id": message["event_id"]}, {"type": "event"}, message)
    body = "\n".join(json.dumps(part) for part in parts).encode()
    headers = {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": f"Sentry sentry_version=7, sentry_client=credteller/1.0, sentry_key={to.key}",
    }
    connection = HTTPSConnection(to.host, timeout=DEADLINE_SECONDS)
    try:
        connection.request("POST", f"/api/{to.project}/envelope/", body=body, headers=headers)
        answer = connection.getresponse()
        return answer.status, answer.headers.get("Retry-After", "")
    finally:
        connection.close()


def _send(message: dict[str, Any], to: Sentry, same: str) -> None:
    """Waits for Sentry until the deadline and no longer. A socket's own limit counts again for each step."""
    results: list[tuple[int, str] | Exception] = []

    def post() -> None:
        try:
            results.append(_post(message, to))
        except Exception as problem:  # noqa: BLE001 - told below, by the thread that waits
            results.append(problem)

    thread = threading.Thread(target=post, daemon=True)
    thread.start()
    thread.join(DEADLINE_SECONDS)
    match results[0] if results else TimeoutError():
        case (200, _):
            with _lock:
                _memory.counted.discard(same)
        case (status, wait):
            seconds = int(wait) if re.fullmatch(r"[0-9]{1,9}", wait) else WAIT_SECONDS
            _not_sent(same, seconds)
            log.warning("problem_not_sent", status=status)
        case problem:
            _not_sent(same, WAIT_SECONDS)
            log.warning("problem_not_sent", error=type(problem).__name__)


def tell(
    exc: BaseException, event: str, *, route: str | None = None, job: str | None = None, level: str = "error"
) -> None:
    """Never raises, and never takes long: an answer to a lender matters more than a message to us.

    Call it after the transaction: then no row stays locked, and no connection to the database is held, while Sentry
    answers.
    """
    if settings.SENTRY is None:
        return
    try:
        message = _message(exc, event, route=route, job=job, level=level)
        same = _same(message)
        if not _is_new(same):
            return
        # A database that is away can't count, and trying would make someone wait even longer.
        if not _is_away(exc) and _others_told_enough(same):
            return
        if not _take_a_share():
            return
        if not db.in_atomic_block:
            db.close()  # Back to the pool.
        _send(message, settings.SENTRY, same)
    except Exception as problem:  # noqa: BLE001 - a mistake in here must not become the lender's
        log.error("problem_not_sent", error=type(problem).__name__)


def tell_outside_a_view(sender: object, **_kwargs: object) -> None:
    """Django's signal for an error that no view answered, for example in middleware."""
    exc = sys.exception()
    if exc is not None:
        log.error("unhandled_error", error=type(exc).__name__)
        tell(exc, "unhandled_error")

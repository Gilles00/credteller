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
from collections import Counter, defaultdict
from dataclasses import dataclass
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
# The free plan has 5,000 a month. All copies of the API together tell the same problem twice an hour, and 160 in a day.
# Each copy also counts by itself, for when the database is what is broken.
SAME_AGAIN_SECONDS = 3600
SAME_MOST = 2
DAY_SECONDS = 86_400
MOST_REMEMBERED = 200
MOST_CAUSES = 5
MOST_FRAMES = 50  # Sentry takes no more.

_lock = threading.Lock()


@dataclass(frozen=True, slots=True)
class Allowance:
    """How many problems may be told in a day: by all copies together, by each one, and for one visitor."""

    name: str
    together: int
    each: int
    alone: bool  # Goes on when the database is away and nobody counts for all copies together.
    visitor: int = 0


# Anyone can write what an app writes. So the apps have an allowance of their own, and never use up the API's.
FROM_API = Allowance("problems", together=120, each=20, alone=True)
FROM_APPS = Allowance("app_problems", together=40, each=10, alone=False, visitor=5)

_COUNT = "select private.count_request(%s, 'address', %s, %s, %s)"


class _Memory:
    """What this running copy of the API told, and until when it is quiet."""

    def __init__(self) -> None:
        self.told: dict[str, float] = {}
        self.quiet_until: defaultdict[Allowance | None, float] = defaultdict(float)  # None: for all of them.
        self.no_count_until = 0.0
        self.day_ends = 0.0
        self.today: Counter[Allowance] = Counter()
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


def _envelope(
    *,
    platform: str,
    level: str,
    server: str,
    transaction: str,
    tags: dict[str, str | None],
    values: list[dict[str, Any]],
) -> dict[str, Any]:
    """Every field that ever leaves. tests/test_problems.py names them too."""
    return {
        "event_id": uuid.uuid4().hex,
        "timestamp": datetime.now(UTC).isoformat(),
        "platform": platform,
        "level": level,
        "environment": settings.APP_ENV,
        "release": settings.APP_VERSION,
        "server_name": server,
        "transaction": transaction,
        "tags": {name: value for name, value in tags.items() if value},
        "exception": {"values": values},
    }


def _message(exc: BaseException, event: str, *, route: str | None, job: str | None, level: str) -> dict[str, Any]:
    values: list[dict[str, Any]] = []
    for error in _causes(exc):
        value: dict[str, Any] = {"type": type(error).__name__}
        if frames := _frames(error):
            value["stacktrace"] = {"frames": frames}
        values.append(value)
    tags = {"event": event, "job": job, "request_id": structlog.contextvars.get_contextvars().get("request_id")}
    return _envelope(
        platform="python", level=level, server="api", transaction=route or job or "", tags=tags, values=values
    )


def _same(message: dict[str, Any]) -> str:
    """One code for each problem: what happened, and the way through our own code that led to it."""
    last = message["exception"]["values"][-1]
    frames = last.get("stacktrace", {}).get("frames", [])
    # A built file of an app can be one long line, so the column counts too.
    way = [(frame["filename"], frame["lineno"], frame.get("colno")) for frame in frames if frame["in_app"]]
    parts = (message["tags"]["event"], last["type"], message["transaction"], way)
    return hashlib.sha256(json.dumps(parts).encode()).hexdigest()


def _is_new(same: str, allowance: Allowance) -> bool:
    """False when this copy told the same a short time ago, told a lot today, or has to be quiet."""
    now = time.monotonic()
    with _lock:
        if now >= _memory.day_ends:
            _memory.day_ends = now + DAY_SECONDS
            _memory.today.clear()
        if now < max(_memory.quiet_until[None], _memory.quiet_until[allowance]) or now < _memory.told.get(same, 0.0):
            return False
        if _memory.today[allowance] >= allowance.each:
            return False
        if len(_memory.told) >= MOST_REMEMBERED:
            _memory.told.clear()
        _memory.told[same] = now + SAME_AGAIN_SECONDS
    return True


def _take_a_share(allowance: Allowance) -> bool:
    """One of this copy's messages of the day. Only for one that is really sent now."""
    with _lock:
        if _memory.today[allowance] >= allowance.each:
            return False
        _memory.today[allowance] += 1
    return True


class _NotNowError(Exception):
    """Undoes the counts of a problem that isn't told after all."""


def _others_told_enough(same: str, allowance: Allowance, visitor: str | None) -> bool:
    """Counts for all copies together, in the database. One that is away makes only the first problem wait for it.

    A problem that is refused for another reason than being told already leaves no mark: neither in the database nor in
    this copy. Otherwise a visitor who is over their share could keep it from being told by anyone else.
    """
    if same in _memory.counted:
        return False
    if time.monotonic() >= _memory.no_count_until:
        try:
            with request_transaction(Caller()):
                if execute(_COUNT, ("problem", SAME_MOST, SAME_AGAIN_SECONDS, same)) != [(0,)]:
                    return True
                by_one = (allowance.name + "_by_one", allowance.visitor, DAY_SECONDS, visitor)
                if visitor is not None and execute(_COUNT, by_one) != [(0,)]:
                    raise _NotNowError
                if execute(_COUNT, (allowance.name, allowance.together, DAY_SECONDS, "all")) != [(0,)]:
                    raise _NotNowError
                return False
        except _NotNowError:
            _forget(same)
            return True
        except DatabaseError, PoolTimeout:
            _memory.no_count_until = time.monotonic() + WAIT_SECONDS
    if not allowance.alone:
        _forget(same)
    return not allowance.alone


def _forget(same: str) -> None:
    with _lock:
        _memory.told.pop(same, None)


def _not_sent(same: str, allowance: Allowance, wait: int, *, for_all: bool = False) -> None:
    """Quiet for a while, and then the same problem may try again. What an app told doesn't make the API quiet."""
    with _lock:
        _memory.quiet_until[None if for_all else allowance] = time.monotonic() + min(wait, LONGEST_WAIT_SECONDS)
        _memory.told.pop(same, None)
        _memory.today[allowance] = max(0, _memory.today[allowance] - 1)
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


def _send(message: dict[str, Any], to: Sentry, same: str, allowance: Allowance) -> None:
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
            _not_sent(same, allowance, seconds, for_all=status == 429)  # noqa: PLR2004 - Sentry: too many
            log.warning("problem_not_sent", status=status)
        case problem:
            _not_sent(same, allowance, WAIT_SECONDS)
            log.warning("problem_not_sent", error=type(problem).__name__)


def _pass_on(message: dict[str, Any], allowance: Allowance, *, away: bool, visitor: str | None = None) -> None:
    if settings.SENTRY is None:
        return
    same = _same(message)
    if not _is_new(same, allowance):
        return
    # A database that is away can't count, and trying would make someone wait even longer.
    if not away and _others_told_enough(same, allowance, visitor):
        return
    if not _take_a_share(allowance):
        return
    if not db.in_atomic_block:
        db.close()  # Back to the pool.
    _send(message, settings.SENTRY, same, allowance)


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
        _pass_on(_message(exc, event, route=route, job=job, level=level), FROM_API, away=_is_away(exc))
    except Exception as problem:  # noqa: BLE001 - a mistake in here must not become the lender's
        log.error("problem_not_sent", error=type(problem).__name__)


def tell_from_app(app: str, side: str, kind: str, places: list[tuple[str, int, int]], *, visitor: str) -> None:
    """What an app told (credteller/core/app_problems.py checked every field). Never raises either."""
    if settings.SENTRY is None:
        return
    # The place that broke first is the last one at Sentry.
    frames = [
        {"filename": file, "function": "", "lineno": line, "colno": column, "in_app": True}
        for file, line, column in reversed(places)
    ]
    value: dict[str, Any] = {"type": kind}
    if frames:
        value["stacktrace"] = {"frames": frames}
    message = _envelope(
        platform="javascript", level="error", server=app, transaction=f"{app} {side}", values=[value],
        tags={"event": "app_error", "app": app, "side": side},
    )  # fmt: skip
    try:
        _pass_on(message, FROM_APPS, away=False, visitor=visitor)
    except Exception as problem:  # noqa: BLE001 - an app that is already in trouble gets no second error
        log.error("problem_not_sent", error=type(problem).__name__)


def tell_outside_a_view(sender: object, **_kwargs: object) -> None:
    """Django's signal for an error that no view answered, for example in middleware."""
    exc = sys.exception()
    if exc is not None:
        log.error("unhandled_error", error=type(exc).__name__)
        tell(exc, "unhandled_error")

"""Tells Sentry about an error, so that we know before a lender calls (docs/architecture/jobs-and-services.md).

Everything that is sent is put together here, from a fixed list: the kind of error, the places in the code, the route's
pattern and the request's id. An error's own words, the values of variables, addresses and bodies are never read, so
they can't slip through. Sentry's own package collects all of those unless each is switched off, and sends them later,
from a thread that Vercel stops.
"""

from __future__ import annotations

import json
import sys
import threading
import time
import traceback
import uuid
from datetime import UTC, datetime
from http.client import HTTPException, HTTPSConnection
from pathlib import Path
from typing import Any

import structlog
from django.conf import settings

from credteller.settings.env import Sentry

log = structlog.get_logger("credteller.problems")

TIMEOUT_SECONDS = 2
# The free plan has 5,000 a month. The same problem is told once in this time by each running copy of the API.
SAME_AGAIN_SECONDS = 300
WAIT_SECONDS = 60
MOST_REMEMBERED = 200
MOST_CAUSES = 5
MOST_FRAMES = 50  # Sentry takes no more.

_lock = threading.Lock()
_told: dict[tuple[str, ...], float] = {}
_quiet_until = 0.0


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


def _is_new(message: dict[str, Any]) -> bool:
    """False when this copy of the API told the same a short time ago, or has to be quiet."""
    last = message["exception"]["values"][-1]
    place = (last.get("stacktrace") or {"frames": [{}]})["frames"][-1]
    same = (last["type"], str(place.get("filename")), str(place.get("lineno")), message["transaction"])
    now = time.monotonic()
    with _lock:
        if now < _quiet_until or now < _told.get(same, 0.0):
            return False
        if len(_told) >= MOST_REMEMBERED:
            _told.clear()
        _told[same] = now + SAME_AGAIN_SECONDS
    return True


def _be_quiet(seconds: int) -> None:
    global _quiet_until  # noqa: PLW0603 - one for each running copy, as is what it told
    with _lock:
        _quiet_until = time.monotonic() + seconds


def _send(message: dict[str, Any], to: Sentry) -> None:
    parts = ({"event_id": message["event_id"]}, {"type": "event"}, message)
    body = "\n".join(json.dumps(part) for part in parts).encode()
    headers = {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": f"Sentry sentry_version=7, sentry_client=credteller/1.0, sentry_key={to.key}",
    }
    connection = HTTPSConnection(to.host, timeout=TIMEOUT_SECONDS)
    try:
        connection.request("POST", f"/api/{to.project}/envelope/", body=body, headers=headers)
        answer = connection.getresponse()
        if answer.status != 200:  # noqa: PLR2004 - what Sentry says when it has it
            wait = answer.headers.get("Retry-After", "")
            _be_quiet(int(wait) if wait.isascii() and wait.isdigit() else WAIT_SECONDS)
            log.warning("problem_not_sent", status=answer.status)
    finally:
        connection.close()


def tell(
    exc: BaseException, event: str, *, route: str | None = None, job: str | None = None, level: str = "error"
) -> None:
    """Never raises, and never takes long: an answer to a lender matters more than a message to us.

    Call it after the transaction, so that no row stays locked while Sentry answers.
    """
    if settings.SENTRY is None:
        return
    try:
        message = _message(exc, event, route=route, job=job, level=level)
        if _is_new(message):
            _send(message, settings.SENTRY)
    except (OSError, HTTPException) as problem:
        _be_quiet(WAIT_SECONDS)
        log.warning("problem_not_sent", error=type(problem).__name__)
    except Exception as problem:  # noqa: BLE001 - a mistake in here must not become the lender's
        log.error("problem_not_sent", error=type(problem).__name__)


def tell_outside_a_view(sender: object, **_kwargs: object) -> None:
    """Django's signal for an error that no view answered, for example in middleware."""
    exc = sys.exception()
    if exc is not None:
        log.error("unhandled_error", error=type(exc).__name__)
        tell(exc, "unhandled_error")

"""One JSON line for each log entry, with personal data taken out.

Two layers: fields whose name can hold personal data or a secret are dropped, and what is left is searched for NINs,
phone numbers, emails and long numbers.
"""

from __future__ import annotations

import logging
import re
import sys
from collections.abc import MutableMapping
from typing import Any

import structlog

SENSITIVE = re.compile(
    r"(?i)(nin|name|phone|email|password|pin|otp|code|token|secret|key|cookie|authorization|address|body|query|sql"
    r"|params|birth|location|amount|voucher|reason|note)"
)
# Written by our own code, with fixed words, ids or numbers.
SAFE = frozenset(
    {
        "event", "level", "timestamp", "logger", "request_id", "method", "route", "status", "duration_ms", "error",
        "cause", "actor_id", "company_id", "job", "queue", "count",
    }
)  # fmt: skip
PATTERNS = [
    (re.compile(r"(?i)\b[CP][MF][0-9A-Z]{12}\b"), "[nin]"),
    (re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"), "[email]"),
    (re.compile(r"(?<![\w-])\+?\d(?:[ ().-]?\d){5,}(?![\w-])"), "[number]"),
]


def redact(text: str) -> str:
    for pattern, replacement in PATTERNS:
        text = pattern.sub(replacement, text)
    return text


def scrub(_logger: Any, _method: str, event: MutableMapping[str, Any]) -> MutableMapping[str, Any]:
    for key in list(event):
        value = event[key]
        if key not in SAFE and SENSITIVE.search(key):
            event[key] = "[removed]"
        elif key in {"timestamp", "request_id", "actor_id", "company_id"} or isinstance(value, int | float | None):
            continue
        else:
            event[key] = redact(str(value))
    return event


class KindOnly(logging.Formatter):
    """What a library logs: its level, its name and the kind of error. Never its words or a traceback."""

    def format(self, record: logging.LogRecord) -> str:
        kind = record.exc_info[0] if record.exc_info else None
        return f"{record.levelname} {record.name}" + (f" {kind.__name__}" if kind else "")


def configure() -> None:
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso", utc=True),
            scrub,
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(logging.INFO),
        logger_factory=structlog.PrintLoggerFactory(sys.stdout),
        cache_logger_on_first_use=False,
    )
    # Libraries log through Python's own logging, and their words can quote data.
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(KindOnly())
    logging.basicConfig(handlers=[handler], level=logging.WARNING, force=True)

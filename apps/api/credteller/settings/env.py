"""Reads environment variables once, at start-up.

Every problem is collected and shown together, with the variable's name and never its value, so a deployment with a
missing setting stops with one clear message.
"""

from __future__ import annotations

import os
import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, unquote, urlsplit

from django.core.exceptions import ImproperlyConfigured

from credteller.messages.carriers import KNOWN, Carrier

# Supabase's public root certificate (Project Settings > Database > SSL Configuration). Not a secret.
SUPABASE_ROOT_CERTIFICATE = Path(__file__).resolve().parent.parent / "certs" / "supabase-ca.crt"
TRANSACTION_POOLER_PORT = 6543
# Gordon chose the US for errors (M0.9). An organisation can't move, so another region here is a mistake.
SENTRY_ADDRESS = re.compile(r"https://([0-9a-f]{32})@(o\d+\.ingest\.us\.sentry\.io)/(\d+)", re.ASCII)


EMAIL_ADDRESS = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
PLAIN = re.compile(r"[!-~]+")  # What fits in a header.
APPS = ("web", "lender", "console")
ORIGIN = re.compile(r"https://[a-z0-9.-]+")


class Env:
    def __init__(self, environ: Mapping[str, str] | None = None) -> None:
        self._environ = os.environ if environ is None else environ
        self._problems: list[str] = []

    def optional(self, name: str, default: str = "") -> str:
        return self._environ.get(name, "").strip() or default

    def required(self, name: str, *, min_length: int = 1) -> str:
        value = self.optional(name)
        if not value:
            self.problem(f"{name} is not set")
        elif len(value) < min_length:
            self.problem(f"{name} must be at least {min_length} characters")
        return value

    def items(self, name: str) -> list[str]:
        return [item.strip() for item in self.optional(name).split(",") if item.strip()]

    def problem(self, message: str) -> None:
        self._problems.append(message)

    def check(self) -> None:
        if self._problems:
            raise ImproperlyConfigured("Environment: " + "; ".join(self._problems))


@dataclass(frozen=True, slots=True)
class Sentry:
    """A project at Sentry. The key can only send errors, never read them."""

    key: str = field(repr=False)
    host: str
    project: str


def sentry_from_url(env: Env, name: str) -> Sentry | None:
    value = env.optional(name)
    if not value:
        return None
    match = SENTRY_ADDRESS.fullmatch(value)
    if not match:
        env.problem(f"{name} must be the DSN of a project at Sentry in the US")
        return None
    return Sentry(key=match[1], host=match[2], project=match[3])


def carriers_from(env: Env) -> list[Carrier]:
    """EMAIL_CARRIERS names the companies in order. Each has its own key, EMAIL_KEY_BREVO or EMAIL_KEY_MAILJET."""
    names = env.items("EMAIL_CARRIERS")
    if not names:
        return []
    if len(set(names)) != len(names) or not set(names) <= KNOWN.keys():
        env.problem(f"EMAIL_CARRIERS must name each company once: {', '.join(KNOWN)}")
        return []
    sender = env.required("EMAIL_FROM")
    if not EMAIL_ADDRESS.fullmatch(sender):
        env.problem("EMAIL_FROM must be an address")
    keys = {name: env.required(f"EMAIL_KEY_{name.upper()}", min_length=32) for name in names}
    if any(not PLAIN.fullmatch(key) for key in keys.values() if key):
        env.problem("EMAIL_KEY_… must have only plain letters, digits and signs")
    if ":" not in keys.get("mailjet", ":"):
        env.problem("EMAIL_KEY_MAILJET must be the public and the private key, with a colon between them")
    return [KNOWN[name](sender=sender, key=key) for name, key in keys.items()]


def origins_from(env: Env, name: str) -> dict[str, str]:
    """The addresses of the website, the lender app and the console, in this order, with spaces between them."""
    origins = env.required(name).split()
    if len(origins) != len(APPS) or not all(ORIGIN.fullmatch(origin) for origin in origins):
        env.problem(f"{name} must have the https:// address of {', '.join(APPS)}, with spaces between them")
    return dict(zip(APPS, origins, strict=False))


def database_from_url(env: Env, name: str, *, pool_max_size: int) -> dict[str, Any]:
    """DATABASES['default'] from a postgresql:// address: Supabase's transaction pooler, user credteller_api.

    The server's certificate and name are always checked (sslmode=verify-full), so nothing in between can pose as the
    database. Prepared statements stay off because the pooler shares connections between requests.
    """
    url = env.required(name)
    if not url:
        return {}
    parts = urlsplit(url)
    if parts.scheme not in {"postgres", "postgresql"} or not parts.hostname or not parts.path.strip("/"):
        env.problem(f"{name} must be a postgresql://user:password@host:port/database address")
        return {}
    user = unquote(parts.username or "")
    # The pooler's user is credteller_api.<project ref>. Any other user could go around the access rules.
    if user.split(".", 1)[0] != "credteller_api":
        env.problem(f"{name} must sign in as credteller_api")
    local = parts.hostname in {"127.0.0.1", "localhost", "::1"}
    tls: dict[str, str] = {"sslmode": "prefer"}
    if not local:
        if dict(parse_qsl(parts.query)).get("sslmode", "verify-full") != "verify-full":
            env.problem(f"{name} must not ask for a weaker sslmode than verify-full")
        if parts.port != TRANSACTION_POOLER_PORT:
            env.problem(f"{name} must use the transaction pooler (port {TRANSACTION_POOLER_PORT})")
        tls = {"sslmode": "verify-full", "sslrootcert": str(SUPABASE_ROOT_CERTIFICATE)}
    return {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": unquote(parts.path.lstrip("/")),
        "USER": user,
        "PASSWORD": unquote(parts.password or ""),
        "HOST": parts.hostname,
        "PORT": str(parts.port or 5432),
        "CONN_MAX_AGE": 0,
        "ATOMIC_REQUESTS": False,
        "OPTIONS": {
            **tls,
            "connect_timeout": 5,
            "application_name": "credteller-api",
            "prepare_threshold": None,
            "pool": {"min_size": 0, "max_size": pool_max_size, "timeout": 5, "max_idle": 60, "max_lifetime": 1800},
        },
    }

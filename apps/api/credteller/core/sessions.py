"""Who is signed in (docs/architecture/sign-in.md). The browser holds a random token, and the database only its hash."""

from __future__ import annotations

import hashlib
import json
import re

from django.http import HttpRequest

from credteller.core.access import Person, Right, StaffFeature, in_the_plan, levels_now
from credteller.core.db import Caller, Role, execute, request_transaction

# With `__Host-` a browser takes it only over HTTPS and gives it back only to the app that set it.
COOKIE = "__Host-ct"
_TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")  # 256 bits, as Python's secrets.token_urlsafe(32) writes them.
_WHO_IS_IT = "select session_id, actor_id, company_id, in_charge, levels, rights from private.who_is_it(%s, %s)"
_HOLD_SESSION = "select private.hold_session()"
_IS_CONFIRMED = "select private.is_confirmed()"
_KINDS = {Role.LENDER: "lender", Role.STAFF: "staff"}


def token_hash(token: str) -> bytes:
    """Fast on purpose: nobody can guess 256 random bits, so there is nothing to slow down."""
    return hashlib.sha256(token.encode()).digest()


def token_in(request: HttpRequest, cookie: str = COOKIE) -> str | None:
    """The token in one of our cookies, by its exact name.

    Not from Django's request.COOKIES: that strips every kind of space from a name, so a cookie that a browser lets
    another site of our domain set would pass for this one. A browser never sends this name twice, so two are nobody's.
    """
    pairs = (pair.strip(" \t").partition("=") for pair in request.META.get("HTTP_COOKIE", "").split(";"))
    found = [value for name, _, value in pairs if name == cookie]
    return found[0] if len(found) == 1 and _TOKEN.fullmatch(found[0]) else None


def hold_session() -> bool:
    """Is this person still signed in? If so, signing out and turning them off wait until this transaction ends."""
    return bool(execute(_HOLD_SESSION)[0][0])


def is_confirmed() -> bool:
    """Did this person prove who they are in the last 10 minutes, by signing in or when they were asked again?"""
    return bool(execute(_IS_CONFIRMED)[0][0])


def who_is_it(request: HttpRequest, role: Role) -> Person | None:
    """The person whose token this is, if they are of this kind and still signed in."""
    token = token_in(request)
    if token is None:
        return None
    with request_transaction(Caller()):
        found = execute(_WHO_IS_IT, (_KINDS[role], token_hash(token)))
    if not found:
        return None
    [(session_id, actor_id, company_id, in_charge, levels, rights)] = found
    features = in_the_plan(company_id) if role is Role.LENDER else frozenset(StaffFeature)
    return Person(
        caller=Caller(role=role, actor_id=actor_id, company_id=company_id, session_id=session_id),
        in_charge=in_charge,
        levels=levels_now(features, json.loads(levels), in_charge=in_charge),
        rights=frozenset(Right(right) for right in rights),
    )

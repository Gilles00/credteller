"""Passwords of owners and of staff: what one must have, and what is kept of it (docs/architecture/sign-in.md).

All of this is slow, on purpose or because another company is asked, so it runs outside any transaction.
"""

from __future__ import annotations

import hashlib
import unicodedata
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from http import HTTPStatus
from http.client import HTTPException, HTTPSConnection
from threading import BoundedSemaphore
from uuid import UUID

import structlog
from django.contrib.auth.hashers import Argon2PasswordHasher

from credteller.core.deadline import within
from credteller.core.errors import ApiError

LONGEST = 200
SHORTEST = {"lender": 8, "staff": 12}
_LEAKS = "api.pwnedpasswords.com"
_LEAKS_SECONDS = 3
_MOST_BYTES = 262_144  # An answer has about 1,000 lines of 40 characters.

log = structlog.get_logger("credteller.passwords")


class Hasher(Argon2PasswordHasher):
    """Django's own, with less memory for each: many people sign in on one small server. Still above what OWASP asks:
    https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
    """

    time_cost = 2
    memory_cost = 47_104
    parallelism = 1


_HASHER = Hasher()
# Each takes 46 MB while it works. More at once than this aren't done sooner, and could use up the memory of the server.
_ROOM = BoundedSemaphore(4)
_ROOM_SECONDS = 5


def _plain(password: str) -> str:
    """The same letters are the same password, whatever keyboard wrote them."""
    return unicodedata.normalize("NFKC", password)


@contextmanager
def _room() -> Iterator[None]:
    """A place, or a clear answer when too many wait for one."""
    if not _ROOM.acquire(timeout=_ROOM_SECONDS):
        log.warning("no_room_for_a_password")
        raise ApiError("UNAVAILABLE")
    try:
        yield
    finally:
        _ROOM.release()


def hash_of(password: str) -> str:
    with _room():
        return _HASHER.encode(_plain(password), _HASHER.salt())


def _is_of(password: str, kept: str) -> bool:
    with _room():
        return _HASHER.verify(_plain(password), kept)


def which(password: str, known: Sequence[tuple[UUID, str]]) -> list[UUID]:
    """Which of these it is. With none to compare it takes as long: the same work, for nothing.

    An address has one password, also when it owns two businesses, so the same hash is looked at once. UNAVAILABLE when
    there is no room to look: then nobody learned anything.
    """
    if not known:
        hash_of(password)
    right = {kept: _is_of(password, kept) for kept in {kept for _, kept in known}}
    return [number for number, kept in known if right[kept]]


def check_new(kind: str, password: str) -> None:
    """Refuses a new password that is too easy (Figma, Lender sign-up 19), or known from a leak."""
    plain = _plain(password)
    length = min(len(plain), len(password))  # One sign can stand for a whole sentence, and stays one sign.
    missing = [
        words
        for fine, words in (
            (length >= SHORTEST[kind], f"At least {SHORTEST[kind]} characters."),
            (any(char.isdecimal() for char in plain), "At least one number."),
            (any(char.isalpha() for char in plain), "At least one letter."),
        )
        if not fine
    ]
    if missing:
        raise ApiError("VALIDATION_FAILED", fields={"password": missing})
    try:
        leaked = within(_LEAKS_SECONDS, lambda: _is_leaked(plain))
    except (HTTPException, OSError, ValueError) as problem:
        # Never one that is known from a leak, so without an answer there is no new password. It can be tried again.
        log.warning("leaks_not_known", error=type(problem).__name__)
        raise ApiError("UNAVAILABLE") from problem
    if leaked:
        raise ApiError("LEAKED_PASSWORD")


def _is_leaked(password: str) -> bool:
    """https://haveibeenpwned.com/API/v3#PwnedPasswords. It gets five characters of the hash, which about a thousand
    leaked passwords share, and we look for ours in its answer. With padding its length tells nothing either.
    """
    digest = hashlib.sha1(password.encode(), usedforsecurity=False).hexdigest().upper()
    connection = HTTPSConnection(_LEAKS, timeout=_LEAKS_SECONDS)
    try:
        connection.request("GET", f"/range/{digest[:5]}", headers={"Add-Padding": "true"})
        answer = connection.getresponse()
        if answer.status != HTTPStatus.OK:
            raise ValueError(answer.status)
        lines = answer.read(_MOST_BYTES).decode("ascii").splitlines()
    finally:
        connection.close()
    if not lines:
        raise ValueError("an empty answer")
    # A line that is only there as padding has a count of 0.
    return any(line.partition(":")[0] == digest[5:] and line.partition(":")[2].strip() != "0" for line in lines)

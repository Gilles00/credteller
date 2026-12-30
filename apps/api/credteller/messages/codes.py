"""The code and the link in an email, worked out from an id with the server's own key.

So neither is ever stored, put in a queue or logged, and a message that has to be sent again has the same code. Someone
who knows only the id, for example from a copy of the database, can't work them out.

Both belong to one kind of message: an invitation's code is no good for signing in.
"""

from __future__ import annotations

import hmac
from base64 import b64decode, urlsafe_b64encode
from uuid import UUID

from django.conf import settings
from django.utils.crypto import salted_hmac

_DIGITS = 6
_ID_BYTES = 16


def _proof(what: str, kind: str, secret_id: UUID, key: str | bytes) -> bytes:
    return salted_hmac(f"credteller.messages.{what}.{kind}", secret_id.bytes, secret=key, algorithm="sha256").digest()


def _code(kind: str, secret_id: UUID, key: str | bytes) -> str:
    return str(int.from_bytes(_proof("code", kind, secret_id, key)) % 10**_DIGITS).zfill(_DIGITS)


def _keys() -> list[str | bytes]:
    """Two while the key is being changed. Each one is tried every time, so that the time tells nothing."""
    return [settings.SECRET_KEY, *settings.SECRET_KEY_FALLBACKS]


def code_of(kind: str, secret_id: UUID) -> str:
    return _code(kind, secret_id, settings.SECRET_KEY)


def is_code_of(kind: str, secret_id: UUID, typed: str) -> bool:
    """Only compares. Whoever asks counts the try first (docs/architecture/sign-in.md)."""
    good = [hmac.compare_digest(_code(kind, secret_id, key).encode(), typed.encode()) for key in _keys()]
    return any(good)


def token_of(kind: str, secret_id: UUID) -> str:
    """What the link carries: the id and the proof that we made it."""
    return urlsafe_b64encode(secret_id.bytes + _proof("link", kind, secret_id, settings.SECRET_KEY)).decode()


def id_in(kind: str, token: str) -> UUID | None:
    """The id in a link that we made, or None."""
    try:
        raw = b64decode(token.encode("ascii"), altchars=b"-_", validate=True)
        secret_id = UUID(bytes=raw[:_ID_BYTES])
    except ValueError:
        return None
    good = [hmac.compare_digest(_proof("link", kind, secret_id, key), raw[_ID_BYTES:]) for key in _keys()]
    return secret_id if any(good) else None

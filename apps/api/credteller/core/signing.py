"""What another part of CredTeller signed with a key that we share: HMAC-SHA-256, over a text with the time in it."""

from __future__ import annotations

import hashlib
import hmac
import time
from collections.abc import Iterable

MAX_AGE_SECONDS = 300


def is_signed(message: bytes, signature: str, keys: Iterable[str]) -> bool:
    """With any of the keys: there are two while one is being changed. Every key is tried, so the time tells nothing."""
    good = [
        hmac.compare_digest(hmac.new(key.encode(), message, hashlib.sha256).hexdigest().encode(), signature.encode())
        for key in keys
    ]
    return any(good)


def is_fresh(seconds: str) -> bool:
    try:
        return abs(time.time() - int(seconds)) <= MAX_AGE_SECONDS
    except ValueError, OverflowError:
        return False

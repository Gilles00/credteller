"""What the page gets with a right code or password, and has to give back for the next step.

The cookie of `/sign-in` stays in the browser when someone walks away, so it isn't enough by itself. This is only in
the memory of the page where that was typed, and gone with it. It is worked out from the cookie's hash with the
server's own key: nothing is stored, and neither the cookie nor a copy of the database gives it away.
"""

from __future__ import annotations

import hmac

from django.conf import settings
from django.utils.crypto import salted_hmac


def _ticket(browser: bytes, key: str | bytes) -> str:
    return salted_hmac("credteller.accounts.ticket", browser, secret=key, algorithm="sha256").hexdigest()


def ticket_of(browser: bytes) -> str:
    return _ticket(browser, settings.SECRET_KEY)


def is_ticket_of(browser: bytes, given: str) -> bool:
    # Two keys while the key is being changed. Each one is tried every time, so that the time tells nothing.
    keys = [settings.SECRET_KEY, *settings.SECRET_KEY_FALLBACKS]
    good = [hmac.compare_digest(_ticket(browser, key).encode(), given.encode()) for key in keys]
    return any(good)

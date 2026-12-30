"""Whether a request comes from a page of our own app, and not from another site that uses someone's cookie.

This takes the place of Django's form token. A browser writes both headers itself, and no page can change them.
"""

from __future__ import annotations

from collections.abc import Collection

from django.http import HttpRequest


def comes_from(request: HttpRequest, origins: Collection[str]) -> bool:
    """`Sec-Fetch-Site` when the browser sends it, which doesn't say which app it is. `Origin` does, so when it is there
    it has to be right too, and for an old browser it is enough. Neither of the two: no.
    """
    site, origin = request.headers.get("Sec-Fetch-Site"), request.headers.get("Origin")
    if origin is not None and origin not in origins:
        return False
    return origin is not None if site is None else site == "same-origin"

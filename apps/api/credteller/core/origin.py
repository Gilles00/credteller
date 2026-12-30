"""Whether a request comes from a page of our own app, and not from another site that uses someone's cookie.

This takes the place of Django's form token. A browser writes both headers itself, and no page can change them.
"""

from __future__ import annotations

from collections.abc import Collection

from django.http import HttpRequest


def comes_from(request: HttpRequest, origins: Collection[str], others: Collection[str] = ()) -> bool:
    """`Sec-Fetch-Site` when the browser sends it, and `Origin` for an old one. Neither of the two: no.

    The first doesn't say which of our apps it is, so then `Origin` may not be one of the `others`. One that isn't ours
    is the same app at another address: a preview of it.
    """
    site, origin = request.headers.get("Sec-Fetch-Site"), request.headers.get("Origin")
    if site is None:
        return origin in origins
    return site == "same-origin" and origin not in others

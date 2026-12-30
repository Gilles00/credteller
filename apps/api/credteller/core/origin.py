"""Whether a request comes from a page of our own app, and not from another site that uses someone's cookie.

This takes the place of Django's form token. A browser writes both headers itself, and no page can change them.
"""

from __future__ import annotations

from collections.abc import Collection

from django.http import HttpRequest


def comes_from(request: HttpRequest, origins: Collection[str]) -> bool:
    """`Sec-Fetch-Site` when the browser sends it, and `Origin` for an old one. Neither of the two: no."""
    site = request.headers.get("Sec-Fetch-Site")
    if site is not None:
        return site == "same-origin"
    return request.headers.get("Origin") in origins

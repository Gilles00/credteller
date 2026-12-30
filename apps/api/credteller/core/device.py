"""What someone signed in with, in words that they know: "Chrome on Android" (F57).

Only names from the two lists here leave this file. A browser can say anything of itself, so its own
words are never kept.
"""

from __future__ import annotations

from django.http import HttpRequest

# The first that fits: Edge, Opera and Samsung's browser also call themselves Chrome, and Chrome calls itself Safari.
_BROWSERS = (
    ("Edg", "Edge"),
    ("OPR/", "Opera"),
    ("Opera", "Opera"),
    ("SamsungBrowser/", "Samsung Internet"),
    ("Firefox/", "Firefox"),
    ("FxiOS/", "Firefox"),
    ("Chrome/", "Chrome"),
    ("CriOS/", "Chrome"),
    ("Safari/", "Safari"),
)
# Android calls itself Linux too, and an iPhone calls itself like Mac OS X.
_SYSTEMS = (
    ("iPhone", "iPhone"),
    ("iPad", "iPad"),
    ("Android", "Android"),
    ("Windows", "Windows"),
    ("CrOS", "Chromebook"),
    ("Macintosh", "Mac"),
    ("Linux", "Linux"),
)
_MOST = 1000


def _first(names: tuple[tuple[str, str], ...], said: str) -> str | None:
    return next((name for sign, name in names if sign in said), None)


def device_of(request: HttpRequest) -> str:
    """Empty when neither is known."""
    said = request.META.get("HTTP_USER_AGENT", "")[:_MOST]
    browser, system = _first(_BROWSERS, said), _first(_SYSTEMS, said)
    if browser and system:
        return f"{browser} on {system}"
    return browser or system or ""

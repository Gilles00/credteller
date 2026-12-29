"""The internet address that a request really comes from. A visitor can't choose it.

A browser talks to its own app, and the app passes the request on. So the API sees the app's address, and the app says
which visitor it was, with a signature that only the apps can make (packages/core/src/visitor.ts). Without a good
signature the app's word counts for nothing: the request is counted under the address that it came in from.
"""

from __future__ import annotations

import ipaddress

import structlog
from django.conf import settings
from django.http import HttpRequest

from credteller.core.signing import is_fresh, is_signed

log = structlog.get_logger("credteller.visitor")

HEADER = "HTTP_X_CREDTELLER_VISITOR"
UNKNOWN = "unknown"  # All requests without a readable address share one count, so having none is no way around it.


def _readable(text: str) -> str | None:
    """One text for each visitor. Someone with IPv6 owns a whole /64, so that is what is counted."""
    try:
        address = ipaddress.ip_address(text)
    except ValueError:
        return None
    if isinstance(address, ipaddress.IPv6Address):
        if address.ipv4_mapped:
            return str(address.ipv4_mapped)
        return str(ipaddress.ip_network((int(address), 64), strict=False))
    return str(address)


def _signed(value: str) -> str | None:
    """The address in the app's header, `<seconds>;<address>;<signature>`, or None when it can't be believed."""
    try:
        seconds, address, signature = value.split(";")
    except ValueError:
        return None
    message = f"credteller-visitor;{seconds};{address}".encode()
    if not is_signed(message, signature, settings.VISITOR_SIGNING_KEYS) or not is_fresh(seconds):
        return None
    return _readable(address)


def visitor_address(request: HttpRequest) -> str:
    value = request.META.get(HEADER)
    if value:
        address = _signed(value)
        if address:
            return address
        log.warning("visitor_not_believed")
    return _readable((request.META.get(settings.VISITOR_ADDRESS_META) or "").strip()) or UNKNOWN

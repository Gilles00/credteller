"""Middleware around every request: an id and one log line, security headers, and checks on the host and the size."""

from __future__ import annotations

import time
import uuid
from collections.abc import Callable

import structlog
from django.conf import settings
from django.core.exceptions import DisallowedHost
from django.http import HttpRequest
from django.http.response import HttpResponseBase

from credteller.core.errors import ApiError, problem_response

# A longer number is too large whatever it says, and Python refuses to read one of thousands of digits.
MOST_DIGITS = 12

# Set by credteller/wsgi.py. No visitor can: their headers all start with HTTP_.
UNREADABLE = "credteller.unreadable"

log = structlog.get_logger("credteller.request")

Handler = Callable[[HttpRequest], HttpResponseBase]

# The API answers with JSON only: nothing in it may run, be framed or be embedded.
CONTENT_SECURITY_POLICY = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=(), payment=(), usb=()"


class RequestContextMiddleware:
    """Outermost. The log line has the route's pattern, never the address, the query or the body."""

    def __init__(self, get_response: Handler) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponseBase:
        request_id = str(uuid.uuid4())
        structlog.contextvars.clear_contextvars()
        structlog.contextvars.bind_contextvars(request_id=request_id)
        started = time.perf_counter()
        try:
            response = self.get_response(request)
            response["X-Request-Id"] = request_id
            match = request.resolver_match
            log.info(
                "request",
                method=request.method,
                route=match.route if match else None,
                status=response.status_code,
                duration_ms=round((time.perf_counter() - started) * 1000, 1),
            )
            return response
        finally:
            structlog.contextvars.clear_contextvars()


class ApiHeadersMiddleware:
    def __init__(self, get_response: Handler) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponseBase:
        response = self.get_response(request)
        response["Content-Security-Policy"] = CONTENT_SECURITY_POLICY
        response["Permissions-Policy"] = PERMISSIONS_POLICY
        response["X-Frame-Options"] = "DENY"
        response.setdefault("Cache-Control", "no-store")
        return response


class RequestGuardMiddleware:
    """Refuses what can't be read, an unknown host name and a body that is too large, before any view runs."""

    def __init__(self, get_response: Handler) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponseBase:
        if request.META.get(UNREADABLE):
            return problem_response(ApiError("BAD_REQUEST"))
        try:
            request.get_host()
        except DisallowedHost:
            return problem_response(ApiError("BAD_REQUEST"))
        length = request.META.get("CONTENT_LENGTH") or "0"
        if not (length.isascii() and length.isdigit()):
            return problem_response(ApiError("BAD_REQUEST"))
        if len(length) > MOST_DIGITS or int(length) > settings.API_MAX_BODY_BYTES:
            return problem_response(ApiError("TOO_LARGE"))
        return self.get_response(request)

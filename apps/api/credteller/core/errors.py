"""Every error as application/problem+json with a fixed `code` (docs/contracts/http/openapi.yaml > ErrorCode).

An answer never carries a stack trace, SQL or an exception's own words. Those go to the logs, without personal data.
"""

from __future__ import annotations

import json
from collections.abc import Callable, Mapping
from typing import Any

import structlog
from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.core.exceptions import RequestDataTooBig, SuspiciousOperation
from django.db import DatabaseError
from django.http import Http404, HttpResponse, UnreadablePostError
from psycopg_pool import PoolTimeout
from rest_framework import exceptions
from rest_framework.response import Response

from credteller.core.problems import tell

log = structlog.get_logger("credteller.error")

# code: (status, title). Add a code to the contract first; tests/test_errors.py keeps the two lists equal.
ERRORS: dict[str, tuple[int, str]] = {
    "BAD_REQUEST": (400, "Bad request"),
    "TOO_LARGE": (413, "Too large"),
    "NOT_SIGNED_IN": (401, "Not signed in"),
    "NOT_ALLOWED": (403, "Not allowed"),
    "NOT_FOUND": (404, "Not found"),
    "METHOD_NOT_ALLOWED": (405, "Method not allowed"),
    "CONFLICT": (409, "Conflict"),
    "VALIDATION_FAILED": (422, "Some fields need a change"),
    "TOO_MANY_REQUESTS": (429, "Too many requests"),
    "LOCKED": (429, "Too many wrong tries"),
    "WRONG_PASSWORD": (422, "Wrong email or password"),
    "WRONG_CODE": (422, "Wrong code"),
    "WRONG_APP_CODE": (422, "Wrong code of the authenticator app"),
    "WRONG_OWN_PASSWORD": (422, "Wrong password of who is signed in"),
    "CODE_ENDED": (410, "This code has ended"),
    "INVITATION_ENDED": (410, "This invitation has ended"),
    "LEAKED_PASSWORD": (422, "This password is known from a leak"),
    "NOT_CONFIRMED": (403, "Asked again who this is"),
    "NO_USERS_LEFT": (409, "No users left in the plan"),
    "EMAIL_IN_USE": (409, "A user of this lender has this email"),
    "ROLE_NAME_IN_USE": (409, "A role of this lender has this name"),
    "ROLE_IN_USE": (409, "Someone has this role"),
    "TOO_MANY_ROLES": (409, "This lender has as many roles as there can be"),
    "INTERNAL": (500, "Something went wrong"),
    "UNAVAILABLE": (503, "Not available right now"),
}


class ApiError(exceptions.APIException):
    """An error with a contract code. Raise it anywhere in a request."""

    def __init__(
        self,
        code: str,
        *,
        detail: str | None = None,
        fields: Mapping[str, list[str]] | None = None,
        wait: int | None = None,
    ) -> None:
        if code not in ERRORS:
            raise ValueError(f"unknown error code {code!r}: add it to the contract first")
        self.status_code, title = ERRORS[code]
        super().__init__(detail=detail or title, code=code)
        self.code = code
        self.headers = {} if wait is None else {"Retry-After": str(wait)}
        self.body: dict[str, Any] = {"title": title, "status": self.status_code, "code": code}
        if detail:
            self.body["detail"] = detail
        if fields:
            self.body["fields"] = dict(fields)


def _words(detail: Any) -> list[str]:
    """What is wrong with a field, also when it is somewhere inside a list or an object."""
    if isinstance(detail, Mapping):
        detail = list(detail.values())
    if not isinstance(detail, list):
        return [str(detail)]
    # Each once: a long list can have the same mistake in every item.
    return list(dict.fromkeys(word for item in detail for word in _words(item)))


def _as_api_error(exc: Exception, route: str | None = None) -> ApiError:
    match exc:
        case ApiError():
            return exc
        case exceptions.ValidationError():
            detail = exc.detail
            fields = {str(name): _words(value) for name, value in detail.items()} if isinstance(detail, dict) else None
            return ApiError("VALIDATION_FAILED", fields=fields)
        case exceptions.NotAuthenticated() | exceptions.AuthenticationFailed():
            return ApiError("NOT_SIGNED_IN")
        case exceptions.PermissionDenied() | DjangoPermissionDenied():
            return ApiError("NOT_ALLOWED")
        case exceptions.NotFound() | Http404():
            return ApiError("NOT_FOUND")
        case exceptions.MethodNotAllowed():
            return ApiError("METHOD_NOT_ALLOWED")
        case RequestDataTooBig():
            return ApiError("TOO_LARGE")
        case exceptions.Throttled():
            return ApiError("TOO_MANY_REQUESTS")
        case (
            exceptions.ParseError()
            | exceptions.UnsupportedMediaType()
            | exceptions.NotAcceptable()
            | UnreadablePostError()
            | SuspiciousOperation()  # Django's word for a request that nobody sends by accident.
        ):
            return ApiError("BAD_REQUEST")
        case DatabaseError() | PoolTimeout():
            # The class only: a database message can quote a person's data.
            log.error("database_error", error=type(exc).__name__, cause=type(exc.__cause__).__name__)
            tell(exc, "database_error", route=route)
            return ApiError("UNAVAILABLE")
        case _:
            log.error("unhandled_error", error=type(exc).__name__)
            tell(exc, "unhandled_error", route=route)
            return ApiError("INTERNAL")


def exception_handler(exc: Exception, context: Mapping[str, Any]) -> Response:
    match = getattr(context.get("request"), "resolver_match", None)
    error = _as_api_error(exc, match.route if match else None)
    return Response(
        error.body, status=error.status_code, headers=error.headers, content_type="application/problem+json"
    )


def outside_a_view(code: str) -> Callable[..., HttpResponse]:
    """What Django calls for an error that no view answered, in place of its own page (credteller/urls.py)."""
    return lambda _request, *_args, **_kwargs: problem_response(ApiError(code))


def problem_response(error: ApiError) -> HttpResponse:
    """The same answer from middleware, before Django REST framework runs."""
    return HttpResponse(json.dumps(error.body), status=error.status_code, content_type="application/problem+json")

"""The base of every endpoint. An endpoint must say who may open it and how often, or the app doesn't start."""

from __future__ import annotations

from collections.abc import Callable
from enum import StrEnum
from typing import Any, ClassVar

from django.db import DatabaseError
from django.http import HttpRequest
from django.http.response import HttpResponseBase
from drf_spectacular.utils import OpenApiResponse
from psycopg_pool import PoolTimeout
from rest_framework.exceptions import MethodNotAllowed
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from credteller.core.db import Caller, request_transaction
from credteller.core.errors import ApiError
from credteller.core.idempotency import once
from credteller.core.limits import Limit, count_person, count_visitor
from credteller.core.permissions import DenyAll
from credteller.core.visitor import visitor_address

CHANGES = frozenset({"post", "put", "patch", "delete"})
TOO_MANY = OpenApiResponse(description="Too many requests. Retry-After says how many seconds to wait")


class Access(StrEnum):
    PUBLIC = "public"
    LENDER = "lender"
    BORROWER = "borrower"
    STAFF = "staff"
    CLOCK = "clock"  # Nobody's session: a call that the database signed (credteller/core/jobs.py).


class ApiView(APIView):
    """Runs the handler inside the request's one transaction, as the person who sent it."""

    access: ClassVar[Access]
    limit: ClassVar[Limit]
    uses_database: ClassVar[bool] = True
    # For an endpoint that takes only something small, so that nobody can make it read something large.
    most_bytes: ClassVar[int | None] = None
    # Something that changes needs an Idempotency-Key, and its answer is kept for a while. Where that can't be, say here
    # why sending it twice does no harm: for a visitor, who has no kept answers, and where the answer holds a secret.
    safe_twice: ClassVar[str | None] = None

    def __init_subclass__(cls, **kwargs: Any) -> None:
        super().__init_subclass__(**kwargs)
        if "access" not in cls.__dict__:
            raise TypeError(f"{cls.__name__} must say who may open it: access = Access.…")
        signed_in = cls.access not in {Access.PUBLIC, Access.CLOCK}
        limit = getattr(cls, "limit", None)
        if not isinstance(limit, Limit):
            raise TypeError(f"{cls.__name__} must name its limit: limit = Limit(…)")
        if (signed_in and limit.per_user is None) or (cls.access is Access.LENDER and limit.per_lender is None):
            raise TypeError(f"{cls.__name__} must count each user too, and each lender when lenders open it")
        if cls.access is not Access.PUBLIC and not cls.uses_database:
            raise TypeError(f"{cls.__name__} needs the database: without it nobody knows who asks")
        changes = any(hasattr(cls, method) for method in CHANGES)
        if changes and not cls.safe_twice and not signed_in:
            raise TypeError(f"{cls.__name__} can't keep its answers: say in safe_twice why sending twice does no harm")
        # Also closed for the clock: its endpoint opens itself, once it has checked the signature.
        cls.permission_classes = [AllowAny] if cls.access is Access.PUBLIC else [DenyAll]

    def caller(self, _request: Request) -> Caller:
        if self.access is Access.PUBLIC:
            return Caller()
        raise ApiError("NOT_SIGNED_IN")  # M1 reads the session here, and checks role, plan and branch before once().

    def _count_visitor(self, request: HttpRequest) -> None:
        try:
            count_visitor(self.limit, visitor_address(request))
        except DatabaseError, PoolTimeout:
            # Without the database there is no count, and no answer. Only an endpoint that works without it goes on.
            if self.uses_database:
                raise

    def _answer(self, request: Request, handler: Callable[..., Response]) -> Response:
        if not self.uses_database or self.access is Access.CLOCK:  # Background work has a transaction for each piece.
            return handler(request, *self.args, **self.kwargs)
        caller = self.caller(request)
        count_person(self.limit, caller)
        with request_transaction(caller):
            if (request.method or "").lower() in CHANGES and not self.safe_twice:
                return once(request._request, lambda: handler(request, *self.args, **self.kwargs))
            return handler(request, *self.args, **self.kwargs)

    def dispatch(self, request: HttpRequest, *args: Any, **kwargs: Any) -> HttpResponseBase:
        self.args, self.kwargs = args, kwargs
        drf_request = self.initialize_request(request, *args, **kwargs)
        self.request, self.headers = drf_request, self.default_response_headers
        try:
            method = (drf_request.method or "").lower()
            handler = getattr(self, method, None) if method in self.http_method_names else None
            if handler is None:
                raise MethodNotAllowed(drf_request.method or "")
            # All of the body, before the first query: from then on this request holds one of the few connections to the
            # database, and a phone that sends slowly must not keep it from others.
            if self.most_bytes is not None and len(request.body) > self.most_bytes:
                raise ApiError("TOO_LARGE")
            _ = request.body
            self._count_visitor(request)
            self.initial(drf_request, *args, **kwargs)
            response = self._answer(drf_request, handler)
        except Exception as exc:  # noqa: BLE001 - every error becomes one problem+json answer
            response = self.handle_exception(exc)
        self.response = self.finalize_response(drf_request, response, *args, **kwargs)
        return self.response

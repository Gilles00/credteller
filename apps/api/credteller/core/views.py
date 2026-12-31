"""The base of every endpoint. It must say who may open it, what they need and how often, or the app doesn't start."""

from __future__ import annotations

from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from enum import StrEnum
from typing import Any, ClassVar

from django.conf import settings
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

from credteller.core.access import Feature, Need, Needs, Only, Person, Right, StaffFeature, by_method
from credteller.core.db import Caller, Role, coming_from, request_transaction
from credteller.core.device import device_of
from credteller.core.errors import ApiError
from credteller.core.idempotency import once
from credteller.core.limits import Limit, count_person, count_visitor
from credteller.core.origin import comes_from
from credteller.core.permissions import DenyAll
from credteller.core.sessions import hold_session, is_confirmed, who_is_it
from credteller.core.visitor import UNKNOWN, visitor_address

CHANGES = frozenset({"post", "put", "patch", "delete"})
NOT_SIGNED_IN = OpenApiResponse(description="Nobody is signed in, or not any more")
NOT_ALLOWED = OpenApiResponse(description="Not with this role, or not from this app")
NOT_JSON = OpenApiResponse(description="A body that isn't JSON")
TOO_MANY = OpenApiResponse(description="Too many requests. Retry-After says how many seconds to wait")


class Access(StrEnum):
    PUBLIC = "public"
    LENDER = "lender"
    BORROWER = "borrower"
    STAFF = "staff"
    CLOCK = "clock"  # Nobody's session: a call that the database signed (credteller/core/jobs.py).


# Who has an account here so far. Borrowers follow in M11, and until then theirs stay closed.
SIGNED_IN = {Access.LENDER: Role.LENDER, Access.STAFF: Role.STAFF}
# The app of each kind of person (settings.APP_ORIGINS). A visitor can be in any of the three.
APPS = {Access.LENDER: ("lender",), Access.STAFF: ("console",), Access.BORROWER: ("web",)}
# What each kind of person can be given. Both have a feature "network", so one of the wrong kind would look right.
KINDS: Mapping[Access, tuple[type, ...]] = {Access.LENDER: (Feature,), Access.STAFF: (StaffFeature, Right)}


def _method(request: Request) -> str:
    """Whoever may get something may also ask for only its headers."""
    method = (request.method or "").lower()
    return "get" if method == "head" else method


class ApiView(APIView):
    """Runs the handler inside the request's one transaction, as the person who sent it."""

    access: ClassVar[Access]
    limit: ClassVar[Limit]
    # What someone needs for each method (credteller/core/access.py).
    needs: ClassVar[Mapping[str, Need]] = by_method()
    uses_database: ClassVar[bool] = True
    # For an endpoint that takes only something small, so that nobody can make it read something large.
    most_bytes: ClassVar[int | None] = None
    # Something that changes needs an Idempotency-Key, and its answer is kept for a while. Where that can't be, say here
    # why sending it twice does no harm: for a visitor, who has no kept answers, and where the answer holds a secret.
    safe_twice: ClassVar[str | None] = None
    # An endpoint that has to save one thing before it looks at the next, or that works for a while on something else,
    # opens its own transactions, and says here why. For someone who is signed in only with self.transaction().
    own_transactions: ClassVar[str | None] = None
    # A change is only taken from a page of our own app. Where that can't be, say here why another site can do no harm.
    from_anywhere: ClassVar[str | None] = None
    # For a visitor's endpoint that belongs to one app: its name in settings.APP_ORIGINS. Without it, each may ask.
    only_app: ClassVar[str | None] = None

    # The methods that do something important (docs/architecture/sign-in.md, The second step): who didn't prove who they
    # are in the last 10 minutes hears NOT_CONFIRMED, and does that first.
    asks_again: ClassVar[frozenset[str]] = frozenset()

    # Only for what signs oneself out: it takes away the session that every other request holds on to. The work itself
    # has to look whether the session is still there (private.drop_app).
    ends_session: ClassVar[bool] = False

    person: Person  # Who is signed in. Not there for a visitor.
    visitor: str = ""  # The internet address, for the record. Empty: not known, or the clock.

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
        if cls.asks_again and not signed_in:
            raise TypeError(f"{cls.__name__} can't ask again who someone is: nobody is signed in")
        if not cls.asks_again <= set(cls.needs):
            raise TypeError(f"{cls.__name__} asks again for a method that it doesn't have")
        if cls.own_transactions and cls.access is Access.CLOCK:
            raise TypeError(f"{cls.__name__} has a transaction for each piece of work already")
        changes = any(hasattr(cls, method) for method in CHANGES)
        # An answer is kept in the same transaction as the work, so with more than one it can't be.
        if changes and not cls.safe_twice and (not signed_in or cls.own_transactions):
            raise TypeError(f"{cls.__name__} can't keep its answers: say in safe_twice why sending twice does no harm")
        cls._check_needs()
        # Open for who has an account, because _answer looks at the session and the role before the handler runs. Closed
        # for the clock: its endpoint opens itself, once it has checked the signature.
        cls.permission_classes = [AllowAny] if cls.access in {Access.PUBLIC, *SIGNED_IN} else [DenyAll]

    @classmethod
    def _check_needs(cls) -> None:
        methods = {method for method in ("get", *CHANGES) if hasattr(cls, method)}
        if set(cls.needs) != (methods if cls.access not in {Access.PUBLIC, Access.CLOCK} else set()):
            raise TypeError(f"{cls.__name__} must say what each of its methods needs: needs = by_method(get=…)")
        for need in cls.needs.values():
            what = need.feature if isinstance(need, Needs) else need
            if not isinstance(what, (Only, *KINDS.get(cls.access, ()))):
                raise TypeError(f"{cls.__name__} needs {what!r}, which nobody who opens it can have")

    def caller(self, request: Request) -> Caller:
        person = who_is_it(request._request, SIGNED_IN[self.access])
        if person is None:
            raise ApiError("NOT_SIGNED_IN")
        self.person = person
        return person.caller

    def _check_role(self, method: str) -> None:
        need = self.needs.get(method)
        if need is None:
            raise MethodNotAllowed(method)
        if not self.person.may(need):
            raise ApiError("NOT_ALLOWED")

    def _check_origin(self, request: HttpRequest) -> None:
        if self.access is Access.CLOCK or self.from_anywhere:
            return
        apps = (self.only_app,) if self.only_app else APPS.get(self.access, settings.APP_ORIGINS)
        mine = {settings.APP_ORIGINS[app] for app in apps}
        if not comes_from(request, mine, set(settings.APP_ORIGINS.values()) - mine):
            raise ApiError("NOT_ALLOWED")

    def _count_visitor(self, request: HttpRequest) -> None:
        address = visitor_address(request)
        self.visitor = "" if address == UNKNOWN else address
        try:
            count_visitor(self.limit, address)
        except DatabaseError, PoolTimeout:
            # Without the database there is no count, and no answer. Only an endpoint that works without it goes on.
            if self.uses_database:
                raise

    @contextmanager
    def transaction(self) -> Iterator[None]:
        """As the person who sent this, holding their session for as long as it takes. Looked at each time, because they
        can be signed out in between.
        """
        with request_transaction(self.person.caller):
            if not self.ends_session and not hold_session():
                raise ApiError("NOT_SIGNED_IN")
            yield

    def _check_confirmed(self, method: str) -> None:
        """Once, before the handler does anything: the 10 minutes may end while it works."""
        if method in self.asks_again and not is_confirmed():
            raise ApiError("NOT_CONFIRMED")

    def _answer(self, request: Request, handler: Callable[..., Response]) -> Response:
        # Background work has a transaction for each piece.
        if not self.uses_database or self.access is Access.CLOCK:
            return handler(request, *self.args, **self.kwargs)
        if self.access is Access.PUBLIC:
            if self.own_transactions:
                return handler(request, *self.args, **self.kwargs)
            with request_transaction(Caller()):
                return handler(request, *self.args, **self.kwargs)
        method = _method(request)
        count_person(self.limit, self.caller(request))
        self._check_role(method)
        if self.own_transactions:
            if method in self.asks_again:
                with self.transaction():
                    self._check_confirmed(method)
            return handler(request, *self.args, **self.kwargs)
        with self.transaction():
            self._check_confirmed(method)
            if method in CHANGES and not self.safe_twice:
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
            if method in CHANGES:
                self._check_origin(request)
            # All of the body, before the first query: from then on this request holds one of the few connections to the
            # database, and a phone that sends slowly must not keep it from others.
            if self.most_bytes is not None and len(request.body) > self.most_bytes:
                raise ApiError("TOO_LARGE")
            body = request.body
            if body and method in CHANGES and request.content_type != "application/json":
                raise ApiError("BAD_REQUEST")
            self._count_visitor(request)
            self.initial(drf_request, *args, **kwargs)
            with coming_from(self.visitor, device_of(request)):
                response = self._answer(drf_request, handler)
        except Exception as exc:  # noqa: BLE001 - every error becomes one problem+json answer
            response = self.handle_exception(exc)
        self.response = self.finalize_response(drf_request, response, *args, **kwargs)
        return self.response

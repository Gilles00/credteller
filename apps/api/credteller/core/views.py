"""The base of every endpoint. An endpoint must say who may open it, or the app doesn't start."""

from __future__ import annotations

from enum import StrEnum
from typing import Any, ClassVar

from django.http import HttpRequest
from django.http.response import HttpResponseBase
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.views import APIView

from credteller.core.db import Caller, request_transaction
from credteller.core.errors import ApiError
from credteller.core.permissions import DenyAll


class Access(StrEnum):
    PUBLIC = "public"
    LENDER = "lender"
    BORROWER = "borrower"
    STAFF = "staff"


class ApiView(APIView):
    """Runs the handler inside the request's one transaction, as the person who sent it."""

    access: ClassVar[Access]
    uses_database: ClassVar[bool] = True

    def __init_subclass__(cls, **kwargs: Any) -> None:
        super().__init_subclass__(**kwargs)
        if "access" not in cls.__dict__:
            raise TypeError(f"{cls.__name__} must say who may open it: access = Access.…")
        cls.permission_classes = [AllowAny] if cls.access is Access.PUBLIC else [DenyAll]

    def caller(self, _request: Request) -> Caller:
        if self.access is Access.PUBLIC:
            return Caller()
        raise ApiError("NOT_SIGNED_IN")  # M1 reads the session here.

    def dispatch(self, request: HttpRequest, *args: Any, **kwargs: Any) -> HttpResponseBase:
        self.args, self.kwargs = args, kwargs
        drf_request = self.initialize_request(request, *args, **kwargs)
        self.request, self.headers = drf_request, self.default_response_headers
        try:
            self.initial(drf_request, *args, **kwargs)
            method = (drf_request.method or "").lower()
            handler = getattr(self, method, None) if method in self.http_method_names else None
            handler = handler or self.http_method_not_allowed
            if self.uses_database:
                with request_transaction(self.caller(drf_request)):
                    response = handler(drf_request, *args, **kwargs)
            else:
                response = handler(drf_request, *args, **kwargs)
        except Exception as exc:  # noqa: BLE001 - every error becomes one problem+json answer
            response = self.handle_exception(exc)
        self.response = self.finalize_response(drf_request, response, *args, **kwargs)
        return self.response

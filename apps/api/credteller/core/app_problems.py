"""POST /v1/problems: an app tells that something broke in it. Public: an app can also break before anyone signs in."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.core.limits import Limit, address_code
from credteller.core.problems import tell_from_app
from credteller.core.views import TOO_MANY, Access, ApiView
from credteller.core.visitor import visitor_address

FILE = r"\A\.next/(static|server)/[A-Za-z0-9_~@./\[\]-]+\.js\Z"


class OnlyTheseFields(serializers.Serializer[dict[str, Any]]):
    """Refuses a field that it doesn't know. Otherwise an app could send something private, and nobody would notice."""

    def to_internal_value(self, data: Any) -> Any:
        if isinstance(data, Mapping) and set(data) - set(self.fields):
            raise serializers.ValidationError({"unknown": ["Only the fields of the contract."]})
        return super().to_internal_value(data)


class ShortList(serializers.ListField):
    """Counts first. Django REST framework looks at every item before it says that there are too many."""

    def to_internal_value(self, data: Any) -> Any:
        if isinstance(data, list) and self.max_length is not None and len(data) > self.max_length:
            raise serializers.ValidationError(["Too many."])
        return super().to_internal_value(data)


# Without these words the answer repeats what was sent.
NOT_ONE = {"invalid_choice": "Not one of the choices."}


class PlaceSerializer(OnlyTheseFields):
    file = serializers.RegexField(FILE, max_length=200, trim_whitespace=False)
    line = serializers.IntegerField(min_value=1, max_value=10_000_000)
    column = serializers.IntegerField(min_value=1, max_value=100_000_000)


class AppProblemSerializer(OnlyTheseFields):
    app = serializers.ChoiceField(choices=["web", "lender", "console"], error_messages=NOT_ONE)
    side = serializers.ChoiceField(choices=["browser", "server"], error_messages=NOT_ONE)
    kind = serializers.RegexField(r"\A[A-Za-z]{1,40}\Z", trim_whitespace=False)
    places = ShortList(child=PlaceSerializer(), max_length=20)


class AppProblemView(ApiView):
    access = Access.PUBLIC
    limit = Limit("app_problem", per_address=10)
    most_bytes = 16_384  # Twenty places need 6,000.
    # No transaction around it: nothing of the database is held while Sentry answers.
    uses_database = False
    safe_twice = "the same problem is passed on at most twice an hour, and nothing is kept"

    @extend_schema(
        operation_id="tellProblem",
        request=AppProblemSerializer,
        responses={
            204: None,
            400: OpenApiResponse(description="Not JSON"),
            413: OpenApiResponse(description="More than 16 KB"),
            422: OpenApiResponse(description="A field is missing, wrong or unknown"),
            429: TOO_MANY,
        },
        auth=[],
    )
    def post(self, request: Request) -> Response:
        told = AppProblemSerializer(data=request.data)
        told.is_valid(raise_exception=True)
        problem = told.validated_data
        places = [(place["file"], place["line"], place["column"]) for place in problem["places"]]
        tell_from_app(
            problem["app"],
            problem["side"],
            problem["kind"],
            places,
            visitor=address_code(visitor_address(request._request)),
        )
        return Response(status=204)

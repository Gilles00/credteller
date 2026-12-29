"""POST /v1/problems: an app tells that something broke in it. Public: an app can also break before anyone signs in."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.core.limits import Limit
from credteller.core.problems import tell_from_app
from credteller.core.views import TOO_MANY, Access, ApiView

FILE = r"\A\.next/(static|server)/[A-Za-z0-9_~./\[\]-]+\.js\Z"


class OnlyTheseFields(serializers.Serializer[dict[str, Any]]):
    """Refuses a field that it doesn't know. Otherwise an app could send something private, and nobody would notice."""

    def to_internal_value(self, data: Any) -> Any:
        if isinstance(data, Mapping) and set(data) - set(self.fields):
            raise serializers.ValidationError({"unknown": ["Only the fields of the contract."]})
        return super().to_internal_value(data)


class PlaceSerializer(OnlyTheseFields):
    file = serializers.RegexField(FILE, max_length=200, trim_whitespace=False)
    line = serializers.IntegerField(min_value=1, max_value=10_000_000)
    column = serializers.IntegerField(min_value=1, max_value=100_000_000)


class AppProblemSerializer(OnlyTheseFields):
    app = serializers.ChoiceField(choices=["web", "lender", "console"])
    side = serializers.ChoiceField(choices=["browser", "server"])
    kind = serializers.RegexField(r"\A[A-Za-z]{1,40}\Z", trim_whitespace=False)
    places = serializers.ListField(child=PlaceSerializer(), max_length=20)


class AppProblemView(ApiView):
    access = Access.PUBLIC
    limit = Limit("app_problem", per_address=10)
    # No transaction around it: nothing of the database is held while Sentry answers.
    uses_database = False
    safe_twice = "the same problem is passed on at most twice an hour, and nothing is kept"

    @extend_schema(
        operation_id="tellProblem",
        request=AppProblemSerializer,
        responses={
            204: None,
            400: OpenApiResponse(description="Not JSON"),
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
        tell_from_app(problem["app"], problem["side"], problem["kind"], places)
        return Response(status=204)

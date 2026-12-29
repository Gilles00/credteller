"""For the outside check: is this deployment alive, does it reach its database, and does background work go well?

Public, with nothing private in it.
"""

from __future__ import annotations

from django.conf import settings
from django.db import DatabaseError
from drf_spectacular.utils import extend_schema
from psycopg_pool import PoolTimeout
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.core.db import Caller, execute, request_transaction
from credteller.core.limits import HEALTH, WORK_FAILED, WORK_LATE
from credteller.core.views import TOO_MANY, Access, ApiView


class HealthSerializer(serializers.Serializer[dict[str, str]]):
    status = serializers.ChoiceField(choices=["ok", "unavailable"])
    environment = serializers.CharField()
    version = serializers.CharField()
    database = serializers.ChoiceField(choices=["ok", "unavailable"])


class HealthView(ApiView):
    access = Access.PUBLIC
    limit = HEALTH
    uses_database = False  # It opens its own transaction, so that a database problem is an answer and not an error.

    @extend_schema(
        operation_id="health", responses={200: HealthSerializer, 429: TOO_MANY, 503: HealthSerializer}, auth=[]
    )
    def get(self, _request: Request) -> Response:
        try:
            with request_transaction(Caller()):
                # Fails if the switch to the public role didn't happen, so a wrong set-up can't look healthy.
                database = "ok" if execute("select current_user::text") == [("ct_public",)] else "unavailable"
        except DatabaseError, PoolTimeout:
            database = "unavailable"
        body = {
            "status": database,
            "environment": settings.APP_ENV,
            "version": settings.APP_VERSION,
            "database": database,
        }
        return Response(body, status=200 if database == "ok" else 503)


class WorkHealthSerializer(serializers.Serializer[dict[str, str]]):
    status = serializers.ChoiceField(choices=["ok", "trouble"])


def _work_health(*, trouble: bool) -> Response:
    return Response({"status": "trouble" if trouble else "ok"}, status=503 if trouble else 200)


# Two addresses, because an outside check tells only that something changed: with one, work that failed would hide that
# the clock has stopped. A database that can't be reached is a 503 too, and never "ok".
_ANSWERS = {200: WorkHealthSerializer, 429: TOO_MANY, 503: WorkHealthSerializer}


class WorkLateView(ApiView):
    access = Access.PUBLIC
    limit = WORK_LATE

    @extend_schema(operation_id="workLate", responses=_ANSWERS, auth=[])
    def get(self, _request: Request) -> Response:
        return _work_health(trouble=execute("select late from private.work_health()") != [(False,)])


class WorkFailedView(ApiView):
    access = Access.PUBLIC
    limit = WORK_FAILED

    @extend_schema(operation_id="workFailed", responses=_ANSWERS, auth=[])
    def get(self, _request: Request) -> Response:
        return _work_health(trouble=execute("select failed from private.work_health()") != [(False,)])

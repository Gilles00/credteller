"""The roles of the staff, for a main admin: which there are, making or changing one, taking one away (F29, R19).

What makes a role is in the database, with the lines of the record and the emails: private.save_staff_role and
private.take_staff_role_away. No role made here can be the one of a main admin.
"""

from __future__ import annotations

import json
import re
import unicodedata
from typing import Any
from uuid import UUID

from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.accounts.roles import SavedRoleSerializer, looks_like_itself
from credteller.accounts.sign_in import REFUSED, read
from credteller.accounts.staff import (
    CHANGE_STAFF,
    COMMON,
    STAFF,
    ReasonSerializer,
    StaffRoleSerializer,
    staff_roles,
)
from credteller.accounts.users import can_be_read
from credteller.core.access import Level, Only, Right, StaffFeature, by_method
from credteller.core.db import execute
from credteller.core.errors import ApiError
from credteller.core.fields import NOT_ONE, OnlyTheseFields, ShortList
from credteller.core.views import NOT_JSON, Access, ApiView

_SAVE = "select state, id from private.save_staff_role(%s, %s, %s::jsonb, %s::text[], %s, %s)"
_TAKE_AWAY = "select private.take_staff_role_away(%s, %s)"

TAKEN = OpenApiResponse(description="Another role has the name, someone has the role, or it was changed a moment ago")
CHANGED = {400: NOT_JSON, 409: TAKEN, **COMMON}
_ONLY_TO_SEE = frozenset({StaffFeature.NETWORK, StaffFeature.AUDIT_LOG})


class StaffRolesSerializer(serializers.Serializer[object]):
    roles = StaffRoleSerializer(many=True)


class StaffLevelsSerializer(OnlyTheseFields):
    """A level for each feature. One that isn't there is a no."""

    def get_fields(self) -> dict[str, Any]:
        return {
            feature.value: serializers.ChoiceField(
                choices=[Level.NO, Level.SEE] if feature in _ONLY_TO_SEE else list(Level),
                required=False,
                error_messages=NOT_ONE,
            )
            for feature in StaffFeature
        }


class NewStaffRoleSerializer(OnlyTheseFields):
    name = serializers.CharField(max_length=100, validators=[can_be_read, looks_like_itself])
    access = StaffLevelsSerializer()
    rights = ShortList(
        child=serializers.ChoiceField(choices=list(Right), error_messages=NOT_ONE), max_length=len(Right)
    )

    def validate_name(self, name: str) -> str:
        # Nobody can change the one of a main admin, so whoever sends its name wants another role that looks like it.
        if re.sub("[^a-z]", "", unicodedata.normalize("NFKC", name).casefold()) == "mainadmin":
            raise serializers.ValidationError("The name of another role.")
        return re.sub(r"\s+", " ", name)


class SaveStaffRoleSerializer(NewStaffRoleSerializer, ReasonSerializer):
    version = serializers.CharField(max_length=64)


def _save(role: UUID | None, given: dict[str, Any]) -> UUID:
    rights = [str(right) for right in given["rights"]]
    values = (role, given["name"], json.dumps(given["access"]), rights, given.get("reason"), given.get("version"))
    [(state, saved)] = execute(_SAVE, values)
    match state:
        case "saved":
            # The emails don't count for the main admin: taking a right away has to work at any moment. The database
            # sends each person at most one in an hour, and the codes to sign in have room of their own.
            return UUID(str(saved))
        case "name_taken":
            raise ApiError("ROLE_NAME_IN_USE")
        case "too_many":
            raise ApiError("TOO_MANY_ROLES")
        case "needs_flags":
            raise ApiError("VALIDATION_FAILED", fields={"rights": ["Needs change on flags."]})
        case _:  # Also `changed_since`: someone else changed it after the page was opened.
            raise ApiError("CONFLICT")


class StaffRolesView(ApiView):
    access = Access.STAFF
    limit = STAFF
    needs = by_method(get=Only.IN_CHARGE, post=Only.IN_CHARGE)
    most_bytes = 4096
    asks_again = frozenset({"post"})

    @extend_schema(operation_id="staffRoles", responses={200: StaffRolesSerializer, **COMMON})
    def get(self, _request: Request) -> Response:
        return Response({"roles": staff_roles()})

    @extend_schema(
        operation_id="makeStaffRole",
        request=NewStaffRoleSerializer,
        responses={201: SavedRoleSerializer, 422: REFUSED, **CHANGED},
    )
    def post(self, request: Request) -> Response:
        return Response({"id": _save(None, read(NewStaffRoleSerializer, request))}, status=201)


class SaveStaffRoleView(ApiView):
    access = Access.STAFF
    limit = CHANGE_STAFF
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 8192
    asks_again = frozenset({"post"})

    @extend_schema(
        operation_id="saveStaffRole",
        request=SaveStaffRoleSerializer,
        responses={200: SavedRoleSerializer, 422: REFUSED, **CHANGED},
    )
    def post(self, request: Request, id: UUID) -> Response:
        return Response({"id": _save(id, read(SaveStaffRoleSerializer, request))})


class TakeStaffRoleAwayView(ApiView):
    access = Access.STAFF
    limit = CHANGE_STAFF
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 8192
    asks_again = frozenset({"post"})

    @extend_schema(
        operation_id="takeStaffRoleAway", request=ReasonSerializer, responses={204: None, 422: REFUSED, **CHANGED}
    )
    def post(self, request: Request, id: UUID) -> Response:
        [(state,)] = execute(_TAKE_AWAY, (id, read(ReasonSerializer, request)["reason"]))
        if state == "in_use":
            raise ApiError("ROLE_IN_USE")
        if state != "gone":
            raise ApiError("CONFLICT")
        return Response(status=204)

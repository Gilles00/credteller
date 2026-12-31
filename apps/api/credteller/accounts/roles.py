"""The roles of a lender, for the owner: which there are, making or changing one, taking one away (R18).

What a change does to the people who have the role, and what two requests at the same moment must not both do, is in the
database, with the lines of the record: private.save_role and private.take_role_away.
"""

from __future__ import annotations

import json
import re
import unicodedata
from collections.abc import Mapping
from typing import Any
from uuid import UUID

from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.accounts.sign_in import REFUSED, read
from credteller.accounts.users import CHANGE_USERS, COMMON, USERS, access_of, can_be_read
from credteller.core.access import Feature, Level, Only, by_method, in_the_plan
from credteller.core.db import execute
from credteller.core.errors import ApiError
from credteller.core.fields import NOT_ONE, OnlyTheseFields
from credteller.core.views import NOT_JSON, Access, ApiView

_ROLES = "select id, name, levels::text, ready_made, made_from, users, users_off from private.my_roles()"
_FEATURES = "select private.my_features()"
_SAVE = "select state, id from private.save_role(%s, %s, %s::jsonb)"
_TAKE_AWAY = "select private.take_role_away(%s)"

TAKEN = OpenApiResponse(description="Another role has the name, someone has the role, or it was changed a moment ago")
CHANGED = {400: NOT_JSON, 409: TAKEN, **COMMON}

# Reports are only looked at, and approving or checking is done or not. The table refuses the others too.
_LEVELS: Mapping[Feature, list[Level]] = {
    feature: [Level.NO, Level.SEE]
    if feature is Feature.REPORTS
    else [Level.NO, Level.CHANGE]
    if feature in {Feature.APPROVE, Feature.CHECKS}
    else list(Level)
    for feature in Feature
}


_LOOK_ALIKE = frozenset({"CYRILLIC", "GREEK", "ARMENIAN", "COPTIC", "CHEROKEE", "LISU"})


class RoleSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField()
    name = serializers.CharField()
    access = serializers.DictField(child=serializers.ChoiceField(choices=list(Level)))
    ready_made = serializers.BooleanField()
    made_from = serializers.CharField(allow_null=True)
    users = serializers.IntegerField()
    users_off = serializers.IntegerField()


class RolesSerializer(serializers.Serializer[object]):
    features = serializers.ListField(child=serializers.ChoiceField(choices=list(Feature)))
    roles = RoleSerializer(many=True)


class LevelsSerializer(OnlyTheseFields):
    """A level for each feature. One that isn't there is a no."""

    def get_fields(self) -> dict[str, Any]:
        return {
            feature.value: serializers.ChoiceField(choices=levels, required=False, error_messages=NOT_ONE)
            for feature, levels in _LEVELS.items()
        }


def looks_like_itself(name: str) -> None:
    """Without signs that nobody sees. Otherwise there could be a second "Owner" that isn't the owner."""
    # Nor with letters of two alphabets that look the same, such as an "a" that is a Cyrillic one.
    alphabets = {
        unicodedata.name(char, "").split()[0] for char in unicodedata.normalize("NFKC", name) if char.isalpha()
    }
    if "\u200c" in name or "\u200d" in name or ("LATIN" in alphabets and alphabets & _LOOK_ALIKE):
        raise serializers.ValidationError("Not a name on one line.")


class SaveRoleSerializer(OnlyTheseFields):
    name = serializers.CharField(max_length=100, validators=[can_be_read, looks_like_itself])
    access = LevelsSerializer()

    def validate_name(self, name: str) -> str:
        return re.sub(r"\s+", " ", name)


class SavedRoleSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField()


def _save(role: UUID | None, request: Request) -> UUID:
    given = read(SaveRoleSerializer, request)
    [(state, saved)] = execute(_SAVE, (role, given["name"], json.dumps(given["access"])))
    match state:
        case "saved":
            return UUID(str(saved))
        case "name_taken":
            raise ApiError("ROLE_NAME_IN_USE")
        case "too_many":
            raise ApiError("TOO_MANY_ROLES")
        case "not_in_plan":
            raise ApiError("VALIDATION_FAILED", fields={"access": ["Not in the plan."]})
        case _:
            raise ApiError("CONFLICT")


class RolesView(ApiView):
    access = Access.LENDER
    limit = USERS
    needs = by_method(get=Only.IN_CHARGE, post=Only.IN_CHARGE)
    most_bytes = 4096
    asks_again = frozenset({"post"})

    @extend_schema(operation_id="roles", responses={200: RolesSerializer, **COMMON})
    def get(self, _request: Request) -> Response:
        # What a role can get, and what works. The same, unless the plan is changed at this moment.
        [(features,)] = execute(_FEATURES)
        plan = in_the_plan(self.person.caller.company_id) & {Feature(feature) for feature in features}
        return Response(
            {
                "features": [feature for feature in Feature if feature in plan],
                "roles": [
                    {
                        "id": role,
                        "name": name,
                        "access": access_of(json.loads(levels), plan),
                        "ready_made": ready_made,
                        "made_from": made_from,
                        "users": users,
                        "users_off": users_off,
                    }
                    for role, name, levels, ready_made, made_from, users, users_off in execute(_ROLES)
                ],
            }
        )

    @extend_schema(
        operation_id="makeRole",
        request=SaveRoleSerializer,
        responses={201: SavedRoleSerializer, 422: REFUSED, **CHANGED},
    )
    def post(self, request: Request) -> Response:
        return Response({"id": _save(None, request)}, status=201)


class ChangeRoleView(ApiView):
    access = Access.LENDER
    limit = CHANGE_USERS
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 4096
    asks_again = frozenset({"post"})

    @extend_schema(
        operation_id="changeRole",
        request=SaveRoleSerializer,
        responses={200: SavedRoleSerializer, 422: REFUSED, **CHANGED},
    )
    def post(self, request: Request, id: UUID) -> Response:
        return Response({"id": _save(id, request)})


class TakeRoleAwayView(ApiView):
    access = Access.LENDER
    limit = CHANGE_USERS
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 2048
    asks_again = frozenset({"post"})

    @extend_schema(operation_id="takeRoleAway", request=None, responses={204: None, **CHANGED})
    def post(self, _request: Request, id: UUID) -> Response:
        [(state,)] = execute(_TAKE_AWAY, (id,))
        if state == "in_use":
            raise ApiError("ROLE_IN_USE")
        if state != "gone":
            raise ApiError("CONFLICT")
        return Response(status=204)

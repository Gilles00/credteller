"""Who is signed in, and signing out. For a lender's users and for staff apart, because nothing opens for both."""

from __future__ import annotations

from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.core.access import Feature, Level, Only, Right, StaffFeature, by_method
from credteller.core.db import execute
from credteller.core.limits import Limit
from credteller.core.sessions import COOKIE
from credteller.core.views import NOT_ALLOWED, NOT_JSON, NOT_SIGNED_IN, TOO_MANY, Access, ApiView

ME = Limit("me", per_address=600, per_user=120, per_lender=1200)
SIGN_OUT = Limit("sign_out", per_address=600, per_user=30, per_lender=600)
GONE = "the session is gone after the first, and the second finds nobody signed in"

_LENDER_ME = "select name, role, owner, business from private.lender_me()"
_BRANCHES = "select id, name from app.branch order by name, id"
_STAFF_ME = "select name, role, main_admin from private.staff_me()"
_END_SESSION = "select private.end_session()"


class BranchSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField()
    name = serializers.CharField()


class MeSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField()
    name = serializers.CharField()
    role = serializers.CharField()
    is_owner = serializers.BooleanField()
    owner = serializers.CharField()
    business = serializers.CharField()
    branches = BranchSerializer(many=True)
    access = serializers.DictField(child=serializers.ChoiceField(choices=list(Level)))


class StaffMeSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField()
    name = serializers.CharField()
    role = serializers.CharField()
    is_main_admin = serializers.BooleanField()
    main_admin = serializers.CharField()
    access = serializers.DictField(child=serializers.ChoiceField(choices=list(Level)))
    rights = serializers.ListField(child=serializers.ChoiceField(choices=list(Right)))


class MeView(ApiView):
    access = Access.LENDER
    limit = ME
    needs = by_method(get=Only.SIGNED_IN)

    @extend_schema(operation_id="me", responses={200: MeSerializer, 401: NOT_SIGNED_IN, 429: TOO_MANY})
    def get(self, _request: Request) -> Response:
        [(name, role, owner, business)] = execute(_LENDER_ME)
        return Response(
            {
                "id": self.person.caller.actor_id,
                "name": name,
                "role": role,
                "is_owner": self.person.in_charge,
                "owner": owner,
                "business": business,
                "branches": [{"id": branch, "name": called} for branch, called in execute(_BRANCHES)],
                "access": {feature: self.person.levels.get(feature, Level.NO) for feature in Feature},
            }
        )


class StaffMeView(ApiView):
    access = Access.STAFF
    limit = ME
    needs = by_method(get=Only.SIGNED_IN)

    @extend_schema(operation_id="staffMe", responses={200: StaffMeSerializer, 401: NOT_SIGNED_IN, 429: TOO_MANY})
    def get(self, _request: Request) -> Response:
        [(name, role, main_admin)] = execute(_STAFF_ME)
        return Response(
            {
                "id": self.person.caller.actor_id,
                "name": name,
                "role": role,
                "is_main_admin": self.person.in_charge,
                "main_admin": main_admin,
                "access": {feature: self.person.levels.get(feature, Level.NO) for feature in StaffFeature},
                "rights": sorted(self.person.rights),
            }
        )


SIGNED_OUT = {204: None, 400: NOT_JSON, 401: NOT_SIGNED_IN, 403: NOT_ALLOWED, 429: TOO_MANY}


def _sign_out() -> Response:
    execute(_END_SESSION)
    response = Response(status=204)
    response.delete_cookie(COOKIE, samesite="Lax")
    return response


class SignOutView(ApiView):
    access = Access.LENDER
    limit = SIGN_OUT
    needs = by_method(post=Only.SIGNED_IN)
    safe_twice = GONE
    ends_session = True

    @extend_schema(operation_id="signOut", request=None, responses=SIGNED_OUT)
    def post(self, _request: Request) -> Response:
        return _sign_out()


class StaffSignOutView(ApiView):
    access = Access.STAFF
    limit = SIGN_OUT
    needs = by_method(post=Only.SIGNED_IN)
    safe_twice = GONE
    ends_session = True

    @extend_schema(operation_id="staffSignOut", request=None, responses=SIGNED_OUT)
    def post(self, _request: Request) -> Response:
        return _sign_out()

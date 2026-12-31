"""The authenticator app of a main admin after it is set up (docs/architecture/sign-in.md, Staff).

Another main admin takes it away when the phone is lost. For oneself: another phone, and new codes to write down.
"""

from __future__ import annotations

from uuid import UUID

from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.accounts.sign_in import REFUSED, app_code, read
from credteller.accounts.staff import CHANGE_STAFF, CHANGED, COMMON, STAFF, ReasonSerializer, done
from credteller.accounts.views import GONE
from credteller.core.access import Only, by_method
from credteller.core.db import execute
from credteller.core.errors import ApiError
from credteller.core.fields import OnlyTheseFields
from credteller.core.limits import Limit
from credteller.core.sessions import COOKIE
from credteller.core.views import Access, ApiView

NEW_CODES = Limit("new_spare_codes", per_address=60, per_user=10)

_TAKE = "select private.take_app_away(%s, %s)"
_OTHER_PHONE = "select private.other_phone()"
_NEW_CODES = "select private.my_new_codes()"
_MINE = "select codes_left, codes_seen, main_admins from private.my_app()"
_SEEN = "select private.saw_my_codes(%s)"


class MyAppSerializer(serializers.Serializer[object]):
    codes_left = serializers.IntegerField()
    codes_seen = serializers.BooleanField()
    main_admins = serializers.IntegerField()


class NewCodesSerializer(serializers.Serializer[object]):
    write_down = serializers.ListField(child=serializers.CharField())


class SeenCodesSerializer(OnlyTheseFields):
    code = serializers.CharField(max_length=40)


class TakeAppAwayView(ApiView):
    access = Access.STAFF
    limit = CHANGE_STAFF
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 8192
    asks_again = frozenset({"post"})

    @extend_schema(operation_id="takeAppAway", request=ReasonSerializer, responses={204: None, 422: REFUSED, **CHANGED})
    def post(self, request: Request, id: UUID) -> Response:
        """Never refused for the number of emails: whoever has the phone could get in with it."""
        [(state,)] = execute(_TAKE, (id, read(ReasonSerializer, request)["reason"]))
        return done(state, "gone")


class MyAppView(ApiView):
    access = Access.STAFF
    limit = STAFF
    needs = by_method(get=Only.IN_CHARGE)

    @extend_schema(operation_id="myApp", responses={200: MyAppSerializer, **COMMON})
    def get(self, _request: Request) -> Response:
        [(codes_left, codes_seen, main_admins)] = execute(_MINE)
        return Response({"codes_left": codes_left, "codes_seen": codes_seen, "main_admins": main_admins})


class OtherPhoneView(ApiView):
    access = Access.STAFF
    limit = CHANGE_STAFF
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 2048
    asks_again = frozenset({"post"})
    safe_twice = GONE
    ends_session = True  # As signing out. Holding it here, it and a new password would wait for each other.

    @extend_schema(operation_id="otherPhone", request=None, responses={204: None, **CHANGED})
    def post(self, _request: Request) -> Response:
        [(state,)] = execute(_OTHER_PHONE)
        response = done(state, "gone")
        response.delete_cookie(COOKIE, samesite="Lax")
        return response


class NewSpareCodesView(ApiView):
    access = Access.STAFF
    limit = NEW_CODES
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 2048
    asks_again = frozenset({"post"})
    safe_twice = (
        "the answer holds the codes, so it isn't kept: the second makes eight others, and those are the ones that work"
    )

    @extend_schema(operation_id="newSpareCodes", request=None, responses={200: NewCodesSerializer, **CHANGED})
    def post(self, _request: Request) -> Response:
        [(codes,)] = execute(_NEW_CODES)
        if codes is None:
            raise ApiError("CONFLICT")
        return Response({"write_down": codes})


class SawSpareCodesView(ApiView):
    access = Access.STAFF
    limit = CHANGE_STAFF
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 2048

    @extend_schema(
        operation_id="sawSpareCodes", request=SeenCodesSerializer, responses={204: None, 422: REFUSED, **CHANGED}
    )
    def post(self, request: Request) -> Response:
        """With one of them, because others may have been made since they were on the page."""
        [(seen,)] = execute(_SEEN, (app_code(read(SeenCodesSerializer, request)["code"]),))
        if not seen:
            raise ApiError("CONFLICT")
        return Response(status=204)

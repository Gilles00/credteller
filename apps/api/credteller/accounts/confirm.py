"""Asking someone who is signed in once more who they are, before something important (docs/architecture/sign-in.md).

An endpoint for something important says `asks_again = True`.
"""

from __future__ import annotations

from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.accounts.passwords import LONGEST, which
from credteller.accounts.sign_in import ENDED, REFUSED, UNAVAILABLE
from credteller.core.access import Only, by_method
from credteller.core.db import execute
from credteller.core.errors import ApiError, refused
from credteller.core.fields import OnlyTheseFields
from credteller.core.limits import Limit
from credteller.core.views import NOT_ALLOWED, NOT_JSON, NOT_SIGNED_IN, TOO_MANY, Access, ApiView
from credteller.messages.codes import is_code_of

CONFIRM = Limit("confirm", per_address=600, per_user=30, per_lender=600)

_ASK_AGAIN = "select state, wait from private.ask_again()"
_TRY_AGAIN = "select state, wait, id, hash, words, can_be_right from private.try_again(%s)"
_WAS_RIGHT = "select private.was_right_again(%s)"

COMMON = {400: NOT_JSON, 401: NOT_SIGNED_IN, 403: NOT_ALLOWED, 429: TOO_MANY, 503: UNAVAILABLE}


class HowToConfirmSerializer(serializers.Serializer[object]):
    how = serializers.ChoiceField(choices=["password", "code", "app"])


class TypedSerializer(OnlyTheseFields):
    typed = serializers.CharField(max_length=LONGEST, trim_whitespace=False)


class StartConfirmView(ApiView):
    access = Access.LENDER
    limit = CONFIRM
    needs = by_method(post=Only.SIGNED_IN)
    most_bytes = 2048
    safe_twice = "the second within 45 seconds is refused, and after that the older code stops"

    @extend_schema(operation_id="startConfirm", request=None, responses={200: HowToConfirmSerializer, **COMMON})
    def post(self, _request: Request) -> Response:
        [(state, wait)] = execute(_ASK_AGAIN)
        if wait:
            raise ApiError("LOCKED" if state == "locked" else "TOO_MANY_REQUESTS", wait=wait)
        return Response({"how": state})


class ConfirmView(ApiView):
    access = Access.LENDER
    limit = CONFIRM
    needs = by_method(post=Only.SIGNED_IN)
    most_bytes = 2048
    safe_twice = "a code works once, and a password twice does what it did once"

    @extend_schema(
        operation_id="confirm", request=TypedSerializer, responses={204: None, 410: ENDED, 422: REFUSED, **COMMON}
    )
    def post(self, request: Request) -> Response:
        """A wrong one is answered and not raised, because the try has to stay counted."""
        given = TypedSerializer(data=request.data)
        given.is_valid(raise_exception=True)
        typed = given.validated_data["typed"]
        [(state, wait, number, kept, words, can_be_right)] = execute(_TRY_AGAIN, (typed,))
        if state == "ended":
            raise ApiError("CODE_ENDED")
        if state == "locked":
            return refused(ApiError("LOCKED", wait=wait))
        if state == "try":
            if kept is not None:
                right = bool(which(typed, [(number, kept)]))
            else:
                right = is_code_of(words, number, typed.strip()) and can_be_right
            if not right:
                return refused(ApiError("WRONG_CODE" if kept is None else "WRONG_PASSWORD"))
            if not execute(_WAS_RIGHT, (number,))[0][0]:
                raise ApiError("CODE_ENDED")
        elif state != "right":
            return refused(ApiError("WRONG_CODE"))
        return Response(status=204)


@extend_schema_view(post=extend_schema(operation_id="staffStartConfirm"))
class StaffStartConfirmView(StartConfirmView):
    access = Access.STAFF


@extend_schema_view(post=extend_schema(operation_id="staffConfirm"))
class StaffConfirmView(ConfirmView):
    access = Access.STAFF

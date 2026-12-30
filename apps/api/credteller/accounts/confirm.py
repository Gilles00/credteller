"""Asking someone who is signed in once more who they are, before something important (docs/architecture/sign-in.md).

An endpoint for something important names the methods that are: `asks_again = frozenset({"post"})`.
"""

from __future__ import annotations

from uuid import UUID

from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.accounts.passwords import LONGEST, which
from credteller.accounts.sign_in import ENDED, REFUSED, SEPARATE, UNAVAILABLE, app_code
from credteller.core.access import Only, by_method
from credteller.core.db import execute
from credteller.core.errors import ApiError
from credteller.core.fields import OnlyTheseFields
from credteller.core.limits import Limit, count_with_the_work
from credteller.core.views import NOT_ALLOWED, NOT_JSON, NOT_SIGNED_IN, TOO_MANY, Access, ApiView
from credteller.messages.codes import is_code_of

CONFIRM = Limit("confirm", per_address=600, per_user=30, per_lender=600)
# The emails for it in a day. One lender gets at most a quarter of what all of CredTeller can send, so that others can
# still sign in. It grows with the plan of the email company, as CODES in sign_in.py does.
EMAILS = Limit("confirm_emails", per_address=45, per_user=20, per_lender=45, seconds=24 * 3600)

_ASK_AGAIN = "select state, wait from private.ask_again()"
_TRY_AGAIN = "select state, wait, id, hash, words, can_be_right from private.try_again(%s)"
_TAKE_BACK = "select private.take_back_again()"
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
    safe_twice = "the second within 45 seconds sends nothing, and after that the older code stops"

    @extend_schema(operation_id="startConfirm", request=None, responses={200: HowToConfirmSerializer, **COMMON})
    def post(self, _request: Request) -> Response:
        [(state, wait)] = execute(_ASK_AGAIN)
        if state == "locked":
            raise ApiError("LOCKED", wait=wait)
        if state == "code":
            count_with_the_work(EMAILS, self.person.caller)
        return Response({"how": "code" if state == "too_soon" else state})  # the code of a moment ago is still good


class ConfirmView(ApiView):
    access = Access.LENDER
    limit = CONFIRM
    needs = by_method(post=Only.SIGNED_IN)
    most_bytes = 2048
    own_transactions = SEPARATE
    safe_twice = "a code works once, and a password twice does what it did once"

    @extend_schema(
        operation_id="confirm", request=TypedSerializer, responses={204: None, 410: ENDED, 422: REFUSED, **COMMON}
    )
    def post(self, request: Request) -> Response:
        given = TypedSerializer(data=request.data)
        given.is_valid(raise_exception=True)
        typed = given.validated_data["typed"]
        # Only staff have an app. The code of an email is compared here, and the database doesn't get to know it.
        shown = app_code(typed) if self.access is Access.STAFF else ""
        with self.transaction():
            [(state, wait, number, kept, words, can_be_right)] = execute(_TRY_AGAIN, (shown,))
        if state == "locked":
            raise ApiError("LOCKED", wait=wait)
        if state == "wrong":
            raise ApiError("WRONG_APP_CODE")
        if state == "try":
            if kept is not None and not self._is_password(typed, number, kept):
                raise ApiError("WRONG_OWN_PASSWORD")
            if kept is None and not (is_code_of(words, number, typed.replace(" ", "")) and can_be_right):
                raise ApiError("WRONG_CODE")
            with self.transaction():
                [(was_right,)] = execute(_WAS_RIGHT, (number,))
            state = "right" if was_right else "ended"
        if state == "ended":
            raise ApiError("CODE_ENDED")
        return Response(status=204)

    def _is_password(self, typed: str, number: UUID, kept: str) -> bool:
        looked_at = False
        try:
            right = bool(which(typed, [(number, kept)]))
            looked_at = True
        finally:
            if not looked_at:  # Too many wait, so it was no try.
                with self.transaction():
                    execute(_TAKE_BACK)
        return right


@extend_schema_view(post=extend_schema(operation_id="staffStartConfirm"))
class StaffStartConfirmView(StartConfirmView):
    access = Access.STAFF


@extend_schema_view(post=extend_schema(operation_id="staffConfirm"))
class StaffConfirmView(ConfirmView):
    access = Access.STAFF

"""Joining with the link of an invitation (docs/architecture/sign-in.md, Invitations).

The link carries the id of the invitation, and the proof that we made it. Only the id goes to the database.
"""

from __future__ import annotations

import secrets
from uuid import UUID

from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.accounts.passwords import LONGEST, check_new, hash_of
from credteller.accounts.sign_in import (
    BROWSER,
    CODES,
    NEW_PASSWORD,
    REFUSED,
    SEPARATE,
    START,
    TRY,
    UNAVAILABLE,
    OpenedLinkSerializer,
    read,
    set_browser,
)
from credteller.core.db import Caller, execute, request_transaction
from credteller.core.errors import ApiError
from credteller.core.limits import Limit, address_code, count_visitor
from credteller.core.sessions import token_hash, token_in
from credteller.core.views import NOT_ALLOWED, NOT_JSON, TOO_MANY, Access, ApiView
from credteller.core.visitor import visitor_address
from credteller.messages.codes import id_in
from credteller.messages.send import MOST_TO_ONE_AN_HOUR

_WHOSE = "select name, role from private.staff_invitation(%s)"
_INVITED = "select name, email, business, role, branches, added_by from private.invitation(%s)"
_START_JOIN = "select state, wait from private.start_join(%s, %s, %s, %s)"
_JOIN = "select private.join_staff(%s, %s)"

# Apart from FOR_ONE in sign_in.py, so that who holds a link stops nobody from signing in at another lender.
JOIN_FOR_ONE = Limit("join_for_one", per_address=MOST_TO_ONE_AN_HOUR, seconds=3600)

RESEND_SECONDS = 45  # As in private.start_join.

ENDED = OpenApiResponse(description="The invitation was used, is too old, or a newer one was sent")
REFUSALS = {400: NOT_JSON, 403: NOT_ALLOWED, 410: ENDED, 422: REFUSED, 429: TOO_MANY, 503: UNAVAILABLE}


class JoinSerializer(OpenedLinkSerializer):
    password = serializers.CharField(max_length=LONGEST, trim_whitespace=False)


class StaffInvitationSerializer(serializers.Serializer[object]):
    name = serializers.CharField()
    role = serializers.CharField()


class InvitationSerializer(StaffInvitationSerializer):
    email = serializers.CharField()
    business = serializers.CharField()
    branches = serializers.ListField(child=serializers.CharField(), allow_null=True)
    added_by = serializers.CharField()


class CodeSentSerializer(serializers.Serializer[object]):
    wait = serializers.IntegerField()


def _invitation(proof: str, kind: str = "staff_invitation") -> UUID:
    found = id_in(kind, proof)
    if found is None:
        raise ApiError("INVITATION_ENDED")
    return found


def _whose(invitation: UUID) -> tuple[str, str]:
    found = execute(_WHOSE, (invitation,))
    if not found:
        raise ApiError("INVITATION_ENDED")
    [(name, role)] = found
    return name, role


class StaffInvitationView(ApiView):
    access = Access.PUBLIC
    only_app = "console"
    limit = TRY
    most_bytes = 2048
    safe_twice = "it only looks"

    @extend_schema(
        operation_id="staffInvitation",
        request=OpenedLinkSerializer,
        responses={200: StaffInvitationSerializer, **REFUSALS},
        auth=[],
    )
    def post(self, request: Request) -> Response:
        name, role = _whose(_invitation(read(OpenedLinkSerializer, request)["proof"]))
        return Response({"name": name, "role": role})


class StaffJoinView(ApiView):
    access = Access.PUBLIC
    only_app = "console"
    limit = NEW_PASSWORD
    most_bytes = 2048
    own_transactions = SEPARATE
    safe_twice = "the invitation works once"

    @extend_schema(operation_id="staffJoin", request=JoinSerializer, responses={204: None, **REFUSALS}, auth=[])
    def post(self, request: Request) -> Response:
        given = read(JoinSerializer, request)
        invitation = _invitation(given["proof"])
        with request_transaction(Caller()):
            _whose(invitation)  # Before the slow work for a password that nobody can use.
        check_new("staff", given["password"])
        kept = hash_of(given["password"])
        with request_transaction(Caller()):
            [(joined,)] = execute(_JOIN, (invitation, kept))
        if not joined:
            raise ApiError("INVITATION_ENDED")
        return Response(status=204)


# A lender's users. They have no password: the code that follows goes to the address that was invited, so whoever the
# link was passed on to doesn't get in.


def _invited(invitation: UUID) -> dict[str, object]:
    found = execute(_INVITED, (invitation,))
    if not found:
        raise ApiError("INVITATION_ENDED")
    [(name, email, business, role, branches, added_by)] = found
    return {
        "name": name,
        "email": email,
        "business": business,
        "role": role,
        "branches": branches,
        "added_by": added_by,
    }


class InvitationView(ApiView):
    access = Access.PUBLIC
    only_app = "lender"
    limit = TRY
    most_bytes = 2048
    safe_twice = "it only looks"

    @extend_schema(
        operation_id="invitation",
        request=OpenedLinkSerializer,
        responses={200: InvitationSerializer, **REFUSALS},
        auth=[],
    )
    def post(self, request: Request) -> Response:
        return Response(_invited(_invitation(read(OpenedLinkSerializer, request)["proof"], "invitation")))


class InvitationCodeView(ApiView):
    """The code is typed at /sign-in/code, as every other one (private.go_on)."""

    access = Access.PUBLIC
    only_app = "lender"
    limit = START
    most_bytes = 2048
    own_transactions = "what is asked counts, also when the rest fails"
    safe_twice = "the second within 45 seconds sends nothing, and after that the older code stops"

    @extend_schema(
        operation_id="invitationCode",
        request=OpenedLinkSerializer,
        responses={200: CodeSentSerializer, **REFUSALS},
        auth=[],
    )
    def post(self, request: Request) -> Response:
        invitation = _invitation(read(OpenedLinkSerializer, request)["proof"], "invitation")
        with request_transaction(Caller()):
            address = str(_invited(invitation)["email"])
        count_visitor(CODES, visitor_address(request._request))
        count_visitor(JOIN_FOR_ONE, address)
        browser, old = secrets.token_urlsafe(32), token_in(request._request, BROWSER)
        asked = (invitation, address_code(address), token_hash(browser), token_hash(old) if old else None)
        with request_transaction(Caller()):
            [(state, wait)] = execute(_START_JOIN, asked)
        if state == "ended":
            raise ApiError("INVITATION_ENDED")
        if state == "locked":
            raise ApiError("LOCKED", wait=wait)
        response = Response({"wait": wait or RESEND_SECONDS})
        if state == "code":  # Otherwise the one of a moment ago is still good, in the browser that it has.
            set_browser(response, browser)
        return response

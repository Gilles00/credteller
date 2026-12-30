"""Joining with the link of an invitation (docs/architecture/sign-in.md, Invitations). Lenders' users follow in M1.5a.

The link carries the id of the invitation, and the proof that we made it. Only the id goes to the database.
"""

from __future__ import annotations

from uuid import UUID

from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.accounts.passwords import LONGEST, check_new, hash_of
from credteller.accounts.sign_in import NEW_PASSWORD, REFUSED, SEPARATE, TRY, UNAVAILABLE, OpenedLinkSerializer, read
from credteller.core.db import Caller, execute, request_transaction
from credteller.core.errors import ApiError
from credteller.core.views import NOT_ALLOWED, NOT_JSON, TOO_MANY, Access, ApiView
from credteller.messages.codes import id_in

_WHOSE = "select name, role from private.staff_invitation(%s)"
_JOIN = "select private.join_staff(%s, %s)"

ENDED = OpenApiResponse(description="The invitation was used, is too old, or a newer one was sent")
REFUSALS = {400: NOT_JSON, 403: NOT_ALLOWED, 410: ENDED, 422: REFUSED, 429: TOO_MANY, 503: UNAVAILABLE}


class JoinSerializer(OpenedLinkSerializer):
    password = serializers.CharField(max_length=LONGEST, trim_whitespace=False)


class StaffInvitationSerializer(serializers.Serializer[object]):
    name = serializers.CharField()
    role = serializers.CharField()


def _invitation(proof: str) -> UUID:
    found = id_in("staff_invitation", proof)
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

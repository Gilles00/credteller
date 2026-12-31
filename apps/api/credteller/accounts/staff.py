"""CredTeller's own people, for a main admin: who they are, inviting one, another role, access off and on (F29, R19).

What two requests at the same moment must not both do is in the database, with the lines of the record and the emails:
docs/architecture/sign-in.md, Staff.
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from typing import Any
from uuid import UUID

from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.accounts.sign_in import REFUSED, UNAVAILABLE, read
from credteller.accounts.users import (
    DoneSerializer,
    InviteAgainSerializer,
    InvitedUserSerializer,
    PhoneField,
    SentInvitationSerializer,
    can_be_read,
    hidden,
    text_can_be_read,
)
from credteller.core.access import Level, Only, Right, StaffFeature, by_method, levels_now
from credteller.core.db import execute
from credteller.core.errors import ApiError
from credteller.core.fields import OnlyTheseFields
from credteller.core.limits import Limit, count_with_the_work
from credteller.core.views import NOT_ALLOWED, NOT_JSON, NOT_SIGNED_IN, TOO_MANY, Access, ApiView
from credteller.messages.send import inbox_of

STAFF = Limit("staff", per_address=600, per_user=120)
CHANGE_STAFF = Limit("change_staff", per_address=600, per_user=30)
DAY = 24 * 3600
# As for lenders: one person sends at most a quarter of the emails that all of CredTeller can in a day. A change is one.
EMAILS = Limit("staff_emails", per_address=600, per_user=45, seconds=DAY)
TO_ONE_PERSON = Limit("staff_invitations_to_one", per_address=5, seconds=DAY)
# Another role, and access on again. With what turning off adds, it stays below MOST_TO_ONE_AN_HOUR, so that each of
# these emails goes out (R19). Turning off is never refused: it has to work at any moment. It only follows turning on.
CHANGES_TO_ONE = Limit("staff_changes_to_one", per_address=4, seconds=DAY)

_USERS = (
    "select id, name, email, phone, is_me, role_id, status, last_sign_in_at, sent_at, delivery, reason"
    " from private.staff_users()"
)
_ROLES = (
    "select id, name, ready_made, is_main_admin, levels::text, rights, users, users_off, version"
    " from private.staff_roles()"
)
_ONE = (
    "select name, email, phone, is_me, role_id, status, added_at, added_by, last_sign_in_at, has_app"
    " from private.staff_member(%s)"
)
_LATEST = "select action, at from audit.entry where staff_user_id = %s order by at desc, id limit 3"
_INVITE = "select state, id from private.invite_staff(%s, %s, %s, %s)"
_AGAIN = "select private.invite_staff_again(%s, %s)"
_CANCEL = "select private.cancel_staff_invitation(%s)"
_CHANGE = "select private.change_staff_role(%s, %s, %s)"
_TURN_OFF = "select private.turn_off_staff(%s, %s)"
_TURN_ON = "select private.turn_on_staff(%s, %s)"

TAKEN = OpenApiResponse(description="The email is in use, or it was changed a moment ago")
NO_SUCH_STAFF = OpenApiResponse(description="Nobody of the staff who joined has this id")


class StaffRoleSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField()
    name = serializers.CharField()
    ready_made = serializers.CharField(allow_null=True)
    is_main_admin = serializers.BooleanField()
    access = serializers.DictField(child=serializers.ChoiceField(choices=list(Level)))
    rights = serializers.ListField(child=serializers.ChoiceField(choices=list(Right)))
    users = serializers.IntegerField()
    users_off = serializers.IntegerField()
    version = serializers.CharField(allow_null=True)


class StaffUserSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField()
    name = serializers.CharField()
    email = serializers.CharField()
    phone = serializers.CharField(allow_null=True)
    is_me = serializers.BooleanField()
    role_id = serializers.UUIDField()
    status = serializers.ChoiceField(choices=["invited", "active", "off"])
    last_sign_in_at = serializers.DateTimeField(allow_null=True)
    invitation = SentInvitationSerializer(allow_null=True)


class StaffUsersSerializer(serializers.Serializer[object]):
    users = StaffUserSerializer(many=True)
    roles = StaffRoleSerializer(many=True)


class OneStaffUserSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField()
    name = serializers.CharField()
    email = serializers.CharField()
    phone = serializers.CharField(allow_null=True)
    is_me = serializers.BooleanField()
    role_id = serializers.UUIDField()
    status = serializers.ChoiceField(choices=["active", "off"])
    added_at = serializers.DateTimeField()
    added_by = serializers.CharField(allow_null=True)
    last_sign_in_at = serializers.DateTimeField(allow_null=True)
    has_app = serializers.BooleanField()
    latest = DoneSerializer(many=True)
    roles = StaffRoleSerializer(many=True)


class NewStaffSerializer(InviteAgainSerializer):
    name = serializers.CharField(max_length=100, validators=[can_be_read])
    phone = PhoneField(required=False, max_length=30)
    role = serializers.UUIDField()


class ReasonSerializer(OnlyTheseFields):
    reason = serializers.CharField(max_length=500, validators=[text_can_be_read])


class ChangeStaffRoleSerializer(ReasonSerializer):
    role = serializers.UUIDField()


COMMON = {401: NOT_SIGNED_IN, 403: NOT_ALLOWED, 429: TOO_MANY, 503: UNAVAILABLE}
CHANGED = {400: NOT_JSON, 409: TAKEN, **COMMON}


def staff_roles() -> list[Mapping[str, object]]:
    return [
        {
            "id": role,
            "name": name,
            "ready_made": ready_made,
            "is_main_admin": main_admin,
            "access": levels_now(StaffFeature, json.loads(levels), in_charge=main_admin),
            "rights": sorted(rights),
            "users": users,
            "users_off": users_off,
            "version": version,
        }
        for role, name, ready_made, main_admin, levels, rights, users, users_off, version in execute(_ROLES)
    ]


def _user(row: tuple[Any, ...]) -> Mapping[str, object]:
    (number, name, email, phone, is_me, role, status, last, sent_at, delivery, reason) = row
    invitation = {"email": email, "sent_at": sent_at, "delivery": delivery, "reason": reason}
    return {
        "id": number,
        "name": name,
        "email": email,
        "phone": hidden(phone),
        "is_me": is_me,
        "role_id": role,
        "status": status,
        "last_sign_in_at": last,
        "invitation": invitation if status == "invited" and sent_at else None,
    }


def done(state: str, good: str) -> Response:
    """Everything else is CONFLICT: also `busy`, when another main admin is changing staff at this moment."""
    match state:
        case "email_taken":
            raise ApiError("EMAIL_IN_USE")
        case "no_such_role":
            raise ApiError("VALIDATION_FAILED", fields={"role": ["Not one of the choices."]})
        case _ if state != good:
            raise ApiError("CONFLICT")
    return Response(status=204)


def _count_invitation(view: ApiView, user: object, email: str) -> None:
    count_with_the_work(EMAILS, view.person.caller)
    for one in (user, inbox_of(email)):
        count_with_the_work(TO_ONE_PERSON, f"staff {one}")


def _count_change(view: ApiView, user: UUID, emails: int = 1) -> None:
    for _ in range(emails):
        count_with_the_work(EMAILS, view.person.caller)
    count_with_the_work(CHANGES_TO_ONE, f"staff {user}")


class StaffUsersView(ApiView):
    access = Access.STAFF
    limit = STAFF
    needs = by_method(get=Only.IN_CHARGE, post=Only.IN_CHARGE)
    most_bytes = 2048
    asks_again = frozenset({"post"})

    @extend_schema(operation_id="staffUsers", responses={200: StaffUsersSerializer, **COMMON})
    def get(self, _request: Request) -> Response:
        return Response({"users": [_user(row) for row in execute(_USERS)], "roles": staff_roles()})

    @extend_schema(
        operation_id="inviteStaff",
        request=NewStaffSerializer,
        responses={201: InvitedUserSerializer, 422: REFUSED, **CHANGED},
    )
    def post(self, request: Request) -> Response:
        given = read(NewStaffSerializer, request)
        [(state, user)] = execute(_INVITE, (given["name"], given["email"], given.get("phone"), given["role"]))
        done(state, "invited")
        _count_invitation(self, user, given["email"])
        return Response({"id": user}, status=201)


class StaffUserView(ApiView):
    access = Access.STAFF
    limit = STAFF
    needs = by_method(get=Only.IN_CHARGE)

    @extend_schema(operation_id="staffUser", responses={200: OneStaffUserSerializer, 404: NO_SUCH_STAFF, **COMMON})
    def get(self, _request: Request, id: UUID) -> Response:
        found = execute(_ONE, (id,))
        if not found:
            raise ApiError("NOT_FOUND")
        [(name, email, phone, is_me, role, status, added_at, added_by, last, has_app)] = found
        return Response(
            {
                "id": id,
                "name": name,
                "email": email,
                "phone": hidden(phone),
                "is_me": is_me,
                "role_id": role,
                "status": status,
                "added_at": added_at,
                "added_by": added_by,
                "last_sign_in_at": last,
                "has_app": has_app,
                "latest": [{"action": action, "at": at} for action, at in execute(_LATEST, (id,))],
                "roles": staff_roles(),
            }
        )


class InviteStaffAgainView(ApiView):
    access = Access.STAFF
    limit = CHANGE_STAFF
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 2048
    asks_again = frozenset({"post"})

    @extend_schema(
        operation_id="inviteStaffAgain", request=InviteAgainSerializer, responses={204: None, 422: REFUSED, **CHANGED}
    )
    def post(self, request: Request, id: UUID) -> Response:
        email = read(InviteAgainSerializer, request)["email"]
        [(state,)] = execute(_AGAIN, (id, email))
        answer = done(state, "sent")
        _count_invitation(self, id, email)
        return answer


class CancelStaffInvitationView(ApiView):
    access = Access.STAFF
    limit = CHANGE_STAFF
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 2048
    asks_again = frozenset({"post"})

    @extend_schema(operation_id="cancelStaffInvitation", request=None, responses={204: None, **CHANGED})
    def post(self, _request: Request, id: UUID) -> Response:
        [(state,)] = execute(_CANCEL, (id,))
        return done(state, "cancelled")


class ChangeStaffRoleView(ApiView):
    access = Access.STAFF
    limit = CHANGE_STAFF
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 8192
    asks_again = frozenset({"post"})

    @extend_schema(
        operation_id="changeStaffRole",
        request=ChangeStaffRoleSerializer,
        responses={204: None, 422: REFUSED, **CHANGED},
    )
    def post(self, request: Request, id: UUID) -> Response:
        given = read(ChangeStaffRoleSerializer, request)
        [(state,)] = execute(_CHANGE, (id, given["role"], given["reason"]))
        answer = done(state, "changed")
        _count_change(self, id)
        return answer


class TurnOffStaffView(ApiView):
    access = Access.STAFF
    limit = CHANGE_STAFF
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 8192
    asks_again = frozenset({"post"})

    @extend_schema(
        operation_id="turnOffStaff", request=ReasonSerializer, responses={204: None, 422: REFUSED, **CHANGED}
    )
    def post(self, request: Request, id: UUID) -> Response:
        [(state,)] = execute(_TURN_OFF, (id, read(ReasonSerializer, request)["reason"]))
        return done(state, "off")


class TurnOnStaffView(ApiView):
    access = Access.STAFF
    limit = CHANGE_STAFF
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 8192
    asks_again = frozenset({"post"})

    @extend_schema(operation_id="turnOnStaff", request=ReasonSerializer, responses={204: None, 422: REFUSED, **CHANGED})
    def post(self, request: Request, id: UUID) -> Response:
        [(state,)] = execute(_TURN_ON, (id, read(ReasonSerializer, request)["reason"]))
        answer = done(state, "on")
        _count_change(self, id, emails=2)  # And the one of turning off, which can follow now.
        return answer

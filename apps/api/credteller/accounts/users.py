"""The users of a lender, for the owner: who they are, inviting one, sending it again and cancelling it (F28, R18).

What two requests at the same moment must not both do is in the database, with the lines of the record:
private.invite_user, private.invite_again and private.cancel_invitation.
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

from credteller.accounts.sign_in import REFUSED, UNAVAILABLE, ForgotPasswordSerializer, read
from credteller.core.access import Feature, Level, Only, by_method, in_the_plan, levels_now
from credteller.core.db import execute
from credteller.core.errors import ApiError
from credteller.core.fields import ShortList
from credteller.core.limits import Limit, count_with_the_work
from credteller.core.views import NOT_ALLOWED, NOT_JSON, NOT_SIGNED_IN, TOO_MANY, Access, ApiView
from credteller.messages.words import UNSEEN

USERS = Limit("users", per_address=600, per_user=120, per_lender=1200)
CHANGE_USERS = Limit("change_users", per_address=600, per_user=30, per_lender=60)
DAY = 24 * 3600
# One lender sends at most a quarter of the emails that all of CredTeller can in a day, as for codes.
INVITATIONS = Limit("invitations", per_address=600, per_lender=45, seconds=DAY)
# To one person (R18), whether they were cancelled in between or their address was corrected.
TO_ONE_PERSON = Limit("invitations_to_one", per_address=5, seconds=DAY)

_PLACES = "select used, most, each_branch, branches from private.my_places()"
_USERS = (
    "select id, name, phone, is_owner, role, branches, status, last_sign_in_at, email, sent_at, delivery, reason"
    " from private.my_users()"
)
_ROLES = "select id, name, levels::text from private.my_roles()"
_INVITE = "select state, id from private.invite_user(%s, %s, %s, %s, %s::uuid[])"
_AGAIN = "select private.invite_again(%s, %s)"
_CANCEL = "select private.cancel_invitation(%s)"

_OF_UGANDA = re.compile(r"(?:\+?256|0)([0-9]{9})")
_OF_ELSEWHERE = re.compile(r"\+[1-9][0-9]{7,14}")
TAKEN = OpenApiResponse(description="No users left, the email is in use, or it was changed a moment ago")


class PlacesSerializer(serializers.Serializer[object]):
    used = serializers.IntegerField()
    most = serializers.IntegerField()
    each_branch = serializers.IntegerField()
    branches = serializers.IntegerField()


class SentInvitationSerializer(serializers.Serializer[object]):
    email = serializers.CharField()
    sent_at = serializers.DateTimeField()
    delivery = serializers.ChoiceField(choices=["waiting", "sent", "arrived", "did_not_arrive", "not_sent", "ended"])
    reason = serializers.CharField(allow_null=True)


class UserSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField()
    name = serializers.CharField()
    phone = serializers.CharField(allow_null=True)
    is_owner = serializers.BooleanField()
    role = serializers.CharField()
    branches = serializers.ListField(child=serializers.CharField(), allow_null=True)
    status = serializers.ChoiceField(choices=["invited", "active", "off", "paused"])
    last_sign_in_at = serializers.DateTimeField(allow_null=True)
    invitation = SentInvitationSerializer(allow_null=True)


class RoleToGiveSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField()
    name = serializers.CharField()
    access = serializers.DictField(child=serializers.ChoiceField(choices=list(Level)))


class UsersSerializer(serializers.Serializer[object]):
    places = PlacesSerializer()
    users = UserSerializer(many=True)
    roles = RoleToGiveSerializer(many=True)


# Two signs that nobody sees, but that some scripts need between their letters.
_JOINERS = {"\u200c", "\u200d"}


def _can_be_read(name: str) -> None:
    """On one line, with a letter, and without the signs that turn a text around or hide in it."""
    kinds = [unicodedata.category(char) for char in name if char not in _JOINERS]
    hides = UNSEEN.search(name) or {"Cc", "Cf", "Cn", "Co", "Cs", "Zl", "Zp"} & set(kinds)
    if hides or not any(kind.startswith("L") for kind in kinds):
        raise serializers.ValidationError("Not a name on one line.")


def phone_number(typed: str) -> str:
    """As people write it, and as the database keeps it: 0772 640 318 is +256772640318."""
    bare = re.sub(r"[ ().-]", "", typed.replace("(0)", ""))
    if found := _OF_UGANDA.fullmatch(bare):
        return f"+256{found.group(1)}"
    if not _OF_ELSEWHERE.fullmatch(bare) or bare.startswith("+256"):
        raise serializers.ValidationError("Not a phone number.")
    return bare


def hidden(phone: str | None) -> str | None:
    """Enough to know whose it is: 0772 ••• 318."""
    if phone is None:
        return None
    start = f"0{phone[4:7]}" if phone.startswith("+256") else phone[:4]
    return f"{start} ••• {phone[-3:]}"


class PhoneField(serializers.CharField):
    def to_internal_value(self, data: Any) -> str:
        return phone_number(super().to_internal_value(data))


class InviteAgainSerializer(ForgotPasswordSerializer):
    def validate_email(self, email: str) -> str:
        return email.lower()


class NewUserSerializer(InviteAgainSerializer):
    name = serializers.CharField(max_length=100, validators=[_can_be_read])
    phone = PhoneField(required=False, max_length=30)
    role = serializers.UUIDField()
    branches = ShortList(child=serializers.UUIDField(), min_length=1, max_length=200)


class InvitedUserSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField()


COMMON = {401: NOT_SIGNED_IN, 403: NOT_ALLOWED, 429: TOO_MANY, 503: UNAVAILABLE}
CHANGED = {400: NOT_JSON, 409: TAKEN, **COMMON}


def _user(row: tuple[Any, ...]) -> Mapping[str, object]:
    (number, name, phone, is_owner, role, branches, status, last, email, sent_at, delivery, reason) = row
    invitation = {"email": email, "sent_at": sent_at, "delivery": delivery, "reason": reason}
    return {
        "id": number,
        "name": name,
        "phone": hidden(phone),
        "is_owner": is_owner,
        "role": role,
        "branches": branches,
        "status": status,
        "last_sign_in_at": last,
        "invitation": invitation if status == "invited" and sent_at else None,
    }


class UsersView(ApiView):
    access = Access.LENDER
    limit = USERS
    needs = by_method(get=Only.IN_CHARGE, post=Only.IN_CHARGE)
    most_bytes = 16384
    asks_again = frozenset({"post"})

    @extend_schema(operation_id="users", responses={200: UsersSerializer, **COMMON})
    def get(self, _request: Request) -> Response:
        [(used, most, each_branch, branches)] = execute(_PLACES)
        plan = in_the_plan(self.person.caller.company_id)
        return Response(
            {
                "places": {"used": used, "most": most, "each_branch": each_branch, "branches": branches},
                "users": [_user(row) for row in execute(_USERS)],
                "roles": [
                    {"id": role, "name": name, "access": _access(json.loads(levels), plan)}
                    for role, name, levels in execute(_ROLES)
                ],
            }
        )

    @extend_schema(
        operation_id="inviteUser",
        request=NewUserSerializer,
        responses={201: InvitedUserSerializer, 422: REFUSED, **CHANGED},
    )
    def post(self, request: Request) -> Response:
        given = read(NewUserSerializer, request)
        wanted = (given["name"], given["email"], given.get("phone"), given["role"], given["branches"])
        [(state, user)] = execute(_INVITE, wanted)
        match state:
            case "email_taken":
                raise ApiError("EMAIL_IN_USE")
            case "full":
                raise ApiError("NO_USERS_LEFT")
            case "no_such_role":
                raise ApiError("VALIDATION_FAILED", fields={"role": ["Not one of the choices."]})
            case "no_such_branch":
                raise ApiError("VALIDATION_FAILED", fields={"branches": ["Not one of the choices."]})
        _count_email(self, user, given["email"])
        return Response({"id": user}, status=201)


def _access(given: Mapping[str, str], plan: frozenset[Feature]) -> dict[str, Level]:
    levels = levels_now(plan, given, in_charge=False)
    return {feature: levels.get(feature, Level.NO) for feature in Feature}


def _count_email(view: ApiView, *who: object) -> None:
    """Only what goes out counts. Each lender has a count of its own, so that none can use up another's."""
    caller = view.person.caller
    count_with_the_work(INVITATIONS, caller)
    for one in who:
        count_with_the_work(TO_ONE_PERSON, f"{caller.company_id} {one}")


class InviteAgainView(ApiView):
    access = Access.LENDER
    limit = CHANGE_USERS
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 2048
    asks_again = frozenset({"post"})

    @extend_schema(
        operation_id="inviteAgain", request=InviteAgainSerializer, responses={204: None, 422: REFUSED, **CHANGED}
    )
    def post(self, request: Request, id: UUID) -> Response:
        email = read(InviteAgainSerializer, request)["email"]
        [(state,)] = execute(_AGAIN, (id, email))
        if state == "email_taken":
            raise ApiError("EMAIL_IN_USE")
        if state != "sent":
            raise ApiError("CONFLICT")
        _count_email(self, id, email)
        return Response(status=204)


class CancelInvitationView(ApiView):
    access = Access.LENDER
    limit = CHANGE_USERS
    needs = by_method(post=Only.IN_CHARGE)
    most_bytes = 2048
    asks_again = frozenset({"post"})

    @extend_schema(operation_id="cancelInvitation", request=None, responses={204: None, **CHANGED})
    def post(self, _request: Request, id: UUID) -> Response:
        [(cancelled,)] = execute(_CANCEL, (id,))
        if not cancelled:
            raise ApiError("CONFLICT")
        return Response(status=204)

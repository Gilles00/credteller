"""The pages that show the record: What was done for a lender, and the audit log for staff (F58).

Who sees which lines is in the database, with its access rules: docs/architecture/database.md, The record. The words for
each kind of line are in the apps.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Mapping, Sequence
from enum import StrEnum
from typing import Any
from uuid import UUID

from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.accounts.sign_in import REFUSED, UNAVAILABLE
from credteller.core.access import Only, StaffFeature, by_method, see
from credteller.core.db import execute
from credteller.core.errors import ApiError
from credteller.core.fields import NOT_ONE, OnlyTheseFields, ShortList
from credteller.core.limits import Limit
from credteller.core.views import NOT_ALLOWED, NOT_SIGNED_IN, TOO_MANY, Access, ApiView

WHAT_WAS_DONE = Limit("what_was_done", per_address=600, per_user=120, per_lender=1200)
AUDIT_LOG = Limit("audit_log", per_address=600, per_user=120)


class LenderLines(StrEnum):
    """The chips of What was done. The one for money comes with the first line about it (M4)."""

    CANCELLED_OR_CHANGED = "cancelled_or_changed"
    USERS = "users"


class StaffLines(StrEnum):
    """The chips of the audit log. Each of the others comes with the milestone that writes its first line."""

    USERS = "users"


_USERS = frozenset({LenderLines.USERS})
_CHANGES = frozenset({LenderLines.USERS, LenderLines.CANCELLED_OR_CHANGED})
# Every kind in the table audit.kind, with its chips. A test compares them with the table, and with the contract, from
# which the apps know for which ones they need words.
LENDER_KINDS: Mapping[str, frozenset[LenderLines]] = {
    "user_invited": _USERS,
    "user_invited_again": _USERS,
    "user_invitation_cancelled": _CHANGES,
    "user_joined": _USERS,
    "user_new_password": _USERS,
    "user_changed": _CHANGES,
    "user_turned_off": _CHANGES,
    "user_turned_on": _CHANGES,
    "user_phone_signed_out": _USERS,
    "role_made": _USERS,
    "role_changed": _CHANGES,
    "role_taken_away": _CHANGES,
}
_STAFF_USERS = frozenset({StaffLines.USERS})
STAFF_KINDS: Mapping[str, frozenset[StaffLines]] = {
    "staff_invited": _STAFF_USERS,
    "staff_invited_again": _STAFF_USERS,
    "staff_invitation_cancelled": _STAFF_USERS,
    "staff_joined": _STAFF_USERS,
    "staff_new_password": _STAFF_USERS,
    "staff_may_choose_password": _STAFF_USERS,
    "staff_new_app": _STAFF_USERS,
    "staff_app_taken_away": _STAFF_USERS,
    "staff_other_phone": _STAFF_USERS,
    "staff_new_codes": _STAFF_USERS,
    "staff_role_changed": _STAFF_USERS,
    "staff_turned_off": _STAFF_USERS,
    "staff_turned_on": _STAFF_USERS,
    "staff_role_made": _STAFF_USERS,
    "staff_role_edited": _STAFF_USERS,
    "staff_role_taken_away": _STAFF_USERS,
}
# The only lines where the page shows an email: which address the new link went to. The others have a name.
# Only for who is in charge, because nobody else opens the page with the emails.
_WITH_EMAIL = frozenset({"user_invited_again", "staff_invited_again"})

# Lines of one moment have an order too, by their id. So a page goes on exactly where the one before it stopped.
_MARK = "select at from audit.entry where id = %s"
_LINES = """
    with asked (at, id, actions, branch, people) as (
      values (%s::timestamptz, %s::uuid, %s::text[], %s::uuid, %s::uuid[]))
    select e.id, e.at, coalesce(e.user_id, e.staff_user_id), e.action, e.about_id, e.old::text, e.new::text, e.reason
    from audit.entry e, asked
    where e.at <= coalesce(asked.at, 'infinity') and (asked.id is null or e.at < asked.at or e.id > asked.id)
      and (asked.actions is null or e.action = any (asked.actions))
      and (asked.branch is null or e.branch_id = asked.branch)
      and (asked.people is null or e.staff_user_id = any (asked.people) or e.about_id = any (asked.people))
    order by e.at desc, e.id limit %s
"""
_NAMES = "select id, name, can_open from private.names_in_record(%s::uuid[])"
_STAFF_NAMES = "select id, name, is_person, can_open from private.staff_names_in_record()"

NO_SUCH_LINE = OpenApiResponse(description="No line that this person can see has this id")

type Line = tuple[UUID, Any, UUID, str, UUID, str | None, str | None, str | None]
type Names = Mapping[UUID, tuple[str, bool]]


class AboutSerializer(serializers.Serializer[object]):
    name = serializers.CharField(allow_null=True)
    opens = serializers.UUIDField(allow_null=True)


class LineSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField()
    at = serializers.DateTimeField()
    who = serializers.CharField(allow_null=True)
    about = AboutSerializer()
    old = serializers.DictField()
    new = serializers.DictField()
    reason = serializers.CharField(allow_null=True)


class LenderLineSerializer(LineSerializer):
    action = serializers.ChoiceField(choices=list(LENDER_KINDS))


class StaffLineSerializer(LineSerializer):
    action = serializers.ChoiceField(choices=list(STAFF_KINDS))


class WhatWasDoneSerializer(serializers.Serializer[object]):
    lines = LenderLineSerializer(many=True)
    next = serializers.UUIDField(allow_null=True)


class PersonSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField()
    name = serializers.CharField()


class AuditLogSerializer(serializers.Serializer[object]):
    people = PersonSerializer(many=True)
    lines = StaffLineSerializer(many=True)
    next = serializers.UUIDField(allow_null=True)


class AskLinesSerializer(OnlyTheseFields):
    after = serializers.UUIDField(required=False)
    lines = serializers.IntegerField(default=50, min_value=1, max_value=500)


class AskWhatWasDoneSerializer(AskLinesSerializer):
    only = serializers.ChoiceField(choices=list(LenderLines), required=False, error_messages=NOT_ONE)
    branch = serializers.UUIDField(required=False)


class AskAuditLogSerializer(AskLinesSerializer):
    only = serializers.ChoiceField(choices=list(StaffLines), required=False, error_messages=NOT_ONE)
    person = ShortList(child=serializers.UUIDField(), required=False, min_length=1, max_length=30)


def _asked(serializer: type[OnlyTheseFields], request: Request) -> dict[str, Any]:
    given = serializer(data=request.query_params)
    given.is_valid(raise_exception=True)
    return dict(given.validated_data)


def _page(given: Mapping[str, Any], kinds: Mapping[str, frozenset[Any]]) -> tuple[list[Line], UUID | None]:
    after, at = given.get("after"), None
    if after is not None:
        mark = execute(_MARK, (after,))
        if not mark:
            raise ApiError("NOT_FOUND")
        [(at,)] = mark
    only = given.get("only")
    actions = None if only is None else [action for action, chips in kinds.items() if only in chips]
    many: int = given["lines"]
    # One more than asked for, which says whether there is a next page.
    found: Sequence[Any] = execute(
        _LINES, (at, after, actions, given.get("branch"), given.get("person") or None, many + 1)
    )
    lines = list(found[:many])
    return lines, lines[-1][0] if len(found) > many else None


def _values(text: str | None, *, with_email: bool) -> dict[str, object]:
    values: dict[str, object] = json.loads(text) if text else {}
    if not with_email:
        values.pop("email", None)
    return values


def _shown(lines: Iterable[Line], names: Names, *, in_charge: bool) -> list[Mapping[str, object]]:
    shown: list[Mapping[str, object]] = []
    for number, at, who, action, about, old_text, new_text, reason in lines:
        with_email = in_charge and action in _WITH_EMAIL
        old, new = (_values(text, with_email=with_email) for text in (old_text, new_text))
        name, can_open = names.get(about, (None, False))
        shown.append(
            {
                "id": number,
                "at": at,
                "who": names.get(who, (None, False))[0],
                "action": action,
                # What the line itself says comes first: it may have another name today, or be gone.
                "about": {"name": old.get("name", new.get("name", name)), "opens": about if can_open else None},
                "old": old,
                "new": new,
                "reason": reason,
            }
        )
    return shown


COMMON = {401: NOT_SIGNED_IN, 403: NOT_ALLOWED, 404: NO_SUCH_LINE, 422: REFUSED, 429: TOO_MANY, 503: UNAVAILABLE}


class WhatWasDoneView(ApiView):
    access = Access.LENDER
    limit = WHAT_WAS_DONE
    needs = by_method(get=Only.SEES_RECORD)

    @extend_schema(
        operation_id="whatWasDone",
        parameters=[AskWhatWasDoneSerializer],
        responses={200: WhatWasDoneSerializer, **COMMON},
    )
    def get(self, request: Request) -> Response:
        lines, following = _page(_asked(AskWhatWasDoneSerializer, request), LENDER_KINDS)
        names = {number: (name, can_open) for number, name, can_open in execute(_NAMES, ([line[0] for line in lines],))}
        return Response({"lines": _shown(lines, names, in_charge=self.person.in_charge), "next": following})


class AuditLogView(ApiView):
    access = Access.STAFF
    limit = AUDIT_LOG
    needs = by_method(get=see(StaffFeature.AUDIT_LOG))

    @extend_schema(
        operation_id="staffAuditLog", parameters=[AskAuditLogSerializer], responses={200: AuditLogSerializer, **COMMON}
    )
    def get(self, request: Request) -> Response:
        lines, following = _page(_asked(AskAuditLogSerializer, request), STAFF_KINDS)
        everyone = execute(_STAFF_NAMES)
        names = {number: (name, can_open) for number, name, _, can_open in everyone}
        return Response(
            {
                "people": [{"id": number, "name": name} for number, name, is_person, _ in everyone if is_person],
                "lines": _shown(lines, names, in_charge=self.person.in_charge),
                "next": following,
            }
        )

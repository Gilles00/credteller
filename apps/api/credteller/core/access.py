"""What a person may do: a level for each feature from their role, and a few rights that are given one by one.

An endpoint names what it needs, and the server checks it for each request (credteller/core/views.py). The lender and
the branch are the database's to check.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from enum import StrEnum
from types import MappingProxyType

from credteller.core.db import Caller


class Level(StrEnum):
    NO = "no"
    SEE = "see"
    CHANGE = "change"


class Feature(StrEnum):
    """Of a lender's roles. The same names as in the table app.role_permission."""

    COLLECTIONS = "collections"
    BORROWERS = "borrowers"
    APPLICATIONS = "applications"
    APPROVE = "approve"
    LOANS = "loans"
    LATE_LOANS = "late_loans"
    CHECKS = "checks"
    NETWORK = "network"
    REPORTS = "reports"
    LOAN_SETTINGS = "loan_settings"
    BILLING = "billing"


class StaffFeature(StrEnum):
    """Of staff's roles. The same names as in the table app.staff_role_permission."""

    LENDERS = "lenders"
    VERIFICATION = "verification"
    NETWORK = "network"
    DISPUTES = "disputes"
    CONSENT_AUDIT = "consent_audit"
    FLAGS = "flags"
    PAYMENTS = "payments"
    PLANS = "plans"
    FREE_ACCESS = "free_access"
    RULES = "rules"
    PLACES = "places"
    SALES_REPS = "sales_reps"
    LENDER_FEEDBACK = "lender_feedback"
    AUDIT_LOG = "audit_log"


class Right(StrEnum):
    """What staff are given one by one, next to the levels."""

    SEE_FULL_NIN = "see_full_nin"
    SUSPEND_LENDER = "suspend_lender"
    TURN_NETWORK_OFF = "turn_network_off"
    WORK_AS_SALES_REP = "work_as_sales_rep"


class Only(StrEnum):
    SIGNED_IN = "signed_in"  # Everyone who is signed in, whatever their role.
    IN_CHARGE = "in_charge"  # The owner of the lender, or a main admin.
    # The owner, or a branch manager: who can approve loans. The same as private.sees_branch_record in the database.
    SEES_RECORD = "sees_record"


# There is nothing to change in these, not even for who is in charge. Apart, because both kinds have a "network", and
# Python takes the two for the same.
_ONLY_TO_SEE: Mapping[type, frozenset[str]] = {
    Feature: frozenset({Feature.REPORTS}),
    StaffFeature: frozenset({StaffFeature.NETWORK, StaffFeature.AUDIT_LOG}),
}


def _most(feature: Feature | StaffFeature) -> Level:
    return Level.SEE if feature in _ONLY_TO_SEE[type(feature)] else Level.CHANGE


@dataclass(frozen=True, slots=True)
class Needs:
    feature: Feature | StaffFeature
    level: Level

    def __post_init__(self) -> None:
        if self.level is Level.NO or (self.level is Level.CHANGE and _most(self.feature) is Level.SEE):
            raise ValueError(f"nobody can have {self.level} on {self.feature}")


type Need = Needs | Right | Only


def see(feature: Feature | StaffFeature) -> Needs:
    return Needs(feature, Level.SEE)


def change(feature: Feature | StaffFeature) -> Needs:
    return Needs(feature, Level.CHANGE)


def by_method(**needs: Need) -> Mapping[str, Need]:
    """What each method of an endpoint needs: by_method(get=see(Feature.LOANS), post=change(Feature.LOANS))."""
    return MappingProxyType(needs)


@dataclass(frozen=True, slots=True)
class Person:
    """Who sent the request, and what they may do right now. Read anew for each request."""

    caller: Caller
    in_charge: bool
    levels: Mapping[str, Level]
    rights: frozenset[Right]

    def may(self, need: Need) -> bool:
        match need:
            case Only.SIGNED_IN:
                return True
            case Only.IN_CHARGE:
                return self.in_charge
            case Only.SEES_RECORD:
                return self.in_charge or self.levels.get(Feature.APPROVE) is Level.CHANGE
            case Right():
                return need in self.rights
            case Needs(feature, level):
                return self.levels.get(feature, Level.NO) in {level, Level.CHANGE}


def levels_now(
    features: Iterable[Feature | StaffFeature], given: Mapping[str, str], *, in_charge: bool
) -> dict[str, Level]:
    """A level for every feature of this list, and for no other. Who is in charge has the most there is."""
    if in_charge:
        return {feature: _most(feature) for feature in features}
    return {feature: Level(given.get(feature, Level.NO)) for feature in features}


def in_the_plan(_company_id: object) -> frozenset[Feature]:
    """The features that the lender's plan has today. Everything, until M7 reads the plan."""
    return frozenset(Feature)

"""What a person may do: a level for each feature from their role, and a few rights that are given one by one.

An endpoint names what it needs, and the server checks it for each request (credteller/core/views.py). The lender and the
branch are the database's to check.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from enum import StrEnum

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


# There is nothing to change in these, not even for who is in charge.
_ONLY_TO_SEE: frozenset[Feature | StaffFeature] = frozenset(
    {Feature.REPORTS, StaffFeature.NETWORK, StaffFeature.AUDIT_LOG}
)


@dataclass(frozen=True, slots=True)
class Needs:
    feature: Feature | StaffFeature
    level: Level


type Need = Needs | Right | Only


def see(feature: Feature | StaffFeature) -> Needs:
    return Needs(feature, Level.SEE)


def change(feature: Feature | StaffFeature) -> Needs:
    return Needs(feature, Level.CHANGE)

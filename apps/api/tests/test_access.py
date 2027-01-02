"""What a role may do, and that no endpoint forgets to say what it needs. Without a database."""

from __future__ import annotations

from collections.abc import Mapping
from uuid import uuid4

import pytest

from credteller.core.access import (
    Feature,
    Level,
    Need,
    Needs,
    Only,
    Person,
    Right,
    StaffFeature,
    by_method,
    change,
    levels_now,
    see,
)
from credteller.core.db import Caller, Role
from credteller.core.limits import Limit
from credteller.core.views import Access, ApiView

LIMIT = Limit("test-access", per_address=9, per_user=9, per_lender=9)


def person(levels: Mapping[str, Level], *rights: Right, in_charge: bool = False) -> Person:
    caller = Caller(role=Role.STAFF, actor_id=uuid4())
    return Person(caller, in_charge=in_charge, levels=levels, rights=frozenset(rights))


@pytest.mark.parametrize(
    ("level", "sees", "changes"), [("no", False, False), ("see", True, False), ("change", True, True)]
)
def test_a_level_opens_what_it_says(level: str, sees: bool, changes: bool) -> None:
    someone = person(levels_now(Feature, {"loans": level}, in_charge=False))
    assert someone.may(see(Feature.LOANS)) is sees
    assert someone.may(change(Feature.LOANS)) is changes
    assert not someone.may(see(Feature.APPROVE))
    assert not someone.may(Only.IN_CHARGE)
    assert someone.may(Only.SIGNED_IN)


@pytest.mark.parametrize(("level", "sees"), [("no", False), ("see", False), ("change", True)])
def test_who_approves_loans_sees_the_record_of_their_branches(level: str, sees: bool) -> None:
    assert person(levels_now(Feature, {"approve": level}, in_charge=False)).may(Only.SEES_RECORD) is sees
    assert not person(levels_now({Feature.CHECKS}, {"approve": level}, in_charge=False)).may(Only.SEES_RECORD)
    assert person({}, in_charge=True).may(Only.SEES_RECORD)


def test_a_right_is_given_by_itself() -> None:
    assert person({}, Right.SEE_FULL_NIN).may(Right.SEE_FULL_NIN)
    assert not person({}, Right.SEE_FULL_NIN).may(Right.SUSPEND_LENDER)
    # Not even who is in charge has one that wasn't given.
    assert not person({}, in_charge=True).may(Right.TURN_NETWORK_OFF)


def test_who_is_in_charge_has_everything_that_the_plan_has() -> None:
    levels = levels_now(Feature, {}, in_charge=True)
    assert {feature for feature, level in levels.items() if level is Level.SEE} == {Feature.REPORTS}
    assert Level.NO not in levels.values()
    levels = levels_now(StaffFeature, {}, in_charge=True)
    assert {feature for feature, level in levels.items() if level is Level.SEE} == {"network", "audit_log"}


@pytest.mark.parametrize("in_charge", [True, False])
def test_a_feature_that_is_not_in_the_plan_opens_nothing(in_charge: bool) -> None:
    levels = levels_now({Feature.CHECKS}, {"checks": "change", "loans": "change"}, in_charge=in_charge)
    assert person(levels).may(change(Feature.CHECKS))
    assert not person(levels).may(see(Feature.LOANS))


def test_nobody_asks_for_a_level_that_nobody_can_have() -> None:
    for feature, level in (
        (Feature.REPORTS, Level.CHANGE),
        (StaffFeature.NETWORK, Level.CHANGE),
        (Feature.LOANS, Level.NO),
    ):
        with pytest.raises(ValueError, match="nobody can have"):
            Needs(feature, level)
    assert change(Feature.NETWORK).level is Level.CHANGE


@pytest.mark.parametrize(
    ("access", "needs"),
    [
        (Access.LENDER, {}),
        (Access.LENDER, by_method(get=Only.SIGNED_IN)),
        (Access.LENDER, by_method(get=Only.SIGNED_IN, post=Only.SIGNED_IN, delete=Only.SIGNED_IN)),
        (Access.LENDER, by_method(get=Only.SIGNED_IN, post=Right.SEE_FULL_NIN)),
        (Access.LENDER, by_method(get=Only.SIGNED_IN, post=see(StaffFeature.NETWORK))),
        (Access.STAFF, by_method(get=Only.SIGNED_IN, post=see(Feature.NETWORK))),
        (Access.STAFF, {}),
        (Access.BORROWER, {}),
        (Access.PUBLIC, by_method(get=Only.SIGNED_IN, post=Only.SIGNED_IN)),
    ],
)
def test_an_endpoint_that_does_not_say_what_it_needs_is_refused(access: Access, needs: Mapping[str, Need]) -> None:
    parts = {"access": access, "limit": LIMIT, "needs": needs, "safe_twice": "x", "get": lambda *_: None}
    with pytest.raises(TypeError, match="needs"):
        type("Forgotten", (ApiView,), {**parts, "post": lambda *_: None})

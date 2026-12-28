from uuid import uuid4

import pytest

from credteller.core.db import Caller, Role


def test_a_lenders_user_needs_a_company() -> None:
    with pytest.raises(ValueError, match="company"):
        Caller(role=Role.LENDER, actor_id=uuid4())


def test_staff_and_borrowers_never_have_one() -> None:
    for role in (Role.STAFF, Role.BORROWER):
        with pytest.raises(ValueError, match="company"):
            Caller(role=role, actor_id=uuid4(), company_id=uuid4())


def test_a_signed_in_caller_has_an_actor() -> None:
    with pytest.raises(ValueError, match="actor"):
        Caller(role=Role.STAFF)
    with pytest.raises(ValueError, match="actor"):
        Caller(actor_id=uuid4())

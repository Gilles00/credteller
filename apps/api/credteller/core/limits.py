"""How often something may be asked. Every endpoint names its limit, or the app doesn't start.

A request is counted before anything else happens, in a transaction of its own, so that one that fails counts too.
"""

from __future__ import annotations

from dataclasses import dataclass

from django.utils.crypto import salted_hmac

from credteller.core.db import Caller, execute, request_transaction
from credteller.core.errors import ApiError

_COUNT = "select private.count_request(%s, %s, %s, %s, %s)"


@dataclass(frozen=True, slots=True)
class Limit:
    """The most requests in `seconds`. Endpoints that share a name share one count.

    Phone companies put many people behind one address, so `per_address` has to be much higher than `per_user`.
    """

    name: str
    per_address: int
    per_user: int | None = None
    per_lender: int | None = None
    seconds: int = 60

    def __post_init__(self) -> None:
        numbers = (self.per_address, self.per_user, self.per_lender, self.seconds)
        if not self.name or any(number is not None and number < 1 for number in numbers):
            raise ValueError("a limit has a name, and numbers of 1 or more")


# What the outside check opens. Its company sends the checks of many customers from the same addresses.
HEALTH = Limit("health", per_address=600)
WORK_LATE = Limit("work_late", per_address=600)
WORK_FAILED = Limit("work_failed", per_address=600)


def address_code(address: str) -> str:
    """What stands for an address in a count. Nobody can get the address back from it."""
    return salted_hmac("credteller.core.limits", address, algorithm="sha256").hexdigest()


def count_visitor(limit: Limit, address: str) -> None:
    """Before we know who it is. The database keeps a keyed code and never the address."""
    # The refusal is raised outside the transaction: inside, it would undo the count.
    with request_transaction(Caller()):
        wait = _count_address(limit, address)
    _refuse(wait)


def count_person(limit: Limit, caller: Caller) -> None:
    """Once we know who it is: the user, then their lender. Always in this order, so that two never block each other."""
    if caller.actor_id is None:
        return
    with request_transaction(caller):
        wait = _count(limit, caller)
    _refuse(wait)


def count_with_the_work(limit: Limit, who: Caller | str) -> None:
    """In the transaction of the work itself, so that only what was done counts. A refusal undoes both. `who` is a
    person, or a visitor's address.
    """
    _refuse(_count_address(limit, who) if isinstance(who, str) else _count(limit, who))


def _count_address(limit: Limit, address: str) -> int:
    values = (limit.name, "address", limit.per_address, limit.seconds, address_code(address))
    return int(execute(_COUNT, values)[0][0])


def _count(limit: Limit, caller: Caller) -> int:
    wait = 0
    if limit.per_user is not None:
        wait = execute(_COUNT, (limit.name, "user", limit.per_user, limit.seconds, None))[0][0]
    if not wait and limit.per_lender is not None and caller.company_id is not None:
        wait = execute(_COUNT, (limit.name, "lender", limit.per_lender, limit.seconds, None))[0][0]
    return wait


def _refuse(wait: int) -> None:
    if wait:
        raise ApiError("TOO_MANY_REQUESTS", wait=wait)

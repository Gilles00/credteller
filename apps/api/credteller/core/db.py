"""Who the database sees.

The API signs in as `credteller_api`, which owns nothing and can read nothing. Each request runs in one transaction
that first switches, for that transaction only, to the role of the person who sent it, and says which person and which
lender. The access rules in the database (row-level security) then allow only that lender's rows, even if a query in
Python forgets a filter.

This is the only module that switches roles (tests/test_static_rules.py checks it).
"""

from __future__ import annotations

import functools
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from enum import StrEnum
from typing import Any
from uuid import UUID

import psycopg
from django.core.exceptions import ImproperlyConfigured
from django.db import connection, transaction

REQUEST_TIMEOUT = "5s"
SYSTEM_TIMEOUT = "30s"

# true = only for this transaction. Nothing may stay on a connection that the next request will share.
_SET_CONTEXT = (
    "select set_config('role', %s, true), set_config('ct.actor_id', %s, true), set_config('ct.company_id', %s, true),"
    " set_config('ct.session_id', %s, true), set_config('ct.visitor', %s, true),"
    " set_config('ct.device', %s, true),"
    " set_config('statement_timeout', %s, true)"
)

_visitor: ContextVar[str] = ContextVar("credteller_visitor", default="")
_device: ContextVar[str] = ContextVar("credteller_device", default="")
_in_system_task: ContextVar[bool] = ContextVar("credteller_in_system_task", default=False)


class Role(StrEnum):
    """The database roles a request can use. Each has its own rights; none can use another's."""

    PUBLIC = "ct_public"  # not signed in
    LENDER = "ct_lender"  # a lender's user
    BORROWER = "ct_borrower"  # a borrower on their own page
    STAFF = "ct_staff"  # CredTeller staff and sales reps


@dataclass(frozen=True, slots=True)
class Caller:
    """Who sent the request, taken from a session the server checked. Never from anything the client sent."""

    role: Role = Role.PUBLIC
    actor_id: UUID | None = None
    company_id: UUID | None = None
    session_id: UUID | None = None

    def __post_init__(self) -> None:
        if (self.role is Role.PUBLIC) != (self.actor_id is None):
            raise ValueError("a signed-in caller has an actor, and a public one has none")
        if (self.role is Role.LENDER) != (self.company_id is not None):
            raise ValueError("a lender's user belongs to a company, and nobody else does")


def execute(sql: str, params: Sequence[Any] = ()) -> list[tuple[Any, ...]]:
    """Run one fixed statement. Values travel apart from the statement, so they can never become part of the SQL.

    `sql` must be a constant written in the code (tests/test_static_rules.py), never built from a value.
    """
    connection.ensure_connection()
    with connection.wrap_database_errors, psycopg.Cursor(connection.connection) as cursor:
        cursor.execute(sql, params)
        return cursor.fetchall() if cursor.description else []


def _text(value: UUID | None) -> str:
    return "" if value is None else str(value)


@contextmanager
def coming_from(address: str, device: str = "") -> Iterator[None]:
    """The internet address of this request, for the record of what was done, and the device, for a session that starts
    in it. Empty when it isn't known.
    """
    tokens = _visitor.set(address), _device.set(device)
    try:
        yield
    finally:
        _visitor.reset(tokens[0])
        _device.reset(tokens[1])


@contextmanager
def _transaction(role: str, who: tuple[str, str, str, str, str], timeout: str) -> Iterator[None]:
    """`who`: the person, the lender, the session, the internet address and the device."""
    try:
        with transaction.atomic():
            execute(_SET_CONTEXT, (role, *who, timeout))
            yield
    finally:
        # Back to the pool now, and not when the request ends. There are only a few, and what comes after can take
        # seconds: comparing a password, or asking another company.
        connection.close()


@contextmanager
def request_transaction(caller: Caller) -> Iterator[None]:
    """The request's one transaction, as the person who sent it. An error undoes all of it."""
    if connection.in_atomic_block:
        raise RuntimeError("the request transaction must be the outermost transaction")
    who = (_text(caller.actor_id), _text(caller.company_id), _text(caller.session_id), _visitor.get(), _device.get())
    with _transaction(caller.role.value, who, REQUEST_TIMEOUT):
        yield


def system_task[**P, R](func: Callable[P, R]) -> Callable[P, R]:
    """Marks a background job or a payment notification: the only code that may act as `ct_worker`."""

    @functools.wraps(func)
    def wrapper(*args: P.args, **kwargs: P.kwargs) -> R:
        token = _in_system_task.set(True)
        try:
            return func(*args, **kwargs)
        finally:
            _in_system_task.reset(token)

    return wrapper


@contextmanager
def system_transaction() -> Iterator[None]:
    """A transaction as `ct_worker`. Refused outside a @system_task function."""
    if not _in_system_task.get():
        raise ImproperlyConfigured("ct_worker is only available inside a @system_task function")
    if connection.in_atomic_block:
        raise RuntimeError("the system transaction must be the outermost transaction")
    with _transaction("ct_worker", ("", "", "", "", ""), SYSTEM_TIMEOUT):
        yield

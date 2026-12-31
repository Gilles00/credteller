"""Rules checked by reading the code itself, so that a mistake fails here and not in production."""

from __future__ import annotations

import ast
import inspect
import json
import re
from pathlib import Path

import pytest
from django.conf import settings
from django.test import RequestFactory
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.exceptions import PermissionDenied
from rest_framework.request import Request

from credteller.core.access import Only, by_method
from credteller.core.limits import HEALTH, Limit
from credteller.core.views import CHANGES, Access, ApiView

PACKAGE = Path(__file__).resolve().parents[1] / "credteller"
DB_MODULE = PACKAGE / "core" / "db.py"
FILES = sorted(PACKAGE.rglob("*.py"))

# Ways to hand SQL to the database. `execute` is ours; the rest are Django's and psycopg's.
SQL_CALLS = {"execute", "executemany", "raw", "extra", "RawSQL", "copy"}
ROLE_SWITCH = re.compile(r"\bset\s+(session\s+|local\s+)?role\b|set_config|ct_worker", re.IGNORECASE)


def constant_names(tree: ast.Module) -> set[str]:
    """Names given a plain text once, at the top of the module: the only names a query may come from."""
    return {
        target.id
        for node in tree.body
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Constant) and isinstance(node.value.value, str)
        for target in node.targets
        if isinstance(target, ast.Name) and target.id.lstrip("_").isupper()
    }


def sql_built_from_values(source: str) -> list[int]:
    tree = ast.parse(source)
    constants = constant_names(tree)
    found = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call) or not node.args:
            continue
        name = node.func.attr if isinstance(node.func, ast.Attribute) else getattr(node.func, "id", "")
        if name not in SQL_CALLS:
            continue
        query = node.args[0]
        fixed = (isinstance(query, ast.Constant) and isinstance(query.value, str)) or (
            isinstance(query, ast.Name) and query.id in constants
        )
        if not fixed:
            found.append(node.lineno)
    return found


def test_sql_is_always_a_fixed_text() -> None:
    """SQL injection needs a query built from a value. No query here is: values always travel apart from it."""
    for path in FILES:
        lines = sql_built_from_values(path.read_text())
        if path == DB_MODULE:
            # The one place that passes on its caller's text; every caller is checked by this same test.
            assert len(lines) == 1, path
        else:
            assert lines == [], f"{path}: lines {lines}"


@pytest.mark.parametrize(
    "bad",
    [
        "execute(f'select * from loan where id = {loan_id}')",
        "execute('select * from loan where id = ' + loan_id)",
        "execute('select * from loan where id = %s' % loan_id)",
        "cursor.execute('select {}'.format(name))",
        "Loan.objects.raw(query)",
        "Loan.objects.extra(where)",
    ],
)
def test_the_rule_finds_sql_built_from_values(bad: str) -> None:
    assert sql_built_from_values(bad) == [1]


def test_only_core_db_switches_roles() -> None:
    for path in FILES:
        if path != DB_MODULE:
            texts = [n.value for n in ast.walk(ast.parse(path.read_text())) if isinstance(n, ast.Constant)]
            assert not any(isinstance(text, str) and ROLE_SWITCH.search(text) for text in texts), path


def endpoints(resolver: URLResolver, prefix: str = "") -> list[tuple[str, type]]:
    found: list[tuple[str, type]] = []
    for entry in resolver.url_patterns:
        if isinstance(entry, URLResolver):
            found += endpoints(entry, prefix + str(entry.pattern))
        elif isinstance(entry, URLPattern):
            found.append((prefix + str(entry.pattern), getattr(entry.callback, "cls", type(entry.callback))))
    return found


def test_every_endpoint_says_who_may_open_it() -> None:
    views = endpoints(get_resolver())
    assert views
    for route, view in views:
        assert issubclass(view, ApiView), route
        assert isinstance(view.access, Access), route
    # The full list of what anyone can open. A new public endpoint is added here on purpose, in review.
    public = {"v1/health", "v1/health/late", "v1/health/failed", "v1/problems", "v1/sign-in/business"}
    for kind in ("v1/", "v1/staff/"):
        steps = ("sign-in", "sign-in/code", "sign-in/link", "sign-in/forget", "forgot-password", "new-password")
        public |= {kind + step for step in steps}
    public |= {"v1/staff/sign-in/app", "v1/staff/sign-in/app/new", "v1/staff/invitation", "v1/staff/join"}
    public |= {"v1/invitation", "v1/invitation/code"}
    assert {route for route, view in views if view.access is Access.PUBLIC} == public
    # Nothing under v1, because the apps pass that on.
    assert {route for route, view in views if view.access is Access.CLOCK} == {"internal/jobs/<slug:queue>"}


def test_every_change_is_refused_from_another_site() -> None:
    # The full list of what takes a change from anywhere. A new one is added here on purpose, in review.
    anywhere = {"v1/problems"}
    views = endpoints(get_resolver())
    assert {route for route, view in views if view.from_anywhere} == anywhere
    tried = set()
    for route, view in views:
        if route in anywhere or view.access is Access.CLOCK:  # The clock's calls are signed.
            continue
        for method in CHANGES:
            if hasattr(view, method):
                # Without a database: this comes before the first query.
                request = RequestFactory().generic(method.upper(), "/", headers={"Sec-Fetch-Site": "cross-site"})
                answer = view.as_view()(request).render()
                assert (answer.status_code, json.loads(answer.content)["code"]) == (403, "NOT_ALLOWED"), route
                tried.add(route)
    assert tried >= {"v1/sign-out", "v1/staff/sign-out"}


def test_only_what_signs_oneself_out_lets_go_of_the_session() -> None:
    views = endpoints(get_resolver())
    assert {route for route, view in views if view.ends_session} == {
        "v1/sign-out",
        "v1/staff/sign-out",
        "v1/staff/me/app/other-phone",
    }


def test_an_endpoint_for_the_clock_stays_closed_until_it_checks_the_signature() -> None:
    parts = {"access": Access.CLOCK, "limit": HEALTH, "safe_twice": "x", "post": lambda *_: None}
    view = type("Unchecked", (ApiView,), parts)
    with pytest.raises(PermissionDenied):
        view().check_permissions(Request(RequestFactory().post("/")))


def test_an_endpoint_that_says_nothing_is_refused() -> None:
    with pytest.raises(TypeError, match="who may open it"):
        type("Forgotten", (ApiView,), {})


def test_every_endpoint_names_its_limit() -> None:
    named: dict[str, Limit] = {}
    for route, view in endpoints(get_resolver()):
        assert isinstance(view.limit, Limit), route
        # Two limits with one name would count in one row, and the lower one would bring the count of the other down.
        assert named.setdefault(view.limit.name, view.limit) == view.limit, route


def test_an_endpoint_without_a_limit_is_refused() -> None:
    with pytest.raises(TypeError, match="must name its limit"):
        type("Unlimited", (ApiView,), {"access": Access.PUBLIC})
    for access in (Access.LENDER, Access.BORROWER, Access.STAFF):
        with pytest.raises(TypeError, match="must count each user"):
            type("OnlyByAddress", (ApiView,), {"access": access, "limit": HEALTH})
    with pytest.raises(TypeError, match="each lender"):
        type("NotByLender", (ApiView,), {"access": Access.LENDER, "limit": Limit("x", per_address=9, per_user=3)})


def test_an_endpoint_for_people_who_are_signed_in_uses_the_database() -> None:
    limit = Limit("x", per_address=9, per_user=3, per_lender=3)
    with pytest.raises(TypeError, match="needs the database"):
        type("Uncounted", (ApiView,), {"access": Access.LENDER, "limit": limit, "uses_database": False})


@pytest.mark.parametrize("method", ["post", "put", "patch", "delete"])
def test_a_public_endpoint_that_changes_something_says_why_twice_is_safe(method: str) -> None:
    parts = {"access": Access.PUBLIC, "limit": HEALTH, method: lambda *_: None}
    with pytest.raises(TypeError, match="safe_twice"):
        type("Forgotten", (ApiView,), parts)
    type("Explained", (ApiView,), {**parts, "safe_twice": "it only counts"})


def test_an_endpoint_with_its_own_transactions_keeps_no_answer_and_holds_the_session() -> None:
    limit = Limit("x", per_address=9, per_user=3, per_lender=3)
    needs = by_method(post=Only.SIGNED_IN)
    parts = {"access": Access.LENDER, "limit": limit, "needs": needs, "own_transactions": "x", "post": lambda *_: None}
    with pytest.raises(TypeError, match="safe_twice"):
        type("KeepsAnAnswer", (ApiView,), parts)
    type("Explained", (ApiView,), {**parts, "safe_twice": "x"})
    for _, view in endpoints(get_resolver()):
        if view.own_transactions and view.access is not Access.PUBLIC:
            source = inspect.getsource(inspect.getmodule(view))  # type: ignore[arg-type]
            assert "request_transaction" not in source, f"{view.__name__} must use self.transaction()"


def test_django_has_no_tables_of_its_own() -> None:
    assert not [app for app in settings.INSTALLED_APPS if app.startswith("django.contrib.")]


def test_json_only_and_closed_by_default() -> None:
    framework = settings.REST_FRAMEWORK
    assert framework["DEFAULT_RENDERER_CLASSES"] == ["rest_framework.renderers.JSONRenderer"]
    assert framework["DEFAULT_PERMISSION_CLASSES"] == ["credteller.core.permissions.DenyAll"]

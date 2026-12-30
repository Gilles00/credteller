"""Nobody can choose the address that they are counted under."""

from __future__ import annotations

import hashlib
import hmac
import time

import pytest
from django.conf import settings
from django.test import RequestFactory

from credteller.core.visitor import UNKNOWN, visitor_address

REAL = "198.51.100.7"


def signed(address: str, *, key: str | None = None, age: int = 0) -> str:
    seconds = int(time.time()) - age
    key = settings.VISITOR_SIGNING_KEYS[0] if key is None else key
    text = f"credteller-visitor;{seconds};{address}"
    return f"{seconds};{address};{hmac.new(key.encode(), text.encode(), hashlib.sha256).hexdigest()}"


def address_of(**headers: str) -> str:
    return visitor_address(RequestFactory().get("/", REMOTE_ADDR=REAL, headers=headers))


def test_the_apps_word_counts_with_either_key() -> None:
    for key in settings.VISITOR_SIGNING_KEYS:
        assert address_of(**{"X-CredTeller-Visitor": signed("203.0.113.9", key=key)}) == "203.0.113.9"


def test_the_signature_is_the_one_the_apps_make(monkeypatch: pytest.MonkeyPatch) -> None:
    """The same example is in packages/core/src/visitor.test.ts."""
    monkeypatch.setattr(settings, "VISITOR_SIGNING_KEYS", ["made-up-key-for-the-tests-of-both-sides"])
    monkeypatch.setattr(time, "time", lambda: 1_800_000_000)
    value = "1800000000;203.0.113.9;d5455351161ad49865f4a1ac3a986c56384b0ad9d9f8369d3bc093c2ca6f48bf"
    assert address_of(**{"X-CredTeller-Visitor": value}) == "203.0.113.9"


@pytest.mark.parametrize("name", ["X-Forwarded-For", "X-Real-IP", "Forwarded", "X-Vercel-Forwarded-For"])
def test_an_address_that_the_visitor_wrote_is_not_used(name: str) -> None:
    assert address_of(**{name: "203.0.113.9"}) == REAL


def test_a_header_that_no_app_signed_is_not_believed(monkeypatch: pytest.MonkeyPatch) -> None:
    # The clock stands still, or 301 seconds ahead is 300 when a second passes before the check.
    monkeypatch.setattr(time, "time", lambda: 1_800_000_000)
    good = signed("203.0.113.9")
    seconds, _, signature = good.split(";")
    for bad in (
        "203.0.113.9",
        "9" * 400 + ";203.0.113.9;x",
        "9" * 5000 + ";203.0.113.9;x",
        ";;",
        "x;203.0.113.9;y",
        f"{seconds};203.0.113.10;{signature}",
        f"{seconds};203.0.113.9;",
        f"{seconds};203.0.113.9;é",
        signed("203.0.113.9", key="another key"),
        signed("203.0.113.9", key=""),
        signed("203.0.113.9", age=301),
        signed("203.0.113.9", age=-301),
        signed("not an address"),
    ):
        assert address_of(**{"X-CredTeller-Visitor": bad}) == REAL, bad


def test_without_keys_no_app_is_believed(monkeypatch: pytest.MonkeyPatch) -> None:
    value = signed("203.0.113.9")
    monkeypatch.setattr(settings, "VISITOR_SIGNING_KEYS", [])
    assert address_of(**{"X-CredTeller-Visitor": value}) == REAL


@pytest.mark.parametrize(
    ("address", "counted_as"),
    [
        ("2001:db8:1:2:aaaa::1", "2001:db8:1:2::/64"),
        ("2001:db8:1:2:bbbb::9", "2001:db8:1:2::/64"),
        ("::ffff:203.0.113.9", "203.0.113.9"),
        ("", UNKNOWN),
        ("203.0.113.9, 10.0.0.1", UNKNOWN),
    ],
)
def test_one_text_for_each_visitor(address: str, counted_as: str) -> None:
    assert visitor_address(RequestFactory().get("/", REMOTE_ADDR=address)) == counted_as


def test_a_request_without_any_address_is_an_answer_not_a_crash() -> None:
    request = RequestFactory().get("/")
    request.META["REMOTE_ADDR"] = None  # What Vercel's runtime fills in when it was told no address.
    assert visitor_address(request) == UNKNOWN

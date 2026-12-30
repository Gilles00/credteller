"""What a password must have, what is kept of it, and what another company hears of it."""

from __future__ import annotations

import json
from threading import BoundedSemaphore
from uuid import UUID

import pytest

from credteller.accounts import passwords
from credteller.accounts.passwords import check_new, hash_of, which
from credteller.core.errors import ApiError

BRIAN, RITAH = UUID(int=1), UUID(int=2)
GOOD = "blue kettle 7 hills"
# What the service knows them by: SHA-1, worked out with another program (sha1sum).
GOOD_THERE = "C3EC5DD9F53892A176E80AB0FADFFA2FEA92B74D"
ANOTHER_THERE = "0E653F1868D237924945D2809C34825D5DF1C94D"  # "another 1"


class Leaks:
    """Stands in for the service that knows leaked passwords."""

    def __init__(self, *lines: str, status: int = 200, fails: Exception | None = None) -> None:
        self.lines, self.status, self.fails = lines, status, fails
        self.asked: list[tuple[str, str, str, dict[str, str]]] = []

    def __call__(self, host: str, *, timeout: float) -> Leaks:
        assert timeout <= 3
        self.host = host
        return self

    def request(self, method: str, path: str, *, headers: dict[str, str]) -> None:
        self.asked.append((method, self.host, path, headers))
        if self.fails:
            raise self.fails

    def getresponse(self) -> Leaks:
        return self

    def read(self, _most: int) -> bytes:
        return "\r\n".join(self.lines).encode()

    def close(self) -> None:
        pass


def refusal(kind: str, password: str) -> tuple[str, list[str]]:
    with pytest.raises(ApiError) as refused:
        check_new(kind, password)
    return refused.value.code, refused.value.body.get("fields", {}).get("password", [])


def test_only_argon2id_is_kept_and_never_twice_the_same() -> None:
    kept = hash_of(GOOD)
    assert kept.startswith("argon2$argon2id$v=19$m=47104,t=2,p=1$")
    assert GOOD not in kept
    assert hash_of(GOOD) != kept
    assert len(kept) <= 200


def test_a_password_is_that_of_who_has_it() -> None:
    known = [(BRIAN, hash_of(GOOD)), (RITAH, hash_of("something else 1"))]
    assert which(GOOD, known) == [BRIAN]
    assert which("something else 1", known) == [RITAH]
    for wrong in (GOOD.upper(), GOOD + " ", " " + GOOD, GOOD[:-1], "x"):
        assert which(wrong, known) == [], wrong
    assert which(GOOD, []) == []


def test_the_same_letters_from_another_keyboard_are_the_same() -> None:
    assert which("Cafe\u0301 number 1", [(BRIAN, hash_of("Caf\u00e9 number 1"))]) == [BRIAN]


def test_with_nobody_to_compare_the_same_work_is_done(monkeypatch: pytest.MonkeyPatch) -> None:
    """Otherwise the time tells who has a password. One round of Argon2id each, with the same numbers."""
    import argon2

    rounds: list[tuple[int, int, int]] = []

    def count(real: object) -> object:
        def counted(self: argon2.PasswordHasher, *args: object, **kwargs: object) -> object:
            rounds.append((self.time_cost, self.memory_cost, self.parallelism))
            return real(self, *args, **kwargs)  # type: ignore[operator]

        return counted

    known = [(BRIAN, hash_of(GOOD))]
    low = argon2.low_level.hash_secret

    def counted_low(*args: object, **kwargs: object) -> bytes:
        rounds.append((0, 0, 0))
        return low(*args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr(argon2.low_level, "hash_secret", counted_low)
    monkeypatch.setattr(argon2.PasswordHasher, "verify", count(argon2.PasswordHasher.verify))
    which("wrong", known)
    with_somebody = len(rounds)
    which("wrong", [])
    assert (with_somebody, len(rounds)) == (1, 2)


def test_who_finds_no_room_hears_it_and_the_next_has_room(monkeypatch: pytest.MonkeyPatch) -> None:
    room = BoundedSemaphore(1)
    monkeypatch.setattr(passwords, "_ROOM", room)
    monkeypatch.setattr(passwords, "_ROOM_SECONDS", 0.01)
    kept = hash_of(GOOD)
    with room:
        for work in (lambda: hash_of(GOOD), lambda: which(GOOD, []), lambda: which(GOOD, [(BRIAN, kept)])):
            with pytest.raises(ApiError) as no_room:
                work()
            assert no_room.value.code == "UNAVAILABLE"
    assert which(GOOD, [(BRIAN, kept)]) == [BRIAN]


@pytest.mark.parametrize(
    ("kind", "password", "missing"),
    [
        ("lender", "abc 123", ["At least 8 characters."]),
        ("lender", "only letters", ["At least one number."]),
        ("lender", "1234 5678 90", ["At least one letter."]),
        ("lender", "", ["At least 8 characters.", "At least one number.", "At least one letter."]),
        ("staff", "elevenchar1", ["At least 12 characters."]),
        # Eight signs on the screen that are seven once the accent joins its letter.
        ("lender", "cafe\u0301 12", ["At least 8 characters."]),
        # Two signs, of which one stands for eighteen letters.
        ("staff", "\ufdfa1", ["At least 12 characters."]),
    ],
)
def test_a_password_that_is_too_easy(
    kind: str, password: str, missing: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(passwords, "HTTPSConnection", None)  # Nobody else is asked about it.
    assert refusal(kind, password) == ("VALIDATION_FAILED", missing)


def test_the_service_hears_five_characters_of_the_hash_and_no_more(monkeypatch: pytest.MonkeyPatch) -> None:
    service = Leaks("0018A45C4D1DEF81644B54AB7F969B88D65:3", ANOTHER_THERE[5:] + ":12")
    monkeypatch.setattr(passwords, "HTTPSConnection", service)
    check_new("staff", GOOD)
    assert service.asked == [
        ("GET", "api.pwnedpasswords.com", f"/range/{GOOD_THERE[:5]}", {"Add-Padding": "true"}),
    ]
    assert GOOD not in json.dumps(service.asked)


def test_a_leaked_password_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    rest = GOOD_THERE[5:]
    monkeypatch.setattr(passwords, "HTTPSConnection", Leaks("0" * 35 + ":1", f"{rest}:7"))
    assert refusal("lender", GOOD) == ("LEAKED_PASSWORD", [])
    # Padding: a line that is made up, with a count of 0.
    monkeypatch.setattr(passwords, "HTTPSConnection", Leaks(f"{rest}:0"))
    check_new("lender", GOOD)


@pytest.mark.parametrize(
    "service",
    [Leaks(status=503), Leaks(), Leaks(fails=TimeoutError()), Leaks(fails=ConnectionResetError()), Leaks("é:1")],
)
def test_without_an_answer_there_is_no_new_password(
    service: Leaks, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(passwords, "HTTPSConnection", service)
    assert refusal("lender", GOOD) == ("UNAVAILABLE", [])
    assert GOOD not in capsys.readouterr().out

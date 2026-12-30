"""What an email says, and what it never says."""

from __future__ import annotations

import html
import json
import re
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from django.test import override_settings

from credteller.messages import words
from credteller.messages.codes import code_of, id_in, is_code_of, token_of
from credteller.messages.words import KINDS, write

ID = UUID("6f1e1c1e-0000-4000-8000-0000000000cc")
TOKENS = Path(__file__).resolve().parents[3] / "design" / "tokens" / "credteller.tokens.json"


@override_settings(SECRET_KEY="a" * 50)
def test_the_code_comes_from_the_id_and_the_key_of_the_server() -> None:
    code = code_of(ID)
    assert re.fullmatch(r"\d{6}", code)
    assert (is_code_of(ID, code), is_code_of(uuid4(), code), is_code_of(ID, ""), is_code_of(ID, "é")) == (
        True, False, False, False,
    )  # fmt: skip
    assert id_in(token_of(ID)) == ID
    with override_settings(SECRET_KEY="b" * 50):
        assert not is_code_of(ID, code)
        assert code_of(ID) != code
        assert id_in(token_of(ID)) == ID
        old = token_of(ID)
    assert id_in(old) is None, "a link that was made with another key"


def test_a_code_goes_on_working_while_the_key_is_changed() -> None:
    with override_settings(SECRET_KEY="a" * 50):
        code, token = code_of(ID), token_of(ID)
    with override_settings(SECRET_KEY="b" * 50, SECRET_KEY_FALLBACKS=["a" * 50]):
        assert is_code_of(ID, code)
        assert id_in(token) == ID


def test_a_link_that_we_did_not_make_is_nothing() -> None:
    token = token_of(ID)
    for bad in ("", "x", "é", token[:-4], token + "AAAA", token_of(uuid4())[:22] + token[22:], "A" * 64):
        assert id_in(bad) is None, bad


def test_codes_are_spread_evenly() -> None:
    codes = [code_of(uuid4()) for _ in range(5000)]
    assert len(set(codes)) > 4950
    assert all(400 < sum(code[0] == digit for code in codes) < 600 for digit in "0123456789")


def test_the_email_has_the_code_and_the_link_but_not_in_the_subject() -> None:
    email = write("sign_in_code", {"person": "Nakato Grace"}, ID)
    code = code_of(ID)
    link = f"http://localhost:3001/sign-in/link#{token_of(ID)}"
    for body in (email.text, email.html):
        assert f"{code[:3]} {code[3:]}" in body
        assert link in body
        assert "Hello Nakato Grace," in body
    assert not re.search(r"\d", email.subject)


@pytest.mark.parametrize(
    ("typed", "shown"),
    [
        ("Win money at evil.example", "Win money at evil. example"),
        ("https://evil.example/pay", "https: / / evil. example/ pay"),
        ("pay@evil.example", "pay@ evil. example"),
        ("evil\uff0eexample", "evil. example"),
        ("evil\u3002example", "evil\u3002 example"),
        ("evil\u200b.\u2060example", "evil. example"),
        ("\u202eelpmaxe.live", "elpmaxe. live"),
        ("Kato\r\nBcc: someone", "Kato Bcc: someone"),
        ("Kato Quick Loans Ltd.", "Kato Quick Loans Ltd."),
        ("Ñíkà O'Brien", "Ñíkà O'Brien"),
        ("x" * 200, "x" * 79 + "…"),
    ],
)
def test_a_name_is_only_ever_text(typed: str, shown: str) -> None:
    email = write("sign_in_code", {"person": typed}, ID)
    assert f"Hello {shown}, type" in email.text
    assert f"Hello {html.escape(shown)}, type" in email.html


def test_a_name_is_never_html() -> None:
    email = write("sign_in_code", {"person": '<a href="x">{link}</a>&amp;'}, ID)
    assert re.findall(r"<a [^>]*href=\"([^\"]*)", email.html) == [f"http://localhost:3001/sign-in/link#{token_of(ID)}"]
    assert "{link}" in email.html


@pytest.mark.parametrize("kind", KINDS)
def test_no_email_fetches_anything_or_leads_anywhere_else(kind: str) -> None:
    """A picture or a font from outside would tell someone that the email was opened."""
    names = dict.fromkeys(("person", "business", "role", "branch", "inviter"), "Nakato")
    email = write(kind, names, ID)
    assert set(re.findall(r"https?://[^/\"\s]+", email.html + email.text)) == {"http://localhost:3001"}
    assert not re.search(r"<(img|link|script|style|iframe)|url\(|@import", email.html)


def test_the_colours_are_those_of_figma() -> None:
    known = {token["hex"] for token in json.loads(TOKENS.read_text())["primitives"]}
    assert {words.INK, words.GREY, words.LIGHT_GREY, words.PAPER, words.YELLOW} <= known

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

KIND = "sign_in_code"
ID = UUID("6f1e1c1e-0000-4000-8000-0000000000cc")
ROOT = Path(__file__).resolve().parents[3]
TOKENS = ROOT / "design" / "tokens" / "credteller.tokens.json"


@override_settings(SECRET_KEY="a" * 50)
def test_the_code_comes_from_the_id_and_the_key_of_the_server() -> None:
    code = code_of(KIND, ID)
    assert re.fullmatch(r"\d{6}", code)
    assert is_code_of(KIND, ID, code)
    assert not is_code_of(KIND, uuid4(), code)
    assert not any(is_code_of(KIND, ID, typed) for typed in ("", "é", code + " ", code[:5]))
    assert id_in(KIND, token_of(KIND, ID)) == ID
    with override_settings(SECRET_KEY="b" * 50):
        assert not is_code_of(KIND, ID, code)
        assert code_of(KIND, ID) != code
        assert id_in(KIND, token_of(KIND, ID)) == ID
        old = token_of(KIND, ID)
    assert id_in(KIND, old) is None, "a link that was made with another key"


def test_a_code_goes_on_working_while_the_key_is_changed() -> None:
    with override_settings(SECRET_KEY="a" * 50):
        code, token = code_of(KIND, ID), token_of(KIND, ID)
    with override_settings(SECRET_KEY="b" * 50, SECRET_KEY_FALLBACKS=["a" * 50]):
        assert is_code_of(KIND, ID, code)
        assert id_in(KIND, token) == ID


def test_a_link_that_we_did_not_make_is_nothing() -> None:
    token = token_of(KIND, ID)
    for bad in (
        "",
        "x",
        "é",
        token[:-4],
        token + "AAAA",
        token + "!",
        token[:32] + "\n" + token[32:],
        token_of(KIND, uuid4())[:22] + token[22:],
        "A" * 64,
    ):
        assert id_in(KIND, bad) is None, bad


def test_codes_are_spread_evenly() -> None:
    codes = [code_of(KIND, uuid4()) for _ in range(5000)]
    assert len(set(codes)) > 4950
    assert all(400 < sum(code[0] == digit for code in codes) < 600 for digit in "0123456789")


def test_the_email_has_the_code_and_the_link_but_not_in_the_subject() -> None:
    email = write("sign_in_code", {"person": "Nakato Grace"}, ID)
    code = code_of(KIND, ID)
    link = f"http://localhost:3001/sign-in/link#{token_of(KIND, ID)}"
    for body in (email.text, email.html):
        assert f"{code[:3]} {code[3:]}" in body
        assert link in body
        assert "Hello Nakato Grace," in body
    assert not re.search(r"\d", email.subject)


@pytest.mark.parametrize(
    ("typed", "shown"),
    [
        ("Win money at evil.example", "Win money at evil example"),
        ("https://evil.example/pay", "https evil example pay"),
        ("www.evil.co", "www. evil co"),
        ("pay@evil.example", "pay evil example"),
        ("evil\uff0eexample", "evil example"),
        ("evil\u3002example", "evil example"),
        ("evil\u200b.\u2060example", "evil example"),
        ("\u202eelpmaxe.live", "elpmaxe live"),
        ("Kato\r\nBcc: someone", "Kato Bcc someone"),
        ("Kato. Send it to +256 772-123.456 now", "Kato Send it to now"),
        ("Kato \u0660\u0667\u0667\u0662\u0661\u0662\u0663", "Kato"),
        ("Kato (0)7(7)2 1", "Kato ("),
        ("Loans 4 You 2026", "Loans 4 You 2026"),
        ("{{ unsubscribe }}{% now %}", "unsubscribe now"),
        ("K\u3164a\u034fto\u2800", "Kato"),
        ("Ka" + "\u0301\u0302\u0303\u0304" + "to", "K\u00e1\u0302\u0303to"),
        ("J. Kato Ltd.", "J. Kato Ltd."),
        ("Ñíkà O'Brien-Okello", "Ñíkà O'Brien-Okello"),
        ("ናካቶ กาโต้", "ናካቶ กาโต้"),
        ("x" * 200, "x" * 39 + "…"),
        ("+++", "there"),
    ],
)
def test_a_name_is_only_ever_text(typed: str, shown: str) -> None:
    email = write("sign_in_code", {"person": typed}, ID)
    assert f"Hello {shown}, type" in email.text
    assert f"Hello {html.escape(shown)}, type" in email.html


def test_a_name_is_never_html() -> None:
    email = write("sign_in_code", {"person": '<a href="x">{link}</a>&amp;'}, ID)
    assert re.findall(r"<a [^>]*href=\"([^\"]*)", email.html) == [
        f"http://localhost:3001/sign-in/link#{token_of(KIND, ID)}"
    ]
    assert "Hello a href x link a &amp;amp, type" in email.html


def test_a_code_belongs_to_one_kind_of_message() -> None:
    assert code_of("invitation", ID) != code_of(KIND, ID)
    assert not is_code_of("invitation", ID, code_of(KIND, ID))
    assert id_in("invitation", token_of(KIND, ID)) is None


@pytest.mark.parametrize("kind", KINDS)
def test_no_email_fetches_anything_or_leads_anywhere_else(kind: str) -> None:
    """A picture or a font from outside would tell someone that the email was opened."""
    names = dict.fromkeys(("person", "business", "role", "branch", "owner", "invited"), "Nakato")
    email = write(kind, names, ID)
    app = "http://localhost:3002" if kind.startswith("staff_") else "http://localhost:3001"
    assert set(re.findall(r"https?://[^/\"\s]+", email.html + email.text)) == {app}
    assert not re.search(r"<(img|link|script|style|iframe)|url\(|@import", email.html)


def test_what_the_database_tells_staff_has_words() -> None:
    """Otherwise the email waits, is tried again and is given up, and nobody hears it."""
    made = " ".join(file.read_text() for file in (ROOT / "supabase/migrations").glob("*.sql"))
    kinds = set(re.findall(r"tell_staff\([^;]*?'(staff_\w+)'\)", made))
    assert {"staff_turned_off", "staff_role_edited"} <= kinds <= set(KINDS)


def test_the_colours_are_those_of_figma() -> None:
    known = {token["hex"] for token in json.loads(TOKENS.read_text())["primitives"]}
    assert {words.INK, words.GREY, words.LIGHT_GREY, words.PAPER, words.YELLOW} <= known

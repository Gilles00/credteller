"""The words of every email, and the one layout they share (Figma, Users and roles 4a).

The words are fixed. Only names come from people, and a name is shown as text: never as HTML, and never as something
that a mail program makes a link of.
"""

from __future__ import annotations

import html
import re
import unicodedata
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from functools import partial
from uuid import UUID

from django.conf import settings

from credteller.messages.codes import code_of, token_of

LONGEST_NAME = 40
_SIGNS = frozenset("'\u2019-.,&()")
UNSEEN = re.compile(
    "[\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u2800\u3164\ufe00-\ufe0f\uffa0\U0001d159\U000e0100-\U000e01ef]"
)
_PHONE_NUMBER = re.compile(r"\d(?:[^\w]*\d){4,}")
_PILE_OF_MARKS = re.compile(r"([\u0300-\u036f]{2})[\u0300-\u036f]+")
_STOP = re.compile(r"\.(?=\S)")
_SHORT_FORM = re.compile(r"\W*\w{1,3}\.\W*")

# From design/tokens (tests/test_message_words.py compares them). A mail program knows no variables.
INK, GREY, LIGHT_GREY, PAPER, YELLOW = "#212121", "#616161", "#757575", "#FAFAFA", "#FEBB1B"


@dataclass(frozen=True, slots=True)
class Words:
    """What one kind of message says. A subject is in the lists of the email company, so it never has the code."""

    subject: str
    title: str
    text: str
    button: str
    small: str
    why: str
    app: str  # Where the button leads: which app, and which page of it.
    page: str
    has_code: bool = False
    has_link: bool = True  # Does the button prove something? Otherwise it only opens CredTeller.


@dataclass(frozen=True, slots=True)
class Email:
    subject: str
    text: str
    html: str


def _name(names: Mapping[str, str], which: str, longest: int = LONGEST_NAME) -> str:
    """A name as someone typed it, without what could mislead whoever reads the email: a link, a phone number, a new
    sentence, a template's signs, and what can't be seen."""
    typed = UNSEEN.sub("", unicodedata.normalize("NFKC", names[which]))
    kept = "".join(
        char if char in _SIGNS or char.isdecimal() or unicodedata.category(char)[0] in "LM" else " "
        for char in typed
        if char.isspace() or unicodedata.category(char)[0] != "C"
    )
    kept = _PILE_OF_MARKS.sub(r"\1", _PHONE_NUMBER.sub("", kept))
    # A full stop stays after an initial or a short form: J. Kato, Kato Ltd.
    words = [word if _SHORT_FORM.fullmatch(word) else word.replace(".", " ") for word in _STOP.sub(". ", kept).split()]
    name = " ".join(" ".join(words).split())
    return name if len(name) <= longest else name[: longest - 1].rstrip() + "…"


_ONCE = (
    "The code and the button work once, for 15 minutes, in the browser where you asked for them. If you didn't ask,"
    " ignore this email{}. CredTeller will never ask you for the code by phone."
)


def _sign_in_code(app: str, names: Mapping[str, str]) -> Words:
    return Words(
        subject="Your code for CredTeller",
        title="Sign in to CredTeller",
        text=f"Hello {_name(names, 'person') or 'there'}, type this code where you are signing in, or tap the button:",
        button="Sign in",
        small=_ONCE.format(""),
        why="You get this email because someone typed this address to sign in.",
        app=app,
        page="/sign-in/link",
        has_code=True,
    )


def _new_password_code(app: str, names: Mapping[str, str]) -> Words:
    return Words(
        subject="Your code for a new password",
        title="Set a new password",
        text=f"Hello {_name(names, 'person') or 'there'}, type this code on CredTeller, or tap the button:",
        button="Set a new password",
        small=_ONCE.format(": your password stays as it is"),
        why="You get this email because someone asked for a new password for this address.",
        app=app,
        page="/sign-in/link",
        has_code=True,
    )


def _confirm_code(app: str, names: Mapping[str, str]) -> Words:
    return Words(
        subject="Your code for CredTeller",
        title="Show that it is you",
        text=f"Hello {_name(names, 'person') or 'there'}, type this code on CredTeller to go on:",
        button="Open CredTeller",
        small=(
            "The code works once, for 15 minutes. If you weren't doing anything on CredTeller, someone else may be"
            " signed in as you: tell who is in charge at once. CredTeller will never ask you for the code by phone."
        ),
        why="You get this email because something important on CredTeller needs one more code.",
        app=app,
        page="/",
        has_code=True,
        has_link=False,
    )


def _staff_invitation(names: Mapping[str, str]) -> Words:
    return Words(
        subject="Your invitation to CredTeller",
        title="Join CredTeller's staff",
        text=(
            f"Hello {_name(names, 'person') or 'there'}, you were added to CredTeller's staff. Your role is"
            f" {_name(names, 'role')}. Tap the button to choose a password:"
        ),
        button="Join",
        small=(
            "The button works once, for 3 days. If you don't expect this, ignore this email. CredTeller will never"
            " ask you for your password."
        ),
        why="You get this email because CredTeller added this address to its staff.",
        app="console",
        page="/join",
    )


def _invitation(names: Mapping[str, str]) -> Words:
    owner, business = _name(names, "owner") or "The owner", _name(names, "business") or "a business"
    branch = _name(names, "branch")
    return Words(
        subject=f"{owner} invited you to {business}",
        title=f"Join {business}",
        text=(
            f"Hello {_name(names, 'person') or 'there'}, {owner} added you to {business} on CredTeller. Your role is"
            f" {_name(names, 'role')}{f' at {branch}' if branch else ''}. Check your name and role, then type the code"
            " we send you:"
        ),
        button="Join",
        small=(
            f"The button works once, for 3 days. If you don't know {owner} or {business}, ignore this email. Nobody can"
            " join without the code. CredTeller will never ask you for it by phone."
        ),
        why=f"You get this email because {owner} typed this address to add you as a user.",
        app="lender",
        page="/join",
    )


def _join_code(names: Mapping[str, str]) -> Words:
    return Words(
        subject="Your code for CredTeller",
        title=f"Join {_name(names, 'business') or 'CredTeller'}",
        text=f"Hello {_name(names, 'person') or 'there'}, type this code on the page where you are joining:",
        button="Open CredTeller",
        small=(
            "The code works once, for 15 minutes, in the browser where you opened the invitation. If you didn't open"
            " one, ignore this email. CredTeller will never ask you for the code by phone."
        ),
        why="You get this email because someone opened the invitation that was sent to this address.",
        app="lender",
        page="/",
        has_code=True,
        has_link=False,
    )


def _invitation_came_back(names: Mapping[str, str]) -> Words:
    invited = _name(names, "invited") or "someone"
    return Words(
        subject="An invitation did not arrive",
        title="The email did not arrive",
        text=(
            f"Hello {_name(names, 'person') or 'there'}, your invitation to {invited} did not arrive. Check the"
            " address, then send it again:"
        ),
        button="Open users and roles",
        small="Until then nobody can join with it, and it takes one of your users. You can also cancel it there.",
        why="You get this email because you are the owner of a business on CredTeller.",
        app="lender",
        page="/settings/users",
        has_link=False,
    )


def _staff_invitation_came_back(names: Mapping[str, str]) -> Words:
    invited = _name(names, "invited") or "someone"
    return Words(
        subject="An invitation did not arrive",
        title="The email did not arrive",
        text=(
            f"Hello {_name(names, 'person') or 'there'}, your invitation to {invited} did not arrive. Check the"
            " address, then send it again:"
        ),
        button="Open users",
        small="Until then nobody can join with it. You can also cancel it there.",
        why="You get this email because you invited someone to CredTeller's staff.",
        app="console",
        page="/users",
        has_link=False,
    )


_ASK_A_MAIN_ADMIN = "If you don't expect this, ask a main admin."


def _staff_role_changed(names: Mapping[str, str]) -> Words:
    return Words(
        subject="Your role at CredTeller changed",
        title="You have another role",
        text=(
            f"Hello {_name(names, 'person') or 'there'}, a main admin changed your role. It is now"
            f" {_name(names, 'role')}. You were signed out, so sign in again to go on:"
        ),
        button="Sign in",
        small=_ASK_A_MAIN_ADMIN,
        why="You get this email because you are on CredTeller's staff.",
        app="console",
        page="/sign-in",
        has_link=False,
    )


def _staff_role_edited(names: Mapping[str, str]) -> Words:
    return Words(
        subject="What your role at CredTeller can do changed",
        title="Your role was changed",
        text=(
            f"Hello {_name(names, 'person') or 'there'}, a main admin changed the role {_name(names, 'role')},"
            " which you have. What you can see and change may be different now. You don't have to do anything."
        ),
        button="Open CredTeller",
        small=_ASK_A_MAIN_ADMIN,
        why="You get this email because you are on CredTeller's staff.",
        app="console",
        page="/",
        has_link=False,
    )


def _staff_turned_off(names: Mapping[str, str]) -> Words:
    return Words(
        subject="Your access to CredTeller is off",
        title="Your access is off",
        text=(
            f"Hello {_name(names, 'person') or 'there'}, a main admin turned off your access to CredTeller. You were"
            " signed out, and you can't sign in any more."
        ),
        button="Open CredTeller",
        small=_ASK_A_MAIN_ADMIN,
        why="You get this email because you were on CredTeller's staff.",
        app="console",
        page="/sign-in",
        has_link=False,
    )


def _staff_app_taken_away(names: Mapping[str, str]) -> Words:
    return Words(
        subject="Your authenticator app for CredTeller was taken away",
        title="Set up your app again",
        text=(
            f"Hello {_name(names, 'person') or 'there'}, a main admin took away your authenticator app and the"
            " codes that you wrote down. They don't work any more, and you are signed out everywhere. Sign in with your"
            " password and set up the app on the phone that you have now:"
        ),
        button="Sign in",
        small="Did you forget the password too, or didn't you ask for this? Call a main admin.",
        why="You get this email because you are on CredTeller's staff.",
        app="console",
        page="/sign-in",
        has_link=False,
    )


def _staff_other_phone(names: Mapping[str, str]) -> Words:
    return Words(
        subject="You are moving your authenticator app to another phone",
        title="Set up your app on the other phone",
        text=(
            f"Hello {_name(names, 'person') or 'there'}, the app on your old phone and the codes that you wrote"
            " down don't work any more, and you are signed out everywhere. Sign in with your password and set up the"
            " app on the other phone:"
        ),
        button="Sign in",
        small="Did you forget the password, or wasn't this you? Call another main admin.",
        why="You get this email because you are on CredTeller's staff.",
        app="console",
        page="/sign-in",
        has_link=False,
    )


def _staff_new_codes(names: Mapping[str, str]) -> Words:
    return Words(
        subject="You have new codes for a lost phone",
        title="Your old codes don't work any more",
        text=(
            f"Hello {_name(names, 'person') or 'there'}, you made eight new codes on CredTeller, for when your phone"
            " is lost. Keep them on paper, and throw the old ones away."
        ),
        button="Open CredTeller",
        small="If this wasn't you, call another main admin now.",
        why="You get this email because you are on CredTeller's staff.",
        app="console",
        page="/",
        has_link=False,
    )


def _staff_turned_on(names: Mapping[str, str]) -> Words:
    return Words(
        subject="Your access to CredTeller is on again",
        title="You can sign in again",
        text=(
            f"Hello {_name(names, 'person') or 'there'}, a main admin turned on your access to CredTeller. Your role is"
            f" {_name(names, 'role')}. Sign in as you did before:"
        ),
        button="Sign in",
        small=_ASK_A_MAIN_ADMIN,
        why="You get this email because you are on CredTeller's staff.",
        app="console",
        page="/sign-in",
        has_link=False,
    )


# One for each kind of message that a database function puts in. A code is good for its own kind and for no other, so
# staff and lenders each have theirs (private.words_for_code).
KINDS: dict[str, Callable[[Mapping[str, str]], Words]] = {
    "sign_in_code": partial(_sign_in_code, "lender"),
    "staff_sign_in_code": partial(_sign_in_code, "console"),
    "new_password_code": partial(_new_password_code, "lender"),
    "staff_new_password_code": partial(_new_password_code, "console"),
    "confirm_code": partial(_confirm_code, "lender"),
    "staff_confirm_code": partial(_confirm_code, "console"),
    "staff_invitation": _staff_invitation,  # private.send_invitation
    "invitation": _invitation,
    "invitation_came_back": _invitation_came_back,  # private.tell_owner_it_came_back
    "staff_invitation_came_back": _staff_invitation_came_back,  # private.tell_main_admin_it_came_back
    "staff_role_changed": _staff_role_changed,  # private.tell_staff, and the two below
    "staff_turned_off": _staff_turned_off,
    "staff_role_edited": _staff_role_edited,  # private.save_staff_role
    "staff_turned_on": _staff_turned_on,
    "staff_app_taken_away": _staff_app_taken_away,  # private.take_app_away and private.app_is_lost
    "staff_other_phone": _staff_other_phone,  # private.other_phone
    "staff_new_codes": _staff_new_codes,  # private.my_new_codes
    "join_code": _join_code,  # private.start_join
}

_TEXT = """{title}

{text}
{code}
{button}: {link}

{small}

CredTeller by Loomatic Systems · {why}
"""

_FONT = "font-family:Inter,'Helvetica Neue',Arial,sans-serif"
_CODE = (
    '<p style="margin:0 0 20px;font-size:32px;line-height:40px;font-weight:600;letter-spacing:4px;'
    f'color:{INK}">{{}}</p>'
)
# Tables and styles on each part, because mail programs know little else. No picture and nothing from another address:
# opening the email tells nobody anything. A company may add something: docs/delivery/setup/accounts.md.
_HTML = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">
<title>{{title}}</title>
</head>
<body style="margin:0;padding:0;background:{PAPER};{_FONT}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{PAPER}">
<tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;{_FONT}">
<tr><td style="background:#FFFFFF;border-radius:16px;padding:32px">
<p style="margin:0 0 20px;font-size:18px;line-height:32px;font-weight:600;color:{INK}">
<span style="display:inline-block;width:32px;border-radius:8px;background:{YELLOW};font-size:14px;text-align:center"
 aria-hidden="true">C</span>&nbsp; CredTeller</p>
<h1 style="margin:0 0 20px;font-size:24px;line-height:32px;font-weight:600;color:{INK}">{{title}}</h1>
<p style="margin:0 0 20px;font-size:16px;line-height:24px;color:{GREY}">{{text}}</p>
{{code}}
<a href="{{link}}" style="display:block;margin:0 0 20px;padding:12px 24px;border-radius:9999px;background:{YELLOW};
color:{INK};font-size:16px;line-height:24px;font-weight:600;text-align:center;text-decoration:none">{{button}}</a>
<p style="margin:0;font-size:12px;line-height:16px;color:{LIGHT_GREY}">{{small}}</p>
</td></tr>
<tr><td style="padding:20px 0 0;font-size:12px;line-height:16px;color:{LIGHT_GREY}">
CredTeller by Loomatic Systems · {{why}}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
"""


def write(kind: str, names: Mapping[str, str], secret_id: UUID | None) -> Email:
    words = KINDS[kind](names)
    code = code_of(kind, secret_id) if secret_id and words.has_code else ""
    proof = f"#{token_of(kind, secret_id)}" if secret_id and words.has_link else ""
    spaced = f"{code[:3]} {code[3:]}".strip()  # As in Figma. Whoever reads the code takes the space out.
    parts = {
        "title": words.title,
        "text": words.text,
        "button": words.button,
        "small": words.small,
        "why": words.why,
        # After #, so that it never reaches our own server's log. A company that follows links (Brevo) does see it, but
        # that has the whole email anyway.
        "link": f"{settings.APP_ORIGINS[words.app]}{words.page}{proof}",
    }
    safe = {name: html.escape(part) for name, part in parts.items()}
    return Email(
        subject=words.subject,
        text=_TEXT.format(**parts, code=f"\n{spaced}\n" if code else ""),
        html=_HTML.format(**safe, code=_CODE.format(spaced) if code else ""),
    )

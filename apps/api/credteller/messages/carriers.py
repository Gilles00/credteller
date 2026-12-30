"""The companies that carry our email (D83). Each one takes a message and gives back its own number for it.

What a company answers is never logged or told as it is: it can quote the address. Only its name and the status.
"""

from __future__ import annotations

import json
import time
from base64 import b64encode
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime
from http import HTTPStatus
from http.client import HTTPSConnection
from typing import TYPE_CHECKING, Any, Protocol

from credteller.core.deadline import within

if TYPE_CHECKING:
    from credteller.messages.words import Email

SENDER_NAME = "CredTeller"
DEADLINE_SECONDS = 5  # Then the other company gets it.
_MOST_BYTES = 4_194_304
_MOST_NEWS = 1000
_EARLIER_SECONDS = 600
_LONGEST_NUMBER = 200
_ABOUT_THE_MESSAGE = {HTTPStatus.BAD_REQUEST, HTTPStatus.UNPROCESSABLE_ENTITY}


class NotTakenError(Exception):
    """A company didn't take a message. `refused`: because of the message itself, so asking again changes nothing."""

    def __init__(self, carrier: str, status: int, *, refused: bool = False) -> None:
        super().__init__(f"{carrier} answered {status}")
        self.carrier, self.status, self.refused = carrier, status, refused


class Carrier(Protocol):
    @property
    def name(self) -> str: ...

    def send(self, to: str, email: Email) -> str | None: ...

    def news(self, since: datetime) -> dict[str, str]:
        """By the company's number: arrived, no_such_address or bounced. Nothing for what isn't known yet."""


def _ask(carrier: str, host: str, path: str, headers: dict[str, str], body: dict[str, Any] | None = None) -> object:
    """The company's answer, as it is. It can be anything, so take out what you need with _part.

    Without a body it is a question, and changes nothing.
    """

    def ask() -> tuple[int, bytes]:
        connection = HTTPSConnection(host, timeout=DEADLINE_SECONDS)
        try:
            kind = {"Content-Type": "application/json", "Accept": "application/json"}
            connection.request(
                "GET" if body is None else "POST", path, json.dumps(body) if body else None, {**kind, **headers}
            )
            answer = connection.getresponse()
            return answer.status, answer.read(_MOST_BYTES)
        finally:
            connection.close()

    status, text = within(DEADLINE_SECONDS, ask)
    if not HTTPStatus.OK <= status < HTTPStatus.MULTIPLE_CHOICES:
        raise NotTakenError(carrier, status, refused=status in _ABOUT_THE_MESSAGE)
    try:
        return json.loads(text)
    except ValueError, RecursionError:
        return None  # It was taken all the same. Sending it with the other company too would make two.


def _part(answer: Any, *steps: str | int) -> object:
    for step in steps:
        try:
            answer = answer[step]
        except KeyError, IndexError, TypeError:
            return None
    return answer


def _number(value: object) -> str | None:
    """A company's own number for a message, or None when it can't be one."""
    number = str(value) if isinstance(value, str | int) and value else ""
    return number if number.isascii() and number.isprintable() and 0 < len(number) <= _LONGEST_NUMBER else None


def _list(answer: object, name: str) -> list[object]:
    found = _part(answer, name)
    return found if isinstance(found, list) else []


# The words of each company for what became of an email. Brevo is asked for these and no others: anyone can open one
# a thousand times, and hide the rest. It takes 2 questions in a second, and 5 in a minute:
# https://developers.brevo.com/docs/api-limits
_BREVO = {"delivered": "arrived", "hardBounces": "no_such_address", "softBounces": "bounced", "blocked": "bounced"}
_BREVO_PAUSE_SECONDS = 0.6
_NEWS_SECONDS = 8  # For all its questions together: a slow call holds up the codes of others.
_MAILJET = {
    **dict.fromkeys(("sent", "opened", "clicked", "unsub", "spam"), "arrived"),
    **dict.fromkeys(("bounce", "hardbounced", "softbounced", "blocked"), "bounced"),
}
_MAILJET_NO_SUCH_ADDRESS = (1, 2, 4, 5)  # StateID: no such person, a mailbox out of use, no such domain, no mail there


def _mailjet_news(message: object) -> str | None:
    status = _part(message, "Status")
    news = _MAILJET.get(status) if isinstance(status, str) else None
    return "no_such_address" if news == "bounced" and _part(message, "StateID") in _MAILJET_NO_SUCH_ADDRESS else news


def _best(found: Iterable[tuple[object, str | None]]) -> dict[str, str]:
    """One word for each number. One email can have many events, and when it arrived, it arrived."""
    news: dict[str, str] = {}
    for value, word in found:
        number = _number(value)
        if number and word and news.get(number) != "arrived":
            news[number] = word
    return news


@dataclass(frozen=True, slots=True)
class Brevo:
    """https://developers.brevo.com/reference/sendtransacemail

    It has no switch for links and for its own picture: it learns who opened the email. So Mailjet comes first.
    """

    sender: str
    key: str = field(repr=False)
    name: str = "brevo"

    def send(self, to: str, email: Email) -> str | None:
        answer = _ask(self.name, "api.brevo.com", "/v3/smtp/email", {"api-key": self.key}, {
            "sender": {"name": SENDER_NAME, "email": self.sender},
            "to": [{"email": to}],
            "subject": email.subject,
            "htmlContent": email.html,
            "textContent": email.text,
        })  # fmt: skip
        return _number(_part(answer, "messageId"))

    def news(self, since: datetime) -> dict[str, str]:
        """https://developers.brevo.com/reference/getemaileventreport-1 It counts in days, not from `since`."""
        return within(_NEWS_SECONDS, self._news)

    def _news(self) -> dict[str, str]:
        found: list[tuple[object, str | None]] = []
        for number, (kind, word) in enumerate(_BREVO.items()):
            time.sleep(_BREVO_PAUSE_SECONDS if number else 0)
            path = f"/v3/smtp/statistics/events?event={kind}&days=2&limit={_MOST_NEWS}&sort=desc"
            events = _list(_ask(self.name, "api.brevo.com", path, {"api-key": self.key}), "events")
            found += [(_part(event, "messageId"), word) for event in events]
        return _best(found)


@dataclass(frozen=True, slots=True)
class Mailjet:
    """https://dev.mailjet.com/email/guides/send-api-v31/"""

    sender: str
    key: str = field(repr=False)  # The public and the private one, with a colon between them.
    name: str = "mailjet"

    def send(self, to: str, email: Email) -> str | None:
        answer = _ask(self.name, "api.mailjet.com", "/v3.1/send", self._proof(), {"Messages": [{
            "From": {"Name": SENDER_NAME, "Email": self.sender},
            "To": [{"Email": to}],
            "Subject": email.subject,
            "HTMLPart": email.html,
            "TextPart": email.text,
            # Otherwise every link leads past Mailjet, and it would see the proof in it.
            "TrackOpens": "disabled",
            "TrackClicks": "disabled",
        }]})  # fmt: skip
        if _part(answer, "Messages", 0, "Status") == "error":  # Its answer is 200 all the same.
            raise NotTakenError(self.name, HTTPStatus.BAD_REQUEST, refused=True)
        return _number(_part(answer, "Messages", 0, "To", 0, "MessageID"))

    def news(self, since: datetime) -> dict[str, str]:
        """https://dev.mailjet.com/openapi/openapi-mailjet/messages/get_v3_message"""
        # Mailjet's own time for an email is a little before ours: it had it first.
        path = f"/v3/REST/message?FromTS={int(since.timestamp()) - _EARLIER_SECONDS}&Limit={_MOST_NEWS}"
        messages = _list(_ask(self.name, "api.mailjet.com", path, self._proof()), "Data")
        return _best((_part(each, "ID"), _mailjet_news(each)) for each in messages)

    def _proof(self) -> dict[str, str]:
        return {"Authorization": f"Basic {b64encode(self.key.encode()).decode()}"}


KNOWN: dict[str, type[Brevo | Mailjet]] = {"brevo": Brevo, "mailjet": Mailjet}

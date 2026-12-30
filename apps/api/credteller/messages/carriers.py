"""The companies that carry our email (D83). Each one takes a message and gives back its own number for it.

What a company answers is never logged or told as it is: it can quote the address. Only its name and the status.
"""

from __future__ import annotations

import json
from base64 import b64encode
from dataclasses import dataclass, field
from http import HTTPStatus
from http.client import HTTPSConnection
from typing import TYPE_CHECKING, Any, Protocol

from credteller.core.deadline import within

if TYPE_CHECKING:
    from credteller.messages.words import Email

SENDER_NAME = "CredTeller"
DEADLINE_SECONDS = 5  # Then the other company gets it.
_MOST_BYTES = 65_536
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


def _ask(carrier: str, host: str, path: str, headers: dict[str, str], body: dict[str, Any]) -> object:
    """The company's answer, as it is. It can be anything, so take out what you need with _part."""

    def ask() -> tuple[int, bytes]:
        connection = HTTPSConnection(host, timeout=DEADLINE_SECONDS)
        try:
            kind = {"Content-Type": "application/json", "Accept": "application/json"}
            connection.request("POST", path, json.dumps(body), {**kind, **headers})
            answer = connection.getresponse()
            return answer.status, answer.read(_MOST_BYTES)
        finally:
            connection.close()

    status, text = within(DEADLINE_SECONDS, ask)
    if not HTTPStatus.OK <= status < HTTPStatus.MULTIPLE_CHOICES:
        raise NotTakenError(carrier, status, refused=status in _ABOUT_THE_MESSAGE)
    try:
        return json.loads(text)
    except ValueError:
        return None  # It was taken all the same. Sending it with the other company too would make two.


def _part(answer: Any, *steps: str | int) -> object:
    for step in steps:
        try:
            answer = answer[step]
        except KeyError, IndexError, TypeError:
            return None
    return answer


def _number(value: object) -> str | None:
    return str(value)[:_LONGEST_NUMBER] if value else None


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


@dataclass(frozen=True, slots=True)
class Mailjet:
    """https://dev.mailjet.com/email/guides/send-api-v31/"""

    sender: str
    key: str = field(repr=False)  # The public and the private one, with a colon between them.
    name: str = "mailjet"

    def send(self, to: str, email: Email) -> str | None:
        proof = {"Authorization": f"Basic {b64encode(self.key.encode()).decode()}"}
        answer = _ask(self.name, "api.mailjet.com", "/v3.1/send", proof, {"Messages": [{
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


KNOWN: dict[str, type[Brevo | Mailjet]] = {"brevo": Brevo, "mailjet": Mailjet}

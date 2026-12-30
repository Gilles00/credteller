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


def _post(carrier: str, host: str, path: str, headers: dict[str, str], body: dict[str, Any]) -> Any:
    connection = HTTPSConnection(host, timeout=DEADLINE_SECONDS)
    try:
        connection.request(
            "POST",
            path,
            json.dumps(body),
            {"Content-Type": "application/json", "Accept": "application/json", **headers},
        )
        answer = connection.getresponse()
        text = answer.read(_MOST_BYTES)
    finally:
        connection.close()
    if not HTTPStatus.OK <= answer.status < HTTPStatus.MULTIPLE_CHOICES:
        raise NotTakenError(carrier, answer.status, refused=answer.status in _ABOUT_THE_MESSAGE)
    try:
        return json.loads(text)
    except ValueError:
        return {}  # It was taken all the same. Sending it with the other company too would make two.


def _number(value: object) -> str | None:
    return str(value)[:_LONGEST_NUMBER] if value else None


@dataclass(frozen=True, slots=True)
class Brevo:
    """https://developers.brevo.com/reference/sendtransacemail

    It has no switch for links: each one leads past Brevo first. So Mailjet is the better one to put first.
    """

    sender: str
    key: str = field(repr=False)
    name: str = "brevo"

    def send(self, to: str, email: Email) -> str | None:
        answer = _post(self.name, "api.brevo.com", "/v3/smtp/email", {"api-key": self.key}, {
            "sender": {"name": SENDER_NAME, "email": self.sender},
            "to": [{"email": to}],
            "subject": email.subject,
            "htmlContent": email.html,
            "textContent": email.text,
        })  # fmt: skip
        return _number(answer.get("messageId"))


@dataclass(frozen=True, slots=True)
class Mailjet:
    """https://dev.mailjet.com/email/guides/send-api-v31/"""

    sender: str
    key: str = field(repr=False)  # The public and the private one, with a colon between them.
    name: str = "mailjet"

    def send(self, to: str, email: Email) -> str | None:
        proof = {"Authorization": f"Basic {b64encode(self.key.encode()).decode()}"}
        answer = _post(self.name, "api.mailjet.com", "/v3.1/send", proof, {"Messages": [{
            "From": {"Name": SENDER_NAME, "Email": self.sender},
            "To": [{"Email": to}],
            "Subject": email.subject,
            "HTMLPart": email.html,
            "TextPart": email.text,
            # Otherwise every link leads past Mailjet, and it would see the proof in it.
            "TrackOpens": "disabled",
            "TrackClicks": "disabled",
        }]})  # fmt: skip
        message = (answer.get("Messages") or [{}])[0]
        if message.get("Status") == "error":  # Its answer is 200 all the same.
            raise NotTakenError(self.name, HTTPStatus.BAD_REQUEST, refused=True)
        return _number((message.get("To") or [{}])[0].get("MessageID"))


KNOWN: dict[str, type[Brevo | Mailjet]] = {"brevo": Brevo, "mailjet": Mailjet}

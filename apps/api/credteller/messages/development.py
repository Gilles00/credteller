"""Only on a developer's own machine (settings/dev.py): an email goes nowhere, and is shown on a page.

Nothing calls the API there, so opening the page also does the work that waits, like the clock does.
"""

from __future__ import annotations

import html
import uuid
from collections import deque
from collections.abc import Callable
from datetime import datetime

from django.core.exceptions import PermissionDenied
from django.http import Http404, HttpRequest, HttpResponse
from django.http.response import HttpResponseBase
from django.utils import timezone
from django.views.decorators.http import require_GET

from credteller.messages.words import Email

PATH = "/dev/email"
SHOWN: deque[tuple[int, datetime, str, Email]] = deque(maxlen=50)  # The newest first. Gone when the API stops.

_LIST = """<!doctype html><html lang="en"><meta charset="utf-8"><title>Emails</title>
<body style="font-family:sans-serif;max-width:700px;margin:32px auto">
<h1>Emails on this machine</h1><p>None of them was sent. Load the page again for new ones.</p>{emails}</body></html>"""
_ONE = """<h2><a href="{path}/{number}">{subject}</a></h2><p>To {to}, {at:%H:%M:%S} UTC</p>
<pre style="white-space:pre-wrap">{text}</pre>"""


class Page:
    name = "page"

    def send(self, to: str, email: Email) -> str | None:
        number = SHOWN[0][0] + 1 if SHOWN else 1
        SHOWN.appendleft((number, timezone.now(), to, email))
        return str(number)

    def news(self, since: datetime) -> dict[str, str]:
        return {}


class ShowStyles:
    """The API's answers may not style anything. An email on this page has to."""

    def __init__(self, get_response: Callable[[HttpRequest], HttpResponseBase]) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponseBase:
        response = self.get_response(request)
        if request.path.startswith(PATH):
            response["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'"
        return response


@require_GET
def emails(request: HttpRequest) -> HttpResponse:
    from credteller.core.jobs import QUEUES, answer_call  # noqa: PLC0415 - it needs the settings, which name this file

    if request.headers.get("Sec-Fetch-Site") == "cross-site":
        raise PermissionDenied  # Another website that is open in the same browser doesn't start work here.
    for queue in sorted(QUEUES):
        answer_call(uuid.uuid4(), queue)
    parts = [
        _ONE.format(
            path=PATH, number=number, at=at, to=html.escape(to), subject=html.escape(email.subject),
            text=html.escape(email.text),
        )
        for number, at, to, email in SHOWN
    ]  # fmt: skip
    return HttpResponse(_LIST.format(emails="".join(parts)))


@require_GET
def one_email(_request: HttpRequest, number: int) -> HttpResponse:
    for found, _, _, email in SHOWN:
        if found == number:
            return HttpResponse(email.html)
    raise Http404

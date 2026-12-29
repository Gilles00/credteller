from __future__ import annotations

import os
from typing import TYPE_CHECKING

import django
from django.core.handlers.wsgi import WSGIHandler
from django.http.response import HttpResponseBase

from credteller.core.headers import UNREADABLE

if TYPE_CHECKING:
    from _typeshed.wsgi import StartResponse, WSGIEnvironment

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "credteller.settings.prod")


class Handler(WSGIHandler):
    """Django reads a request before any of our code runs. One that it can't read still gets an answer of ours."""

    def __call__(self, environ: WSGIEnvironment, start_response: StartResponse) -> HttpResponseBase:
        try:
            self.request_class(environ.copy())  # A copy, because it writes in what it gets. The body isn't read yet.
        except Exception:  # noqa: BLE001 - whatever is wrong with it, RequestGuardMiddleware refuses it
            environ |= {UNREADABLE: True, "PATH_INFO": "/", "SCRIPT_NAME": "", "CONTENT_TYPE": "", "QUERY_STRING": ""}
        return super().__call__(environ, start_response)


django.setup(set_prefix=False)
application = Handler()

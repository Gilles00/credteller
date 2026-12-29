"""The same request sent twice is done once, and both get the same answer.

A phone with a bad connection sends again when it hears nothing. It gives each thing that it wants done one
`Idempotency-Key`, and sends that again too. The key and the answer are saved in the request's own transaction: either
the change and its answer are both there, or neither is. An error undoes both, so the next try starts anew.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable
from http import HTTPStatus
from uuid import UUID

from django.http import HttpRequest
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response

from credteller.core.db import execute
from credteller.core.errors import ApiError

HEADER = "Idempotency-Key"

_REMEMBER_REQUEST = "select state, status, answer from private.remember_request(%s, %s)"
_REMEMBER_ANSWER = "select private.remember_answer(%s, %s::smallint, %s)"


def _key(request: HttpRequest) -> UUID:
    text = request.headers.get(HEADER, "")
    try:
        key = UUID(text)
    except ValueError:
        key = None
    if key is None or str(key) != text.lower():
        raise ApiError("BAD_REQUEST", detail=f"{HEADER} must be a UUID")
    return key


def once(request: HttpRequest, work: Callable[[], Response]) -> Response:
    """Does `work` for the first request with this key. Only the status and the body are kept, no other headers."""
    key = _key(request)
    asked = b"\n".join(((request.method or "").encode(), request.get_full_path().encode(), request.body))
    [(state, status, answer)] = execute(_REMEMBER_REQUEST, (key, hashlib.sha256(asked).digest()))
    if state == "other":
        raise ApiError("CONFLICT", detail=f"This {HEADER} was used for another request")
    if state == "same":
        return Response(None if answer is None else json.loads(answer), status=status)
    response = work()
    if response.status_code >= HTTPStatus.BAD_REQUEST:
        # Returned, an error would be saved together with half of the work. Raised, it undoes everything.
        raise RuntimeError("an endpoint raises its errors, and never returns them")
    text = None if response.data is None else JSONRenderer().render(response.data).decode()
    execute(_REMEMBER_ANSWER, (key, response.status_code, text))
    return response

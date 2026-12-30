"""Getting in: an email address, a password for who has one, and the code or the link from the email.

docs/architecture/sign-in.md. Whatever is asked for an address that nobody has goes the same way as for one that
somebody has. A try is counted, and saved, before anyone looks whether it is right: each step is its own transaction.
"""

from __future__ import annotations

import json
import re
import secrets
from base64 import b32encode
from collections.abc import Callable
from typing import Any, ClassVar
from urllib.parse import quote
from uuid import UUID

import structlog
from django.db import DatabaseError
from django.http import HttpRequest
from drf_spectacular.utils import OpenApiResponse, extend_schema, extend_schema_view
from psycopg_pool import PoolTimeout
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from credteller.accounts.passwords import LONGEST, check_new, hash_of, which
from credteller.accounts.ticket import is_ticket_of, ticket_of
from credteller.core.db import Caller, execute, request_transaction
from credteller.core.errors import ApiError
from credteller.core.fields import OnlyTheseFields
from credteller.core.limits import Limit, address_code, count_visitor, count_with_the_work
from credteller.core.sessions import COOKIE, token_hash, token_in
from credteller.core.views import NOT_ALLOWED, NOT_JSON, TOO_MANY, Access, ApiView
from credteller.core.visitor import visitor_address
from credteller.messages.codes import id_in, is_code_of
from credteller.messages.send import ADDRESS, MOST_TO_ONE_AN_HOUR

# What the browser that asked holds, so that the code works in no other. With the same protection as the session's.
BROWSER = "__Host-ct-in"
log = structlog.get_logger("credteller.sign_in")

_APP_CODE = re.compile("[0-9]{6}|[0-9a-f]{20}")
_BROWSER_SECONDS = 1800  # 15 minutes for the code, and 15 for what comes after it.
_SESSION_SECONDS = 30 * 24 * 3600  # The server ends it earlier.

START = Limit("sign_in", per_address=30)
TRY = Limit("sign_in_try", per_address=60)
NEW_PASSWORD = Limit("new_password", per_address=20)
FORGET = Limit("sign_in_forget", per_address=60)
# The codes that one internet address asks for in a day, a quarter of what all of CredTeller can send. What is asked
# counts, and not what is sent: that would tell which addresses somebody has. Whoever typed a right password has a count
# apart, so that a stranger behind the same phone company can't keep owners and staff out.
CODES = Limit("sign_in_codes", per_address=45, seconds=24 * 3600)
CODES_WITH_PASSWORD = Limit("sign_in_codes_with_password", per_address=45, seconds=24 * 3600)
# For one email address, whoever asks and from wherever. Counted under its name in the list of addresses.
FOR_ONE = Limit("sign_in_for_one", per_address=MOST_TO_ONE_AN_HOUR, seconds=3600)

_TRY_PASSWORD = "select wait, passwords, hashes from private.try_password(%s, %s, %s)"  # noqa: S105 # nosec B105
_PASSWORD_WAS_RIGHT = "select private.password_was_right(%s, %s)"  # noqa: S105 # nosec B105
_START = "select state, wait from private.start_challenge(%s, %s, %s, %s, %s::uuid[], %s, %s)"
_TRY_CODE = "select state, wait, id, words, can_be_right from private.try_code(%s, %s, %s)"
_WAS_RIGHT = "select next_step, businesses::text from private.code_was_right(%s, %s, %s, %s, %s)"
_CHOOSE = "select private.choose_business(%s, %s, %s), null"
_MAY_SET_PASSWORD = "select private.may_set_password(%s, %s)"  # noqa: S105 # nosec B105
_NEW_PASSWORD = "select next_step, businesses::text from private.set_new_password(%s, %s, %s, %s)"  # noqa: S105 # nosec B105
_END_OLD_SESSION = "select private.end_old_session(%s)"
_TRY_APP = "select state, wait, spare_codes from private.try_app(%s, %s, %s)"
_NEW_APP = "select secret, email from private.set_up_app(%s)"

SEPARATE = "a try is saved before it is looked at, and hashing a password keeps no connection from others"


class ForgotPasswordSerializer(OnlyTheseFields):
    email = serializers.RegexField(
        rf"\A{ADDRESS.pattern}\Z", max_length=254, error_messages={"invalid": "Not an email address."}
    )


class SignInSerializer(ForgotPasswordSerializer):
    password = serializers.CharField(required=False, max_length=LONGEST, trim_whitespace=False)


class TypedCodeSerializer(OnlyTheseFields):
    code = serializers.RegexField(r"\A[0-9]{6}\Z", trim_whitespace=False)


class OpenedLinkSerializer(OnlyTheseFields):
    proof = serializers.CharField(max_length=200, trim_whitespace=False)


class ChosenBusinessSerializer(OnlyTheseFields):
    id = serializers.UUIDField()
    ticket = serializers.CharField(max_length=64, required=False)


class NewPasswordSerializer(OnlyTheseFields):
    password = serializers.CharField(max_length=LONGEST, trim_whitespace=False)
    ticket = serializers.CharField(max_length=64, required=False)


class BusinessSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField()
    name = serializers.CharField()


class NextStepSerializer(serializers.Serializer[object]):
    next = serializers.ChoiceField(choices=["code", "app", "set_up_app", "choose", "new_password", "signed_in"])
    businesses = BusinessSerializer(many=True)
    ticket = serializers.CharField(required=False)


class TicketSerializer(OnlyTheseFields):
    ticket = serializers.CharField(max_length=64, required=False)


class AppCodeSerializer(OnlyTheseFields):
    code = serializers.CharField(min_length=6, max_length=40)
    ticket = serializers.CharField(max_length=64, required=False)


class SignedInWithAppSerializer(serializers.Serializer[object]):
    next = serializers.ChoiceField(choices=["signed_in"])
    write_down = serializers.ListField(child=serializers.CharField())


class NewAppSerializer(serializers.Serializer[object]):
    address = serializers.CharField()
    secret = serializers.CharField()


UNAVAILABLE = OpenApiResponse(description="Something we need can't be reached, or is too busy")
ENDED = OpenApiResponse(description="Nothing waits in this browser, or not any more")
REFUSED = OpenApiResponse(description="Wrong, or a field is missing or unknown")
STARTS = {200: NextStepSerializer, 400: NOT_JSON, 403: NOT_ALLOWED, 422: REFUSED, 429: TOO_MANY, 503: UNAVAILABLE}
GOES_ON = {**STARTS, 410: ENDED}
FORGOTTEN = {204: None, 400: NOT_JSON, 403: NOT_ALLOWED, 429: TOO_MANY}


def read(serializer: type[OnlyTheseFields], request: Request) -> dict[str, Any]:
    given = serializer(data=request.data)
    given.is_valid(raise_exception=True)
    return dict(given.validated_data)


def set_browser(response: Response, token: str) -> None:
    _set_cookie(response, BROWSER, token, _BROWSER_SECONDS)


def _set_cookie(response: Response, name: str, token: str, seconds: int) -> None:
    response.set_cookie(name, token, max_age=seconds, secure=True, httponly=True, samesite="Lax")


def _browser(request: HttpRequest) -> bytes:
    token = token_in(request, BROWSER)
    if token is None:
        raise ApiError("CODE_ENDED")
    return token_hash(token)


def _page(request: HttpRequest, given: dict[str, Any]) -> bytes:
    """This browser, when it is the page where the step before was taken that asks, and not whoever came after it."""
    browser = _browser(request)
    if not is_ticket_of(browser, given.get("ticket", "")):
        raise ApiError("CODE_ENDED")
    return browser


def _passed(kind: str, address: str, subject: str, password: str) -> list[UUID]:
    """Which passwords of this address it is. A right one is no wrong try, and neither is one that nobody looked at."""
    with request_transaction(Caller()):
        [(wait, known, hashes)] = execute(_TRY_PASSWORD, (kind, address, subject))
    if wait:
        raise ApiError("LOCKED", wait=wait)
    looked_at, passed = False, []
    try:
        passed = which(password, list(zip(known or [], hashes or [], strict=True)))
        looked_at = True
    finally:
        # Saved before anything else is done: if that fails, the try of who knew it doesn't stay.
        if passed or not looked_at:
            with request_transaction(Caller()):
                execute(_PASSWORD_WAS_RIGHT, (kind, subject))
    if not passed:
        raise ApiError("WRONG_PASSWORD")
    return passed


def _start(request: HttpRequest, kind: str, purpose: str, email: str, password: str | None = None) -> Response:
    address, visitor = email.lower(), visitor_address(request)
    if password is None:
        count_visitor(CODES, visitor)
    count_visitor(FOR_ONE, address)
    subject = address_code(address)
    passed = [] if password is None else _passed(kind, address, subject, password)
    browser, old = secrets.token_urlsafe(32), token_in(request, BROWSER)
    before = token_hash(old) if old else None
    with request_transaction(Caller()):
        [(state, wait)] = execute(_START, (kind, purpose, address, subject, passed, token_hash(browser), before))
        if passed and state == "code":  # An app needs no email.
            count_with_the_work(CODES_WITH_PASSWORD, visitor)
    if wait:
        raise ApiError("LOCKED" if state == "locked" else "TOO_MANY_REQUESTS", wait=wait)
    body: dict[str, Any] = {"next": state, "businesses": []}
    if state == "app":
        body["ticket"] = ticket_of(token_hash(browser))
    response = Response(body)
    set_browser(response, browser)
    return response


def app_code(typed: str) -> str:
    """What can be a code of the app, or one that was written down. Anything else may be a password that someone typed
    in the wrong place, and doesn't reach the database: it could end up in a log there. It counts as a wrong one.
    """
    bare = re.sub("[ -]", "", typed).lower()
    return bare if _APP_CODE.fullmatch(bare) else ""


def _end_old_session(request: HttpRequest) -> None:
    """The one that this browser had before it got a new one. After that is saved: in one transaction with it, a request
    of the old session that waits for the same person's app would hold it up, and the other way round.
    """
    before = token_in(request)
    if before:
        try:
            with request_transaction(Caller()):
                execute(_END_OLD_SESSION, (token_hash(before),))
        except (DatabaseError, PoolTimeout) as problem:
            # They are in by now. The old one has no cookie any more, and ends by itself.
            log.warning("old_session_not_ended", error=type(problem).__name__)


def _signed_in(token: str, body: dict[str, Any]) -> Response:
    response = Response({"next": "signed_in", **body})
    _set_cookie(response, COOKIE, token, _SESSION_SECONDS)
    response.delete_cookie(BROWSER, samesite="Lax")
    return response


def _next(request: HttpRequest, token: str, take: Callable[[], list[tuple[Any, ...]]]) -> Response:
    """Takes a step, and says what comes next. With the last one they are signed in."""
    with request_transaction(Caller()):
        [(step, businesses)] = take()
        if step == "ended":
            raise ApiError("CODE_ENDED")
    if step == "signed_in":
        _end_old_session(request)
        return _signed_in(token, {"businesses": []})
    body = {"next": step, "businesses": json.loads(businesses) if businesses else []}
    if step in {"new_password", "choose", "app", "set_up_app"}:
        body["ticket"] = ticket_of(_browser(request))
    return Response(body)


def _try(request: HttpRequest, kind: str, *, code: str | None = None, proof: str | None = None) -> Response:
    """One of the two: a code that someone typed, or the proof in a link."""
    browser = _browser(request)
    with request_transaction(Caller()):
        [(state, wait, challenge, words, can_be_right)] = execute(_TRY_CODE, (kind, browser, code is not None))
    if state == "ended":
        raise ApiError("CODE_ENDED")
    if state == "locked":
        raise ApiError("LOCKED", wait=wait)
    if code is not None and not (is_code_of(words, challenge, code) and can_be_right):
        raise ApiError("WRONG_CODE")
    if proof is not None and not (id_in(words, proof) == challenge and can_be_right):
        raise ApiError("CODE_ENDED")  # Nobody types a link, so it is an older one, or another browser's.
    token = secrets.token_urlsafe(32)
    right = (kind, browser, challenge, code is not None, token_hash(token))
    return _next(request, token, lambda: execute(_WAS_RIGHT, right))


class SignInView(ApiView):
    access = Access.PUBLIC
    kind: ClassVar[str] = "lender"
    only_app = "lender"
    limit = START
    most_bytes = 2048
    own_transactions = SEPARATE
    safe_twice = "it sends another code, 45 seconds after the last, and lets nobody in"

    @extend_schema(operation_id="signIn", request=SignInSerializer, responses=STARTS, auth=[])
    def post(self, request: Request) -> Response:
        given = read(SignInSerializer, request)
        return _start(request._request, self.kind, "sign_in", given["email"], given.get("password"))


class SignInCodeView(ApiView):
    access = Access.PUBLIC
    kind: ClassVar[str] = "lender"
    only_app = "lender"
    limit = TRY
    most_bytes = 2048
    own_transactions = SEPARATE
    safe_twice = "the code works once"

    @extend_schema(operation_id="signInCode", request=TypedCodeSerializer, responses=GOES_ON, auth=[])
    def post(self, request: Request) -> Response:
        return _try(request._request, self.kind, code=read(TypedCodeSerializer, request)["code"])


class SignInLinkView(ApiView):
    access = Access.PUBLIC
    kind: ClassVar[str] = "lender"
    only_app = "lender"
    limit = TRY
    most_bytes = 2048
    own_transactions = SEPARATE
    safe_twice = "the link works once"

    @extend_schema(operation_id="signInLink", request=OpenedLinkSerializer, responses=GOES_ON, auth=[])
    def post(self, request: Request) -> Response:
        return _try(request._request, self.kind, proof=read(OpenedLinkSerializer, request)["proof"])


class SignInBusinessView(ApiView):
    access = Access.PUBLIC
    only_app = "lender"
    limit = TRY
    most_bytes = 2048
    own_transactions = SEPARATE
    safe_twice = "someone is signed in once"

    @extend_schema(operation_id="signInBusiness", request=ChosenBusinessSerializer, responses=GOES_ON, auth=[])
    def post(self, request: Request) -> Response:
        given, token = read(ChosenBusinessSerializer, request), secrets.token_urlsafe(32)
        chosen = (_page(request._request, given), given["id"], token_hash(token))
        return _next(request._request, token, lambda: execute(_CHOOSE, chosen))


class SignInForgetView(ApiView):
    """Someone stops after the code was right, perhaps on a computer that others use too.

    Without the cookie, which no script can read, nobody goes on from there. The rest, in the database, ends by itself.
    """

    access = Access.PUBLIC
    only_app = "lender"
    limit = FORGET
    most_bytes = 2048
    uses_database = False  # So that it works whatever else doesn't.
    safe_twice = "nothing is left to forget after the first"

    @extend_schema(operation_id="signInForget", request=None, responses=FORGOTTEN, auth=[])
    def post(self, _request: Request) -> Response:
        response = Response(status=204)
        response.delete_cookie(BROWSER, samesite="Lax")
        return response


class ForgotPasswordView(ApiView):
    access = Access.PUBLIC
    kind: ClassVar[str] = "lender"
    only_app = "lender"
    limit = START
    most_bytes = 2048
    own_transactions = SEPARATE
    safe_twice = "it sends another code, 45 seconds after the last, and lets nobody in"

    @extend_schema(operation_id="forgotPassword", request=ForgotPasswordSerializer, responses=STARTS, auth=[])
    def post(self, request: Request) -> Response:
        given = read(ForgotPasswordSerializer, request)
        return _start(request._request, self.kind, "new_password", given["email"])


class NewPasswordView(ApiView):
    access = Access.PUBLIC
    kind: ClassVar[str] = "lender"
    only_app = "lender"
    limit = NEW_PASSWORD
    most_bytes = 2048
    own_transactions = SEPARATE
    safe_twice = "it is set once"

    @extend_schema(operation_id="newPassword", request=NewPasswordSerializer, responses=GOES_ON, auth=[])
    def post(self, request: Request) -> Response:
        given = read(NewPasswordSerializer, request)
        password, browser = given["password"], _page(request._request, given)
        with request_transaction(Caller()):
            [(may,)] = execute(_MAY_SET_PASSWORD, (self.kind, browser))
        if not may:
            raise ApiError("CODE_ENDED")
        check_new(self.kind, password)
        kept, token = hash_of(password), secrets.token_urlsafe(32)
        new = (self.kind, browser, kept, token_hash(token))
        return _next(request._request, token, lambda: execute(_NEW_PASSWORD, new))


# The same for staff, at addresses of their own: the code, the cookie and the people of one are nothing to the other.


@extend_schema_view(post=extend_schema(operation_id="staffSignIn"))
class StaffSignInView(SignInView):
    access = Access.PUBLIC
    kind = "staff"
    only_app = "console"


@extend_schema_view(post=extend_schema(operation_id="staffSignInCode"))
class StaffSignInCodeView(SignInCodeView):
    access = Access.PUBLIC
    kind = "staff"
    only_app = "console"


@extend_schema_view(post=extend_schema(operation_id="staffSignInLink"))
class StaffSignInLinkView(SignInLinkView):
    access = Access.PUBLIC
    kind = "staff"
    only_app = "console"


@extend_schema_view(post=extend_schema(operation_id="staffSignInForget"))
class StaffSignInForgetView(SignInForgetView):
    access = Access.PUBLIC
    only_app = "console"


@extend_schema_view(post=extend_schema(operation_id="staffForgotPassword"))
class StaffForgotPasswordView(ForgotPasswordView):
    access = Access.PUBLIC
    kind = "staff"
    only_app = "console"


@extend_schema_view(post=extend_schema(operation_id="staffNewPassword"))
class StaffNewPasswordView(NewPasswordView):
    access = Access.PUBLIC
    kind = "staff"
    only_app = "console"


# Only for a main admin.


class StaffSignInAppView(ApiView):
    access = Access.PUBLIC
    only_app = "console"
    limit = TRY
    most_bytes = 2048
    own_transactions = SEPARATE
    safe_twice = "a code of the app works once"

    @extend_schema(
        operation_id="staffSignInApp",
        request=AppCodeSerializer,
        responses={**GOES_ON, 200: SignedInWithAppSerializer},
        auth=[],
    )
    def post(self, request: Request) -> Response:
        given = read(AppCodeSerializer, request)
        browser = _page(request._request, given)
        token = secrets.token_urlsafe(32)
        with request_transaction(Caller()):
            [(state, wait, spare_codes)] = execute(_TRY_APP, (browser, app_code(given["code"]), token_hash(token)))
        if state == "locked":
            raise ApiError("LOCKED", wait=wait)
        if state != "right":
            raise ApiError("WRONG_APP_CODE" if state == "wrong" else "CODE_ENDED")
        _end_old_session(request._request)
        return _signed_in(token, {"write_down": spare_codes or []})


class StaffNewAppView(ApiView):
    access = Access.PUBLIC
    only_app = "console"
    limit = TRY
    most_bytes = 2048
    safe_twice = "the second gives the same"

    @extend_schema(
        operation_id="staffNewApp",
        request=TicketSerializer,
        responses={**GOES_ON, 200: NewAppSerializer},
        auth=[],
    )
    def post(self, request: Request) -> Response:
        found = execute(_NEW_APP, (_page(request._request, read(TicketSerializer, request)),))
        if not found:
            raise ApiError("CODE_ENDED")
        [(raw, email)] = found
        secret = b32encode(raw).decode()
        # https://github.com/google/google-authenticator/wiki/Key-Uri-Format
        address = f"otpauth://totp/CredTeller:{quote(email)}?secret={secret}&issuer=CredTeller"
        return Response({"address": address, "secret": secret})

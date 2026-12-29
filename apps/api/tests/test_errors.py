from pathlib import Path

import pytest
import yaml
from django.db import DatabaseError
from rest_framework import exceptions

from credteller.core.errors import ERRORS, ApiError, exception_handler

CONTRACT = Path(__file__).resolve().parents[3] / "docs" / "contracts" / "http" / "openapi.yaml"


def test_codes_are_the_contracts() -> None:
    contract = yaml.safe_load(CONTRACT.read_text())
    assert set(ERRORS) == set(contract["components"]["schemas"]["ErrorCode"]["enum"])


def test_an_unknown_code_is_refused() -> None:
    with pytest.raises(ValueError, match="contract"):
        ApiError("MADE_UP")


@pytest.mark.parametrize(
    ("raised", "status", "code"),
    [
        (exceptions.NotAuthenticated(), 401, "NOT_SIGNED_IN"),
        (exceptions.PermissionDenied(), 403, "NOT_ALLOWED"),
        (exceptions.NotFound(), 404, "NOT_FOUND"),
        (exceptions.Throttled(), 429, "TOO_MANY_REQUESTS"),
        (DatabaseError("duplicate key: (nin)=(CM93022103XYZK)"), 503, "UNAVAILABLE"),
        (RuntimeError("secret words"), 500, "INTERNAL"),
    ],
)
def test_every_error_is_a_problem_without_private_words(
    raised: Exception, status: int, code: str, capsys: pytest.CaptureFixture[str]
) -> None:
    response = exception_handler(raised, {})
    assert (response.status_code, response.data["code"]) == (status, code)
    output = str(response.data) + capsys.readouterr().out
    assert "CM93022103XYZK" not in output
    assert "secret words" not in output


def test_too_many_requests_says_how_long_to_wait() -> None:
    assert exception_handler(ApiError("TOO_MANY_REQUESTS", wait=42), {})["Retry-After"] == "42"


def test_field_errors_are_kept_for_the_form() -> None:
    response = exception_handler(exceptions.ValidationError({"phone": ["Enter a phone number."]}), {})
    assert response.status_code == 422
    assert response.data["fields"] == {"phone": ["Enter a phone number."]}

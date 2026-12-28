import pytest
from django.test import Client

from credteller.core.logging import redact, scrub


def test_security_headers_are_on_every_answer(client: Client) -> None:
    response = client.post("/v1/health", {}, content_type="application/json", secure=True)
    assert response["Strict-Transport-Security"] == "max-age=63072000; includeSubDomains; preload"
    assert response["Content-Security-Policy"].startswith("default-src 'none'")
    assert response["X-Content-Type-Options"] == "nosniff"
    assert response["X-Frame-Options"] == "DENY"
    assert response["Cache-Control"] == "no-store"
    assert len(response["X-Request-Id"]) == 36


def test_an_unknown_host_is_refused(client: Client) -> None:
    assert client.get("/v1/health", headers={"host": "evil.example"}).status_code == 400


def test_a_large_body_is_refused(client: Client) -> None:
    response = client.post("/v1/health", b"x" * 1_048_577, content_type="application/json")
    assert response.status_code == 413


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("NIN CM93022103XYZK not found", "NIN [nin] not found"),
        ("sent to 0772 123 456", "sent to [number]"),
        ("sent to +256772123456", "sent to [number]"),
        ("kato@example.com", "[email]"),
    ],
)
def test_personal_data_is_taken_out_of_logs(text: str, expected: str) -> None:
    assert redact(text) == expected


def test_fields_that_can_hold_personal_data_are_dropped() -> None:
    event = scrub(None, "", {"event": "x", "borrower_name": "Okello", "phone": 772123456, "status": 200})
    assert event == {"event": "x", "borrower_name": "[removed]", "phone": "[removed]", "status": 200}

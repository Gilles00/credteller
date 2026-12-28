import pytest
from django.test import Client


@pytest.mark.database
@pytest.mark.usefixtures("database")
def test_healthy(client: Client) -> None:
    response = client.get("/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "environment": "test", "version": "test", "database": "ok"}


@pytest.mark.database
@pytest.mark.usefixtures("database")
def test_a_database_that_refuses_us_is_an_answer_not_a_crash(client: Client, monkeypatch: pytest.MonkeyPatch) -> None:
    from django.db import OperationalError

    from credteller.core import health

    def refuse(*_args: object) -> None:
        raise OperationalError("password authentication failed for user credteller_api")

    monkeypatch.setattr(health, "execute", refuse)
    response = client.get("/v1/health")
    assert response.status_code == 503
    assert response.json()["database"] == "unavailable"
    assert "password" not in response.content.decode()


def test_only_get(client: Client) -> None:
    response = client.post("/v1/health", {}, content_type="application/json")
    assert response.status_code == 405
    assert response["Content-Type"] == "application/problem+json"
    assert response.json()["code"] == "METHOD_NOT_ALLOWED"

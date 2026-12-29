"""The code and the contract say the same: every endpoint, its method, its name and the answers it can give."""

from pathlib import Path
from typing import Any

import yaml
from drf_spectacular.generators import SchemaGenerator

CONTRACT = Path(__file__).resolve().parents[3] / "docs" / "contracts" / "http" / "openapi.yaml"


def summary(paths: dict[str, Any], prefix: str) -> set[tuple[str, str, str, tuple[str, ...]]]:
    return {
        (path.removeprefix(prefix), method, operation["operationId"], tuple(sorted(operation["responses"])))
        for path, operations in paths.items()
        for method, operation in operations.items()
    }


CHANGES = {"post", "put", "patch", "delete"}


def rules_broken(paths: dict[str, Any]) -> list[str]:
    """Every address can answer 429. One that changes something takes an Idempotency-Key, or says why it doesn't."""
    broken = []
    for path, operations in paths.items():
        for method, operation in operations.items():
            if operation["responses"].get("429") != {"$ref": "#/components/responses/TooManyRequests"}:
                broken.append(f"{method} {path}: 429")
            key = {"$ref": "#/components/parameters/IdempotencyKey"} in operation.get("parameters", [])
            if method in CHANGES and not key and not operation.get("x-safe-twice"):
                broken.append(f"{method} {path}: Idempotency-Key")
    return broken


def test_the_contract_names_limits_and_keys() -> None:
    assert rules_broken(yaml.safe_load(CONTRACT.read_text())["paths"]) == []
    assert rules_broken({"/x": {"post": {"responses": {}}}}) == ["post /x: 429", "post /x: Idempotency-Key"]


def test_code_and_contract_agree() -> None:
    contract = yaml.safe_load(CONTRACT.read_text())
    schema = SchemaGenerator().get_schema(request=None, public=True)  # type: ignore[no-untyped-call]
    assert summary(schema["paths"], "/v1") == summary(contract["paths"], "")

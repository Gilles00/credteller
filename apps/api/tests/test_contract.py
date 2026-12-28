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


def test_code_and_contract_agree() -> None:
    contract = yaml.safe_load(CONTRACT.read_text())
    schema = SchemaGenerator().get_schema(request=None, public=True)  # type: ignore[no-untyped-call]
    assert summary(schema["paths"], "/v1") == summary(contract["paths"], "")

"""The record of what was done (docs/architecture/database.md, The record). Every command that changes something calls
`write_down` once for each thing it changed, in the same transaction. Without it the database undoes the change.
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from uuid import UUID

from credteller.core.db import execute

type Value = str | int | bool | Sequence[str] | None

_WRITE_DOWN = "select private.write_down(%s, %s, %s::jsonb, %s::jsonb, %s, %s)"


def _json(fields: Mapping[str, Value] | None) -> str | None:
    return None if fields is None else json.dumps(fields)


def write_down(  # noqa: PLR0913 - each is a column of the line
    action: str,
    about: UUID,
    *,
    old: Mapping[str, Value] | None = None,
    new: Mapping[str, Value] | None = None,
    reason: str | None = None,
    branch: UUID | None = None,
) -> None:
    """`action` and the names in `old` and `new` are those of audit.kind. Who did it comes from the session."""
    execute(_WRITE_DOWN, (action, about, _json(old), _json(new), reason, branch))

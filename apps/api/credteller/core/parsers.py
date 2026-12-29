"""Reads the JSON of a request, and refuses what no app of ours ever sends but what could break the code behind it."""

from __future__ import annotations

from typing import Any

from rest_framework.exceptions import ParseError
from rest_framework.parsers import JSONParser

MOST_LEVELS = 20


def _is_plain(text: str) -> bool:
    """False for half of a character pair, which can't be written again, and for NUL, which Postgres refuses."""
    return "\0" not in text and not any("\ud800" <= letter <= "\udfff" for letter in text)


def check(value: Any) -> None:
    """Goes through everything without calling itself, so that no nesting is too deep for it."""
    level = [value]
    for _ in range(MOST_LEVELS):
        below: list[Any] = []
        for item in level:
            if isinstance(item, str):
                if not item.isascii() or "\0" in item:
                    _refuse_unless(_is_plain(item))
            elif isinstance(item, dict):
                below += item.keys()
                below += item.values()
            elif isinstance(item, list):
                below += item
        if not below:
            return
        level = below
    _refuse_unless(False)


def _refuse_unless(fine: bool) -> None:
    if not fine:
        raise ParseError


class PlainJsonParser(JSONParser):
    def parse(self, stream: Any, media_type: Any = None, parser_context: Any = None) -> Any:
        try:
            # The contract says UTF-8. Whoever sends could otherwise choose an encoding that takes minutes to read.
            data = super().parse(stream, media_type, {**(parser_context or {}), "encoding": "utf-8"})
        except RecursionError as exc:
            raise ParseError from exc
        check(data)
        return data

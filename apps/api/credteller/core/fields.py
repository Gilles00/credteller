"""What every endpoint that reads a body uses in place of Django REST framework's own."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from rest_framework import serializers

# Without these words the answer repeats what was sent.
NOT_ONE = {"invalid_choice": "Not one of the choices."}


class OnlyTheseFields(serializers.Serializer[dict[str, Any]]):
    """Refuses a field that it doesn't know. Otherwise an app could send something private, and nobody would notice."""

    def to_internal_value(self, data: Any) -> Any:
        if isinstance(data, Mapping) and set(data) - set(self.fields):
            raise serializers.ValidationError({"unknown": ["Only the fields of the contract."]})
        return super().to_internal_value(data)


class ShortList(serializers.ListField):
    """Counts first. Django REST framework looks at every item before it says that there are too many."""

    def to_internal_value(self, data: Any) -> Any:
        if isinstance(data, list) and self.max_length is not None and len(data) > self.max_length:
            raise serializers.ValidationError(["Too many."])
        return super().to_internal_value(data)

from rest_framework.permissions import BasePermission
from rest_framework.request import Request


class DenyAll(BasePermission):
    """The default for every endpoint: closed."""

    def has_permission(self, _request: Request, _view: object) -> bool:
        return False

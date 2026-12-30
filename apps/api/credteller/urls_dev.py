"""The API's addresses on a developer's own machine (settings/dev.py): the same, and a page with the emails."""

from django.urls import path

from credteller.messages.development import emails, one_email
from credteller.urls import handler400, handler403, handler404, handler500
from credteller.urls import urlpatterns as api

__all__ = ["handler400", "handler403", "handler404", "handler500", "urlpatterns"]

urlpatterns = [*api, path("dev/email", emails), path("dev/email/<int:number>", one_email)]

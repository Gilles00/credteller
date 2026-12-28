from django.urls import path

from credteller.core.health import HealthView

urlpatterns = [
    path("v1/health", HealthView.as_view(), name="health"),
]

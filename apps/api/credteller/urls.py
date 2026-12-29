from django.urls import path

from credteller.core.health import HealthView
from credteller.core.jobs import JobsView

urlpatterns = [
    path("v1/health", HealthView.as_view(), name="health"),
    # Outside v1, which is all that the apps pass on: only the clock calls this.
    path("internal/jobs/<slug:queue>", JobsView.as_view(), name="jobs"),
]

from django.urls import path

from credteller.accounts.views import MeView, SignOutView, StaffMeView, StaffSignOutView
from credteller.core.app_problems import AppProblemView
from credteller.core.errors import outside_a_view
from credteller.core.health import HealthView, WorkFailedView, WorkLateView
from credteller.core.jobs import JobsView

urlpatterns = [
    path("v1/health", HealthView.as_view(), name="health"),
    path("v1/health/late", WorkLateView.as_view(), name="health-late"),
    path("v1/health/failed", WorkFailedView.as_view(), name="health-failed"),
    path("v1/problems", AppProblemView.as_view(), name="problems"),
    path("v1/me", MeView.as_view(), name="me"),
    path("v1/sign-out", SignOutView.as_view(), name="sign-out"),
    path("v1/staff/me", StaffMeView.as_view(), name="staff-me"),
    path("v1/staff/sign-out", StaffSignOutView.as_view(), name="staff-sign-out"),
    # Outside v1, which is all that the apps pass on: only the clock calls this.
    path("internal/jobs/<slug:queue>", JobsView.as_view(), name="jobs"),
]

handler400 = outside_a_view("BAD_REQUEST")
handler403 = outside_a_view("NOT_ALLOWED")
handler404 = outside_a_view("NOT_FOUND")
handler500 = outside_a_view("INTERNAL")

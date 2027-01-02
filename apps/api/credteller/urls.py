from django.urls import path

from credteller.accounts.confirm import ConfirmView, StaffConfirmView, StaffStartConfirmView, StartConfirmView
from credteller.accounts.invitations import InvitationCodeView, InvitationView, StaffInvitationView, StaffJoinView
from credteller.accounts.roles import ChangeRoleView, RolesView, TakeRoleAwayView
from credteller.accounts.sign_in import (
    ForgotPasswordView,
    NewPasswordView,
    SignInBusinessView,
    SignInCodeView,
    SignInForgetView,
    SignInLinkView,
    SignInView,
    StaffForgotPasswordView,
    StaffNewAppView,
    StaffNewPasswordView,
    StaffSignInAppView,
    StaffSignInCodeView,
    StaffSignInForgetView,
    StaffSignInLinkView,
    StaffSignInView,
)
from credteller.accounts.staff import (
    CancelStaffInvitationView,
    ChangeStaffRoleView,
    InviteStaffAgainView,
    StaffUsersView,
    StaffUserView,
    TurnOffStaffView,
    TurnOnStaffView,
)
from credteller.accounts.staff_app import (
    MyAppView,
    NewSpareCodesView,
    OtherPhoneView,
    SawSpareCodesView,
    TakeAppAwayView,
)
from credteller.accounts.staff_roles import SaveStaffRoleView, StaffRolesView, TakeStaffRoleAwayView
from credteller.accounts.users import (
    CancelInvitationView,
    ChangeUserView,
    InviteAgainView,
    SignOutPhoneView,
    TurnOffUserView,
    TurnOnUserView,
    UsersView,
    UserView,
)
from credteller.accounts.views import MeView, SignOutView, StaffMeView, StaffSignOutView
from credteller.audit.what_was_done import AuditLogView, WhatWasDoneView
from credteller.core.app_problems import AppProblemView
from credteller.core.errors import outside_a_view
from credteller.core.health import HealthView, WorkFailedView, WorkLateView
from credteller.core.jobs import JobsView

urlpatterns = [
    path("v1/health", HealthView.as_view(), name="health"),
    path("v1/health/late", WorkLateView.as_view(), name="health-late"),
    path("v1/health/failed", WorkFailedView.as_view(), name="health-failed"),
    path("v1/problems", AppProblemView.as_view(), name="problems"),
    path("v1/sign-in", SignInView.as_view(), name="sign-in"),
    path("v1/sign-in/code", SignInCodeView.as_view(), name="sign-in-code"),
    path("v1/sign-in/link", SignInLinkView.as_view(), name="sign-in-link"),
    path("v1/sign-in/business", SignInBusinessView.as_view(), name="sign-in-business"),
    path("v1/sign-in/forget", SignInForgetView.as_view(), name="sign-in-forget"),
    path("v1/forgot-password", ForgotPasswordView.as_view(), name="forgot-password"),
    path("v1/new-password", NewPasswordView.as_view(), name="new-password"),
    path("v1/staff/sign-in", StaffSignInView.as_view(), name="staff-sign-in"),
    path("v1/staff/sign-in/code", StaffSignInCodeView.as_view(), name="staff-sign-in-code"),
    path("v1/staff/sign-in/link", StaffSignInLinkView.as_view(), name="staff-sign-in-link"),
    path("v1/staff/sign-in/app", StaffSignInAppView.as_view(), name="staff-sign-in-app"),
    path("v1/staff/sign-in/app/new", StaffNewAppView.as_view(), name="staff-new-app"),
    path("v1/staff/sign-in/forget", StaffSignInForgetView.as_view(), name="staff-sign-in-forget"),
    path("v1/staff/invitation", StaffInvitationView.as_view(), name="staff-invitation"),
    path("v1/staff/join", StaffJoinView.as_view(), name="staff-join"),
    path("v1/staff/forgot-password", StaffForgotPasswordView.as_view(), name="staff-forgot-password"),
    path("v1/staff/new-password", StaffNewPasswordView.as_view(), name="staff-new-password"),
    path("v1/confirm/start", StartConfirmView.as_view(), name="start-confirm"),
    path("v1/confirm", ConfirmView.as_view(), name="confirm"),
    path("v1/staff/confirm/start", StaffStartConfirmView.as_view(), name="staff-start-confirm"),
    path("v1/staff/confirm", StaffConfirmView.as_view(), name="staff-confirm"),
    path("v1/me", MeView.as_view(), name="me"),
    path("v1/sign-out", SignOutView.as_view(), name="sign-out"),
    path("v1/roles", RolesView.as_view(), name="roles"),
    path("v1/roles/<uuid:id>", ChangeRoleView.as_view(), name="change-role"),
    path("v1/roles/<uuid:id>/take-away", TakeRoleAwayView.as_view(), name="take-role-away"),
    path("v1/users", UsersView.as_view(), name="users"),
    path("v1/users/<uuid:id>", UserView.as_view(), name="user"),
    path("v1/users/<uuid:id>/role", ChangeUserView.as_view(), name="change-user"),
    path("v1/users/<uuid:id>/turn-off", TurnOffUserView.as_view(), name="turn-off-user"),
    path("v1/users/<uuid:id>/turn-on", TurnOnUserView.as_view(), name="turn-on-user"),
    path("v1/users/<uuid:id>/phones/<uuid:phone>/sign-out", SignOutPhoneView.as_view(), name="sign-out-phone"),
    path("v1/users/<uuid:id>/invitation", InviteAgainView.as_view(), name="invite-again"),
    path("v1/users/<uuid:id>/invitation/cancel", CancelInvitationView.as_view(), name="cancel-invitation"),
    path("v1/what-was-done", WhatWasDoneView.as_view(), name="what-was-done"),
    path("v1/invitation", InvitationView.as_view(), name="invitation"),
    path("v1/invitation/code", InvitationCodeView.as_view(), name="invitation-code"),
    path("v1/staff/me", StaffMeView.as_view(), name="staff-me"),
    path("v1/staff/me/app", MyAppView.as_view(), name="my-app"),
    path("v1/staff/me/app/other-phone", OtherPhoneView.as_view(), name="other-phone"),
    path("v1/staff/me/app/codes", NewSpareCodesView.as_view(), name="new-spare-codes"),
    path("v1/staff/me/app/codes/seen", SawSpareCodesView.as_view(), name="saw-spare-codes"),
    path("v1/staff/users", StaffUsersView.as_view(), name="staff-users"),
    path("v1/staff/users/<uuid:id>", StaffUserView.as_view(), name="staff-user"),
    path("v1/staff/users/<uuid:id>/role", ChangeStaffRoleView.as_view(), name="change-staff-role"),
    path("v1/staff/users/<uuid:id>/turn-off", TurnOffStaffView.as_view(), name="turn-off-staff"),
    path("v1/staff/users/<uuid:id>/turn-on", TurnOnStaffView.as_view(), name="turn-on-staff"),
    path("v1/staff/users/<uuid:id>/take-app-away", TakeAppAwayView.as_view(), name="take-app-away"),
    path("v1/staff/users/<uuid:id>/invitation", InviteStaffAgainView.as_view(), name="invite-staff-again"),
    path(
        "v1/staff/users/<uuid:id>/invitation/cancel",
        CancelStaffInvitationView.as_view(),
        name="cancel-staff-invitation",
    ),
    path("v1/staff/roles", StaffRolesView.as_view(), name="staff-roles"),
    path("v1/staff/roles/<uuid:id>", SaveStaffRoleView.as_view(), name="save-staff-role"),
    path("v1/staff/roles/<uuid:id>/take-away", TakeStaffRoleAwayView.as_view(), name="take-staff-role-away"),
    path("v1/staff/audit-log", AuditLogView.as_view(), name="staff-audit-log"),
    path("v1/staff/sign-out", StaffSignOutView.as_view(), name="staff-sign-out"),
    # Outside v1, which is all that the apps pass on: only the clock calls this.
    path("internal/jobs/<slug:queue>", JobsView.as_view(), name="jobs"),
]

handler400 = outside_a_view("BAD_REQUEST")
handler403 = outside_a_view("NOT_ALLOWED")
handler404 = outside_a_view("NOT_FOUND")
handler500 = outside_a_view("INTERNAL")

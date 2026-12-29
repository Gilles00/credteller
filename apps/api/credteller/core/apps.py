from django.apps import AppConfig


class CoreConfig(AppConfig):
    name = "credteller.core"
    label = "core"

    def ready(self) -> None:
        from django.core.signals import got_request_exception  # noqa: PLC0415

        from credteller.core.logging import configure  # noqa: PLC0415
        from credteller.core.problems import tell_outside_a_view  # noqa: PLC0415

        configure()
        got_request_exception.connect(tell_outside_a_view, dispatch_uid="credteller.core.problems")

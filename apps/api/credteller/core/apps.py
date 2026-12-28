from django.apps import AppConfig


class CoreConfig(AppConfig):
    name = "credteller.core"
    label = "core"

    def ready(self) -> None:
        from credteller.core.logging import configure  # noqa: PLC0415

        configure()

"""Waits for another company until a deadline, and no longer."""

from __future__ import annotations

import threading
from collections.abc import Callable


def within[T](seconds: float, ask: Callable[[], T]) -> T:
    """What `ask` gives or raises, or TimeoutError. A socket's own limit isn't enough: it counts again for each step."""
    answers: list[T] = []
    problems: list[Exception] = []

    def run() -> None:
        try:
            answers.append(ask())
        except Exception as problem:  # noqa: BLE001 - raised below, by the thread that waits
            problems.append(problem)

    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    thread.join(seconds)
    if problems:
        raise problems[0]
    if not answers:
        raise TimeoutError
    return answers[0]

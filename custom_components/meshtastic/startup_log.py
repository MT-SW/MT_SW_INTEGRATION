# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""
Czas kroków startu w logu — żeby było widać, na którym kroku integracja utknęła.

Zwykły krok trafia do logu tylko na poziomie debug. Gdy trwa dłużej niż
``SLOW_STEP_SECONDS``, pojawia się ostrzeżenie (jeszcze w trakcie) i drugie po
zakończeniu. Bez nazw, treści i adresów — tylko nazwa kroku i czas.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from collections.abc import Iterator

SLOW_STEP_SECONDS = 30

_LOGGER = logging.getLogger(__package__)


@contextlib.contextmanager
def startup_step(name: str) -> Iterator[None]:
    """Zmierz jeden krok startu (używać wewnątrz działającej pętli asyncio)."""
    started = time.monotonic()
    slow = False

    def _still_running() -> None:
        nonlocal slow
        slow = True
        _LOGGER.warning("Start: krok „%s” nadal trwa po %d s", name, SLOW_STEP_SECONDS)

    _LOGGER.debug("Start: krok „%s” — początek", name)
    handle = asyncio.get_running_loop().call_later(SLOW_STEP_SECONDS, _still_running)
    outcome = "przerwany"
    try:
        yield
        outcome = "zakończony"
    finally:
        handle.cancel()
        _LOGGER.log(
            logging.WARNING if slow else logging.DEBUG,
            "Start: krok „%s” %s po %.1f s",
            name,
            outcome,
            time.monotonic() - started,
        )

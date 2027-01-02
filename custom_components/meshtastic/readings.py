# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Ostatnie odczyty węzłów: po restarcie zostają, dopóki nie dotrą nowe, najwyżej przez kilka godzin."""

from __future__ import annotations

import time
from typing import TYPE_CHECKING, Any

from homeassistant.helpers.storage import Store

from .const import DOMAIN, LOGGER

if TYPE_CHECKING:
    from collections.abc import Mapping

    from homeassistant.core import HomeAssistant

_LOGGER = LOGGER.getChild("readings")

KEEP_AFTER_START_SECONDS = 3 * 3600
# sąsiedzi przychodzą zwykle co ok. 6 godzin, więc liczymy od ich otrzymania, nie od startu
KEEP_NEIGHBORS_SECONDS = 8 * 3600
_NEIGHBORS = "neighborInfo"
# klucz publiczny węzła, od którego są zapamiętane odczyty
_OWNER = "key"
_SAVE_DELAY_SECONDS = 60


def readings_store(hass: HomeAssistant, entry_id: str) -> Store:
    return Store(hass, 1, f"{DOMAIN}.readings.{entry_id}")


class LastReadings:
    def __init__(self, hass: HomeAssistant, entry_id: str) -> None:
        self._store = readings_store(hass, entry_id)
        self._readings: dict[str, dict[str, Any]] | None = None
        self._until = time.monotonic() + KEEP_AFTER_START_SECONDS

    async def async_load(self) -> None:
        if self._readings is not None:
            return
        try:
            stored = await self._store.async_load()
        except Exception:  # noqa: BLE001 - brak pamięci odczytów nie może zatrzymać zbierania
            _LOGGER.warning("Could not load the last readings", exc_info=True)
            stored = None
        self._readings = stored if isinstance(stored, dict) else {}
        _LOGGER.debug("Loaded last readings of %d nodes", len(self._readings))

    def remember(self, node_id: int, metric_type: str, data: Mapping[str, Any]) -> None:
        if self._readings is None or not data:
            return
        self._readings.setdefault(str(node_id), {})[metric_type] = dict(data)
        self._store.async_delay_save(lambda: self._readings, _SAVE_DELAY_SECONDS)

    def remember_neighbors(self, node_id: int, data: Mapping[str, Any]) -> None:
        self.remember(node_id, _NEIGHBORS, {"at": time.time(), "data": dict(data)})

    def fill(self, nodes: dict[int, Any]) -> dict[int, Any]:
        """Dopełnij odczyty, których radio nie oddało; po upływie czasu już nie."""
        if self._readings is None:
            return nodes
        recent_start = time.monotonic() < self._until
        for node_id, node in nodes.items():
            stored = self._readings.get(str(node_id))
            if not stored:
                continue
            key = (node.get("user") or {}).get("publicKey")
            if key and stored.get(_OWNER) not in (None, key):
                # pod tym numerem jest już inne urządzenie
                del self._readings[str(node_id)]
                self._store.async_delay_save(lambda: self._readings, _SAVE_DELAY_SECONDS)
                continue
            if key and _OWNER not in stored:
                stored[_OWNER] = key
                self._store.async_delay_save(lambda: self._readings, _SAVE_DELAY_SECONDS)
            for metric_type, data in stored.items():
                if metric_type == _OWNER:
                    continue
                if metric_type == _NEIGHBORS:
                    if time.time() - data["at"] >= KEEP_NEIGHBORS_SECONDS:
                        node.pop(_NEIGHBORS, None)
                    elif _NEIGHBORS not in node:
                        node[_NEIGHBORS] = dict(data["data"])
                elif recent_start and metric_type not in node:
                    node[metric_type] = dict(data)
        return nodes

    async def async_save(self) -> None:
        if self._readings is not None:
            await self._store.async_save(self._readings)

# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT
"""Wędrówki i badanie sygnału: trasa z pozycji bramki oraz sygnał słyszanych pakietów.

Nic nie jest wysyłane do sieci mesh ani poza Home Assistanta; zapis leży w magazynie panelu.
"""

from __future__ import annotations

import time
from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN, LOGGER

MAX_POINTS = 5000


class Trail:
    """Stan nagrywania jednej bramki."""

    def __init__(self) -> None:
        self.hike_on = False
        self.survey_on = False
        self.track: list[list[float]] = []
        self.survey: list[list[Any]] = []

    def load(self, data: Any) -> None:
        data = data if isinstance(data, dict) else {}
        self.hike_on = bool(data.get("hike_on"))
        self.survey_on = bool(data.get("survey_on"))
        self.track = data.get("track") or []
        self.survey = data.get("survey") or []

    def dump(self) -> dict[str, Any]:
        return {"hike_on": self.hike_on, "survey_on": self.survey_on, "track": self.track, "survey": self.survey}

    def note_packet(self, packet: dict[str, Any], local_node: int | None, position: dict[str, Any] | None) -> bool:
        """Dopisz punkt trasy i odczyt sygnału; True, gdy coś przybyło."""
        if not position or not (self.hike_on or self.survey_on):
            return False
        lat, lon = position.get("latitude"), position.get("longitude")
        if lat is None or lon is None:
            return False
        now = int(time.time())
        added = False
        if self.hike_on and (not self.track or self.track[-1][1:3] != [lat, lon]):
            self.track = [*self.track, [now, lat, lon]][-MAX_POINTS:]
            added = True
        sender = packet.get("from")
        snr, rssi = packet.get("rxSnr"), packet.get("rxRssi")
        if self.survey_on and sender and sender != local_node and snr is not None and rssi:
            self.survey = [*self.survey, [now, lat, lon, sender, snr, rssi]][-MAX_POINTS:]
            added = True
        return added


_ENTRY = {vol.Required("entry_id"): str}


def _store_for(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> Any:
    from .store import get_store  # noqa: PLC0415 - store importuje ten moduł

    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
    return store


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/trail",
        **_ENTRY,
        vol.Optional("hike_on"): bool,
        vol.Optional("survey_on"): bool,
        vol.Optional("clear"): vol.In(["track", "survey"]),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_trail(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Stan i punkty; opcjonalnie włącz, wyłącz albo wyczyść nagrywanie."""
    if not (store := _store_for(connection, msg)):
        return
    trail = store.trail
    changed = False
    for key in ("hike_on", "survey_on"):
        if key in msg:
            setattr(trail, key, msg[key])
            changed = True
            LOGGER.debug("Nagrywanie %s: %s", key, msg[key])
    if "clear" in msg:
        setattr(trail, msg["clear"], [])
        changed = True
    if changed:
        store.schedule_save()
    connection.send_result(msg["id"], trail.dump())


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_trail)

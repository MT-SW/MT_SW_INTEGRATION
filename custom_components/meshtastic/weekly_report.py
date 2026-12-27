# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Raport tygodniowy sieci (domyślnie wyłączony) — te same liczby co w aplikacji MT_SW.

Co tydzień: ile węzłów radio słyszało w ostatnich 7 dniach, ile jest teraz aktywnych i ile zna w sumie.
Pokazuje powiadomienie w Home Assistancie i wysyła zdarzenie ``meshtastic_network_report``.
"""

from __future__ import annotations

import time
from datetime import timedelta
from typing import TYPE_CHECKING, Any

import voluptuous as vol
from homeassistant.components import persistent_notification, websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.event import async_track_time_interval

from .const import DOMAIN, LOGGER

if TYPE_CHECKING:
    from collections.abc import Callable

EVENT_MESHTASTIC_NETWORK_REPORT = f"{DOMAIN}_network_report"
WEEK = 7 * 24 * 3600
ONLINE_SECONDS = 2 * 3600


class WeeklyReport:
    """Ustawienie i ostatni raport jednej bramki (zapisywane w magazynie panelu)."""

    def __init__(self, hass: HomeAssistant, store: Any, entry: Any) -> None:
        self._hass = hass
        self._store = store
        self._entry = entry
        self.enabled = False
        self.since = 0.0  # włączenie albo ostatni raport
        self.last: dict[str, Any] | None = None
        self._unsub: Callable[[], None] | None = None

    def load(self, data: Any) -> None:
        data = data if isinstance(data, dict) else {}
        self.enabled = bool(data.get("enabled"))
        self.since = data.get("since") or 0.0
        self.last = data.get("last")

    def dump(self) -> dict[str, Any]:
        return {"enabled": self.enabled, "since": self.since, "last": self.last}

    def state(self) -> dict[str, Any]:
        return {"enabled": self.enabled, "last": self.last}

    def set_enabled(self, enabled: bool) -> None:
        if enabled and not self.enabled:
            self.since = time.time()  # pierwszy raport po tygodniu
        self.enabled = enabled
        self._store.schedule_save()

    def async_start(self) -> None:
        self._unsub = async_track_time_interval(self._hass, self._tick, timedelta(hours=1))

    def stop(self) -> None:
        if self._unsub:
            self._unsub()
            self._unsub = None

    @callback
    def _tick(self, _now: Any = None) -> None:
        now = time.time()
        if not self.enabled or now - self.since < WEEK:
            return
        client = getattr(getattr(self._entry, "runtime_data", None), "client", None)
        interface = getattr(client, "interface", None)
        nodes = interface.nodes() if interface is not None else {}
        if len(nodes) < 2:  # noqa: PLR2004
            return
        heard_times = [self._store.last_heard(num, node.get("lastHeard")) or 0 for num, node in nodes.items()]
        report = {
            "at": int(now),
            "heard": sum(1 for t in heard_times if t > now - WEEK),
            "active": sum(1 for t in heard_times if t > now - ONLINE_SECONDS),
            "total": len(nodes),
        }
        self.since = now
        self.last = report
        self._store.schedule_save()
        self._hass.bus.async_fire(
            EVENT_MESHTASTIC_NETWORK_REPORT, {"config_entry_id": self._entry.entry_id, **report}
        )
        polish = self._hass.config.language == "pl"
        persistent_notification.async_create(
            self._hass,
            (
                f"W ciągu ostatnich 7 dni Twoje urządzenie słyszało {report['heard']} węzłów; "
                f"teraz aktywnych jest {report['active']}, a znanych w sumie {report['total']}."
                if polish
                else f"In the last 7 days your device heard {report['heard']} nodes; "
                f"{report['active']} are active now and {report['total']} are known in total."
            ),
            title="Raport sieci z tygodnia" if polish else "Weekly network report",
            notification_id=f"{DOMAIN}_network_report_{self._entry.entry_id}",
        )
        LOGGER.info("Raport tygodniowy: wysłany, węzłów %d", report["total"])


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/report", vol.Required("entry_id"): str, vol.Optional("enabled"): bool}
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_report(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    from .store import get_store  # noqa: PLC0415 - store importuje ten moduł

    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    if "enabled" in msg:
        store.report.set_enabled(msg["enabled"])
    connection.send_result(msg["id"], store.report.state())


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_report)

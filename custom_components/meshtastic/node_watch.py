# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Strażnik węzła i historia dostępności — zasady jak w aplikacji MT_SW.

Strażnik: węzeł, który milczy dłużej niż ustawiony czas, daje zdarzenie HA
``meshtastic_node_silence`` (stan „silent”, po powrocie „back”) i oznaczenie w panelu.
Dostępność: liczba pakietów od węzła w przedziałach godzinowych z ostatnich 30 dni.
"""

from __future__ import annotations

import time
from datetime import timedelta
from typing import TYPE_CHECKING, Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.components import persistent_notification
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.util import dt as dt_util

from .const import DOMAIN, LOGGER

if TYPE_CHECKING:
    from collections.abc import Callable

EVENT_MESHTASTIC_NODE_SILENCE = f"{DOMAIN}_node_silence"
MAX_MINUTES = 90 * 24 * 60
KEEP_HOURS = 30 * 24
HOUR = 3600
# Po starcie radio dopiero się łączy — nie ogłaszamy ciszy, zanim nie mogliśmy nic usłyszeć.
START_GRACE_SECONDS = 600


class NodeWatch:
    """Stan strażnika i dostępności jednej bramki (zapisywany w magazynie panelu)."""

    def __init__(self, hass: HomeAssistant, store: Any, entry: Any) -> None:
        self._hass = hass
        self._store = store
        self._entry = entry
        self._watched: dict[str, dict[str, Any]] = {}
        self._notes: dict[str, str] = {}
        # Powiadomienie o aktywności: numer węzła -> {"away": czy także przy nieobecności}.
        self._activity: dict[str, dict[str, bool]] = {}
        # Wzmocnienie LNA w dB: numer węzła -> wartość, „0” = własne radio. Korekta tylko przy wyświetlaniu.
        self._lna: dict[str, int] = {}
        self._hours: dict[str, dict[str, int]] = {}
        self.quiet: dict[str, int] | None = None
        self.count_relayed = False
        self._unsub: Callable[[], None] | None = None
        self._started = 0.0

    def load(self, data: Any) -> None:
        data = data if isinstance(data, dict) else {}
        self._watched = data.get("watched") or {}
        self._hours = data.get("hours") or {}
        self.quiet = data.get("quiet")
        self._notes = data.get("notes") or {}
        self._activity = data.get("activity") or {}
        self._lna = data.get("lna") or {}
        self.count_relayed = bool(data.get("count_relayed"))

    def dump(self) -> dict[str, Any]:
        return {
            "watched": self._watched,
            "hours": self._hours,
            "quiet": self.quiet,
            "count_relayed": self.count_relayed,
            "notes": self._notes,
            "activity": self._activity,
            "lna": self._lna,
        }

    def clear(self) -> None:
        self._hours = {}

    def async_start(self) -> None:
        self._started = time.time()
        self._unsub = async_track_time_interval(self._hass, self._tick, timedelta(seconds=60))

    def stop(self) -> None:
        if self._unsub:
            self._unsub()
            self._unsub = None

    def note_packet(self, packet: dict[str, Any], local_node: int | None) -> None:
        sender = packet.get("from")
        if not isinstance(sender, int) or not sender or sender == local_node:
            return
        now = time.time()
        hours = self._hours.setdefault(str(sender), {})
        key = str(int(now // HOUR))
        hours[key] = hours.get(key, 0) + 1
        self._heard(str(sender), now)
        relay = packet.get("relayNode")
        if self.count_relayed and isinstance(relay, int) and relay:
            # Ostatni bajt identyfikatora: gdy pasuje więcej niż jeden znany węzeł, pomijamy.
            matches = [n for n in {*self._hours, *self._watched} if int(n) & 0xFF == relay]
            if len(matches) == 1 and matches[0] in self._watched:
                self._watched[matches[0]]["relayed"] = now
                self._heard(matches[0], now)
        self._store.schedule_save()

    def _heard(self, key: str, now: float) -> None:
        watched = self._watched.get(key)
        if watched and watched.pop("silent", None) is not None:
            self._fire(key, watched, "back", now)

    def _fire(self, key: str, watched: dict[str, Any], state: str, now: float, *, test: bool = False) -> None:
        self._hass.bus.async_fire(
            EVENT_MESHTASTIC_NODE_SILENCE,
            {
                "config_entry_id": self._entry.entry_id,
                "node_id": int(key),
                "state": state,
                "minutes": watched.get("minutes"),
                "silent_minutes": int((now - self._last_sign(key, watched)) // 60),
                "test": test,
            },
        )
        LOGGER.info("Strażnik węzła: %s%s", state, " (test)" if test else "")

    def _last_sign(self, key: str, watched: dict[str, Any]) -> float:
        seen = self._store.seen_at(int(key)) or 0
        return max(seen, watched.get("relayed") or 0) or watched.get("set_at") or time.time()

    def _is_quiet(self) -> bool:
        if not self.quiet:
            return False
        start, end, hour = self.quiet.get("start", 0), self.quiet.get("end", 0), dt_util.now().hour
        if start == end:
            return False
        return start <= hour < end if start < end else hour >= start or hour < end

    @callback
    def _tick(self, _now: Any = None) -> None:
        now = time.time()
        oldest = int(now // HOUR) - KEEP_HOURS
        for key, hours in list(self._hours.items()):
            for hour in [h for h in hours if int(h) < oldest]:
                del hours[hour]
            if not hours:
                del self._hours[key]
        client = getattr(getattr(self._entry, "runtime_data", None), "client", None)
        interface = getattr(client, "interface", None)
        if now - self._started < START_GRACE_SECONDS or interface is None or self._is_quiet():
            return
        for key, watched in self._watched.items():
            if watched.get("silent") is None and now - self._last_sign(key, watched) >= watched["minutes"] * 60:
                watched["silent"] = int(self._last_sign(key, watched))
                self._fire(key, watched, "silent", now)
                self._store.schedule_save()

    def silent_since(self, node_id: int) -> int | None:
        """Czas (s) ostatniego znaku życia węzła, który strażnik uznał za milczący."""
        return (self._watched.get(str(node_id)) or {}).get("silent")

    def state(self, node_id: int) -> dict[str, Any]:
        watched = self._watched.get(str(node_id)) or {}
        return {
            "note": self.note(node_id),
            "activity": str(node_id) in self._activity,
            "activity_away": bool((self._activity.get(str(node_id)) or {}).get("away")),
            "lna": self.lna(node_id),
            "minutes": watched.get("minutes", 0),
            "silent_since": watched.get("silent"),
            "quiet": self.quiet,
            "count_relayed": self.count_relayed,
            "hours": {hour: count for hour, count in (self._hours.get(str(node_id)) or {}).items()},
        }

    def set(self, node_id: int, minutes: int) -> None:
        if minutes <= 0:
            self._watched.pop(str(node_id), None)
        else:
            self._watched[str(node_id)] = {"minutes": minutes, "set_at": time.time()}
        LOGGER.debug("Strażnik węzła: ustawiono (%d min)", minutes)
        self._store.schedule_save()

    def set_activity(self, node_id: int, enabled: bool, away: bool) -> None:
        if enabled:
            self._activity[str(node_id)] = {"away": away}
        else:
            self._activity.pop(str(node_id), None)

    def presence_changed(self, node_id: int, state: str) -> None:
        wanted = self._activity.get(str(node_id))
        if wanted is None or (state != "online" and not wanted.get("away")) or self._is_quiet():
            return
        polish = self._hass.config.language == "pl"
        active = state == "online"
        word = ("aktywny" if active else "nieobecny") if polish else ("active" if active else "away")
        persistent_notification.async_create(
            self._hass,
            f"Węzeł !{node_id:08x} jest teraz {word}." if polish else f"Node !{node_id:08x} is now {word}.",
            title="Aktywność węzła" if polish else "Node activity",
            notification_id=f"{DOMAIN}_activity_{node_id}",
        )

    def note(self, node_id: int) -> str:
        return self._notes.get(str(node_id), "")

    def set_note(self, node_id: int, text: str) -> None:
        if text.strip():
            self._notes[str(node_id)] = text
        else:
            self._notes.pop(str(node_id), None)

    def lna(self, node_id: int) -> int:
        return self._lna.get(str(node_id), 0)

    def set_lna(self, node_id: int, gain: int) -> None:
        if gain:
            self._lna[str(node_id)] = gain
        else:
            self._lna.pop(str(node_id), None)

    def test(self, node_id: int) -> None:
        watched = self._watched.get(str(node_id)) or {"minutes": 0}
        self._fire(str(node_id), watched, "silent", time.time(), test=True)


def _watch_for(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> NodeWatch | None:
    from .store import get_store  # noqa: PLC0415 - store importuje ten moduł

    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return None
    return store.watch


_NODE = {vol.Required("entry_id"): str, vol.Required("node_id"): int}
_HOUR = vol.All(int, vol.Range(min=0, max=23))


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/watch_get", **_NODE})
@websocket_api.async_response
async def ws_get(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if watch := _watch_for(connection, msg):
        connection.send_result(msg["id"], watch.state(msg["node_id"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/watch_set",
        **_NODE,
        vol.Optional("minutes"): vol.All(int, vol.Range(min=0, max=MAX_MINUTES)),
        vol.Optional("quiet"): vol.Any(None, {vol.Required("start"): _HOUR, vol.Required("end"): _HOUR}),
        vol.Optional("count_relayed"): bool,
        vol.Optional("test"): bool,
        vol.Optional("note"): vol.All(str, vol.Length(max=1000)),
        vol.Optional("activity"): bool,
        vol.Optional("activity_away"): bool,
        vol.Optional("lna"): vol.All(int, vol.Range(min=-30, max=60)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if not (watch := _watch_for(connection, msg)):
        return
    if "minutes" in msg:
        watch.set(msg["node_id"], msg["minutes"])
    if "quiet" in msg:
        watch.quiet = msg["quiet"]
    if "count_relayed" in msg:
        watch.count_relayed = msg["count_relayed"]
    if "note" in msg:
        watch.set_note(msg["node_id"], msg["note"])
    if "activity" in msg:
        watch.set_activity(msg["node_id"], msg["activity"], msg.get("activity_away", False))
    if "lna" in msg:
        watch.set_lna(msg["node_id"], msg["lna"])
    if msg.get("test"):
        watch.test(msg["node_id"])
    watch._store.schedule_save()  # noqa: SLF001
    connection.send_result(msg["id"], watch.state(msg["node_id"]))


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_get)
    websocket_api.async_register_command(hass, ws_set)

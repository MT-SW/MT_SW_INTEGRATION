# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Punkty na mapie (waypointy) — odbieranie, wysyłanie i usuwanie z panelu. Logi bez nazw i pozycji."""

from __future__ import annotations

import base64
import random
import time
from typing import Any

import voluptuous as vol
from google.protobuf.message import DecodeError
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .aiomeshtastic.protobuf import mesh_pb2
from .const import LOGGER

MAX_WAYPOINTS = 200
NAME_BYTES = 29
DESCRIPTION_BYTES = 99


def _expired(point: dict[str, Any], now: float) -> bool:
    return 0 < point.get("expire", 0) <= now


def _as_point(waypoint: Any, sender: int | None, channel: int) -> dict[str, Any]:
    return {
        "id": waypoint.id,
        "latitude": waypoint.latitude_i / 1e7,
        "longitude": waypoint.longitude_i / 1e7,
        "name": waypoint.name,
        "description": waypoint.description,
        "icon": waypoint.icon,
        "expire": waypoint.expire,
        "locked_to": waypoint.locked_to,
        "from": sender,
        "channel": channel,
    }


def note_packet(points: dict[str, Any], packet: dict[str, Any]) -> bool:
    """Zapamiętaj punkt z pakietu (słownik z MessageToDict). True = lista się zmieniła."""
    decoded = packet.get("decoded") or {}
    if decoded.get("portnum") != "WAYPOINT_APP":
        return False
    try:
        waypoint = mesh_pb2.Waypoint.FromString(base64.b64decode(decoded.get("payload") or ""))
    except (DecodeError, ValueError):
        return False
    point = _as_point(waypoint, packet.get("from"), packet.get("channel", 0))
    key = str(waypoint.id)
    previous = points.get(key)
    # zablokowany punkt może zmienić tylko jego właściciel
    if previous and previous.get("locked_to") and previous["locked_to"] != packet.get("from"):
        return False
    if _expired(point, time.time()):
        return points.pop(key, None) is not None
    points.pop(key, None)
    points[key] = point
    while len(points) > MAX_WAYPOINTS:
        points.pop(next(iter(points)))
    LOGGER.debug("Punkt na mapie: odebrany")
    return True


def _cut(text: str, limit: int) -> str:
    return text.encode("utf-8")[:limit].decode("utf-8", errors="ignore")


@websocket_api.websocket_command(
    {
        vol.Required("type"): "meshtastic/waypoints",
        vol.Required("entry_id"): str,
        vol.Required("action"): vol.In(["list", "save", "delete"]),
        # nie „id”: tak HA numeruje polecenia
        vol.Optional("waypoint_id"): int,
        vol.Optional("latitude"): vol.All(vol.Coerce(float), vol.Range(min=-90, max=90)),
        vol.Optional("longitude"): vol.All(vol.Coerce(float), vol.Range(min=-180, max=180)),
        vol.Optional("name", default=""): str,
        vol.Optional("description", default=""): str,
        vol.Optional("icon", default=0): vol.All(int, vol.Range(min=0, max=0x10FFFF)),
        vol.Optional("expire", default=0): vol.All(int, vol.Range(min=0, max=0xFFFFFFFF)),
        vol.Optional("channel", default=0): vol.All(int, vol.Range(min=0, max=7)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_waypoints(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    from .store import get_store  # noqa: PLC0415 - store importuje ten moduł

    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    points = store.waypoints
    now = time.time()
    for key in [k for k, p in points.items() if _expired(p, now)]:
        del points[key]
    action = msg["action"]
    if action != "list":
        entry = hass.config_entries.async_get_entry(msg["entry_id"])
        client = getattr(getattr(entry, "runtime_data", None), "client", None)
        old = points.get(str(msg.get("waypoint_id")))
        if client is None or (action == "delete" and old is None) or (action == "save" and "latitude" not in msg):
            connection.send_error(msg["id"], "not_sent", "Nie wysłano punktu")
            return
        source = msg if action == "save" else old
        waypoint = mesh_pb2.Waypoint(
            id=msg.get("waypoint_id") or random.randint(1, 0x7FFFFFFF),  # noqa: S311
            latitude_i=round(source.get("latitude", 0) * 1e7),
            longitude_i=round(source.get("longitude", 0) * 1e7),
            name=_cut(source["name"], NAME_BYTES),
            description=_cut(source["description"], DESCRIPTION_BYTES),
            icon=source["icon"],
            # usunięcie = ten sam punkt z terminem w przeszłości (jak w aplikacji)
            expire=1 if action == "delete" else msg["expire"],
        )
        channel = source["channel"]
        try:
            await client.interface.send_waypoint(waypoint, channel)
        except Exception as err:  # noqa: BLE001
            LOGGER.warning("Punkt na mapie: nie wysłano (%s)", type(err).__name__)
            connection.send_error(msg["id"], "not_sent", "Nie wysłano punktu")
            return
        points.pop(str(waypoint.id), None)
        if action == "save":
            points[str(waypoint.id)] = _as_point(waypoint, None, channel)
        store.schedule_waypoint_save()
        LOGGER.debug("Punkt na mapie: %s", "zapisany" if action == "save" else "usunięty")
    connection.send_result(msg["id"], {"waypoints": list(points.values())})


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_waypoints)

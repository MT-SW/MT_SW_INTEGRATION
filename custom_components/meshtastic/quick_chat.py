# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Szybkie odpowiedzi (szablony wiadomości) panelu — te same domyślne co w aplikacji MT_SW."""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

WS_PREFIX = "meshtastic"
MAX_ACTIONS = 40

DEFAULTS = [
    {"name": name, "message": f"scyzoryk {word}", "instant": True}
    for name, word in (
        ("S_P", "pomoc"),
        ("S_T", "test"),
        ("S_R", "range"),
        ("S_W", "pogoda"),
        ("S_I", "info"),
        ("S_A", "aktualnosci"),
    )
]


def _store_for(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> Any:
    from .store import get_store  # noqa: PLC0415 - store importuje magazyny panelu

    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
    return store


@websocket_api.websocket_command({vol.Required("type"): f"{WS_PREFIX}/quick_get", vol.Required("entry_id"): str})
@websocket_api.async_response
async def ws_get(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if store := _store_for(connection, msg):
        actions = DEFAULTS if store.quick_chat is None else store.quick_chat
        connection.send_result(msg["id"], {"actions": actions})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/quick_set",
        vol.Required("entry_id"): str,
        vol.Required("actions"): vol.All(
            [
                {
                    vol.Required("name"): vol.All(str, vol.Length(min=1, max=20)),
                    vol.Required("message"): vol.All(str, vol.Length(min=1, max=200)),
                    vol.Required("instant"): bool,
                }
            ],
            vol.Length(max=MAX_ACTIONS),
        ),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if store := _store_for(connection, msg):
        store.quick_chat = msg["actions"]
        store.schedule_save()
        connection.send_result(msg["id"], {"actions": store.quick_chat})


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_get)
    websocket_api.async_register_command(hass, ws_set)

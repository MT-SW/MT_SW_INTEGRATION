# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Ustawienia wyglądu panelu wspólne dla wszystkich przeglądarek i telefonów."""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.storage import Store

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)
_MAX_SIZE = 3_000_000
_DATA = f"{DOMAIN}_panel_prefs"


async def _async_prefs(hass: HomeAssistant) -> tuple[Store, dict[str, Any], asyncio.Lock]:
    if _DATA not in hass.data:
        store: Store = Store(hass, 1, f"{DOMAIN}.panel_prefs")
        loaded = await store.async_load() or {}
        hass.data.setdefault(_DATA, (store, loaded, asyncio.Lock()))
    return hass.data[_DATA]


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/panel_prefs"})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_get(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    _, prefs, _lock = await _async_prefs(hass)
    connection.send_result(msg["id"], {"prefs": prefs})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/panel_prefs_set",
        vol.Required("key"): vol.All(str, vol.Match(r"^mtsw[-_.][a-z_.-]{1,40}$")),
        vol.Required("value"): object,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    store, prefs, lock = await _async_prefs(hass)
    async with lock:
        key, value = msg["key"], msg["value"]
        # słownik uzupełniamy po wpisie, żeby dwa urządzenia nie kasowały sobie nawzajem ustawień
        if isinstance(value, dict) and isinstance(prefs.get(key), dict):
            value = {**prefs[key], **value}
        if len(json.dumps(value)) > _MAX_SIZE:
            _LOGGER.warning("Panel setting %s is too big to be shared", key)
            connection.send_error(msg["id"], "too_big", "too big")
            return
        prefs[key] = value
        await store.async_save(prefs)
    connection.send_result(msg["id"], {"saved": True})


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_get)
    websocket_api.async_register_command(hass, ws_set)

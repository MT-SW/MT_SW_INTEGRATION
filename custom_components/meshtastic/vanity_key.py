# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Kolor węzła przy generowaniu klucza — jak w aplikacji MT_SW.

Kolor węzła to 24 najniższe bity ``crc32(klucz publiczny)`` (od firmware 2.8 z tego samego wynika numer węzła).
Losujemy klucze X25519 w krótkich porcjach, aż kolor będzie dość blisko wybranego. Klucz prywatny nie
wychodzi poza serwer i nie trafia do logu: przeglądarka dostaje tylko kolor i klucz publiczny.
"""

from __future__ import annotations

import base64
import os
import time
import zlib
from typing import Any

import voluptuous as vol
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN, LOGGER

SLICE_SECONDS = 2.0
# bramka -> (klucz publiczny, prywatny) ostatniego trafienia, tylko w pamięci
_FOUND: dict[str, tuple[bytes, bytes]] = {}


def search(target: int, tolerance: int, seconds: float = SLICE_SECONDS) -> tuple[bytes, bytes, int] | None:
    """(publiczny, prywatny, kolor) pierwszego klucza w granicach tolerancji albo None po upływie czasu."""
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        private = bytearray(os.urandom(32))
        private[0] &= 0xF8  # obcięcie jak w RFC 7748 i w aplikacji
        private[31] = (private[31] & 0x7F) | 0x40
        public = (
            X25519PrivateKey.from_private_bytes(bytes(private))
            .public_key()
            .public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        )
        color = zlib.crc32(public) & 0xFFFFFF
        if all(abs(((color >> shift) & 0xFF) - ((target >> shift) & 0xFF)) <= tolerance for shift in (16, 8, 0)):
            return public, bytes(private), color
    return None


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/vanity_search",
        vol.Required("entry_id"): str,
        vol.Required("color"): vol.All(int, vol.Range(min=0, max=0xFFFFFF)),
        vol.Required("precise"): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_search(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    found = await hass.async_add_executor_job(search, msg["color"], 4 if msg["precise"] else 12)
    if found is None:
        connection.send_result(msg["id"], {"found": False})
        return
    public, private, color = found
    _FOUND[msg["entry_id"]] = (public, private)
    connection.send_result(
        msg["id"], {"found": True, "color": color, "public_key": base64.b64encode(public).decode()}
    )


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/vanity_apply", vol.Required("entry_id"): str, vol.Required("public_key"): str}
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_apply(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    keys = _FOUND.get(msg["entry_id"])
    entry = hass.config_entries.async_get_entry(msg["entry_id"])
    client = getattr(getattr(entry, "runtime_data", None), "client", None)
    local = getattr(getattr(client, "interface", None), "_connected_node_local_config", None)
    # Bez bieżącej sekcji zapis skasowałby klucze administratora.
    if keys is None or base64.b64encode(keys[0]).decode() != msg["public_key"] or not local or not local.HasField("security"):
        connection.send_error(msg["id"], "not_ready", "Nie można teraz zapisać klucza")
        return
    public, private = keys
    try:
        await client.async_set_config(
            "security",
            {"publicKey": base64.b64encode(public).decode(), "privateKey": base64.b64encode(private).decode()},
            is_module=False,
        )
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        LOGGER.warning("Kolor węzła: zapis klucza nie powiódł się (%s)", type(err).__name__)
        connection.send_error(msg["id"], "set_failed", type(err).__name__)
        return
    _FOUND.pop(msg["entry_id"], None)
    LOGGER.info("Kolor węzła: zapisano nowy klucz")
    connection.send_result(msg["id"], {"saved": True})


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_search)
    websocket_api.async_register_command(hass, ws_apply)

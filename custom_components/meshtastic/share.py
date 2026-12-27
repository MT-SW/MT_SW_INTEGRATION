# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Udostępnianie kanałów i kontaktu linkiem oraz kodem QR — ten sam format co w aplikacji.

Kod powstaje lokalnie (biblioteka segno, BSD-3-Clause), bez usług z zewnątrz. Link kanałów zawiera
klucze, więc komenda jest tylko dla administratora i nic z niej nie trafia do logu.
"""

from __future__ import annotations

import base64
from typing import Any

import segno
import voluptuous as vol
from google.protobuf.json_format import ParseDict
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .aiomeshtastic.protobuf import admin_pb2, apponly_pb2, channel_pb2, mesh_pb2
from .const import DOMAIN, LOGGER

_URL = "https://meshtastic.org"


def _encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def channels_url(channels: list[Any], lora: Any, indexes: list[int]) -> str | None:
    """Link z wybranymi kanałami (kolejno wg numerów) i ustawieniami LoRa."""
    share = apponly_pb2.ChannelSet()
    for channel in channels:
        if channel.index in indexes and channel.role != channel_pb2.Channel.Role.DISABLED:
            share.settings.add().CopyFrom(channel.settings)
    if not share.settings:
        return None
    if lora is not None:
        share.lora_config.CopyFrom(lora)
    return f"{_URL}/e/#{_encode(share.SerializeToString())}"


def contact_url(node_id: int, user: dict[str, Any]) -> str:
    contact = admin_pb2.SharedContact(node_num=node_id)
    contact.user.CopyFrom(ParseDict(user, mesh_pb2.User(), ignore_unknown_fields=True))
    return f"{_URL}/v/#{_encode(contact.SerializeToString())}"


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/share",
        vol.Required("entry_id"): str,
        vol.Exclusive("channels", "what"): [int],
        vol.Exclusive("node_id", "what"): int,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_share(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    entry = hass.config_entries.async_get_entry(msg["entry_id"])
    interface = getattr(getattr(getattr(entry, "runtime_data", None), "client", None), "interface", None)
    url = None
    try:
        if interface is not None and "node_id" in msg:
            user = (interface.nodes().get(msg["node_id"]) or {}).get("user")
            url = contact_url(msg["node_id"], user) if user else None
        elif interface is not None:
            local = interface.connected_node_local_config()
            url = channels_url(
                interface.connected_node_channels() or [],
                local.lora if local is not None and local.HasField("lora") else None,
                msg.get("channels", []),
            )
        qr = segno.make(url, error="l").svg_data_uri(scale=4, border=4, dark="#000", light="#fff") if url else None
    except Exception as err:  # noqa: BLE001 - błąd nie może zerwać połączenia WS
        LOGGER.warning("Udostępnianie: nie udało się przygotować kodu (%s)", type(err).__name__)
        url = qr = None
    if url is None:
        connection.send_error(msg["id"], "unavailable", "Nie można przygotować kodu")
        return
    connection.send_result(msg["id"], {"url": url, "qr": qr})


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_share)

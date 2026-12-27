# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Kopie ustawień radia (nazwy, konfiguracja, moduły, kanały i klucze) w Home Assistancie.

Jak w aplikacji: trzy ostatnie kopie każdego radia. Przywracanie idzie jedną transakcją edycji,
żeby radio nie restartowało się po pierwszej sekcji. Treści kopii nie trafiają do logu.
"""

from __future__ import annotations

import base64
import time
from typing import TYPE_CHECKING, Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.helpers.storage import Store

from .aiomeshtastic.protobuf import admin_pb2, channel_pb2, config_pb2, localonly_pb2, module_config_pb2
from .const import LOGGER

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

_LOGGER = LOGGER.getChild("backup")
KEEP = 3


def _store(hass: HomeAssistant, entry_id: str) -> Store:
    return Store(hass, 1, f"meshtastic_device_backup_{entry_id}", private=True)


def _b64(message: Any) -> str:
    return base64.b64encode(message.SerializeToString()).decode()


async def save(hass: HomeAssistant, entry_id: str, interface: Any) -> dict[str, Any]:
    node = interface.connected_node()
    channels = interface.connected_node_channels()
    if node is None or channels is None:
        msg = "Radio nie jest gotowe"
        raise ValueError(msg)
    user = node.get("user") or {}
    item = {
        "ts": int(time.time()),
        "local": _b64(interface._connected_node_local_config),  # noqa: SLF001
        "module": _b64(interface._connected_node_module_config),  # noqa: SLF001
        "channels": [_b64(channel) for channel in channels],
        "owner": {key: user.get(key) for key in ("longName", "shortName", "isLicensed", "isUnmessagable")},
    }
    store = _store(hass, entry_id)
    data = await store.async_load() or {"nodes": {}}
    key = str(node.get("num"))
    data["nodes"][key] = [item, *data["nodes"].get(key, [])][:KEEP]
    await store.async_save(data)
    _LOGGER.info("Zapisano kopię ustawień radia")
    return item


async def latest(hass: HomeAssistant, entry_id: str, interface: Any) -> dict[str, Any] | None:
    node = interface.connected_node()
    if node is None:
        return None
    data = await _store(hass, entry_id).async_load() or {"nodes": {}}
    items = data["nodes"].get(str(node.get("num")), [])
    return items[0] if items else None


def _messages(item: dict[str, Any]) -> list[admin_pb2.AdminMessage]:
    out: list[admin_pb2.AdminMessage] = []
    owner = item.get("owner") or {}
    if owner.get("longName"):
        message = admin_pb2.AdminMessage()
        message.set_owner.long_name = owner["longName"]
        message.set_owner.short_name = owner.get("shortName") or ""
        message.set_owner.is_licensed = bool(owner.get("isLicensed"))
        if owner.get("isUnmessagable") is not None:
            message.set_owner.is_unmessagable = bool(owner["isUnmessagable"])
        out.append(message)
    for raw in item.get("channels", []):
        message = admin_pb2.AdminMessage()
        message.set_channel.CopyFrom(channel_pb2.Channel.FromString(base64.b64decode(raw)))
        out.append(message)
    for source, kind, attr, target in (
        (localonly_pb2.LocalConfig, config_pb2.Config, "set_config", "local"),
        (localonly_pb2.LocalModuleConfig, module_config_pb2.ModuleConfig, "set_module_config", "module"),
    ):
        saved = source.FromString(base64.b64decode(item[target]))
        for field, value in saved.ListFields():
            if field.name not in kind.DESCRIPTOR.fields_by_name:
                continue
            section = kind()
            getattr(section, field.name).CopyFrom(value)
            message = admin_pb2.AdminMessage()
            getattr(message, attr).CopyFrom(section)
            out.append(message)
    return out


async def restore(hass: HomeAssistant, entry_id: str, interface: Any, item: dict[str, Any] | None = None) -> None:
    item = item or await latest(hass, entry_id, interface)
    if item is None:
        msg = "Nie ma kopii tego radia"
        raise ValueError(msg)
    _LOGGER.info("Przywracam kopię ustawień radia")
    await interface._write_in_edit_transaction(None, *_messages(item))  # noqa: SLF001


@websocket_api.websocket_command(
    {
        vol.Required("type"): "meshtastic/device_backup",
        vol.Required("entry_id"): str,
        vol.Required("action"): vol.In(["info", "save", "restore"]),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_device_backup(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    from .websocket_api import _entry_by_id  # noqa: PLC0415 - unikamy cyklu importów

    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return
    interface = entry.runtime_data.client.interface
    try:
        if msg["action"] == "save":
            await save(hass, entry.entry_id, interface)
        elif msg["action"] == "restore":
            await restore(hass, entry.entry_id, interface)
        item = await latest(hass, entry.entry_id, interface)
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        _LOGGER.warning("Kopia ustawień radia: operacja nieudana (%s)", type(err).__name__)
        connection.send_error(msg["id"], "backup_failed", str(err))
        return
    connection.send_result(msg["id"], {"last": item["ts"] if item else None})

# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Archiwum i eksport wiadomości panelu — jak „Archiwum wiadomości” w aplikacji MT_SW.

Po włączeniu pliki z dzisiaj i wczoraj są uzupełniane w folderze
`mt_sw_archiwum` obok konfiguracji Home Assistanta (nie jest dostępny przez WWW).
W logach są tylko liczby plików.
"""

from __future__ import annotations

import csv
import io
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING, Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.util import dt as dt_util

from .const import LOGGER

if TYPE_CHECKING:
    from collections.abc import Callable

WS_PREFIX = "meshtastic"
FOLDER = "mt_sw_archiwum"
FORMATS = ("txt", "csv", "md")
INTERVALS = (5, 15, 30, 60)


def _when(message: dict[str, Any]) -> datetime:
    return dt_util.as_local(dt_util.utc_from_timestamp(message.get("ts", 0) / 1000))


def _node(num: Any) -> str:
    return f"!{num:08x}" if isinstance(num, int) else "?"


def _conversation(message: dict[str, Any]) -> str:
    if message.get("to_channel") is not None:
        return f"Kanał {message['to_channel']}"
    peer = message.get("to_node") if message.get("direction") == "out" else message.get("from")
    return f"Prywatna {_node(peer).lstrip('!')}"


def _sender(message: dict[str, Any]) -> str:
    if message.get("direction") == "out":
        return "Ja"
    return message.get("from_name") or _node(message.get("from"))


def _cell(value: str) -> str:
    """Tekst z radia nie może zostać formułą w arkuszu."""
    return f"'{value}" if value[:1] in ("=", "+", "-", "@", "\t", "\r") else value


def render(messages: list[dict[str, Any]], fmt: str) -> str:
    messages = sorted(messages, key=lambda item: item.get("ts", 0))
    if fmt == "csv":
        out = io.StringIO()
        writer = csv.writer(out)
        writer.writerow(["czas", "rozmowa", "nadawca", "numer", "tekst"])
        for message in messages:
            writer.writerow(
                [
                    _when(message).isoformat(timespec="seconds"),
                    _conversation(message),
                    _cell(_sender(message)),
                    message.get("id") or "",
                    _cell(message.get("text", "")),
                ]
            )
        return out.getvalue()
    lines: list[str] = []
    for conversation in dict.fromkeys(_conversation(message) for message in messages):
        lines.append(f"## {conversation}" if fmt == "md" else f"=== {conversation} ===")
        lines.append("")
        for message in messages:
            if _conversation(message) != conversation:
                continue
            stamp = _when(message).strftime("%Y-%m-%d %H:%M:%S")
            sender = _sender(message).replace("\n", " ")
            text = message.get("text", "").replace("\n", " ")
            lines.append(f"- **{stamp} {sender}:** {text}" if fmt == "md" else f"[{stamp}] {sender}: {text}")
        lines.append("")
    return "\n".join(lines)


def _write(folder: Path, files: dict[str, str]) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for name, content in files.items():
        path = folder / name
        if not path.exists() or path.read_text(encoding="utf-8") != content:
            path.write_text(content, encoding="utf-8", newline="")


class MessageArchive:
    def __init__(self, hass: HomeAssistant, store: Any, entry_id: str) -> None:
        self._hass = hass
        self._store = store
        self._entry_id = entry_id
        self.config: dict[str, Any] = {"enabled": False, "format": "txt", "interval": 15, "per_conversation": False}
        self.last_run: int | None = None
        self.last_files = 0
        self.last_failed = False
        self._unsub: Callable[[], None] | None = None

    def load(self, data: Any) -> None:
        if isinstance(data, dict):
            self.config.update({key: data[key] for key in self.config if key in data})

    def public(self) -> dict[str, Any]:
        return {
            **self.config,
            "folder": FOLDER,
            "last_run": self.last_run,
            "last_files": self.last_files,
            "last_failed": self.last_failed,
        }

    def async_start(self) -> None:
        self._unsub = async_track_time_interval(self._hass, self._tick, timedelta(minutes=1))

    def stop(self) -> None:
        if self._unsub is not None:
            self._unsub()
            self._unsub = None

    async def _tick(self, _now: Any = None) -> None:
        due = self.last_run is None or time.time() * 1000 - self.last_run >= self.config["interval"] * 60000
        if self.config["enabled"] and due:
            await self.async_write()

    async def async_write(self) -> None:
        today = dt_util.now().date()
        days: dict[str, list[dict[str, Any]]] = {}
        for message in self._store.messages():
            day = _when(message).date()
            if day < today - timedelta(days=1):
                continue
            name = day.isoformat()
            if self.config["per_conversation"]:
                name += f"_{_conversation(message).replace(' ', '_')}"
            days.setdefault(f"{name}.{self.config['format']}", []).append(message)
        files = {name: render(messages, self.config["format"]) for name, messages in days.items()}
        # osobny podfolder na każdą bramkę, żeby się nie nadpisywały
        folder = Path(self._hass.config.path(FOLDER, self._entry_id))
        try:
            await self._hass.async_add_executor_job(_write, folder, files)
            self.last_failed = False
        except OSError as err:
            LOGGER.warning("Archiwum wiadomości: zapis się nie udał (%s)", type(err).__name__)
            self.last_failed = True
        self.last_run = int(time.time() * 1000)
        self.last_files = len(files)
        LOGGER.debug("Archiwum wiadomości: %d plików", len(files))


def _store_for(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> Any:
    from .store import get_store  # noqa: PLC0415 - store importuje ten moduł

    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
    return store


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/archive",
        vol.Required("entry_id"): str,
        vol.Optional("enabled"): bool,
        vol.Optional("format"): vol.In(FORMATS),
        vol.Optional("interval"): vol.In(INTERVALS),
        vol.Optional("per_conversation"): bool,
        vol.Optional("now"): bool,
        vol.Optional("export"): vol.In(FORMATS),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_archive(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Odczyt i zmiana ustawień archiwum, zapis od razu albo eksport do pobrania."""
    if not (store := _store_for(connection, msg)):
        return
    archive = store.archive
    changes = {key: msg[key] for key in archive.config if key in msg}
    if changes:
        archive.config.update(changes)
        store.schedule_save()
    if msg.get("now"):
        await archive.async_write()
    result = archive.public()
    if "export" in msg:
        result["content"] = render(store.messages(), msg["export"])
    connection.send_result(msg["id"], result)


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_archive)

# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""„Wyślij później” i automatyczne ponawianie — zasady jak w aplikacji MT_SW.

Czekające wiadomości i przełącznik ponawiania są zapisywane razem z magazynem
panelu. W logach nie ma treści ani nazw.
"""

from __future__ import annotations

import asyncio
import time
from datetime import timedelta
from typing import TYPE_CHECKING, Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.event import async_track_time_interval

from .const import LOGGER
from .message_split import CHUNK_SEND_SPACING_SECONDS, COMPOSER_MAX_BYTES, split_for_mesh

if TYPE_CHECKING:
    from collections.abc import Callable

WS_PREFIX = "meshtastic"
CHECK_SECONDS = 20
WAITING_SECONDS = 7 * 24 * 3600
MAX_WAITING = 100
RETRY_AGE_MS = 24 * 3600 * 1000
ACK_TIMEOUT_MS = 5 * 60 * 1000
OUT_OF_RANGE_ERRORS = ("MAX_RETRANSMIT", "NO_ROUTE", "TIMEOUT")


class RetryBackoff:
    """Po błędzie czekamy na 2, potem 5, 10 i 15 pakietów z sieci; sukces zaczyna od nowa."""

    PACKETS_NEEDED = (2, 5, 10, 15)

    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self.step = 0
        self.waiting = False
        self.heard = 0

    def failed(self) -> None:
        if not self.waiting:
            self.waiting = True
            self.heard = 0

    def packet_heard(self) -> None:
        if self.waiting:
            self.heard += 1

    def is_due(self) -> bool:
        return self.waiting and self.heard >= self.PACKETS_NEEDED[self.step]

    def sent(self) -> None:
        self.step = min(self.step + 1, len(self.PACKETS_NEEDED) - 1)
        self.waiting = False
        self.heard = 0


class Outbox:
    def __init__(self, hass: HomeAssistant, store: Any, entry: Any) -> None:
        self._hass = hass
        self._store = store
        self._entry = entry
        self.waiting: list[dict[str, Any]] = []
        self.auto_retry = False
        self._backoff = RetryBackoff()
        self._in_flight: int | None = None
        self._attempts: dict[int, int] = {}
        self._busy = False
        self._unsub: Callable[[], None] | None = None

    def load(self, data: Any) -> None:
        data = data if isinstance(data, dict) else {}
        self.waiting = [item for item in data.get("waiting", []) if isinstance(item, dict)]
        self.auto_retry = bool(data.get("auto_retry"))

    def dump(self) -> dict[str, Any]:
        return {"waiting": self.waiting, "auto_retry": self.auto_retry}

    def public(self) -> dict[str, Any]:
        return {"waiting": self.waiting, "auto_retry": self.auto_retry}

    def async_start(self) -> None:
        self._unsub = async_track_time_interval(self._hass, self._tick, timedelta(seconds=CHECK_SECONDS))

    def stop(self) -> None:
        if self._unsub is not None:
            self._unsub()
            self._unsub = None

    def add(self, text: str, target: dict[str, int], send_at: int) -> None:
        item_id = max((item["id"] for item in self.waiting), default=0) + 1
        self.waiting.append(
            {"id": item_id, "text": text, "queued_at": int(time.time()), "send_at": send_at, "heard": False, **target}
        )
        LOGGER.debug("Wyślij później: zaplanowano (na godzinę: %s)", bool(send_at))

    def cancel(self, item_id: int) -> None:
        self.waiting = [item for item in self.waiting if item["id"] != item_id]

    def note_packet(self, packet: dict[str, Any], local_node: int | None) -> None:
        """Pakiet od kogoś odebrany przez radio (nie własny, nie z MQTT)."""
        sender = packet.get("from")
        if not sender or sender == local_node or packet.get("viaMqtt"):
            return
        self._backoff.packet_heard()
        for item in self.waiting:
            if item.get("node_id") == sender and not item.get("send_at"):
                item["heard"] = True

    def _is_due(self, item: dict[str, Any], now: int) -> bool:
        if item.get("send_at"):
            return now >= item["send_at"]
        presence = self._store.presence(item.get("node_id")) or {}
        return bool(item.get("heard")) and presence.get("state") != "offline"

    async def _tick(self, _now: Any = None) -> None:
        if self._busy:
            return
        self._busy = True
        try:
            await self._send_waiting()
            await self._retry_failed()
        finally:
            self._busy = False

    async def _send_waiting(self) -> None:
        now = int(time.time())
        for item in list(self.waiting):
            if now - max(item["queued_at"], item.get("send_at") or 0) > WAITING_SECONDS:
                self.cancel(item["id"])
                self._store.changed_outbox()
                continue
            if not self._is_due(item, now):
                continue
            LOGGER.debug("Wyślij później: nadeszła pora, wysyłam")
            target = {key: item[key] for key in ("node_id", "channel_index") if key in item}
            # przy błędzie radia zostaje w kolejce i spróbujemy za chwilę
            if await self._send(item["text"], target):
                self.cancel(item["id"])
                self._store.changed_outbox()

    async def _send(self, text: str, target: dict[str, int], reply_id: int | None = None, emoji: int | None = None) -> bool:
        client = getattr(getattr(self._entry, "runtime_data", None), "client", None)
        if client is None:
            return False
        kwargs = (
            {"destination_id": target["node_id"]} if "node_id" in target else {"channel_index": target["channel_index"]}
        )
        if len(text.encode("utf-8")) > COMPOSER_MAX_BYTES:
            return False
        try:
            for number, chunk in enumerate(split_for_mesh(text)):
                if number:
                    await asyncio.sleep(CHUNK_SEND_SPACING_SECONDS)
                if not await client.send_text(
                    chunk, **kwargs, want_ack=True, wait_ack=False, reply_id=reply_id, emoji=emoji
                ):
                    return False
        except Exception as err:  # noqa: BLE001 - błąd radia nie może zatrzymać kolejki
            LOGGER.warning("Nie udało się wysłać wiadomości z kolejki (%s)", type(err).__name__)
            return False
        return True

    def _failed_messages(self) -> list[dict[str, Any]]:
        now = int(time.time() * 1000)
        failed = []
        found = False
        for message in self._store.messages():
            if message.get("direction") != "out" or not message.get("id"):
                continue
            ack = message.get("ack")
            error = message.get("ack_error")
            timed_out = not ack and message.get("want_ack") and now - message.get("ts", now) >= ACK_TIMEOUT_MS
            if message["id"] == self._in_flight:
                found = True
                if ack in ("SENT", "ACK") and not error:
                    LOGGER.debug("Automatyczne ponawianie: doszło, zaczynamy od nowa")
                    self._backoff.reset()
                    self._in_flight = None
                elif error or timed_out:
                    self._in_flight = None
            if (error in OUT_OF_RANGE_ERRORS or timed_out) and now - message.get("ts", 0) < RETRY_AGE_MS:
                failed.append(message)
        if not found:
            self._in_flight = None
        return failed

    async def _retry_failed(self) -> None:
        if not self.auto_retry:
            return
        failed = self._failed_messages()
        # po jednej: nic więcej nie wychodzi, póki ostatnia nie ma wyniku
        if self._in_flight is not None:
            return
        if not failed:
            self._backoff.reset()
            return
        self._backoff.failed()
        if not self._backoff.is_due():
            return
        message = min(failed, key=lambda item: (self._attempts.get(item["id"], 0), item.get("ts", 0)))
        target = (
            {"channel_index": message["to_channel"]}
            if message.get("to_channel") is not None
            else {"node_id": message.get("to_node")}
        )
        LOGGER.debug("Automatyczne ponawianie: wysyłam jedną z %d nieudanych", len(failed))
        self._backoff.sent()
        attempts = self._attempts.get(message["id"], 0) + 1
        before = {item.get("id") for item in self._store.messages()}
        sent = await self._send(
            message["text"], target, message.get("reply_id") or None, message.get("emoji") or None
        )
        if not sent:
            self._attempts[message["id"]] = attempts
            return
        await asyncio.sleep(0)
        new = next(
            (
                item
                for item in reversed(self._store.messages())
                if item.get("direction") == "out" and item.get("text") == message["text"] and item.get("id") not in before
            ),
            None,
        )
        if new is not None:
            self._in_flight = new["id"]
            self._attempts[new["id"]] = attempts
            self._store.delete_message(message["id"], message.get("ts"))


# ── WebSocket ─────────────────────────────────────────────────────────


def _store_for(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> Any:
    from .store import get_store  # noqa: PLC0415 - store importuje ten moduł

    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
    return store


@websocket_api.websocket_command({vol.Required("type"): f"{WS_PREFIX}/outbox_get", vol.Required("entry_id"): str})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_get(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if store := _store_for(connection, msg):
        connection.send_result(msg["id"], store.outbox.public())


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/outbox_set",
        vol.Required("entry_id"): str,
        vol.Optional("auto_retry"): bool,
        vol.Optional("cancel"): int,
        vol.Optional("add"): {
            vol.Required("text"): vol.All(str, vol.Length(min=1, max=1400)),
            vol.Exclusive("channel_index", "target"): vol.All(int, vol.Range(min=0, max=7)),
            vol.Exclusive("node_id", "target"): int,
            # sekundy od 1970; 0 = „gdy będzie dostępny” (tylko rozmowa prywatna)
            vol.Required("send_at"): vol.All(int, vol.Range(min=0)),
        },
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if not (store := _store_for(connection, msg)):
        return
    outbox = store.outbox
    if add := msg.get("add"):
        target = {key: add[key] for key in ("channel_index", "node_id") if key in add}
        if not target or (not add["send_at"] and "node_id" not in target):
            connection.send_error(msg["id"], "invalid_target", "Zły adresat albo brak godziny")
            return
        if len(add["text"].encode("utf-8")) > COMPOSER_MAX_BYTES or len(outbox.waiting) >= MAX_WAITING:
            connection.send_error(msg["id"], "too_long", "Za długa wiadomość albo pełna kolejka")
            return
        outbox.add(add["text"], target, add["send_at"])
    if "cancel" in msg:
        outbox.cancel(msg["cancel"])
    if "auto_retry" in msg:
        outbox.auto_retry = msg["auto_retry"]
        LOGGER.debug("Automatyczne ponawianie: %s", "włączone" if outbox.auto_retry else "wyłączone")
    store.changed_outbox()
    connection.send_result(msg["id"], outbox.public())


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_get)
    websocket_api.async_register_command(hass, ws_set)

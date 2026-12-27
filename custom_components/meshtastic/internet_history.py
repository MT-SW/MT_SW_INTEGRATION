# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Uzupełnianie czatu o wiadomości z publicznych stron („Uzupełnij z sieci”) — jak w aplikacji MT_SW.

Nic nie wychodzi na zewnątrz samo: źródła dodaje użytkownik, a strony są czytane
dopiero po kliknięciu. Bufor MQTT działa tylko, gdy użytkownik go włączy
(osobne połączenie tylko do odbioru). W logach są same liczby i rodzaj źródła.
"""

from __future__ import annotations

import asyncio
import base64
import json
import time
from collections import deque
from datetime import datetime
from typing import TYPE_CHECKING, Any
from urllib.parse import quote
from zoneinfo import ZoneInfo

import aiohttp
import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .const import LOGGER
from .mqtt_sniffer import MqttSniffer
from .sniffer_decode import try_decrypt

if TYPE_CHECKING:
    from collections.abc import Callable

WS_PREFIX = "meshtastic"
BROADCAST = 0xFFFFFFFF
TYPES = ("meshview", "lorastats", "meshmap", "potatomesh", "mqtt")
TELLS_GATEWAYS = ("meshview", "lorastats", "mqtt")
FILL_HOURS = (1, 2, 3, 6, 12, 24, 48, 72, 168)
KEEP_HOURS = (1, 2, 3, 6, 12, 24)
FILL_DEFAULT = 6
GAP_MS = 2 * 3600 * 1000
SEEN_SAVE_MS = 5 * 60 * 1000
REUSE_SECONDS = 60
MAX_BODY = 25 * 1024 * 1024
MAX_HEARD = 500
MAX_BUFFER = 3000
MAX_SOURCES = 30
NAME_PROBES = 20
USER_AGENT = "MT_SW_INTEGRATION (+https://www.mt-sw.pl)"

_recent: dict[str, tuple[float, str]] = {}


def source_label(source: dict[str, str]) -> str:
    if source["type"] == "lorastats":
        return f"lorastats.pl ({source['address']})"
    if source["type"] == "mqtt":
        return f"MQTT ({source['address']} h)"
    return source["address"]


def _base(address: str) -> str:
    address = address.strip().rstrip("/")
    return address if "://" in address else f"https://{address}"


def _url(source: dict[str, str], since: int, channel: str | None) -> str:
    kind = source["type"]
    if kind == "lorastats":
        return f"https://lorastats.pl/API/{quote(source['address'])}/PacketsParsed/JSON"
    base = _base(source["address"])
    if kind == "meshview":
        return f"{base}/api/packets?portnum=1&limit=1000&since={since * 1000}"
    if kind == "meshmap":
        only = f"&channel_id={quote(channel)}" if channel else ""
        return f"{base}/api/v1/text-messages?order=desc&count=2000&to={BROADCAST}{only}"
    return f"{base}/api/messages?limit=1000&since={since // 1000}"


async def _read(hass: HomeAssistant, url: str) -> Any:
    """Odpowiedź strony jako JSON; przez minutę ta sama, żeby kliknięcia nie męczyły cudzego serwera."""
    now = time.monotonic()
    for key in [key for key, (at, _) in _recent.items() if now - at >= REUSE_SECONDS]:
        del _recent[key]
    if url in _recent:
        return json.loads(_recent[url][1])
    if not url.startswith(("https://", "http://")):
        return None
    async with async_get_clientsession(hass).get(
        url, headers={"User-Agent": USER_AGENT}, timeout=aiohttp.ClientTimeout(total=30)
    ) as response:
        if response.status >= 300:
            LOGGER.warning("Uzupełnij z sieci: strona odpowiedziała %s", response.status)
            return None
        body = bytearray()
        async for chunk in response.content.iter_chunked(65536):
            body += chunk
            if len(body) > MAX_BODY:
                LOGGER.warning("Uzupełnij z sieci: odpowiedź za duża, pomijam")
                return None
    text = body.decode("utf-8", errors="replace")
    result = json.loads(text)
    _recent[url] = (now, text)
    return result


def _int(value: Any, base: int = 10) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return int(str(value).removeprefix("!") if base == 16 else str(value), base)
    except ValueError:
        return None


def _iso_ms(value: str) -> int:
    """Czas ISO; lorastats.pl czasem nie podaje strefy — to wtedy czas polski."""
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=ZoneInfo("Europe/Warsaw"))
    return int(parsed.timestamp() * 1000)


def _message(kind: str, row: dict[str, Any]) -> dict[str, Any] | None:
    """Jedna wiadomość do wszystkich na kanale; prywatnych nigdy nie bierzemy."""
    if kind == "meshview":
        if _int(row.get("to_node_id")) != BROADCAST:
            return None
        packet_id = _int(row.get("packet_id", row.get("id")))
        sender = _int(row.get("from_node_id"))
        stamp = _int(row.get("import_time_us"))
        when = None if stamp is None else stamp // 1000
        channel, text = row.get("channel"), row.get("payload")
    elif kind == "lorastats":
        if _int(row.get("PortNum")) != 1 or row.get("ToNode") is not None:
            return None
        packet_id = _int(row.get("PacketId"), 16)
        sender = _int(row.get("FromNode"), 16)
        when = _iso_ms(str(row["Time"]))
        channel, text = row.get("Channel"), row.get("Payload")
    elif kind == "meshmap":
        if _int(row.get("to")) != BROADCAST:
            return None
        packet_id = _int(row.get("packet_id"))
        sender = _int(row.get("from"))
        when = _iso_ms(str(row["created_at"]))
        channel, text = row.get("channel_id"), row.get("text")
    else:
        # ta strona zapisuje też inny rodzaj sieci mesh
        if row.get("protocol") != "meshtastic" or row.get("to_id") != "^all":
            return None
        packet_id = _int(row.get("id"))
        sender = _int(row.get("from_id"), 16)
        stamp = _int(row.get("rx_time"))
        when = None if stamp is None else stamp * 1000
        channel, text = row.get("channel_name"), row.get("text")
    if not packet_id or sender is None or when is None or not str(text or "").strip():
        return None
    return {
        "id": packet_id & 0xFFFFFFFF,
        "from": sender & 0xFFFFFFFF,
        "ts": when,
        "channel": str(channel or ""),
        "text": str(text),
    }


async def async_fetch(
    hass: HomeAssistant, history: History, source: dict[str, str], since: int, channel: str | None = None
) -> list[dict[str, Any]]:
    """Wiadomości ze źródła od `since` (ms); pusta lista, gdy strony nie da się przeczytać."""
    kind = source["type"]
    if kind == "mqtt":
        return [
            {key: row[key] for key in ("id", "from", "ts", "channel", "text")}
            for row in history.buffer
            if row["ts"] >= since and channel in (None, row["channel"])
        ]
    try:
        root = await _read(hass, _url(source, since, channel))
        if kind in ("meshview", "meshmap"):
            root = (root or {}).get("packets" if kind == "meshview" else "text_messages")
        rows = root if isinstance(root, list) else []
        messages = []
        for row in rows:
            try:
                message = _message(kind, row) if isinstance(row, dict) else None
            except (KeyError, ValueError, TypeError):
                continue
            if message and message["ts"] >= since and channel in (None, message["channel"]):
                messages.append(message)
    except (aiohttp.ClientError, TimeoutError, ValueError, AttributeError) as err:
        LOGGER.warning("Uzupełnij z sieci (%s): nie przeczytano (%s)", kind, type(err).__name__)
        return []
    LOGGER.debug("Uzupełnij z sieci (%s): %d wiadomości", kind, len(messages))
    return messages


async def async_heard_by(
    hass: HomeAssistant, history: History, source: dict[str, str], packet_id: int
) -> list[int]:
    """Numery bramek, które odebrały pakiet (mówią to tylko MeshView, lorastats.pl i bufor MQTT)."""
    kind = source["type"]
    if kind == "mqtt":
        return next((list(row["gateways"]) for row in history.buffer if row["id"] == packet_id), [])
    if kind == "meshview":
        url = f"{_base(source['address'])}/api/packets_seen/{packet_id}"
    elif kind == "lorastats":
        url = f"https://lorastats.pl/API/{quote(source['address'])}/PacketReports/JSON?packet={packet_id:08x}"
    else:
        return []
    try:
        root = await _read(hass, url)
        meshview = kind == "meshview"
        rows = (root or {}).get("seen") if meshview else root
        numbers = [
            _int(row.get("node_id" if meshview else "Gateway"), 10 if meshview else 16)
            for row in rows or []
            if isinstance(row, dict)
        ]
    except (aiohttp.ClientError, TimeoutError, ValueError, AttributeError, TypeError) as err:
        LOGGER.warning("Sprawdź w sieci (%s): nie przeczytano (%s)", kind, type(err).__name__)
        return []
    return list(dict.fromkeys(number for number in numbers if number is not None))


class History:
    """Ustawienia i pamięć „Uzupełnij z sieci” jednego wpisu (zapisywane razem z magazynem panelu)."""

    def __init__(self, hass: HomeAssistant, get_client: Callable[[], Any], keys: Callable[[], list]) -> None:
        self._get_client = get_client
        self._keys = keys
        self.sources: list[dict[str, str]] = []
        self.fill_hours = FILL_DEFAULT
        self.heard: dict[str, list[int]] = {}
        self.gap_since: int | None = None
        self.last_seen: int | None = None
        # tylko w pamięci: bufor MQTT i wynik ostatniego pobrania (do wyboru kanału)
        self.buffer: deque[dict[str, Any]] = deque(maxlen=MAX_BUFFER)
        self.groups: list[tuple[dict[str, str], str, list[dict[str, Any]]]] = []
        self.since = 0
        self._mqtt = MqttSniffer(hass, get_client, identifier="ha-meshtastic-history", topics=self._topics)

    def load(self, data: Any) -> None:
        data = data if isinstance(data, dict) else {}
        self.sources = [s for s in data.get("sources", []) if isinstance(s, dict) and s.get("type") in TYPES]
        self.fill_hours = data.get("fill_hours") if data.get("fill_hours") in FILL_HOURS else FILL_DEFAULT
        self.heard = data.get("heard") or {}
        self.gap_since = data.get("gap_since")
        self.last_seen = data.get("last_seen")

    def dump(self) -> dict[str, Any]:
        return {
            "sources": self.sources,
            "fill_hours": self.fill_hours,
            "heard": self.heard,
            "gap_since": self.gap_since,
            "last_seen": self.last_seen,
        }

    def public(self) -> dict[str, Any]:
        return {
            "sources": [{**source, "label": source_label(source)} for source in self.sources],
            "fill_hours": self.fill_hours,
            "gap_since": self.gap_since,
            "heard": self.heard,
        }

    def note_connected(self, now: int) -> bool:
        """Wywoływane przy każdym pakiecie radia; True, gdy warto zapisać."""
        last = self.last_seen
        if last is not None and now - last < SEEN_SAVE_MS:
            return False
        self.last_seen = now
        if last is not None and now - last >= GAP_MS:
            LOGGER.debug("Uzupełnij z sieci: radio wróciło po %d min", (now - last) // 60000)
            self.gap_since = last
        return True

    def set_sources(self, sources: list[dict[str, str]]) -> None:
        unique: dict[tuple[str, str], dict[str, str]] = {}
        for source in sources:
            address = source["address"].strip()
            if not address:
                continue
            # bufor MQTT jest jeden: liczy się ostatnio wybrany czas
            key = (source["type"], "" if source["type"] == "mqtt" else address)
            unique[key] = {"type": source["type"], "address": address}
        self.sources = list(unique.values())[:MAX_SOURCES]
        if self._mqtt_hours() is None:
            self.buffer.clear()

    def remember_heard(self, packet_id: int, gateways: list[int]) -> None:
        # zapisujemy każde sprawdzenie, także bez wyniku — żeby było widać po ponownym otwarciu
        key = str(packet_id)
        self.heard[key] = list(dict.fromkeys([*self.heard.pop(key, []), *gateways]))
        while len(self.heard) > MAX_HEARD:
            del self.heard[next(iter(self.heard))]

    # ── bufor MQTT ────────────────────────────────────────────────────

    def _mqtt_hours(self) -> int | None:
        for source in self.sources:
            if source["type"] == "mqtt" and source["address"].isdigit() and int(source["address"]) in KEEP_HOURS:
                return int(source["address"])
        return None

    async def async_apply_mqtt(self) -> None:
        if self._mqtt_hours() is None:
            await self._mqtt.stop()
        else:
            self._mqtt.start(self._keep)

    async def async_stop(self) -> None:
        await self._mqtt.stop()

    def _own_keys(self) -> list:
        return [key for key in self._keys() if key.get("source") == "gateway"]

    def _topics(self, root: str) -> list[str]:
        if "#" in root or "+" in root:
            return []
        names = dict.fromkeys(key["name"] for key in self._own_keys())
        return [f"{root}/2/e/{name}/+" for name in names if not set(name) & set("#+/")]

    @callback
    def _keep(self, packet: dict[str, Any]) -> None:
        """Tylko tekst do wszystkich na kanale, który ma też bramka; reszta przepada."""
        hours = self._mqtt_hours()
        if hours is None or packet.get("to") != BROADCAST:
            return
        name = packet.get("mqtt_channel_name")
        keys = [key for key in self._own_keys() if key["name"] == name]
        if not keys:
            return
        try:
            decoded = packet.get("decoded")
            if decoded:
                if decoded.get("portnum") != "TEXT_MESSAGE_APP" or decoded.get("emoji"):
                    return
                payload = base64.b64decode(decoded.get("payload", ""))
            else:
                data, _ = try_decrypt(
                    base64.b64decode(packet.get("encrypted", "")),
                    packet.get("id"),
                    packet.get("from"),
                    None,
                    keys,
                    name_hint=name,
                )
                if data is None or data.portnum != 1 or data.emoji:
                    return
                payload = bytes(data.payload)
            gateway = _int(packet.get("mqtt_gateway_id"), 16)
        except (ValueError, TypeError):
            return
        now = int(time.time() * 1000)
        while self.buffer and self.buffer[0]["ts"] < now - hours * 3600 * 1000:
            self.buffer.popleft()
        for row in self.buffer:
            if row["id"] == packet.get("id") and row["from"] == packet.get("from"):
                if gateway is not None and gateway not in row["gateways"]:
                    row["gateways"].append(gateway)
                return
        self.buffer.append(
            {
                "id": packet.get("id"),
                "from": packet.get("from"),
                "ts": now,
                "channel": name,
                "text": payload.decode("utf-8", errors="replace"),
                "gateways": [] if gateway is None else [gateway],
            }
        )


# ── WebSocket ─────────────────────────────────────────────────────────


def _store(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> Any:
    from .store import get_store  # noqa: PLC0415 - store importuje ten moduł

    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
    return store


@websocket_api.websocket_command({vol.Required("type"): f"{WS_PREFIX}/history_get", vol.Required("entry_id"): str})
@websocket_api.async_response
async def ws_get(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if store := _store(connection, msg):
        connection.send_result(msg["id"], store.history.public())


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/history_set",
        vol.Required("entry_id"): str,
        vol.Optional("sources"): [
            {vol.Required("type"): vol.In(TYPES), vol.Required("address"): vol.All(str, vol.Length(min=1, max=200))}
        ],
        vol.Optional("fill_hours"): vol.In(FILL_HOURS),
        vol.Optional("dismiss_gap"): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if not (store := _store(connection, msg)):
        return
    history = store.history
    if "sources" in msg:
        history.set_sources(msg["sources"])
        await history.async_apply_mqtt()
        LOGGER.debug("Uzupełnij z sieci: zapisano %d źródeł", len(history.sources))
    if "fill_hours" in msg:
        history.fill_hours = msg["fill_hours"]
    if msg.get("dismiss_gap"):
        history.gap_since = None
    store.schedule_save()
    connection.send_result(msg["id"], history.public())


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/history_fetch",
        vol.Required("entry_id"): str,
        vol.Required("hours"): vol.In(FILL_HOURS),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_fetch(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Przeczytaj wszystkie źródła i oddaj listę kanałów do wyboru."""
    if not (store := _store(connection, msg)):
        return
    history = store.history
    history.since = int(time.time() * 1000) - msg["hours"] * 3600 * 1000
    sources = list(history.sources)
    found = await asyncio.gather(*(async_fetch(hass, history, source, history.since) for source in sources))

    # lorastats.pl czasem numeruje kanały: nazwę daje ten sam pakiet z innej strony albo z naszej rozmowy
    by_packet = {
        row["id"]: row["channel"]
        for source, rows in zip(sources, found, strict=True)
        if source["type"] != "lorastats"
        for row in rows
    }
    mine = {m.get("id"): m.get("to_channel") for m in store.messages() if m.get("to_channel") is not None}

    groups: list[dict[str, Any]] = []
    history.groups = []
    for source, rows in zip(sources, found, strict=True):
        channels: dict[str, list[dict[str, Any]]] = {}
        for row in rows:
            channels.setdefault(row["channel"], []).append(row)
        for channel, messages in channels.items():
            messages.sort(key=lambda row: row["ts"])
            name, index = channel, None
            if source["type"] == "lorastats":
                newest = messages[-NAME_PROBES:][::-1]
                name = next((by_packet[row["id"]] for row in newest if row["id"] in by_packet), channel)
                index = next((mine[row["id"]] for row in newest if row["id"] in mine), None)
            groups.append(
                {
                    "group": len(history.groups),
                    "source": source_label(source),
                    "name": name,
                    "channel_index": index,
                    "count": len({row["id"] for row in messages}),
                    "preview": messages[-1]["text"][:200],
                }
            )
            history.groups.append((source, channel, messages))
    connection.send_result(msg["id"], {"groups": groups})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/history_add",
        vol.Required("entry_id"): str,
        vol.Required("group"): vol.All(int, vol.Range(min=0)),
        vol.Required("channel_index"): vol.All(int, vol.Range(min=0, max=7)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_add(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    if not (store := _store(connection, msg)):
        return
    history = store.history
    if msg["group"] >= len(history.groups):
        connection.send_error(msg["id"], "not_found", "Pobierz wiadomości jeszcze raz")
        return
    source, channel, messages = history.groups[msg["group"]]
    # MeshMap daje najnowsze ze wszystkich kanałów; zapytana o jeden sięga dużo dalej
    if source["type"] == "meshmap":
        messages = await async_fetch(hass, history, source, history.since, channel) or messages
    added = store.add_history(messages, msg["channel_index"])
    history.gap_since = None
    store.schedule_save()
    LOGGER.debug("Uzupełnij z sieci: %d przeczytanych, %d dodanych", len(messages), added)
    connection.send_result(msg["id"], {"added": added})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/history_heard",
        vol.Required("entry_id"): str,
        vol.Required("packet_id"): vol.All(int, vol.Range(min=1, max=0xFFFFFFFF)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_heard(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """„Sprawdź w sieci”: które bramki odebrały wiadomość."""
    if not (store := _store(connection, msg)):
        return
    history = store.history
    found = await asyncio.gather(
        *(
            async_heard_by(hass, history, source, msg["packet_id"])
            for source in history.sources
            if source["type"] in TELLS_GATEWAYS
        )
    )
    gateways = list(dict.fromkeys(number for numbers in found for number in numbers))
    history.remember_heard(msg["packet_id"], gateways)
    store.schedule_save()
    LOGGER.debug("Sprawdź w sieci: %d bramek", len(gateways))
    connection.send_result(msg["id"], {"gateways": history.heard.get(str(msg["packet_id"]), [])})


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    for handler in (ws_get, ws_set, ws_fetch, ws_add, ws_heard):
        websocket_api.async_register_command(hass, handler)

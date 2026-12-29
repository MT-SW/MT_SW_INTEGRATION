# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""SOS w panelu — format i zasady jak w aplikacji MT_SW, więc alarm działa w obie strony.

Nic nie wysyła się samo: wysyłanie zaczyna wyłącznie użytkownik w panelu, a jego
stan i trwający alarm żyją tylko w pamięci, więc po restarcie HA nic nie rusza.
W logach nie ma nazw, treści ani pozycji.
"""

from __future__ import annotations

import asyncio
import time
from typing import TYPE_CHECKING, Any

import voluptuous as vol
from homeassistant.components import persistent_notification, websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.util import dt as dt_util

from .aiomeshtastic.packet import heard_time
from .const import DOMAIN, LOGGER
from .message_split import CHUNK_SEND_SPACING_SECONDS, split_for_mesh

if TYPE_CHECKING:
    from collections.abc import Iterable

WS_PREFIX = "meshtastic"
EVENT_MESHTASTIC_SOS = f"{DOMAIN}_sos"

# Niewidoczne znaczniki z aplikacji (Sos.kt): tylko wiadomość z nimi to SOS albo odpowiedź na SOS.
_START, _END, _ZERO, _ONE = "\u2063", "\u2064", "\u200b", "\u200c"
_SEARCH_LENGTH = 24


def _tag(bits: str) -> str:
    return _START + "".join(_ONE if bit == "1" else _ZERO for bit in bits) + _END


SOS_TAG = _tag("10110010")
ANSWER_TAGS = {"seen": _tag("01001101"), "coming": _tag("01001110"), "calling_help": _tag("01001011")}

TEXTS = {
    "pl": {
        "default": "SOS! Potrzebuję pomocy.",
        "seen": "SOS odebrany, reaguję.",
        "coming": "Jadę do Ciebie.",
        "calling_help": "Wzywam pomoc.",
    },
    "en": {
        "default": "SOS! I need help.",
        "seen": "SOS seen, I am reacting.",
        "coming": "I am coming to you.",
        "calling_help": "I am calling for help.",
    },
}

MAX_AGE_SECONDS = 15 * 60
DELIVERY_WAIT_SECONDS = 90
POLL_SECONDS = 2
MAX_HISTORY = 50
MAX_SEEN = 200
DAY_MS = 24 * 60 * 60 * 1000
# sygnał alarmu, od najcichszego do najgłośniejszego (SosAlarmStyle w aplikacji)
STYLES = ("silent", "bell", "siren")
# karty panelu, na których może być przycisk SOS na górnym pasku
BAR_TABS = ["radio", "messages", "nodes", "health", "map", "settings"]
ANSWER_NOTICES = {
    "pl": {
        "seen": "widział Twoje SOS",
        "coming": "jedzie do Ciebie",
        "calling_help": "wzywa pomoc",
    },
    "en": {
        "seen": "has seen your SOS",
        "coming": "is coming to you",
        "calling_help": "is calling for help",
    },
}

DEFAULT_CONFIG: dict[str, Any] = {
    "channels": [0],
    "nodes": [],
    "message": "",
    "include_position": True,
    "repeat_minutes": 0,
    "repeat_count": 3,  # 0 = bez limitu
    "stop_when_delivered": True,
    "stop_on_answer": True,
    "hold_seconds": 2,
    "receive_alarm": True,
    "sound": True,
    "confirm_to_sender": True,
    "only_chosen": False,
    "alarm_nodes": [],
    "target_messages": {},  # własna treść dla celu: „c0” = kanał, „n123” = węzeł
    "notify_on_answer": True,
    "repeat_gate": False,
    "repeat_gate_minutes": 10,
    "quiet_enabled": False,
    "quiet_from": 22 * 60,
    "quiet_to": 7 * 60,
    "quiet_exceptions": [],
    "alarm_styles": {},  # numer węzła (tekst) -> sygnał
    "keep_days": 0,  # 0 = historii nie usuwamy
    "bar_tabs": BAR_TABS,
}

_NODE_LIST = vol.All([int], vol.Length(max=20))
CONFIG_SCHEMA = vol.Schema(
    {
        vol.Optional("channels"): [vol.All(int, vol.Range(min=0, max=7))],
        vol.Optional("nodes"): _NODE_LIST,
        vol.Optional("message"): vol.All(str, vol.Length(max=150)),
        vol.Optional("include_position"): bool,
        vol.Optional("repeat_minutes"): vol.All(int, vol.Range(min=0, max=1440)),
        vol.Optional("repeat_count"): vol.All(int, vol.Range(min=0, max=100)),
        vol.Optional("stop_when_delivered"): bool,
        vol.Optional("stop_on_answer"): bool,
        vol.Optional("hold_seconds"): vol.All(int, vol.Range(min=0, max=10)),
        vol.Optional("receive_alarm"): bool,
        vol.Optional("sound"): bool,
        vol.Optional("confirm_to_sender"): bool,
        vol.Optional("only_chosen"): bool,
        vol.Optional("alarm_nodes"): _NODE_LIST,
        vol.Optional("target_messages"): vol.All(
            {vol.Match(r"^(c[0-7]|n\d{1,10})$"): vol.All(str, vol.Length(max=150))}, vol.Length(max=40)
        ),
        vol.Optional("notify_on_answer"): bool,
        vol.Optional("repeat_gate"): bool,
        vol.Optional("repeat_gate_minutes"): vol.All(int, vol.Range(min=1, max=60)),
        vol.Optional("quiet_enabled"): bool,
        vol.Optional("quiet_from"): vol.All(int, vol.Range(min=0, max=1439)),
        vol.Optional("quiet_to"): vol.All(int, vol.Range(min=0, max=1439)),
        vol.Optional("quiet_exceptions"): _NODE_LIST,
        vol.Optional("alarm_styles"): vol.All({vol.Match(r"^\d{1,10}$"): vol.In(STYLES)}, vol.Length(max=20)),
        vol.Optional("keep_days"): vol.All(int, vol.Range(min=0, max=365)),
        vol.Optional("bar_tabs"): [vol.In(BAR_TABS)],
    }
)

_IDLE_STATE: dict[str, Any] = {
    "running": False,
    "attempt": 0,
    "total": 0,
    "delivered": False,
    "answered": False,
    "refused": False,
    "with_position": False,
}


def is_sos(text: str) -> bool:
    return SOS_TAG in text[:_SEARCH_LENGTH]


def parse_answer(text: str) -> str | None:
    head = text[:_SEARCH_LENGTH]
    return next((name for name, tag in ANSWER_TAGS.items() if tag in head), None)


def clean(text: str) -> str:
    for tag in (SOS_TAG, *ANSWER_TAGS.values()):
        text = text.replace(tag, "")
    return text.replace("\x07", "").strip()


def build_text(message: str, position: tuple[float, float] | None) -> str:
    body = message
    if position is not None:
        lat, lon = (round(value, 5) for value in position)
        body = f"{message} {lat},{lon} https://maps.google.com/?q={lat},{lon}"
    # dzwonek + ukryty znacznik + treść + znak BEL, dokładnie jak aplikacja
    return f"\U0001f514 {SOS_TAG}{body} \x07"


def in_quiet_hours(config: dict[str, Any], minute: int) -> bool:
    start, end = config["quiet_from"], config["quiet_to"]
    if not config["quiet_enabled"] or start == end:
        return False
    if start < end:
        return start <= minute < end
    return minute >= start or minute < end


class Sos:
    def __init__(self, hass: HomeAssistant, store: Any, entry: Any) -> None:
        self._hass = hass
        self._store = store
        self._entry = entry
        self.config: dict[str, Any] = dict(DEFAULT_CONFIG)
        self.history: list[dict[str, Any]] = []
        self.answers: list[dict[str, Any]] = []
        self._seen: list[str] = []
        # tylko w pamięci — po restarcie nie ma ani wysyłania, ani alarmu
        self.state: dict[str, Any] = dict(_IDLE_STATE)
        self.alert: dict[str, Any] | None = None
        self._task: asyncio.Task | None = None
        # kiedy przyszło ostatnie SOS od węzła („alarm dopiero po drugim”), tylko w pamięci
        self._last_sos: dict[int, float] = {}

    # ── zapis ─────────────────────────────────────────────────────────

    def load(self, data: Any) -> None:
        data = data if isinstance(data, dict) else {}
        saved = data.get("config")
        if isinstance(saved, dict):
            self.config = {**DEFAULT_CONFIG, **{k: v for k, v in saved.items() if k in DEFAULT_CONFIG}}
        self.history = [item for item in data.get("history", []) if isinstance(item, dict)]
        self.answers = [item for item in data.get("answers", []) if isinstance(item, dict)]
        self._seen = [item for item in data.get("seen", []) if isinstance(item, str)]

    def dump(self) -> dict[str, Any]:
        return {"config": self.config, "history": self.history, "answers": self.answers, "seen": self._seen}

    def prune_history(self) -> None:
        days = self.config["keep_days"]
        if days > 0:
            cutoff = time.time() * 1000 - days * DAY_MS
            self.history = [item for item in self.history if item.get("ts", 0) >= cutoff]

    def public(self) -> dict[str, Any]:
        self.prune_history()
        return {
            "config": self.config,
            "state": self.state,
            "alert": self.alert,
            "history": self.history,
            "answers": self.answers,
        }

    def _changed(self, *, save: bool = True) -> None:
        if save:
            self._store.schedule_save()
        self._store.notify_sos(self.public())

    def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            self._task = None

    # ── wysyłanie ─────────────────────────────────────────────────────

    def _language(self) -> str:
        return "pl" if str(self._hass.config.language).startswith("pl") else "en"

    def _text(self, key: str) -> str:
        return TEXTS[self._language()][key]

    def _text_for(self, config: dict[str, Any], target: dict[str, int]) -> str:
        """Treść dla jednego adresata: jego własna, ogólna albo domyślna."""
        key = f"n{target['destination_id']}" if "destination_id" in target else f"c{target['channel_index']}"
        own = config["target_messages"].get(key, "").strip()
        return own or config["message"].strip() or self._text("default")

    def _client(self) -> Any:
        return getattr(getattr(self._entry, "runtime_data", None), "client", None)

    def _position(self) -> tuple[float, float] | None:
        """Pozycja radia podłączonego do HA (nie telefonu osoby, która klika)."""
        client = self._client()
        if client is None:
            return None
        try:
            position, _source = client.get_gateway_position(self._store.gateway_position)
        except Exception as err:  # noqa: BLE001 - brak pozycji nie może zatrzymać SOS
            LOGGER.warning("SOS: nie udało się odczytać pozycji (%s)", type(err).__name__)
            return None
        if not position:
            return None
        return position["latitude"], position["longitude"]

    async def _send(self, text: str, target: dict[str, int]) -> set[int] | None:
        """Wyślij; zwraca numery wiadomości do śledzenia albo None, gdy się nie udało."""
        client = self._client()
        if client is None:
            return None
        ids: set[int] = set()
        try:
            for number, chunk in enumerate(split_for_mesh(text)):
                if number:
                    await asyncio.sleep(CHUNK_SEND_SPACING_SECONDS)
                before = {item.get("id") for item in self._store.messages()}
                if not await client.send_text(chunk, **target, want_ack=True, wait_ack=False):
                    return None
                await asyncio.sleep(0)
                ids.update(
                    item["id"]
                    for item in self._store.messages()
                    if item.get("direction") == "out" and item.get("text") == chunk and item.get("id") not in before
                )
        except Exception as err:  # noqa: BLE001 - błąd jednego adresata nie może zatrzymać pozostałych
            LOGGER.warning("SOS: nie udało się wysłać (%s)", type(err).__name__)
            return None
        return ids

    def start(self) -> bool:
        if self._task is not None and not self._task.done():
            return False
        if not self.config["channels"] and not self.config["nodes"]:
            self.state = {**_IDLE_STATE, "refused": True}
            self._changed(save=False)
            return False
        config = dict(self.config)
        self.answers = []
        repeating = config["repeat_minutes"] > 0
        total = config["repeat_count"] if repeating else 1
        self.state = {**_IDLE_STATE, "running": True, "total": total}
        LOGGER.warning(
            "SOS: start wysyłania (kanały=%d, węzły=%d, powtarzanie co %d min)",
            len(config["channels"]),
            len(config["nodes"]),
            config["repeat_minutes"],
        )
        self._changed()
        self._task = self._hass.async_create_background_task(self._run(config, total), "meshtastic_sos")
        return True

    def cancel(self) -> None:
        if self._task is None or self._task.done():
            return
        LOGGER.warning("SOS: przerwane przez użytkownika")
        self.stop()
        self.state = {**self.state, "running": False}
        self._changed(save=False)

    def _answered(self) -> bool:
        return self.config["stop_on_answer"] and bool(self.answers)

    def _targets(self, config: dict[str, Any]) -> list[dict[str, int]]:
        answered = {item["node"] for item in self.answers}
        return [{"channel_index": index} for index in config["channels"]] + [
            {"destination_id": node} for node in config["nodes"] if node not in answered
        ]

    def _confirmed(self, sent: Iterable[tuple[int, bool]]) -> tuple[bool, bool]:
        """(wszystkie potwierdzone, nic więcej się już nie wydarzy)."""
        messages = {m.get("id"): m for m in self._store.messages() if m.get("direction") == "out"}
        all_ok, finished = True, True
        for message_id, direct in sent:
            message = messages.get(message_id) or {}
            failed = bool(message.get("ack_error"))
            ok = not failed and message.get("ack") in (("ACK",) if direct else ("ACK", "SENT"))
            all_ok = all_ok and ok
            finished = finished and (ok or failed)
        return all_ok, finished

    async def _run(self, config: dict[str, Any], total: int) -> None:
        delivered = answered = False
        attempt = 0
        try:
            while total == 0 or attempt < total:
                attempt += 1
                position = self._position() if config["include_position"] else None
                self.state = {**self.state, "attempt": attempt, "with_position": position is not None}
                self._changed(save=False)
                targets = self._targets(config)
                if not targets:
                    answered = True
                    break
                sent: list[tuple[int, bool]] = []
                queued = 0
                for target in targets:
                    ids = await self._send(build_text(self._text_for(config, target), position), target)
                    if ids is None:
                        continue
                    queued += 1
                    sent += [(message_id, "destination_id" in target) for message_id in ids]
                LOGGER.debug("SOS: próba %d, przyjęte przez radio %d z %d", attempt, queued, len(targets))
                if not queued:
                    self.state = {**self.state, "refused": True}
                    break
                waited = 0
                while sent and waited < DELIVERY_WAIT_SECONDS:
                    all_ok, finished = self._confirmed(sent)
                    delivered = delivered or all_ok
                    if finished or self._answered():
                        break
                    await asyncio.sleep(POLL_SECONDS)
                    waited += POLL_SECONDS
                if delivered and config["stop_when_delivered"]:
                    break
                if total == 0 or attempt < total:
                    pause = config["repeat_minutes"] * 60
                    while pause > 0 and not self._answered():
                        await asyncio.sleep(min(POLL_SECONDS, pause))
                        pause -= POLL_SECONDS
                if self._answered():
                    answered = True
                    break
        except Exception as err:  # noqa: BLE001
            LOGGER.error("SOS: wysyłanie przerwane błędem (%s)", type(err).__name__)
            self.state = {**self.state, "refused": True}
        LOGGER.debug("SOS: koniec (dostarczone=%s, ktoś odpowiedział=%s)", delivered, answered)
        self.state = {**self.state, "running": False, "delivered": delivered or answered, "answered": answered}
        self._changed(save=False)

    # ── odbiór ────────────────────────────────────────────────────────

    def _is_own_node(self, node: int) -> bool:
        for entry in self._hass.config_entries.async_entries(DOMAIN):
            client = getattr(getattr(entry, "runtime_data", None), "client", None)
            if client is not None and client.get_own_node().get("num") == node:
                return True
        return False

    @callback
    def note_message(self, message: dict[str, Any], rx_time: int | None) -> None:
        """Wiadomość odebrana na żywo przez radio (zdarzenie integracji)."""
        text = message.get("text") or ""
        sender = message.get("from")
        answer = parse_answer(text)
        if not sender or (answer is None and not is_sos(text)) or self._is_own_node(sender):
            return
        # po ponownym połączeniu radio potrafi oddać zaległe pakiety — tych nie alarmujemy
        if time.time() - heard_time(rx_time) > MAX_AGE_SECONDS:
            LOGGER.debug("SOS: pominięta zaległa wiadomość")
            return
        key = f"{sender}:{message.get('id')}"
        if key in self._seen:
            return
        self._seen = [*self._seen, key][-MAX_SEEN:]

        name = message.get("from_name") or f"!{sender:08x}"
        event: dict[str, Any] = {
            "config_entry_id": self._entry.entry_id,
            "from": sender,
            "from_name": name,
            "text": clean(text),
        }
        now = int(time.time() * 1000)
        if answer is not None:
            # odpowiedzi aplikacja wysyła tylko prywatnie
            if message.get("to_node") is None:
                return
            self.answers = [{"ts": now, "node": sender, "name": name, "answer": answer}, *self.answers][:MAX_HISTORY]
            LOGGER.info("SOS: przyszła odpowiedź na nasze SOS")
            if self.config["notify_on_answer"]:
                persistent_notification.async_create(
                    self._hass,
                    f"{name} {ANSWER_NOTICES[self._language()][answer]}",
                    title="SOS",
                    notification_id=f"{DOMAIN}_sos_answer_{sender}",
                )
            self._hass.bus.async_fire(EVENT_MESHTASTIC_SOS, {**event, "kind": "answer", "answer": answer})
            self._changed()
            return

        chosen = not self.config["only_chosen"] or sender in self.config["alarm_nodes"]
        moment = dt_util.now()
        quiet = sender not in self.config["quiet_exceptions"] and in_quiet_hours(
            self.config, moment.hour * 60 + moment.minute
        )
        # notujemy każde SOS, także wyciszone, więc następne od tego węzła liczy się jako drugie
        last = self._last_sos.get(sender)
        self._last_sos[sender] = time.monotonic()
        waits = self.config["repeat_gate"] and (
            last is None or time.monotonic() - last > self.config["repeat_gate_minutes"] * 60
        )
        alarm = self.config["receive_alarm"] and chosen and not quiet and not waits
        position = self._sender_position(sender)
        record = {"ts": now, "node": sender, "name": name, "text": clean(text), "alarm": alarm, **position}
        self.history = [record, *self.history][:MAX_HISTORY]
        self.prune_history()
        if alarm:
            style = "siren"
            if sender in self.config["alarm_nodes"]:
                style = self.config["alarm_styles"].get(str(sender), "siren")
            # trwającej syreny nie zastępuje cichszy sygnał
            if self.alert is not None:
                style = max(style, self.alert.get("style", "siren"), key=STYLES.index)
            self.alert = {**record, "id": key, "style": style}
        LOGGER.warning("SOS: odebrano (alarm w panelu: %s)", alarm)
        self._hass.bus.async_fire(EVENT_MESHTASTIC_SOS, {**event, "kind": "sos", "alarm": alarm, **position})
        self._changed()

    def _sender_position(self, sender: int) -> dict[str, float]:
        """Ostatnia znana pozycja nadawcy z bazy węzłów radia."""
        client = self._client()
        node = client.get_all_nodes_sync().get(sender) if client is not None else None
        position = (node or {}).get("position") or {}
        lat, lon = position.get("latitudeI"), position.get("longitudeI")
        if not lat or not lon:
            return {}
        return {"latitude": lat / 1e7, "longitude": lon / 1e7}

    async def acknowledge(self, reply: str) -> bool:
        """Potwierdź alarm; True, gdy nie trzeba było nic wysyłać albo wysłanie się udało."""
        alert, self.alert = self.alert, None
        if alert is None:
            return True
        self._changed(save=False)
        if reply == "seen" and not self.config["confirm_to_sender"]:
            return True
        text = ANSWER_TAGS[reply] + self._text(reply)
        return await self._send(text, {"destination_id": alert["node"]}) is not None

    def clear_history(self) -> None:
        self.history = []
        self._changed()


# ── WebSocket ─────────────────────────────────────────────────────────


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/sos",
        vol.Required("entry_id"): str,
        vol.Required("action"): vol.In(["get", "set", "start", "cancel", "ack", "clear_history"]),
        vol.Optional("config"): CONFIG_SCHEMA,
        vol.Optional("reply"): vol.In(list(ANSWER_TAGS)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_sos(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    from .store import get_store  # noqa: PLC0415 - store importuje ten moduł

    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    sos = store.sos
    action = msg["action"]
    sent = True
    if action == "set":
        sos.config = {**sos.config, **msg.get("config", {})}
        sos._changed()  # noqa: SLF001
    elif action == "start":
        sos.start()
    elif action == "cancel":
        sos.cancel()
    elif action == "ack":
        sent = await sos.acknowledge(msg.get("reply", "seen"))
    elif action == "clear_history":
        sos.clear_history()
    connection.send_result(msg["id"], {**sos.public(), "sent": sent})


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_sos)

# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Trwały magazyn panelu — historia wiadomości i szeregi czasowe bramki.

Encje Home Assistanta żyją tak długo, jak wpis konfiguracyjny, a rejestr
zdarzeń nie nadaje się do przewijania czatu. Panel potrzebuje więc własnego
magazynu, który przeżywa restart HA.

Jeden magazyn na wpis konfiguracyjny. Dane trzymamy z górnym limitem, żeby
plik nie puchł w nieskończoność — przy przekroczeniu limitu wypadają
najstarsze rekordy.
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import time
from datetime import timedelta
from typing import TYPE_CHECKING, Any

from google.protobuf.json_format import MessageToDict
from homeassistant.core import callback
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store

from .api import (
    ATTR_EVENT_MESHTASTIC_API_CONFIG_ENTRY_ID,
    ATTR_EVENT_MESHTASTIC_API_DATA,
    ATTR_EVENT_MESHTASTIC_API_NODE,
    ATTR_EVENT_MESHTASTIC_API_NODE_INFO,
    ATTR_EVENT_MESHTASTIC_API_TELEMETRY_REPLY,
    ATTR_EVENT_MESHTASTIC_API_TELEMETRY_TYPE,
    EVENT_MESHTASTIC_API_NEIGHBOR_INFO,
    EVENT_MESHTASTIC_API_PACKET,
    EVENT_MESHTASTIC_API_POSITION,
    EVENT_MESHTASTIC_API_TELEMETRY,
    EVENT_MESHTASTIC_API_TEXT_MESSAGE,
    EVENT_MESHTASTIC_API_TEXT_MESSAGE_OUT,
    EventMeshtasticApiTelemetryType,
)
from .aiomeshtastic.packet import EARLIEST_VALID_TIME, heard_time, is_placeholder_user
from .aiomeshtastic.gateway_position import normalize_position, position_from_packet_dict
from .aiomeshtastic.protobuf import mesh_pb2, paxcount_pb2, storeforward_pb2
from .const import CONF_OPTION_FILTER_NODES, DOMAIN, EVENT_MESHTASTIC_MESSAGE_ACK, LOGGER, CONF_OPTION_MQTT_SNIFFER, CONF_OPTION_MQTT_SNIFFER_ENABLE, CONF_OPTION_MQTT_SNIFFER_ENABLE_DEFAULT
from .nodedb_cleanup import DAY_SECONDS, CleanupJob, normalize_auto, select_candidates
from . import debug_logs
from .ondemand import presence_from_packet
from .sniffer import CAPACITY_CHOICES, DEFAULT_CAPACITY, SnifferLog
from .sniffer_decode import ChannelKeys
from .internet_history import History
from .message_archive import MessageArchive
from .mqtt_sniffer import MqttSniffer
from .node_watch import NodeWatch
from .traceroute_util import normalize_traceroute
from .trail import Trail
from .weekly_report import WeeklyReport
from .outbox import Outbox
from .sos import Sos
from .waypoints import note_packet as note_waypoint

if TYPE_CHECKING:
    from collections.abc import Callable, Iterable, Mapping

    from homeassistant.core import Event, HomeAssistant

    from .data import MeshtasticConfigEntry

STORAGE_VERSION = 1
SAVE_DELAY = 60

MAX_MESSAGES = 2000
MAX_TIMESERIES_POINTS = 1500
# Wykres skoków w czasie potrzebuje dłuższej historii niż lista ostatnich tras.
MAX_TRACEROUTES_PER_NODE = 50
# Historia węzła jest ograniczana wiekiem (min. 30 dni), a nie samą liczbą punktów.
# Punkty od innych węzłów zapisujemy tak, jak przychodzą. Tylko własna bramka
# (która raportuje bardzo często) ma ograniczenie: nie częściej niż co 30 minut.
# Jakość sygnału liczy się z każdego pakietu, więc tam odstęp to 5 minut.
# Twardy limit chroni plik przed węzłem, który nadaje bez przerwy.
HISTORY_RETENTION_MS = 60 * 24 * 60 * 60 * 1000  # wartość domyślna; faktyczny okres ustawia użytkownik
MAX_NODE_HISTORY_POINTS = 5000
DAY_MS = 24 * 60 * 60 * 1000
DEFAULT_RETENTION_DAYS = 60
MAX_RETENTION_DAYS = 60
DEFAULT_GRACE_DAYS = 30
# Jak często zapisujemy statystyki własnego radia (minuty); wartości jak w aplikacji.
OWN_SAVE_CHOICES = (1, 5, 15, 30, 60)
DEFAULT_OWN_SAVE_MINUTES = 15
# odczyty przychodzą z lekkim rozrzutem — bez luzu co drugi wypadałby z zapisu
OWN_SAVE_SLACK_MS = 10 * 1000
SIGNAL_HISTORY_MIN_GAP_MS = 5 * 60 * 1000
KEY_LENGTH = 32  # długość klucza publicznego X25519
NODE_STATUS_PORT = 36  # PortNum.NODE_STATUS_APP: nazwa może być nieznana starszemu protobufowi
# Jakość sygnału zbieramy z każdego pakietu od węzła, więc serii jest więcej niż
# w telemetrii; na dysk trafia jednak nie częściej niż co 5 minut, żeby ciągły
# ruch w eterze nie przepisywał pliku co kilka sekund.
SIGNAL_SAVE_INTERVAL_MS = 5 * 60 * 1000
# Próbkujemy z koordynatora, nie ze zdarzeń telemetrii — dzięki temu wykresy
# rosną także wtedy, gdy nikt nie ma otwartego panelu.
TIMESERIES_SAMPLE_SECONDS = 60
# Jak często sprawdzamy, czy nadszedł czas na automatyczne czyszczenie bazy węzłów (interwał
# ustawia użytkownik w dniach, więc godzinne sprawdzenie w zupełności wystarcza).
AUTO_CLEAN_CHECK_INTERVAL = timedelta(hours=1)
AUTO_CLEAN_NODES_TIMEOUT_SECONDS = 30

# Pola zapisywane w historii statystyk węzła (pakiety i zasoby). MessageToDict
# pomija wartości zerowe, więc brakujące pole w pakiecie oznacza 0 — zapisujemy
# je jawnie, żeby każdy wiersz historii miał komplet pól.
LOCAL_STATS_HISTORY_FIELDS = (
    "numPacketsRx",
    "numPacketsRxBad",
    "numRxDupe",
    "numPacketsTx",
    "numTxRelay",
    "numTxRelayCanceled",
    "numTxDropped",
    "heapTotalBytes",
    "heapFreeBytes",
    "noiseFloor",
    "numOnlineNodes",
    "numTotalNodes",
    "uptimeSeconds",
)
LOCAL_STATS_EXTENDED_HISTORY_FIELDS = (
    "memoryTotal",
    "memoryFreeCheap",
    "cpuUsagePercent",
    "flashUsedBytes",
    "flashTotalBytes",
    "memoryPsramTotal",
    "memoryPsramFree",
    "wifiRssi",
    "wifiDrops",
    "wifiDropReason",
    "bleRssi",
)
_STATS_HISTORY_FIELDS = {
    EventMeshtasticApiTelemetryType.LOCAL_STATS: LOCAL_STATS_HISTORY_FIELDS,
    EventMeshtasticApiTelemetryType.LOCAL_STATS_EXTENDED: LOCAL_STATS_EXTENDED_HISTORY_FIELDS,
}

# Ostatnie wartości telemetrii zapisujemy na dysk, żeby karta Radio po restarcie
# nie świeciła pustkami, zanim radio nadeśle świeży pakiet ze statystykami.
_LAST_TELEMETRY_KEYS = {
    EventMeshtasticApiTelemetryType.DEVICE_METRICS: "deviceMetrics",
    EventMeshtasticApiTelemetryType.LOCAL_STATS: "localStats",
    EventMeshtasticApiTelemetryType.LOCAL_STATS_EXTENDED: "localStatsExtended",
    # napięcie, prąd i czujniki na kartach węzłów
    EventMeshtasticApiTelemetryType.ENVIRONMENT_METRICS: "environmentMetrics",
    EventMeshtasticApiTelemetryType.POWER_METRICS: "powerMetrics",
    EventMeshtasticApiTelemetryType.AIR_QUALITY_METRICS: "airQualityMetrics",
    EventMeshtasticApiTelemetryType.HOST_METRICS: "hostMetrics",
}

# Węzeł z kilkoma czujnikami śle je w osobnych pakietach — składamy je razem,
# a pole nieodświeżone przez dobę znika.
_MERGED_TELEMETRY_KEYS = {"environmentMetrics", "powerMetrics", "airQualityMetrics"}
_MERGED_FIELD_MAX_AGE_MS = 24 * 3600 * 1000

# SENT < ACK: późne niejawne potwierdzenie nie zdejmuje potwierdzenia adresata
_ACK_RANK = {"SENT": 1, "ACK": 2, "NAK": 2}
MAX_RELAYS_PER_MESSAGE = 20
# starszy odczyt z radia nie trafia już na wykres jako bieżący
_SAMPLE_MAX_AGE_MS = 3600 * 1000

_STORES: dict[str, PanelStore] = {}


def _clamp_days(value: Any, default: int) -> int:
    try:
        return max(1, min(MAX_RETENTION_DAYS, int(value)))
    except (TypeError, ValueError):
        return default


def _now_ms() -> int:
    return int(time.time() * 1000)


def _as_int(value: Any) -> int:
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


def _apply_ack(message: dict[str, Any], data: Any, now: int) -> None:
    """Dopisz do wysłanej wiadomości dane z jednego potwierdzenia routingu.

    SENT to niejawny ACK własnej bramy: radio usłyszało, że ktoś powtórzył
    naszą wiadomość — każdy taki przekaźnik zapisujemy osobno. ACK przychodzi od
    adresata i niesie drogę, którą wrócił (skoki albo SNR/RSSI). Status nigdy
    się nie cofa.
    """
    ack_type = data.get("ack_type")
    if ack_type not in _ACK_RANK:
        return

    info = {key: data[key] for key in ("relay_node", "rx_snr", "rx_rssi", "hops_away") if key in data}
    info["ts"] = now

    if ack_type == "SENT":
        relays = message.setdefault("relays", [])
        relay = info.get("relay_node") or 0
        existing = next((r for r in relays if relay and r.get("relay_node") == relay), None)
        if existing is not None:
            existing.update(info)
        elif len(relays) < MAX_RELAYS_PER_MESSAGE and (relay or not any(not r.get("relay_node") for r in relays)):
            relays.append(info)
    elif ack_type == "ACK":
        if data.get("ack_proof") == "INVALID":
            # Dowód w ACK się nie zgadza: potwierdzenie mogło zostać podrobione — nie traktujemy go jak dostarczenia.
            message["ack_forged"] = True
            return
        message["ack_info"] = {**info, "from": data.get("from_node"), "verified": data.get("ack_proof") == "VALID"}

    if _ACK_RANK[ack_type] >= _ACK_RANK.get(message.get("ack"), 0):
        message["ack"] = ack_type
        if data.get("error"):
            message["ack_error"] = data["error"]


EVENT_MESHTASTIC_NODE_PRESENCE = f"{DOMAIN}_node_presence"
PRESENCE_WINDOW_MS = 2 * 24 * 60 * 60 * 1000


class PanelStore:
    """Historia wiadomości i telemetrii dla jednego wpisu konfiguracyjnego."""

    def __init__(self, hass: HomeAssistant, entry: MeshtasticConfigEntry) -> None:
        self._hass = hass
        self._entry = entry
        entry_id = entry.entry_id
        self._entry_id = entry_id
        self._store: Store = Store(hass, STORAGE_VERSION, f"{DOMAIN}.panel.{entry_id}")
        self._messages: list[dict[str, Any]] = []
        self._timeseries: list[dict[str, Any]] = []
        # Stan węzłów, który inaczej żyje tylko w pamięci koordynatora i
        # znika po restarcie: ostatnia znana informacja o sąsiadach i to,
        # czy ostatnia wiadomość od węzła była podpisana.
        self._node_state: dict[str, dict[str, Any]] = {}
        self._traceroutes: dict[str, list[dict[str, Any]]] = {}
        # węzły, na których trasę prosił właśnie panel — odpowiedź zapisuje websocket
        self.traceroute_pending: set[int] = set()
        # Historia w czasie per węzeł: neighbor_count, position,
        # device_metrics, environment_metrics, power_metrics.
        self._node_history: dict[str, dict[str, list[dict[str, Any]]]] = {}
        # Ostatnia dobra pozycja własnej bramki — przeżywa restart i ponowne łączenie
        # (radio nie odsyła nam własnych rozgłoszeń, patrz aiomeshtastic/gateway_position.py).
        self.gateway_position: dict[str, Any] | None = None
        # Jak długo panel trzyma historię pakietów/węzłów (1–60 dni) oraz jak długo pamięta węzeł usunięty
        # z radia, który był zbierany przez integrację: gdy wróci w tym czasie, zbieranie wraca samo.
        self.retention_days: int = DEFAULT_RETENTION_DAYS
        self.own_save_minutes: int = DEFAULT_OWN_SAVE_MINUTES
        # kiedy ostatnio zapisaliśmy każdy rodzaj telemetrii, którą nasze radio wysłało samo
        self._own_saved: dict[str, int] = {}
        self.grace_days: int = DEFAULT_GRACE_DAYS
        self.removed_tracked: dict[str, dict[str, Any]] = {}
        # Wyciszenia z panelu: klucz rozmowy („ch:1”, „dm:123”, nadawca na kanale „ch:1|123”)
        # -> koniec wyciszenia w ms, 0 = zawsze.
        self._mutes: dict[str, int] = {}
        # Przeczytane w panelu: klucz rozmowy -> czas w ms, do którego wiadomości są przeczytane.
        # „since” to chwila, od której w ogóle liczymy nowe (starsze uznajemy za przeczytane).
        self._read: dict[str, int] = {}
        self._read_since = 0
        # „Urządzenia w okresie”: numer godziny od 1970 -> numery węzłów słyszanych w tej godzinie.
        # Godzina bez węzłów też się liczy (coś było słychać, choćby z naszego radia).
        self._heard: dict[int, set[int]] = {}
        # Status aktywności węzłów (MT_SW_FIRMWARE v3): numer -> {state, since, at} w ms.
        self._presence: dict[str, dict[str, Any]] = {}
        # Wersje MT_SW_FIRMWARE innych węzłów, tylko w pamięci: numer -> (wersja, kiedy sprawdzona).
        self.node_fw: dict[int, tuple[int, float]] = {}
        # Log sniffera żyje tylko w pamięci (patrz sniffer.py).
        self.sniffer = SnifferLog()
        # klucze kanałów bramki + publiczne kanały domyślne — do odszyfrowania
        # pakietów z obcych kanałów w logu sniffera
        self.sniffer.channel_keys = ChannelKeys(
            lambda: getattr(getattr(getattr(entry, "runtime_data", None), "client", None), "interface", None)
        )
        # wybrany rozmiar buforów: sniffera i logów debugowania (zapisywany na dysku)
        self.log_capacity: dict[str, int] = {"sniffer": DEFAULT_CAPACITY, "debug": DEFAULT_CAPACITY}
        self._mqtt_sniffer = MqttSniffer(hass, lambda: getattr(entry.runtime_data, "client", None))
        self._mqtt_sniffer_stored: bool | None = None
        self.outbox = Outbox(hass, self, entry)
        self.sos = Sos(hass, self, entry)
        self.waypoints: dict[str, Any] = {}
        self.archive = MessageArchive(hass, self, entry_id)
        self.watch = NodeWatch(hass, self, entry)
        self.trail = Trail()
        self.report = WeeklyReport(hass, self, entry)
        self.quick_chat: list[dict[str, Any]] | None = None  # None = domyślne
        self.channel_notes: dict[str, str] = {}
        self.history = History(
            hass,
            lambda: getattr(entry.runtime_data, "client", None),
            lambda: self.sniffer.channel_keys.keys() if self.sniffer.channel_keys is not None else [],
        )
        # czyszczenie bazy węzłów radia: stan bieżącego zadania (tylko w pamięci) i ustawienia
        # automatyki (na dysku), patrz nodedb_cleanup.py
        self.cleanup = CleanupJob()
        self.auto_clean: dict[str, Any] = normalize_auto(None)
        # od kiedy sami notujemy czasy pakietów — brak czasu węzła coś znaczy dopiero po tym okresie
        self.watch_since = time.time()
        # tylko w pamięci: ostatni pakiet zapisany w historii sygnału (na węzeł) i czas zapisu na dysk
        self._signal_last_id: dict[int, int] = {}
        self._signal_saved_at = 0
        self._save_pending = False
        self._listeners: list[Callable[[str, dict[str, Any]], None]] = []
        self._unsubscribes: list[Callable[[], None]] = []

    # ── cykl życia ──────────────────────────────────────────────────────

    async def async_load(self) -> None:
        data = await self._store.async_load() or {}
        self._messages = data.get("messages", [])
        self._timeseries = data.get("timeseries", [])
        self._node_state = data.get("node_state", {})
        self._traceroutes = data.get("traceroutes", {})
        self._node_history = data.get("node_history", {})
        saved_heard = data.get("heard_hours")
        if isinstance(saved_heard, dict):
            self._heard = {int(hour): set(nums) for hour, nums in saved_heard.items()}
        saved_position = data.get("gateway_position")
        self.gateway_position = saved_position if isinstance(saved_position, dict) else None
        self.auto_clean = normalize_auto(data.get("auto_clean"))
        saved_watch = data.get("watch_since")
        if isinstance(saved_watch, int | float):
            self.watch_since = saved_watch
        else:
            self._schedule_save()
        self.retention_days = _clamp_days(data.get("retention_days"), DEFAULT_RETENTION_DAYS)
        # Jednorazowo: dawne domyślne 30 dni zapisywało się zawsze, więc zamieniamy je na 60.
        # Znacznik w pliku sprawia, że 30 wybrane później zostaje.
        if not data.get("retention_default_60"):
            if data.get("retention_days") == 30:
                self.retention_days = DEFAULT_RETENTION_DAYS
                LOGGER.info("Panel store %s: czas trzymania historii zmieniony z 30 na 60 dni", self._entry_id)
            self._schedule_save()
        saved_own = data.get("own_save_minutes")
        self.own_save_minutes = saved_own if saved_own in OWN_SAVE_CHOICES else DEFAULT_OWN_SAVE_MINUTES
        saved_removed = data.get("removed_tracked")
        self.removed_tracked = saved_removed if isinstance(saved_removed, dict) else {}
        self._purge_removed_tracked()
        self.history.load(data.get("history"))
        self.watch.load(data.get("node_watch"))
        self.trail.load(data.get("trail"))
        self.report.load(data.get("weekly_report"))
        self.outbox.load(data.get("outbox"))
        self.sos.load(data.get("sos"))
        self.waypoints = dict(data.get("waypoints") or {})
        self.archive.load(data.get("archive"))
        saved_notes = data.get("channel_notes")
        self.channel_notes = saved_notes if isinstance(saved_notes, dict) else {}
        saved_quick = data.get("quick_chat")
        self.quick_chat = saved_quick if isinstance(saved_quick, list) else None
        saved_mutes = data.get("mutes")
        self._mutes = saved_mutes if isinstance(saved_mutes, dict) else {}
        saved_read = data.get("read")
        self._read = saved_read if isinstance(saved_read, dict) else {}
        saved_since = data.get("read_since")
        if isinstance(saved_since, int):
            self._read_since = saved_since
        else:
            self._read_since = _now_ms()
            self._schedule_save()
        saved_presence = data.get("presence")
        self._presence = saved_presence if isinstance(saved_presence, dict) else {}
        self._mqtt_sniffer_stored = data.get("mqtt_sniffer_enabled")
        stored_capacity = data.get("log_capacity") or {}
        for kind in self.log_capacity:
            if stored_capacity.get(kind) in CAPACITY_CHOICES:
                self.log_capacity[kind] = stored_capacity[kind]
        self.sniffer.set_capacity(self.log_capacity["sniffer"])
        debug_logs.set_capacity(self.log_capacity["debug"])
        # Wcześniejsza wersja zapisywała też pakiety po skokach (pola snrVia/rssiVia);
        # nie mówią nic o łączu z samym węzłem, więc znikają z historii.
        for kinds in self._node_history.values():
            if "signal" in kinds:
                kinds["signal"] = [
                    point for point in kinds["signal"] if point.get("snr") is not None or point.get("rssi") is not None
                ]
        LOGGER.debug(
            "Panel store %s: wczytano %d wiadomości, %d próbek, %d węzłów ze stanem",
            self._entry_id,
            len(self._messages),
            len(self._timeseries),
            len(self._node_state),
        )

    def async_start(self) -> None:
        """Podłącz nasłuch zdarzeń integracji."""
        bus = self._hass.bus
        self._unsubscribes = [
            bus.async_listen(EVENT_MESHTASTIC_API_TEXT_MESSAGE, self._handle_message_in),
            bus.async_listen(EVENT_MESHTASTIC_API_TEXT_MESSAGE_OUT, self._handle_message_out),
            bus.async_listen(EVENT_MESHTASTIC_MESSAGE_ACK, self._handle_ack),
            bus.async_listen(EVENT_MESHTASTIC_API_NEIGHBOR_INFO, self._handle_neighbor_info),
            bus.async_listen(EVENT_MESHTASTIC_API_TELEMETRY, self._handle_telemetry),
            bus.async_listen(EVENT_MESHTASTIC_API_POSITION, self._handle_position),
            bus.async_listen(EVENT_MESHTASTIC_API_PACKET, self._handle_packet),
            async_track_time_interval(
                self._hass, self._sample_gateway, timedelta(seconds=TIMESERIES_SAMPLE_SECONDS)
            ),
            async_track_time_interval(self._hass, self._auto_clean_tick, AUTO_CLEAN_CHECK_INTERVAL),
        ]
        if self._mqtt_sniffer_stored is not None:
            self.sniffer.mqtt_enabled = self._mqtt_sniffer_stored
        else:
            mqtt_sniffer_options = self._entry.options.get(CONF_OPTION_MQTT_SNIFFER, {})
            self.sniffer.mqtt_enabled = mqtt_sniffer_options.get(
                CONF_OPTION_MQTT_SNIFFER_ENABLE, CONF_OPTION_MQTT_SNIFFER_ENABLE_DEFAULT
            )
        if self.sniffer.mqtt_enabled:
            self._mqtt_sniffer.start(self._handle_mqtt_entry)
        self._hass.async_create_task(self.history.async_apply_mqtt())
        self.outbox.async_start()
        self.archive.async_start()
        self.watch.async_start()
        self.report.async_start()

    async def async_stop(self) -> None:
        for unsub in self._unsubscribes:
            unsub()
        self._unsubscribes = []
        self._listeners = []
        await self._mqtt_sniffer.stop()
        await self.history.async_stop()
        self.outbox.stop()
        self.sos.stop()
        self.archive.stop()
        self.watch.stop()
        self.report.stop()
        # wymuś zapis oczekujących zmian, zanim wpis zniknie
        self._save_pending = False
        await self._store.async_save(self._as_dict())

    def _as_dict(self) -> dict[str, Any]:
        return {
            "messages": self._messages,
            "timeseries": self._timeseries,
            "node_state": self._node_state,
            "traceroutes": self._traceroutes,
            "node_history": self._node_history,
            "gateway_position": self.gateway_position,
            "heard_hours": {str(hour): sorted(nums) for hour, nums in self._heard.items()},
            "auto_clean": self.auto_clean,
            "watch_since": self.watch_since,
            "retention_days": self.retention_days,
            "retention_default_60": True,
            "own_save_minutes": self.own_save_minutes,
            "removed_tracked": self.removed_tracked,
            "mutes": self._mutes,
            "read": self._read,
            "read_since": self._read_since,
            "node_watch": self.watch.dump(),
            "trail": self.trail.dump(),
            "weekly_report": self.report.dump(),
            "history": self.history.dump(),
            "outbox": self.outbox.dump(),
            "sos": self.sos.dump(),
            "waypoints": self.waypoints,
            "archive": self.archive.config,
            "quick_chat": self.quick_chat,
            "channel_notes": self.channel_notes,
            "presence": self._presence,
            "mqtt_sniffer_enabled": self.sniffer.mqtt_enabled,
            "log_capacity": self.log_capacity,
        }

    def _schedule_save(self) -> None:
        # Home Assistant przy każdym wywołaniu odsuwa termin zapisu, więc nie ponawiamy,
        # gdy zapis już czeka: inaczej przy ciągłym ruchu mógłby nie nastąpić wcale.
        if self._save_pending:
            return
        self._save_pending = True
        self._store.async_delay_save(self._data_to_save, SAVE_DELAY)

    def _data_to_save(self) -> dict[str, Any]:
        self._save_pending = False
        return self._as_dict()

    # ── subskrypcje panelu ──────────────────────────────────────────────

    def add_listener(self, listener: Callable[[str, dict[str, Any]], None]) -> Callable[[], None]:
        """Zarejestruj odbiorcę zmian (używane przez subskrypcje WebSocket)."""
        self._listeners.append(listener)

        def _remove() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return _remove

    def _notify(self, kind: str, payload: dict[str, Any]) -> None:
        for listener in list(self._listeners):
            try:
                listener(kind, payload)
            except Exception:  # noqa: BLE001 - jeden zepsuty odbiorca nie może ubić reszty
                LOGGER.debug("Odbiorca panelu rzucił wyjątek", exc_info=True)

    # ── odczyt ──────────────────────────────────────────────────────────

    def messages(self, limit: int | None = None) -> list[dict[str, Any]]:
        if limit is None or limit >= len(self._messages):
            return list(self._messages)
        return self._messages[-limit:]

    def schedule_save(self) -> None:
        self._schedule_save()

    def changed_outbox(self) -> None:
        """Zapisz kolejkę i odśwież otwarte panele."""
        self._schedule_save()
        self._notify("outbox", self.outbox.public())

    def notify_sos(self, payload: dict[str, Any]) -> None:
        self._notify("sos", payload)

    def add_history(self, rows: list[dict[str, Any]], channel: int) -> int:
        """Wstaw wiadomości z internetu w ich czasie; te, które już mamy, pomijamy."""
        known = {message.get("id") for message in self._messages}
        gateway_node = getattr(getattr(self._entry, "runtime_data", None), "gateway_node", None) or {}
        added = []
        for row in sorted(rows, key=lambda item: item["ts"]):
            if row["id"] in known:
                continue
            known.add(row["id"])
            added.append(
                {
                    "id": row["id"],
                    "ts": row["ts"],
                    "direction": "out" if row["from"] == gateway_node.get("num") else "in",
                    "from": row["from"],
                    "from_name": None,
                    "to_node": None,
                    "to_channel": channel,
                    "text": row["text"],
                    "reply_id": 0,
                    "emoji": 0,
                    "ack": None,
                    "want_ack": False,
                    "internet": True,
                }
            )
        if added:
            self._messages = sorted(self._messages + added, key=lambda item: item.get("ts", 0))[-MAX_MESSAGES:]
            self._schedule_save()
            for message in added:
                self._notify("message", message)
        return len(added)

    def mutes(self) -> dict[str, int]:
        """Czynne wyciszenia; przeterminowane znikają."""
        now = _now_ms()
        expired = [key for key, until in self._mutes.items() if until and until <= now]
        for key in expired:
            del self._mutes[key]
        if expired:
            self._schedule_save()
        return dict(self._mutes)

    def set_mute(self, key: str, duration_ms: int | None) -> dict[str, int]:
        """Wycisz na podany czas; None = zawsze, 0 = wyłącz wyciszenie."""
        if duration_ms == 0:
            self._mutes.pop(key, None)
        else:
            self._mutes[key] = 0 if duration_ms is None else _now_ms() + duration_ms
        LOGGER.debug("Panel: wyciszenie %s, czas %s ms", "nadawcy" if "|" in key else "rozmowy", duration_ms)
        self._schedule_save()
        return self.mutes()

    def read_state(self) -> dict[str, Any]:
        return {"read": dict(self._read), "since": self._read_since}

    def set_read(self, key: str, ts: int) -> dict[str, Any]:
        """Oznacz rozmowę jako przeczytaną do podanej chwili i powiedz o tym otwartym panelom."""
        ts = min(ts, _now_ms())
        if ts > self._read.get(key, self._read_since):
            self._read[key] = ts
            self._schedule_save()
            LOGGER.debug("Panel: oznaczono rozmowę jako przeczytaną")
            self._notify("read", self.read_state())
        return self.read_state()

    def timeseries(self) -> list[dict[str, Any]]:
        return list(self._timeseries)

    def _conversation_of(self, message: dict[str, Any]) -> str | None:
        """Klucz rozmowy w tej samej postaci, której używa panel."""
        channel = message.get("to_channel")
        if channel is not None:
            return f"ch:{channel}"
        peer = message.get("to_node") if message.get("direction") == "out" else message.get("from")
        return None if peer is None else f"dm:{peer}"

    def delete_message(self, message_id: Any, ts: Any) -> bool:
        """Usuń pojedynczą wiadomość.

        Dopasowujemy po parze (id, ts), bo samo id bywa puste dla wiadomości
        przychodzących, a znacznik czasu jest nadawany lokalnie przy zapisie.
        """
        before = len(self._messages)
        self._messages = [
            m for m in self._messages if not (m.get("id") == message_id and m.get("ts") == ts)
        ]
        if len(self._messages) == before:
            return False
        self._schedule_save()
        self._notify("deleted", {"id": message_id, "ts": ts})
        return True

    def delete_conversation(self, key: str) -> int:
        """Usuń całą rozmowę — kanał albo wymianę prywatną z jednym węzłem."""
        before = len(self._messages)
        self._messages = [m for m in self._messages if self._conversation_of(m) != key]
        removed = before - len(self._messages)
        if removed:
            self._schedule_save()
            self._notify("conversation_deleted", {"key": key})
        return removed

    def clear_messages(self) -> None:
        self._messages = []
        self._schedule_save()
        self._notify("cleared", {})

    # ── czyszczenie bazy węzłów radia (Ustawienia → Pamięć) ─────────────

    def set_auto_clean(self, *, enabled: bool, inactivity_days: int, interval_days: int) -> dict[str, Any]:
        """Zapisz ustawienia automatycznego czyszczenia.

        Po włączeniu pierwsze sprawdzenie wypada dopiero po pełnym interwale — nikt
        nie chce, żeby samo kliknięcie przełącznika od razu kasowało węzły.
        """
        was_enabled = self.auto_clean["enabled"]
        self.auto_clean.update(
            normalize_auto({"enabled": enabled, "inactivity_days": inactivity_days, "interval_days": interval_days})
            | {key: self.auto_clean[key] for key in ("since", "last_run", "last_removed")}
        )
        if enabled and not was_enabled:
            # odliczanie rusza od włączenia; "ostatnie sprawdzenie" pokazujemy dopiero po prawdziwym
            self.auto_clean.update(since=time.time(), last_run=None, last_removed=0)
        self._schedule_save()
        return dict(self.auto_clean)

    def start_cleanup(self, node_ids: list[int], source: str) -> bool:
        """Uruchom usuwanie w tle; False, gdy poprzednie jeszcze trwa. Postęp: self.cleanup.status()."""
        if self.cleanup.running:
            return False
        client = self._entry.runtime_data.client
        self.cleanup.begin(len(node_ids), source)
        self._hass.async_create_background_task(
            self._cleanup_task(client, list(node_ids)), f"meshtastic_nodedb_cleanup_{self._entry_id}"
        )
        return True

    async def _cleanup_task(self, client: Any, node_ids: list[int]) -> None:
        try:
            await self.cleanup.run(client, node_ids)
            self.node_removed_from_radio(self.cleanup.removed_ids)
        finally:
            self.cleanup.finish()
            if self.cleanup.source == "auto":
                self.auto_clean["last_removed"] = self.cleanup.removed
                self._schedule_save()
            LOGGER.info(
                "Czyszczenie bazy węzłów (%s): usunięto %d, nie udało się %d z %d",
                self.cleanup.source,
                self.cleanup.removed,
                self.cleanup.failed,
                self.cleanup.total,
            )

    async def _auto_clean_tick(self, _now: Any = None) -> None:
        """Co godzinę: jeśli automatyka jest włączona i minął interwał, wyczyść nieaktywne węzły."""
        settings = self.auto_clean
        if not settings["enabled"] or self.cleanup.running:
            return
        previous = settings["last_run"] or settings["since"]
        if previous is not None and time.time() - previous < settings["interval_days"] * DAY_SECONDS:
            return
        runtime = getattr(self._entry, "runtime_data", None)
        if runtime is None:
            return
        try:
            nodes = await asyncio.wait_for(runtime.client.async_get_all_nodes(), AUTO_CLEAN_NODES_TIMEOUT_SECONDS)
        except Exception:  # noqa: BLE001 - radio niedostępne: spróbujemy przy następnym sprawdzeniu
            LOGGER.debug("Automatyczne czyszczenie: nie udało się pobrać bazy węzłów", exc_info=True)
            return
        own_node = (runtime.gateway_node or {}).get("num")
        if own_node is None:
            return
        tracked = {el.get("id") for el in self._entry.options.get(CONF_OPTION_FILTER_NODES, [])}
        candidates = select_candidates(
            self.overlay_last_heard(nodes),
            own_node=own_node,
            protected=tracked | set(runtime.coordinator.data or {}),
            inactive_days=settings["inactivity_days"],
        )
        # Bez nadzoru nie usuwamy węzła bez żadnego czasu, dopóki sami nie nasłuchujemy dość długo:
        # radio bez zegara nie zapisuje czasu także węzłom, które właśnie nadają.
        if time.time() - self.watch_since < settings["inactivity_days"] * DAY_SECONDS:
            candidates = [item for item in candidates if item["last_heard"] is not None]
        settings["last_run"] = time.time()
        settings["last_removed"] = 0
        self._schedule_save()
        if candidates:
            self.start_cleanup([item["node_id"] for item in candidates], "auto")

    # ── magazyn: statystyki i czyszczenie (zakładka Ustawienia → Pamięć) ─

    def stats(self) -> dict[str, int]:
        conversations = {key for key in (self._conversation_of(m) for m in self._messages) if key is not None}
        return {
            "messages": len(self._messages),
            "conversations": len(conversations),
            "traceroutes": sum(len(routes) for routes in self._traceroutes.values()),
            "history_points": sum(len(series) for kinds in self._node_history.values() for series in kinds.values()),
            "retention_days": self.retention_days,
            "own_save_minutes": self.own_save_minutes,
            "grace_days": self.grace_days,
            "removed_tracked": len(self.removed_tracked),
        }

    def set_retention(self, retention_days: int) -> dict[str, int]:
        """Ustaw, ile dni panel trzyma historię (1–60). Czas pamiętania usuniętego węzła jest stały (30 dni)."""
        self.retention_days = _clamp_days(retention_days, DEFAULT_RETENTION_DAYS)
        # krótszy okres obcina istniejące serie od razu, nie dopiero przy następnym punkcie
        cutoff = _now_ms() - self.retention_days * DAY_MS
        for kinds in self._node_history.values():
            for series in kinds.values():
                drop = 0
                while drop < len(series) - 1 and int(series[drop].get("ts", 0)) < cutoff:
                    drop += 1
                if drop:
                    del series[:drop]
        self._purge_removed_tracked()
        self._schedule_save()
        return {"retention_days": self.retention_days}

    def set_own_interval(self, minutes: int) -> dict[str, int]:
        """Ustaw, co ile minut zapisywać statystyki własnego radia; starych wpisów nie kasuje."""
        self.own_save_minutes = minutes if minutes in OWN_SAVE_CHOICES else DEFAULT_OWN_SAVE_MINUTES
        LOGGER.debug("Panel store %s: zapis danych własnego radia co %d min", self._entry_id, self.own_save_minutes)
        self._schedule_save()
        return {"own_save_minutes": self.own_save_minutes}

    def _own_gap_ms(self) -> int:
        return self.own_save_minutes * 60 * 1000 - OWN_SAVE_SLACK_MS

    def thin_own(self, points: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Jeden (ostatni) wpis z każdego odcinka — starsze, gęstsze dane własnego radia też czytelnie."""
        span = self.own_save_minutes * 60 * 1000
        if self.own_save_minutes <= 1:
            return points
        last = {int(point.get("ts", 0)) // span: point for point in points if not point.get("reply")}
        # odpowiedzi na prośbę zostają wszystkie
        return sorted([*last.values(), *(p for p in points if p.get("reply"))], key=lambda p: p.get("ts", 0))

    def _purge_removed_tracked(self) -> None:
        """Zapomnij usunięte węzły, których czas oczekiwania na powrót minął."""
        limit = time.time() - self.grace_days * 86400
        stale = [key for key, item in self.removed_tracked.items() if float(item.get("ts", 0)) < limit]
        for key in stale:
            self.removed_tracked.pop(key, None)
        if stale:
            self._schedule_save()


    def clear_node_data(self) -> None:
        self.watch.clear()
        """Usuń zapisane trasy, historię węzłów, sąsiadów i zapamiętane statystyki."""
        self._traceroutes = {}
        self._node_history = {}
        self._node_state = {}
        self._heard = {}
        self.watch_since = time.time()
        self._schedule_save()

    def clear_all(self) -> None:
        self.clear_messages()
        self.clear_node_data()
        self._timeseries = []
        self._schedule_save()

    # ── zapis wiadomości ────────────────────────────────────────────────

    def _belongs_to_entry(self, event: Event) -> bool:
        return event.data.get(ATTR_EVENT_MESHTASTIC_API_CONFIG_ENTRY_ID) == self._entry_id

    def _append_message(self, message: dict[str, Any]) -> None:
        self._messages.append(message)
        if len(self._messages) > MAX_MESSAGES:
            del self._messages[: len(self._messages) - MAX_MESSAGES]
        self._schedule_save()
        self._notify("message", message)

    def _has_message(self, new: dict[str, Any], *, replayed_only: bool = False) -> bool:
        return new.get("id") is not None and any(
            old.get("id") == new["id"]
            and old.get("from") == new.get("from")
            and old.get("text") == new.get("text")
            and (old.get("replayed") or not replayed_only)
            for old in self._messages
        )

    def _remember_replay(self, packet: dict[str, Any], local_node: int | None) -> None:
        """
        Wiadomość zaległa, odesłana przez węzeł Store & Forward — tylko do panelu.

        Świadomie nie idzie przez zdarzenie wiadomości, żeby automatyzacje nie reagowały na historię.
        Sposób dekodowania wg oryginału meshtastic/home-assistant (#319, MIT).
        """
        decoded = packet.get("decoded")
        if not isinstance(decoded, dict) or decoded.get("portnum") != "STORE_FORWARD_APP" or local_node is None:
            return
        try:
            replay = storeforward_pb2.StoreAndForward()
            replay.ParseFromString(base64.b64decode(decoded.get("payload") or ""))
            broadcast = replay.rr == storeforward_pb2.StoreAndForward.ROUTER_TEXT_BROADCAST
            if not broadcast and replay.rr != storeforward_pb2.StoreAndForward.ROUTER_TEXT_DIRECT:
                return
            text = replay.text.decode()
        except Exception:  # noqa: BLE001 - uszkodzony pakiet nie może zatrzymać reszty
            LOGGER.debug("Could not read a Store & Forward replay", exc_info=True)
            return
        sender, to = packet.get("from"), packet.get("to")
        if not text or sender == local_node or (to != local_node and not (broadcast and to == 0xFFFFFFFF)):
            return
        message = {
            "id": getattr(replay, "original_id", 0) or packet.get("id"),
            "ts": _now_ms(),
            "direction": "in",
            "from": sender,
            "from_name": None,
            "to_node": None if broadcast else local_node,
            "to_channel": packet.get("channel", 0) if broadcast else None,
            "text": text,
            "reply_id": decoded.get("replyId") or 0,
            "emoji": decoded.get("emoji") or 0,
            "ack": None,
            "replayed": True,
        }
        if not self._has_message(message):
            self._append_message(message)

    def _build_message(self, event: Event, direction: str) -> dict[str, Any] | None:
        data = event.data.get(ATTR_EVENT_MESHTASTIC_API_DATA) or {}
        text = data.get("message")
        if not text:
            return None

        to = data.get("to") or {}
        node_info = event.data.get(ATTR_EVENT_MESHTASTIC_API_NODE_INFO) or {}

        message = {
            "id": event.data.get("message_id"),
            "ts": _now_ms(),
            "direction": direction,
            "from": data.get("from"),
            "from_name": node_info.get("name"),
            "to_node": to.get("node"),
            "to_channel": to.get("channel"),
            "text": text,
            "reply_id": data.get("reply_id") or 0,
            "emoji": data.get("emoji") or 0,
            "ack": None,
            "want_ack": data.get("want_ack", True),
        }
        for key in ("rx_snr", "rx_rssi", "hops_away", "via_mqtt", "xeddsa_signed", "relay_node", "pki"):
            if key in event.data:
                message[key] = event.data[key]
        return message

    @callback
    def _handle_message_in(self, event: Event) -> None:
        if not self._belongs_to_entry(event):
            return
        message = self._build_message(event, "in")
        if message is not None:
            # Ta sama wiadomość mogła już przyjść jako zaległa ze Store & Forward.
            if not self._has_message(message, replayed_only=True):
                self._append_message(message)
            self.sos.note_message(message, event.data.get("rx_time"))
            if "xeddsa_signed" in message:
                self._remember_signed(message.get("from"), message["xeddsa_signed"])

    @callback
    def _handle_message_out(self, event: Event) -> None:
        if not self._belongs_to_entry(event):
            return
        message = self._build_message(event, "out")
        if message is not None:
            self._append_message(message)

    @callback
    def _handle_ack(self, event: Event) -> None:
        """Dopnij potwierdzenie do wysłanej wcześniej wiadomości.

        Zdarzenie ACK nie niesie config_entry_id, więc dopasowujemy po
        request_id — jeśli nie znajdziemy swojej wiadomości, to znaczy że
        potwierdzenie dotyczy innego wpisu i po prostu je pomijamy.
        """
        request_id = event.data.get("request_id")
        if not request_id:
            return

        for message in reversed(self._messages):
            if message.get("id") == request_id and message.get("direction") == "out":
                _apply_ack(message, event.data, _now_ms())
                self._schedule_save()
                self._notify("ack", message)
                return

    # ── stan węzłów (sąsiedzi, podpisywanie, trasy) ──────────────────────

    def node_state(self, node_id: int) -> dict[str, Any]:
        return dict(self._node_state.get(str(node_id), {}))

    @callback
    def _handle_neighbor_info(self, event: Event) -> None:
        node_id = event.data.get(ATTR_EVENT_MESHTASTIC_API_NODE)
        data = event.data.get(ATTR_EVENT_MESHTASTIC_API_DATA)
        if node_id is None or data is None:
            return
        state = self._node_state.setdefault(str(node_id), {})
        state["neighbor_info"] = data
        self._schedule_save()
        neighbors = data.get("neighbors") or []
        # sam numer i SNR każdego sąsiada: tyle wystarcza do listy w historii
        seen = [[n.get("nodeId"), n.get("snr")] for n in neighbors if n.get("nodeId") is not None]
        self._record_node_point(node_id, "neighbor_count", {"count": len(neighbors), "neighbors": seen})

    @callback
    def _handle_telemetry(self, event: Event) -> None:
        node_id = event.data.get(ATTR_EVENT_MESHTASTIC_API_NODE)
        data = event.data.get(ATTR_EVENT_MESHTASTIC_API_DATA)
        telemetry_type = event.data.get(ATTR_EVENT_MESHTASTIC_API_TELEMETRY_TYPE)
        if node_id is None or not data:
            return
        last_key = _LAST_TELEMETRY_KEYS.get(telemetry_type)
        if last_key is not None:
            state = self._node_state.setdefault(str(node_id), {})
            telemetry = state.setdefault("telemetry", {})
            now = _now_ms()
            if last_key in _MERGED_TELEMETRY_KEYS:
                previous = telemetry.get(last_key) or {}
                seen = previous.get("fields") or {}
                merged = {
                    key: value
                    for key, value in (previous.get("data") or {}).items()
                    if now - seen.get(key, previous.get("ts", 0)) < _MERGED_FIELD_MAX_AGE_MS
                }
                merged.update(data)
                fields = {key: now if key in data else seen.get(key, previous.get("ts", now)) for key in merged}
                telemetry[last_key] = {"ts": now, "data": merged, "fields": fields}
            else:
                telemetry[last_key] = {"ts": now, "data": dict(data)}
            self._schedule_save()
        reply = bool(event.data.get(ATTR_EVENT_MESHTASTIC_API_TELEMETRY_REPLY))
        # Jak w aplikacji: przerzedzamy tylko to, co nasze radio wysyła samo, osobno dla każdego rodzaju.
        # Bieżące wartości (wyżej) bierzemy z każdego pakietu, odpowiedzi na prośbę zapisujemy zawsze.
        kind = getattr(telemetry_type, "value", None)
        if not reply and kind and node_id == self._gateway_num() and self.own_save_minutes > 1:
            now = _now_ms()
            if now - self._own_saved.get(kind, 0) < self._own_gap_ms():
                return
            self._own_saved[kind] = now
        extra = {"reply": True} if reply else {}
        stats_fields = _STATS_HISTORY_FIELDS.get(telemetry_type)
        if stats_fields is not None:
            point = {field: _as_int(data.get(field)) for field in stats_fields}
            if telemetry_type == EventMeshtasticApiTelemetryType.LOCAL_STATS:
                for field in ("channelUtilization", "airUtilTx"):
                    value = data.get(field)
                    point[field] = round(float(value), 2) if isinstance(value, (int, float)) else 0
            # 0 to u firmware "brak odczytu" — poziomu szumu 0 dBm nie ma, więc go pomijamy
            if "noiseFloor" in point and not point["noiseFloor"]:
                point["noiseFloor"] = None
            self._record_node_point(node_id, telemetry_type.value, {**point, **extra}, thin=False)
            return
        if telemetry_type not in (
            EventMeshtasticApiTelemetryType.DEVICE_METRICS,
            EventMeshtasticApiTelemetryType.ENVIRONMENT_METRICS,
            EventMeshtasticApiTelemetryType.POWER_METRICS,
            EventMeshtasticApiTelemetryType.AIR_QUALITY_METRICS,
            EventMeshtasticApiTelemetryType.HOST_METRICS,
        ):
            return
        self._record_node_point(node_id, telemetry_type.value, {**data, **extra}, thin=False)

    def last_point(self, node_id: int, kind: EventMeshtasticApiTelemetryType) -> dict[str, Any]:
        """Ostatni odczyt z historii węzła — zostaje po restarcie, zanim węzeł przyśle nowy."""
        series = self._node_history.get(str(node_id), {}).get(kind.value) or []
        if not series:
            return {}
        # pola z ostatniej doby przed najnowszym odczytem, nowsze wygrywają
        since = int(series[-1].get("ts", 0)) - _MERGED_FIELD_MAX_AGE_MS
        merged: dict[str, Any] = {}
        for point in series[-200:]:
            if int(point.get("ts", 0)) >= since:
                merged.update({key: value for key, value in point.items() if value is not None and key != "reply"})
        return merged

    @callback
    def _handle_packet(self, event: Event) -> None:
        """Każdy pakiet: zapamiętaj, którędy dotarł; a gdy sniffer włączony — dołóż do jego logu."""
        if not self._belongs_to_entry(event):
            return
        packet = event.data.get(ATTR_EVENT_MESHTASTIC_API_DATA)
        if not isinstance(packet, dict):
            return
        gateway_node = getattr(getattr(self._entry, "runtime_data", None), "gateway_node", None) or {}
        local_node = gateway_node.get("num")
        self._remember_heard(packet, local_node)
        self._remember_seen(packet, local_node)
        self._remember_via(packet, local_node)
        self._remember_status(packet, local_node)
        self._remember_replay(packet, local_node)
        self._remember_key(packet, local_node)
        self._remember_presence(packet, local_node)
        self._remember_pax(packet)
        self._remember_traceroute(packet, local_node)
        self.watch.note_packet(packet, local_node)
        if self.trail.note_packet(packet, local_node, self.gateway_position):
            self._schedule_save()
        if note_waypoint(self.waypoints, packet):
            self._schedule_save()
        self.outbox.note_packet(packet, local_node)
        if self.history.note_connected(_now_ms()):
            self._schedule_save()
        self._spot_own_position(packet, local_node)
        if self.sniffer.enabled:
            self.sniffer.add_packet(packet, _now_ms(), local_node)

    def schedule_waypoint_save(self) -> None:
        self._schedule_save()

    def _remember_presence(self, packet: dict[str, Any], local_node: int | None) -> None:
        found = presence_from_packet(packet)
        if found is None:
            return
        node, state, seconds = found
        if not node or node == local_node:
            return
        key = str(node)
        previous = self._presence.get(key)
        if state is None:
            if self._presence.pop(key, None) is not None:
                self._schedule_save()
            return
        now = _now_ms()
        self._presence[key] = {"state": state, "since": now - seconds * 1000, "at": now}
        self._schedule_save()
        LOGGER.debug("Status aktywności: odebrany (%s)", state)
        if previous is not None and previous.get("state") != state:
            self.watch.presence_changed(node, state)
            # Do automatyzacji w HA (np. powiadomienia) — sam z siebie nic nie wyświetla.
            self._hass.bus.async_fire(
                EVENT_MESHTASTIC_NODE_PRESENCE,
                {"config_entry_id": self._entry_id, "node_id": node, "state": state},
            )

    def presence(self, node_id: int) -> dict[str, Any] | None:
        """Ostatni status węzła; po dwóch dobach bez nowego uznajemy, że nic nie wiemy."""
        entry = self._presence.get(str(node_id))
        if entry is None or _now_ms() - entry.get("at", 0) > PRESENCE_WINDOW_MS:
            return None
        return entry

    def _spot_own_position(self, packet: dict[str, Any], local_node: int | None) -> None:
        """Pakiet POSITION_APP od własnej bramki (z łącza albo MQTT) — źródło pozycji bramki."""
        try:
            if local_node is None or packet.get("from") != local_node:
                return
            position = position_from_packet_dict(packet)
            if position is None:
                return
            client = getattr(getattr(self._entry, "runtime_data", None), "client", None)
            if client is not None:
                client.interface.note_own_position(position)
            self.remember_gateway_position(position)
        except Exception:  # noqa: BLE001 - best-effort
            LOGGER.debug("Nie udało się odczytać własnej pozycji z pakietu", exc_info=True)

    def _handle_mqtt_entry(self, packet: dict[str, Any]) -> None:
        gateway_node = getattr(getattr(self._entry, "runtime_data", None), "gateway_node", None) or {}
        local_node = gateway_node.get("num")
        self._spot_own_position(packet, local_node)
        self.sniffer.add_mqtt_packet(packet, _now_ms(), local_node)

    def set_log_capacity(self, kind: str, capacity: int) -> int:
        """Zmień rozmiar bufora sniffera ("sniffer") albo logów debugowania ("debug"); zwraca liczbę usuniętych wpisów."""
        self.log_capacity[kind] = capacity
        removed = self.sniffer.set_capacity(capacity) if kind == "sniffer" else debug_logs.set_capacity(capacity)
        self._schedule_save()
        return removed

    async def async_set_mqtt_sniffer(self, enabled: bool) -> None:
        """Włącz/wyłącz na żywo z panelu — bez reloadu integracji (radio nie jest ruszane)."""
        self.sniffer.mqtt_enabled = enabled
        if enabled:
            self._mqtt_sniffer.start(self._handle_mqtt_entry)
        else:
            await self._mqtt_sniffer.stop()
        self._schedule_save()

    @property
    def mqtt_sniffer_connected(self) -> bool:
        return self._mqtt_sniffer.connected

    @property
    def mqtt_sniffer_error(self) -> str | None:
        return self._mqtt_sniffer.last_error

    def _remember_status(self, packet: dict[str, Any], local_node: int | None) -> None:
        """Wiadomość statusu węzła: moduł Status Message rozgłasza ją pakietem NODE_STATUS_APP.

        Zapamiętujemy ostatni tekst od każdego węzła (także z MQTT — treść statusu nie zależy
        od drogi w eterze). Pusty tekst znaczy, że węzeł wyczyścił status, więc też go zapisujemy.
        Własnej bramki nie słuchamy: jej status jest w konfiguracji modułu.
        """
        decoded = packet.get("decoded")
        if not isinstance(decoded, dict) or decoded.get("portnum") not in ("NODE_STATUS_APP", NODE_STATUS_PORT):
            return
        sender = packet.get("from")
        if not isinstance(sender, int) or sender == local_node:
            return
        try:
            message = mesh_pb2.StatusMessage()
            message.ParseFromString(base64.b64decode(decoded.get("payload") or ""))
        except (binascii.Error, ValueError, TypeError):
            return
        except Exception:  # noqa: BLE001 - uszkodzony albo obcy pakiet nie może zatrzymać przetwarzania reszty
            return
        text = message.status.strip()
        now = _now_ms()
        state = self._node_state.setdefault(str(sender), {})
        previous = state.get("status") or {}
        state["status"] = {"text": text, "ts": now}
        # Ten sam tekst powtarzany co jakiś czas nie jest wart zapisu na dysk częściej niż raz na minutę.
        if previous.get("text") != text or now - previous.get("ts", 0) >= 60_000:  # noqa: PLR2004
            self._schedule_save()

    def _remember_pax(self, packet: dict[str, Any]) -> None:
        """Licznik PAX przychodzi własnym portem, nie jako telemetria — historię zbieramy z pakietów."""
        decoded = packet.get("decoded")
        if not isinstance(decoded, dict) or decoded.get("portnum") != "PAXCOUNTER_APP":
            return
        sender = packet.get("from")
        if not isinstance(sender, int):
            return
        try:
            message = paxcount_pb2.Paxcount()
            message.ParseFromString(base64.b64decode(decoded.get("payload") or ""))
        except Exception:  # noqa: BLE001 - uszkodzony pakiet nie może zatrzymać przetwarzania reszty
            return
        # puste pole to samo zapytanie o PAX, nie odczyt
        if not (message.wifi or message.ble or message.uptime):
            return
        data = {"wifi": message.wifi, "ble": message.ble}
        state = self._node_state.setdefault(str(sender), {})
        state.setdefault("telemetry", {})["paxcounter"] = {"ts": _now_ms(), "data": data}
        self._record_node_point(sender, "paxcounter", {**data, "uptime": message.uptime})

    def _remember_traceroute(self, packet: dict[str, Any], local_node: int | None) -> None:
        """Trasy, o które nie prosił panel: ktoś sprawdził trasę do nas albo przyszła cudza odpowiedź."""
        decoded = packet.get("decoded")
        if not isinstance(decoded, dict) or decoded.get("portnum") != "TRACEROUTE_APP":
            return
        sender = packet.get("from")
        if local_node is None or packet.get("to") != local_node or not isinstance(sender, int) or sender == local_node:
            return
        traced_by = bool(decoded.get("wantResponse"))
        if not traced_by and sender in self.traceroute_pending:
            return
        try:
            message = mesh_pb2.RouteDiscovery()
            message.ParseFromString(base64.b64decode(decoded.get("payload") or ""))
        except Exception:  # noqa: BLE001 - uszkodzony pakiet nie może zatrzymać przetwarzania reszty
            return
        route = normalize_traceroute(
            MessageToDict(message),
            origin=sender if traced_by else local_node,
            destination=local_node if traced_by else sender,
        )
        self.add_traceroute(sender, route, kind="traced_by" if traced_by else "observed")

    def note_neighbor_request(self, node_id: int) -> None:
        """Ręczna prośba o sąsiadów — historia odróżnia ją od list odebranych same z siebie."""
        self._record_node_point(node_id, "neighbor_request", {}, thin=False)

    def _remember_key(self, packet: dict[str, Any], local_node: int | None) -> None:
        """NODEINFO_APP: zapamiętaj pierwszy klucz publiczny węzła i oznacz, gdy później przyjdzie inny.

        Zmieniony klucz to sygnał ostrzegawczy (podszywanie się albo węzeł po resecie): wiadomości
        szyfrowane kluczem się nie odszyfrują. Flaga zostaje do usunięcia węzła z bazy.
        """
        decoded = packet.get("decoded")
        sender = packet.get("from")
        if not isinstance(decoded, dict) or decoded.get("portnum") != "NODEINFO_APP":
            return
        if not isinstance(sender, int) or sender == local_node:
            return
        try:
            user = mesh_pb2.User()
            user.ParseFromString(base64.b64decode(decoded.get("payload") or ""))
        except Exception:  # noqa: BLE001 - uszkodzony albo obcy pakiet nie może zatrzymać przetwarzania reszty
            return
        if len(user.public_key) != KEY_LENGTH:
            return
        key = base64.b64encode(user.public_key).decode()
        state = self._node_state.setdefault(str(sender), {})
        known = state.get("public_key")
        if known is None:
            state["public_key"] = key
            self._schedule_save()
        elif known != key and not state.get("key_mismatch"):
            state["key_mismatch"] = True
            state["new_public_key"] = key
            self._schedule_save()

    def key_mismatch_nodes(self) -> set[int]:
        """Węzły, u których klucz publiczny zmienił się od pierwszego zapamiętanego."""
        result: set[int] = set()
        for node_id, state in self._node_state.items():
            if state.get("key_mismatch"):
                try:
                    result.add(int(node_id))
                except ValueError:
                    continue
        return result

    def _untrack_removed(self, node_ids: Iterable[int]) -> None:
        """Węzły usunięte z radia znikają też z listy śledzonych — bez osieroconych encji i błędów.

        Zmiana samej listy śledzonych węzłów jest stosowana na żywo, bez rozłączania z radiem.
        """
        removed = set(node_ids)
        if not removed:
            return
        tracked = list(self._entry.options.get(CONF_OPTION_FILTER_NODES, []))
        remaining = [el for el in tracked if el.get("id") not in removed]
        if len(remaining) == len(tracked):
            self._remove_devices(removed)
            return
        # Zapamiętaj je na czas oczekiwania: jeśli węzeł wróci, zbieranie danych wznowi się samo.
        for el in tracked:
            if el.get("id") in removed:
                self.removed_tracked[str(el["id"])] = {"name": el.get("name"), "ts": time.time()}
        self._schedule_save()
        LOGGER.info("Czyszczenie bazy węzłów: %d usuniętych węzłów przestaje być śledzonych", len(tracked) - len(remaining))
        self._hass.config_entries.async_update_entry(
            self._entry, options={**self._entry.options, CONF_OPTION_FILTER_NODES: remaining}
        )
        self._remove_devices(removed)

    def _remove_devices(self, node_ids: set[int]) -> None:
        """Urządzenia i encje zbierania danych znikają razem z węzłem; błąd nie może zatrzymać panelu."""
        from .node_merge import remove_node_devices  # noqa: PLC0415

        try:
            remove_node_devices(self._hass, self._entry, node_ids)
        except Exception:  # noqa: BLE001
            LOGGER.warning("Nie udało się usunąć urządzeń usuniętych węzłów", exc_info=True)

    def node_removed_from_radio(self, node_ids: Iterable[int]) -> None:
        """Węzły usunięte z radia (czyszczenie albo ręcznie z panelu): przestań je zbierać bez błędów."""
        ids = list(node_ids)
        self.forget_keys(ids)
        self._untrack_removed(ids)

    def _maybe_resume_tracking(self, node_id: int) -> None:
        """Usunięty węzeł znów się odezwał w czasie oczekiwania — wróć do zbierania jego danych."""
        item = self.removed_tracked.get(str(node_id))
        if item is None:
            return
        if time.time() - float(item.get("ts", 0)) > self.grace_days * 86400:
            self.removed_tracked.pop(str(node_id), None)
            self._schedule_save()
            return
        from .config_flow import _signature_fields  # noqa: PLC0415
        from .identity import node_identity_key  # noqa: PLC0415

        try:
            info = self._entry.runtime_data.client.interface.nodes().get(node_id)
        except Exception:  # noqa: BLE001
            return
        # z samym numerem (bez nazwy i klucza) czekamy, aż się przedstawi — inaczej wróciłby jako nowe urządzenie
        if info is None or is_placeholder_user(node_id, info.get("user", {})):
            return
        tracked = list(self._entry.options.get(CONF_OPTION_FILTER_NODES, []))
        if all(el.get("id") != node_id for el in tracked):
            tracked.append(
                {
                    "id": node_id,
                    "name": info.get("user", {}).get("longName") or item.get("name") or f"!{node_id:08x}",
                    "identity_key": node_identity_key(node_id, info),
                    **_signature_fields(info),
                }
            )
            LOGGER.info("Węzeł %d wrócił w czasie oczekiwania — zbieranie jego danych zostało wznowione", node_id)
            self._hass.config_entries.async_update_entry(
                self._entry, options={**self._entry.options, CONF_OPTION_FILTER_NODES: tracked}
            )
        self.removed_tracked.pop(str(node_id), None)
        self._schedule_save()

    def forget_keys(self, node_ids: Iterable[int]) -> None:
        """Po usunięciu węzła z radia zapomnij jego klucz — nowy zacznie od zera."""
        changed = False
        for node_id in node_ids:
            state = self._node_state.get(str(node_id))
            if state and ("public_key" in state or "key_mismatch" in state):
                state.pop("public_key", None)
                state.pop("key_mismatch", None)
                state.pop("new_public_key", None)
                changed = True
        if changed:
            self._schedule_save()

    def _remember_seen(self, packet: dict[str, Any], local_node: int | None) -> None:
        """Z każdego pakietu od węzła: kiedy ostatnio dało znak życia — na dowolnym kanale.

        Baza węzłów radia nie zawsze uzupełnia czas „ostatnio słyszany” (np. dla pakietów z innego
        kanału niż główny), przez co taki węzeł wyglądał na niesłyszanego od zawsze i mieszał się
        z naprawdę starymi. Ten czas liczymy sami, z każdego pakietu, który dotarł do integracji, i
        zapisujemy na dysk — przeżywa restart.
        """
        sender = packet.get("from")
        if not isinstance(sender, int) or not sender or sender == local_node:
            return
        rx_time = packet.get("rxTime")
        # bez zaufanego zegara radio podaje 0 albo czas od swojego startu - heard_time bierze wtedy "teraz"
        seen = heard_time(rx_time)
        if self.removed_tracked:
            self._maybe_resume_tracking(sender)
        state = self._node_state.setdefault(str(sender), {})
        previous = state.get("seen") or 0
        if seen <= previous:
            return
        state["seen"] = seen
        # Czas zmienia się z każdym pakietem, więc na dysk idzie nie częściej niż raz na minutę.
        if seen - previous >= 60:  # noqa: PLR2004
            self._schedule_save()

    def _remember_heard(self, packet: dict[str, Any], local_node: int | None) -> None:
        """Zanotuj, w której godzinie słyszeliśmy węzeł (do „Urządzeń w okresie” w panelu)."""
        sender = packet.get("from")
        if not isinstance(sender, int) or not sender:
            return
        hour = int(heard_time(packet.get("rxTime")) // 3600)
        oldest = int(time.time() // 3600) - self.retention_days * 24
        if hour < oldest:
            return
        nums = self._heard.get(hour)
        if nums is None:
            nums = self._heard[hour] = set()
            for stale in [h for h in self._heard if h < oldest]:
                del self._heard[stale]
            self._schedule_save()
        if sender != local_node and sender not in nums:
            nums.add(sender)
            self._schedule_save()

    def heard_hours(self) -> list[list[Any]]:
        """Godziny z nasłuchem w czasie trzymania historii: [[godzina, [węzły]], …]."""
        oldest = int(time.time() // 3600) - self.retention_days * 24
        return [[hour, sorted(nums)] for hour, nums in sorted(self._heard.items()) if hour >= oldest]

    def seen_at(self, node_id: int) -> int | None:
        """Czas (sekundy epoki) ostatniego pakietu od węzła, jaki widziała integracja."""
        value = (self._node_state.get(str(node_id)) or {}).get("seen")
        # starsze wersje potrafiły zapisać czas od startu radia zamiast daty — to nie jest informacja
        return int(value) if isinstance(value, int | float) and value >= EARLIEST_VALID_TIME else None

    def last_heard(self, node_id: int, db_value: Any) -> Any:
        """Późniejszy z dwóch czasów: z bazy węzłów radia i z własnej obserwacji pakietów."""
        seen = self.seen_at(node_id)
        valid = isinstance(db_value, int | float) and db_value >= EARLIEST_VALID_TIME
        if seen is None:
            return db_value if valid else None
        return max(seen, int(db_value)) if valid else seen

    def overlay_last_heard(self, nodes: Mapping[int, Mapping[str, Any]]) -> dict[int, Mapping[str, Any]]:
        """Baza węzłów z lastHeard podniesionym do ostatniego widzianego pakietu (do czyszczenia bazy)."""
        result: dict[int, Mapping[str, Any]] = {}
        for node_id, node in nodes.items():
            merged = self.last_heard(node_id, node.get("lastHeard"))
            result[node_id] = node if merged == node.get("lastHeard") else {**node, "lastHeard": merged}
        return result

    def _remember_via(self, packet: dict[str, Any], local_node: int | None) -> None:
        """Z każdego pakietu od węzła: droga (przekaźnik, skoki) i sygnał (SNR, RSSI).

        Firmware podaje przekaźnik jako sam ostatni bajt numeru węzła
        (relay_node), więc nazwę dobiera dopiero panel. Pakiety z MQTT i własne
        pomijamy — nie przeszły przez radio, więc nie mówią nic o drodze w eterze.
        """
        sender = packet.get("from")
        if not isinstance(sender, int) or sender == local_node or packet.get("viaMqtt"):
            return
        hop_start = packet.get("hopStart")
        hop_limit = packet.get("hopLimit")
        hops = (
            hop_start - hop_limit
            if isinstance(hop_start, int) and isinstance(hop_limit, int) and 0 < hop_start and hop_limit <= hop_start
            else None
        )
        snr = packet.get("rxSnr")
        rssi = packet.get("rxRssi")
        # 0 oznacza u firmware "brak odczytu" (proto3 nie odróżnia zera od braku)
        snr_value = float(snr) if isinstance(snr, int | float) and snr != 0 else None
        rssi_value = int(rssi) if isinstance(rssi, int | float) and rssi != 0 else None
        now = _now_ms()

        relay = packet.get("relayNode")
        if relay:
            state = self._node_state.setdefault(str(sender), {})
            previous = state.get("via") or {}
            route_changed = previous.get("relay") != relay or previous.get("hops") != hops
            state["via"] = {"relay": relay, "hops": hops, "ts": now, "snr": snr_value, "rssi": rssi_value}
            # Sygnał zmienia się z każdym pakietem, więc na dysk idzie tylko zmiana drogi
            # albo zapis nie częściej niż raz na minutę.
            if route_changed or now - previous.get("ts", 0) >= 60_000:  # noqa: PLR2004
                self._schedule_save()

        self._record_signal(sender, packet.get("id"), hops, snr_value, rssi_value, now)

    def _record_signal(  # noqa: PLR0913
        self, sender: int, packet_id: Any, hops: int | None, snr: float | None, rssi: int | None, now: int
    ) -> None:
        """Dopisz punkt do historii jakości sygnału węzła — po jednym na pakiet słyszany bezpośrednio.

        Tylko pakiety bez skoków: SNR i RSSI opisują wtedy łącze z samym węzłem. Po skokach
        mierzymy odcinek do przekaźnika, który nie mówi nic o tym węźle, więc takich pakietów
        nie zapisujemy (podobnie jak tych bez informacji o skokach).
        """
        if hops != 0 or (snr is None and rssi is None):
            return
        # Ten sam pakiet może przyjść dwa razy (kopia ze sniffera) — liczymy go raz.
        if isinstance(packet_id, int) and self._signal_last_id.get(sender) == packet_id:
            return
        if isinstance(packet_id, int):
            self._signal_last_id[sender] = packet_id
        self._record_node_point(sender, "signal", {"snr": snr, "rssi": rssi}, persist=False)
        if now - self._signal_saved_at >= SIGNAL_SAVE_INTERVAL_MS:
            self._signal_saved_at = now
            self._schedule_save()

    def remember_gateway_position(self, position: dict[str, Any] | None) -> bool:
        """Zapisz dobrą pozycję bramki; pustej/niepoprawnej nie przyjmujemy (nie nadpisuje dobrej)."""
        normalized = normalize_position(position)
        if normalized is None:
            return False
        current = self.gateway_position or {}
        if all(current.get(k) == normalized.get(k) for k in ("latitude", "longitude", "altitude")):
            return False
        self.gateway_position = {**normalized, "saved_at": _now_ms()}
        self._schedule_save()
        return True

    def _sync_gateway_position(self) -> None:
        """Dociągnij pozycję bramki z łącza (baza węzłów / pakiety / pozycja stała) do zapisu."""
        client = getattr(getattr(self._entry, "runtime_data", None), "client", None)
        if client is None:
            return
        try:
            position, source = client.get_gateway_position(None)
        except Exception:  # noqa: BLE001 - pozycja jest best-effort
            return
        if position is not None and source != "persisted":
            self.remember_gateway_position(position)
        self._note_gateway_position_empty(client)

    def _note_gateway_position_empty(self, client: Any) -> None:
        """Gdy radio zgłasza stałą pozycję, a nie podaje współrzędnych — zapisz to w historii (raz na zmianę)."""
        try:
            interface = client.interface
            gateway_num = interface.my_node_num()
            if gateway_num is None or not interface.connected_node_ready_for_position():
                return
            if interface.connected_node_fixed_position() is not None:
                return
            series = self._node_history.get(str(gateway_num), {}).get("position", [])
            if series and series[-1].get("empty"):
                return
            self._record_node_point(gateway_num, "position", {"latitude": None, "longitude": None, "altitude": None, "empty": True})
        except Exception:  # noqa: BLE001 - best-effort
            LOGGER.debug("Nie udało się zapisać pustej pozycji w historii", exc_info=True)

    @callback
    def _handle_position(self, event: Event) -> None:
        node_id = event.data.get(ATTR_EVENT_MESHTASTIC_API_NODE)
        data = event.data.get(ATTR_EVENT_MESHTASTIC_API_DATA)
        gateway_node = getattr(getattr(self._entry, "runtime_data", None), "gateway_node", None) or {}
        if node_id is not None and node_id == gateway_node.get("num") and isinstance(data, dict):
            self.remember_gateway_position(data)
        if node_id is None or not data or "latitude" not in data:
            return
        self._record_node_point(
            node_id,
            "position",
            {
                "latitude": data.get("latitude"),
                "longitude": data.get("longitude"),
                "altitude": data.get("altitude"),
                # dodatki do listy pozycji; nazwy z pakietu, zapisujemy tylko to, co węzeł przysłał
                **{key: data[key] for key in ("satsInView", "groundSpeed", "groundTrack") if data.get(key) is not None},
            },
        )

    def _gateway_num(self) -> Any:
        gateway_node = getattr(getattr(self._entry, "runtime_data", None), "gateway_node", None) or {}
        return gateway_node.get("num")

    def _record_node_point(
        self, node_id: Any, kind: str, point: dict[str, Any], *, persist: bool = True, thin: bool = True
    ) -> None:
        series = self._node_history.setdefault(str(node_id), {}).setdefault(kind, [])
        now = _now_ms()
        if series and not point.get("empty"):
            gap = 0
            if kind == "signal":
                gap = SIGNAL_HISTORY_MIN_GAP_MS
            elif thin and node_id is not None and node_id == self._gateway_num():
                gap = self._own_gap_ms()
            if gap and now - int(series[-1].get("ts", 0)) < gap:
                return
        series.append({"ts": now, **point})
        cutoff = now - self.retention_days * DAY_MS
        max_points = max(MAX_NODE_HISTORY_POINTS, self.retention_days * 300)
        drop = 0
        while drop < len(series) - 1 and int(series[drop].get("ts", 0)) < cutoff:
            drop += 1
        if len(series) - drop > max_points:
            drop = len(series) - max_points
        if drop:
            del series[:drop]
        if persist:
            self._schedule_save()

    def node_history(self, node_id: int, kind: str, limit: int | None = None) -> list[dict[str, Any]]:
        series = self._node_history.get(str(node_id), {}).get(kind, [])
        if limit is None or limit >= len(series):
            return list(series)
        return series[-limit:]

    # Zdrowie sieci: z której serii i którego pola bierzemy małe wykresy przy węzłach.
    # (rodzaj historii, pole, czy to licznik, z którego liczymy przyrosty)
    HEALTH_SPARK_SOURCES: dict[str, tuple[str, str, bool]] = {
        "power": ("device_metrics", "batteryLevel", False),
        "signal": ("signal", "snr", False),
        "ether": ("device_metrics", "channelUtilization", False),
        "environment": ("environment_metrics", "temperature", False),
        "resources": ("local_stats_extended", "cpuUsagePercent", False),
        "traffic": ("local_stats", "numPacketsRx", True),
        "neighbors": ("neighbor_count", "count", False),
    }

    def health_sparklines(self, metric: str, since_ms: int, buckets: int = 24) -> dict[str, dict[str, Any]]:
        """Dla każdego węzła: ostatnia wartość i ``buckets`` uśrednionych próbek od ``since_ms`` (None = brak danych)."""
        source = self.HEALTH_SPARK_SOURCES.get(metric)
        if source is None:
            return {}
        kind, field, counter = source
        now = _now_ms()
        span = max(1, now - since_ms)
        out: dict[str, dict[str, Any]] = {}
        for node_id, kinds in self._node_history.items():
            series = kinds.get(kind) or []
            values = [(int(p.get("ts", 0)), p.get(field)) for p in series if isinstance(p.get(field), (int, float))]
            if not values:
                continue
            last = values[-1][1]
            if counter:
                # licznik rośnie, więc rysujemy przyrosty; reset po restarcie węzła pomijamy
                values = [
                    (values[i][0], max(0, values[i][1] - values[i - 1][1]))
                    for i in range(1, len(values))
                    if values[i][1] >= values[i - 1][1]
                ]
            sums = [0.0] * buckets
            counts = [0] * buckets
            for ts, value in values:
                if ts < since_ms:
                    continue
                index = min(buckets - 1, max(0, int((ts - since_ms) * buckets / span)))
                sums[index] += value
                counts[index] += 1
            line = [
                (round(sums[i], 2) if counter else round(sums[i] / counts[i], 2)) if counts[i] else None
                for i in range(buckets)
            ]
            out[node_id] = {"last": last, "values": line}
        return out

    def _remember_signed(self, node_id: Any, signed: Any) -> None:
        if node_id is None or signed is None:
            return
        state = self._node_state.setdefault(str(node_id), {})
        if state.get("signed") == bool(signed):
            return
        state["signed"] = bool(signed)
        self._schedule_save()

    def add_traceroute(self, node_id: int, route: dict[str, Any], **extra: Any) -> None:
        """Zachowaj wynik traceroute, żeby przeżył restart integracji."""
        entries = self._traceroutes.setdefault(str(node_id), [])
        entries.append({"ts": _now_ms(), "route": route, **extra})
        if len(entries) > MAX_TRACEROUTES_PER_NODE:
            del entries[: len(entries) - MAX_TRACEROUTES_PER_NODE]
        self._schedule_save()

    def traceroutes(self, node_id: int) -> list[dict[str, Any]]:
        return list(self._traceroutes.get(str(node_id), []))

    # ── szeregi czasowe ─────────────────────────────────────────────────

    @callback
    def _sample_gateway(self, _now: Any = None) -> None:
        """
        Dopisz próbkę telemetrii bramki do wykresów na karcie Radio.

        Panel nie zależy od zbierania danych: koordynator ma tylko węzły wybrane do zbierania, więc bez
        nich (np. drugie radio) wykresy były puste. Bierzemy więc to, co przyszło z samego radia.
        """
        self._sync_gateway_position()
        data = getattr(self._entry, "runtime_data", None)
        if data is None:
            return

        gateway_node = data.gateway_node or {}
        node_id = gateway_node.get("num")
        if node_id is None:
            return

        node_data = (data.coordinator.data or {}).get(node_id) or {}
        saved = self._node_state.get(str(node_id), {}).get("telemetry", {})
        oldest = _now_ms() - _SAMPLE_MAX_AGE_MS

        def current(key: str) -> dict[str, Any]:
            entry = saved.get(key) or {}
            if entry.get("ts", 0) >= oldest:
                return entry.get("data") or {}
            return node_data.get(key) or {}

        local_stats = {**current("localStats"), **current("localStatsExtended")}
        # zajętość kanału i pasma są też w LocalStats, gdy radio nie przysłało metryk urządzenia
        device_metrics = {**local_stats, **current("deviceMetrics")}

        point: dict[str, Any] = {"ts": _now_ms()}
        for key, source, field in (
            ("channel_utilization", device_metrics, "channelUtilization"),
            ("air_util_tx", device_metrics, "airUtilTx"),
            ("packets_tx", local_stats, "numPacketsTx"),
            ("packets_rx", local_stats, "numPacketsRx"),
            ("packets_rx_bad", local_stats, "numPacketsRxBad"),
        ):
            value = source.get(field)
            if value is not None:
                point[key] = value

        if len(point) == 1:
            return
        if self._timeseries and point["ts"] - int(self._timeseries[-1].get("ts", 0)) < self._own_gap_ms():
            return

        self._timeseries.append(point)
        if len(self._timeseries) > MAX_TIMESERIES_POINTS:
            del self._timeseries[: len(self._timeseries) - MAX_TIMESERIES_POINTS]
        self._schedule_save()


async def async_setup_store(hass: HomeAssistant, entry: MeshtasticConfigEntry) -> PanelStore:
    store = PanelStore(hass, entry)
    await store.async_load()
    store.async_start()
    _STORES[entry.entry_id] = store
    return store


async def async_unload_store(entry_id: str) -> None:
    store = _STORES.pop(entry_id, None)
    if store is not None:
        await store.async_stop()


def get_store(entry_id: str) -> PanelStore | None:
    return _STORES.get(entry_id)

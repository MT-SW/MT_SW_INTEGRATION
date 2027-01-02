# SPDX-FileCopyrightText: 2024-2025 Pascal Brogle @broglep
#
# SPDX-License-Identifier: MIT

import asyncio
import base64
import contextlib
import datetime
import enum
import functools
import itertools
import random
import time
from collections import defaultdict, deque
from collections.abc import AsyncIterator, Awaitable, Callable, Iterable, Mapping, MutableMapping
from dataclasses import dataclass
from pathlib import Path
from types import MappingProxyType, TracebackType
from typing import (
    Any,
    ClassVar,
    Optional,
    Self,
)

from homeassistant.util.ssl import get_default_context

try:
    import aiomqtt
    from aiomqtt import MqttError

    _has_aiomqtt = True
except ImportError:
    _has_aiomqtt = False
import google
from google.protobuf.json_format import ParseDict
from google.protobuf.message import Message

from .connection import (
    ClientApiConnection,
    ClientApiConnectionPacketStreamListener,
    ClientApiNotConnectedError,
)
from .const import LOGGER, UNDEFINED
from .errors import MeshInterfaceRequestError, MeshRoutingError, MeshtasticError
from . import gateway_position as gwpos
from .packet import DatabaseNodeInfoPacket, FullNodeInfoPacket, NODE_MARK_DEFAULTS, Packet, heard_time
from .protobuf import (
    admin_pb2,
    channel_pb2,
    config_pb2,
    connection_status_pb2,
    device_ui_pb2,
    localonly_pb2,
    mesh_pb2,
    module_config_pb2,
    mqtt_pb2,
    paxcount_pb2,
    portnums_pb2,
    remote_hardware_pb2,
    telemetry_pb2,
)
from .protobuf.mesh_pb2 import MeshPacket
from .redact import safe_repr
from .telemetry_ext import message_to_dict, telemetry_to_dict


# odczyty, które węzeł sam nadesłał (w odróżnieniu od nazw i znaczników)
PEER_READING_FIELDS = (
    "position",
    "deviceMetrics",
    "environmentMetrics",
    "localStats",
    "localStatsExtended",
    "powerMetrics",
    "airQualityMetrics",
    "hostMetrics",
    "healthMetrics",
    "neighborInfo",
    "snr",
    "hopsAway",
    "viaMqtt",
    "lastHeard",
)


def drop_readings_of_previous_peer(node: MutableMapping[str, Any], user: Mapping[str, Any] | None) -> bool:
    """Inny klucz pod tym samym numerem to inne urządzenie: odczytów poprzedniego mu nie zostawiamy."""
    old_key = (node.get("user") or {}).get("publicKey")
    new_key = (user or {}).get("publicKey")
    if not old_key or not new_key or old_key == new_key:
        return False
    for name in PEER_READING_FIELDS:
        node.pop(name, None)
    return True


class MeshInterfaceError(MeshtasticError):
    def __init__(self, message: str) -> None:
        super().__init__(message)


@dataclass
class MeshNode:
    id: int
    user_id: str
    short_name: str
    long_name: str

    @staticmethod
    def stub_node(node_id: int) -> "MeshNode":
        user_id = f"!{node_id:08x}"
        return MeshNode(
            id=node_id, user_id=user_id, short_name=f"{user_id[-4:]}", long_name=f"Meshtastic {user_id[-4:]}"
        )


@dataclass
class MeshChannel:
    index: int
    name: str


def _normalize_user_dict(user: MutableMapping[str, Any], node_num: int) -> None:
    """Fill in missing longName/shortName on a partial NodeInfo update.

    A NodeInfo announcement doesn't always carry every user field (e.g. a
    macaddr-only announcement from a bridge/multi-client source) - and since
    node database merges replace the whole "user" sub-dict wholesale, an
    incomplete update can wipe out the safe defaults _create_db_node already
    set, leaving longName/shortName missing and crashing anything that reads
    them directly (config_flow's node picker, find_node's MeshNode).
    """
    presumptive_id = f"!{node_num:08x}"
    if not user.get("id"):
        user["id"] = presumptive_id
    if not user.get("shortName"):
        user["shortName"] = user["id"][-4:]
    if not user.get("longName"):
        user["longName"] = f"Meshtastic {user['id'][-4:]}"


def process_while_running(f):  # noqa: ANN001, ANN201
    @functools.wraps(f)
    async def wrapper(self: "MeshInterface") -> None:
        while self.is_running:
            try:
                self._logger.debug("Processing while running starting, function: %s", f.__name__)
                await f(self)
            except asyncio.CancelledError:
                self._logger.debug("Processing while running, aborting, function: %s", f.__name__)
                raise
            except Exception:  # noqa: BLE001
                self._logger.debug(
                    "Processing while running failed, restarting soon, function: %s", f.__name__, exc_info=True
                )
                try:
                    await asyncio.sleep(5)
                except asyncio.CancelledError:
                    self._logger.debug("Processing cancelled, aborting, function: %s", f.__name__)
                    break
                self._logger.debug("Resuming processing while running, function: %s", f.__name__)
        self._logger.debug("Processing while running ended, function: %s", f.__name__)

    return wrapper


class TelemetryType(enum.StrEnum):
    DEVICE_METRICS = "device_metrics"
    ENVIRONMENT_METRICS = "environment_metrics"
    POWER_METRICS = "power_metrics"
    AIR_QUALITY_METRICS = "air_quality_metrics"
    HOST_METRICS = "host_metrics"
    LOCAL_STATS = "local_stats"


class MeshInterface:
    PKC_CHANNEL_INDEX = 8

    BROADCAST_NUM: int = 0xFFFFFFFF
    BROADCAST_ADDR = "^all"

    def __init__(  # noqa: PLR0913
        self,
        connection: "ClientApiConnection",
        *,
        debug_out: bool = False,
        no_proto: bool = False,
        no_nodes: bool = False,
        heartbeat_interval: datetime.timedelta | None = None,
        acknowledgement_timeout: datetime.timedelta | None = None,
        response_timeout: datetime.timedelta | None = None,
        enable_mqtt_proxy: bool = True,
    ) -> None:
        self._logger = LOGGER.getChild(self.__class__.__name__)
        self._connection = connection
        # Ostatni „prawdziwy” pakiet z radia (nie QueueStatus). Po restarcie radia
        # na porcie szeregowym port zostaje otwarty, heartbeaty dalej dostają
        # odpowiedź, ale radio nie wysyła już pakietów, dopóki klient nie
        # poprosi od nowa o konfigurację — patrz _session_probe().
        self._last_mesh_rx = time.monotonic()
        self._session_probe_task: asyncio.Task | None = None
        with contextlib.suppress(AttributeError):
            connection.set_restart_hint_callback(self._on_restart_hint)
        # Odbiorcy rekordów logu firmware (FromRadio.log_record) — np. panel „Debugowanie”.
        self._log_record_listeners: list[Callable[[mesh_pb2.LogRecord], None]] = []
        with contextlib.suppress(AttributeError):
            # Bluetooth przesyła logi osobną charakterystyką, nie strumieniem FromRadio.
            connection.set_log_record_callback(self._emit_log_record)
        self._is_running = asyncio.Event()
        self._is_stopped = asyncio.Event()

        self.debug_out = debug_out
        self.no_nodes = no_nodes
        # Lista węzłów dociąga się po starcie (jak w aplikacji); liczniki do logu, gdy radio nie zdąży.
        self._node_db_ready = asyncio.Event()
        self._node_infos_received = 0
        self._config_packets: dict[str, int] = {}
        self.no_proto = no_proto

        self._connected_node_config_lock = asyncio.Lock()
        self._connected_node_info: mesh_pb2.MyNodeInfo | None = None
        self._connected_node_metadata: mesh_pb2.DeviceMetadata | None = None
        self._connected_node_channels: list[channel_pb2.Channel] | None = None
        self._connected_node_queue_status: mesh_pb2.QueueStatus | None = None
        self._connected_node_local_config = localonly_pb2.LocalConfig()
        self._connected_node_module_config = localonly_pb2.LocalModuleConfig()
        # ustawienia ekranu dotykowego (DeviceUIConfig) — przychodzą osobno, nie w LocalConfig
        self._connected_node_device_ui: device_ui_pb2.DeviceUIConfig | None = None
        # gotowe wiadomości (moduł Canned Message) — trzymane w radiu poza configiem
        self._canned_messages: str | None = None
        # spis plików w pamięci radia (nazwa → bajty), przychodzi razem z konfiguracją
        self._connected_node_files: dict[str, int] = {}
        # klucze sesji administratora zdalnych węzłów: węzeł → (klucz, czas pobrania z zegara monotonicznego)
        self._admin_sessions: dict[int, tuple[bytes, float]] = {}
        self._admin_session_locks: dict[int, asyncio.Lock] = {}
        self._remote_metadata: dict[int, dict[str, Any]] = {}

        self._connected_node_ready = asyncio.Event()

        self._heartbeat_interval_s = 600 if heartbeat_interval is None else heartbeat_interval.total_seconds()

        self._ack_timeout = 30.0 if acknowledgement_timeout is None else acknowledgement_timeout.total_seconds()
        self._response_timeout = 60.0 if response_timeout is None else response_timeout.total_seconds()

        self._node_database: dict[int, dict[str, Any]] = {}
        # Pozycja własnego węzła z innych źródeł niż baza węzłów (patrz gateway_position.py).
        # Celowo poza _node_database: baza jest zerowana w _start_config(), a radio nie
        # odsyła nam własnych rozgłoszeń, więc ta pozycja nie wróciłaby sama.
        self._own_position: dict[str, Any] | None = None
        self._fixed_position_hint: dict[str, Any] | None = None
        self._queue: asyncio.Queue = asyncio.Queue()

        # Cached config-phase FromRadio bytes (my_info, metadata, channel, node_info,
        # config, moduleConfig), replayed to a second proxy client's own want_config
        # request instead of forwarding it to the device — a second full config dump is
        # expensive for a memory-constrained device to generate twice. Keyed per logical
        # item (e.g. per channel index / per node num) so a warm reconnect's minimal
        # config (which doesn't resend node_info) can't wipe out entries it didn't
        # refresh — only a full fetch (_start_config) clears this, same as
        # _node_database. Stored as raw bytes (not reconstructed) so replay can't
        # introduce any protocol mismatch versus what the device actually sent.
        self._config_reply_cache: dict[tuple, bytes] = {}
        self._config_reply_cache_complete = False

        self._processing_tasks: set[asyncio.Task] = set()
        self._background_tasks: set[asyncio.Task] = set()

        self._reconnect_lock = asyncio.Lock()
        self._reconnect_done = asyncio.Event()
        self._listen_lock = asyncio.Lock()

        self._packet_stream_listeners: list[ClientApiConnectionPacketStreamListener] = []
        self._app_listeners: dict[portnums_pb2.PortNum, list[Callable[[MeshNode, Packet], Awaitable[None]]]] = (
            defaultdict(list)
        )
        self._previous_reconnects = deque(maxlen=10)

        # Słuchacze zmian lokalnej bazy węzłów i stanu łącza — zwykłe funkcje
        # (nie korutyny), wołane synchronicznie w pętli zdarzeń. Karmią panel
        # na żywo, niezależnie od koordynatora statystyk.
        self._node_change_listeners: list[Callable[[int | None], None]] = []
        self._connection_state_listeners: list[Callable[[str], None]] = []
        self._link_up = False
        # od kiedy łącze jest zerwane i kiedy strażnik ostatnio je „kopnął”
        self._link_down_since = time.monotonic()
        self._last_watchdog_kick = 0.0
        self._last_reconnect_attempt = 0.0
        self._last_reboot_count: int | None = None
        self._full_resync_task: asyncio.Task | None = None
        # Strażnik martwego połączenia włącza się dopiero, gdy radio
        # potwierdzi, że odpowiada na heartbeat (QueueStatus) — starsze
        # firmware tego nie robią i przy nich strażnik byłby szkodliwy.
        self._heartbeat_replies_confirmed = False

        # MQTT client for persistent connection
        self._pause_until = 0.0
        self._last_client_notification: tuple[float, str] | None = None
        self._mqtt_proxy_enabled = enable_mqtt_proxy
        if self._mqtt_proxy_enabled and not _has_aiomqtt:
            self._logger.warning("Could not enable MQTT proxy because aiomqtt is not installed")
            self._mqtt_proxy_enabled = False

        if self._mqtt_proxy_enabled:
            self._mqtt_client: aiomqtt.Client | None = None
            self._mqtt_connected = False
            self._mqtt_connection_task: asyncio.Task | None = None
            self._mqtt_config: dict[str, str] | None = None

    def add_packet_app_listener(
        self,
        packet_type: portnums_pb2.PortNum,
        callback: Callable[[MeshNode, Message | Packet | dict], Awaitable[None]],
        *,
        as_dict: bool = False,
        as_packet: bool = False,
    ) -> Callable[[], None]:
        if as_dict and as_packet:
            msg = "as_dict and as_packet are mutually exclusive"
            raise ValueError(msg)

        async def wrapper(node: MeshNode, source: Packet) -> None:
            if as_dict:
                await callback(node, message_to_dict(source.app_payload))
            elif as_packet:
                await callback(node, source)
            else:
                await callback(node, source.app_payload)

        self._app_listeners[packet_type].append(wrapper)
        return lambda: self._app_listeners[packet_type].remove(wrapper)

    def add_node_change_listener(self, callback: Callable[[int | None], None]) -> Callable[[], None]:
        """Wołane z numerem węzła po każdej zmianie jego wpisu (None = cała baza wczytana od nowa)."""
        self._node_change_listeners.append(callback)
        return lambda: self._remove_listener(self._node_change_listeners, callback)

    def add_connection_state_listener(self, callback: Callable[[str], None]) -> Callable[[], None]:
        """Wołane ze stanem łącza: "connected", "disconnected", "stopped"."""
        self._connection_state_listeners.append(callback)
        return lambda: self._remove_listener(self._connection_state_listeners, callback)

    def add_log_record_listener(self, callback: Callable[[mesh_pb2.LogRecord], None]) -> Callable[[], None]:
        """Wołane z każdym rekordem logu, który radio wyśle (LogRecord z firmware)."""
        self._log_record_listeners.append(callback)
        return lambda: self._remove_listener(self._log_record_listeners, callback)

    def _emit_log_record(self, record: mesh_pb2.LogRecord) -> None:
        for listener in list(self._log_record_listeners):
            try:
                listener(record)
            except Exception:  # noqa: BLE001
                self._logger.debug("Log record listener failed", exc_info=True)

    async def set_log_collection(self, enabled: bool) -> None:  # noqa: FBT001
        """Włącz/wyłącz odbiór logów po Bluetooth (subskrypcja charakterystyki logów).

        Po TCP i USB logi przychodzą w zwykłym strumieniu FromRadio i nic nie trzeba
        przełączać — tam o wysyłaniu decyduje wyłącznie ustawienie radia.
        """
        setter = getattr(self._connection, "set_log_notifications", None)
        if setter is not None:
            await setter(enabled)

    @staticmethod
    def _remove_listener(listeners: list, callback: Callable) -> None:
        with contextlib.suppress(ValueError):
            listeners.remove(callback)

    def _emit_node_changed(self, node_id: int | None) -> None:
        for callback in list(self._node_change_listeners):
            try:
                callback(node_id)
            except Exception:  # noqa: BLE001
                self._logger.debug("Node change listener failed", exc_info=True)

    def _set_link_state(self, state: str) -> None:
        was_up = self._link_up
        self._link_up = state == "connected"
        if was_up and not self._link_up:
            self._link_down_since = time.monotonic()
        for callback in list(self._connection_state_listeners):
            try:
                callback(state)
            except Exception:  # noqa: BLE001
                self._logger.debug("Connection state listener failed", exc_info=True)

    @property
    def link_up(self) -> bool:
        return self._link_up and self.is_running

    # ── celowe odłączenie od radia (np. na czas aktualizacji OTA robionej poza integracją) ──

    @property
    def link_paused(self) -> bool:
        return time.monotonic() < getattr(self, "_pause_until", 0.0)

    def link_pause_remaining(self) -> float:
        return max(0.0, getattr(self, "_pause_until", 0.0) - time.monotonic())

    async def pause_link(self, seconds: float) -> None:
        """Rozłącz się z radiem i nie łącz ponownie przez ``seconds`` — radio jest wtedy wolne dla innej aplikacji."""
        self._pause_until = time.monotonic() + max(1.0, float(seconds))
        self._set_link_state("paused")
        self._logger.warning("Odłączam się od radia na %.0f s (na prośbę użytkownika)", seconds)
        with contextlib.suppress(Exception):
            await self._connection.send_disconnect()
        await self._connection.force_close()
        if self._reconnect_lock.locked():
            # Akurat trwa próba ponownego łączenia — po jej zakończeniu pętla sama zamknie łącze (patrz
            # _reconnect_while_running); tu dajemy jej chwilę, żeby nie zostawić otwartego gniazda.
            for _ in range(20):
                await asyncio.sleep(0.5)
                if not self._reconnect_lock.locked():
                    break
            if self._connection.is_connected:
                await self._connection.force_close()

    async def resume_link(self) -> None:
        """Zakończ odłączenie — pętla ponownego łączenia sama wróci do radia."""
        if self.link_paused:
            self._logger.warning("Kończę odłączenie od radia — łączę ponownie")
        self._pause_until = 0.0

    async def request_reboot_ota(self, mode: int, ota_hash: bytes) -> None:
        """Poproś lokalne radio o restart do bootloadera OTA (Wi-Fi albo BLE), jak aplikacja."""
        await self._connected_node_ready.wait()
        message = admin_pb2.AdminMessage()
        message.ota_request.reboot_ota_mode = mode
        message.ota_request.ota_hash = ota_hash
        self._last_client_notification = None
        await self.send_admin_message(self._connected_node_info.my_node_num, message, ack=False)

    def last_client_notification(self) -> str | None:
        """Ostatnie powiadomienie od radia dla klienta (np. „Rebooting to WiFi OTA”)."""
        value = getattr(self, "_last_client_notification", None)
        return value[1] if value else None

    def nodes(self) -> Mapping[int, Mapping[str, Any]]:
        return MappingProxyType(self._node_database)

    def connected_node(self) -> Mapping[str, Any] | None:
        if not self._connected_node_ready.is_set():
            return None

        if self._connected_node_info is None:
            return None

        node = self._node_database.get(self._connected_node_info.my_node_num)
        if node is None:
            return node

        return MappingProxyType(node)

    def connected_node_metadata(self) -> mesh_pb2.DeviceMetadata | None:
        if not self._connected_node_ready.is_set():
            return None

        return self._connected_node_metadata

    def connected_node_channels(self) -> list[channel_pb2.Channel] | None:
        if not self._connected_node_ready.is_set():
            return None

        return self._connected_node_channels

    def connected_node_local_config(self) -> localonly_pb2.LocalConfig | None:
        if not self._connected_node_ready.is_set():
            return None
        return self._connected_node_local_config

    def connected_node_device_ui(self) -> device_ui_pb2.DeviceUIConfig | None:
        return self._connected_node_device_ui

    def connected_node_files(self) -> list[dict[str, Any]]:
        return [{"name": name, "size": size} for name, size in sorted(self._connected_node_files.items())]

    def connected_node_fixed_position(self) -> dict[str, float] | None:
        """Pozycja własnego węzła (dla formularza stałej pozycji) albo None.

        Bierze pierwszą poprawną z: bazy węzłów, ostatniego własnego pakietu, pozycji ustawionej przez nas.
        """
        with contextlib.suppress(Exception):
            sources = self.gateway_position_sources()
            node = sources.get("node") or {}
            for candidate in (node.get("position"), sources.get("own_packet"), sources.get("fixed_position")):
                normalized = gwpos.normalize_position(dict(candidate) if candidate else None)
                if normalized is not None:
                    return {
                        "latitude": normalized["latitude"],
                        "longitude": normalized["longitude"],
                        "altitude": normalized.get("altitude", 0),
                    }
        return None

    def connected_node_ready_for_position(self) -> bool:
        """True, gdy znamy konfigurację radia i wiemy, że ma ono ustawioną stałą pozycję."""
        with contextlib.suppress(Exception):
            return bool(self._connected_node_local_config.position.fixed_position)
        return False

    def own_position_known(self) -> bool:
        return self.connected_node_fixed_position() is not None

    async def refresh_own_node(self, timeout: float = 60, *, force: bool = False) -> bool:  # noqa: ASYNC109
        """Pobierz z radia ponownie pełną konfigurację (z wpisem własnego węzła) i zwróć, czy pozycja jest znana.

        Radio zna swoją pozycję (np. stałą), ale wpis własnego węzła mógł do nas nie dotrzeć
        (ponowne połączenie pobiera tylko minimalną konfigurację). Odświeżamy najwyżej raz na 30 sekund.
        """
        if self.own_position_known():
            return True
        now = time.monotonic()
        last = getattr(self, "_own_refresh_at", None)
        if not force and last is not None and now - last < 30:  # noqa: PLR2004
            return False
        self._own_refresh_at = now
        try:
            async with self._connected_node_config_lock:
                await asyncio.wait_for(self._connection.request_config(node_info_only=True), timeout=timeout)
            await asyncio.sleep(1)  # pętla główna dokończy przetwarzanie ostatnich pakietów
        except Exception:  # noqa: BLE001
            self._logger.info("Ponowne pobranie wpisu własnego węzła nie powiodło się", exc_info=True)
        known = self.own_position_known()
        self._logger.warning("Odświeżenie wpisu własnego węzła z radia: pozycja %s", "znana" if known else "nadal brak")
        return known

    def log_own_node_diagnostics(self) -> None:
        """Do logu (DEBUG): co wiemy o własnym węźle i co radio przysłało — gdy pozycji brak."""
        with contextlib.suppress(Exception):
            node = self._node_database.get(self.my_node_num()) or {}
            local_position = None
            with contextlib.suppress(Exception):
                local_position = google.protobuf.json_format.MessageToDict(self._connected_node_local_config.position)
            self._logger.debug(
                "DIAGNOSTYKA własnego węzła: num=%s, wpisów NodeInfo odebranych=%s, baza węzłów=%s, "
                "własny wpis z radia=%s, klucze wpisu w bazie=%s, position w bazie=%s, config.position=%s, "
                "pakietów POSITION_APP odebranych=%s (od własnego węzła=%s), ostatni własny pakiet=%s, "
                "pozycja ustawiona przez nas=%s",
                self.my_node_num(),
                self._node_infos_received,
                len(self._node_database),
                getattr(self, "_own_node_info_raw", "BRAK — radio nie przysłało wpisu własnego węzła"),
                sorted(node.keys()),
                node.get("position"),
                local_position,
                getattr(self, "_position_packets_seen", 0),
                getattr(self, "_own_position_packets_seen", 0),
                self._own_position,
                self._fixed_position_hint,
            )

    async def _ensure_own_position(self) -> None:
        await asyncio.sleep(20)
        if self.is_running and not self.own_position_known():
            # tak jak aplikacja: osobne żądanie samych wpisów węzłów (etap 2 uzgadniania)
            await self.refresh_own_node(timeout=30, force=True)
        if self.is_running and not self.own_position_known():
            self.log_own_node_diagnostics()
        # dopóki pozycji brak — powtarzaj diagnostykę co 10 min (najwyżej 6 razy)
        for _ in range(6):
            await asyncio.sleep(600)
            if not self.is_running or self.own_position_known():
                return
            self.log_own_node_diagnostics()

    def my_node_num(self) -> int | None:
        info = getattr(self, "_connected_node_info", None)
        return int(info.my_node_num) if info is not None else None

    def note_own_position(self, position: Mapping[str, Any] | None) -> bool:
        """Zapamiętaj pozycję własnego węzła zobaczoną na łączu (POSITION_APP / proxy MQTT).

        Zwraca True, gdy zapamiętana pozycja się zmieniła.
        """
        normalized = gwpos.normalize_position(dict(position) if position is not None else None)
        if normalized is None or normalized == self._own_position:
            return False
        self._own_position = normalized
        self._emit_node_changed(self.my_node_num())
        return True

    def note_fixed_position(self, latitude: float, longitude: float, altitude: float = 0) -> None:
        """Pozycja stała, którą sami ustawiliśmy na radiu — źródło awaryjne."""
        normalized = gwpos.normalize_position({"latitude": latitude, "longitude": longitude, "altitude": altitude})
        if normalized is not None:
            self._fixed_position_hint = normalized
            self._emit_node_changed(self.my_node_num())

    def gateway_position_sources(self) -> dict[str, Any]:
        """Surowe kandydaty na pozycję bramki (do rozwiązania i do debugowania)."""
        node = self._node_database.get(self.my_node_num()) if self.my_node_num() is not None else None
        fixed_flag = None
        with contextlib.suppress(Exception):
            fixed_flag = bool(self._connected_node_local_config.position.fixed_position)
        return {
            "node": node,
            "own_packet": self._own_position,
            "fixed_position": self._fixed_position_hint if fixed_flag is not False else None,
            "fixed_position_flag": fixed_flag,
        }

    def gateway_position(self, persisted: Mapping[str, Any] | None = None) -> tuple[dict[str, Any] | None, str | None]:
        """(pozycja, źródło) własnego węzła — patrz gwpos.resolve_gateway_position."""
        sources = self.gateway_position_sources()
        return gwpos.resolve_gateway_position(
            sources["node"], sources["own_packet"], sources["fixed_position"], dict(persisted) if persisted else None
        )

    async def get_canned_messages(self, node: int | None = None) -> str:
        """Gotowe wiadomości z radia (jedna odpowiedź admin, wynik zapamiętywany)."""
        if node is None and self._canned_messages is not None:
            return self._canned_messages
        admin_message = admin_pb2.AdminMessage()
        admin_message.get_canned_message_module_messages_request = True
        response = await self.send_admin_message_await_response(node=node, message=admin_message, timeout=10)
        text = response.app_payload.get_canned_message_module_messages_response
        if node is None:
            self._canned_messages = text
        return text

    async def get_ringtone(self) -> str:
        admin_message = admin_pb2.AdminMessage()
        admin_message.get_ringtone_request = True
        response = await self.send_admin_message_await_response(node=None, message=admin_message, timeout=10)
        return response.app_payload.get_ringtone_response

    async def play_ringtone(self) -> None:
        await self._send_admin_simple(None, play_ringtone_request=True)

    def connected_node_module_config(self) -> localonly_pb2.LocalModuleConfig | None:
        if not self._connected_node_ready.is_set():
            return None
        return self._connected_node_module_config

    def find_node(
        self,
        node_id: int | None = None,
        user_id: str | None = None,
        short_name: str | None = None,
        long_name: str | None = None,
    ) -> MeshNode | None:
        if node_id is None and user_id is None and short_name is None and long_name is None:
            msg = "Most provide node_id, user_id, short_name or long_name"
            raise ValueError(msg)

        if node_id is not None:
            node_info = self._node_database.get(node_id)
        else:

            def matches(node_info: Mapping[str, Any]) -> bool:
                if user_id is not None and node_info.get("user", {}).get("id") == user_id:
                    return True
                if short_name is not None and node_info.get("user", {}).get("shortName") == short_name:
                    return True

                return bool(long_name is not None and node_info.get("user", {}).get("longName") == long_name)

            node_info = next((node_info for node_info in self._node_database.values() if matches(node_info)), None)

        if node_info is None:
            return None

        return MeshNode(
            id=node_info["num"],
            user_id=node_info.get("user", {}).get("id") or f"!{node_info['num']:08x}",
            short_name=node_info.get("user", {}).get("shortName", ""),
            long_name=node_info.get("user", {}).get("longName", ""),
        )

    def find_channel(self, index: int | None = None, name: str | None = None) -> MeshChannel | None:
        if index is None and name is None:
            msg = "Most provide index or name"
            raise ValueError(msg)

        if self._connected_node_info is None:
            return None

        if index is not None:
            if len(self._connected_node_channels) <= index:
                return None

            channel = self._connected_node_channels[index]
            if channel.role == channel_pb2.Channel.Role.DISABLED:
                return None

            if name is not None and channel.settings.name != name:
                return None
        else:
            channel = next(
                (
                    channel_info
                    for channel_info in self._connected_node_channels
                    if channel_info.settings.name == name and channel_info.role != channel_pb2.Channel.Role.DISABLED
                ),
                None,
            )
            if channel is None:
                return None

        return MeshChannel(index=index, name=channel.settings.name)

    async def __aenter__(self) -> Self:
        await self.start()
        return self

    async def __aexit__(
        self, exc_type: type[BaseException] | None, exc: BaseException | None, tb: TracebackType | None
    ) -> None:
        await self.stop()

    async def start(self) -> None:
        await self._connection.connect()
        self._is_running.set()
        self._is_stopped.clear()

        self._processing_tasks.clear()
        self._processing_tasks.add(asyncio.create_task(self._heartbeat_loop(), name="heartbeat"))
        self._processing_tasks.add(
            asyncio.create_task(self._process_from_radio_packets_loop(), name="process_from_radio_packets")
        )

        async def get_config() -> None:
            await self._start_config()

        self._add_background_task(get_config(), name="get-config")

        if self._mqtt_proxy_enabled:
            self._add_background_task(self._init_mqtt_client(), name="init-mqtt-client")

    async def stop(self) -> None:
        if not self._is_running.is_set():
            return

        self._is_running.clear()
        self._connected_node_ready.clear()
        self._is_stopped.set()
        self._set_link_state("stopped")

        await self._close_packet_streams()
        await self._cancel_processing_tasks()
        await self._cancel_background_tasks()

        # MQTT client will be closed automatically when the context manager exits
        self._mqtt_client = None
        self._mqtt_connected = False

        with contextlib.suppress(Exception):
            await self._connection.send_disconnect()
        await self._connection.disconnect()

    async def _close_packet_streams(self) -> None:
        if not self._packet_stream_listeners:
            return

        for listener in self._packet_stream_listeners:
            listener.close()
        self._packet_stream_listeners.clear()

    async def _cancel_processing_tasks(self) -> None:
        if not self._processing_tasks:
            return

        await asyncio.wait(
            [
                asyncio.create_task(self._cancel_task(t), name=f"cancel-{t.get_name()}")
                for t in itertools.chain(self._processing_tasks, self._background_tasks)
            ]
        )
        self._processing_tasks.clear()

    async def _cancel_background_tasks(self) -> None:
        if not self._background_tasks:
            return

        await asyncio.wait(
            [asyncio.create_task(self._cancel_task(t), name=f"cancel-{t.get_name()}") for t in self._background_tasks]
        )

    async def _cancel_task(self, t: asyncio.Task) -> None:
        with contextlib.suppress(asyncio.CancelledError):
            t.cancel()
            await t

    @property
    def is_running(self) -> bool:
        return self._is_running.is_set()

    async def connected_node_ready(self) -> bool:
        await self._connected_node_ready.wait()
        return self._connected_node_ready.is_set()

    async def _init_mqtt_client(self) -> None:
        """Initialize the MQTT client if MQTT is enabled in the module config."""
        if not await self.connected_node_ready():
            self._logger.debug("Node not ready, not initializing MQTT client")
            return

        mqtt_config = self._connected_node_module_config.mqtt
        if not mqtt_config.enabled or not mqtt_config.proxy_to_client_enabled:
            self._logger.debug("MQTT not enabled in module config, not initializing client")
            return

        # Get MQTT configuration
        broker = mqtt_config.address or "mqtt.meshtastic.org"
        username = mqtt_config.username
        password = mqtt_config.password
        use_tls = mqtt_config.tls_enabled

        # Parse broker address
        hostname = broker.split(":", 1)[0]
        port = int(broker.split(":", 1)[1]) if ":" in broker else 1883

        # Get node ID for client identifier
        node_id = self._connected_node_info.my_node_num
        client_id = f"!{node_id:08x}"

        self._logger.info("Initializing MQTT client")

        # Create MQTT client configuration
        self._mqtt_config = {
            "hostname": hostname,
            "port": port,
            "username": username or None,
            "password": password or None,
            "tls_context": get_default_context() if use_tls else None,
            "identifier": client_id,
        }

        # Start connection task
        self._mqtt_connection_task = self._add_background_task(self._maintain_mqtt_connection(), name="mqtt-connection")

    async def _maintain_mqtt_connection(self) -> None:
        """Maintains the MQTT connection and handles reconnections."""
        while self.is_running:
            try:
                self._logger.debug("Connecting to MQTT broker")

                self._mqtt_client = aiomqtt.Client(**self._mqtt_config)

                # When the context manager exits, the connection is closed
                async with self._mqtt_client:
                    self._mqtt_connected = True
                    self._logger.debug("Connected to MQTT broker")

                    # Wait until the interface is stopped
                    await self._is_stopped.wait()

                # Interface stopped, don't reconnect
                break
            except MqttError as e:
                self._logger.warning("Meshtastic MQTT proxy connection error: %s", e)
            finally:
                self._mqtt_connected = False
                self._logger.debug("MQTT connection closed")

            # Wait before attempting to reconnect
            self._logger.debug("Reconnecting MQTT in 5 seconds")
            try:
                await asyncio.sleep(5)
            except asyncio.CancelledError:
                break

    def _spot_own_position_in_proxy_message(self, message: mesh_pb2.MqttClientProxyMessage) -> None:
        """Kopia własnego rozgłoszenia pozycji z proxy MQTT (tylko gdy koperta nie jest zaszyfrowana)."""
        try:
            if not message.HasField("data"):
                return
            envelope = mqtt_pb2.ServiceEnvelope()
            envelope.ParseFromString(message.data)
            mesh_packet = envelope.packet
            if getattr(mesh_packet, "from") != self.my_node_num() or not mesh_packet.HasField("decoded"):
                return
            if mesh_packet.decoded.portnum != portnums_pb2.PortNum.POSITION_APP:
                return
            position = mesh_pb2.Position()
            position.ParseFromString(mesh_packet.decoded.payload)
            self.note_own_position(google.protobuf.json_format.MessageToDict(position))
        except Exception:  # noqa: BLE001
            self._logger.debug("Nie udało się odczytać pozycji z proxy MQTT", exc_info=True)

    async def _handle_mqtt_client_proxy_message(self, message: mesh_pb2.MqttClientProxyMessage) -> None:
        """
        Handle MQTT client proxy messages from the radio.

        This receives MqttClientProxyMessage messages from the radio and forwards them to the
        configured MQTT broker.
        """
        self._spot_own_position_in_proxy_message(message)
        if (
            not hasattr(self._connected_node_module_config, "mqtt")
            or not self._connected_node_module_config.mqtt.enabled
            or not self._connected_node_module_config.mqtt.proxy_to_client_enabled
        ):
            return

        if not self._mqtt_connected or self._mqtt_client is None:
            self._logger.debug("MQTT client not yet connected")
            return

        self._logger.debug("Publishing MQTT message")

        try:
            if message.HasField("data"):
                await self._mqtt_client.publish(
                    message.topic,
                    payload=message.data,
                    retain=message.retained,
                    qos=1,
                )
            elif message.HasField("text"):
                await self._mqtt_client.publish(
                    message.topic,
                    payload=message.text.encode("utf-8"),
                    retain=message.retained,
                    qos=1,
                )
            else:
                self._logger.debug("No payload in MQTT message, ignoring")
        except Exception:
            self._logger.exception("Error publishing MQTT message")

    # Po tylu sekundach bez JAKIEGOKOLWIEK bajtu z radia (mimo heartbeatów,
    # na które radio odpowiada QueueStatus) uznajemy łącze za martwe.
    _DEAD_LINK_SECONDS = 150
    # Radio, które nie odpowiada na heartbeat (starsze firmware), nie daje
    # pewnego sygnału życia — wtedy za martwe uznajemy łącze dopiero po tak
    # długiej ciszy (w działającej sieci zawsze coś przychodzi częściej).
    _SILENT_LINK_SECONDS = 900
    # Tak długo może trwać zerwane łącze bez postępu, zanim strażnik uzna, że
    # ponowne łączenie utknęło, i wymusi je od nowa.
    _STALLED_RECONNECT_SECONDS = 180
    # Najkrótszy odstęp między kolejnymi interwencjami strażnika.
    _WATCHDOG_KICK_INTERVAL = 120
    # Tak długo może nie przyjść żaden pakiet (poza odpowiedziami na heartbeat),
    # zanim sprawdzimy, czy sesja API w radiu nadal działa.
    _SESSION_PROBE_SECONDS = 300

    def _on_restart_hint(self) -> None:
        """Połączenie zobaczyło na porcie komunikaty startowe radia (restart)."""
        if self._link_up:
            self._logger.info("Radio się uruchamia od nowa (komunikaty startowe na porcie)")
            self._start_session_probe("restart radia", delay=8)

    def _start_session_probe(self, reason: str, *, delay: float = 0) -> None:
        if self._session_probe_task is not None and not self._session_probe_task.done():
            return
        self._session_probe_task = self._add_background_task(
            self._session_probe(reason, delay=delay), name="meshtastic-session-probe"
        )

    async def _session_probe(self, reason: str, *, delay: float = 0) -> None:
        """
        Odnów sesję API radia, prosząc ponownie o (minimalną) konfigurację.

        Po restarcie radia podłączonego przez USB-UART (np. ESP32 z CH340/CP210x)
        port szeregowy się nie zamyka, a radio odpowiada na heartbeat — więc
        wyglądało to na działające połączenie. Firmware po starcie nie wysyła
        jednak żadnych pakietów, dopóki klient nie poprosi od nowa o
        konfigurację. Integracja czekała więc w nieskończoność: dane przestawały
        przychodzić, choć „połączenie było”. Tu prosimy o konfigurację; radio
        odpowiada zawsze, niezależnie od stanu sesji. Gdy się zrestartowało
        (zmiana licznika restartów), pełna baza węzłów pobiera się w tle. Gdy
        nie odpowiada wcale — łączymy się od nowa.
        """
        if delay:
            await asyncio.sleep(delay)
        if not self._link_up or self._reconnect_lock.locked():
            return
        self._logger.info("Odnawiam sesję z radiem (%s)", reason)
        previous_reboot_count = self._last_reboot_count
        for attempt in range(3):
            try:
                ok = await asyncio.wait_for(self._connection.request_config(minimal=True), timeout=20)
            except Exception:  # noqa: BLE001
                ok = False
            if ok:
                # daj pętli głównej chwilę na przetworzenie my_info z tej konfiguracji
                await asyncio.sleep(1)
                self._last_mesh_rx = time.monotonic()
                self._after_reconnect_config(previous_reboot_count)
                self._logger.info("Sesja z radiem odnowiona")
                return
            if not self._link_up or self._reconnect_lock.locked():
                return
            self._logger.info("Radio nie odpowiedziało na prośbę o konfigurację (próba %d z 3)", attempt + 1)
            await asyncio.sleep(5)
        await self._watchdog_kick("Radio nie odnawia sesji API")

    async def _watchdog_kick(self, reason: str) -> None:
        now = time.monotonic()
        if now - self._last_watchdog_kick < self._WATCHDOG_KICK_INTERVAL:
            return
        self._last_watchdog_kick = now
        self._logger.warning("%s — wymuszam ponowne połączenie z radiem", reason)
        await self._connection.force_close()

    @process_while_running
    async def _heartbeat_loop(self) -> None:
        while True:
            await asyncio.sleep(self._heartbeat_interval_s)
            if not self._link_up:
                # Łącze zerwane. Zwykle trwa właśnie ponowne łączenie — ale gdyby
                # cokolwiek utknęło (brak postępu przez kilka minut), strażnik
                # zamyka gniazdo i budzi pętlę główną, żeby zaczęła od nowa.
                now = time.monotonic()
                down_for = now - self._link_down_since
                # postęp = ostatnia próba ponownego łączenia; zwykłe ponawianie
                # przy wyłączonym radiu (próba co najwyżej co ~2 min) to nie zawieszenie
                no_progress_for = now - max(self._link_down_since, self._last_reconnect_attempt)
                if no_progress_for > self._STALLED_RECONNECT_SECONDS:
                    await self._watchdog_kick(
                        f"Brak połączenia z radiem od {down_for:.0f} s i brak prób ponownego łączenia"
                    )
                continue
            if self._reconnect_lock.locked():
                self._logger.debug("Skipping heartbeat — reconnect in progress")
                continue
            sent_at = time.monotonic()
            try:
                self._logger.debug("Sending heartbeat")
                # Zwykły heartbeat bez rundy AdminMessage — request_connection_status()
                # okazał się na tym sprzęcie zawodny (fix-3.13..3.15). Firmware
                # odpowiada na heartbeat pakietem QueueStatus, lokalnie, bez eteru.
                await self._connection.send_heartbeat()
            except Exception as err:  # noqa: BLE001
                self._logger.info("Heartbeat failed: %s", err)
                self._logger.debug("Heartbeat failure details", exc_info=True)
            else:
                self._logger.debug("Heartbeat success")

            if not self._heartbeat_replies_confirmed:
                await asyncio.sleep(5)
                if self._connection.last_queue_status_monotonic >= sent_at:
                    self._logger.debug("Radio odpowiada na heartbeat — strażnik łącza aktywny")
                    self._heartbeat_replies_confirmed = True
                    continue
                # Radio (jeszcze) nie potwierdziło heartbeatu — tylko bardzo długa
                # cisza oznacza martwe łącze.
                idle = time.monotonic() - self._connection.last_rx_monotonic
                if idle > self._SILENT_LINK_SECONDS:
                    await self._watchdog_kick(f"Brak jakichkolwiek danych z radia od {idle:.0f} s")
                continue

            idle = time.monotonic() - self._connection.last_rx_monotonic
            if idle > max(self._DEAD_LINK_SECONDS, 2.5 * self._heartbeat_interval_s):
                await self._watchdog_kick(f"Brak danych z radia od {idle:.0f} s mimo heartbeatów — łącze uznane za martwe")
                continue

            # Radio odpowiada na heartbeat, ale od dawna nie przysłało żadnego
            # pakietu — typowy objaw restartu radia na porcie szeregowym.
            quiet = time.monotonic() - self._last_mesh_rx
            if quiet > self._SESSION_PROBE_SECONDS:
                self._start_session_probe(f"brak pakietów od {quiet:.0f} s")

    async def _process_connected_node_packets(self, packet: mesh_pb2.FromRadio) -> None:
        if packet.HasField("rebooted") and packet.rebooted:
            # Dawniej: stop() + start() w zadaniu tła. stop() anulowało jednak
            # wszystkie zadania tła, łącznie z tym, które je wywołało, więc
            # start() nigdy się nie wykonywał i integracja zostawała na stałe
            # bez połączenia. Teraz połączenie zostaje, a konfigurację i bazę
            # węzłów po restarcie radia pobieramy ponownie w tle.
            self._logger.info("Radio zgłosiło restart — pobieram ponownie konfigurację")
            self._connected_node_files.clear()
            self._schedule_full_resync()
        elif packet.HasField("my_info"):
            self._connected_node_info = packet.my_info
        elif packet.HasField("metadata"):
            self._connected_node_metadata = packet.metadata
        elif packet.HasField("fileInfo"):
            self._connected_node_files[packet.fileInfo.file_name] = packet.fileInfo.size_bytes
        elif packet.HasField("channel"):
            # A warm reconnect (minimal config) re-sends every channel - replace by index instead of
            # appending duplicates, other code uses the list position as the channel index.
            channels = self._connected_node_channels
            if packet.channel.index < len(channels):
                channels[packet.channel.index] = packet.channel
            else:
                channels.append(packet.channel)
        elif packet.HasField("deviceuiConfig"):
            self._connected_node_device_ui = packet.deviceuiConfig
        elif packet.HasField("queueStatus"):
            self._connected_node_queue_status = packet.queueStatus
        elif packet.HasField("clientNotification"):
            self._last_client_notification = (time.monotonic(), packet.clientNotification.message)
        elif packet.HasField("log_record"):
            self._emit_log_record(packet.log_record)
        elif packet.HasField("config"):
            self._process_connected_node_config(packet.config)
        elif packet.HasField("moduleConfig"):
            self._process_connected_node_module_config(packet.moduleConfig)
        elif packet.HasField("mqttClientProxyMessage"):
            await self._handle_mqtt_client_proxy_message(packet.mqttClientProxyMessage)

    def _process_connected_node_config(self, config: config_pb2.Config) -> None:
        if config.HasField("device"):
            self._connected_node_local_config.device.CopyFrom(config.device)
        if config.HasField("position"):
            self._connected_node_local_config.position.CopyFrom(config.position)
        if config.HasField("power"):
            self._connected_node_local_config.power.CopyFrom(config.power)
        if config.HasField("network"):
            self._connected_node_local_config.network.CopyFrom(config.network)
        if config.HasField("display"):
            self._connected_node_local_config.display.CopyFrom(config.display)
        if config.HasField("lora"):
            self._connected_node_local_config.lora.CopyFrom(config.lora)
        if config.HasField("bluetooth"):
            self._connected_node_local_config.bluetooth.CopyFrom(config.bluetooth)
        if config.HasField("security"):
            self._connected_node_local_config.security.CopyFrom(config.security)

    def _process_connected_node_module_config(self, module_config: module_config_pb2.ModuleConfig) -> None:  # noqa: PLR0912
        if module_config.HasField("mqtt"):
            self._connected_node_module_config.mqtt.CopyFrom(module_config.mqtt)
        if module_config.HasField("serial"):
            self._connected_node_module_config.serial.CopyFrom(module_config.serial)
        if module_config.HasField("external_notification"):
            self._connected_node_module_config.external_notification.CopyFrom(module_config.external_notification)
        if module_config.HasField("store_forward"):
            self._connected_node_module_config.store_forward.CopyFrom(module_config.store_forward)
        if module_config.HasField("range_test"):
            self._connected_node_module_config.range_test.CopyFrom(module_config.range_test)
        if module_config.HasField("telemetry"):
            self._connected_node_module_config.telemetry.CopyFrom(module_config.telemetry)
        if module_config.HasField("canned_message"):
            self._connected_node_module_config.canned_message.CopyFrom(module_config.canned_message)
        if module_config.HasField("audio"):
            self._connected_node_module_config.audio.CopyFrom(module_config.audio)
        if module_config.HasField("remote_hardware"):
            self._connected_node_module_config.remote_hardware.CopyFrom(module_config.remote_hardware)
        if module_config.HasField("neighbor_info"):
            self._connected_node_module_config.neighbor_info.CopyFrom(module_config.neighbor_info)
        if module_config.HasField("detection_sensor"):
            self._connected_node_module_config.detection_sensor.CopyFrom(module_config.detection_sensor)
        if module_config.HasField("ambient_lighting"):
            self._connected_node_module_config.ambient_lighting.CopyFrom(module_config.ambient_lighting)
        if module_config.HasField("paxcounter"):
            self._connected_node_module_config.paxcounter.CopyFrom(module_config.paxcounter)
        # Moduły z firmware MT_SW / 2.8 — bez tych gałęzi lokalna kopia zostawała
        # pusta i panel pokazywał puste pola mimo poprawnej odpowiedzi radia.
        if module_config.HasField("statusmessage"):
            self._connected_node_module_config.statusmessage.CopyFrom(module_config.statusmessage)
        if module_config.HasField("traffic_management"):
            self._connected_node_module_config.traffic_management.CopyFrom(module_config.traffic_management)
        if module_config.HasField("tak"):
            self._connected_node_module_config.tak.CopyFrom(module_config.tak)
        if module_config.HasField("mesh_beacon"):
            self._connected_node_module_config.mesh_beacon.CopyFrom(module_config.mesh_beacon)

    @process_while_running
    async def _process_from_radio_packets_loop(self) -> None:
        async for from_radio in self._listen_while_running():
            try:
                await self._handle_from_radio(from_radio)
            except Exception:  # noqa: BLE001 - jeden uszkodzony pakiet nie może zatrzymać odbioru
                self._logger.warning("Failed to process packet from radio, skipping it", exc_info=True)

    async def _handle_from_radio(self, from_radio: mesh_pb2.FromRadio) -> None:
        """Pełna obsługa jednego pakietu z radia — wspólna dla pętli głównej i ponownego łączenia."""
        variant = from_radio.WhichOneof("payload_variant")
        if variant not in ("queueStatus", "log_record", None):
            self._last_mesh_rx = time.monotonic()
        if not self._node_db_ready.is_set() and variant is not None:
            self._config_packets[variant] = self._config_packets.get(variant, 0) + 1
        if variant == "config_complete_id":
            # po etapie 1 nie ma jeszcze węzłów — klient web nie może dostać takiej kopii
            self._config_reply_cache_complete = self._node_db_ready.is_set()
        elif variant == "channel":
            self._config_reply_cache[("channel", from_radio.channel.index)] = from_radio.SerializeToString()
        elif variant == "node_info":
            self._config_reply_cache[("node_info", from_radio.node_info.num)] = from_radio.SerializeToString()
        elif variant == "config":
            sub = from_radio.config.WhichOneof("payload_variant")
            self._config_reply_cache[("config", sub)] = from_radio.SerializeToString()
        elif variant == "moduleConfig":
            sub = from_radio.moduleConfig.WhichOneof("payload_variant")
            self._config_reply_cache[("moduleConfig", sub)] = from_radio.SerializeToString()
        elif variant in ("my_info", "metadata"):
            self._config_reply_cache[(variant, None)] = from_radio.SerializeToString()

        await self._process_connected_node_packets(from_radio)
        await self._process_node_info(from_radio)

        for listener in list(self._packet_stream_listeners):
            listener.notify_nowait(from_radio)

        await self._process_packet_for_app_listener(from_radio)

    def get_config_reply_cache(self) -> list[bytes] | None:
        """Return our own cached config-phase FromRadio bytes, or None if not (yet) complete."""
        if not self._config_reply_cache_complete:
            return None
        return list(self._config_reply_cache.values())

    async def _process_packet_for_app_listener(self, from_radio: mesh_pb2.FromRadio) -> None:  # noqa: PLR0912
        packet = Packet(from_radio)
        if packet.mesh_packet is None:
            return

        if packet.data is None:
            self._logger.debug("Packet could not be decoded: %s", safe_repr(packet.mesh_packet))
            return

        if packet.port_num is None:
            return

        if packet.app_payload is None:
            self._logger.debug("Packet has no payload: %s", safe_repr(packet.data))
            return

        node_id = int(packet.from_id)
        if packet.port_num == portnums_pb2.PortNum.POSITION_APP:
            self._position_packets_seen = getattr(self, "_position_packets_seen", 0) + 1
            if node_id in (0, self.my_node_num()):
                self._own_position_packets_seen = getattr(self, "_own_position_packets_seen", 0) + 1
                with contextlib.suppress(Exception):
                    self._logger.debug(
                        "POZYCJA bramki z łącza: from=%s payload=%s",
                        node_id,
                        google.protobuf.json_format.MessageToDict(packet.app_payload),
                    )
        if node_id == 0 and packet.port_num == portnums_pb2.PortNum.POSITION_APP and self.my_node_num():
            # from=0 oznacza „od nas” — kopia własnego rozgłoszenia pozycji dla klienta
            node_id = self.my_node_num()
        node = self.find_node(node_id) or MeshNode.stub_node(node_id)

        if packet.port_num == portnums_pb2.PortNum.TELEMETRY_APP:
            telemetry = packet.app_payload
            telemetry_info = telemetry_to_dict(telemetry)
            # prośba o dane to pakiet bez wartości — nie może skasować znanych odczytów
            # (pusta telemetria środowiskowa zostaje: tam znaczy, że czujników już nie ma)
            telemetry_info = {k: v for k, v in telemetry_info.items() if v != {} or k == "environmentMetrics"}
            if node_id in self._node_database:
                await self._node_database_update(node_id, **telemetry_info)
        elif packet.port_num == portnums_pb2.PortNum.POSITION_APP:
            position = packet.app_payload
            position_info = google.protobuf.json_format.MessageToDict(position)
            if node_id == self.my_node_num():
                self.note_own_position(position_info)
                self._get_or_create_node(node_id)
            if node_id in self._node_database:
                await self._node_database_update(node_id, position=position_info)
        elif packet.port_num == portnums_pb2.PortNum.NODEINFO_APP:
            # the payload is a User message: it belongs under "user" in the database entry
            user_dict = google.protobuf.json_format.MessageToDict(packet.app_payload)
            if node_id in self._node_database:
                # normalise after merging, so a partial announcement keeps the known names
                user = {**self._node_database[node_id].get("user", {}), **user_dict}
                _normalize_user_dict(user, node_id)
                if drop_readings_of_previous_peer(self._node_database[node_id], user_dict):
                    self._logger.debug("New key under a known node number, dropped the previous readings")
                await self._node_database_update(node_id, user=user)
        elif packet.port_num == portnums_pb2.PortNum.TRACEROUTE_APP:
            pass
        elif packet.port_num == portnums_pb2.PortNum.NEIGHBORINFO_APP:
            neighbor_info = packet.app_payload
            neighbor_info_dict = google.protobuf.json_format.MessageToDict(neighbor_info)
            self._get_or_create_node(node_id)
            await self._node_database_update(node_id, neighborInfo=neighbor_info_dict)

        for listener in self._app_listeners[packet.port_num]:
            self._add_background_task(listener(node, packet), name=f"app-listener-{packet.port_num}")

    async def _process_node_info(self, packet: mesh_pb2.FromRadio) -> None:
        p = Packet(packet)
        if packet.HasField("node_info"):
            node_info = packet.node_info
            node_id = node_info.num
            try:
                node_info_dict = google.protobuf.json_format.MessageToDict(node_info)
                # pełny wpis z radia: zdjęty znacznik musi nadpisać poprzedni
                node_info_dict = {**NODE_MARK_DEFAULTS, **node_info_dict}
                if "user" in node_info_dict:
                    _normalize_user_dict(node_info_dict["user"], node_info.num)
                db_node = self._get_or_create_node(node_info.num)
                if drop_readings_of_previous_peer(db_node, node_info_dict.get("user")):
                    self._logger.debug("New key under a known node number, dropped the previous readings")
                self._node_infos_received += 1
                if node_id == self.my_node_num():
                    self._own_node_info_raw = node_info_dict
                if node_id == self.my_node_num():
                    # diagnostyka: co radio samo podało o pozycji własnego węzła
                    try:
                        self._logger.debug(
                            "Własny węzeł z radia — surowe bajty wpisu (hex)=%s", node_info.SerializeToString().hex()
                        )
                    except Exception as err:  # noqa: BLE001
                        self._logger.debug("Nie udało się zapisać surowych bajtów wpisu: %s", err)
                    self._logger.debug(
                        "Własny węzeł z radia: pozycja=%s (poprawna: %s)",
                        node_info_dict.get("position"),
                        gwpos.normalize_position(node_info_dict.get("position")) is not None,
                    )
                if "position" in node_info_dict:
                    node_info_dict["position"] = gwpos.merge_position(db_node.get("position"), node_info_dict["position"])
                # the radio only stores times taken from a trusted clock, so its value can be
                # older than what we have already seen ourselves - never move backwards
                if db_node.get("lastHeard", 0) > node_info_dict.get("lastHeard", 0):
                    node_info_dict["lastHeard"] = db_node["lastHeard"]
                db_node.update(node_info_dict)
                self._emit_node_changed(node_info.num)

                node = self.find_node(node_id) or MeshNode.stub_node(node_id)
                node_info_packet = FullNodeInfoPacket(packet)
                for listener in self._app_listeners[portnums_pb2.PortNum.NODEINFO_APP]:
                    self._add_background_task(
                        listener(node, node_info_packet), name=f"app-listener-{portnums_pb2.PortNum.NODEINFO_APP}"
                    )

            except Exception:  # noqa: BLE001
                self._logger.warning("Failed to process node info", exc_info=True)

        if p.mesh_packet is not None and p.from_id and p.from_id != self.BROADCAST_NUM:
            # Like the radio, remember every sender we could decode. Nodes reachable only over a
            # secondary channel may never deliver their NodeInfo, and would otherwise stay
            # missing until the next reconnect.
            if p.data is not None:
                self._get_or_create_node(p.from_id)
            reception = {} if p.from_id == self.my_node_num() else self._reception_of(p.mesh_packet)
            await self._node_database_update(
                p.from_id, lastHeard=heard_time(p.rx_time), signed=p.xeddsa_signed, **reception
            )

    @staticmethod
    def _reception_of(packet: mesh_pb2.MeshPacket) -> dict[str, Any]:
        """
        Jak pakiet dotarł do bramki — według reguł firmware (NodeDB::updateFrom, getHopsAway).

        Historia odtwarzana przez firmware 2.8 po połączeniu udaje LoRa bez RSSI i nic nie mówi o odbiorze.
        """
        measured = packet.rx_rssi != 0
        replayed = packet.transport_mechanism == mesh_pb2.MeshPacket.TransportMechanism.TRANSPORT_LORA and not measured
        if replayed or not packet.HasField("decoded"):
            return {}
        reception: dict[str, Any] = {"viaMqtt": packet.via_mqtt}
        if measured:
            reception["snr"] = packet.rx_snr
        if (packet.hop_start or packet.decoded.HasField("bitfield")) and packet.hop_start >= packet.hop_limit:
            reception["hopsAway"] = packet.hop_start - packet.hop_limit
        return reception

    def _get_or_create_node(self, node_num: int) -> MutableMapping[str, Any]:
        if node_num == self.BROADCAST_NUM:
            msg = "Broadcast Num is no valid node num"
            raise ValueError(msg)

        if node_num in self._node_database:
            return self._node_database[node_num]

        return self._create_db_node(node_num)

    def _create_db_node(self, node_num: int, node_info: Mapping[str, Any] | None = None) -> MutableMapping[str, Any]:
        if node_info is None:
            presumptive_id = f"!{node_num:08x}"
            n = {
                "num": node_num,
                "user": {
                    "id": presumptive_id,
                    "longName": f"Meshtastic {presumptive_id[-4:]}",
                    "shortName": f"{presumptive_id[-4:]}",
                    "hwModel": "UNSET",
                },
            }  # Create a minimal node db entry
        else:
            n = {"num": node_num}
            n.update(node_info)

        self._node_database[node_num] = n
        self._emit_node_changed(node_num)

        return n

    async def node_info_stream(self) -> AsyncIterator[mesh_pb2.NodeInfo]:
        async for packet in self._listen():
            if packet.HasField("node_info"):
                yield packet.node_info

    async def packet_stream(self) -> AsyncIterator[mesh_pb2.MeshPacket]:
        async for packet in self._listen():
            if packet.HasField("packet"):
                yield packet.packet

    async def from_radio_stream(self) -> AsyncIterator[mesh_pb2.FromRadio]:
        async for packet in self._listen():
            yield packet

    async def _listen(self) -> AsyncIterator[mesh_pb2.FromRadio]:
        with ClientApiConnectionPacketStreamListener() as listener:
            self._packet_stream_listeners.append(listener)
            try:
                async for packet in listener.packets():
                    yield packet
            finally:
                with contextlib.suppress(ValueError):
                    self._packet_stream_listeners.remove(listener)

    async def _listen_while_running(self) -> AsyncIterator[mesh_pb2.FromRadio]:
        # only allow one listener that performs reconnects
        async with self._listen_lock:
            if not self.is_running:
                raise ClientApiNotConnectedError

            while self.is_running:
                try:
                    async for packet in self._connection.listen():
                        yield packet
                        if not self.is_running:
                            return
                except Exception:  # noqa: BLE001
                    if self._link_up:
                        self._set_link_state("disconnected")
                    await self._reconnect_while_running()

    def _connection_label(self) -> str:
        for attrs in (("_host", "_port"), ("_hostname", "_port"), ("_device",), ("_address",)):
            values = [getattr(self._connection, a, None) for a in attrs]
            if all(v is not None for v in values):
                return ":".join(str(v) for v in values)
        return type(self._connection).__name__

    async def _reconnect_while_running(self, *, force: bool = False) -> None:  # noqa: PLR0915
        force_reconnect = force
        attempt = 0
        reconnect_counter_max = 6
        reconnect_counter = -1
        now = datetime.datetime.now(tz=datetime.UTC)
        self._previous_reconnects.append(now)
        recent_reconnects = [t for t in self._previous_reconnects if (now - t) <= datetime.timedelta(seconds=30)]
        if len(recent_reconnects) >= reconnect_counter_max:
            backoff = float(random.randint(30, 60))  # noqa: S311
            self._logger.debug("Too many reconnects in last 30 seconds, waiting %.0f seconds", backoff)
            await asyncio.sleep(backoff)
            force_reconnect = True

        while self.is_running:
            self._last_reconnect_attempt = time.monotonic()
            if self.link_paused:
                # Użytkownik odłączył integrację (np. na czas OTA) — nie dotykamy radia, tylko czekamy.
                await asyncio.sleep(min(2.0, max(0.2, self.link_pause_remaining())))
                if not self.link_paused:
                    self._logger.info("Odłączenie od radia dobiegło końca — łączę ponownie")
                    self._set_link_state("disconnected")
                continue
            if reconnect_counter < reconnect_counter_max:
                reconnect_counter += 1
            # 2, 4, 8, 16, 20, 20... s (+ do 25% losowo) — radio po restarcie
            # wstaje zwykle w kilkanaście sekund, nie ma sensu czekać minutami
            base_delay = min(2 ** (reconnect_counter + 1), 20)
            reconnect_delay = base_delay * (1 + random.random() / 4)  # noqa: S311

            try:
                if self._reconnect_lock.locked():
                    # other reconnect in progress, wait and return here (we don't want to queue multiple reconnect at
                    # the reconnect lock below)
                    self._logger.debug("Other reconnect in progress")
                    await self._reconnect_done.wait()
                    return

                async with self._reconnect_lock:
                    self._reconnect_done.clear()
                    attempt += 1
                    self._last_reconnect_attempt = time.monotonic()
                    # Na poziomie INFO, żeby w zwykłym logu było widać, że integracja
                    # próbuje (pierwsza próba i potem co piąta).
                    log = self._logger.info if attempt == 1 or attempt % 5 == 0 else self._logger.debug
                    log("Łączę ponownie z radiem (%s), próba %d", self._connection_label(), attempt)
                    try:
                        await asyncio.wait_for(self._connection.reconnect(force=force_reconnect), timeout=30)
                    except TimeoutError:
                        self._logger.debug(
                            "Reconnect connection did timeout, retrying in %.0f seconds", reconnect_delay
                        )
                        await asyncio.sleep(reconnect_delay)

                        continue
                    else:
                        self._logger.debug("Reconnect connection succeeded, requesting config")

                    if self.link_paused:
                        # Odłączenie włączono w trakcie łączenia — nie zostawiamy radia zajętego.
                        self._logger.info("Odłączenie włączone w trakcie łączenia — zamykam łącze")
                        await self._connection.force_close()
                        continue

                    try:
                        # Warm reconnect doesn't need the full node database again — we
                        # already have it in memory (_node_database survives reconnect,
                        # only cleared once at initial connect in _start_config()).
                        # Pulling a full config on every reconnect is expensive for the
                        # device to generate, and matters a lot more now that reconnects
                        # can happen frequently.
                        previous_reboot_count = self._last_reboot_count
                        if not await asyncio.wait_for(self._request_config_inline(minimal=True), timeout=60):
                            # Strumień skończył się przed końcem konfiguracji (gniazdo
                            # znowu padło) — to nie jest udane połączenie, choć
                            # wcześniej było tak traktowane.
                            msg = "Connection lost while requesting config"
                            raise TimeoutError(msg)  # noqa: TRY301
                        self._after_reconnect_config(previous_reboot_count)
                        if not self._connected_node_ready.is_set():
                            self._logger.debug("Completed first request config as part of reconnect")
                            self._connected_node_ready.set()
                    except TimeoutError:
                        self._logger.debug(
                            "Reconnect requesting config did timeout, forcing next reconnect in %.0f seconds",
                            reconnect_delay,
                        )
                        force_reconnect = True
                        await asyncio.sleep(reconnect_delay)
                        continue
                    else:
                        if self.link_paused:
                            self._logger.info("Odłączenie włączone w trakcie łączenia — zamykam łącze")
                            await self._connection.force_close()
                            continue
                        force_reconnect = False
                        self._logger.info("Połączono ponownie z radiem (%s) po %d próbach", self._connection_label(), attempt)
                        self._reconnect_done.set()
                        self._set_link_state("connected")
                        return

            except asyncio.CancelledError:
                self._logger.debug("Reconnecting cancelled", exc_info=True)
                break
            except Exception:  # noqa: BLE001
                self._logger.debug("Reconnecting failed, retrying in %.0f seconds", reconnect_delay)
                await asyncio.sleep(reconnect_delay)

    async def _start_config(self) -> None:
        async with self._connected_node_config_lock:
            self._connected_node_ready.clear()
            self._connected_node_info: mesh_pb2.MyNodeInfo | None = None
            self._connected_node_metadata: mesh_pb2.DeviceMetadata | None = None
            self._connected_node_channels: list[channel_pb2.Channel] | None = []
            self._connected_node_queue_status: mesh_pb2.QueueStatus | None = None
            self._node_database = {}
            self._config_reply_cache = {}
            self._config_reply_cache_complete = False

            self._emit_node_changed(None)
            self._node_db_ready.clear()
            self._config_packets = {}
            self._node_infos_received = 0
            # Etap 1: sama konfiguracja, kanały i własny węzeł. Zerwana w połowie to nie gotowość.
            if await self._connection.request_config(minimal=True):
                self._connected_node_ready.set()
                if self.no_nodes:
                    self._node_db_ready.set()
                    self._config_reply_cache_complete = True
                else:
                    self._add_background_task(self._load_node_db(), name="load-node-db")
            self._last_reboot_count = self._current_reboot_count()
        self._set_link_state("connected")
        self._add_background_task(self._ensure_own_position(), name="own-position")

    async def _load_node_db(self) -> None:
        """Etap 2: lista węzłów w tle. Czekamy tak długo, jak radio coś przysyła; po ciszy ponawiamy."""
        started = time.monotonic()
        attempt = 0
        while self.is_running:
            attempt += 1
            ok = False
            async with self._connected_node_config_lock:
                request = asyncio.ensure_future(self._connection.request_config(node_info_only=True))
                try:
                    received = self._node_infos_received
                    while not request.done():
                        await asyncio.wait({request}, timeout=30)
                        if not request.done():
                            if self._node_infos_received == received:
                                break
                            received = self._node_infos_received
                    ok = request.done() and request.result()
                except Exception:  # noqa: BLE001
                    self._logger.debug("Node list request failed", exc_info=True)
                finally:
                    if not request.done():
                        request.cancel()
            if ok:
                self._node_db_ready.set()
                self._config_reply_cache_complete = True
                self._logger.info(
                    "Lista węzłów pobrana z radia: %d wpisów w %.0f s (próba %d)",
                    self._node_infos_received,
                    time.monotonic() - started,
                    attempt,
                )
                return
            self._logger.warning(
                "Lista węzłów z radia niepełna po %.0f s (próba %d, odebranych wpisów: %d) — ponawiam",
                time.monotonic() - started,
                attempt,
                self._node_infos_received,
            )
            await asyncio.sleep(min(10 * attempt, 300))

    async def node_db_ready(self) -> bool:
        await self._node_db_ready.wait()
        return True

    def config_progress(self) -> str:
        """Ile pakietów którego rodzaju przysłało radio w czasie startu (bez treści)."""
        return ", ".join(f"{name}={count}" for name, count in sorted(self._config_packets.items())) or "nic"

    def _current_reboot_count(self) -> int | None:
        info = self._connected_node_info
        if info is None:
            return None
        return int(info.reboot_count)

    async def _request_config_inline(self, *, minimal: bool) -> bool:
        """
        Poproś o konfigurację i od razu przetwórz każdy pakiet odpowiedzi.

        Używane przy ponownym łączeniu: pętla główna jest wtedy wstrzymana
        (to ona wywołała ponowne łączenie), więc bez tego pakiety konfiguracji
        — my_info, kanały, config — trafiały tylko do request_config() i nigdy
        nie aktualizowały stanu, a wiadomości przychodzące w tym czasie ginęły.
        """
        start = mesh_pb2.ToRadio()
        if minimal:
            start.want_config_id = ClientApiConnection._CONFIG_ID_MINIMAL  # noqa: SLF001
        else:
            start.want_config_id = random.randint(1, 0xFFFFFFFF)  # noqa: S311
            if start.want_config_id == ClientApiConnection._CONFIG_ID_MINIMAL:  # noqa: SLF001
                start.want_config_id += 1

        async for packet in self._connection.listen(on_start=self._connection.send_packet(start)):
            if packet.HasField("config_complete_id") and packet.config_complete_id == start.want_config_id:
                self._config_reply_cache_complete = True
                return True
            if packet.HasField("rebooted"):
                # w trakcie ponownego łączenia i tak pobieramy konfigurację
                continue
            try:
                await self._handle_from_radio(packet)
            except Exception:  # noqa: BLE001
                self._logger.debug("Failed to process packet during reconnect config", exc_info=True)
        return False

    def _after_reconnect_config(self, previous_reboot_count: int | None) -> None:
        current = self._current_reboot_count()
        if previous_reboot_count is not None and current is not None and current != previous_reboot_count:
            self._logger.info(
                "Radio zrestartowało się od ostatniego połączenia (licznik restartów %d -> %d) — "
                "pobieram ponownie pełną bazę węzłów w tle",
                previous_reboot_count,
                current,
            )
            self._schedule_full_resync()
        if current is not None:
            self._last_reboot_count = current

    def _schedule_full_resync(self) -> None:
        if self._full_resync_task is not None and not self._full_resync_task.done():
            return
        self._full_resync_task = self._add_background_task(self._full_resync(), name="full-resync")

    async def _full_resync(self) -> None:
        # chwila na dojście radia do siebie po starcie
        await asyncio.sleep(10)
        if not self.is_running:
            return
        async with self._connected_node_config_lock:
            try:
                # Pętla główna działa, więc sama przetworzy pakiety — tu tylko
                # czekamy na koniec. Baza w pamięci NIE jest czyszczona: dane
                # z radia są doklejane do tego, co już wiemy.
                await asyncio.wait_for(self._connection.request_config(minimal=False), timeout=180)
                self._last_reboot_count = self._current_reboot_count()
                self._logger.info("Pełna baza węzłów pobrana ponownie po restarcie radia")
            except Exception:  # noqa: BLE001
                self._logger.info("Ponowne pobranie bazy węzłów po restarcie radia nie powiodło się", exc_info=True)

    def _add_background_task(self, coro: Awaitable[None], name: str | None = None) -> asyncio.Task:
        task = asyncio.create_task(coro, name=name)
        self._background_tasks.add(task)
        task.add_done_callback(self._on_background_task_done)
        return task

    def _on_background_task_done(self, task: asyncio.Task) -> None:
        self._background_tasks.discard(task)
        if not task.cancelled() and (exc := task.exception()) is not None:
            self._logger.debug("Background task %s failed", task.get_name(), exc_info=exc)

    async def send_time(self, node: int | None = None) -> None:
        now = datetime.datetime.now(tz=datetime.UTC)
        time_secs = int(now.timestamp())
        admin_message = admin_pb2.AdminMessage()
        admin_message.set_time_only = time_secs
        await self.send_admin_message_await_response(node=node, message=admin_message, expect_response=False)

    async def reboot(self, seconds: int = 5, node: int | None = None) -> None:
        admin_message = admin_pb2.AdminMessage()
        admin_message.reboot_seconds = seconds
        await self.send_admin_message_await_response(node=node, message=admin_message, expect_response=False)

    async def set_owner(  # noqa: PLR0913
        self,
        long_name: str,
        short_name: str,
        *,
        is_licensed: bool = False,
        is_unmessagable: bool | None = None,
        node: int | None = None,
    ) -> None:
        admin_message = admin_pb2.AdminMessage()
        admin_message.set_owner.long_name = long_name
        admin_message.set_owner.short_name = short_name
        admin_message.set_owner.is_licensed = is_licensed
        # optional w protobufie: bez tej gałęzi radio zostawia dotychczasową wartość
        if is_unmessagable is not None:
            admin_message.set_owner.is_unmessagable = is_unmessagable
        await self._write_in_edit_transaction(node, admin_message)

    # Po zapisie w transakcji edycji firmware NIE restartuje radia sam, a starsze
    # wersje (np. oparte na 2.7) stosują część zmian dopiero po restarcie —
    # także LoRa. Restart po zatwierdzeniu daje pewność, że zmiana weszła na
    # każdej wersji firmware, i przywraca Bluetooth, który zatwierdzenie
    # transakcji wyłącza. Kanały, właściciel i ekran dotykowy działają od razu.
    _REBOOT_AFTER_CONFIG = frozenset({"device", "position", "power", "network", "display", "lora", "bluetooth", "security"})
    _NO_REBOOT_MODULES = frozenset({"statusmessage", "mesh_beacon", "traffic_management"})

    async def _send_admin_simple(self, node: int | None, **fields: Any) -> None:
        admin_message = admin_pb2.AdminMessage()
        for name, value in fields.items():
            setattr(admin_message, name, value)
        await self.send_admin_message_await_response(node=node, message=admin_message, expect_response=False)

    async def _write_in_edit_transaction(self, node: int | None, *admin_messages: admin_pb2.AdminMessage) -> None:
        """
        Zapis w transakcji edycji: begin_edit_settings → zapis → commit_edit_settings.

        Jeśli inny klient (aplikacja, klient webowy) otworzył transakcję i jej
        nie zamknął — np. zerwało mu połączenie w trakcie edycji — firmware
        stosował nasze zmiany tylko w pamięci i NIGDY ich nie zapisywał, a
        zmiany wymagające restartu w ogóle nie wchodziły. Wyglądało to tak,
        jakby ustawienia z integracji się nie przestawiały. Własne zatwierdzenie
        zamyka każdą wiszącą transakcję i zapisuje wszystko na dysk radia.
        """
        await self._send_admin_simple(node, begin_edit_settings=True)
        try:
            for admin_message in admin_messages:
                await self.send_admin_message_await_response(node=node, message=admin_message, expect_response=False)
        finally:
            await self._send_admin_simple(node, commit_edit_settings=True)

    async def _reboot_if_needed(self, node: int | None, *, section: str, is_module: bool) -> None:
        needs = section not in self._NO_REBOOT_MODULES if is_module else section in self._REBOOT_AFTER_CONFIG
        if not needs:
            return
        self._logger.info("Sekcja %s wymaga restartu radia — restart za 5 s", section)
        with contextlib.suppress(Exception):
            await self._send_admin_simple(node, reboot_seconds=5)

    async def set_channel(self, channel: Mapping[str, Any], node: int | None = None) -> None:
        """Zapisz kanał na radiu.

        Radio podmienia cały kanał, więc pola, których panel nie zna (id, use_aead, wyciszenie…),
        wracałyby do wartości domyślnych. Dlatego dla własnej bramki wychodzimy od kanału z
        lokalnej kopii, a przesłane wartości nakładamy na niego; po zapisie kopia się odświeża.
        Rola (PRIMARY, SECONDARY, DISABLED) należy do samego kanału, nie do jego ustawień.
        """
        from google.protobuf.json_format import ParseDict  # noqa: PLC0415

        channel_message = channel_pb2.Channel()
        index = int(channel.get("index", 0) or 0)
        cached = self._connected_node_channels if node is None else None
        if cached is not None and 0 <= index < len(cached):
            channel_message.CopyFrom(cached[index])
        if node is not None and node != self._connected_node_info.my_node_num:
            channel_message.CopyFrom(await self.request_remote_channel(node, index))
        ParseDict(dict(channel), channel_message, ignore_unknown_fields=True)

        admin_message = admin_pb2.AdminMessage()
        admin_message.set_channel.CopyFrom(channel_message)
        self._logger.info("Zapisuję kanał %d na radiu", index)
        await self._write_in_edit_transaction(node, admin_message)
        if cached is not None and 0 <= index < len(cached):
            cached[index] = channel_message

    async def reorder_channels(self, order: list[int]) -> None:
        """Ułóż kanały bramki w nowej kolejności; pominięte na liście są wyłączane.

        Przenosimy całe wiadomości z lokalnej kopii, więc razem z kanałem idzie wszystko,
        także pola, których panel nie pokazuje. Pierwszy na liście zostaje podstawowym.
        """
        cached = self._connected_node_channels
        if cached is None or len(set(order)) != len(order) or not order or not all(0 <= i < len(cached) for i in order):
            msg = "Niepoprawna kolejność kanałów"
            raise ValueError(msg)
        new_channels = []
        for index in range(len(cached)):
            channel = channel_pb2.Channel()
            if index < len(order):
                channel.CopyFrom(cached[order[index]])
                channel.role = channel_pb2.Channel.PRIMARY if index == 0 else channel_pb2.Channel.SECONDARY
            channel.index = index
            new_channels.append(channel)
        messages = []
        for index, channel in enumerate(new_channels):
            if channel != cached[index]:
                admin_message = admin_pb2.AdminMessage()
                admin_message.set_channel.CopyFrom(channel)
                messages.append(admin_message)
        if not messages:
            return
        self._logger.info("Zapisuję nową kolejność kanałów (%d zmian)", len(messages))
        await self._write_in_edit_transaction(None, *messages)
        for index, channel in enumerate(new_channels):
            cached[index] = channel

    async def device_action(self, action: str, node: int | None = None) -> None:
        """Restart, wyłączenie, reset fabryczny albo reset bazy węzłów."""
        admin_message = admin_pb2.AdminMessage()
        if action == "reboot":
            admin_message.reboot_seconds = 5
        elif action == "shutdown":
            admin_message.shutdown_seconds = 5
        elif action == "factory_reset":
            admin_message.factory_reset_config = 1
        elif action == "factory_reset_device":
            admin_message.factory_reset_device = 1
        elif action == "reboot_ota":
            admin_message.reboot_ota_seconds = 5
        elif action == "nodedb_reset":
            admin_message.nodedb_reset = 1
        else:
            msg = f"Unknown device action: {action}"
            raise ValueError(msg)
        await self.send_admin_message_await_response(node=node, message=admin_message, expect_response=False)

    async def set_node_favorite(self, node_num: int, favorite: bool, node: int | None = None) -> None:
        """Oznacz węzeł jako ulubiony na urządzeniu (albo zdejmij oznaczenie)."""
        admin_message = admin_pb2.AdminMessage()
        if favorite:
            admin_message.set_favorite_node = node_num
        else:
            admin_message.remove_favorite_node = node_num
        await self.send_admin_message_await_response(node=node, message=admin_message, expect_response=False)
        # Radio nie odsyła zmienionego wpisu węzła — bez tego panel pokazywałby
        # starą gwiazdkę aż do następnego pełnego pobrania bazy.
        if node is None and node_num in self._node_database:
            self._node_database[node_num]["isFavorite"] = bool(favorite)
            self._emit_node_changed(node_num)

    @staticmethod
    def _clean_values_for(message: google.protobuf.message.Message, values: Mapping[str, Any]) -> dict[str, Any]:
        """
        Przygotuj wartości z panelu do nałożenia na wiadomość protobuf.

        - klucze w camelCase albo snake_case — oba rozpoznawane,
        - None pomijamy (formularz nie ma tej wartości, zostaje bieżąca),
        - enum podany jako liczba w tekście („3”) zamieniamy na liczbę,
        - pola powtarzalne czyścimy przed nałożeniem, bo ParseDict dokleja je
          do istniejących (lista ignorowanych węzłów rosłaby przy każdym zapisie).
        """
        descriptor = message.DESCRIPTOR
        cleaned: dict[str, Any] = {}
        for key, value in values.items():
            if value is None:
                continue
            field = descriptor.fields_by_camelcase_name.get(key) or descriptor.fields_by_name.get(key)
            if field is None:
                continue
            # nowe protobuf (7+) ma is_repeated, starsze tylko label
            repeated = getattr(field, "is_repeated", None)
            if repeated is None:
                repeated = field.label == field.LABEL_REPEATED
            if repeated:
                message.ClearField(field.name)
            if field.enum_type is not None and isinstance(value, str) and value.lstrip("-").isdigit():
                value = int(value)
            cleaned[field.name] = value
        return cleaned

    def _resolve_config_section(self, section: str, *, is_module: bool | None) -> tuple[bool, Any]:
        """Znajdź sekcję: najpierw w grupie wskazanej przez panel, potem w drugiej."""
        order = [is_module] if is_module is not None else []
        order += [flag for flag in (False, True) if flag not in order]
        for module in order:
            container = module_config_pb2.ModuleConfig() if module else config_pb2.Config()
            descriptor = container.DESCRIPTOR
            field = descriptor.fields_by_camelcase_name.get(section) or descriptor.fields_by_name.get(section)
            if field is not None:
                return module, field
        msg = f"Unknown config section: {section}"
        raise ValueError(msg)

    async def write_config_section(
        self,
        section: str,
        values: Mapping[str, Any],
        *,
        is_module: bool | None = None,
        node: int | None = None,
    ) -> None:
        """Zapisz jedną sekcję konfiguracji urządzenia.

        Firmware NIE scala sekcji — set_config podmienia całą sekcję (np. całe
        config.lora) tym, co przyszło. Dlatego dla własnej bramki zaczynamy od
        bieżącej sekcji z lokalnej kopii i dopiero na nią nakładamy wartości z
        panelu. Wcześniej wysyłaliśmy same pola z formularza, więc wszystko,
        czego formularz nie pokazywał, radio zerowało: zapis sekcji
        Bezpieczeństwo kasował klucze PKI i klucze administratora, a zapis
        niepełnej sekcji LoRa mógł wyzerować region i nadawanie.

        Grupę (config / moduleConfig) rozpoznajemy po nazwie sekcji — panel
        zgadywał ją po tym, czy sekcja jest w pobranej konfiguracji, a sekcja
        z samymi wartościami domyślnymi w ogóle się tam nie pojawia.
        """
        from google.protobuf.json_format import ParseDict  # noqa: PLC0415

        module, field = self._resolve_config_section(section, is_module=is_module)
        values = dict(values)

        if not module and field.name == "device_ui":
            # Ekran dotykowy: firmware ignoruje set_config.device_ui — zapis
            # idzie przez store_ui_config, na bazie bieżących ustawień ekranu.
            await self._write_device_ui(values, node=node)
            return

        # Pola formularza, których nie ma w samej sekcji — mają własne
        # wiadomości administracyjne. Wcześniej były po cichu pomijane.
        extra_messages: list[admin_pb2.AdminMessage] = []
        fixed = {k: values.pop(k) for k in ("fixedLat", "fixedLng", "fixedAltitude", "fixed_lat", "fixed_lng", "fixed_altitude") if k in values}
        canned = values.pop("messages", None) if module and field.name == "canned_message" else None
        mqtt_port = values.pop("port", None) if module and field.name == "mqtt" else None
        ringtone = values.pop("ringtone", None) if module and field.name == "external_notification" else None

        container = module_config_pb2.ModuleConfig() if module else config_pb2.Config()
        target = getattr(container, field.name)

        previous = None
        if node is None:
            current_all = self._connected_node_module_config if module else self._connected_node_local_config
            with contextlib.suppress(ValueError):  # sekcja, której lokalna kopia nie zna
                if current_all is not None and current_all.HasField(field.name):
                    previous = getattr(current_all, field.name)
                    target.CopyFrom(previous)
        elif node != self._connected_node_info.my_node_num:
            # Zdalny węzeł: bez bieżącej sekcji zapis wyzerowałby wszystko, czego formularz nie pokazuje.
            previous = await self.request_remote_section(node, field.name, is_module=module)
            target.CopyFrom(previous)

        ParseDict(self._clean_values_for(target, values), target, ignore_unknown_fields=True)
        # Sekcje siedzą w oneof — bez tego zapis samych wartości domyślnych
        # (np. wyłączenie przełącznika) nie oznaczyłby wariantu jako obecnego.
        target.SetInParent()

        if mqtt_port is not None:
            # Radio trzyma port w adresie („host:port”); 1883 to domyślny i go nie dopisujemy.
            host = (target.address or "").rsplit(":", 1)[0] if ":" in (target.address or "") else (target.address or "")
            with contextlib.suppress(TypeError, ValueError):
                port = int(mqtt_port)
                target.address = host if not host or port in (0, 1883) else f"{host}:{port}"

        if not module and field.name == "position" and (fixed or previous is not None):
            was_fixed = bool(previous is not None and previous.fixed_position)
            if target.fixed_position:
                lat = fixed.get("fixedLat", fixed.get("fixed_lat"))
                lng = fixed.get("fixedLng", fixed.get("fixed_lng"))
                if lat not in (None, "") and lng not in (None, "") and (float(lat) or float(lng)):
                    position = mesh_pb2.Position()
                    position.latitude_i = round(float(lat) * 1e7)
                    position.longitude_i = round(float(lng) * 1e7)
                    alt = fixed.get("fixedAltitude", fixed.get("fixed_altitude"))
                    position.altitude = round(float(alt or 0))
                    position.time = int(time.time())
                    position.location_source = mesh_pb2.Position.LocSource.LOC_MANUAL
                    self.note_fixed_position(float(lat), float(lng), float(alt or 0))
                    fixed_message = admin_pb2.AdminMessage()
                    fixed_message.set_fixed_position.CopyFrom(position)
                    extra_messages.append(fixed_message)
            elif was_fixed:
                remove_message = admin_pb2.AdminMessage()
                remove_message.remove_fixed_position = True
                extra_messages.append(remove_message)

        if canned is not None:
            canned_message = admin_pb2.AdminMessage()
            canned_message.set_canned_message_module_messages = str(canned)
            extra_messages.append(canned_message)

        if ringtone is not None:
            ringtone_message = admin_pb2.AdminMessage()
            ringtone_message.set_ringtone_message = str(ringtone)
            extra_messages.append(ringtone_message)

        admin_message = admin_pb2.AdminMessage()
        if module:
            admin_message.set_module_config.CopyFrom(container)
        else:
            admin_message.set_config.CopyFrom(container)

        self._logger.info("Zapisuję sekcję konfiguracji %s na radiu", field.name)
        await self._write_in_edit_transaction(node, admin_message, *extra_messages)
        # Radio nie odsyła zmienionej konfiguracji, a panel czyta lokalną kopię —
        # bez tego po zapisie i odświeżeniu widać byłoby jeszcze stare wartości.
        if node is None:
            if module:
                self._process_connected_node_module_config(container)
            else:
                self._process_connected_node_config(container)
            if canned is not None:
                self._canned_messages = str(canned)
        await self._reboot_if_needed(node, section=field.name, is_module=module)

    async def _write_device_ui(self, values: Mapping[str, Any], *, node: int | None) -> None:
        from google.protobuf.json_format import ParseDict  # noqa: PLC0415

        ui = device_ui_pb2.DeviceUIConfig()
        if node is None and self._connected_node_device_ui is not None:
            ui.CopyFrom(self._connected_node_device_ui)
        elif node is not None and node != self._connected_node_info.my_node_num:
            ui.CopyFrom(await self.request_remote_section(node, "device_ui", is_module=False))
        ParseDict(self._clean_values_for(ui, values), ui, ignore_unknown_fields=True)
        admin_message = admin_pb2.AdminMessage()
        admin_message.store_ui_config.CopyFrom(ui)
        self._logger.info("Zapisuję ustawienia ekranu (device UI) na radiu")
        await self.send_admin_message_await_response(node=node, message=admin_message, expect_response=False)
        if node is None:
            self._connected_node_device_ui = ui

    async def set_node_ignored(self, node_num: int, ignored: bool, node: int | None = None) -> None:
        """Oznacz węzeł jako ignorowany na urządzeniu (albo zdejmij oznaczenie)."""
        admin_message = admin_pb2.AdminMessage()
        if ignored:
            admin_message.set_ignored_node = node_num
        else:
            admin_message.remove_ignored_node = node_num
        await self.send_admin_message_await_response(node=node, message=admin_message, expect_response=False)
        if node is None and node_num in self._node_database:
            self._node_database[node_num]["isIgnored"] = bool(ignored)
            if ignored:
                # firmware zdejmuje ulubienie z ignorowanego węzła
                self._node_database[node_num]["isFavorite"] = False
            self._emit_node_changed(node_num)

    async def remove_node_from_database(self, node_num_to_remove: int, node: int | None = None) -> bool:
        """Ask the connected node to drop a stale entry from its own on-device node database.

        Uses the ack-confirmed send (not send_admin_message_await_response with
        expect_response=False) so a failed delivery is actually detectable instead of
        silently doing nothing — the previous version never confirmed anything was
        delivered.
        """
        admin_message = admin_pb2.AdminMessage()
        admin_message.remove_by_nodenum = node_num_to_remove
        if node is None:
            await self._connected_node_ready.wait()
            node = self._connected_node_info.my_node_num
        # Czekamy WYŁĄCZNIE na ACK (want_response=False). Wcześniej szło to
        # przez send_admin_message(ack=True), które ustawiało też
        # want_response=True — a firmware na remove_by_nodenum nie odsyła
        # żadnej odpowiedzi AdminMessage, tylko routing NO_RESPONSE. Wywołanie
        # czekało więc bez końca na odpowiedź, która nigdy nie przychodzi:
        # panel wisiał, a węzeł zostawał na liście, mimo że radio zdążyło go
        # już usunąć.
        try:
            admin_channel, admin_pki_key = self._admin_routing(node)
            ack = await asyncio.wait_for(
                self._connection.send_mesh_packet(
                    channel_index=admin_channel,
                    pki_public_key=admin_pki_key,
                    to_node=node,
                    message=admin_message,
                    port_num=portnums_pb2.PortNum.ADMIN_APP,
                    priority=MeshPacket.Priority.RELIABLE,
                    want_response=False,
                    ack=True,
                ),
                timeout=15,
            )
        except TimeoutError:
            self._logger.info("No ACK from the radio for removing node %d within 15 s", node_num_to_remove)
            return False

        removed = False
        if ack is not None:
            routing = ack.app_payload
            error = (
                routing.error_reason
                if routing is not None and routing.HasField("error_reason")
                else mesh_pb2.Routing.Error.NONE
            )
            if error == mesh_pb2.Routing.Error.NONE:
                removed = True
            else:
                self._logger.warning(
                    "Radio rejected removing node %d: %s",
                    node_num_to_remove,
                    mesh_pb2.Routing.Error.Name(error),
                )
        if removed:
            # The device only confirmed removing this from its own on-device
            # database — our local _node_database (built up client-side from
            # NodeInfo/position/telemetry packets received over time) is a
            # separate cache that never gets told about it. Without this,
            # async_get_all_nodes() (and anything reading from it, like the
            # "add a node" picker in the options flow) would keep offering
            # this node forever, even though it's genuinely gone from the
            # device's own node database.
            self._node_database.pop(node_num_to_remove, None)
            self._emit_node_changed(node_num_to_remove)
        return removed

    async def write_timezone_if_needed(self, node: int | None = None) -> bool:
        tz_string = await asyncio.get_running_loop().run_in_executor(None, self._get_tz_string)
        if tz_string is None:
            return False

        device_config = await self.request_device_config(node=node)
        if not device_config.tzdef or device_config.tzdef != tz_string:
            device_config.tzdef = tz_string
            await self.write_device_config(device_config, node=node)
            return True
        return False

    def _get_tz_string(self) -> str | None:
        try:
            now = datetime.datetime.now()  # noqa: DTZ005
            local_now = now.astimezone()
            local_tz = local_now.tzinfo
            local_tzname = local_tz.tzname(local_now)
            zoneinfo_file = Path("/usr/share/zoneinfo/" + local_tzname)
            with zoneinfo_file.open("rb") as file:
                data = file.read().split(b"\n")[-2]
                return data.decode("utf-8")
        except Exception:  # noqa: BLE001
            return None

    async def request_connection_status(self, node: int | None = None) -> connection_status_pb2.DeviceConnectionStatus:
        admin_message = admin_pb2.AdminMessage()
        admin_message.get_device_connection_status_request = True

        response = await self.send_admin_message_await_response(node=node, message=admin_message, expect_response=True)
        return response.app_payload.get_device_connection_status_response

    async def request_device_config(self, node: int | None = None) -> config_pb2.Config.DeviceConfig:
        admin_message = admin_pb2.AdminMessage()
        admin_message.get_config_request = admin_pb2.AdminMessage.ConfigType.DEVICE_CONFIG

        response = await self.send_admin_message_await_response(node=node, message=admin_message)

        return response.app_payload.get_config_response.device

    async def write_device_config(self, lora: config_pb2.Config.DeviceConfig, node: int | None = None) -> None:
        admin_message = admin_pb2.AdminMessage()
        config = config_pb2.Config()
        config.device.CopyFrom(lora)
        admin_message.set_config.CopyFrom(config)

        await self.send_admin_message_await_response(node=node, message=admin_message, expect_response=False)

    async def request_lora_config(self, node: int | None = None) -> config_pb2.Config.LoRaConfig:
        admin_message = admin_pb2.AdminMessage()
        admin_message.get_config_request = admin_pb2.AdminMessage.ConfigType.LORA_CONFIG

        response = await self.send_admin_message_await_response(node=node, message=admin_message)

        return response.app_payload.get_config_response.lora

    async def write_lora_config(self, lora: config_pb2.Config.LoRaConfig, node: int | None = None) -> None:
        admin_message = admin_pb2.AdminMessage()
        config = config_pb2.Config()
        config.lora.CopyFrom(lora)
        admin_message.set_config.CopyFrom(config)

        await self.send_admin_message_await_response(node=node, message=admin_message, expect_response=False)

    # ── zdalne zarządzanie węzłem (jak „Administracja” w aplikacji) ──────────

    _CONFIG_TYPES: ClassVar[dict[str, int]] = {
        "device": admin_pb2.AdminMessage.ConfigType.DEVICE_CONFIG,
        "position": admin_pb2.AdminMessage.ConfigType.POSITION_CONFIG,
        "power": admin_pb2.AdminMessage.ConfigType.POWER_CONFIG,
        "network": admin_pb2.AdminMessage.ConfigType.NETWORK_CONFIG,
        "display": admin_pb2.AdminMessage.ConfigType.DISPLAY_CONFIG,
        "lora": admin_pb2.AdminMessage.ConfigType.LORA_CONFIG,
        "bluetooth": admin_pb2.AdminMessage.ConfigType.BLUETOOTH_CONFIG,
        "security": admin_pb2.AdminMessage.ConfigType.SECURITY_CONFIG,
    }
    _MODULE_CONFIG_TYPES: ClassVar[dict[str, int]] = {
        "mqtt": admin_pb2.AdminMessage.ModuleConfigType.MQTT_CONFIG,
        "serial": admin_pb2.AdminMessage.ModuleConfigType.SERIAL_CONFIG,
        "external_notification": admin_pb2.AdminMessage.ModuleConfigType.EXTNOTIF_CONFIG,
        "store_forward": admin_pb2.AdminMessage.ModuleConfigType.STOREFORWARD_CONFIG,
        "range_test": admin_pb2.AdminMessage.ModuleConfigType.RANGETEST_CONFIG,
        "telemetry": admin_pb2.AdminMessage.ModuleConfigType.TELEMETRY_CONFIG,
        "canned_message": admin_pb2.AdminMessage.ModuleConfigType.CANNEDMSG_CONFIG,
        "audio": admin_pb2.AdminMessage.ModuleConfigType.AUDIO_CONFIG,
        "remote_hardware": admin_pb2.AdminMessage.ModuleConfigType.REMOTEHARDWARE_CONFIG,
        "neighbor_info": admin_pb2.AdminMessage.ModuleConfigType.NEIGHBORINFO_CONFIG,
        "ambient_lighting": admin_pb2.AdminMessage.ModuleConfigType.AMBIENTLIGHTING_CONFIG,
        "detection_sensor": admin_pb2.AdminMessage.ModuleConfigType.DETECTIONSENSOR_CONFIG,
        "paxcounter": admin_pb2.AdminMessage.ModuleConfigType.PAXCOUNTER_CONFIG,
        "statusmessage": admin_pb2.AdminMessage.ModuleConfigType.STATUSMESSAGE_CONFIG,
        "traffic_management": admin_pb2.AdminMessage.ModuleConfigType.TRAFFICMANAGEMENT_CONFIG,
        "mesh_beacon": admin_pb2.AdminMessage.ModuleConfigType.MESHBEACON_CONFIG,
    }
    REMOTE_CHANNEL_COUNT = 8

    async def request_remote_section(self, node: int, section: str, *, is_module: bool | None = None) -> Message:
        """Bieżąca sekcja konfiguracji zdalnego węzła — podstawa zapisu, bo firmware podmienia całą sekcję."""
        module, field = self._resolve_config_section(section, is_module=is_module)
        request = admin_pb2.AdminMessage()
        if not module and field.name == "device_ui":
            request.get_ui_config_request = True
        elif module and field.name in self._MODULE_CONFIG_TYPES:
            request.get_module_config_request = self._MODULE_CONFIG_TYPES[field.name]
        elif not module and field.name in self._CONFIG_TYPES:
            request.get_config_request = self._CONFIG_TYPES[field.name]
        else:
            msg = f"Section {section} cannot be read from a remote node"
            raise ValueError(msg)
        response = await self.send_admin_message_await_response(node=node, message=request, expect_response=True)
        payload = response.app_payload
        if not module and field.name == "device_ui":
            return payload.get_ui_config_response
        container = payload.get_module_config_response if module else payload.get_config_response
        if not container.HasField(field.name):
            # Zapis na pustej podstawie wyzerowałby wszystko, czego formularz nie pokazuje.
            msg = f"Remote node did not return section {field.name}"
            raise MeshInterfaceRequestError(msg, reason="no_response")
        return getattr(container, field.name)

    async def request_remote_channel(self, node: int, index: int) -> channel_pb2.Channel:
        request = admin_pb2.AdminMessage()
        request.get_channel_request = index + 1  # firmware numeruje od 1; 0 oznacza brak
        response = await self.send_admin_message_await_response(node=node, message=request, expect_response=True)
        return response.app_payload.get_channel_response

    async def request_remote_owner(self, node: int) -> mesh_pb2.User:
        request = admin_pb2.AdminMessage()
        request.get_owner_request = True
        response = await self.send_admin_message_await_response(node=node, message=request, expect_response=True)
        return response.app_payload.get_owner_response

    async def request_remote_canned_messages(self, node: int) -> str:
        request = admin_pb2.AdminMessage()
        request.get_canned_message_module_messages_request = True
        response = await self.send_admin_message_await_response(node=node, message=request, expect_response=True)
        return response.app_payload.get_canned_message_module_messages_response

    async def fetch_remote_node_config(
        self,
        node: int,
        *,
        sections: Iterable[str] | None = None,
        channels: bool = True,
        owner: bool = True,
        canned: bool = True,
        force_session: bool = True,
    ) -> dict[str, Any]:
        """Całe ustawienia zdalnego węzła (jak aplikacja po wejściu w „Administrację”).

        Odczyt idzie zapytaniami po kolei (po kilka naraz, żeby nie zapchać łącza radiowego); sekcji,
        której węzeł nie odda mimo ponowienia, brakuje w wyniku i trafia na listę ``missing``.
        """
        await self.ensure_admin_session(node, force=force_session)
        wanted = None if sections is None else set(sections)
        local = localonly_pb2.LocalConfig()
        module_cfg = localonly_pb2.LocalModuleConfig()
        result: dict[str, Any] = {
            "local": local,
            "module": module_cfg,
            "device_ui": None,
            "channels": [],
            "owner": None,
            "canned": None,
            "missing": [],
            "errors": {},  # przyczyna porażki każdej brakującej sekcji — panel pokazuje ją zamiast domyślnych wartości
            "fetched": [],  # tylko to, co węzeł naprawdę oddał — reszty nie wolno pokazywać jako "ustawienia"
            "metadata": self.remote_metadata(node),
        }
        limit = asyncio.Semaphore(3)

        async def fetch(label: str, factory: Callable[[], Awaitable[Any]]) -> Any:
            async with limit:
                for attempt in range(2):
                    try:
                        return await factory()
                    except MeshtasticError as err:
                        self._logger.warning(
                            "Zdalny odczyt %s z !%08x nieudany (próba %d): %s", label, node, attempt + 1, err
                        )
                        result["errors"][label] = str(err) or type(err).__name__
                result["missing"].append(label)
                return None

        async def section(name: str, *, module: bool) -> None:
            value = await fetch(name, lambda: self.request_remote_section(node, name, is_module=module))
            if value is None:
                return
            result["fetched"].append(name)
            target = module_cfg if module else local
            if name == "device_ui":
                result["device_ui"] = value
            elif name in target.DESCRIPTOR.fields_by_name:
                getattr(target, name).CopyFrom(value)

        async def channel(index: int) -> None:
            value = await fetch(f"channel_{index}", lambda: self.request_remote_channel(node, index))
            if value is not None:
                result["channels"].append(value)
                result["fetched"].append(f"channel_{index}")

        async def get_owner() -> None:
            result["owner"] = await fetch("owner", lambda: self.request_remote_owner(node))
            if result["owner"] is not None:
                result["fetched"].append("owner")

        async def get_canned() -> None:
            result["canned"] = await fetch("canned", lambda: self.request_remote_canned_messages(node))
            if result["canned"] is not None:
                result["fetched"].append("canned")

        def want(name: str) -> bool:
            return wanted is None or name in wanted

        await asyncio.gather(
            *[section(name, module=False) for name in (*self._CONFIG_TYPES, "device_ui") if want(name)],
            *[section(name, module=True) for name in self._MODULE_CONFIG_TYPES if want(name)],
            *([channel(index) for index in range(self.REMOTE_CHANNEL_COUNT)] if channels else []),
            *([get_owner()] if owner else []),
            *([get_canned()] if canned else []),
        )
        result["channels"].sort(key=lambda c: c.index)
        return result

    # Moduł Remote Hardware ma w firmware własny kanał (zwykle o nazwie „gpio”); dokumentacja
    # Meshtastic przyjmuje, że stoi tuż po kanale głównym, czyli pod indeksem 1 — tak jak w aplikacji.
    GPIO_CHANNEL_INDEX = 1

    def _gpio_channel_index(self) -> int:
        for channel in self._connected_node_channels or []:
            if channel.settings and channel.settings.name.lower() == "gpio" and channel.role != channel_pb2.Channel.Role.DISABLED:
                return channel.index
        return self.GPIO_CHANNEL_INDEX

    async def write_gpio(self, node: int, mask: int, value: int) -> None:
        """Ustaw piny z maski na wartości z ``value`` (moduł Remote Hardware zdalnego węzła)."""
        hardware = remote_hardware_pb2.HardwareMessage()
        hardware.type = remote_hardware_pb2.HardwareMessage.Type.WRITE_GPIOS
        hardware.gpio_mask = mask
        hardware.gpio_value = value
        await self._send_message_await_response(
            node=node,
            message=hardware,
            port_num=portnums_pb2.PortNum.REMOTE_HARDWARE_APP,
            channel_index=self._gpio_channel_index(),
            want_response=False,
        )

    async def read_gpio(self, node: int, mask: int) -> int:
        """Odczytaj stan pinów z maski; zwraca maskę wartości (bit = stan pinu)."""
        hardware = remote_hardware_pb2.HardwareMessage()
        hardware.type = remote_hardware_pb2.HardwareMessage.Type.READ_GPIOS
        hardware.gpio_mask = mask
        response = await self._send_message_await_response(
            node=node,
            message=hardware,
            port_num=portnums_pb2.PortNum.REMOTE_HARDWARE_APP,
            channel_index=self._gpio_channel_index(),
            want_response=True,
        )
        reply = remote_hardware_pb2.HardwareMessage()
        reply.ParseFromString(response.data.payload)
        if reply.type != remote_hardware_pb2.HardwareMessage.Type.READ_GPIOS_REPLY:
            msg = "Unexpected reply to GPIO read"
            raise MeshInterfaceRequestError(msg, reason="no_response")
        return reply.gpio_value

    async def add_manual_contact(self, node_num: int, long_name: str, short_name: str, node: int | None = None) -> None:
        """Dodaj kontakt (numer + nazwy) do bazy węzłów radia — własnego (``node=None``) albo zdalnego."""
        user = mesh_pb2.User()
        user.id = f"!{node_num:08x}"
        user.long_name = long_name
        user.short_name = short_name
        contact = admin_pb2.SharedContact()
        contact.node_num = node_num
        contact.user.CopyFrom(user)
        admin_message = admin_pb2.AdminMessage()
        admin_message.add_contact.CopyFrom(contact)
        await self.send_admin_message_await_response(node=node, message=admin_message, expect_response=False)
        if node is None and node_num != self.BROADCAST_NUM:
            # Radio nie odsyła nowego wpisu — bez tego węzeł pojawiłby się dopiero po pełnym pobraniu bazy.
            db_node = self._get_or_create_node(node_num)
            db_user = db_node.setdefault("user", {})
            db_user.update({"id": user.id, "longName": long_name, "shortName": short_name})
            self._emit_node_changed(node_num)
            await self._notify_node_update(node_num)

    async def request_telemetry(
        self,
        node: int | MeshNode,
        telemetry_type: TelemetryType,
        timeout: float = UNDEFINED,  # noqa: ASYNC109
    ) -> telemetry_pb2.Telemetry:
        telemetry = telemetry_pb2.Telemetry()

        if telemetry_type == TelemetryType.DEVICE_METRICS:
            telemetry.device_metrics.CopyFrom(telemetry_pb2.DeviceMetrics())
        elif telemetry_type == TelemetryType.ENVIRONMENT_METRICS:
            telemetry.environment_metrics.CopyFrom(telemetry_pb2.EnvironmentMetrics())
        elif telemetry_type == TelemetryType.AIR_QUALITY_METRICS:
            telemetry.air_quality_metrics.CopyFrom(telemetry_pb2.AirQualityMetrics())
        elif telemetry_type == TelemetryType.POWER_METRICS:
            telemetry.power_metrics.CopyFrom(telemetry_pb2.PowerMetrics())
        elif telemetry_type == TelemetryType.HOST_METRICS:
            telemetry.host_metrics.CopyFrom(telemetry_pb2.HostMetrics())
        elif telemetry_type == TelemetryType.LOCAL_STATS:
            telemetry.local_stats.CopyFrom(telemetry_pb2.LocalStats())
        else:
            msg = "Invalid telemetry type"
            raise ValueError(msg)

        response = await self._send_message_await_response(
            node=node.id if isinstance(node, MeshNode) else node,
            message=telemetry,
            port_num=portnums_pb2.PortNum.TELEMETRY_APP,
            want_response=True,
            timeout=timeout,
        )
        return response.app_payload

    async def request_pax(self, node: int, timeout: float = UNDEFINED) -> paxcount_pb2.Paxcount:  # noqa: ASYNC109
        response = await self._send_message_await_response(
            node=node,
            message=paxcount_pb2.Paxcount(),
            port_num=portnums_pb2.PortNum.PAXCOUNTER_APP,
            want_response=True,
            timeout=timeout,
        )
        payload = response.app_payload
        return payload if isinstance(payload, paxcount_pb2.Paxcount) else paxcount_pb2.Paxcount.FromString(payload)

    async def request_user_info(self, node: int, timeout: float = UNDEFINED) -> None:  # noqa: ASYNC109
        """Wymiana informacji o użytkowniku: wysyłamy swoje i prosimy o odpowiedź."""
        own = (self.connected_node() or {}).get("user")
        if not own:
            raise MeshtasticError("Own user info is not known yet")
        user = ParseDict(own, mesh_pb2.User(), ignore_unknown_fields=True)
        await self._send_message_await_response(
            node=node,
            message=user,
            port_num=portnums_pb2.PortNum.NODEINFO_APP,
            want_response=True,
            timeout=timeout,
        )

    async def request_position(
        self,
        node: int | MeshNode,
        timeout: float = UNDEFINED,  # noqa: ASYNC109
    ) -> telemetry_pb2.Telemetry:
        position = mesh_pb2.Position()
        response = await self._send_message_await_response(
            node=node.id if isinstance(node, MeshNode) else node,
            message=position,
            port_num=portnums_pb2.PortNum.POSITION_APP,
            want_response=True,
            timeout=timeout,
        )
        return response.app_payload

    async def _send_message_await_response(  # noqa: PLR0913
        self,
        node: int,
        message: google.protobuf.message.Message | bytes,
        port_num: portnums_pb2.PortNum.ValueType,
        channel_index: int | None = None,
        from_node: int | None = None,
        *,
        want_response: bool = False,
        pki_public_key: bytes | None = None,
        timeout: float = UNDEFINED,  # noqa: ASYNC109
    ) -> Packet:
        actual_timeout = (
            timeout if timeout is not UNDEFINED else (self._response_timeout if want_response else self._ack_timeout)
        )
        ack_received = asyncio.Event()
        error_queue = asyncio.Queue()

        async def on_ack(packet: Packet[mesh_pb2.Routing]) -> None:
            ack_received.set()
            if packet.app_payload.error_reason != mesh_pb2.Routing.Error.NONE:
                error_queue.put_nowait(MeshRoutingError(packet.app_payload.error_reason))

        abort_on_error_task = asyncio.create_task(error_queue.get())
        send_packet_task = asyncio.create_task(
            self._connection.send_mesh_packet(
                to_node=node,
                message=message,
                port_num=port_num,
                priority=mesh_pb2.MeshPacket.Priority.RELIABLE,
                ack=True,
                want_response=want_response,
                channel_index=channel_index,
                from_node=from_node,
                pki_public_key=pki_public_key,
                ack_callback=on_ack,
            )
        )

        pending: set[asyncio.Task] = {abort_on_error_task, send_packet_task}
        try:
            done, pending = await asyncio.wait(
                pending, timeout=actual_timeout, return_when=asyncio.FIRST_COMPLETED
            )
            # odmowa radia kończy oba zadania naraz — najpierw powód odmowy
            if abort_on_error_task in done:
                raise abort_on_error_task.result()
            if send_packet_task in done:
                return send_packet_task.result()
            if not ack_received.is_set():
                msg = f"No acknowledgement received within {actual_timeout} seconds"
                raise MeshInterfaceRequestError(msg, reason="no_ack")
            msg = f"No response received within {actual_timeout} seconds"
            raise MeshInterfaceRequestError(msg, reason="no_response")
        finally:
            for p in pending:
                p.cancel()

    async def send_admin_message(
        self, node: int, message: admin_pb2.AdminMessage, *, ack: bool = True
    ) -> None | tuple[mesh_pb2.Data, mesh_pb2.FromRadio]:
        channel_index, pki_key = self._admin_routing(node)
        return await self._connection.send_mesh_packet(
            channel_index=channel_index,
            pki_public_key=pki_key,
            to_node=node,
            message=message,
            port_num=portnums_pb2.PortNum.ADMIN_APP,
            priority=MeshPacket.Priority.RELIABLE,
            want_response=ack,
            ack=ack,
        )

    # Firmware uważa klucz sesji za ważny ok. 300 s — odnawiamy wcześniej.
    ADMIN_SESSION_TTL = 240.0

    async def send_admin_message_await_response(
        self,
        node: int | None,
        message: admin_pb2.AdminMessage,
        *,
        timeout: float = UNDEFINED,  # noqa: ASYNC109
        expect_response: bool = True,
    ) -> Packet[admin_pb2.AdminMessage]:
        await self._connected_node_ready.wait()
        my_node = self._connected_node_info.my_node_num
        if node is None:
            node = my_node
        # Zdalny węzeł przyjmuje polecenia zmieniające tylko z aktualnym kluczem sesji, który dostaje się
        # w odpowiedzi na dowolne zapytanie. Odczyty (get_*) go nie wymagają.
        variant = message.WhichOneof("payload_variant")
        needs_session = node != my_node and variant is not None and not variant.startswith("get_")
        for attempt in range(2):
            if needs_session:
                message.session_passkey = await self.ensure_admin_session(node, force=attempt > 0)
            route_channel, route_key = self._admin_routing(node)
            if node != my_node:
                self._logger.warning(
                    "Zdalny admin → !%08x: %s (próba %d, kanał=%d, PKC=%s, klucz odbiorcy=%dB, nasz klucz=%dB)",
                    node,
                    variant,
                    attempt + 1,
                    route_channel,
                    bool(route_key),
                    len(self._pkc_key(node)),
                    len(self._pkc_key(my_node)),
                )
            try:
                response = await self._send_message_await_response(
                    node=node,
                    message=message,
                    port_num=portnums_pb2.PortNum.ADMIN_APP,
                    channel_index=route_channel,
                    pki_public_key=route_key,
                    want_response=expect_response,
                    timeout=timeout,
                )
            except MeshRoutingError as err:
                if node != my_node:
                    self._logger.warning(
                        "Zdalny admin ← !%08x: %s odrzucone przez sieć: %s", node, variant, err
                    )
                if needs_session and attempt == 0 and err.error == mesh_pb2.Routing.Error.ADMIN_BAD_SESSION_KEY:
                    self._admin_sessions.pop(node, None)
                    continue
                raise
            except Exception as err:
                if node != my_node:
                    self._logger.warning(
                        "Zdalny admin ← !%08x: %s bez odpowiedzi: %s: %s", node, variant, type(err).__name__, err
                    )
                raise
            if node != my_node:
                # Odpowiedź musi pochodzić od pytanego węzła. Gdyby przyszła od kogoś innego (np. od
                # własnej bramki), pokazalibyśmy cudze ustawienia jako ustawienia zdalnego węzła.
                sender = getattr(response, "from_id", None)
                if sender is not None and sender != node:
                    self._logger.warning(
                        "Zdalny admin: odpowiedź na %s przyszła od !%08x zamiast od !%08x — odrzucona",
                        variant,
                        sender,
                        node,
                    )
                    msg = f"Response came from a different node (!{sender:08x})"
                    raise MeshInterfaceRequestError(msg, reason="wrong_sender")
                self._note_admin_session(node, response)
            return response
        msg = "Remote admin session could not be established"  # pragma: no cover
        raise MeshInterfaceRequestError(msg, reason="no_session")  # pragma: no cover

    def _note_admin_session(self, node: int, response: Packet | None) -> None:
        """Każda odpowiedź administracyjna niesie świeży klucz sesji — zapamiętaj go."""
        try:
            payload = response.app_payload if response is not None else None
            if isinstance(payload, admin_pb2.AdminMessage) and payload.session_passkey:
                self._admin_sessions[node] = (bytes(payload.session_passkey), time.monotonic())
        except Exception:  # noqa: BLE001 - klucz jest best-effort, nie może zepsuć udanego polecenia
            self._logger.debug("Nie udało się odczytać klucza sesji z odpowiedzi", exc_info=True)

    def admin_session_age(self, node: int) -> float | None:
        """Ile sekund temu pobrano ważny klucz sesji zdalnego węzła (None = brak sesji)."""
        cached = self._admin_sessions.get(node)
        if cached is None:
            return None
        age = time.monotonic() - cached[1]
        return age if age < self.ADMIN_SESSION_TTL else None

    async def ensure_admin_session(self, node: int, *, force: bool = False) -> bytes:
        """Klucz sesji administratora zdalnego węzła; w razie potrzeby pobiera nowy (zapytanie o metadane)."""
        await self._connected_node_ready.wait()
        if node == self._connected_node_info.my_node_num:
            return b""
        lock = self._admin_session_locks.setdefault(node, asyncio.Lock())
        async with lock:
            if not force and self.admin_session_age(node) is not None:
                return self._admin_sessions[node][0]
            request = admin_pb2.AdminMessage()
            request.get_device_metadata_request = True
            response = await self.send_admin_message_await_response(node=node, message=request, expect_response=True)
            payload = response.app_payload
            passkey = bytes(payload.session_passkey) if isinstance(payload, admin_pb2.AdminMessage) else b""
            if not passkey:
                msg = "Remote node returned no admin session key"
                raise MeshInterfaceRequestError(msg, reason="no_session")
            self._admin_sessions[node] = (passkey, time.monotonic())
            if payload.HasField("get_device_metadata_response"):
                self._remote_metadata[node] = message_to_dict(payload.get_device_metadata_response)
            return passkey

    def remote_metadata(self, node: int) -> dict[str, Any] | None:
        return self._remote_metadata.get(node)

    def _pkc_key(self, node: int) -> bytes:
        """Klucz publiczny węzła z bazy węzłów (pusty, gdy go nie znamy)."""
        user = (self._node_database.get(node) or {}).get("user") or {}
        raw = user.get("publicKey") or user.get("public_key") or ""
        if isinstance(raw, (bytes, bytearray)):
            return bytes(raw)
        try:
            return base64.b64decode(raw) if raw else b""
        except (ValueError, TypeError):
            return b""

    def _node_has_pkc(self, node: int) -> bool:
        """Jak w aplikacji: PKC dla administracji, gdy klucz publiczny mają oba węzły (nasza bramka i zdalny)."""
        return bool(self._pkc_key(node)) and bool(self._pkc_key(self._connected_node_info.my_node_num))

    def _admin_routing(self, node: int) -> tuple[int, bytes | None]:
        """(indeks kanału, klucz PKC) dla pakietu administracyjnego do ``node``."""
        index = self._get_admin_channel_index(node=node)
        if index == self.PKC_CHANNEL_INDEX:
            return 0, self._pkc_key(node)
        return index, None

    def _get_admin_channel_index(self, node: int) -> int:
        if node == self._connected_node_info.my_node_num:
            return 0

        if self._node_has_pkc(node):
            return self.PKC_CHANNEL_INDEX

        for c in self._connected_node_channels or []:
            if c.settings and c.settings.name.lower() == "admin":
                return c.index
        return 0

    async def send_text_message(  # noqa: PLR0912, PLR0913
        self,
        text: str,
        destination: MeshNode | MeshChannel | int | str = None,
        *,
        want_ack: bool = False,
        channel_index: int | None = None,
        priority: Optional[MeshPacket.Priority] = None,  # noqa: UP045
        reply_id: int | None = None,
        emoji: int | None = None,
        on_message_sent: Callable[[Packet], Awaitable[None]] | None = None,
        wait_ack: bool = True,
    ) -> None:
        if isinstance(destination, MeshNode):
            to_node = destination.id
            channel_index = None
        elif isinstance(destination, MeshChannel):
            to_node = self.BROADCAST_NUM
            channel_index = destination.index
        elif isinstance(destination, str):
            if destination == self.BROADCAST_ADDR:
                to_node = self.BROADCAST_NUM
            else:
                if not destination.startswith("!"):
                    msg = "Not a valid user id"
                    raise ValueError(msg)
                to_node = int(destination[1:], 16)
        elif isinstance(destination, int):
            to_node = destination
        else:
            to_node = self.BROADCAST_NUM

        if channel_index is not None:
            if len(self._connected_node_channels) <= channel_index:
                msg = "Unavailable channel index"
                raise ValueError(msg)

            channel = self._connected_node_channels[channel_index]
            if channel.role == channel_pb2.Channel.Role.DISABLED:
                msg = f"Channel #{channel_index} is disabled"
                raise ValueError(msg)

        if on_message_sent is not None:

            async def out_callback(packet: Packet) -> None:
                await on_message_sent(packet)
        else:
            out_callback = None

        return await self._connection.send_mesh_packet(
            channel_index=channel_index,
            to_node=to_node,
            from_node=self._connected_node_info.my_node_num,
            message=text.encode("utf-8"),
            port_num=portnums_pb2.PortNum.TEXT_MESSAGE_APP,
            priority=priority or (MeshPacket.Priority.RELIABLE if want_ack else MeshPacket.Priority.DEFAULT),
            want_response=False,
            ack=want_ack,
            reply_id=reply_id,
            emoji=emoji,
            out_callback=out_callback,
            wait_ack=wait_ack,
            # Bez prośby o potwierdzenie radio nie uzupełnia limitu skoków i wiadomość słyszą tylko sąsiedzi.
            hop_limit=self._connected_node_local_config.lora.hop_limit,
        )

    async def send_waypoint(self, waypoint: mesh_pb2.Waypoint, channel_index: int = 0) -> None:
        """Punkt na mapie (MT_SW): rozgłoszenie na wybranym kanale."""
        await self._connection.send_mesh_packet(
            channel_index=channel_index,
            to_node=self.BROADCAST_NUM,
            from_node=self._connected_node_info.my_node_num,
            message=waypoint,
            port_num=portnums_pb2.PortNum.WAYPOINT_APP,
            want_response=False,
            wait_ack=False,
            hop_limit=self._connected_node_local_config.lora.hop_limit,
        )

    async def _notify_node_update(self, node_id: int) -> None:
        node = self.find_node(node_id) or MeshNode.stub_node(node_id)
        node_info_packet = DatabaseNodeInfoPacket(self._get_or_create_node(node.id))
        for listener in self._app_listeners[portnums_pb2.PortNum.NODEINFO_APP]:
            self._add_background_task(
                listener(node, node_info_packet), name=f"app-listener-{portnums_pb2.PortNum.NODEINFO_APP}"
            )

    async def _node_database_update(self, node_id: int, **kwargs: Any) -> bool:
        if node_id not in self._node_database:
            return False

        if "position" in kwargs:
            # pusta/bez współrzędnych pozycja nie może skasować dobrej
            kwargs["position"] = gwpos.merge_position(self._node_database[node_id].get("position"), kwargs["position"])
        self._node_database[node_id].update(**kwargs)
        self._emit_node_changed(node_id)
        await self._notify_node_update(node_id)
        return True

    async def request_neighbor_info(self, node: int | MeshNode, timeout: float = UNDEFINED) -> mesh_pb2.NeighborInfo:  # noqa: ASYNC109
        neighbor_info = mesh_pb2.NeighborInfo()

        response = await self._send_message_await_response(
            node=node.id if isinstance(node, MeshNode) else node,
            message=neighbor_info,
            port_num=portnums_pb2.PortNum.NEIGHBORINFO_APP,
            want_response=True,
            timeout=timeout,
        )

        return response.app_payload

    async def request_traceroute(self, node: int | MeshNode, timeout: float = UNDEFINED) -> mesh_pb2.RouteDiscovery:  # noqa: ASYNC109
        route_discovery = mesh_pb2.RouteDiscovery()

        response = await self._send_message_await_response(
            node=node.id if isinstance(node, MeshNode) else node,
            message=route_discovery,
            port_num=portnums_pb2.PortNum.TRACEROUTE_APP,
            want_response=True,
            timeout=timeout,
        )

        return response.app_payload

# SPDX-FileCopyrightText: 2024-2025 Pascal Brogle @broglep
#
# SPDX-License-Identifier: MIT

"""WebSocket API zasilające panel MT_SW_INTEGRATION.

Panel rozmawia z integracją wyłącznie przez te komendy — nie przez encje
i nie przez proxy TCP. Dzięki temu cały dashboard korzysta z tego samego,
jedynego połączenia do radia, którym zarządza MeshtasticApiClient.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
from typing import TYPE_CHECKING, Any

import voluptuous as vol
from google.protobuf.json_format import MessageToDict
from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import callback
from homeassistant.helpers.storage import Store

from .ota import async_register_ota
from . import (
    debug_logs,
    internet_history,
    message_archive,
    panel_prefs,
    nodedb_cleanup,
    ondemand,
    outbox,
    node_watch,
    quick_chat,
    sos,
    share,
    trail,
    vanity_key,
    waypoints,
    weekly_report,
)
from .aiomeshtastic.interface import TelemetryType
from .api import EventMeshtasticApiTelemetryType
from .const import CONF_OPTION_FILTER_NODES, DOMAIN
from .helpers import node_role, panel_enabled, preset_channel_name
from .planner_proxy import async_register_planner_proxy
from .node_action_errors import classify_node_action_error
from .aiomeshtastic.gateway_position import valid_coordinates
from .message_split import CHUNK_SEND_SPACING_SECONDS, COMPOSER_MAX_BYTES, split_for_mesh
from .nodedb_cleanup import NoCriteriaError
from .ondemand import OnDemandError
from .store import get_store
from .traceroute_util import modem_preset_name, normalize_traceroute

if TYPE_CHECKING:
    from collections.abc import Mapping

    from homeassistant.config_entries import ConfigEntry
    from homeassistant.core import HomeAssistant

_LOGGER = logging.getLogger(__name__)

WS_PREFIX = DOMAIN

DEFAULT_MESSAGE_LIMIT = 500
# Najdłuższe złożone emoji (np. rodzina) mieści się z zapasem.
MAX_EMOJI_BYTES = 40


def _loaded_entries(hass: HomeAssistant) -> list[ConfigEntry]:
    """Wpisy konfiguracyjne, które są w pełni załadowane i mają runtime_data."""
    return [
        entry
        for entry in hass.config_entries.async_entries(DOMAIN)
        if entry.state is ConfigEntryState.LOADED
        and getattr(entry, "runtime_data", None) is not None
        # bramka z wyłączonym panelem w opcjach nie jest pokazywana w panelu
        and panel_enabled(entry)
    ]


def _entry_by_id(hass: HomeAssistant, entry_id: str) -> ConfigEntry | None:
    return next((entry for entry in _loaded_entries(hass) if entry.entry_id == entry_id), None)


def _as_float(value: Any) -> float | None:
    try:
        return round(float(value), 2)
    except (TypeError, ValueError):
        return None


def _as_int(value: Any) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _own_status_message(entry: ConfigEntry) -> str | None:
    """Status własnej bramki — z konfiguracji modułu, bo własnego rozgłoszenia radio nam nie odsyła."""
    try:
        config = entry.runtime_data.client.interface.connected_node_module_config()
        if config is None:
            return None
        return (config.statusmessage.node_status or "").strip() or None
    except Exception:  # noqa: BLE001 - status jest dodatkiem, nie może zepsuć listy węzłów
        return None


def _remembered(node_data: Mapping[str, Any], saved: Mapping[str, Any], key: str) -> tuple[Mapping[str, Any], Any]:
    """Zwróć (dane, czas zapisu): żywe dane koordynatora albo ostatnie zapisane na dysku.

    Czas zapisu jest None, gdy dane są żywe. Po restarcie integracji radio
    przysyła statystyki dopiero przy następnym pakiecie telemetrii, więc do tego
    czasu pokazujemy to, co zapamiętaliśmy.
    """
    live = node_data.get(key)
    if live:
        return live, None
    remembered = saved.get(key) or {}
    data = remembered.get("data") or {}
    if key == "deviceMetrics":
        # czas pracy sprzed restartu byłby teraz nieprawdą
        data = {name: value for name, value in data.items() if name != "uptimeSeconds"}
    return data, (remembered.get("ts") if data else None)


def _client_connected(client: Any) -> bool:
    try:
        return bool(client.is_connected)
    except Exception:  # noqa: BLE001
        return False


def _gateway_payload(entry: ConfigEntry) -> Mapping[str, Any]:
    """Zbierz status bramki z koordynatora i klienta API.

    Wszystkie pola są opcjonalne — świeżo po starcie część danych jeszcze nie
    dotarła z radia, a frontend musi umieć się wtedy wyrenderować.
    """
    data = entry.runtime_data
    client = data.client
    coordinator = data.coordinator
    gateway_node = data.gateway_node or {}

    node_id = gateway_node.get("num")
    node_data: Mapping[str, Any] = {}
    if node_id is not None and coordinator.data:
        node_data = coordinator.data.get(node_id, {}) or {}

    user = gateway_node.get("user", {}) or {}
    store = get_store(entry.entry_id)
    saved = store.node_state(node_id).get("telemetry", {}) if store is not None and node_id is not None else {}
    device_metrics, device_saved_at = _remembered(node_data, saved, "deviceMetrics")
    # LocalStats niesie liczniki pakietów i węzłów, LocalStatsExtended (firmware
    # MT_SW) wyłącznie pamięć i CPU — to rozłączne zbiory pól, więc scalamy je,
    # zamiast wybierać jeden. Na firmware waniliowym drugi człon jest pusty.
    basic_stats, basic_saved_at = _remembered(node_data, saved, "localStats")
    extended_stats, extended_saved_at = _remembered(node_data, saved, "localStatsExtended")
    local_stats = {**basic_stats, **extended_stats}
    # Notkę „statystyki z …” pokazujemy tylko wtedy, gdy główne liczniki (LocalStats —
    # pakiety i węzły) nie są jeszcze żywe. Metryki urządzenia i rozszerzone statystyki
    # firmware przychodzą rzadziej niż LocalStats, więc brak jednej z nich nie może
    # trzymać komunikatu w nieskończoność, skoro ramki już się odświeżają.
    saved_times = [ts for ts in (device_saved_at, basic_saved_at, extended_saved_at) if ts]
    if not basic_saved_at and basic_stats:
        saved_times = []

    try:
        metadata = client.metadata or {}
    except Exception:  # noqa: BLE001 - metadata jest best-effort, nigdy nie może wywalić panelu
        _LOGGER.debug("Nie udało się odczytać metadanych bramki", exc_info=True)
        metadata = {}

    return {
        "entry_id": entry.entry_id,
        "title": entry.title,
        "node_id": node_id,
        "node_hex": f"!{node_id:08x}" if isinstance(node_id, int) else None,
        "long_name": user.get("longName"),
        "short_name": user.get("shortName"),
        "is_licensed": bool(user.get("isLicensed")),
        "is_unmessagable": bool(user.get("isUnmessagable")),
        "has_public_key": bool(user.get("publicKey")),
        "hw_model": user.get("hwModel"),
        "role": node_role(user),
        # Dostępność = żywe łącze z radiem, a nie stan koordynatora statystyk —
        # panel działa niezależnie od warstwy statystyk.
        "available": bool(node_id is not None and _client_connected(client)),
        "connected": _client_connected(client),
        "session": getattr(client, "session_id", None),
        "stats_enabled": bool(getattr(getattr(data, "stats", None), "enabled", True)),
        # klient webowy jest niezależny od panelu — przycisk na zakładce Radio
        # pokazujemy tylko wtedy, gdy jest włączony w opcjach
        "web_client": bool((entry.options.get("web_client") or {}).get("enable", False)),
        "stats_ok": bool(getattr(data, "stats", None) is None or data.stats.error is None),
        "stats_error": getattr(getattr(data, "stats", None), "error", None),
        "firmware_version": metadata.get("firmwareVersion"),
        "device_state_version": metadata.get("deviceStateVersion"),
        "has_wifi": metadata.get("hasWifi"),
        "has_bluetooth": metadata.get("hasBluetooth"),
        "uptime_seconds": _as_int(device_metrics.get("uptimeSeconds")),
        "battery_level": _as_int(device_metrics.get("batteryLevel")),
        "voltage": _as_float(device_metrics.get("voltage")),
        "channel_utilization": _as_float(device_metrics.get("channelUtilization")),
        "air_util_tx": _as_float(device_metrics.get("airUtilTx")),
        "packets_tx": _as_int(local_stats.get("numPacketsTx")),
        "packets_rx": _as_int(local_stats.get("numPacketsRx")),
        "packets_rx_bad": _as_int(local_stats.get("numPacketsRxBad")),
        "packets_tx_relay": _as_int(local_stats.get("numTxRelay")),
        "packets_tx_dropped": _as_int(local_stats.get("numTxDropped")),
        "packets_rx_dupe": _as_int(local_stats.get("numRxDupe")),
        "packets_tx_relay_canceled": _as_int(local_stats.get("numTxRelayCanceled")),
        "nodes_online": _as_int(local_stats.get("numOnlineNodes")),
        "nodes_total": _as_int(local_stats.get("numTotalNodes")),
        # node 0 w korekcie LNA to własne radio
        "lna": (lna := store.watch.lna(0) if (store := get_store(entry.entry_id)) is not None else 0),
        "noise_floor": None
        if (noise := _as_float(local_stats.get("noiseFloor"))) is None
        else noise - lna,
        "heap_free": _as_int(local_stats.get("heapFreeBytes") or local_stats.get("memoryFreeCheap")),
        "heap_total": _as_int(local_stats.get("heapTotalBytes") or local_stats.get("memoryTotal")),
        "cpu_usage": _as_float(local_stats.get("cpuUsagePercent", 0)) if extended_stats else None,
        "flash_used": _as_int(local_stats.get("flashUsedBytes")),
        "flash_total": _as_int(local_stats.get("flashTotalBytes")),
        "psram_free": _as_int(local_stats.get("memoryPsramFree")),
        "psram_total": _as_int(local_stats.get("memoryPsramTotal")),
        "tracked_nodes": len(coordinator.data or {}),
        "stats_saved_at": min(saved_times) if saved_times else None,
    }


@websocket_api.websocket_command({vol.Required("type"): f"{WS_PREFIX}/gateways"})
@websocket_api.async_response
async def ws_gateways(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Lista bramek wraz z ich aktualnym statusem."""
    gateways = [_gateway_payload(entry) for entry in _loaded_entries(hass)]
    connection.send_result(msg["id"], {"gateways": gateways})


def _panel_channel_rows(raw_channels: Any, preset_name: str) -> list[dict[str, Any]]:
    """Kanały w postaci, której używa panel (jedna funkcja dla bramki i dla zdalnego węzła)."""
    channels = []
    for channel in raw_channels or []:
        settings = channel.get("settings", {}) or {}
        role = channel.get("role", "DISABLED")
        own_name = settings.get("name") or ""
        channels.append(
            {
                "index": channel.get("index", 0),
                "role": role,
                "name": own_name,
                "display_name": own_name or (preset_name if role != "DISABLED" else ""),
                "preset_name": preset_name,
                "psk": settings.get("psk") or "",
                "has_psk": bool(settings.get("psk")),
                "uplink_enabled": bool(settings.get("uplinkEnabled")),
                "downlink_enabled": bool(settings.get("downlinkEnabled")),
                "use_aead": bool(settings.get("useAead")),
                "position_precision": (settings.get("moduleSettings", {}) or {}).get("positionPrecision"),
                "is_muted": bool((settings.get("moduleSettings", {}) or {}).get("isMuted")),
            }
        )
    return channels


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/channels",
        vol.Required("entry_id"): str,
    }
)
@websocket_api.async_response
async def ws_channels(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Tabela kanałów skonfigurowanych na bramce."""
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return

    try:
        raw_channels = await entry.runtime_data.client.async_get_channels()
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        _LOGGER.warning("Nie udało się pobrać kanałów: %s", err)
        connection.send_error(msg["id"], "channels_failed", str(err))
        return

    # Kanał bez nazwy nazywa się jak preset LoRa (np. „MediumFast”), tak jak w
    # firmware i w aplikacji — panel pokazuje display_name zamiast „Kanał 0”.
    preset_name = "LongFast"
    with contextlib.suppress(Exception):
        local = entry.runtime_data.client.interface.connected_node_local_config()
        preset_name = preset_channel_name(local.lora if local is not None else None)

    channels = _panel_channel_rows(raw_channels, preset_name)

    # Klucze kanałów dostaje administrator; inni tylko gdy włączy to w ustawieniach panelu.
    if not connection.user.is_admin:
        saved = await _ui_settings_store(hass).async_load() or {}
        if not saved.get("keys_for_all", UI_SETTINGS_DEFAULTS["keys_for_all"]):
            for channel in channels:
                channel["psk"] = ""

    connection.send_result(msg["id"], {"channels": channels})


def _coordinate(position: Mapping[str, Any], name: str) -> float | None:
    """Współrzędna w stopniach — radio podaje ją jako liczbę całkowitą *1e7 (latitudeI)."""
    value = position.get(name)
    if value is not None:
        return value
    scaled = position.get(f"{name}I")
    if scaled is None:
        return None
    try:
        return round(float(scaled) * 1e-7, 7)
    except (TypeError, ValueError):
        return None


SOURCE_HOME = "home"


def _gateway_position_with_home(hass: Any, client: Any, persisted: Any) -> tuple[dict[str, Any] | None, str | None]:
    """Pozycja bramki z radia; gdy radio jej nie zna — pozycja domowa Home Assistanta (źródło „home”).

    Pozycji domowej nie zapisujemy jako „ostatniej dobrej” i nie wstawiamy do formularza ustawień
    (zapis ustawień wysłałby ją do radia), więc znika, gdy tylko radio poda prawdziwą.
    """
    position, source = client.get_gateway_position(persisted)
    if position or hass is None:
        return position, source
    with contextlib.suppress(Exception):
        lat, lon = float(hass.config.latitude), float(hass.config.longitude)
        if valid_coordinates(lat, lon):
            home: dict[str, Any] = {"latitude": lat, "longitude": lon}
            elevation = getattr(hass.config, "elevation", None)
            if elevation is not None:
                home["altitude"] = int(elevation)
            return home, SOURCE_HOME
    return None, None


class _NodePayloadContext:
    """Dane wspólne dla całej listy węzłów — liczone raz, nie per węzeł."""

    def __init__(self, entry: ConfigEntry, hass: HomeAssistant | None = None) -> None:
        self.entry = entry
        gateway_node = entry.runtime_data.gateway_node or {}
        self.gateway_id = gateway_node.get("num")
        try:
            self.gateway_signs = bool((entry.runtime_data.client.metadata or {}).get("hasXeddsa"))
        except Exception:  # noqa: BLE001 - metadata jest best-effort, nie może zerwać listy węzłów
            self.gateway_signs = False
        # cel kompilacji radia bramki rozróżnia płytki o wspólnym modelu (obrazek w szczegółach węzła)
        info = getattr(getattr(entry.runtime_data.client, "interface", None), "_connected_node_info", None)
        self.gateway_target = getattr(info, "pio_env", "") or ""
        try:
            self.tracked = set(entry.runtime_data.coordinator.data or {})
        except Exception:  # noqa: BLE001 - warstwa statystyk nie może zepsuć panelu
            self.tracked = set()
        self.store = get_store(entry.entry_id)
        self.own_status = _own_status_message(entry)
        self.gateway_position: dict[str, Any] | None = None
        self.gateway_position_source: str | None = None
        try:
            persisted = self.store.gateway_position if self.store is not None else None
            self.gateway_position, self.gateway_position_source = _gateway_position_with_home(
                hass, entry.runtime_data.client, persisted
            )
        except Exception:  # noqa: BLE001 - pozycja bramki jest best-effort
            _LOGGER.debug("Nie udało się ustalić pozycji bramki", exc_info=True)


def _card_stats(
    node: Mapping[str, Any], saved_state: Mapping[str, Any], store: Any, node_id: int
) -> dict[str, Any]:
    """Dodatkowe odczyty na kartę węzła (jak w aplikacji): zasilanie, pakiety i zasoby."""
    saved = saved_state.get("telemetry") or {}

    def latest(key: str) -> Mapping[str, Any]:
        return {**((saved.get(key) or {}).get("data") or {}), **(node.get(key) or {})}

    basic = latest("localStats")
    stats = {**basic, **latest("localStatsExtended")}

    def count(key: str) -> int | None:
        # radio nie wysyła pól równych zero: gdy są statystyki, brak pola to 0
        return _as_int(basic.get(key, 0)) if basic else None
    env: Mapping[str, Any] = latest("environmentMetrics")
    power: Mapping[str, Any] = latest("powerMetrics")
    if store is not None:
        env = {**store.last_point(node_id, EventMeshtasticApiTelemetryType.ENVIRONMENT_METRICS), **env}
        power = {**store.last_point(node_id, EventMeshtasticApiTelemetryType.POWER_METRICS), **power}

    def used_percent(total: Any, free: Any = None, used: Any = None) -> int | None:
        total = _as_int(total)
        if not total:
            return None
        if used is None:
            if (free := _as_int(free)) is None:
                return None
            used = total - free
        return round(100 * _as_int(used) / total)

    air: Mapping[str, Any] = latest("airQualityMetrics")
    pax: Mapping[str, Any] = latest("paxcounter")
    host: Mapping[str, Any] = latest("hostMetrics")
    ext = latest("localStatsExtended")

    def host_value(key: str) -> int | None:
        # zera nie są wysyłane: gdy są statystyki hosta, brak pola to 0
        return _as_int(host.get(key, 0)) if host else None

    def used_kb(total: Any, free: Any = None, used: Any = None) -> list[float] | None:
        total = _as_int(total)
        if not total:
            return None
        if free is None and used is None:
            return None
        used = total - (_as_int(free) or 0) if free is not None else (_as_int(used) or 0)
        return [round(used / 1024, 1), round(total / 1024, 1)]
    particles = {
        label: _as_int(air.get(f"particles{key}um"))
        for key, label in (("03", "0.3"), ("05", "0.5"), ("10", "1.0"), ("25", "2.5"), ("50", "5.0"), ("100", "10"))
        if air.get(f"particles{key}um") is not None
    }
    # Jak w aplikacji: napięcie i prąd czujnika osobno, kanały miernika zasilania jako Kan. 1-3.
    channels = [
        {"channel": i, "voltage": _as_float(power.get(f"ch{i}Voltage")), "current": _as_float(power.get(f"ch{i}Current"))}
        for i in range(1, 9)
        if power.get(f"ch{i}Voltage") is not None or power.get(f"ch{i}Current") is not None
    ]
    return {
        "power_channels": channels,
        "particles": particles,
        "pm10_env": _as_int(air.get("pm10Environmental")),
        "pm25_env": _as_int(air.get("pm25Environmental")),
        "pm100_env": _as_int(air.get("pm100Environmental")),
        "host_freemem_mb": round(host_value("freememBytes") / 1048576) if host else None,
        "host_uptime_seconds": host_value("uptimeSeconds"),
        # dysk 1 zawsze, 2 i 3 tylko gdy węzeł je przysłał (jak w aplikacji)
        "host_disk_gb": [
            round((host_value(k) or 0) / 1073741824, 1)
            for k in ("diskfree1Bytes", "diskfree2Bytes", "diskfree3Bytes")
            if host and (k == "diskfree1Bytes" or k in host)
        ],
        # firmware podaje obciążenie pomnożone przez 100
        "host_load": [host_value(k) / 100 for k in ("load1", "load5", "load15")] if host else [],
        "host_text": host.get("userString") or None,
        "gas_resistance": _as_float(env.get("gasResistance")),
        "white_lux": _as_float(env.get("whiteLux")),
        "ir_lux": _as_float(env.get("irLux")),
        "wind_lull": _as_float(env.get("windLull")),
        "one_wire": [_as_float(v) for v in env.get("oneWireTemperature") or []],
        "co2": _as_int(air.get("co2")),
        "co2_temperature": _as_float(air.get("co2Temperature")),
        "co2_humidity": _as_float(air.get("co2Humidity")),
        "voc_index": _as_float(air.get("pmVocIdx")),
        "nox_index": _as_float(air.get("pmNoxIdx")),
        "pm_status": _as_int(air.get("pmStatusFlags")),
        "adc_voltage": [_as_float(env.get(f"adcVoltageCh{i}")) for i in range(8)],
        "lightning_count": _as_int(env.get("lightningStrikeCount1h")),
        "lightning_km": _as_float(env.get("lightningDistanceKm")),
        "pm10": _as_int(air.get("pm10Standard")),
        "pm25": _as_int(air.get("pm25Standard")),
        "pm100": _as_int(air.get("pm100Standard")),
        "wind_speed": _as_float(env.get("windSpeed")),
        "wind_direction": _as_int(env.get("windDirection")),
        "wind_gust": _as_float(env.get("windGust")),
        "rainfall_1h": _as_float(env.get("rainfall1h")),
        "rainfall_24h": _as_float(env.get("rainfall24h")),
        "lux": _as_float(env.get("lux")),
        "uv_lux": _as_float(env.get("uvLux")),
        "radiation": _as_float(env.get("radiation")),
        "distance_mm": _as_float(env.get("distance")),
        "weight": _as_float(env.get("weight")),
        "soil_temperature": _as_float(env.get("soilTemperature")),
        "soil_moisture": _as_int(env.get("soilMoisture")),
        "iaq": _as_int(env.get("iaq")),
        "pax_ble": _as_int(pax.get("ble")),
        "pax_wifi": _as_int(pax.get("wifi")),
        "wifi_rssi": _as_int(stats.get("wifiRssi")),
        "ble_rssi": _as_int(stats.get("bleRssi")),
        "temperature": _as_float(env.get("temperature", air.get("co2Temperature"))),
        "humidity": _as_float(env.get("relativeHumidity", air.get("co2Humidity"))),
        "pressure": _as_float(env.get("barometricPressure")),
        "supply_voltage": _as_float(env.get("voltage")),
        "current": _as_float(env.get("current")),
        # 0 to u firmware "brak odczytu"
        "noise_floor": _as_float(stats.get("noiseFloor")) or None,
        "nodes_online": count("numOnlineNodes"),
        "packets_tx": count("numPacketsTx"),
        "packets_rx": count("numPacketsRx"),
        "packets_rx_bad": count("numPacketsRxBad"),
        "packets_rx_dupe": count("numRxDupe"),
        "packets_tx_relay": count("numTxRelay"),
        "packets_tx_relay_canceled": count("numTxRelayCanceled"),
        "packets_tx_dropped": count("numTxDropped"),
        "nodes_total": count("numTotalNodes"),
        "stats_uptime_seconds": count("uptimeSeconds"),
        "stats_channel_util": _as_float(basic.get("channelUtilization", 0)) if basic else None,
        "stats_air_util": _as_float(basic.get("airUtilTx", 0)) if basic else None,
        "wifi_drops": _as_int(stats.get("wifiDrops")),
        "cpu_usage": _as_float(ext.get("cpuUsagePercent", 0)) if ext else None,
        "ram_kb": used_kb(
            stats.get("heapTotalBytes") or stats.get("memoryTotal"),
            stats.get("heapFreeBytes") or stats.get("memoryFreeCheap"),
        ),
        "flash_kb": used_kb(stats.get("flashTotalBytes"), used=stats.get("flashUsedBytes")),
        "psram_kb": used_kb(stats.get("memoryPsramTotal"), stats.get("memoryPsramFree")),
        "ram_percent": used_percent(
            stats.get("heapTotalBytes") or stats.get("memoryTotal"),
            stats.get("heapFreeBytes") or stats.get("memoryFreeCheap"),
        ),
        "flash_percent": used_percent(stats.get("flashTotalBytes"), used=stats.get("flashUsedBytes")),
        "psram_percent": used_percent(stats.get("memoryPsramTotal"), stats.get("memoryPsramFree")),
    }


def _node_payload(context: _NodePayloadContext, node_id: int, node: Mapping[str, Any]) -> dict[str, Any]:
    """Jeden wiersz listy węzłów panelu — wspólny dla ws_nodes i subskrypcji na żywo."""
    gateway_id = context.gateway_id
    store = context.store
    own_status = context.own_status
    tracked = context.tracked
    gateway_signs = context.gateway_signs
    user = node.get("user", {}) or {}
    position = node.get("position", {}) or {}
    device_metrics = node.get("deviceMetrics", {}) or {}
    environment_metrics = node.get("environmentMetrics", {}) or {}
    # Sąsiedzi i status podpisywania żyją tylko w pamięci połączenia z
    # radiem i znikają po restarcie integracji — dopóki nie przyjdzie
    # świeży pakiet od danego węzła, sięgamy do tego, co zdążyliśmy
    # zapisać na dysk przed restartem.
    saved_state = store.node_state(node_id) if store is not None else {}
    neighbor_info = node.get("neighborInfo") or saved_state.get("neighbor_info") or {}
    # Węzeł podpisuje pakiety, jeśli samo urządzenie oznaczyło tak jego wpis
    # w bazie (hasXeddsaSigned — zostaje między czyszczeniami bazy) albo
    # widzieliśmy od niego podpisaną wiadomość. Własnej bramki radio nigdy
    # nie ocenia po odebranych pakietach (nie słyszy siebie), więc ona
    # podpisuje wtedy, gdy firmware ma XEdDSA (DeviceMetadata.has_xeddsa).
    signed = node.get("hasXeddsaSigned") or saved_state.get("signed", False)
    if node_id == gateway_id and gateway_signs:
        signed = True

    neighbors = [
        {
            "node_id": neighbor.get("nodeId"),
            "snr": _as_float(neighbor.get("snr")),
        }
        for neighbor in (neighbor_info.get("neighbors") or [])
        if neighbor.get("nodeId") is not None
    ]

    latitude = _coordinate(position, "latitude")
    longitude = _coordinate(position, "longitude")
    gateway_position = None
    gateway_position_source = None
    if node_id == gateway_id and not valid_coordinates(latitude, longitude) and context.gateway_position:
        # radio nie odsyła własnych rozgłoszeń — pozycję bramki składamy z kilku źródeł
        gateway_position = context.gateway_position
        gateway_position_source = context.gateway_position_source
        latitude = gateway_position["latitude"]
        longitude = gateway_position["longitude"]
    elif node_id == gateway_id and valid_coordinates(latitude, longitude):
        gateway_position_source = "node_db"

    row = {
        "node_id": node_id,
        "node_hex": f"!{node_id:08x}" if isinstance(node_id, int) else None,
        "long_name": user.get("longName"),
        "short_name": user.get("shortName"),
        "hw_model": user.get("hwModel"),
        # domyślna rola (CLIENT) nie jest wysyłana przez radio
        "role": node_role(user),
        "is_gateway": node_id == gateway_id,
        "pio_env": context.gateway_target if node_id == gateway_id else "",
        "is_tracked": node_id in tracked,
        "is_favorite": bool(node.get("isFavorite")),
        "is_ignored": bool(node.get("isIgnored")),
        "is_muted": bool(node.get("isMuted")),
        "is_unmessagable": bool(user.get("isUnmessagable")),
        "public_key": user.get("publicKey"),
        "has_public_key": bool(user.get("publicKey")),
        "key_mismatch": store is not None and node_id in store.key_mismatch_nodes(),
        # przy niezgodności pokazujemy oba klucze: zapamiętany i ten, który przyszedł później
        "public_key_on_file": saved_state.get("public_key") if saved_state.get("key_mismatch") else None,
        "public_key_new": saved_state.get("new_public_key") if saved_state.get("key_mismatch") else None,
        "key_verified": bool(node.get("isKeyManuallyVerified")),
        "is_licensed": bool(user.get("isLicensed")),
        "user_id": user.get("id"),
        "note": store.watch.note(node_id) if store is not None else "",
        "silent_since": store.watch.silent_since(node_id) if store is not None else None,
        "presence": store.presence(node_id) if store is not None and node_id != gateway_id else None,
        "heard_on_current_lora": node.get("heardOnCurrentLora"),
        "channel": _as_int(node.get("channel")),
        # późniejszy z czasów: z bazy radia i z własnej obserwacji pakietów (także z innych kanałów)
        "last_heard": store.last_heard(node_id, node.get("lastHeard")) if store is not None else node.get("lastHeard"),
        "snr": _as_float(node.get("snr")),
        "signed": bool(signed),
        "hops_away": _as_int(node.get("hopsAway")),
        # droga ostatniego pakietu od tego węzła (ostatni bajt przekaźnika i skoki)
        "via_relay": _as_int((saved_state.get("via") or {}).get("relay")),
        "via_hops": _as_int((saved_state.get("via") or {}).get("hops")),
        "via_ts": _as_int((saved_state.get("via") or {}).get("ts")),
        # ostatnia wiadomość statusu rozgłoszona przez węzeł (moduł Status Message)
        "status_message": (
            own_status
            if node_id == gateway_id
            else ((saved_state.get("status") or {}).get("text") or None)
        ),
        "status_ts": None if node_id == gateway_id else _as_int((saved_state.get("status") or {}).get("ts")),
        "via_snr": _as_float((saved_state.get("via") or {}).get("snr")),
        "via_rssi": _as_int((saved_state.get("via") or {}).get("rssi")),
        "via_mqtt": bool(node.get("viaMqtt")),
        "latitude": latitude,
        "longitude": longitude,
        "altitude": _as_int(position.get("altitude")) if gateway_position is None else gateway_position.get("altitude"),
        "position_time": position.get("time") if gateway_position is None else gateway_position.get("time"),
        "position_source": gateway_position_source,
        "precision_bits": _as_int(position.get("precisionBits")),
        "battery_level": _as_int(device_metrics.get("batteryLevel")),
        "voltage": _as_float(device_metrics.get("voltage")),
        "channel_utilization": _as_float(device_metrics.get("channelUtilization")),
        "air_util_tx": _as_float(device_metrics.get("airUtilTx")),
        "uptime_seconds": _as_int(device_metrics.get("uptimeSeconds")),
        "neighbors": neighbors,
        **_card_stats(node, saved_state, store, node_id),
    }
    # korekta LNA także na liście węzłów (tylko to, co widać); węzeł 0 to własne radio
    if store is not None and row.get("noise_floor") is not None:
        row["noise_floor"] -= store.watch.lna(0 if node_id == gateway_id else node_id)
    return row


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/nodes",
        vol.Required("entry_id"): str,
    }
)
@websocket_api.async_response
async def ws_nodes(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Lekka lista węzłów — tyle, ile trzeba do rozwiązania nazw w czacie."""
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return

    # Panel celowo czyta pełną bazę węzłów z urządzenia, a nie coordinator.data.
    # Koordynator jest przefiltrowany opcją "nodes" wpisu konfiguracyjnego,
    # która decyduje wyłącznie o tym, dla których węzłów powstają encje HA.
    # Panel ma pokazywać to samo, co widzi radio — jak klient WWW.
    context = _NodePayloadContext(entry, hass)
    nodes = [
        _node_payload(context, node_id, node)
        for node_id, node in entry.runtime_data.client.get_all_nodes_sync().items()
    ]
    nodes.sort(key=lambda n: (n["long_name"] or n["node_hex"] or "").lower())
    connection.send_result(msg["id"], {"nodes": nodes})


_NODE_PUSH_DELAY_SECONDS = 0.75


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/subscribe_nodes",
        vol.Required("entry_id"): str,
    }
)
@callback
def ws_subscribe_nodes(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """
    Lista węzłów na żywo — tak jak w aplikacji.

    Najpierw pełna migawka, potem wyłącznie zmienione węzły, zebrane w paczki
    co ułamek sekundy. Źródłem jest bezpośrednio baza węzłów połączenia z
    radiem — bez koordynatora statystyk, bez rejestru encji i bez odpytywania
    co 10 s. Dodanie do ulubionych czy usunięcie węzła widać od razu.
    """
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return

    client = entry.runtime_data.client
    pending: set[int] = set()
    state: dict[str, Any] = {"handle": None, "full": False}

    def _send(payload: dict[str, Any]) -> None:
        connection.send_message(websocket_api.event_message(msg["id"], payload))

    def _snapshot() -> None:
        context = _NodePayloadContext(entry, hass)
        nodes = [_node_payload(context, node_id, node) for node_id, node in client.get_all_nodes_sync().items()]
        _send(
            {
                "kind": "snapshot",
                "nodes": nodes,
                "connected": _client_connected(client),
                "session": getattr(client, "session_id", None),
            }
        )

    @callback
    def _flush() -> None:
        state["handle"] = None
        try:
            if state["full"]:
                state["full"] = False
                pending.clear()
                _snapshot()
                return
            if not pending:
                return
            database = client.get_all_nodes_sync()
            context = _NodePayloadContext(entry, hass)
            upsert = []
            remove = []
            for node_id in pending:
                node = database.get(node_id)
                if node is None:
                    remove.append(node_id)
                else:
                    upsert.append(_node_payload(context, node_id, node))
            pending.clear()
            _send({"kind": "delta", "upsert": upsert, "remove": remove})
        except Exception:  # noqa: BLE001 - błąd jednej paczki nie może zerwać subskrypcji
            _LOGGER.debug("Wysłanie zmian listy węzłów nie powiodło się", exc_info=True)

    @callback
    def _on_node_changed(node_id: int | None) -> None:
        if node_id is None:
            state["full"] = True
        else:
            pending.add(node_id)
        if state["handle"] is None:
            state["handle"] = hass.loop.call_later(_NODE_PUSH_DELAY_SECONDS, _flush)

    @callback
    def _on_link_state(link_state: str) -> None:
        _send({"kind": "connection", "connected": link_state == "connected", "state": link_state})

    remove_node_listener = client.add_node_change_listener(_on_node_changed)
    remove_link_listener = client.add_connection_state_listener(_on_link_state)

    @callback
    def _unsubscribe() -> None:
        remove_node_listener()
        remove_link_listener()
        if state["handle"] is not None:
            state["handle"].cancel()
            state["handle"] = None

    connection.subscriptions[msg["id"]] = _unsubscribe
    connection.send_result(msg["id"])
    _snapshot()


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/messages",
        vol.Required("entry_id"): str,
        vol.Optional("limit", default=DEFAULT_MESSAGE_LIMIT): vol.All(int, vol.Range(min=1, max=2000)),
    }
)
@websocket_api.async_response
async def ws_messages(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Historia wiadomości z trwałego magazynu."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    connection.send_result(msg["id"], {"messages": store.messages(msg["limit"]), "read_state": store.read_state()})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/timeseries",
        vol.Required("entry_id"): str,
    }
)
@websocket_api.async_response
async def ws_timeseries(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Szereg czasowy telemetrii bramki do wykresów."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    connection.send_result(msg["id"], {"points": store.thin_own(store.timeseries())})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/send_message",
        vol.Required("entry_id"): str,
        vol.Required("text"): vol.All(str, vol.Length(min=1, max=1400)),
        vol.Optional("channel_index"): vol.All(int, vol.Range(min=0, max=7)),
        vol.Optional("node_id"): int,
        # reply_id: odpowiedź albo reakcja na wiadomość o tym numerze; emoji: tekst jest reakcją
        vol.Optional("reply_id"): vol.All(int, vol.Range(min=1, max=0xFFFFFFFF)),
        vol.Optional("emoji", default=False): bool,
    }
)
@websocket_api.async_response
async def ws_send_message(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Wyślij wiadomość tekstową na kanał albo bezpośrednio do węzła."""
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return

    node_id = msg.get("node_id")
    channel_index = msg.get("channel_index")
    if node_id is None and channel_index is None:
        connection.send_error(msg["id"], "invalid_target", "Podaj node_id albo channel_index")
        return

    client = entry.runtime_data.client
    text = msg["text"]
    if len(text.encode("utf-8")) > COMPOSER_MAX_BYTES:
        connection.send_error(msg["id"], "too_long", f"Wiadomość przekracza {COMPOSER_MAX_BYTES} bajtów")
        return
    reply_id = msg.get("reply_id")
    emoji = 1 if msg["emoji"] else None
    if emoji and (reply_id is None or len(text.encode("utf-8")) > MAX_EMOJI_BYTES):
        connection.send_error(msg["id"], "invalid_reaction", "Reakcja wymaga reply_id i jednego emoji")
        return
    _LOGGER.debug("Wysyłka z panelu: reply=%s reaction=%s", reply_id is not None, bool(emoji))
    # Długi tekst dzielimy tak samo jak aplikacja MT_SW: części ze znacznikiem „[xx i/n] ”.
    chunks = split_for_mesh(text)

    async def _send(chunk: str) -> Any:
        target = {"destination_id": node_id} if node_id is not None else {"channel_index": channel_index}
        return await client.send_text(
            chunk, **target, want_ack=True, wait_ack=False, reply_id=reply_id, emoji=emoji
        )

    try:
        sent = await _send(chunks[0])
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        _LOGGER.warning("Nie udało się wysłać wiadomości: %s", err)
        reason = f"{err} {err.__cause__ or ''}".lower()
        code = "queue_full" if any(word in reason for word in ("backlog", "queue", "full")) else "send_failed"
        connection.send_error(msg["id"], code, str(err))
        return

    if len(chunks) > 1:

        async def _send_rest() -> None:
            for chunk in chunks[1:]:
                await asyncio.sleep(CHUNK_SEND_SPACING_SECONDS)
                try:
                    await _send(chunk)
                except Exception as err:  # noqa: BLE001
                    _LOGGER.warning("Nie udało się wysłać części wiadomości: %s", err)
                    return

        entry.async_create_background_task(hass, _send_rest(), "mt_sw_send_split_chunks")

    # outcome: "queued" = radio przyjęło wiadomość do wysłania; "timeout" = brak odpowiedzi radia w czasie.
    # Dostarczenie do adresata potwierdza dopiero ACK (osobne zdarzenie, pokazywane przy wiadomości).
    connection.send_result(
        msg["id"], {"sent": bool(sent), "parts": len(chunks), "outcome": "queued" if sent else "timeout"}
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/clear_messages",
        vol.Required("entry_id"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_clear_messages(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Wyczyść historię wiadomości."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    store.clear_messages()
    connection.send_result(msg["id"], {})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/subscribe_messages",
        vol.Required("entry_id"): str,
    }
)
def ws_subscribe_messages(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Strumień nowych wiadomości i potwierdzeń.

    Panel dostaje je natychmiast, zamiast czekać na kolejne odpytanie —
    to jest różnica między czatem a tabelą odświeżaną co 10 sekund.
    """
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return

    def _forward(kind: str, payload: dict[str, Any]) -> None:
        if kind in ("outbox", "sos") and not connection.user.is_admin:
            return
        connection.send_message(websocket_api.event_message(msg["id"], {"kind": kind, "message": payload}))

    connection.subscriptions[msg["id"]] = store.add_listener(_forward)
    connection.send_result(msg["id"], {})


def _field_meta(descriptor: Any) -> dict[str, Any]:
    """Opis pola dla formularza: typ i dozwolone wartości.

    Frontend nie zna protobufów, więc to backend mówi mu, czy dane pole
    jest przełącznikiem, liczbą, tekstem czy listą wyboru. Dzięki temu
    formularz obsługuje też pola, które firmware doda w przyszłości.
    """
    kind = "string"
    options = None

    enum_name = None

    if descriptor.type == descriptor.TYPE_BOOL:
        kind = "bool"
    elif descriptor.type == descriptor.TYPE_ENUM:
        kind = "enum"
        enum_name = descriptor.enum_type.name
        options = [value.name for value in descriptor.enum_type.values]
    elif descriptor.type in (descriptor.TYPE_FLOAT, descriptor.TYPE_DOUBLE):
        kind = "float"
    elif descriptor.type in (
        descriptor.TYPE_INT32,
        descriptor.TYPE_INT64,
        descriptor.TYPE_UINT32,
        descriptor.TYPE_UINT64,
        descriptor.TYPE_SINT32,
        descriptor.TYPE_SINT64,
        descriptor.TYPE_FIXED32,
        descriptor.TYPE_FIXED64,
    ):
        kind = "int"
    elif descriptor.type == descriptor.TYPE_BYTES:
        kind = "bytes"
    elif descriptor.type == descriptor.TYPE_MESSAGE:
        kind = "message"

    # nowe protobuf (7+) usunęło pole label i ma is_repeated
    repeated = getattr(descriptor, "is_repeated", None)
    if repeated is None:
        repeated = descriptor.label == descriptor.LABEL_REPEATED
    return {
        "type": kind,
        "enum": enum_name,
        "options": options,
        # Pola binarne, zagnieżdżone i powtarzalne pokazujemy, ale nie pozwalamy
        # ich edytować — formularz nie ma dla nich sensownej kontrolki.
        "editable": kind not in ("bytes", "message") and not repeated,
        "repeated": repeated,
    }


def _config_schema() -> dict[str, Any]:
    from .aiomeshtastic.protobuf import config_pb2, module_config_pb2  # noqa: PLC0415

    schema: dict[str, Any] = {"local": {}, "module": {}}
    for group, message in (("local", config_pb2.Config), ("module", module_config_pb2.ModuleConfig)):
        for section in message.DESCRIPTOR.fields:
            if section.message_type is None:
                continue
            schema[group][section.json_name] = {
                field.json_name: _field_meta(field) for field in section.message_type.fields
            }
    return schema


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/config",
        vol.Required("entry_id"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_config(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Pełna konfiguracja bramki — sekcje localConfig i moduleConfig.

    Tylko odczyt. Zapis wymaga wiadomości administracyjnych i trafi tu
    w osobnym wydaniu, bo nieudany zapis konfiguracji LoRa wyrzuca węzeł
    z sieci bez drogi powrotnej.
    """
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return

    client = entry.runtime_data.client
    try:
        local_config = await client.async_get_node_local_config()
        module_config = await client.async_get_node_module_config()
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        _LOGGER.warning("Nie udało się pobrać konfiguracji: %s", err)
        connection.send_error(msg["id"], "config_failed", str(err))
        return

    local_config = dict(local_config or {})
    module_config = dict(module_config or {})
    store = get_store(entry.entry_id)
    await _augment_config_for_panel(
        client, local_config, module_config, store.gateway_position if store is not None else None
    )

    connection.send_result(
        msg["id"],
        {
            "local_config": local_config,
            "module_config": module_config,
            "schema": _config_schema(),
            "files": _gateway_files(client),
        },
    )


def _gateway_files(client: Any) -> list[dict[str, Any]]:
    """Spis plików w pamięci radia z połączenia; brak spisu nie psuje konfiguracji."""
    with contextlib.suppress(Exception):
        return client.interface.connected_node_files()
    return []


async def _augment_config_for_panel(
    client: Any, local_config: dict, module_config: dict, persisted_position: Any = None
) -> None:
    """
    Dołóż do konfiguracji to, co formularze panelu pokazują, a czego nie ma w
    samych sekcjach — bez tego pola były puste, a ich zapis ginął po cichu.

    - ekran dotykowy (DeviceUIConfig) — radio wysyła go osobno od configu,
    - stała pozycja (szerokość, długość, wysokość) — z pozycji własnego węzła, a gdy radio jej
      akurat nie podaje (np. zaraz po restarcie), z ostatniej zapamiętanej pozycji bramki —
      tak samo jak aplikacja, która czyta pozycję z trwałej bazy węzłów,
    - port MQTT — radio trzyma go w adresie jako „host:port”,
    - gotowe wiadomości — osobna wiadomość administracyjna, pobierana raz.
    """
    interface = client.interface
    with contextlib.suppress(Exception):
        device_ui = interface.connected_node_device_ui()
        if device_ui is not None:
            local_config["deviceUi"] = MessageToDict(device_ui)

    with contextlib.suppress(Exception):
        position = dict(local_config.get("position") or {})
        fixed = interface.connected_node_fixed_position() if position.get("fixedPosition") else None
        if fixed is None and position.get("fixedPosition"):
            # radio ma stałą pozycję, a my jej nie znamy — dopytaj jak aplikacja (etap 2 uzgadniania)
            await interface.refresh_own_node(timeout=20)
            fixed = interface.connected_node_fixed_position()
        if fixed is None and position.get("fixedPosition") and isinstance(persisted_position, dict):
            lat, lon = persisted_position.get("latitude"), persisted_position.get("longitude")
            if valid_coordinates(lat, lon):
                fixed = {
                    "latitude": lat,
                    "longitude": lon,
                    "altitude": persisted_position.get("altitude") or 0,
                }
        if fixed is not None:
            position["fixedLat"] = fixed["latitude"]
            position["fixedLng"] = fixed["longitude"]
            position["fixedAltitude"] = fixed["altitude"]
            local_config["position"] = position

    with contextlib.suppress(Exception):
        mqtt = dict(module_config.get("mqtt") or {})
        address = str(mqtt.get("address") or "")
        host, sep, port = address.rpartition(":")
        if sep and host and port.isdigit():
            mqtt["address"] = host
            mqtt["port"] = int(port)
            module_config["mqtt"] = mqtt

    with contextlib.suppress(Exception):
        messages = await asyncio.wait_for(interface.get_canned_messages(), timeout=6)
        canned = dict(module_config.get("cannedMessage") or {})
        canned["messages"] = messages
        module_config["cannedMessage"] = canned

    with contextlib.suppress(Exception):
        ringtone = await asyncio.wait_for(interface.get_ringtone(), timeout=4)
        external = dict(module_config.get("externalNotification") or {})
        external["ringtone"] = ringtone
        module_config["externalNotification"] = external


# Zmiany na zdalnym węźle, po których może zniknąć z sieci albo przestać słuchać administratora —
# panel prosi o wyraźne potwierdzenie, a serwer nie wykona ich bez niego.
REMOTE_RISKY_SECTIONS = frozenset({"lora", "security"})
REMOTE_RISKY_ACTIONS = frozenset({"shutdown", "factory_reset", "factory_reset_device", "reboot_ota"})


def _node_action_schema(name: str) -> dict:
    return {
        vol.Required("type"): f"{WS_PREFIX}/{name}",
        vol.Required("entry_id"): str,
        vol.Required("node_id"): int,
    }


async def _run_node_action(hass, connection, msg, action):
    """Wspólna obsługa akcji na węźle — jeden kształt błędu dla wszystkich."""
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return
    try:
        result = await action(entry.runtime_data.client, msg)
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        code, text, expected = classify_node_action_error(err)
        if expected:
            # Zwykła porażka po stronie radia/sieci (węzeł poza zasięgiem itp.) —
            # to nie błąd integracji, więc bez stosu i bez wpisu błędu w dzienniku HA.
            _LOGGER.debug("Akcja %s: %s (%s: %s)", msg["type"], code, type(err).__name__, err)
        else:
            _LOGGER.warning("Akcja %s nie powiodła się: %s", msg["type"], text)
        connection.send_error(msg["id"], code, text)
        return

    # Część akcji zwraca bool — brak potwierdzenia z radia to niepowodzenie,
    # a nie sukces. Wcześniej każdy wynik nie-słownikowy był raportowany jako
    # udany, przez co nieudane usunięcie węzła wyglądało na wykonane.
    if result is False:
        connection.send_result(msg["id"], {"confirmed": False})
        return

    connection.send_result(
        msg["id"],
        {"confirmed": True, "result": result if isinstance(result, dict) else None},
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/set_favorite",
        vol.Required("entry_id"): str,
        vol.Required("node_id"): int,
        vol.Required("favorite"): bool,
        # numer zdalnego radia, na którego liście ulubionych ma się zmienić wpis (bez niego — bramka)
        vol.Optional("dest_node_id"): int,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set_favorite(hass, connection, msg) -> None:
    """Oznacz węzeł jako ulubiony na urządzeniu (albo zdejmij oznaczenie)."""
    await _run_node_action(
        hass,
        connection,
        msg,
        lambda c, m: (
            c.interface.set_node_favorite(m["node_id"], m["favorite"], node=m["dest_node_id"])
            if m.get("dest_node_id") is not None
            else c.set_node_favorite(m["node_id"], m["favorite"])
        ),
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/set_ignored",
        vol.Required("entry_id"): str,
        vol.Required("node_id"): int,
        vol.Required("ignored"): bool,
        vol.Optional("dest_node_id"): int,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set_ignored(hass, connection, msg) -> None:
    """Dodaj węzeł do ignorowanych na urządzeniu (albo usuń z listy)."""
    await _run_node_action(
        hass,
        connection,
        msg,
        lambda c, m: (
            c.interface.set_node_ignored(m["node_id"], m["ignored"], node=m["dest_node_id"])
            if m.get("dest_node_id") is not None
            else c.set_node_ignored(m["node_id"], m["ignored"])
        ),
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/set_tracked",
        vol.Required("entry_id"): str,
        vol.Required("node_ids"): vol.All([int], vol.Length(min=1, max=500)),
        vol.Optional("node_id"): int,  # panel dopisuje go do każdej akcji na węźle
        vol.Required("tracked"): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set_tracked(hass, connection, msg) -> None:
    """Dodaj albo usuń węzły z listy śledzonych (te, dla których powstają encje Home Assistanta).

    Działa na wiele węzłów naraz, więc panel może śledzić np. wszystkie ulubione jednym kliknięciem.
    Zmiana jest stosowana na żywo, bez rozłączania z radiem.
    """
    from .config_flow import _signature_fields  # noqa: PLC0415
    from .identity import node_identity_key  # noqa: PLC0415

    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return
    tracked = [dict(el) for el in entry.options.get(CONF_OPTION_FILTER_NODES, [])]
    current = {el["id"] for el in tracked}
    wanted = set(msg["node_ids"])
    changed: list[int] = []
    if msg["tracked"]:
        nodes = entry.runtime_data.client.interface.nodes()
        for node_id in sorted(wanted - current):
            info = nodes.get(node_id)
            if info is None:
                continue
            tracked.append(
                {
                    "id": node_id,
                    "name": info.get("user", {}).get("longName") or f"!{node_id:08x}",
                    "identity_key": node_identity_key(node_id, info),
                    **_signature_fields(info),
                }
            )
            changed.append(node_id)
    else:
        changed = sorted(wanted & current)
        tracked = [el for el in tracked if el["id"] not in wanted]
    if changed:
        hass.config_entries.async_update_entry(entry, options={**entry.options, CONF_OPTION_FILTER_NODES: tracked})
        if not msg["tracked"]:
            coordinator = entry.runtime_data.coordinator
            for node_id in changed:
                hass.async_create_task(coordinator.async_request_node_removal(node_id))
    connection.send_result(msg["id"], {"changed": changed, "tracked_total": len(tracked)})


@websocket_api.websocket_command(_node_action_schema("remove_node"))
@websocket_api.require_admin
@websocket_api.async_response
async def ws_remove_node(hass, connection, msg) -> None:
    """Usuń węzeł z bazy urządzenia; zbieranie jego danych przez integrację kończy się bez błędów.

    Węzeł jest pamiętany przez ustawiony czas oczekiwania — gdy wróci, zbieranie wraca samo.
    """

    async def _remove(client, m):
        removed = await client.async_remove_node(m["node_id"])
        if removed is not False:
            store = get_store(m["entry_id"])
            if store is not None:
                store.node_removed_from_radio([m["node_id"]])
        return removed

    await _run_node_action(hass, connection, msg, _remove)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/retention_set",
        vol.Required("entry_id"): str,
        vol.Required("retention_days"): vol.All(int, vol.Range(min=1, max=60)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_retention_set(hass, connection, msg) -> None:
    """Ile dni panel trzyma historię (maks. 60)."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    connection.send_result(msg["id"], store.set_retention(msg["retention_days"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/gateway_debug",
        vol.Required("entry_id"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_gateway_debug(hass, connection, msg) -> None:
    """Diagnostyka pozycji bramki: surowy wpis węzła, wynik rozwiązania i użyte źródło.

    Do wklejenia w zgłoszeniu, gdy bramka nadal nie ma pozycji (np. „Pokaż na mapie” przy traceroute).
    """
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return
    client = entry.runtime_data.client
    store = get_store(entry.entry_id)
    persisted = store.gateway_position if store is not None else None
    try:
        sources = client.get_gateway_position_sources()
        position, source = client.get_gateway_position(persisted)
    except Exception as err:  # noqa: BLE001
        connection.send_error(msg["id"], "gateway_debug_failed", str(err))
        return

    def _safe(value: Any) -> Any:
        return json.loads(json.dumps(value, default=str)) if value is not None else None

    connection.send_result(
        msg["id"],
        {
            "gateway_node": _safe(dict(sources.get("node") or {})),
            "runtime_gateway_node": _safe(dict(entry.runtime_data.gateway_node or {})),
            "resolved_position": position,
            "source": source,
            "sources": {
                "node_db": _safe((sources.get("node") or {}).get("position")),
                "own_packet": _safe(sources.get("own_packet")),
                "fixed_position": _safe(sources.get("fixed_position")),
                "persisted": _safe(persisted),
            },
            "fixed_position_flag": sources.get("fixed_position_flag"),
            "source_order": ["node_db", "own_packet", "fixed_position", "persisted"],
        },
    )


@websocket_api.websocket_command(_node_action_schema("request_position"))
@websocket_api.require_admin
@websocket_api.async_response
async def ws_request_position(hass, connection, msg) -> None:
    """Poproś węzeł o aktualną pozycję.

    Własnej bramki nie pytamy przez radio: nikt jej nie odpowie (Routing error 8 = brak odpowiedzi).
    Zamiast tego zwracamy pozycję ustaloną lokalnie albo czytelny powód, że jej nie ma.
    """
    entry = _entry_by_id(hass, msg["entry_id"])
    own = ((entry.runtime_data.gateway_node or {}).get("num")) if entry is not None else None
    if entry is not None and own is not None and msg["node_id"] == own:
        store = get_store(entry.entry_id)
        persisted = store.gateway_position if store is not None else None
        client = entry.runtime_data.client
        try:
            position, source = _gateway_position_with_home(hass, client, persisted)
        except Exception:  # noqa: BLE001
            position, source = None, None
        if position:
            connection.send_result(
                msg["id"],
                {"confirmed": True, "result": {"position": position, "source": source, "local": True}},
            )
        else:
            connection.send_error(
                msg["id"],
                "gateway_no_position",
                "Bramka nie zna własnej pozycji: radio nie ma jeszcze fixu GPS i nie ma ustawionej pozycji stałej. "
                "Poczekaj na fix GPS albo ustaw pozycję stałą w ustawieniach pozycji.",
            )
        return
    await _run_node_action(hass, connection, msg, lambda c, m: c.request_position(m["node_id"]))


@websocket_api.websocket_command(
    {
        **_node_action_schema("request_telemetry"),
        vol.Optional("telemetry_type", default=str(TelemetryType.DEVICE_METRICS)): vol.In(
            [str(kind) for kind in TelemetryType]
        ),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_request_telemetry(hass, connection, msg) -> None:
    """Poproś węzeł o telemetrię — domyślnie o metryki urządzenia (bateria, napięcie, eter)."""
    await _run_node_action(
        hass, connection, msg, lambda c, m: c.request_telemetry(m["node_id"], TelemetryType(m["telemetry_type"]))
    )


@websocket_api.websocket_command(_node_action_schema("request_pax"))
@websocket_api.require_admin
@websocket_api.async_response
async def ws_request_pax(hass, connection, msg) -> None:
    await _run_node_action(hass, connection, msg, lambda c, m: c.request_pax(m["node_id"]))


@websocket_api.websocket_command(_node_action_schema("request_user_info"))
@websocket_api.require_admin
@websocket_api.async_response
async def ws_request_user_info(hass, connection, msg) -> None:
    await _run_node_action(hass, connection, msg, lambda c, m: c.request_user_info(m["node_id"]))


@websocket_api.websocket_command(_node_action_schema("request_neighbors"))
@websocket_api.require_admin
@websocket_api.async_response
async def ws_request_neighbors(hass, connection, msg) -> None:
    """Poproś węzeł o listę sąsiadów."""
    async def _action(c, m):
        result = await c.request_neighbor_info(m["node_id"])
        store = get_store(m["entry_id"])
        if store is not None:
            store.note_neighbor_request(m["node_id"])
        return result

    await _run_node_action(hass, connection, msg, _action)


@websocket_api.websocket_command(_node_action_schema("traceroute"))
@websocket_api.require_admin
@websocket_api.async_response
async def ws_traceroute(hass, connection, msg) -> None:
    """Prześledź trasę do węzła — i zachowaj wynik, żeby przeżył restart."""

    async def _action(c, m):
        store = get_store(m["entry_id"])
        if store is not None:
            store.traceroute_pending.add(m["node_id"])
        started = time.monotonic()
        try:
            result = await c.request_traceroute(m["node_id"])
        except Exception:
            if store is not None:
                store.add_traceroute(m["node_id"], {}, kind="requested", no_response=True)
            raise
        finally:
            if store is not None:
                store.traceroute_pending.discard(m["node_id"])
        seconds = round(time.monotonic() - started, 1)
        # Trasa + SNR + oba końce w jednym kształcie — i do panelu, i do historii.
        if isinstance(result, dict):
            entry = _entry_by_id(hass, m["entry_id"])
            gateway = ((entry.runtime_data.gateway_node or {}).get("num")) if entry is not None else None
            preset = None
            with contextlib.suppress(Exception):
                preset = modem_preset_name(c.interface.connected_node_local_config())
            result = normalize_traceroute(
                result, origin=gateway, destination=m["node_id"], modem_preset=preset
            )
        if store is not None and isinstance(result, dict):
            store.add_traceroute(m["node_id"], result, kind="requested", rtt=seconds)
        elif store is not None and result is None:
            store.add_traceroute(m["node_id"], {}, kind="requested", no_response=True)
        return result

    await _run_node_action(hass, connection, msg, _action)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/traceroute_history",
        vol.Required("entry_id"): str,
        vol.Required("node_id"): int,
    }
)
@websocket_api.async_response
async def ws_traceroute_history(hass, connection, msg) -> None:
    """Zwróć wcześniej zapisane trasy do węzła."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    connection.send_result(msg["id"], {"routes": store.traceroutes(msg["node_id"])})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/set_config",
        vol.Required("entry_id"): str,
        vol.Required("group"): vol.In(["local", "module"]),
        vol.Required("section"): str,
        vol.Required("values"): dict,
        # zdalny węzeł, do którego trafia zapis (bez niego — bramka)
        vol.Optional("dest_node_id"): int,
        # potwierdzenie ryzykownej zmiany na zdalnym węźle (LoRa, bezpieczeństwo)
        vol.Optional("confirm_risky", default=False): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set_config(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Zapisz jedną sekcję konfiguracji do bramki.

    Zapis obejmuje wyłącznie wskazaną sekcję — radio scala ją z resztą
    własnej konfiguracji, więc pola pominięte w żądaniu zostają nietknięte.
    """
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return

    dest = msg.get("dest_node_id")
    if dest is not None and msg["section"] in REMOTE_RISKY_SECTIONS and not msg["confirm_risky"]:
        connection.send_error(
            msg["id"],
            "confirmation_required",
            "Ta zmiana na zdalnym węźle może go odciąć od sieci i wymaga potwierdzenia.",
        )
        return

    try:
        if dest is not None:
            await entry.runtime_data.client.interface.write_config_section(
                msg["section"], msg["values"], is_module=msg["group"] == "module", node=dest
            )
        else:
            await entry.runtime_data.client.async_set_config(
                msg["section"], msg["values"], is_module=msg["group"] == "module"
            )
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        code, text, expected = classify_node_action_error(err)
        if expected:
            _LOGGER.debug("Zapis sekcji %s: %s (%s: %s)", msg["section"], code, type(err).__name__, err)
        else:
            _LOGGER.warning("Zapis sekcji %s nie powiódł się: %s", msg["section"], text)
        connection.send_error(msg["id"], code if dest is not None else "set_config_failed", text if dest is not None else str(err))
        return

    connection.send_result(msg["id"], {"saved": True})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/delete_message",
        vol.Required("entry_id"): str,
        vol.Required("ts"): int,
        vol.Optional("message_id"): vol.Any(int, None),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_delete_message(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Usuń jedną wiadomość z historii panelu."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    connection.send_result(msg["id"], {"deleted": store.delete_message(msg.get("message_id"), msg["ts"])})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/delete_conversation",
        vol.Required("entry_id"): str,
        vol.Required("key"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_delete_conversation(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Usuń całą rozmowę z historii panelu."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    connection.send_result(msg["id"], {"deleted": store.delete_conversation(msg["key"])})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/set_read",
        vol.Required("entry_id"): str,
        vol.Required("key"): vol.Match(r"^(ch:[0-7]|dm:\d{1,10})$"),
        vol.Required("ts"): vol.All(int, vol.Range(min=0)),
    }
)
@websocket_api.async_response
async def ws_set_read(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Zapamiętaj, do której chwili rozmowa jest przeczytana (tylko w panelu)."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    connection.send_result(msg["id"], store.set_read(msg["key"], msg["ts"]))


@websocket_api.websocket_command({vol.Required("type"): f"{WS_PREFIX}/mutes", vol.Required("entry_id"): str})
@websocket_api.async_response
async def ws_mutes(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Czynne wyciszenia rozmów i nadawców."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    connection.send_result(msg["id"], {"mutes": store.mutes(), "notes": store.channel_notes})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/set_mute",
        vol.Required("entry_id"): str,
        vol.Required("key"): vol.Match(r"^(ch:[0-7]|dm:\d{1,10})(\|\d{1,10})?$"),
        # czas w ms; None = zawsze, 0 = wyłącz wyciszenie
        vol.Required("duration"): vol.Any(None, vol.All(int, vol.Range(min=0, max=366 * 86400 * 1000))),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set_mute(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Wycisz rozmowę albo nadawcę na kanale (tylko w panelu, radia nie zmienia)."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    connection.send_result(msg["id"], {"mutes": store.set_mute(msg["key"], msg["duration"])})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/set_channel_note",
        vol.Required("entry_id"): str,
        vol.Required("channel_index"): vol.All(int, vol.Range(min=0, max=7)),
        vol.Required("note"): vol.All(str, vol.Length(max=200)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set_channel_note(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Własna notatka o kanale (tylko w panelu, nie trafia do radia)."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    key = str(msg["channel_index"])
    if note := msg["note"].strip():
        store.channel_notes[key] = note
    else:
        store.channel_notes.pop(key, None)
    store.schedule_save()
    connection.send_result(msg["id"], {"notes": store.channel_notes})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/set_owner",
        vol.Required("entry_id"): str,
        vol.Required("long_name"): str,
        vol.Required("short_name"): str,
        vol.Optional("is_licensed", default=False): bool,
        vol.Optional("is_unmessagable"): bool,
        vol.Optional("dest_node_id"): int,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set_owner(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Zmień nazwę długą i krótką bramki."""
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return
    dest = msg.get("dest_node_id")
    try:
        if dest is not None:
            await entry.runtime_data.client.interface.set_owner(
                msg["long_name"],
                msg["short_name"],
                is_licensed=msg["is_licensed"],
                is_unmessagable=msg.get("is_unmessagable"),
                node=dest,
            )
        else:
            await entry.runtime_data.client.async_set_owner(
                msg["long_name"],
                msg["short_name"],
                is_licensed=msg["is_licensed"],
                is_unmessagable=msg.get("is_unmessagable"),
            )
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        code, text, _expected = classify_node_action_error(err)
        _LOGGER.warning("Zapis właściciela nie powiódł się: %s", text)
        connection.send_error(msg["id"], code if dest is not None else "set_owner_failed", text if dest is not None else str(err))
        return
    connection.send_result(msg["id"], {"saved": True})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/reorder_channels",
        vol.Required("entry_id"): str,
        vol.Required("order"): vol.All([vol.All(int, vol.Range(min=0, max=7))], vol.Length(min=1, max=8)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_reorder_channels(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Zmień kolejność kanałów bramki (pominięte na liście są wyłączane)."""
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return
    try:
        await entry.runtime_data.client.async_reorder_channels(msg["order"])
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        _LOGGER.warning("Zmiana kolejności kanałów nie powiodła się: %s", err)
        connection.send_error(msg["id"], "reorder_failed", str(err))
        return
    connection.send_result(msg["id"], {"saved": True})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/play_ringtone",
        vol.Required("entry_id"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_play_ringtone(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Odtwórz zapisany dzwonek na bramce."""
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return
    try:
        await entry.runtime_data.client.interface.play_ringtone()
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        _LOGGER.warning("Odtworzenie dzwonka nie powiodło się: %s", err)
        connection.send_error(msg["id"], "play_failed", str(err))
        return
    connection.send_result(msg["id"], {"sent": True})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/set_channel",
        vol.Required("entry_id"): str,
        vol.Required("channel"): dict,
        vol.Optional("dest_node_id"): int,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set_channel(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Zapisz jeden kanał bramki."""
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return
    dest = msg.get("dest_node_id")
    try:
        if dest is not None:
            await entry.runtime_data.client.interface.set_channel(msg["channel"], node=dest)
        else:
            await entry.runtime_data.client.async_set_channel(msg["channel"])
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        code, text, _expected = classify_node_action_error(err)
        _LOGGER.warning("Zapis kanału nie powiódł się: %s", text)
        connection.send_error(msg["id"], code if dest is not None else "set_channel_failed", text if dest is not None else str(err))
        return
    connection.send_result(msg["id"], {"saved": True})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/node_history",
        vol.Required("entry_id"): str,
        vol.Required("node_id"): int,
        vol.Required("kind"): vol.In(
            [
                "neighbor_count",
                "neighbor_request",
                "position",
                "device_metrics",
                "environment_metrics",
                "power_metrics",
                "local_stats",
                "local_stats_extended",
                "signal",
                "air_quality_metrics",
                "host_metrics",
                "paxcounter",
            ]
        ),
    }
)
@websocket_api.async_response
async def ws_node_history(hass, connection, msg) -> None:
    """Zwróć zapisaną historię jednej serii dla węzła (telemetria, pozycja, sąsiedzi)."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    points = store.node_history(msg["node_id"], msg["kind"])
    if msg["kind"] == "neighbor_count" and points and "neighbors" not in points[-1]:
        # wpis sprzed zapisywania list: ostatni da się uzupełnić z zapamiętanego ostatniego pakietu
        info = store.node_state(msg["node_id"]).get("neighbor_info") or {}
        seen = [[n.get("nodeId"), n.get("snr")] for n in info.get("neighbors") or [] if n.get("nodeId") is not None]
        if len(seen) == points[-1].get("count"):
            points = [*points[:-1], {**points[-1], "neighbors": seen}]
    entry = _entry_by_id(hass, msg["entry_id"])
    own = ((entry.runtime_data.gateway_node or {}).get("num")) if entry is not None else None
    if msg["node_id"] == own and msg["kind"] not in ("position", "signal"):
        points = store.thin_own(points)
    if gain := store.watch.lna(0 if msg["node_id"] == own else msg["node_id"]):
        points = [{**p, "noiseFloor": p["noiseFloor"] - gain} if p.get("noiseFloor") else p for p in points]
    # RSSI odebranych pakietów mierzy nasze radio, więc liczy się tylko jego wzmocnienie (jak w aplikacji)
    if msg["kind"] == "signal" and (own_gain := store.watch.lna(0)):
        points = [{**p, "rssi": p["rssi"] - own_gain} if p.get("rssi") else p for p in points]
    connection.send_result(msg["id"], {"points": points})

@websocket_api.websocket_command({vol.Required("type"): f"{WS_PREFIX}/traffic", vol.Required("entry_id"): str})
@websocket_api.async_response
async def ws_traffic(hass, connection, msg) -> None:
    """Podsumowanie sieci: liczniki pakietów naszego radia i godziny, w których słyszeliśmy węzły."""
    store = get_store(msg["entry_id"])
    entry = _entry_by_id(hass, msg["entry_id"])
    if store is None or entry is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    own = (entry.runtime_data.gateway_node or {}).get("num")
    points = store.thin_own(store.node_history(own, "local_stats")) if own is not None else []
    hours = store.heard_hours()
    _LOGGER.debug("Ruch w sieci: %d odczytów, %d godzin nasłuchu", len(points), len(hours))
    connection.send_result(msg["id"], {"own": own, "points": points, "hours": hours})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/health_series",
        vol.Required("entry_id"): str,
        vol.Required("metric"): vol.In(["power", "signal", "ether", "environment", "resources", "traffic", "neighbors"]),
        vol.Optional("days", default=7): vol.All(int, vol.Range(min=1, max=60)),
    }
)
@websocket_api.async_response
async def ws_health_series(hass, connection, msg) -> None:
    """Zdrowie sieci: ostatnia wartość i mały wykres wybranej metryki dla wszystkich węzłów naraz."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    since = int(time.time() * 1000) - msg["days"] * 86400 * 1000
    connection.send_result(msg["id"], {"nodes": store.health_sparklines(msg["metric"], since)})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/device_action",
        vol.Required("entry_id"): str,
        vol.Required("action"): vol.In(
            ["reboot", "shutdown", "factory_reset", "nodedb_reset", "factory_reset_device", "reboot_ota"]
        ),
        vol.Optional("dest_node_id"): int,
        vol.Optional("confirm_risky", default=False): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_device_action(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Restart, wyłączenie, reset fabryczny albo reset bazy węzłów."""
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return
    dest = msg.get("dest_node_id")
    if dest is not None and msg["action"] in REMOTE_RISKY_ACTIONS and not msg["confirm_risky"]:
        connection.send_error(
            msg["id"],
            "confirmation_required",
            "Ta akcja na zdalnym węźle może go wyłączyć albo wyczyścić i wymaga potwierdzenia.",
        )
        return
    try:
        if dest is not None:
            await entry.runtime_data.client.interface.device_action(msg["action"], node=dest)
        else:
            await entry.runtime_data.client.async_device_action(msg["action"])
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        code, text, _expected = classify_node_action_error(err)
        _LOGGER.warning("Akcja urządzenia %s nie powiodła się: %s", msg["action"], text)
        connection.send_error(msg["id"], code if dest is not None else "device_action_failed", text if dest is not None else str(err))
        return
    connection.send_result(msg["id"], {"done": True})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/ondemand",
        vol.Required("entry_id"): str,
        vol.Required("node_id"): int,
        vol.Required("query"): vol.In(list(ondemand.QUERIES)),
        vol.Optional("timeout", default=20): vol.All(vol.Coerce(float), vol.Range(min=3, max=60)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_ondemand(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Zapytanie OnDemand (port 354) do węzła — diagnostyka jak w aplikacji."""
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return
    if msg["query"] in ondemand.V3_QUERIES:
        refusal = await _refuse_old_node(entry, msg["node_id"])
        if refusal is not None:
            connection.send_error(msg["id"], "ondemand_failed", refusal)
            return
    try:
        result = await ondemand.request_on_demand(
            entry.runtime_data.client.interface,
            msg["node_id"],
            ondemand.QUERIES[msg["query"]],
            timeout=msg["timeout"],
        )
    except OnDemandError as err:
        connection.send_error(msg["id"], "ondemand_failed", err.code)
        return
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        _LOGGER.warning("Zapytanie OnDemand %s nie powiodło się: %s", msg["query"], err)
        connection.send_error(msg["id"], "ondemand_failed", str(err))
        return
    connection.send_result(msg["id"], {**result, "query": msg["query"], "node_id": msg["node_id"]})


NODE_FW_RECHECK_SECONDS = 7 * 24 * 60 * 60


async def _refuse_old_node(entry: ConfigEntry, node_id: int) -> str | None:
    """Kod odmowy, gdy węzeł nie ma MT_SW_FIRMWARE v3 (starszej wersji pytamy ponownie po tygodniu)."""
    store = get_store(entry.entry_id)
    known = store.node_fw.get(node_id) if store is not None else None
    if known is None or (
        known[0] < ondemand.V3_FW_PLUS_VERSION and time.monotonic() - known[1] > NODE_FW_RECHECK_SECONDS
    ):
        try:
            version = await ondemand.query_fw_plus_version(entry.runtime_data.client.interface, node_id, timeout=20)
        except OnDemandError as err:
            return "no_version" if err.code == "timeout" else err.code
        known = (version, time.monotonic())
        if store is not None:
            store.node_fw[node_id] = known
    return None if known[0] >= ondemand.V3_FW_PLUS_VERSION else f"old_firmware:{known[0]}"


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/mtsw_config",
        vol.Required("entry_id"): str,
        vol.Required("kind"): vol.In(list(ondemand.CONFIGS)),
        vol.Optional("values"): {
            vol.Optional("enabled"): bool,
            vol.Optional("local_stats_enabled"): bool,
            vol.Optional("local_stats_interval_secs"): vol.All(int, vol.Range(min=0)),
            vol.Optional("local_stats_extended_enabled"): bool,
            vol.Optional("local_stats_extended_interval_secs"): vol.All(int, vol.Range(min=0)),
        },
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_mtsw_config(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Odczyt (bez `values`) albo zapis ustawień funkcji MT_SW własnego radia."""
    target = _sniffer_target(hass, connection, msg)
    if target is None:
        return
    entry, store, node_id = target
    version, _error = await _fw_plus_version(entry, store, node_id)
    if version is None or version < ondemand.V3_FW_PLUS_VERSION:
        connection.send_result(msg["id"], {"supported": False})
        return
    read_type, write_type, field = ondemand.CONFIGS[msg["kind"]]
    values = msg.get("values")
    try:
        result = await ondemand.request_on_demand(
            entry.runtime_data.client.interface,
            node_id,
            read_type if values is None else write_type,
            fields=None if values is None else {field: values},
        )
    except OnDemandError as err:
        _LOGGER.warning("Ustawienia MT_SW (%s): %s nieudany: %s", msg["kind"], "odczyt" if values is None else "zapis", err.code)
        connection.send_error(msg["id"], "ondemand_failed", err.code)
        return
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        _LOGGER.warning("Ustawienia MT_SW (%s) nie powiodły się: %s", msg["kind"], err)
        connection.send_error(msg["id"], "ondemand_failed", str(err))
        return
    connection.send_result(msg["id"], {"supported": True, "config": result["data"]})


def _sniffer_target(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> tuple[ConfigEntry, Any, int] | None:
    """Bramka, magazyn i numer własnego węzła — sniffer działa wyłącznie lokalnie."""
    entry = _entry_by_id(hass, msg["entry_id"])
    store = get_store(msg["entry_id"])
    node_id = ((entry.runtime_data.gateway_node or {}).get("num")) if entry is not None else None
    if entry is None or store is None or node_id is None:
        connection.send_error(msg["id"], "not_found", "Bramka nie jest jeszcze gotowa")
        return None
    return entry, store, node_id


def _sniffer_status(store: Any, *, supported: bool, reason: str | None = None) -> dict[str, Any]:
    log = store.sniffer
    return {
        "supported": supported,
        "reason": reason,
        "fw_plus_version": log.fw_plus_version,
        "min_fw_plus_version": ondemand.MIN_FW_PLUS_VERSION,
        "enabled": log.enabled,
        "count": log.count,
        "capacity": log.capacity,
        "last_seq": log.last_seq,
        "mqtt_enabled": log.mqtt_enabled,
        "mqtt_connected": store.mqtt_sniffer_connected,
        "mqtt_error": store.mqtt_sniffer_error,
    }


# Brak odpowiedzi na pytanie o FW+ znaczy zwykle firmware bez OnDemand. Na takim radiu każda
# próba to kilka sekund czekania i zbędny pakiet, a panele pytają przy każdym otwarciu,
# więc taki wynik pamiętamy przez 10 minut (przycisk "Sprawdź ponownie" pomija ten czas).
FW_PROBE_RETRY_SECONDS = 600


async def _fw_plus_version(
    entry: ConfigEntry, store: Any, node_id: int, *, force: bool = False
) -> tuple[int | None, str | None]:
    """Wersja FW+ własnej bramki: (wersja, None) albo (None, przyczyna braku).

    Wersję z funkcjami MT_SW (od 2) trzymamy do końca połączenia. Starszą, jak i brak
    odpowiedzi, pamiętamy tylko przez FW_PROBE_RETRY_SECONDS: po aktualizacji
    firmware nie chcemy ciągle pokazywać starego wyniku.
    """
    log = store.sniffer
    if force:
        log.fw_plus_version = None
        log.fw_plus_error = None
    recently = time.monotonic() - log.fw_plus_checked_at < FW_PROBE_RETRY_SECONDS
    if log.fw_plus_version is not None and (log.fw_plus_version >= ondemand.MIN_FW_PLUS_VERSION or recently):
        return log.fw_plus_version, None
    if log.fw_plus_error == "timeout" and recently:
        return None, log.fw_plus_error
    try:
        version = await ondemand.query_fw_plus_version(entry.runtime_data.client.interface, node_id)
    except OnDemandError as err:
        if err.code == "timeout":
            log.fw_plus_error = err.code
            log.fw_plus_checked_at = time.monotonic()
        return None, err.code
    log.fw_plus_version = version
    log.fw_plus_error = None
    log.fw_plus_checked_at = time.monotonic()
    return version, None


@websocket_api.websocket_command({vol.Required("type"): f"{WS_PREFIX}/capabilities", vol.Required("entry_id"): str})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_capabilities(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Czy bramka ma firmware z funkcjami MT_SW (OnDemand, sniffer) — od FW+ w wersji 2 wszystkie naraz."""
    target = _sniffer_target(hass, connection, msg)
    if target is None:
        return
    entry, store, node_id = target
    version, error = await _fw_plus_version(entry, store, node_id)
    connection.send_result(
        msg["id"],
        {
            "supported": version is not None and version >= ondemand.MIN_FW_PLUS_VERSION,
            "fw_plus_version": version,
            "min_fw_plus_version": ondemand.MIN_FW_PLUS_VERSION,
            "reason": error,
        },
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/sniffer_state",
        vol.Required("entry_id"): str,
        vol.Optional("force", default=False): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_sniffer_state(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Czy firmware wspiera sniffer i czy jest włączony.

    Stan jest tylko w RAM radia (po restarcie zawsze wyłączony), więc odpytujemy
    go po każdym połączeniu, zamiast cokolwiek pamiętać.
    """
    target = _sniffer_target(hass, connection, msg)
    if target is None:
        return
    entry, store, node_id = target
    log = store.sniffer
    interface = entry.runtime_data.client.interface

    version, error = await _fw_plus_version(entry, store, node_id, force=msg.get("force", False))
    if error is not None:
        connection.send_result(msg["id"], _sniffer_status(store, supported=False, reason=error))
        return
    if version < ondemand.MIN_FW_PLUS_VERSION:
        connection.send_result(msg["id"], _sniffer_status(store, supported=False, reason="old_firmware"))
        return

    try:
        log.enabled = await ondemand.query_sniffer_state(interface, node_id)
    except OnDemandError as err:
        connection.send_result(msg["id"], _sniffer_status(store, supported=True, reason=err.code))
        return
    connection.send_result(msg["id"], _sniffer_status(store, supported=True))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/sniffer_set",
        vol.Required("entry_id"): str,
        vol.Required("enabled"): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_sniffer_set(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Włącz albo wyłącz sniffer na własnej bramce."""
    target = _sniffer_target(hass, connection, msg)
    if target is None:
        return
    entry, store, node_id = target
    log = store.sniffer
    version, _error = await _fw_plus_version(entry, store, node_id)
    if version is None or version < ondemand.MIN_FW_PLUS_VERSION:
        connection.send_error(msg["id"], "sniffer_unsupported", "unsupported")
        return
    try:
        log.enabled = await ondemand.set_sniffer(entry.runtime_data.client.interface, node_id, msg["enabled"])
    except OnDemandError as err:
        connection.send_error(msg["id"], "sniffer_failed", err.code)
        return
    connection.send_result(msg["id"], _sniffer_status(store, supported=True))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/sniffer_mqtt_set",
        vol.Required("entry_id"): str,
        vol.Required("enabled"): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_sniffer_mqtt_set(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    entry = _entry_by_id(hass, msg["entry_id"])
    store = get_store(msg["entry_id"])
    if entry is None or store is None:
        connection.send_error(msg["id"], "not_found", "Bramka nie jest jeszcze gotowa")
        return
    await store.async_set_mqtt_sniffer(msg["enabled"])
    connection.send_result(msg["id"], _sniffer_status(store, supported=True))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/sniffer_log",
        vol.Required("entry_id"): str,
        vol.Optional("since", default=0): int,
        # 0 = tylko metadane (panel dopytuje tak przyrost, a strony grup pobiera przez sniffer_query)
        vol.Optional("limit", default=25000): vol.All(int, vol.Range(min=0, max=25000)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_sniffer_log(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Wpisy logu sniffera nowsze niż `since` (numer kolejny ostatnio odebranego)."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    connection.send_result(
        msg["id"],
        {
            "entries": store.sniffer.entries_since(msg["since"], msg["limit"]),
            "last_seq": store.sniffer.last_seq,
            "first_seq": store.sniffer.first_seq,
            "enabled": store.sniffer.enabled,
            "mqtt_enabled": store.sniffer.mqtt_enabled,
            "count": store.sniffer.count,
            "capacity": store.sniffer.capacity,
        },
    )


@websocket_api.websocket_command({vol.Required("type"): f"{WS_PREFIX}/sniffer_clear", vol.Required("entry_id"): str})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_sniffer_clear(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Wyczyść log sniffera."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    store.sniffer.clear()
    connection.send_result(msg["id"], {"cleared": True})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/own_interval_set",
        vol.Required("entry_id"): str,
        vol.Required("minutes"): vol.In([1, 5, 15, 30, 60]),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_own_interval_set(hass, connection, msg) -> None:
    """Co ile minut panel zapisuje statystyki własnego radia."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    connection.send_result(msg["id"], store.set_own_interval(msg["minutes"]))


@websocket_api.websocket_command({vol.Required("type"): f"{WS_PREFIX}/storage_stats", vol.Required("entry_id"): str})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_storage_stats(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Ile danych panel trzyma na dysku (Ustawienia → Pamięć)."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    connection.send_result(msg["id"], store.stats())


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/storage_clear",
        vol.Required("entry_id"): str,
        vol.Required("kind"): vol.In(["messages", "nodes", "all"]),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_storage_clear(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Usuń dane zapisane przez panel; nie dotyka radia ani encji Home Assistanta."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    if msg["kind"] == "messages":
        store.clear_messages()
    elif msg["kind"] == "nodes":
        store.clear_node_data()
    else:
        store.clear_all()
    connection.send_result(msg["id"], {"cleared": msg["kind"]})


# ── czyszczenie bazy węzłów radia (Ustawienia → Pamięć) ──────────────

_NODEDB_FILTER = {
    vol.Required("entry_id"): str,
    vol.Optional("inactive_days", default=0): vol.All(int, vol.Range(min=0, max=365)),
    vol.Optional("kind", default="all"): vol.In(list(nodedb_cleanup.KINDS)),
}


async def _nodedb_candidates(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> tuple[Any, list[dict[str, Any]], dict[str, int]] | None:
    """Węzły do usunięcia dla wybranych warunków; przy błędzie odpowiada i zwraca None.

    Lista zawsze powstaje po stronie serwera z aktualnej bazy radia — panel podaje tylko
    warunki, więc nie da się usunąć czegokolwiek spoza tego, co pokazał podgląd.
    """
    entry = _entry_by_id(hass, msg["entry_id"])
    store = get_store(msg["entry_id"])
    if entry is None or store is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return None
    try:
        nodes = await entry.runtime_data.client.async_get_all_nodes()
    except Exception as err:  # noqa: BLE001 - błąd radia nie może zerwać połączenia WS
        connection.send_error(msg["id"], "nodes_failed", str(err))
        return None
    try:
        candidates = nodedb_cleanup.select_candidates(
            store.overlay_last_heard(nodes),
            own_node=(entry.runtime_data.gateway_node or {}).get("num"),
            protected=(),
            inactive_days=msg.get("inactive_days", 0),
            kind=msg.get("kind", "all"),
            mismatched=store.key_mismatch_nodes(),
        )
    except NoCriteriaError:
        connection.send_error(msg["id"], "no_criteria", "Wybierz czas nieaktywności albo rodzaj węzłów")
        return None
    skipped = nodedb_cleanup.count_skipped(
        store.overlay_last_heard(nodes),
        own_node=(entry.runtime_data.gateway_node or {}).get("num"),
        protected=(),
        inactive_days=msg.get("inactive_days", 0),
        kind=msg.get("kind", "all"),
        mismatched=store.key_mismatch_nodes(),
    )
    return store, candidates, skipped


@websocket_api.websocket_command({vol.Required("type"): f"{WS_PREFIX}/nodedb_preview", **_NODEDB_FILTER})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_nodedb_preview(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Ile i które węzły zostałyby usunięte — bez usuwania czegokolwiek."""
    found = await _nodedb_candidates(hass, connection, msg)
    if found is None:
        return
    _store, candidates, skipped = found
    limit = nodedb_cleanup.PREVIEW_LIMIT
    connection.send_result(
        msg["id"],
        {
            "count": len(candidates),
            "nodes": candidates[:limit],
            "more": max(0, len(candidates) - limit),
            "skipped": skipped,
        },
    )


@websocket_api.websocket_command({vol.Required("type"): f"{WS_PREFIX}/nodedb_clean", **_NODEDB_FILTER})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_nodedb_clean(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Usuń wybrane węzły z bazy radia. Usuwanie trwa w tle, postęp podaje nodedb_status."""
    found = await _nodedb_candidates(hass, connection, msg)
    if found is None:
        return
    store, candidates, _skipped = found
    if store.cleanup.running:
        connection.send_error(msg["id"], "busy", "Czyszczenie już trwa")
        return
    if not candidates:
        connection.send_result(msg["id"], {"started": False, "total": 0})
        return
    store.start_cleanup([item["node_id"] for item in candidates], "manual")
    connection.send_result(msg["id"], {"started": True, "total": len(candidates)})


@websocket_api.websocket_command({vol.Required("type"): f"{WS_PREFIX}/nodedb_status", vol.Required("entry_id"): str})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_nodedb_status(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Postęp bieżącego (albo ostatniego) usuwania i ustawienia automatycznego czyszczenia."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    connection.send_result(msg["id"], {"job": store.cleanup.status(), "auto": dict(store.auto_clean)})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/nodedb_auto_set",
        vol.Required("entry_id"): str,
        vol.Required("enabled"): bool,
        vol.Required("inactivity_days"): vol.All(int, vol.Range(min=1, max=365)),
        vol.Required("interval_days"): vol.All(int, vol.Range(min=1, max=90)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_nodedb_auto_set(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Włącz/wyłącz automatyczne czyszczenie bazy węzłów i ustaw jego progi."""
    store = get_store(msg["entry_id"])
    if store is None:
        connection.send_error(msg["id"], "not_found", "Magazyn panelu nie jest załadowany")
        return
    settings = store.set_auto_clean(
        enabled=msg["enabled"], inactivity_days=msg["inactivity_days"], interval_days=msg["interval_days"]
    )
    connection.send_result(msg["id"], {"auto": settings})


# ── Ustawienia mapy (źródło kafli i klucze API) ──────────────────────
# Trzymane po stronie serwera, a nie w localStorage przeglądarki: klucz
# wpisany raz ma być widoczny w każdej przeglądarce i w aplikacji mobilnej HA.
# Jeden zestaw na całą integrację, nie na wpis — mapa nie zależy od bramki.

MAP_SETTINGS_VERSION = 1


def _map_settings_store(hass: HomeAssistant) -> Store:
    key = f"{DOMAIN}_map_settings_store"
    store = hass.data.get(key)
    if store is None:
        store = Store(hass, MAP_SETTINGS_VERSION, f"{DOMAIN}.map_settings")
        hass.data[key] = store
    return store


@websocket_api.websocket_command({vol.Required("type"): f"{WS_PREFIX}/map_settings"})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_map_settings(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Zapisane źródło kafli mapy i klucze API dostawców (puste, gdy nic nie zapisano)."""
    data = await _map_settings_store(hass).async_load()
    connection.send_result(msg["id"], {"settings": data or {}})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/map_settings_set",
        vol.Required("settings"): vol.Schema(
            {
                vol.Optional("preset"): vol.All(str, vol.Length(max=64)),
                vol.Optional("custom_url"): vol.All(str, vol.Length(max=1000)),
                vol.Optional("keys"): {vol.All(str, vol.Length(max=64)): vol.All(str, vol.Length(max=500))},
            }
        ),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_map_settings_set(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Zapisz źródło kafli mapy i klucze API dostawców."""
    settings = dict(msg["settings"])
    # puste klucze nie mają sensu w pliku — kasujemy je, zamiast trzymać ""
    settings["keys"] = {name: value for name, value in settings.get("keys", {}).items() if value}
    await _map_settings_store(hass).async_save(settings)
    connection.send_result(msg["id"], {"saved": True})


# ── Ustawienia interfejsu panelu (wspólne dla wszystkich przeglądarek) ──
# Na razie jedno: czy czat sam ładuje podglądy obrazków z linków. Jak klucze map, ma być
# raz dla całego Home Assistanta, a nie osobno w każdej przeglądarce i w aplikacji mobilnej.

UI_SETTINGS_VERSION = 1
# Domyślnie włączone: panel działa na urządzeniu na stałe podłączonym do sieci, nie na telefonie
# z pakietem danych. Wyłączone, obrazek ładuje się dopiero po kliknięciu (przycisk przy polu pisania).
UI_SETTINGS_DEFAULTS: dict[str, Any] = {"auto_load_images": True, "keys_for_all": False, "node_groups": {}}


def _ui_settings_store(hass: HomeAssistant) -> Store:
    key = f"{DOMAIN}_ui_settings_store"
    store = hass.data.get(key)
    if store is None:
        store = Store(hass, UI_SETTINGS_VERSION, f"{DOMAIN}.ui_settings")
        hass.data[key] = store
    return store


@websocket_api.websocket_command({vol.Required("type"): f"{WS_PREFIX}/ui_settings"})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_ui_settings(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Ustawienia interfejsu panelu; brakujące wartości mają domyślne."""
    saved = await _ui_settings_store(hass).async_load()
    settings = {**UI_SETTINGS_DEFAULTS, **(saved or {})}
    # Obszary Home Assistanta są też grupami (osobny klucz tylko do odczytu, nie trafia do zapisanych ustawień)
    try:
        from .groups import area_groups  # noqa: PLC0415

        areas: dict[str, list[int]] = {}
        for entry in hass.config_entries.async_entries(DOMAIN):
            for name, ids in area_groups(hass, entry).items():
                areas[name] = sorted(set(areas.get(name, [])) | set(ids))
        settings["area_groups"] = areas
    except Exception:  # noqa: BLE001
        _LOGGER.debug("Could not read areas for panel groups", exc_info=True)
    connection.send_result(msg["id"], {"settings": settings})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/ui_settings_set",
        vol.Required("settings"): vol.Schema(
            {
                vol.Optional("auto_load_images"): bool,
                vol.Optional("keys_for_all"): bool,
                # obrazki urządzeń: True = same płytki, False = w obudowie
                vol.Optional("device_boards"): bool,
                # własne grupy węzłów: nazwa grupy -> numery węzłów (do filtrowania i zbiorczego śledzenia)
                vol.Optional("node_groups"): vol.All(
                    {vol.All(str, vol.Length(min=1, max=40)): vol.All([int], vol.Length(max=1000))},
                    vol.Length(max=50),
                ),
            }
        ),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_ui_settings_set(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Zmień ustawienia interfejsu panelu — tylko przesłane pola, reszta zostaje."""
    store = _ui_settings_store(hass)
    merged = {**UI_SETTINGS_DEFAULTS, **((await store.async_load()) or {}), **msg["settings"]}
    await store.async_save(merged)
    connection.send_result(msg["id"], {"settings": merged})


# ── zdalne zarządzanie węzłem (karta „Administracja” w szczegółach węzła) ──────

def _full_dict(message: Any) -> dict[str, Any]:
    """MessageToDict z polami domyślnymi — tak jak odczyt konfiguracji bramki."""
    try:
        return MessageToDict(message, always_print_fields_with_no_presence=True)
    except TypeError:  # starsze protobuf
        return MessageToDict(message, including_default_value_fields=True)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/admin_session",
        vol.Required("entry_id"): str,
        vol.Required("node_id"): int,
        vol.Optional("force", default=False): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_admin_session(hass, connection, msg) -> None:
    """Nawiąż (albo odnów) sesję administratora ze zdalnym węzłem — klucz, którego węzeł wymaga przy zmianach."""

    async def action(client, m):
        interface = client.interface
        await interface.ensure_admin_session(m["node_id"], force=m["force"])
        return {"active": True, "age": interface.admin_session_age(m["node_id"]), "metadata": interface.remote_metadata(m["node_id"])}

    await _run_node_action(hass, connection, msg, action)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/admin_session_status",
        vol.Required("entry_id"): str,
        vol.Required("node_id"): int,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_admin_session_status(hass, connection, msg) -> None:
    """Czy mamy ważny klucz sesji zdalnego węzła — bez wysyłania czegokolwiek do radia."""
    entry = _entry_by_id(hass, msg["entry_id"])
    if entry is None:
        connection.send_error(msg["id"], "not_found", "Nie znaleziono załadowanego wpisu konfiguracyjnego")
        return
    interface = entry.runtime_data.client.interface
    age = interface.admin_session_age(msg["node_id"])
    connection.send_result(
        msg["id"],
        {
            "active": age is not None,
            "age": age,
            "ttl": interface.ADMIN_SESSION_TTL,
            "metadata": interface.remote_metadata(msg["node_id"]),
        },
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/remote_config",
        vol.Required("entry_id"): str,
        vol.Required("node_id"): int,
        # Bez "sections" odczyt obejmuje wszystko; z nimi tylko wskazaną część — jedna zakładka ustawień
        # naraz, jak w aplikacji, żeby nie czekać minutami na całość.
        vol.Optional("sections"): [str],
        vol.Optional("channels", default=True): bool,
        vol.Optional("owner", default=True): bool,
        vol.Optional("canned", default=True): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_remote_config(hass, connection, msg) -> None:
    """Pełne ustawienia zdalnego węzła w tym samym kształcie co ``config`` bramki (+ kanały i właściciel)."""

    async def action(client, m):
        interface = client.interface
        partial = "sections" in m
        raw = await interface.fetch_remote_node_config(
            m["node_id"],
            sections=m.get("sections"),
            channels=m["channels"] if partial else True,
            owner=m["owner"] if partial else True,
            canned=m["canned"] if partial else True,
            force_session=not partial,
        )
        local_config = _full_dict(raw["local"])
        module_config = _full_dict(raw["module"])
        if raw["device_ui"] is not None:
            local_config["deviceUi"] = _full_dict(raw["device_ui"])
        with contextlib.suppress(Exception):
            mqtt = dict(module_config.get("mqtt") or {})
            address = str(mqtt.get("address") or "")
            host, sep, port = address.rpartition(":")
            if sep and host and port.isdigit():
                mqtt["address"] = host
                mqtt["port"] = int(port)
                module_config["mqtt"] = mqtt
        if raw["canned"] is not None:
            canned = dict(module_config.get("cannedMessage") or {})
            canned["messages"] = raw["canned"]
            module_config["cannedMessage"] = canned
        with contextlib.suppress(Exception):
            position = dict(local_config.get("position") or {})
            node_position = (client.get_all_nodes_sync().get(m["node_id"]) or {}).get("position")
            lat, lon = _coordinate(node_position or {}, "latitude"), _coordinate(node_position or {}, "longitude")
            if position.get("fixedPosition") and valid_coordinates(lat, lon):
                position["fixedLat"], position["fixedLng"] = lat, lon
                position["fixedAltitude"] = (node_position or {}).get("altitude") or 0
                local_config["position"] = position
        preset_name = "LongFast"
        with contextlib.suppress(Exception):
            preset_name = preset_channel_name(raw["local"].lora)
        owner = raw["owner"]
        return {
            "local_config": local_config,
            "module_config": module_config,
            "channels": _panel_channel_rows([_full_dict(c) for c in raw["channels"]], preset_name),
            "owner": (
                {
                    "longName": owner.long_name,
                    "shortName": owner.short_name,
                    "isLicensed": bool(owner.is_licensed),
                    "isUnmessagable": bool(owner.is_unmessagable),
                }
                if owner is not None
                else None
            ),
            "missing": raw["missing"],
            "fetched": raw["fetched"],
            "errors": raw["errors"],
            "metadata": raw["metadata"],
            "schema": _config_schema(),
        }

    await _run_node_action(hass, connection, msg, action)


_GPIO_PIN_MAX = 62  # tak jak w aplikacji: maska 64-bitowa, pin = numer bitu


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/gpio_write",
        vol.Required("entry_id"): str,
        vol.Required("node_id"): int,
        vol.Required("pin"): vol.All(int, vol.Range(min=0, max=_GPIO_PIN_MAX)),
        vol.Required("high"): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_gpio_write(hass, connection, msg) -> None:
    """Ustaw pin GPIO zdalnego węzła w stan wysoki albo niski (moduł Remote Hardware)."""

    async def action(client, m):
        mask = 1 << m["pin"]
        await client.interface.write_gpio(m["node_id"], mask, mask if m["high"] else 0)
        return {"pin": m["pin"], "high": m["high"]}

    await _run_node_action(hass, connection, msg, action)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/gpio_read",
        vol.Required("entry_id"): str,
        vol.Required("node_id"): int,
        vol.Required("pin"): vol.All(int, vol.Range(min=0, max=_GPIO_PIN_MAX)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_gpio_read(hass, connection, msg) -> None:
    """Odczytaj stan pinu GPIO zdalnego węzła."""

    async def action(client, m):
        value = await client.interface.read_gpio(m["node_id"], 1 << m["pin"])
        return {"pin": m["pin"], "high": bool((value >> m["pin"]) & 1)}

    await _run_node_action(hass, connection, msg, action)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{WS_PREFIX}/add_contact",
        vol.Required("entry_id"): str,
        vol.Required("node_id"): int,
        vol.Required("long_name"): vol.All(str, vol.Length(min=1, max=39)),
        vol.Optional("short_name", default=""): vol.All(str, vol.Length(max=4)),
        # zdalne radio, do którego bazy trafia kontakt (bez niego — baza bramki)
        vol.Optional("dest_node_id"): int,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_add_contact(hass, connection, msg) -> None:
    """Dodaj ręcznie węzeł (numer + nazwy) do bazy węzłów radia."""

    async def action(client, m):
        await client.interface.add_manual_contact(
            m["node_id"], m["long_name"], m["short_name"], node=m.get("dest_node_id")
        )
        return True

    await _run_node_action(hass, connection, msg, action)


def async_register_websocket_api(hass: HomeAssistant) -> None:
    """Zarejestruj komendy panelu. Wołane raz, z async_setup."""
    for handler in (
        ws_gateways,
        ws_channels,
        ws_nodes,
        ws_subscribe_nodes,
        ws_messages,
        ws_timeseries,
        ws_send_message,
        ws_clear_messages,
        ws_subscribe_messages,
        ws_config,
        ws_set_favorite,
        ws_set_ignored,
        ws_set_tracked,
        ws_remove_node,
        ws_retention_set,
        ws_own_interval_set,
        ws_health_series,
        ws_traffic,
        ws_request_position,
        ws_gateway_debug,
        ws_request_neighbors,
        ws_request_telemetry,
        ws_traceroute,
        ws_traceroute_history,
        ws_node_history,
        ws_ondemand,
        ws_capabilities,
        ws_mtsw_config,
        ws_sniffer_state,
        ws_sniffer_set,
        ws_sniffer_mqtt_set,
        ws_sniffer_log,
        ws_sniffer_clear,
        ws_storage_stats,
        ws_storage_clear,
        ws_nodedb_preview,
        ws_nodedb_clean,
        ws_nodedb_status,
        ws_nodedb_auto_set,
        ws_map_settings,
        ws_map_settings_set,
        ws_ui_settings,
        ws_ui_settings_set,
        ws_set_config,
        ws_delete_message,
        ws_delete_conversation,
        ws_mutes,
        ws_set_mute,
        ws_set_read,
        ws_set_channel_note,
        ws_set_owner,
        ws_set_channel,
        ws_reorder_channels,
        ws_play_ringtone,
        ws_device_action,
        ws_admin_session,
        ws_admin_session_status,
        ws_remote_config,
        ws_gpio_write,
        ws_gpio_read,
        ws_add_contact,
    ):
        websocket_api.async_register_command(hass, handler)
    debug_logs.async_register_commands(hass)
    async_register_ota(hass)
    async_register_planner_proxy(hass)
    internet_history.async_register_commands(hass)
    outbox.async_register_commands(hass)
    quick_chat.async_register_commands(hass)
    sos.async_register_commands(hass)
    node_watch.async_register_commands(hass)
    trail.async_register_commands(hass)
    websocket_api.async_register_command(hass, ws_request_pax)
    websocket_api.async_register_command(hass, ws_request_user_info)
    share.async_register_commands(hass)
    vanity_key.async_register_commands(hass)
    weekly_report.async_register_commands(hass)
    waypoints.async_register_commands(hass)
    message_archive.async_register_commands(hass)
    panel_prefs.async_register_commands(hass)

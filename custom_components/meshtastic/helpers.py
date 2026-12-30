# SPDX-FileCopyrightText: 2024-2025 Pascal Brogle @broglep
#
# SPDX-License-Identifier: MIT

from __future__ import annotations

import time
import typing
from collections import defaultdict

import aiohttp
from homeassistant.helpers import entity_platform
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .identity import node_identity_key as _node_identity_key
from .const import (
    CONF_OPTION_FEATURES,
    CONF_OPTION_FEATURES_PANEL,
    CONF_OPTION_FEATURES_PANEL_DEFAULT,
    CONF_OPTION_FEATURES_STATS,
    CONF_OPTION_FEATURES_STATS_DEFAULT,
    CONF_OPTION_FILTER_NODES,
    LOGGER,
    MODEM_PRESET_CHANNEL_NAMES,
)

if typing.TYPE_CHECKING:
    from collections.abc import Callable, Iterable
    from typing import Any

    from homeassistant.core import HomeAssistant
    from homeassistant.helpers.entity import Entity
    from homeassistant.helpers.entity_platform import AddEntitiesCallback

    from .data import MeshtasticConfigEntry, MeshtasticData


def get_nodes(entry: MeshtasticConfigEntry) -> typing.Mapping[int, typing.Mapping[str, Any]]:
    filter_nodes = entry.options.get(CONF_OPTION_FILTER_NODES, [])
    filter_node_nums = {el["id"] for el in filter_nodes}
    configured_identity_keys = {el["identity_key"] for el in filter_nodes if el.get("identity_key")}
    if not entry.runtime_data.coordinator.data:
        return {}

    # Ten sam węzeł bywa w bazie radia pod starym i nowym numerem. Encje powstają z tożsamości,
    # więc bierzemy go raz (ten, który odzywał się ostatnio) — inaczej HA odrzuca duplikaty.
    newest: dict[str, tuple[int, typing.Mapping[str, Any]]] = {}
    for node_num, node_info in entry.runtime_data.coordinator.data.items():
        identity_key = node_identity_key(node_num, node_info)
        if node_num not in filter_node_nums and identity_key not in configured_identity_keys:
            continue
        kept = newest.get(identity_key)
        if kept is None or (node_info.get("lastHeard") or 0) > (kept[1].get("lastHeard") or 0):
            newest[identity_key] = (node_num, node_info)
    return dict(newest.values())


def preset_channel_name(lora: Any) -> str:
    """
    Nazwa kanału bez własnej nazwy — dokładnie jak w firmware
    (Channels::getName + DisplayFormatters::getModemPresetDisplayName), np.
    „MediumFast”. Przyjmuje sekcję LoRa jako słownik z MessageToDict albo
    protobuf. Brak sekcji = firmware z ustawieniami domyślnymi (LongFast).
    """
    if lora is None:
        return "LongFast"
    if isinstance(lora, typing.Mapping):
        if not lora:
            return "LongFast"
        if not lora.get("usePreset", lora.get("use_preset", False)):
            return "Custom"
        preset = lora.get("modemPreset", lora.get("modem_preset", "LONG_FAST"))
    else:
        if lora.ByteSize() == 0:
            return "LongFast"
        if not lora.use_preset:
            return "Custom"
        preset = lora.modem_preset
    if isinstance(preset, int):
        from .aiomeshtastic.protobuf import config_pb2  # noqa: PLC0415

        try:
            preset = config_pb2.Config.LoRaConfig.ModemPreset.Name(preset)
        except ValueError:
            return "Invalid"
    return MODEM_PRESET_CHANNEL_NAMES.get(str(preset), "Invalid")


def panel_enabled(entry: Any) -> bool:
    """Czy dla tego wpisu działa panel MT_SW (aplikacja w pasku bocznym)."""
    return bool(
        (entry.options.get(CONF_OPTION_FEATURES) or {}).get(
            CONF_OPTION_FEATURES_PANEL, CONF_OPTION_FEATURES_PANEL_DEFAULT
        )
    )


def stats_enabled(entry: Any) -> bool:
    """Czy dla tego wpisu działa zbieranie statystyk (koordynator, urządzenia, encje HA)."""
    return bool(
        (entry.options.get(CONF_OPTION_FEATURES) or {}).get(
            CONF_OPTION_FEATURES_STATS, CONF_OPTION_FEATURES_STATS_DEFAULT
        )
    )


def device_config_entry_ids(device: Any) -> set[str]:
    """Zbiór wpisów konfiguracji urządzenia — działa na starym i nowym HA.

    Najnowszy HA ma jedno `config_entry_id` (urządzenie należy do jednego wpisu),
    a `config_entries` i `config_entries_subentries` oznacza jako przestarzałe
    (ostrzeżenie w logu). Średnio nowy HA ma `config_entries_subentries`,
    a starszy tylko dawne `config_entries`; używamy pierwszego, które istnieje.
    """
    single = getattr(device, "config_entry_id", None)
    if single is not None:
        return {single}
    subentries = getattr(device, "config_entries_subentries", None)
    if subentries is not None:
        return set(subentries)
    return set(device.config_entries)


def device_by_identifier(
    device_registry: Any, identifier: tuple[str, str], config_entry_id: str
) -> Any | None:
    """
    Urządzenie tego wpisu o podanym identyfikatorze — działa na starym i nowym HA.

    Nowy HA (identyfikatory nie są już unikalne między wpisami) ma
    async_get_device_by_identifier(ident, entry_id), a stare async_get_device()
    jest tam przestarzałe. Starsze wersje HA (min. 2024.11 wg hacs.json) mają
    tylko async_get_device() — bez tej zgodności start kończył się
    AttributeError. W starej ścieżce sami pilnujemy, żeby urządzenie należało
    do tego wpisu (np. przy dwóch bramkach).
    """
    getter = getattr(device_registry, "async_get_device_by_identifier", None)
    if getter is not None:
        return getter(identifier, config_entry_id)
    device = device_registry.async_get_device(identifiers={identifier})
    if device is not None and config_entry_id in device_config_entry_ids(device):
        return device
    return None


def device_by_connection(
    device_registry: Any, connection: tuple[str, str], config_entry_id: str
) -> Any | None:
    """Jak device_by_identifier(), ale po połączeniu (np. adresie MAC)."""
    getter = getattr(device_registry, "async_get_device_by_connection", None)
    if getter is not None:
        return getter(connection, config_entry_id)
    device = device_registry.async_get_device(connections={connection})
    if device is not None and config_entry_id in device_config_entry_ids(device):
        return device
    return None


def node_identity_key(node_id: int, node_data: typing.Mapping[str, Any] | None) -> str:
    """
    Return a stable identity key for a node (``pk_<hex>`` or ``num_<id>``).

    Logic lives in identity.py (pure, unit-tested); the PKI public key survives
    a node-number change, the number does not.
    """
    return _node_identity_key(node_id, node_data)


_remove_listeners = defaultdict(lambda: defaultdict(list))
_known_unique_ids: dict[str, dict[str, set[str]]] = defaultdict(lambda: defaultdict(set))


async def setup_platform_entry(
    hass: HomeAssistant,
    entry: MeshtasticConfigEntry,
    async_add_entities: AddEntitiesCallback,
    entity_factory: Callable[[typing.Mapping[int, typing.Mapping[str, Any]], MeshtasticData], Iterable[Entity]],
) -> None:
    from .entity_selection import removed_unique_ids  # noqa: PLC0415

    platform = entity_platform.async_get_current_platform()
    removed = removed_unique_ids(entry, platform.domain)
    entities = [e for e in entity_factory(get_nodes(entry), entry.runtime_data) if e.unique_id not in removed]
    async_add_entities(entities)

    known_unique_ids = _known_unique_ids[platform.domain][entry.entry_id]
    known_unique_ids.clear()
    known_unique_ids.update(e.unique_id for e in entities)
   
    # remove stale entities, but only for nodes that were actually
    # unselected in the filter option — a node temporarily offline/not
    # yet reporting into coordinator.data (or a metric temporarily
    # missing) must NOT be treated as stale. Base this on the configured
    # filter list itself, not on which nodes currently have live data.
    registry = er.async_get(hass)
    filter_nodes = entry.options.get(CONF_OPTION_FILTER_NODES, [])
    allowed_node_ids = {el["id"] for el in filter_nodes}
    coordinator = entry.runtime_data.coordinator
    allowed_identity_keys = {coordinator.identity_key_for(node_id) for node_id in allowed_node_ids}
    allowed_prefixes = tuple(
        f"{entry.entry_id}_{platform.domain}_{identity_key}_" for identity_key in allowed_identity_keys
    )
    for reg_entry in er.async_entries_for_config_entry(registry, entry.entry_id):
        if reg_entry.domain == platform.domain and not reg_entry.unique_id.startswith(allowed_prefixes):
            registry.async_remove(reg_entry.entity_id)

    # defensive cleanup: ensure no stale listener remains from a previous
    # setup of this entry/platform (guards against duplicate entity
    # registration if unload wasn't called cleanly before a reload)
    for stale_remove in _remove_listeners[platform.domain].pop(entry.entry_id, []):
        stale_remove()

    def on_coordinator_data_update() -> None:
        entities = entity_factory(get_nodes(entry), entry.runtime_data)
        removed = removed_unique_ids(entry, platform.domain)
        # usunięte zapominamy, żeby po ponownym zaznaczeniu powstały od nowa
        known_unique_ids.difference_update(removed)
        new_entities = [s for s in entities if s.unique_id not in known_unique_ids and s.unique_id not in removed]
        if new_entities:
            known_unique_ids.update(e.unique_id for e in new_entities)
            async_add_entities(new_entities)

    remove_listener = entry.runtime_data.coordinator.async_add_listener(on_coordinator_data_update)
    _remove_listeners[platform.domain][entry.entry_id].append(remove_listener)


_NODE_SCOPED_DOMAINS = ("sensor", "binary_sensor", "device_tracker", "button")


async def async_prune_stale_node_entities(hass: HomeAssistant, entry: MeshtasticConfigEntry) -> None:
    """
    Remove entities for nodes that are no longer in the tracked filter list.

    Mirrors the per-platform cleanup already done once at initial setup
    inside setup_platform_entry(), but callable on demand — e.g. right
    after the filter option changes, without a full integration reload —
    and across all node-scoped platforms in a single registry pass.
    """
    registry = er.async_get(hass)
    filter_nodes = entry.options.get(CONF_OPTION_FILTER_NODES, [])
    allowed_node_ids = {el["id"] for el in filter_nodes}
    coordinator = entry.runtime_data.coordinator
    allowed_identity_keys = {coordinator.identity_key_for(node_id) for node_id in allowed_node_ids}

    for reg_entry in er.async_entries_for_config_entry(registry, entry.entry_id):
        if reg_entry.domain not in _NODE_SCOPED_DOMAINS:
            continue
        allowed_prefixes = tuple(
            f"{entry.entry_id}_{reg_entry.domain}_{identity_key}_" for identity_key in allowed_identity_keys
        )
        if not reg_entry.unique_id.startswith(allowed_prefixes):
            registry.async_remove(reg_entry.entity_id)


async def async_unload_entry(
    hass: HomeAssistant,  # noqa: ARG001
    entry: MeshtasticConfigEntry,
) -> bool:
    platform = entity_platform.async_get_current_platform()
    for remove_listener in _remove_listeners[platform.domain].pop(entry.entry_id, []):
        remove_listener()
    _known_unique_ids[platform.domain].pop(entry.entry_id, None)

    return True


_hardware_names_cache: typing.Mapping[str, str] | None = None
_hardware_names_cache_at: float = 0.0
_HARDWARE_NAMES_TTL_SECONDS = 24 * 60 * 60


async def fetch_meshtastic_hardware_names(hass: HomeAssistant) -> typing.Mapping[str, str]:
    """
    Fetch the hwModel -> display name mapping from api.meshtastic.org.

    Cached for _HARDWARE_NAMES_TTL_SECONDS — this list changes rarely, if
    ever, during a running session. Without this cache, every call to
    _setup_meshtastic_devices() (including every live node-filter change,
    not just initial setup) would wait on an external HTTP call just to
    build the device registry, even though everything else it needs is
    already available locally.
    """
    global _hardware_names_cache, _hardware_names_cache_at  # noqa: PLW0603

    now = time.monotonic()
    if _hardware_names_cache is not None and (now - _hardware_names_cache_at) < _HARDWARE_NAMES_TTL_SECONDS:
        return _hardware_names_cache

    try:
        session = async_get_clientsession(hass)
        async with session.get(
            "https://api.meshtastic.org/resource/deviceHardware",
            raise_for_status=True,
            timeout=aiohttp.ClientTimeout(total=10),
        ) as response:
            response_json = await response.json()
            device_hardware_names = {h["hwModelSlug"]: h["displayName"] for h in response_json}
    except Exception:  # noqa: BLE001
        LOGGER.info("Failed to fetch meshtastic hardware infos", exc_info=True)
        return _hardware_names_cache or {}

    _hardware_names_cache = device_hardware_names
    _hardware_names_cache_at = now
    return device_hardware_names


def node_role(user: typing.Mapping[str, typing.Any]) -> str | None:
    """
    Rola węzła; domyślnej (Client) protobuf nie zapisuje.

    Węzeł, który się jeszcze nie przedstawił, ma zastępcze dane (hwModel UNSET) — jego rola jest nieznana.
    """
    if user.get("role"):
        return user["role"]
    return "CLIENT" if user and user.get("hwModel") != "UNSET" else None

# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""
Wybór encji zbieranych z urządzenia.

Odznaczona encja jest wyłączana w Home Assistant i zapamiętana we wpisie urządzenia (``off``).
Po 60 dniach bez ponownego zaznaczenia znika z rejestru i nie jest odtwarzana, dopóki nie
zostanie znów zaznaczona. Kluczem wpisu jest ``domena:klucz_encji`` — nie zależy od numeru węzła.
"""

from __future__ import annotations

import time
import typing

from homeassistant.helpers import entity_registry as er

from .const import CONF_OPTION_FILTER_NODES, DOMAIN, LOGGER
from .groups import device_for_node

if typing.TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .data import MeshtasticConfigEntry

OFF_KEY = "off"
KEEP_SECONDS = 60 * 24 * 60 * 60
NODE_DOMAINS = ("sensor", "binary_sensor", "device_tracker", "button")

# kolejność = kolejność sekcji w oknie
GROUPS = ("power", "signal", "position", "environment", "air", "neighbors", "host", "info")

_POWER = {"device_battery_level", "device_voltage", "device_powered", "device_uptime"}
_SIGNAL = {
    "node_snr",
    "node_hops_away",
    "node_last_heard",
    "device_channel_utilization",
    "device_airtime",
    "node_has_xeddsa_signed",
    "node_heard_on_current_lora",
}
_PREFIXES = (
    ("power_", "power"),
    ("stats_", "signal"),
    ("environment_", "environment"),
    ("airquality_", "air"),
    ("host_", "host"),
)


def group_of(domain: str, key: str) -> str:
    """Sekcja okna wyboru, do której należy encja."""
    if domain == "device_tracker" or key == "node_position":
        return "position"
    if "neighbor" in key:
        return "neighbors"
    if key in _POWER:
        return "power"
    if key in _SIGNAL:
        return "signal"
    return next((group for prefix, group in _PREFIXES if key.startswith(prefix)), "info")


def node_entities(hass: HomeAssistant, entry: MeshtasticConfigEntry, num: int) -> dict[str, typing.Any]:
    """Encje urządzenia węzła zapisane w rejestrze: ``domena:klucz`` -> wpis rejestru."""
    device = device_for_node(hass, entry, num)
    if device is None:
        return {}
    identities = sorted((i for d, i in device.identifiers if d == DOMAIN), key=len, reverse=True)
    result: dict[str, typing.Any] = {}
    registry = er.async_get(hass)
    for reg_entry in er.async_entries_for_device(registry, device.id, include_disabled_entities=True):
        if reg_entry.config_entry_id != entry.entry_id or reg_entry.domain not in NODE_DOMAINS:
            continue
        for identity in identities:
            prefix = f"{entry.entry_id}_{reg_entry.domain}_{identity}_"
            if reg_entry.unique_id.startswith(prefix):
                result[f"{reg_entry.domain}:{reg_entry.unique_id.removeprefix(prefix)}"] = reg_entry
                break
    return result


def selection_choices(hass: HomeAssistant, entry: MeshtasticConfigEntry, num: int) -> dict[str, tuple[str, bool]]:
    """Wszystkie encje do wyboru: ``domena:klucz`` -> (nazwa, czy zbierana)."""
    el = next((e for e in entry.options.get(CONF_OPTION_FILTER_NODES, []) if e["id"] == num), {})
    off = el.get(OFF_KEY) or {}
    choices: dict[str, tuple[str, bool]] = {}
    for item, reg_entry in node_entities(hass, entry, num).items():
        name = reg_entry.name or reg_entry.original_name or reg_entry.entity_id
        choices[item] = (name, item not in off and reg_entry.disabled_by is None)
    for item, saved in off.items():
        choices.setdefault(item, (saved.get("name") or item, False))
    return choices


def apply_selection(
    hass: HomeAssistant, entry: MeshtasticConfigEntry, num: int, selected: set[str]
) -> list[dict[str, typing.Any]]:
    """Włącz i wyłącz encje zgodnie z zaznaczeniem; zwraca nową listę zbieranych węzłów do zapisania."""
    registry = er.async_get(hass)
    entities = node_entities(hass, entry, num)
    tracked = [dict(el) for el in entry.options.get(CONF_OPTION_FILTER_NODES, [])]
    el = next((e for e in tracked if e["id"] == num), None)
    if el is None:
        return tracked
    off = dict(el.get(OFF_KEY) or {})
    for item, (name, enabled) in selection_choices(hass, entry, num).items():
        reg_entry = entities.get(item)
        if item in selected and not enabled:
            off.pop(item, None)
            if reg_entry is not None and reg_entry.disabled_by is not None:
                registry.async_update_entity(reg_entry.entity_id, disabled_by=None)
        elif item not in selected and enabled:
            off[item] = {"name": name, "ts": time.time(), "gone": False}
            if reg_entry is not None:
                registry.async_update_entity(reg_entry.entity_id, disabled_by=er.RegistryEntryDisabler.INTEGRATION)
    if off:
        el[OFF_KEY] = off
    else:
        el.pop(OFF_KEY, None)
    return tracked


def removed_unique_ids(entry: MeshtasticConfigEntry, platform: str) -> set[str]:
    """unique_id encji usuniętych po 60 dniach — nie wolno ich tworzyć od nowa."""
    result: set[str] = set()
    coordinator = entry.runtime_data.coordinator
    for el in entry.options.get(CONF_OPTION_FILTER_NODES, []):
        gone = [item for item, saved in (el.get(OFF_KEY) or {}).items() if saved.get("gone")]
        if not gone:
            continue
        identities = {coordinator.identity_key_for(el["id"]), el.get("identity_key")} - {None}
        for item in gone:
            domain, _, key = item.partition(":")
            if domain == platform:
                result.update(f"{entry.entry_id}_{domain}_{identity}_{key}" for identity in identities)
    return result


def purge_expired(hass: HomeAssistant, entry: MeshtasticConfigEntry) -> None:
    """Usuń z rejestru encje odznaczone dłużej niż 60 dni."""
    registry = er.async_get(hass)
    tracked = [dict(el) for el in entry.options.get(CONF_OPTION_FILTER_NODES, [])]
    removed = 0
    for el in tracked:
        off = dict(el.get(OFF_KEY) or {})
        expired = [
            item
            for item, saved in off.items()
            if not saved.get("gone") and time.time() - saved.get("ts", 0) >= KEEP_SECONDS
        ]
        if not expired:
            continue
        entities = node_entities(hass, entry, el["id"])
        for item in expired:
            off[item] = {**off[item], "gone": True}
            if item in entities:
                registry.async_remove(entities[item].entity_id)
            removed += 1
        el[OFF_KEY] = off
    if removed:
        LOGGER.info("Removed %d entities unticked more than 60 days ago", removed)
        hass.config_entries.async_update_entry(entry, options={**entry.options, CONF_OPTION_FILTER_NODES: tracked})

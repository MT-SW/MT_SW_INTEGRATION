# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Encja „Aktywny” — status aktywności węzła (OnDemand, MT_SW_FIRMWARE v3).

Powstaje dopiero, gdy węzeł przyśle status (sam albo w odpowiedzi na pytanie);
integracja sama nie odpytuje. „Aktywny” trzyma się pół godziny od ostatniego znaku życia,
jak w panelu. Logi bez nazw i numerów węzłów.
"""

from __future__ import annotations

import time
from datetime import timedelta
from typing import Any

from homeassistant.components.binary_sensor import DOMAIN as BINARY_SENSOR_DOMAIN
from homeassistant.components.binary_sensor import BinarySensorEntity, BinarySensorEntityDescription
from homeassistant.core import callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.restore_state import RestoreEntity

from .const import LOGGER
from .entity import MeshtasticNodeEntity
from .helpers import get_nodes
from .ondemand import presence_from_packet

KEY = "node_presence"
EXPIRY_SECONDS = 30 * 60
DESCRIPTION = BinarySensorEntityDescription(key=KEY, translation_key=KEY, icon="mdi:account-check")


class MeshtasticPresenceSensor(MeshtasticNodeEntity, BinarySensorEntity, RestoreEntity):
    def __init__(self, coordinator: Any, gateway: Any, node_id: int, found: dict[str, Any]) -> None:
        super().__init__(coordinator, gateway, node_id, BINARY_SENSOR_DOMAIN, DESCRIPTION)
        self.presence = dict(found)

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        if not self.presence:
            last = await self.async_get_last_state()
            if last is not None and last.attributes.get("status"):
                self.presence = {key: last.attributes.get(key) for key in ("status", "since", "at")}
        self._async_update_attrs()
        self.async_on_remove(async_track_time_interval(self.hass, self._tick, timedelta(minutes=1)))

    @callback
    def _tick(self, _now: Any) -> None:
        if self.available:
            self._async_update_attrs()
            self.async_write_ha_state()

    @callback
    def set_presence(self, found: dict[str, Any]) -> None:
        self.presence = dict(found)
        if self.hass is not None and self.coordinator.data and self.node_id in self.coordinator.data:
            self._async_update_attrs()
            self.async_write_ha_state()

    def _async_update_attrs(self) -> None:
        status = self.presence.get("status")
        heard = (self.coordinator.data[self.node_id] or {}).get("lastHeard") or 0
        fresh = time.time() - max(self.presence.get("at") or 0, heard) <= EXPIRY_SECONDS
        self._attr_is_on = False if status == "offline" else True if status == "online" and fresh else None
        self._attr_extra_state_attributes = dict(self.presence)


async def async_setup_presence(hass: Any, entry: Any, async_add_entities: Any, saved_ids: list[str]) -> None:
    """saved_ids: unique_id encji zapisanych przed startem (po restarcie zostają)."""
    runtime = entry.runtime_data
    coordinator = runtime.coordinator
    gateway = runtime.client.get_own_node()
    entities: dict[int, MeshtasticPresenceSensor] = {}

    def followed() -> set[int]:
        return set(get_nodes(entry)) | {(gateway or {}).get("num")}

    def create(node_id: int, found: dict[str, Any]) -> None:
        entity = MeshtasticPresenceSensor(coordinator, gateway, node_id, found)
        entities[node_id] = entity
        async_add_entities([entity])

    for node_id in followed():
        if node_id in (coordinator.data or {}):
            probe = MeshtasticPresenceSensor(coordinator, gateway, node_id, {})
            if probe.unique_id in saved_ids:
                create(node_id, {})

    @callback
    def on_packet(event: Any) -> None:
        if event.data.get("config_entry_id") != entry.entry_id:
            return
        packet = event.data.get("data")
        found = presence_from_packet(packet) if isinstance(packet, dict) else None
        if found is None:
            return
        node_id, state, seconds = found
        if node_id not in followed() or node_id not in (coordinator.data or {}):
            return
        now = int(time.time())
        value = {"status": state, "since": now - seconds, "at": now}
        if node_id in entities:
            entities[node_id].set_presence(value)
        elif state is not None:
            create(node_id, value)
            LOGGER.debug("Status aktywności: nowa encja")

    from .api import EVENT_MESHTASTIC_API_PACKET  # noqa: PLC0415

    entry.async_on_unload(hass.bus.async_listen(EVENT_MESHTASTIC_API_PACKET, on_packet))


def saved_presence_ids(hass: Any, entry: Any) -> list[str]:
    return [
        item.unique_id
        for item in er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id)
        if item.domain == BINARY_SENSOR_DOMAIN and item.unique_id.endswith(f"_{KEY}")
    ]

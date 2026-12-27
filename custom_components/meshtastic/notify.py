# SPDX-FileCopyrightText: 2024-2025 Pascal Brogle @broglep
#
# SPDX-License-Identifier: MIT

from __future__ import annotations

import base64
import hashlib
from copy import deepcopy
from types import MappingProxyType
from typing import TYPE_CHECKING, Any

from homeassistant.components.notify import NotifyEntity, NotifyEntityFeature
from homeassistant.core import callback
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import entity_platform
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send

from .api import (
    ATTR_EVENT_MESHTASTIC_API_CONFIG_ENTRY_ID,
    ATTR_EVENT_MESHTASTIC_API_DATA,
    ATTR_EVENT_MESHTASTIC_API_NODE,
    EVENT_MESHTASTIC_API_NODE_UPDATED,
)
from .helpers import preset_channel_name
from .channel_identity import async_current_channel_index, channel_identities
from .const import (
    ATTR_SERVICE_DATA_ACK,
    ATTR_SERVICE_DATA_CHANNEL,
    ATTR_SERVICE_DATA_FROM,
    ATTR_SERVICE_DATA_TO,
    ATTR_SERVICE_SEND_TEXT_DATA_TEXT,
    CONF_OPTION_FILTER_NODES,
    CONF_OPTION_NOTIFY_PLATFORM,
    CONF_OPTION_NOTIFY_PLATFORM_CHANNELS,
    CONF_OPTION_NOTIFY_PLATFORM_CHANNELS_DEFAULT,
    CONF_OPTION_NOTIFY_PLATFORM_NODES,
    CONF_OPTION_NOTIFY_PLATFORM_NODES_DEFAULT,
    DOMAIN,
    LOGGER,
    SERVICE_SEND_TEXT,
    ConfigOptionNotifyPlatformNodes,
)

if TYPE_CHECKING:
    from collections.abc import Callable, Mapping

    from homeassistant.config_entries import ConfigEntry
    from homeassistant.core import Event, HomeAssistant, _DataT
    from homeassistant.helpers.device_registry import DeviceInfo
    from homeassistant.helpers.entity_platform import AddEntitiesCallback, EntityPlatform
    from homeassistant.helpers.entity_registry import EntityRegistry

    from .data import MeshtasticConfigEntry


# Bramka się wyładowała: pozostałe przejmują wspólne encje powiadomień.
SIGNAL_GATEWAY_UNLOADED = f"{DOMAIN}_notify_gateway_unloaded"


def _create_node_entity_filter_factory(config_entry: MeshtasticConfigEntry) -> Callable[[int], bool]:
    create_nodes = config_entry.options.get(CONF_OPTION_NOTIFY_PLATFORM, {}).get(
        CONF_OPTION_NOTIFY_PLATFORM_NODES, CONF_OPTION_NOTIFY_PLATFORM_NODES_DEFAULT
    )
    if create_nodes == ConfigOptionNotifyPlatformNodes.NONE:
        return lambda _: False

    if create_nodes == ConfigOptionNotifyPlatformNodes.ALL:
        return lambda _: True

    if create_nodes == ConfigOptionNotifyPlatformNodes.SELECTED:
        filter_nodes = config_entry.options.get(CONF_OPTION_FILTER_NODES, [])
        filter_node_nums = [el["id"] for el in filter_nodes]
        return lambda node_id: node_id in filter_node_nums

    raise ValueError


async def async_setup_entry(
    hass: HomeAssistant,
    config_entry: MeshtasticConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    entity_registry = er.async_get(hass)
    platform = entity_platform.async_get_current_platform()
    await _add_node_entities(hass, config_entry, platform, entity_registry, async_add_entities)
    await _add_channel_entities(hass, config_entry, platform, entity_registry, async_add_entities)

    gateway_num = (await config_entry.runtime_data.client.async_get_own_node())["num"]

    @callback
    def _announce_unload() -> None:
        # Wyładowana bramka nie jest już drogą wysyłania dla wspólnych kanałów.
        for plat in entity_platform.async_get_platforms(hass, DOMAIN):
            for entity in list(plat.entities.values()):
                if isinstance(entity, MeshtasticChannelNotify):
                    entity.remove_gateway(gateway_num)
        async_dispatcher_send(hass, SIGNAL_GATEWAY_UNLOADED, {})

    # wywołania przy wyładowaniu idą od ostatniego: najpierw zniknie nasz nasłuch, potem ogłoszenie
    config_entry.async_on_unload(_announce_unload)

    @callback
    def _take_over(claimed: dict) -> None:
        async def _add() -> None:
            await _add_node_entities(
                hass, config_entry, platform, entity_registry, async_add_entities, claimed=claimed
            )
            await _add_channel_entities(
                hass, config_entry, platform, entity_registry, async_add_entities, claimed=claimed
            )

        config_entry.async_create_task(hass, _add())

    config_entry.async_on_unload(async_dispatcher_connect(hass, SIGNAL_GATEWAY_UNLOADED, _take_over))

    should_create_node = _create_node_entity_filter_factory(config_entry)

    @callback
    def _api_node_updated(event: Event[_DataT]) -> None:
        event_data = deepcopy(event.data)
        config_entry_id = event_data.pop(ATTR_EVENT_MESHTASTIC_API_CONFIG_ENTRY_ID, None)
        if config_entry_id != config_entry.entry_id:
            return
        node_id = event_data.get(ATTR_EVENT_MESHTASTIC_API_NODE, None)
        node_info = event_data.get(ATTR_EVENT_MESHTASTIC_API_DATA, None)

        if not should_create_node(node_id):
            return

        if "user" not in node_info or "longName" not in node_info["user"]:
            return

        entity = MeshtasticNodeNotify(node_id=node_id, entity_name=node_info.get('user', {}).get('longName') or str(node_id))
        existing_entity = _find_existing_entity(hass, entity.unique_id)
        if existing_entity is not None:
            if existing_entity.name != entity.name:
                existing_entity.update_from(entity)
                entity_registry.async_update_entity(existing_entity.entity_id, name=entity.name)
        elif _is_unique_id_registered(entity_registry, entity.unique_id):
            LOGGER.debug("Skipping add for %s: already registered but not live yet", entity.unique_id)
        else:
            async_add_entities([entity])
    # bez wypisania każde przeładowanie integracji zostawiało kolejnego słuchacza
    config_entry.async_on_unload(hass.bus.async_listen(EVENT_MESHTASTIC_API_NODE_UPDATED, _api_node_updated))


@callback
async def _add_node_entities(
    hass: HomeAssistant,
    config_entry: MeshtasticConfigEntry,
    platform: EntityPlatform,
    entity_registry: EntityRegistry,
    async_add_entities: AddEntitiesCallback,
    claimed: dict | None = None,
) -> None:
    should_create_node = _create_node_entity_filter_factory(config_entry)
    nodes = await config_entry.runtime_data.client.async_get_all_nodes()
    entities = [
        MeshtasticNodeNotify(node_id=node_id, entity_name=node_info.get('user', {}).get('longName') or str(node_id))
        for node_id, node_info in nodes.items()
        if should_create_node(node_id)
    ]
    entity_registry = er.async_get(hass)
    new_entities = []
    for e in entities:
        existing_entity = _find_existing_entity(hass, e.unique_id)
        if existing_entity is not None:
            registered_entity_id = existing_entity.entity_id
            if existing_entity.name != e.name:
                existing_entity.update_from(e)
                entity_registry.async_update_entity(registered_entity_id, name=e.name)
        elif claimed is not None:
            # przejęcie po innej bramce: każdą encję dodaje tylko jedna
            if e.unique_id not in claimed:
                claimed[e.unique_id] = e
                new_entities.append(e)
        elif _is_unique_id_registered(entity_registry, e.unique_id):
            LOGGER.debug("Skipping add for %s: already registered but not live yet", e.unique_id)
        else:
            new_entities.append(e)
    if new_entities:
        async_add_entities(new_entities)

    if claimed is not None:
        return  # przy przejmowaniu niczego nie usuwamy
    current_unique_ids = {e.unique_id for e in entities}
    for reg_entry in er.async_entries_for_config_entry(entity_registry, config_entry.entry_id):
        if reg_entry.domain == "notify" and reg_entry.unique_id.startswith("meshtastic_node_") and reg_entry.unique_id not in current_unique_ids:
            entity_registry.async_remove(reg_entry.entity_id)



def _channel_global_id(channel: Mapping[str, Any]) -> str:
    h = hashlib.blake2b(key=b"global_channel_id", digest_size=16)
    h.update(base64.b64decode(channel["settings"]["psk"]))
    return base64.b32encode(h.digest()).decode().rstrip("=")

def _find_existing_entity(hass: HomeAssistant, unique_id: str) -> NotifyEntity | None:
    for plat in entity_platform.async_get_platforms(hass, DOMAIN):
        if plat.domain != "notify":
            continue
        for entity in plat.entities.values():
            if entity.unique_id == unique_id:
                return entity
    return None


def _is_unique_id_registered(entity_registry: EntityRegistry, unique_id: str) -> bool:
    return entity_registry.async_get_entity_id("notify", DOMAIN, unique_id) is not None

async def _add_channel_entities(
    hass: HomeAssistant,
    config_entry: MeshtasticConfigEntry,
    platform: EntityPlatform,
    entity_registry: EntityRegistry,
    async_add_entities: AddEntitiesCallback,
    claimed: dict | None = None,
) -> None:
    if not (
        config_entry.options.get(CONF_OPTION_NOTIFY_PLATFORM, {}).get(
            CONF_OPTION_NOTIFY_PLATFORM_CHANNELS, CONF_OPTION_NOTIFY_PLATFORM_CHANNELS_DEFAULT
        )
    ):
        return

    gateway = await config_entry.runtime_data.client.async_get_own_node()
    channels = await config_entry.runtime_data.client.async_get_channels()
    local_config = await config_entry.runtime_data.client.async_get_node_local_config()
    default_name = preset_channel_name((local_config or {}).get("lora"))
    entities = [
        MeshtasticChannelNotify(channel, gateway_node_id=gateway["num"], default_name=default_name)
        for channel in channels
        if channel["role"] != "DISABLED"
    ]
    new_entities = []
    for e in entities:
        existing_entity = _find_existing_entity(hass, e.unique_id)
        if existing_entity is not None:
            existing_entity.update_from(e)
        elif claimed is not None:
            if e.unique_id in claimed:
                claimed[e.unique_id].update_from(e)
            else:
                claimed[e.unique_id] = e
                new_entities.append(e)
        elif _is_unique_id_registered(entity_registry, e.unique_id):
            LOGGER.debug("Skipping add for %s: already registered but not live yet", e.unique_id)
        else:
            new_entities.append(e)

    if new_entities:
        async_add_entities(new_entities)

    entity_registry = er.async_get(hass)
    if claimed is not None:
        return  # przy przejmowaniu niczego nie usuwamy
    current_unique_ids = {e.unique_id for e in entities}
    for reg_entry in er.async_entries_for_config_entry(entity_registry, config_entry.entry_id):
        if reg_entry.domain == "notify" and reg_entry.unique_id.startswith("meshtastic_channel_") and reg_entry.unique_id not in current_unique_ids:
            entity_registry.async_remove(reg_entry.entity_id)
            
async def async_unload_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
) -> bool:
    pass


class MeshtasticNodeNotify(NotifyEntity):
    _attr_has_entity_name = True
    _attr_should_poll = False
    _attr_icon = "mdi:radio-handheld"

    def __init__(
        self,
        node_id: int,
        entity_name: str | None,
        device_info: DeviceInfo | None = None,
        supported_features: NotifyEntityFeature = None,
    ) -> None:
        self._node_id = node_id
        self._attr_unique_id = f"meshtastic_node_{node_id}"
        self._attr_supported_features = supported_features if supported_features is not None else NotifyEntityFeature(0)
        self._attr_device_info = device_info
        self._attr_name = f"Node {entity_name}"
        self._attr_extra_state_attributes = {"node_id": node_id, "user_id": f"!{node_id:08x}"}

    async def async_send_message(self, message: str, title: str | None = None) -> None:  # noqa: ARG002
        service_data = {
            ATTR_SERVICE_SEND_TEXT_DATA_TEXT: message,
            ATTR_SERVICE_DATA_TO: str(self._node_id),
            ATTR_SERVICE_DATA_ACK: True,
        }

        await self.hass.services.async_call(DOMAIN, SERVICE_SEND_TEXT, service_data, blocking=True)

    def update_from(self, entity: MeshtasticNodeNotify) -> None:
        if entity._node_id != self._node_id:
            return

        self._attr_name = entity._attr_name

    @property
    def suggested_object_id(self) -> str | None:
        return f"mesh {self._attr_name}"


class MeshtasticChannelNotify(NotifyEntity):
    _attr_should_poll = False
    _attr_icon = "mdi:forum"
    _attr_translation_key = "mesh_channel"

    def __init__(
        self,
        channel: Mapping[str, Any],
        gateway_node_id: int,
        device_info: DeviceInfo | None = None,
        supported_features: NotifyEntityFeature = None,
        default_name: str | None = None,
    ) -> None:
        global_channel_id = _channel_global_id(channel)
        self._global_channel_id = global_channel_id
        self._attr_unique_id = f"meshtastic_channel_{global_channel_id}"
        self._attr_supported_features = supported_features if supported_features is not None else NotifyEntityFeature(0)
        self._attr_device_info = device_info

        if channel["settings"]["name"]:
            self._attr_has_entity_name = True
            self._attr_name = channel["settings"]["name"]
        elif default_name:
            # kanał bez nazwy nazywa się jak preset LoRa (np. „MediumFast”) —
            # tak jak w aplikacji, zamiast „Primary Default” / „Primary”
            self._attr_has_entity_name = True
            self._attr_name = default_name
        elif channel["settings"]["psk"] == "AQ==":
            self._attr_has_entity_name = True
            self._attr_name = "Primary Default"
        elif channel["role"] == "PRIMARY":
            self._attr_has_entity_name = True
            self._attr_name = "Primary"
        elif channel["role"] == "SECONDARY":
            self._attr_has_entity_name = True
            self._attr_name = "Secondary"

        if self._attr_name:
            self._attr_name = f"Channel {self._attr_name}"

        self._attr_extra_state_attributes = {}
        self._identities: dict = {}
        self.add_gateway(gateway_node_id, channel["index"], channel_identities([channel]).get(channel["index"]))

    async def async_send_message(self, message: str, title: str | None = None) -> None:  # noqa: ARG002
        if not self.gateways:
            msg = "No gateway available"
            raise ServiceValidationError(msg)

        for gateway_node_id, gateway_node_channel_index in list(self.gateways.items()):
            try:
                service_data = {
                    ATTR_SERVICE_SEND_TEXT_DATA_TEXT: message,
                    ATTR_SERVICE_DATA_FROM: gateway_node_id,
                    ATTR_SERVICE_DATA_CHANNEL: await self._current_index(gateway_node_id, gateway_node_channel_index),
                    ATTR_SERVICE_DATA_ACK: True,
                }
                await self.hass.services.async_call(DOMAIN, SERVICE_SEND_TEXT, service_data, blocking=True)
            except HomeAssistantError:
                LOGGER.info("Failed to send to channel, trying next gateway", exc_info=True)
            else:
                return

        msg = "Could not send to channel"
        raise ServiceValidationError(msg)

    @property
    def suggested_object_id(self) -> str | None:
        return f"mesh {self._attr_name}"

    async def _current_index(self, gateway_node_id: int, channel_index: int) -> int:
        """Gdzie ten kanał jest teraz na radiu tej bramki (mogła się zmienić kolejność)."""
        for entry in self.hass.config_entries.async_entries(DOMAIN):
            data = getattr(entry, "runtime_data", None)
            if data is not None and data.gateway_node.get("num") == gateway_node_id:
                return await async_current_channel_index(
                    data.client, channel_index, self._identities.get(gateway_node_id)
                )
        return channel_index

    def add_gateway(self, gateway_node_id: int, channel_index: int, identity: object | None = None) -> None:
        if "gateways" not in self._attr_extra_state_attributes:
            self._attr_extra_state_attributes["gateways"] = {}

        self._attr_extra_state_attributes["gateways"][gateway_node_id] = channel_index
        self._identities[gateway_node_id] = identity

    def remove_gateway(self, gateway_node_id: int) -> None:
        if self._attr_extra_state_attributes.get("gateways", {}).pop(gateway_node_id, None) is None:
            return
        self._identities.pop(gateway_node_id, None)
        if self.hass is not None:
            self.async_write_ha_state()

    @property
    def gateways(self) -> Mapping[int, int]:
        return MappingProxyType(self._attr_extra_state_attributes.get("gateways", {}))

    def update_from(self, entity: MeshtasticChannelNotify) -> None:
        if entity._global_channel_id != self._global_channel_id:
            return

        for gateway_node_id, channel_index in entity.gateways.items():
            self.add_gateway(gateway_node_id, channel_index, entity._identities.get(gateway_node_id))

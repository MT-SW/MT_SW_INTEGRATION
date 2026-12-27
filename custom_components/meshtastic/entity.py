# SPDX-FileCopyrightText: 2024-2025 Pascal Brogle @broglep
#
# SPDX-License-Identifier: MIT

from __future__ import annotations

import typing
from abc import ABC, abstractmethod
from enum import StrEnum

import voluptuous as vol
from homeassistant.core import callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.entity import Entity
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN, SECRET_CONFIG_KEYS, STATE_ATTRIBUTE_CHANNEL_INDEX, STATE_ATTRIBUTE_CHANNEL_NODE, OPTION_CHANNEL
from .coordinator import MeshtasticDataUpdateCoordinator
from .helpers import node_identity_key

if typing.TYPE_CHECKING:
    from .api import MeshtasticApiClient
    from homeassistant.helpers.entity import EntityDescription
    from homeassistant.helpers.typing import UndefinedType


class MeshtasticDeviceClass(StrEnum):
    GATEWAY = "gateway"
    CHANNEL = "channel"
    MESSAGES = "messages"


class MeshtasticEntity(Entity):
    _attr_device_class: MeshtasticDeviceClass

    def __init__(
        self,
        config_entry_id: str,
        node: int,
        meshtastic_class: MeshtasticDeviceClass,
        meshtastic_id: str | int | None = None,
    ) -> None:
        super().__init__()
        self._attr_meshtastic_class = meshtastic_class
        self._attr_unique_id = f"{config_entry_id}_{meshtastic_class}_{node}"
        if meshtastic_id is not None:
            self._attr_unique_id += f"_{meshtastic_id}"
        self._device_identifiers = {(DOMAIN, str(node))}
        self._attr_device_class = meshtastic_class

    @property
    def suggested_object_id(self) -> str | None:
        suggested_id = super().suggested_object_id
        if suggested_id:
            return f"{self._attr_device_class} {suggested_id}"
        return f"{self._attr_device_class}"


MESHTASTIC_CLASS_SCHEMA = vol.All(vol.Lower, vol.Coerce(MeshtasticDeviceClass))


def _gateway_short_prefix(short_name: str, long_name: str) -> str:
    ascii_only = short_name.encode("ascii", "ignore")
    if len(ascii_only) == 0 or len(ascii_only) == 1:
        return long_name[0:3].lower()

    return ascii_only.decode("ascii", "ignore").lower()


class GatewayEntity(MeshtasticEntity):
    _attr_icon = "mdi:radio-handheld"

    def __init__(  # noqa: PLR0913
        self,
        config_entry_id: str,
        node: int,
        long_name: str,
        short_name: str,
        local_config: dict,
        module_config: dict,
    ) -> None:
        super().__init__(config_entry_id, node, MeshtasticDeviceClass.GATEWAY, None)
        self._local_config = local_config
        self._module_config = module_config
        self._long_name = long_name
        self._short_name = short_name

        self._attr_name = "Status połączenia"
        self._attr_has_entity_name = True
        self._attr_translation_key = "gateway"

        def flatten(
            dictionary: dict[str, typing.Any], parent_key: str = "", separator: str = "_"
        ) -> dict[str, typing.Any]:
            items = []
            for key, value in dictionary.items():
                if key in SECRET_CONFIG_KEYS:
                    continue
                new_key = parent_key + separator + key if parent_key else key
                if isinstance(value, typing.MutableMapping):
                    items.extend(flatten(value, new_key, separator=separator).items())
                else:
                    items.append((new_key, value))
            return dict(items)

        attributes = {"config": local_config, "module": module_config}

        self._attr_extra_state_attributes = flatten(attributes)
        self._attr_should_poll = False
        self._attr_state = "Connected"
        # ustawiany przez integrację; bez niego stan zostaje „Connected”
        self.client: MeshtasticApiClient | None = None

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        if self.client is None:
            return
        self.async_on_remove(self.client.add_connection_state_listener(self._on_link_state))
        self._attr_state = "Connected" if self.client.is_connected else "Disconnected"

    @callback
    def _on_link_state(self, state: str) -> None:
        self._attr_state = "Connected" if state == "connected" else "Disconnected"
        self.async_write_ha_state()

    @property
    def suggested_object_id(self) -> str | None:
        name = _gateway_short_prefix(self._short_name, self._long_name)
        return f"{self.device_class} {name}"


class GatewayChannelEntity(MeshtasticEntity):
    _attr_icon = "mdi:forum"

    @staticmethod
    def build_unique_id(
        config_entry_id: str,
        gateway_node: int,
        index: int,
        device_class: MeshtasticDeviceClass = MeshtasticDeviceClass.CHANNEL,
    ) -> str:
        return f"{config_entry_id}_{device_class}_{gateway_node}_{index}"

    def __init__(  # noqa: PLR0913
        self,
        config_entry_id: str,
        gateway_node: int,
        gateway_entity: GatewayEntity,
        index: int,
        name: str,
        settings: dict,
        primary: bool = False,  # noqa: FBT001, FBT002
        secondary: bool = False,  # noqa: FBT001, FBT002
        has_logbook: bool = True,  # noqa: FBT001, FBT002
        labels: typing.Mapping[str, str] | None = None,
        default_name: str | None = None,
        identity: typing.Any | None = None,
    ) -> None:
        super().__init__(config_entry_id, gateway_node, MeshtasticDeviceClass.CHANNEL, index)

        self.channel_identity = identity

        self._index = index
        self._attr_messages = []
        self._settings = settings
        self._gateway_suggested_id = gateway_entity.suggested_object_id
        self._attr_unique_id = self.build_unique_id(config_entry_id, gateway_node, index)
        self._attr_translation_key = "channel"

        # Te encje siedzą na własnym EntityComponent, a nie na prawdziwej
        # platformie HA, więc automatyczne tłumaczenie nazwy przez translation_key
        # nic nie zwraca (v1.2.0: nazwa schodziła do None i zostawała sama nazwa
        # urządzenia). Działa wyłącznie _attr_name, więc przetłumaczone napisy
        # wczytujemy sami w __init__.py i dostajemy je tutaj gotowe.
        labels = labels or {}
        prefix = labels.get("channel", "Channel")

        # Kanał bez własnej nazwy bierze ją z presetu LoRa urządzenia — dokładnie
        # tak jak firmware w Channels::getName(), więc nazwa zgadza się z tym, co
        # pokazuje aplikacja (np. "LongFast"). Etykiety ról zostają wyłącznie jako
        # zabezpieczenie, gdyby preset nie był dostępny.
        if name:
            channel_name = name
        elif default_name:
            channel_name = default_name
        elif primary:
            channel_name = labels.get("channel_primary", "Primary")
        elif secondary:
            channel_name = labels.get("channel_secondary", "Secondary")
        else:
            # kanał bez nazwy i bez roli — wcześniej wywalało się tu AttributeError
            channel_name = str(index)

        self._attr_has_entity_name = True
        self._attr_name = f"{prefix} {channel_name}"

        if has_logbook:
            self._attr_state = "logging"
        else:
            self._attr_state = "logbook_missing"

        self._attr_should_poll = False
        self._attr_extra_state_attributes = {
            STATE_ATTRIBUTE_CHANNEL_INDEX: index,
            STATE_ATTRIBUTE_CHANNEL_NODE: gateway_node,
            "primary": primary,
            "secondary": secondary,
            "uplink_enabled": self._settings["uplinkEnabled"],
            "downlink_enabled": self._settings["downlinkEnabled"],
            "use_aead": self._settings["useAead"],
        }

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        if self.channel_identity is not None and self.registry_entry is not None:
            er.async_get(self.hass).async_update_entity_options(
                self.entity_id, DOMAIN, {OPTION_CHANNEL: self.channel_identity._asdict()}
            )

    @property
    def suggested_object_id(self) -> str | None:
        return f"{self._gateway_suggested_id} {self.name}"


class GatewayDirectMessageEntity(MeshtasticEntity):
    _attr_icon = "mdi:message-lock"
    _attr_translation_key = "direct_messages"
    _attr_has_entity_name = True
    _attr_should_poll = False

    @staticmethod
    def build_unique_id(
        config_entry_id: str, gateway_node: int, device_class: MeshtasticDeviceClass = MeshtasticDeviceClass.MESSAGES
    ) -> str:
        return f"{config_entry_id}_{device_class}_{gateway_node}_dm"

    def __init__(
        self,
        config_entry_id: str,
        gateway_node: int,
        gateway_entity: GatewayEntity,
        has_logbook: bool = True,  # noqa: FBT001, FBT002
        labels: typing.Mapping[str, str] | None = None,
    ) -> None:
        super().__init__(config_entry_id, gateway_node, MeshtasticDeviceClass.MESSAGES, "dm")
        self._gateway_suggested_id = gateway_entity.suggested_object_id
        self._attr_unique_id = self.build_unique_id(config_entry_id, gateway_node)
        # ta sama droga co przy kanałach — automatyczne tłumaczenie nazwy nie działa
        # dla encji na własnym EntityComponent, więc napis dostajemy gotowy
        self._attr_name = (labels or {}).get("direct_messages", "Direct Messages")

        if has_logbook:
            self._attr_state = "logging"
        else:
            self._attr_state = "logbook_missing"

    @property
    def suggested_object_id(self) -> str | None:
        return f"{self._gateway_suggested_id} DM"

    @property
    def name(self) -> str | UndefinedType | None:
        return super().name

    def _name_internal(
        self, device_class_name: str | None, platform_translations: dict[str, str]
    ) -> str | UndefinedType | None:
        return super()._name_internal(device_class_name, platform_translations)


class MeshtasticCoordinatorEntity(CoordinatorEntity[MeshtasticDataUpdateCoordinator]):
    def __init__(self, coordinator: MeshtasticDataUpdateCoordinator) -> None:
        super().__init__(coordinator)

    @callback
    def _handle_coordinator_update(self) -> None:
        self._async_update_attrs()
        super()._handle_coordinator_update()

    def update(self) -> None:
        self._async_update_attrs()
        self.async_write_ha_state()

    @abstractmethod
    def _async_update_attrs(self) -> None:
        pass

    @property
    def name(self) -> str | UndefinedType | None:
        return super().name

    def _name_internal(
        self, device_class_name: str | None, platform_translations: dict[str, str]
    ) -> str | UndefinedType | None:
        return super()._name_internal(device_class_name, platform_translations)


class MeshtasticNodeEntity(MeshtasticCoordinatorEntity, ABC):
    def __init__(
        self,
        coordinator: MeshtasticDataUpdateCoordinator,
        gateway: typing.Mapping[str, typing.Any],
        node_id: int,
        platform: str,
        entity_description: EntityDescription,
    ) -> None:
        super().__init__(coordinator)
        self._node_id = node_id
        self.entity_description = entity_description

        gateway_short_name = gateway.get("user", {}).get("shortName", "")
        gateway_long_name = gateway.get("user", {}).get("longName", "")
        gateway_short_prefix = _gateway_short_prefix(gateway_short_name, gateway_long_name)
        self._gateway_prefix = f"{gateway_short_prefix}_" if gateway_short_prefix else ""

        node_data = coordinator.data.get(node_id) if coordinator.data else None
        self._identity_key = node_identity_key(node_id, node_data)

        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, self._identity_key)},
        )
        self._attr_unique_id = (
            f"{coordinator.config_entry.entry_id}_{platform}_{self._identity_key}_{self.entity_description.key}"
        )
        self._attr_has_entity_name = True

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        # CoordinatorEntity nie wypełnia atrybutów przy dodaniu — robi to dopiero
        # przy następnej aktualizacji koordynatora. Encje tworzone dynamicznie
        # (np. licznik sąsiadów, powstający dokładnie w chwili przyjścia pierwszej
        # ramki NeighborInfo) byłyby do tego czasu puste. Ten sam strażnik co
        # niżej: między zbudowaniem encji a jej dodaniem węzeł może wypaść z filtra.
        if self.coordinator.data and self.node_id in self.coordinator.data:
            self._async_update_attrs()

    @callback
    def _handle_coordinator_update(self) -> None:
        self._resync_node_id()
        if not self.coordinator.data or self.node_id not in self.coordinator.data:
            # Węzeł faktycznie zniknął z coordinator.data (usunięty z filtra,
            # nie tylko zmigrowany na nowy numer — to już próbował załatwić
            # _resync_node_id() powyżej). `available` już to poprawnie
            # odzwierciedla, ale każda implementacja _async_update_attrs()
            # czyta coordinator.data[node_id] wprost, więc jej wywołanie tutaj
            # skończyłoby się KeyError zamiast po prostu oznaczeniem encji
            # jako niedostępnej.
            self.async_write_ha_state()
            return
        super()._handle_coordinator_update()

    def _resync_node_id(self) -> None:
        """
        Follow this node to its current node number if it changed.

        unique_id/device identifiers are based on the stable identity key
        computed in __init__, but coordinator.data (and therefore
        availability/state lookups) is keyed by the node's live number,
        which can change after a Meshtastic node-number collision. If our
        cached number is no longer present, first try the coordinator's
        direct old-number -> new-number lineage — this still works even
        if our own cached identity_key has gone stale (e.g. it was
        captured as a raw-number fallback before the node ever exchanged
        its PKI public key, and later migrations were matched by the
        coordinator using that newer, better identity instead). Fall back
        to an identity_key lookup for any case the lineage doesn't cover.
        """
        if self.coordinator.data and self._node_id in self.coordinator.data:
            return

        resolved = self.coordinator.resolve_migrated_node_id(self._node_id)
        if resolved != self._node_id and resolved in self.coordinator.data:
            self._node_id = resolved
            return

        resolved = self.coordinator.resolve_node_id(self._identity_key)
        if resolved is not None and resolved != self._node_id:
            self._node_id = resolved

    @property
    def suggested_object_id(self) -> str | None:
        return f"{self._gateway_prefix}{self.node_id}_{self.entity_description.key}"

    @property
    def node_id(self) -> int:
        return self._node_id

    @property
    def available(self) -> bool:
        return super().available and self.node_id in self.coordinator.data

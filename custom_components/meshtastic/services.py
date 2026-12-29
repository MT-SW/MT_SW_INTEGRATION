# SPDX-FileCopyrightText: 2024-2025 Pascal Brogle @broglep
#
# SPDX-License-Identifier: MIT

import asyncio
from collections import defaultdict
from collections.abc import Awaitable, Callable
from typing import Any

import voluptuous as vol
from homeassistant.core import (
    HomeAssistant,
    ServiceCall,
    ServiceResponse,
    SupportsResponse,
)
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import (
    config_validation as cv,
)
from homeassistant.helpers import (
    device_registry as dr,
)
from homeassistant.helpers import (
    entity_registry as er,
)
from homeassistant.helpers.selector import (
    SelectSelector,
    SelectSelectorConfig,
)

from .aiomeshtastic import MeshInterface
from .aiomeshtastic.interface import TelemetryType
from .api import MeshtasticApiClient
from .channel_identity import async_current_channel_index
from .const import (
    ATTR_SERVICE_BROADCAST_CHANNEL_MESSAGE_DATA_CHANNEL,
    ATTR_SERVICE_BROADCAST_CHANNEL_MESSAGE_DATA_MESSAGE,
    ATTR_SERVICE_DATA_ACK,
    ATTR_SERVICE_DATA_CHANNEL,
    ATTR_SERVICE_DATA_EMOJI,
    ATTR_SERVICE_DATA_FROM,
    ATTR_SERVICE_DATA_HOP_LIMIT,
    ATTR_SERVICE_DATA_REPLY_ID,
    ATTR_SERVICE_DATA_TO,
    ATTR_SERVICE_REQUEST_TELEMETRY_DATA_TYPE,
    ATTR_SERVICE_SEND_DIRECT_MESSAGE_DATA_MESSAGE,
    ATTR_SERVICE_SEND_TEXT_DATA_TEXT,
    ATTR_SERVICE_SET_FIXED_POSITION_DATA_ALTITUDE,
    ATTR_SERVICE_SET_FIXED_POSITION_DATA_LATITUDE,
    ATTR_SERVICE_SET_FIXED_POSITION_DATA_LONGITUDE,
    DOMAIN,
    LOGGER,
    SERVICE_BROADCAST_CHANNEL_MESSAGE,
    SERVICE_REQUEST_POSITION,
    SERVICE_REQUEST_TELEMETRY,
    SERVICE_REQUEST_TRACEROUTE,
    SERVICE_SEND_DIRECT_MESSAGE,
    SERVICE_SEND_TEXT,
    SERVICE_SET_FIXED_POSITION,
    STATE_ATTRIBUTE_CHANNEL_INDEX,
    STATE_ATTRIBUTE_CHANNEL_NODE,
)
from .data import DATA_COMPONENT, MeshtasticConfigEntry
from .message_split import CHUNK_SEND_SPACING_SECONDS, COMPOSER_MAX_BYTES, split_for_mesh

# limit skoków w firmware ma trzy bity
_HOP_LIMIT_SCHEMA = vol.All(vol.Coerce(int), vol.Range(min=0, max=7))


def _validate_hop_limit_ack(data: dict[str, Any]) -> dict[str, Any]:
    # 0 to dla radia to samo co brak limitu: przy potwierdzeniu wstawiłoby własny
    if data.get(ATTR_SERVICE_DATA_HOP_LIMIT) == 0 and data.get(ATTR_SERVICE_DATA_ACK):
        msg = "hop_limit 0 cannot be combined with an acknowledgement"
        raise vol.Invalid(msg)
    return data


SERVICE_SEND_TEXT_SCHEMA = vol.All(
    vol.Schema(
    {
        vol.Required(ATTR_SERVICE_SEND_TEXT_DATA_TEXT): cv.string,
        vol.Optional(ATTR_SERVICE_DATA_TO): cv.string,
        vol.Optional(ATTR_SERVICE_DATA_FROM): cv.string,
        vol.Optional(ATTR_SERVICE_DATA_CHANNEL): cv.string,
        vol.Required(ATTR_SERVICE_DATA_ACK, default=False): cv.boolean,
        vol.Optional(ATTR_SERVICE_DATA_REPLY_ID): cv.positive_int,
        vol.Optional(ATTR_SERVICE_DATA_EMOJI): cv.positive_int,
        vol.Optional(ATTR_SERVICE_DATA_HOP_LIMIT): _HOP_LIMIT_SCHEMA,
    }
    ),
    _validate_hop_limit_ack,
)

SERVICE_SEND_DIRECT_MESSAGE_SCHEMA = vol.All(
    vol.Schema(
    {
        vol.Required(ATTR_SERVICE_DATA_TO): cv.string,
        vol.Required(ATTR_SERVICE_SEND_DIRECT_MESSAGE_DATA_MESSAGE): cv.string,
        vol.Required(ATTR_SERVICE_DATA_ACK, default=True): cv.boolean,
        vol.Optional(ATTR_SERVICE_DATA_REPLY_ID): cv.positive_int,
        vol.Optional(ATTR_SERVICE_DATA_EMOJI): cv.positive_int,
        vol.Optional(ATTR_SERVICE_DATA_HOP_LIMIT): _HOP_LIMIT_SCHEMA,
    }
    ),
    _validate_hop_limit_ack,
)

SERVICE_BROADCAST_CHANNEL_MESSAGE_SCHEMA = vol.All(
    vol.Schema(
    {
        vol.Required(ATTR_SERVICE_BROADCAST_CHANNEL_MESSAGE_DATA_CHANNEL): cv.string,
        vol.Required(ATTR_SERVICE_BROADCAST_CHANNEL_MESSAGE_DATA_MESSAGE): cv.string,
        vol.Required(ATTR_SERVICE_DATA_ACK, default=True): cv.boolean,
        vol.Optional(ATTR_SERVICE_DATA_REPLY_ID): cv.positive_int,
        vol.Optional(ATTR_SERVICE_DATA_EMOJI): cv.positive_int,
        vol.Optional(ATTR_SERVICE_DATA_HOP_LIMIT): _HOP_LIMIT_SCHEMA,
    }
    ),
    _validate_hop_limit_ack,
)

SERVICE_BASE_REQUEST_SCHEMA = vol.Schema(
    {
        vol.Optional(ATTR_SERVICE_DATA_FROM): cv.string,
        vol.Required(ATTR_SERVICE_DATA_TO): cv.string,
    }
)

SERVICE_REQUEST_TELEMETRY_SCHEMA = SERVICE_BASE_REQUEST_SCHEMA.extend(
    {
        vol.Required(ATTR_SERVICE_REQUEST_TELEMETRY_DATA_TYPE): SelectSelector(
            SelectSelectorConfig(options=[str(v) for v in TelemetryType], translation_key="telemetry_type_selector")
        ),
    }
)

SERVICE_REQUEST_POSITION_SCHEMA = SERVICE_BASE_REQUEST_SCHEMA.extend({})
SERVICE_REQUEST_TRACEROUTE_SCHEMA = SERVICE_BASE_REQUEST_SCHEMA.extend({})

SERVICE_SET_FIXED_POSITION_SCHEMA = vol.Schema(
    {
        vol.Optional(ATTR_SERVICE_DATA_FROM): cv.string,
        vol.Required(ATTR_SERVICE_SET_FIXED_POSITION_DATA_LATITUDE): vol.All(
            vol.Coerce(float), vol.Range(min=-90, max=90)
        ),
        vol.Required(ATTR_SERVICE_SET_FIXED_POSITION_DATA_LONGITUDE): vol.All(
            vol.Coerce(float), vol.Range(min=-180, max=180)
        ),
        vol.Optional(ATTR_SERVICE_SET_FIXED_POSITION_DATA_ALTITUDE, default=0): vol.Coerce(float),
    }
)

def _node_num_of(device: dr.DeviceEntry, client: MeshtasticApiClient) -> int:
    """
    Numer węzła z identyfikatorów urządzenia. Obok numerów są tam też klucze tożsamości (``pk_…``),
    a po zmianie numeru kilka numerów — bierzemy ten, który radio teraz zna.
    """
    nums = [int(i) for d, i in device.identifiers if d == DOMAIN and i.isdigit()]
    if not nums:
        msg = f"Device {device.id} is not a mesh node"
        raise ServiceValidationError(msg)
    known = client.interface.nodes()
    return next((num for num in nums if num in known), max(nums))


async def _send_text(client: MeshtasticApiClient, text: str, **kwargs: Any) -> None:
    """Wyślij tekst z usługi: długi dzielimy jak w panelu, a niepowodzenie zgłaszamy wywołującemu."""
    if len(text.encode("utf-8")) > COMPOSER_MAX_BYTES:
        msg = f"Message is longer than {COMPOSER_MAX_BYTES} bytes"
        raise ServiceValidationError(msg)
    for index, chunk in enumerate(split_for_mesh(text)):
        if index:
            await asyncio.sleep(CHUNK_SEND_SPACING_SECONDS)
        try:
            sent = await client.send_text(chunk, **kwargs)
        except Exception as err:
            LOGGER.warning("Sending a message from a service call failed", exc_info=True)
            msg = "The message could not be sent"
            raise HomeAssistantError(msg) from err
        if not sent:
            msg = "The radio did not confirm the message in time"
            raise HomeAssistantError(msg)


_SERVICE_CANT_HANDLE_RESPONSE = object()
_service_handlers: dict[str, dict[str, Callable[[ServiceCall], Awaitable[ServiceResponse]]]] = defaultdict(dict)
# numery węzłów wczytanych bramek (entry_id -> numer)
_gateway_nums: dict[str, int] = {}

SUPPORTED_SERVICES = {
    SERVICE_SEND_TEXT: SupportsResponse.OPTIONAL,
    SERVICE_SEND_DIRECT_MESSAGE: SupportsResponse.NONE,
    SERVICE_BROADCAST_CHANNEL_MESSAGE: SupportsResponse.NONE,
    SERVICE_REQUEST_TELEMETRY: SupportsResponse.OPTIONAL,
    SERVICE_REQUEST_POSITION: SupportsResponse.OPTIONAL,
    SERVICE_REQUEST_TRACEROUTE: SupportsResponse.OPTIONAL,
    SERVICE_SET_FIXED_POSITION: SupportsResponse.NONE,
}

SERVICE_TO_SCHEMA = {
    SERVICE_SEND_TEXT: SERVICE_SEND_TEXT_SCHEMA,
    SERVICE_SEND_DIRECT_MESSAGE: SERVICE_SEND_DIRECT_MESSAGE_SCHEMA,
    SERVICE_BROADCAST_CHANNEL_MESSAGE: SERVICE_BROADCAST_CHANNEL_MESSAGE_SCHEMA,
    SERVICE_REQUEST_TELEMETRY: SERVICE_REQUEST_TELEMETRY_SCHEMA,
    SERVICE_REQUEST_POSITION: SERVICE_REQUEST_POSITION_SCHEMA,
    SERVICE_REQUEST_TRACEROUTE: SERVICE_REQUEST_TRACEROUTE_SCHEMA,
    SERVICE_SET_FIXED_POSITION: SERVICE_SET_FIXED_POSITION_SCHEMA,
}


async def async_setup_services(hass: HomeAssistant) -> None:
    # handler that forwards service call to appropriate handler from config entry
    async def handle_service_call(call: ServiceCall) -> ServiceResponse:
        for handler in [handlers.get(call.service, None) for handlers in _service_handlers.values()]:
            res = await handler(call)
            if res != _SERVICE_CANT_HANDLE_RESPONSE:
                return res

        msg = "No gateway could handle the request"
        raise ServiceValidationError(msg)

    services = hass.services.async_services_for_domain(DOMAIN)

    for service, supports_response in SUPPORTED_SERVICES.items():
        if service not in services:
            hass.services.async_register(
                DOMAIN,
                service,
                handle_service_call,
                schema=SERVICE_TO_SCHEMA[service],
                supports_response=supports_response,
            )


async def async_remove_services(hass: HomeAssistant) -> None:
    active_services = hass.services.async_services_for_domain(DOMAIN)
    for service in SUPPORTED_SERVICES:
        if service in active_services:
            hass.services.async_remove(DOMAIN, service)


async def async_register_gateway(hass: HomeAssistant, entry: MeshtasticConfigEntry) -> None:
    # ensure services are registered (when unloading last entry and setup new one, async_setup will not be called
    await async_setup_services(hass)

    client = entry.runtime_data.client
    _gateway_nums[entry.entry_id] = (await client.async_get_own_node())["num"]

    # register gateway specific handlers for service
    await _setup_service_send_text_handler(hass, entry, client)
    await _setup_service_send_direct_message_handler(hass, entry, client)
    await _setup_service_broadcast_channel_message_handler(hass, entry, client)
    await _setup_service_request_telemetry_handler(hass, entry, client)
    await _setup_service_request_position_handler(hass, entry, client)
    await _setup_service_request_traceroute_handler(hass, entry, client)
    await _setup_service_set_fixed_position_handler(hass, entry, client)


async def async_unregister_gateway(hass: HomeAssistant, entry: MeshtasticConfigEntry) -> None:
    if entry.entry_id in _service_handlers:
        del _service_handlers[entry.entry_id]
    _gateway_nums.pop(entry.entry_id, None)

    if not _service_handlers:
        await async_remove_services(hass)


def _is_sender(
    hass: HomeAssistant, gateway_node: Any, client: MeshtasticApiClient, from_id: str
) -> bool:
    """Czy pole „od” wskazuje tę bramkę: numer, identyfikator !…, urządzenie albo jego encja."""
    if not from_id:
        return True
    if from_id.startswith("!"):
        return (gateway_node.get("user") or {}).get("id") == from_id
    if from_id.isnumeric():
        return int(from_id) == gateway_node["num"]
    device_registry = dr.async_get(hass)
    entity = None if from_id.isalnum() else er.async_get(hass).async_get(from_id)
    device_id = entity.device_id if entity is not None else from_id
    device = device_registry.async_get(device_id) if device_id else None
    if device is not None:
        return _node_num_of(device, client) == gateway_node["num"]
    if from_id.isalnum():
        msg = f"No device found with id {from_id}"
        raise ServiceValidationError(msg)
    # tekst, który nie wskazuje bramki: przy jednej nie ma pomyłki, przy kilku lepiej odmówić
    return len(_gateway_nums) <= 1


def _belongs_to_other_gateway(
    hass: HomeAssistant, gateway_node: Any, client: MeshtasticApiClient, call: ServiceCall
) -> bool:
    """Bez pola „od” bramkę wskazuje encja kanału, a gdy jej nie ma — urządzenie adresata."""
    channel = str(call.data.get(ATTR_SERVICE_DATA_CHANNEL, ""))
    if channel and not channel.isnumeric():
        entity = er.async_get(hass).async_get(channel)
        if entity is None or entity.config_entry_id not in _gateway_nums:
            return False
        owner = hass.config_entries.async_get_entry(entity.config_entry_id)
        return owner.runtime_data.client is not client

    to = str(call.data.get(ATTR_SERVICE_DATA_TO, ""))
    if to.isnumeric() or not to.isalnum():
        return False
    device_registry = dr.async_get(hass)
    device = device_registry.async_get(to)
    if device is None or not device.via_device_id:
        return False
    via = device_registry.async_get(device.via_device_id)
    if via is None:
        return False
    via_num = _node_num_of(via, client)
    return via_num != gateway_node["num"] and via_num in _gateway_nums.values()


async def _build_default_handler(  # noqa: PLR0915
    hass: HomeAssistant,
    client: MeshtasticApiClient,
    implementation: Callable[[ServiceCall, int, int | None], Awaitable[ServiceResponse]],
) -> Callable[[ServiceCall], Awaitable[ServiceResponse | object]]:
    device_registry = dr.async_get(hass)
    entity_registry = er.async_get(hass)
    gateway_node = await client.async_get_own_node()

    def _convert_device_id_to_node_id(device_id: str) -> int:
        device = device_registry.async_get(device_id)
        if device is None:
            msg = f"No device found with id {device_id}"
            raise ServiceValidationError(msg)

        return _node_num_of(device, client)

    async def _convert_entity_to_channel_index(entity_id: str) -> int:
        entity = entity_registry.async_get(entity_id)
        if entity is None:
            msg = f"No entity found with id {entity_id}"
            raise ServiceValidationError(msg)

        channel_entity = hass.data[DATA_COMPONENT].get_entity(entity.entity_id)
        if channel_entity is None:
            msg = f"No entity found with id {entity.entity_id}"
            raise ServiceValidationError(msg)

        index = channel_entity.extra_state_attributes[STATE_ATTRIBUTE_CHANNEL_INDEX]
        owner = hass.config_entries.async_get_entry(entity.config_entry_id) if entity.config_entry_id else None
        if owner is None or getattr(owner, "runtime_data", None) is None or owner.runtime_data.client is not client:
            return index
        return await async_current_channel_index(client, index, getattr(channel_entity, "channel_identity", None))

    async def handle_service_call(call: ServiceCall) -> ServiceResponse | object:  # noqa: PLR0912
        if from_id := call.data.get(ATTR_SERVICE_DATA_FROM):
            if not _is_sender(hass, gateway_node, client, from_id):
                return _SERVICE_CANT_HANDLE_RESPONSE
        elif _belongs_to_other_gateway(hass, gateway_node, client, call):
            return _SERVICE_CANT_HANDLE_RESPONSE
        try:
            if ATTR_SERVICE_DATA_TO in call.data:
                to = call.data[ATTR_SERVICE_DATA_TO]
                if to.startswith("!"):
                    pass
                elif to.isnumeric():
                    to = int(to)
                elif to.isalnum():
                    to = int(_convert_device_id_to_node_id(to))
            else:
                to = MeshInterface.BROADCAST_ADDR

            if ATTR_SERVICE_DATA_CHANNEL in call.data:
                channel = call.data[ATTR_SERVICE_DATA_CHANNEL]
                if isinstance(channel, int):
                    channel_index = channel
                elif channel.isnumeric():
                    channel_index = int(channel)
                else:
                    channel_index = await _convert_entity_to_channel_index(channel)
            else:
                channel_index = None

            response = await implementation(call, to, channel_index)

            if not call.return_response:
                return None

            service_response = {"sent": {"from": gateway_node["num"], "to": to}}
            if response:
                service_response["data"] = response
            return service_response  # noqa: TRY300
        except HomeAssistantError:
            raise
        except Exception as e:
            LOGGER.warning("Error handling service call", exc_info=True)
            msg = "Unhandled exception while handling service call"
            raise ServiceValidationError(msg) from e

    return handle_service_call


async def _setup_service_send_direct_message_handler(
    hass: HomeAssistant, entry: MeshtasticConfigEntry, client: MeshtasticApiClient
) -> None:
    device_registry = dr.async_get(hass)
    gateway_node = await client.async_get_own_node()

    async def handle_service_call(call: ServiceCall) -> ServiceResponse | object:
        device_id = call.data[ATTR_SERVICE_DATA_TO]
        device_entry = device_registry.async_get(device_id)
        if device_entry is None:
            msg = f"No device found with id {device_id}"
            raise ServiceValidationError(msg)

        to_node_id = _node_num_of(device_entry, client)
        if device_entry.via_device_id:
            gateway_device_entry = device_registry.async_get(device_entry.via_device_id)
            gateway_node_id = _node_num_of(gateway_device_entry, client)
            if gateway_node_id != gateway_node["num"]:
                return _SERVICE_CANT_HANDLE_RESPONSE
        # dopiero teraz: radio wcześniejszej bramki może być adresatem z innej bramki
        if to_node_id == gateway_node["num"]:
            if len(_gateway_nums) > 1:
                return _SERVICE_CANT_HANDLE_RESPONSE  # wyśle to druga bramka
            msg = "Can't send direct message to oneself"
            raise ServiceValidationError(msg)

        text = call.data[ATTR_SERVICE_SEND_DIRECT_MESSAGE_DATA_MESSAGE]
        await _send_text(
            client,
            text,
            destination_id=to_node_id,
            want_ack=call.data[ATTR_SERVICE_DATA_ACK],
            reply_id=call.data.get(ATTR_SERVICE_DATA_REPLY_ID, None),
            emoji=call.data.get(ATTR_SERVICE_DATA_EMOJI, None),
            hop_limit=call.data.get(ATTR_SERVICE_DATA_HOP_LIMIT),
        )
        return None

    _service_handlers[entry.entry_id][SERVICE_SEND_DIRECT_MESSAGE] = handle_service_call


async def _setup_service_broadcast_channel_message_handler(
    hass: HomeAssistant, entry: MeshtasticConfigEntry, client: MeshtasticApiClient
) -> None:
    entity_registry = er.async_get(hass)
    gateway_node = await client.async_get_own_node()

    async def handle_service_call(call: ServiceCall) -> ServiceResponse | object:
        channel = call.data[ATTR_SERVICE_BROADCAST_CHANNEL_MESSAGE_DATA_CHANNEL]
        entity_entry = entity_registry.async_get(channel)
        if entity_entry is None:
            msg = f"No entity found with id {channel}"
            raise ServiceValidationError(msg)

        channel_entity = hass.data[DATA_COMPONENT].get_entity(entity_entry.entity_id)
        if channel_entity is None:
            msg = f"No entity found with id {entity_entry.entity_id}"
            raise ServiceValidationError(msg)

        gateway_node_id = channel_entity.extra_state_attributes[STATE_ATTRIBUTE_CHANNEL_NODE]
        if gateway_node_id != gateway_node["num"]:
            return _SERVICE_CANT_HANDLE_RESPONSE

        text = call.data[ATTR_SERVICE_BROADCAST_CHANNEL_MESSAGE_DATA_MESSAGE]
        channel_index = await async_current_channel_index(
            client,
            channel_entity.extra_state_attributes[STATE_ATTRIBUTE_CHANNEL_INDEX],
            getattr(channel_entity, "channel_identity", None),
        )

        await _send_text(
            client,
            text,
            channel_index=channel_index,
            want_ack=call.data[ATTR_SERVICE_DATA_ACK],
            reply_id=call.data.get(ATTR_SERVICE_DATA_REPLY_ID, None),
            emoji=call.data.get(ATTR_SERVICE_DATA_EMOJI, None),
            hop_limit=call.data.get(ATTR_SERVICE_DATA_HOP_LIMIT),
        )
        return None

    _service_handlers[entry.entry_id][SERVICE_BROADCAST_CHANNEL_MESSAGE] = handle_service_call


async def _setup_service_request_telemetry_handler(
    hass: HomeAssistant, entry: MeshtasticConfigEntry, client: MeshtasticApiClient
) -> None:
    async def handler(call: ServiceCall, to: int, _: int | None) -> ServiceResponse:
        metric_type = next(t for t in TelemetryType if t.value == call.data[ATTR_SERVICE_REQUEST_TELEMETRY_DATA_TYPE])
        return await entry.runtime_data.client.request_telemetry(to, metric_type)

    _service_handlers[entry.entry_id][SERVICE_REQUEST_TELEMETRY] = await _build_default_handler(hass, client, handler)


async def _setup_service_request_position_handler(
    hass: HomeAssistant, entry: MeshtasticConfigEntry, client: MeshtasticApiClient
) -> None:
    async def handler(call: ServiceCall, to: int, channel_index: int | None) -> ServiceResponse:  # noqa: ARG001
        return await entry.runtime_data.client.request_position(to)

    _service_handlers[entry.entry_id][SERVICE_REQUEST_POSITION] = await _build_default_handler(hass, client, handler)


async def _setup_service_request_traceroute_handler(
    hass: HomeAssistant, entry: MeshtasticConfigEntry, client: MeshtasticApiClient
) -> None:
    async def handler(call: ServiceCall, to: int, channel_index: int | None) -> ServiceResponse:  # noqa: ARG001
        return await entry.runtime_data.client.request_traceroute(to)

    _service_handlers[entry.entry_id][SERVICE_REQUEST_TRACEROUTE] = await _build_default_handler(hass, client, handler)


async def _setup_service_send_text_handler(
    hass: HomeAssistant, entry: MeshtasticConfigEntry, client: MeshtasticApiClient
) -> None:
    async def handler(call: ServiceCall, to: int, channel_index: int | None) -> None:
        await _send_text(
            client,
            call.data[ATTR_SERVICE_SEND_TEXT_DATA_TEXT],
            destination_id=to,
            channel_index=channel_index,
            want_ack=call.data[ATTR_SERVICE_DATA_ACK],
            reply_id=call.data.get(ATTR_SERVICE_DATA_REPLY_ID, None),
            emoji=call.data.get(ATTR_SERVICE_DATA_EMOJI, None),
            hop_limit=call.data.get(ATTR_SERVICE_DATA_HOP_LIMIT),
        )

    _service_handlers[entry.entry_id][SERVICE_SEND_TEXT] = await _build_default_handler(hass, client, handler)


async def _setup_service_set_fixed_position_handler(
    hass: HomeAssistant, entry: MeshtasticConfigEntry, client: MeshtasticApiClient
) -> None:
    gateway_node = await client.async_get_own_node()

    async def handle_service_call(call: ServiceCall) -> ServiceResponse | object:
        from_id = call.data.get(ATTR_SERVICE_DATA_FROM)
        if from_id and not _is_sender(hass, gateway_node, client, from_id):
            return _SERVICE_CANT_HANDLE_RESPONSE

        await client.set_fixed_position(
            latitude=call.data[ATTR_SERVICE_SET_FIXED_POSITION_DATA_LATITUDE],
            longitude=call.data[ATTR_SERVICE_SET_FIXED_POSITION_DATA_LONGITUDE],
            altitude=call.data[ATTR_SERVICE_SET_FIXED_POSITION_DATA_ALTITUDE],
        )
        return None

    _service_handlers[entry.entry_id][SERVICE_SET_FIXED_POSITION] = handle_service_call
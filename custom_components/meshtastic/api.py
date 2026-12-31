# SPDX-FileCopyrightText: 2024-2025 Pascal Brogle @broglep
#
# SPDX-License-Identifier: MIT

from __future__ import annotations

import asyncio
import contextlib
import uuid
from copy import deepcopy
from datetime import timedelta
from enum import StrEnum
from typing import TYPE_CHECKING, Any, Self

import google
from google.protobuf.json_format import MessageToDict, ParseError
from google.protobuf.message import DecodeError
from homeassistant.exceptions import IntegrationError

from .aiomeshtastic import (
    MeshInterface,
)
from .aiomeshtastic import (
    MeshInterface as AioMeshInterface,
)
from .aiomeshtastic import (
    TcpConnection as AioTcpConnection,
)

# Połączenia szeregowe i Bluetooth wymagają dodatkowych bibliotek. Gdy którejś brakuje,
# nie wolno przez to blokować całej integracji (np. użytkownikom łączącym się przez TCP).
try:
    from .aiomeshtastic import BluetoothConnection as AioBluetoothConnection
except ImportError:  # pragma: no cover
    AioBluetoothConnection = None  # type: ignore[assignment,misc]

try:
    from .aiomeshtastic import SerialConnection as AioSerialConnection
except ImportError:  # pragma: no cover
    AioSerialConnection = None  # type: ignore[assignment,misc]
from .aiomeshtastic.errors import MeshRoutingError, MeshtasticError
from .aiomeshtastic.protobuf import admin_pb2, mesh_pb2, portnums_pb2
from .aiomeshtastic.redact import safe_repr, without_secrets
from .aiomeshtastic.telemetry_ext import message_to_dict
from .const import (
    CONF_CONNECTION_BLUETOOTH_ADDRESS,
    CONF_CONNECTION_BLUETOOTH_PIN,
    EVENT_MESHTASTIC_MESSAGE_ACK,
    CONF_CONNECTION_SERIAL_PORT,
    CONF_CONNECTION_TCP_HOST,
    CONF_CONNECTION_TCP_PORT,
    CONF_CONNECTION_TYPE,
    DOMAIN,
    LOGGER,
    ConnectionType,
)
from .startup_log import startup_step

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine, Mapping, MutableMapping
    from types import MappingProxyType, TracebackType

    from google.protobuf.message import Message
    from homeassistant.core import HomeAssistant

    from .aiomeshtastic.interface import MeshNode, TelemetryType
    from .aiomeshtastic.packet import Packet

_LOGGER = LOGGER.getChild(__name__.removeprefix(f"{LOGGER.name}."))


EVENT_MESHTASTIC_API_BASE = f"{DOMAIN}_api"
EVENT_MESHTASTIC_API_NODE_UPDATED = EVENT_MESHTASTIC_API_BASE + "_node_updated"
EVENT_MESHTASTIC_API_TELEMETRY = EVENT_MESHTASTIC_API_BASE + "_telemetry"
EVENT_MESHTASTIC_API_PACKET = EVENT_MESHTASTIC_API_BASE + "_packet"
EVENT_MESHTASTIC_API_TEXT_MESSAGE = EVENT_MESHTASTIC_API_BASE + "_text_message"
EVENT_MESHTASTIC_API_TEXT_MESSAGE_OUT = EVENT_MESHTASTIC_API_BASE + "_text_message_out"
EVENT_MESHTASTIC_API_POSITION = EVENT_MESHTASTIC_API_BASE + "_position"
EVENT_MESHTASTIC_API_NEIGHBOR_INFO = EVENT_MESHTASTIC_API_BASE + "_neighbor_info"

ATTR_EVENT_MESHTASTIC_API_CONFIG_ENTRY_ID = "config_entry_id"
ATTR_EVENT_MESHTASTIC_API_NODE = "node"
ATTR_EVENT_MESHTASTIC_API_DATA = "data"
ATTR_EVENT_MESHTASTIC_API_TELEMETRY_TYPE = "telemetry_type"
# obecne tylko przy odpowiedzi na prośbę o dane (radio nie wysłało ich samo z siebie)
ATTR_EVENT_MESHTASTIC_API_TELEMETRY_REPLY = "reply"
ATTR_EVENT_MESHTASTIC_API_NODE_INFO = "node_info"


class EventMeshtasticApiTelemetryType(StrEnum):
    DEVICE_METRICS = "device_metrics"
    LOCAL_STATS = "local_stats"
    LOCAL_STATS_EXTENDED = "local_stats_extended"
    ENVIRONMENT_METRICS = "environment_metrics"
    AIR_QUALITY_METRICS = "air_quality_metrics"
    POWER_METRICS = "power_metrics"
    HOST_METRICS = "host_metrics"


class MeshtasticApiClientError(IntegrationError):
    """Exception to indicate a general API error."""


class MeshtasticApiClientCommunicationError(
    MeshtasticApiClientError,
):
    """Exception to indicate a communication error."""


class MeshtasticApiClient:
    def __init__(
        self,
        data: MappingProxyType[str, Any],
        hass: HomeAssistant,
        config_entry_id: str | None,
        *,
        no_nodes: bool = False,
        replace_bluetooth_bond: bool = False,
    ) -> None:
        self._logger = LOGGER.getChild(self.__class__.__name__)
        self._connected = asyncio.Event()
        self._hass = hass
        self._config_entry_id = config_entry_id

        connection_type = data[CONF_CONNECTION_TYPE]

        if connection_type == ConnectionType.TCP.value:
            connection = AioTcpConnection(host=data[CONF_CONNECTION_TCP_HOST], port=data[CONF_CONNECTION_TCP_PORT])
        elif connection_type == ConnectionType.BLUETOOTH.value:
            if AioBluetoothConnection is None:
                msg = "Bluetooth connection is unavailable: required library (bleak) could not be imported"
                raise IntegrationError(msg)
            ble_address = data[CONF_CONNECTION_BLUETOOTH_ADDRESS]

            def ble_device() -> Any:
                from homeassistant.components import bluetooth  # noqa: PLC0415

                return bluetooth.async_ble_device_from_address(hass, ble_address, connectable=True)

            connection = AioBluetoothConnection(
                ble_address=ble_address,
                pin=data.get(CONF_CONNECTION_BLUETOOTH_PIN),
                replace_bond=replace_bluetooth_bond,
                ble_device_provider=ble_device,
            )
        elif connection_type == ConnectionType.SERIAL.value:
            if AioSerialConnection is None:
                msg = "Serial connection is unavailable: required library (pyserial-asyncio-fast) could not be imported"
                raise IntegrationError(msg)
            connection = AioSerialConnection(device=data[CONF_CONNECTION_SERIAL_PORT])
        else:
            msg = f"Unsupported connection type {connection_type}"
            raise ValueError(msg)

        # Heartbeat co minutę: radio odpowiada na niego lokalnie pakietem
        # QueueStatus, co pozwala wykryć martwe łącze (np. po restarcie radia,
        # który nie zamyka starego gniazda TCP) w ~2,5 min zamiast nigdy.
        self._interface = AioMeshInterface(
            connection=connection, no_nodes=no_nodes, heartbeat_interval=timedelta(seconds=60)
        )
        # Identyfikator tej sesji klienta — panel po jego zmianie (przeładowanie
        # wpisu = nowy klient) wie, że musi odnowić subskrypcję węzłów.
        self.session_id = uuid.uuid4().hex[:12]
        self._packet_processor: asyncio.Task | None = None
        self._background_tasks: set[asyncio.Task] = set()

        self._interface.add_packet_app_listener(
            packet_type=portnums_pb2.PortNum.NODEINFO_APP, callback=self._on_node_info, as_dict=True
        )
        self._interface.add_packet_app_listener(
            packet_type=portnums_pb2.PortNum.TEXT_MESSAGE_APP, callback=self._on_text_message, as_packet=True
        )
        self._interface.add_packet_app_listener(
            packet_type=portnums_pb2.PortNum.TELEMETRY_APP, callback=self._on_telemetry, as_packet=True
        )
        self._interface.add_packet_app_listener(
            packet_type=portnums_pb2.PortNum.POSITION_APP, callback=self._on_position, as_dict=True
        )
        self._interface.add_packet_app_listener(
            packet_type=portnums_pb2.PortNum.NEIGHBORINFO_APP, callback=self._on_neighbor_info, as_dict=True
        )
        self._interface.add_packet_app_listener(
            packet_type=portnums_pb2.PortNum.ROUTING_APP, callback=self._on_routing, as_packet=True
        )

    @property
    def is_connected(self) -> bool:
        """Czy łącze z radiem jest w tej chwili aktywne (nie trwa ponowne łączenie)."""
        return self._interface.link_up

    def add_node_change_listener(self, callback: Callable[[int | None], None]) -> Callable[[], None]:
        return self._interface.add_node_change_listener(callback)

    def add_connection_state_listener(self, callback: Callable[[str], None]) -> Callable[[], None]:
        return self._interface.add_connection_state_listener(callback)

    async def connect(self) -> None:
        try:
            with startup_step("otwarcie łącza"):
                await asyncio.wait_for(self._interface.start(), timeout=30)
        except Exception as e:
            with contextlib.suppress(Exception):
                await self._interface.stop()
            raise MeshtasticApiClientCommunicationError from e

        try:
            with startup_step("pobranie konfiguracji radia"):
                ready = await asyncio.wait_for(self._interface.connected_node_ready(), timeout=60)
            exception = None
        except Exception as e:  # noqa: BLE001
            ready = False
            exception = e

        if not ready:
            self._logger.warning(
                "Radio nie oddało konfiguracji w czasie; odebrane pakiety: %s", self._interface.config_progress()
            )
            with contextlib.suppress(Exception):
                await self._interface.stop()
            if exception:
                raise MeshtasticApiClientCommunicationError from exception
            raise MeshtasticApiClientCommunicationError

        self._packet_processor = asyncio.create_task(self._process_meshtastic_packet())

        async def send_time() -> None:
            await asyncio.sleep(1)
            try:
                await self._interface.send_time()
                await self._interface.write_timezone_if_needed()
            except Exception:  # noqa: BLE001
                self._logger.debug("Send time failed", exc_info=True)

        self._add_background_task(send_time())

    async def disconnect(self) -> None:
        # Każdy krok osobno — wcześniej brak _packet_processor (nieudane
        # połączenie) przerywał całość przed interface.stop(), zostawiając
        # otwarte gniazdo, które dalej zajmowało jedyne miejsce w radiu.
        if self._packet_processor is not None:
            self._packet_processor.cancel()
            self._packet_processor = None
        if self._background_tasks:
            with contextlib.suppress(Exception):
                await asyncio.wait([asyncio.create_task(self._cancel_task(t)) for t in list(self._background_tasks)])
        try:
            await self._interface.stop()
        except Exception as e:
            raise MeshtasticApiClientCommunicationError from e

    async def _cancel_task(self, t: asyncio.Task) -> None:
        with contextlib.suppress(asyncio.CancelledError):
            t.cancel()
            await t

    async def _node_ready(self) -> bool:
        """Poczekaj na radio, ale nie w nieskończoność."""
        try:
            return await asyncio.wait_for(self._interface.connected_node_ready(), timeout=30)
        except TimeoutError as err:
            msg = "Radio did not become ready in time"
            raise MeshtasticApiClientError(msg) from err

    async def async_get_channels(self) -> list[Mapping[str, Any]]:
        if not await self._node_ready():
            return []
        return [self._message_to_dict(c) for c in self._interface.connected_node_channels()]

    async def async_get_node_local_config(self) -> dict:
        if not await self._node_ready():
            return {}
        return self._message_to_dict(self._interface.connected_node_local_config())

    async def async_get_node_module_config(self) -> dict:
        if not await self._node_ready():
            return {}
        return self._message_to_dict(self._interface.connected_node_module_config())

    async def async_get_own_node(self) -> Mapping[str, Any]:
        if not await self._node_ready():
            return {}
        return self.get_own_node()

    async def async_remove_node(self, node_num: int) -> bool:
        """Ask the connected gateway to drop a stale node from its own on-device node database."""
        if not await self._node_ready():
            return False
        return await self._interface.remove_node_from_database(node_num)

    def get_own_node(self) -> Mapping[str, Any]:
        return self._interface.connected_node() or {}

    def get_gateway_position(self, persisted: Mapping[str, Any] | None = None) -> tuple[dict[str, Any] | None, str | None]:
        """Pozycja bramki (własnego węzła) i źródło, z którego pochodzi — patrz gateway_position.py."""
        return self._interface.gateway_position(persisted)

    def get_gateway_position_sources(self) -> dict[str, Any]:
        """Surowe kandydaty na pozycję bramki (do meshtastic/gateway_debug)."""
        return self._interface.gateway_position_sources()

    async def refresh_own_node(self, timeout: float = 60) -> bool:  # noqa: ASYNC109
        """Pobierz z radia ponownie wpis własnego węzła; True, gdy jego pozycja jest znana."""
        return await self._interface.refresh_own_node(timeout=timeout)

    @property
    def interface(self) -> AioMeshInterface:
        """Połączenie z radiem — dla ondemand.py, które rozmawia wprost z warstwą pakietów."""
        return self._interface

    def get_all_nodes_sync(self) -> Mapping[int, Mapping[str, Any]]:
        """Migawka pełnej lokalnej bazy węzłów bramy, bez await.

        coordinator.data zawiera wyłącznie węzły z listy filtrów, więc nie
        nadaje się do rozwiązywania nazw węzłów spoza niej (np. sąsiadów
        z ramki NeighborInfo). Tutaj mamy wszystko, co brama kiedykolwiek
        usłyszała, a _normalize_user_dict gwarantuje obecność shortName.
        """
        return self._interface.nodes()

    def get_node_info(self, node_id: int) -> MeshNode | None:
        return self._interface.find_node(node_id=node_id)

    async def async_wait_node_db(self, timeout: float) -> bool:  # noqa: ASYNC109
        """Poczekaj na listę węzłów dociąganą w tle po połączeniu."""
        try:
            return await asyncio.wait_for(self._interface.node_db_ready(), timeout=timeout)
        except TimeoutError:
            return False

    async def async_get_all_nodes(self) -> Mapping[int, Mapping[str, Any]]:
        await self._node_ready()
        return {node_id: self._transform_node_info(node_info) for node_id, node_info in self._interface.nodes().items()}

    def _transform_node_info(self, node_info: Mapping[str, Any]) -> Mapping[str, Any]:
        transformed = deepcopy(node_info)
        if "position" in transformed:
            self._modify_position(transformed["position"])

        return transformed

    async def _publish_event_text_message_out(  # noqa: PLR0913
        self,
        text: str,
        message_id: int,
        destination_id: int | str = MeshInterface.BROADCAST_ADDR,
        channel_index: int | None = None,
        *,
        reply_id: int = 0,
        emoji: int = 0,
        want_ack: bool = False,
    ) -> None:
        if destination_id in (MeshInterface.BROADCAST_NUM, MeshInterface.BROADCAST_ADDR):
            to_channel = channel_index
            to_node = None
        else:
            to_channel = None
            to_node = destination_id

        gateway_id = self.get_own_node()["num"]
        event_data = self._build_event_data(
            gateway_id,
            {
                "from": gateway_id,
                "to": {"node": to_node, "channel": to_channel},
                "gateway": gateway_id,
                "message": text,
                "reply_id": reply_id,
                "emoji": emoji,
                "want_ack": want_ack,
            },
        )

        event_data["message_id"] = message_id
        self._hass.bus.async_fire(EVENT_MESHTASTIC_API_TEXT_MESSAGE_OUT, event_data)

    async def send_text(  # noqa: PLR0913
        self,
        text: str,
        destination_id: int | str = MeshInterface.BROADCAST_ADDR,
        *,
        want_ack: bool = False,
        channel_index: int | None = None,
        reply_id: int | None = None,
        emoji: int | None = None,
        wait_ack: bool = True,
    ) -> bool:
        async def _on_message_sent(packet: Packet) -> None:
            # publish event so that outgoing messages are recorded to logbook
            await self._publish_event_text_message_out(
                text,
                packet.mesh_packet.id,
                # adresat i kanał z wysłanego pakietu, nie z argumentów wywołania
                destination_id=packet.mesh_packet.to,
                channel_index=packet.mesh_packet.channel,
                reply_id=reply_id or 0,
                emoji=emoji or 0,
                want_ack=want_ack,
            )

        try:
            await asyncio.wait_for(
                self._interface.send_text_message(
                    text,
                    destination=destination_id,
                    want_ack=want_ack,
                    channel_index=channel_index,
                    reply_id=reply_id,
                    emoji=emoji,
                    on_message_sent=_on_message_sent,
                    wait_ack=wait_ack,
                ),
                timeout=30,
            )
        except TimeoutError:
            return False
        except Exception as e:
            raise MeshtasticApiClientError from e
        else:
            return True

    @property
    def metadata(self) -> Mapping[str, Any]:
        metadata = self._interface.connected_node_metadata()
        return MessageToDict(metadata) if metadata is not None else {}

    async def __aenter__(self) -> Self:
        await self.connect()
        return self

    async def __aexit__(
        self, exc_type: type[BaseException] | None, exc: BaseException | None, tb: TracebackType | None
    ) -> None:
        await self.disconnect()

    def _build_event_data(self, node_id: int, data: Mapping[str, Any]) -> MutableMapping[str, Any]:
        return {
            ATTR_EVENT_MESHTASTIC_API_CONFIG_ENTRY_ID: self._config_entry_id,
            ATTR_EVENT_MESHTASTIC_API_NODE: node_id,
            ATTR_EVENT_MESHTASTIC_API_DATA: data,
        }

    async def _on_node_info(self, node: MeshNode, info: dict[str, Any]) -> None:
        event_data = self._build_event_data(node.id, info)
        position = event_data.get(ATTR_EVENT_MESHTASTIC_API_DATA, {}).get("position", {})
        if position:
            self._modify_position(position)

        self._hass.bus.async_fire(EVENT_MESHTASTIC_API_NODE_UPDATED, event_data)

    async def _on_neighbor_info(self, node: MeshNode, neighbor_info: dict[str, Any]) -> None:
        # własne zdarzenie zamiast drogi przez NodeInfo: _notify_node_update()
        # pakuje wpis węzła z powrotem w protobuf NodeInfo, który nie ma pola
        # neighbor_info, a ParseDict(..., ignore_unknown_fields=True) po cichu
        # je wyrzuca — dane nigdy nie docierały do koordynatora
        event_data = self._build_event_data(node.id, neighbor_info)
        self._hass.bus.async_fire(EVENT_MESHTASTIC_API_NEIGHBOR_INFO, event_data)

    async def _on_routing(self, node: MeshNode, packet: Packet) -> None:
        routing = packet.app_payload
        if routing is None or not routing.HasField("error_reason"):
            return

        gateway_node_id = self.get_own_node()["num"]
        from_node_id = packet.from_id or 0
        to_node_id = packet.to_id or 0
        mesh_packet = packet.mesh_packet
        error = routing.error_reason

        # Potwierdzenie od własnej bramy to niejawny ACK: radio usłyszało, jak
        # ktoś powtórzył naszą wiadomość (dotyczy kanałów i wiadomości
        # prywatnych). Firmware adresuje je do nas samych, a nie na broadcast,
        # więc nie wolno ich odrzucać po adresie. ACK od innego węzła to
        # potwierdzenie od adresata.
        if error != mesh_pb2.Routing.Error.NONE:
            ack_type = "NAK"
        elif from_node_id == gateway_node_id:
            ack_type = "SENT"
        else:
            ack_type = "ACK"

        event_data = {
            "message_id": mesh_packet.id if mesh_packet else 0,
            "request_id": packet.data.request_id if packet.data else 0,
            "from_node": from_node_id,
            "to_node": to_node_id,
            "ack_type": ack_type,
        }
        if mesh_packet:
            # relay_node to ostatni bajt numeru węzła, który powtórzył pakiet;
            # SNR i RSSI dotyczą ostatniego odcinka (tego, który usłyszała brama)
            if mesh_packet.relay_node:
                event_data["relay_node"] = mesh_packet.relay_node
            if mesh_packet.HasField("rx_rssi"):
                event_data["rx_rssi"] = mesh_packet.rx_rssi
                event_data["rx_snr"] = mesh_packet.rx_snr
            if mesh_packet.hop_start > 0:
                event_data["hops_away"] = mesh_packet.hop_start - mesh_packet.hop_limit
            # Firmware 2.8+: dowód w ACK sprawdzony kluczem adresata. INVALID = ktoś podrobił potwierdzenie.
            proof = mesh_packet.ack_proof_status
            if proof == mesh_pb2.MeshPacket.AckProofStatus.ACK_PROOF_INVALID:
                event_data["ack_proof"] = "INVALID"
            elif proof == mesh_pb2.MeshPacket.AckProofStatus.ACK_PROOF_VALID:
                event_data["ack_proof"] = "VALID"
        if error != mesh_pb2.Routing.Error.NONE:
            event_data["error"] = mesh_pb2.Routing.Error.Name(error)

        self._hass.bus.async_fire(EVENT_MESHTASTIC_MESSAGE_ACK, event_data)

    async def _on_text_message(self, node: MeshNode, packet: Packet) -> None:
        if packet.to_id == MeshInterface.BROADCAST_NUM:
            to_channel = packet.channel_index
            to_node = None
        else:
            to_channel = None
            to_node = packet.to_id

        event_data = self._build_event_data(
            node.id,
            {
                "from": packet.from_id,
                "to": {"node": to_node, "channel": to_channel},
                "gateway": self.get_own_node()["num"],
                "message": packet.app_payload,
                "reply_id": packet.data.reply_id if packet.data else 0,
                "emoji": packet.data.emoji if packet.data else 0,
            },
        )

        event_data["message_id"] = packet.mesh_packet.id
        event_data["rx_time"] = packet.rx_time
        if packet.mesh_packet and packet.mesh_packet.hop_start > 0:
            event_data["hops_away"] = packet.mesh_packet.hop_start - packet.mesh_packet.hop_limit
        if packet.mesh_packet:
            event_data["rx_snr"] = packet.mesh_packet.rx_snr
            event_data["rx_rssi"] = packet.mesh_packet.rx_rssi
            event_data["via_mqtt"] = bool(packet.mesh_packet.via_mqtt)
            event_data["xeddsa_signed"] = packet.mesh_packet.xeddsa_signed
            event_data["relay_node"] = packet.mesh_packet.relay_node
            # odpowiedź prywatna tylko kluczem kanału: panel pokazuje czerwoną kłódkę
            event_data["pki"] = bool(packet.mesh_packet.pki_encrypted)
        event_data[ATTR_EVENT_MESHTASTIC_API_NODE_INFO] = {"name": node.long_name}
        self._hass.bus.async_fire(EVENT_MESHTASTIC_API_TEXT_MESSAGE, event_data)

    async def _on_telemetry(self, node: MeshNode, packet: Packet) -> None:
        telemetry = message_to_dict(packet.app_payload)
        reply = bool(packet.data.request_id)

        def fire(event_data: MutableMapping[str, Any]) -> None:
            if reply:
                event_data[ATTR_EVENT_MESHTASTIC_API_TELEMETRY_REPLY] = True
            self._hass.bus.async_fire(EVENT_MESHTASTIC_API_TELEMETRY, event_data)

        device_metrics = telemetry.get("deviceMetrics")
        local_stats = telemetry.get("localStats")
        local_stats_extended = telemetry.get("localStatsExtended")
        environment_metrics = telemetry.get("environmentMetrics")
        power_metrics = telemetry.get("powerMetrics")
        air_quality_metrics = telemetry.get("airQualityMetrics")
        host_metrics = telemetry.get("hostMetrics")

        node_info = {"name": node.long_name}
        if device_metrics:
            event_data = self._build_event_data(node.id, device_metrics)
            event_data[ATTR_EVENT_MESHTASTIC_API_NODE_INFO] = node_info
            event_data[ATTR_EVENT_MESHTASTIC_API_TELEMETRY_TYPE] = EventMeshtasticApiTelemetryType.DEVICE_METRICS
            fire(event_data)

        if local_stats:
            event_data = self._build_event_data(node.id, local_stats)
            event_data[ATTR_EVENT_MESHTASTIC_API_NODE_INFO] = node_info
            event_data[ATTR_EVENT_MESHTASTIC_API_TELEMETRY_TYPE] = EventMeshtasticApiTelemetryType.LOCAL_STATS
            fire(event_data)

        if local_stats_extended:
            event_data = self._build_event_data(node.id, local_stats_extended)
            event_data[ATTR_EVENT_MESHTASTIC_API_NODE_INFO] = node_info
            event_data[ATTR_EVENT_MESHTASTIC_API_TELEMETRY_TYPE] = EventMeshtasticApiTelemetryType.LOCAL_STATS_EXTENDED
            fire(event_data)

        if environment_metrics is not None:
            event_data = self._build_event_data(node.id, environment_metrics)
            event_data[ATTR_EVENT_MESHTASTIC_API_NODE_INFO] = node_info
            event_data[ATTR_EVENT_MESHTASTIC_API_TELEMETRY_TYPE] = EventMeshtasticApiTelemetryType.ENVIRONMENT_METRICS
            fire(event_data)

        if air_quality_metrics:
            event_data = self._build_event_data(node.id, air_quality_metrics)
            event_data[ATTR_EVENT_MESHTASTIC_API_NODE_INFO] = node_info
            event_data[ATTR_EVENT_MESHTASTIC_API_TELEMETRY_TYPE] = EventMeshtasticApiTelemetryType.AIR_QUALITY_METRICS
            fire(event_data)

        if power_metrics:
            event_data = self._build_event_data(node.id, power_metrics)
            event_data[ATTR_EVENT_MESHTASTIC_API_NODE_INFO] = node_info
            event_data[ATTR_EVENT_MESHTASTIC_API_TELEMETRY_TYPE] = EventMeshtasticApiTelemetryType.POWER_METRICS
            fire(event_data)

        if host_metrics:
            event_data = self._build_event_data(node.id, host_metrics)
            event_data[ATTR_EVENT_MESHTASTIC_API_NODE_INFO] = node_info
            event_data[ATTR_EVENT_MESHTASTIC_API_TELEMETRY_TYPE] = EventMeshtasticApiTelemetryType.HOST_METRICS
            fire(event_data)

    async def _on_position(self, node: MeshNode, position: dict[str, Any]) -> None:
        self._modify_position(position)

        event_data = self._build_event_data(node.id, position)
        node_info = {"name": node.long_name}
        event_data[ATTR_EVENT_MESHTASTIC_API_NODE_INFO] = node_info
        self._hass.bus.async_fire(EVENT_MESHTASTIC_API_POSITION, event_data)

    def _modify_position(self, position: dict[str, Any]) -> None:
        if "latitudeI" in position:
            position["latitude"] = float(position["latitudeI"] * 10**-7)
        if "longitudeI" in position:
            position["longitude"] = float(position["longitudeI"] * 10**-7)

    async def _process_meshtastic_packet(self) -> None:
        async for packet in self._interface.packet_stream():
            try:
                packet_clone = google.protobuf.json_format.MessageToDict(without_secrets(packet))
                node_id = packet_clone["from"]
                self._hass.bus.async_fire(EVENT_MESHTASTIC_API_PACKET, self._build_event_data(node_id, packet_clone))
            except Exception:  # noqa: BLE001
                self._logger.warning("Failed to process packet %s", safe_repr(packet), exc_info=True)

    def _add_background_task(self, coro: Coroutine[Any, Any, None], name: str | None = None) -> asyncio.Task:
        task = asyncio.create_task(coro, name=name)
        self._background_tasks.add(task)
        task.add_done_callback(self._background_tasks.discard)
        return task

    def _message_to_dict(self, message: Message) -> Mapping[str, Any]:
        try:
            return MessageToDict(message, always_print_fields_with_no_presence=True)
        except TypeError:
            # older protobuf version
            return MessageToDict(message, including_default_value_fields=True)

    async def request_telemetry(self, node: int, telemetry_type: TelemetryType) -> Mapping[str, Any]:
        try:
            response = await self._interface.request_telemetry(node, telemetry_type=telemetry_type)
            return self._message_to_dict(response)
        except MeshRoutingError as e:
            msg = f"No response for {telemetry_type}"
            raise MeshtasticApiClientError(msg) from e
        except MeshtasticError as e:
            raise MeshtasticApiClientError(str(e)) from e

    async def reboot(self, node: int, seconds: int = 5) -> None:
        try:
            await self._interface.reboot(seconds=seconds, node=node)
        except MeshtasticError as e:
            raise MeshtasticApiClientError(str(e)) from e

    async def async_set_config(
        self, section: str, values: Mapping[str, Any], *, is_module: bool | None = None
    ) -> None:
        try:
            await self._interface.write_config_section(section, values, is_module=is_module)
        except MeshtasticError as e:
            raise MeshtasticApiClientError(str(e)) from e

    async def set_node_favorite(self, node_num: int, favorite: bool) -> None:
        try:
            await self._interface.set_node_favorite(node_num, favorite)
        except MeshtasticError as e:
            raise MeshtasticApiClientError(str(e)) from e

    async def async_set_owner(
        self,
        long_name: str,
        short_name: str,
        *,
        is_licensed: bool = False,
        is_unmessagable: bool | None = None,
    ) -> None:
        try:
            await self._interface.set_owner(
                long_name, short_name, is_licensed=is_licensed, is_unmessagable=is_unmessagable
            )
        except MeshtasticError as e:
            raise MeshtasticApiClientError(str(e)) from e

    async def async_set_channel(self, channel: Mapping[str, Any]) -> None:
        try:
            await self._interface.set_channel(channel)
        except MeshtasticError as e:
            raise MeshtasticApiClientError(str(e)) from e

    async def async_reorder_channels(self, order: list[int]) -> None:
        try:
            await self._interface.reorder_channels(order)
        except MeshtasticError as e:
            raise MeshtasticApiClientError(str(e)) from e

    async def async_device_action(self, action: str) -> None:
        try:
            await self._interface.device_action(action)
        except MeshtasticError as e:
            raise MeshtasticApiClientError(str(e)) from e

    async def set_node_ignored(self, node_num: int, ignored: bool) -> None:
        try:
            await self._interface.set_node_ignored(node_num, ignored)
        except MeshtasticError as e:
            raise MeshtasticApiClientError(str(e)) from e

    async def request_neighbor_info(self, node: int) -> Mapping[str, Any]:
        try:
            response = await self._interface.request_neighbor_info(node)
            return self._message_to_dict(response)
        except MeshtasticError as e:
            raise MeshtasticApiClientError(str(e)) from e

    async def request_pax(self, node: int) -> Mapping[str, Any]:
        try:
            return self._message_to_dict(await self._interface.request_pax(node))
        except (MeshtasticError, DecodeError) as e:
            raise MeshtasticApiClientError(str(e)) from e

    async def request_user_info(self, node: int) -> None:
        try:
            await self._interface.request_user_info(node)
        except (MeshtasticError, ParseError) as e:
            raise MeshtasticApiClientError(str(e)) from e

    async def request_position(self, node: int) -> Mapping[str, Any]:
        try:
            response = await self._interface.request_position(node)
            return self._message_to_dict(response)
        except MeshtasticError as e:
            raise MeshtasticApiClientError(str(e)) from e

    async def set_fixed_position(self, latitude: float, longitude: float, altitude: float = 0) -> Mapping[str, Any]:
        import time

        position = mesh_pb2.Position()
        position.latitude_i = round(latitude * 10**7)
        position.longitude_i = round(longitude * 10**7)
        position.altitude = round(altitude)
        position.time = int(time.time())
        position.location_source = mesh_pb2.Position.LocSource.LOC_MANUAL
        position.altitude_source = mesh_pb2.Position.AltSource.ALT_MANUAL
        position.precision_bits = 24

        admin_message = admin_pb2.AdminMessage()
        admin_message.set_fixed_position.CopyFrom(position)

        try:
            # w transakcji edycji — inaczej przy wiszącej transakcji innego
            # klienta radio przyjmowało pozycję, ale jej nie zapisywało
            await self._interface._write_in_edit_transaction(None, admin_message)  # noqa: SLF001
        except MeshtasticError as e:
            raise MeshtasticApiClientError(str(e)) from e

        self._interface.note_fixed_position(latitude, longitude, altitude)
        return {"latitude": latitude, "longitude": longitude, "altitude": round(altitude), "time": position.time}

    async def request_traceroute(self, node: int) -> Mapping[str, Any]:
        try:
            response = await self._interface.request_traceroute(node)
            return self._message_to_dict(response)
        except MeshtasticError as e:
            raise MeshtasticApiClientError(str(e)) from e

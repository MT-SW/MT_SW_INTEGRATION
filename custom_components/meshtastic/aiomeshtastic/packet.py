# SPDX-FileCopyrightText: 2024-2025 Pascal Brogle @broglep
#
# SPDX-License-Identifier: MIT

import time
from collections.abc import Mapping
from functools import cached_property
from typing import Any, Optional, TypeVar

import google

from .const import LOGGER
from .protobuf import admin_pb2, mesh_pb2, portnums_pb2, telemetry_pb2

T = TypeVar("T", None, mesh_pb2.Routing, telemetry_pb2.Telemetry, admin_pb2.AdminMessage, str)

# 2020-01-01: nothing smaller can be a real reception time
EARLIEST_VALID_TIME = 1_577_836_800


def is_placeholder_user(node_num: int, user: Mapping[str, Any]) -> bool:
    """Whether the name is only the stand-in we give a node before it introduces itself."""
    return user.get("hwModel") == "UNSET" and user.get("longName") == f"Meshtastic {node_num & 0xFFFF:04x}"


# Znaczniki i kanał wpisu węzła: protobuf pomija je, gdy są zdjęte albo równe 0.
NODE_MARK_DEFAULTS = {
    "viaMqtt": False,
    "isFavorite": False,
    "isIgnored": False,
    "isKeyManuallyVerified": False,
    "isMuted": False,
    "channel": 0,
}


def heard_time(rx_time: float | None) -> int:
    """
    Turn a packet's rxTime into a usable "last heard" epoch time.

    A radio that does not trust its clock sends 0 or its uptime in seconds (has_rx_time is
    false), which would read as 1970. A time from the future is not credible either. In both
    cases the packet has just reached us, so use the current time.
    """
    now = int(time.time())
    if isinstance(rx_time, int | float) and EARLIEST_VALID_TIME <= rx_time <= now:
        return int(rx_time)
    return now


class Packet[T]:
    def __init__(self, packet: mesh_pb2.FromRadio | mesh_pb2.ToRadio) -> None:
        self._packet = packet
        self._logger = LOGGER.getChild(self.__class__.__name__)

    @property
    def from_id(self) -> int | None:
        return getattr(self.mesh_packet, "from") if self.mesh_packet is not None else None

    @property
    def rx_time(self) -> int | None:
        return self.mesh_packet.rx_time if self.mesh_packet is not None else None

    @property
    def rx_snr(self) -> float | None:
        return self.mesh_packet.rx_snr if self.mesh_packet is not None else None

    @property
    def to_id(self) -> int | None:
        return self.mesh_packet.to if self.mesh_packet is not None else None

    @property
    def mesh_packet(self) -> mesh_pb2.MeshPacket | None:
        return self._packet.packet if self._packet.HasField("packet") else None

    @property
    def data(self) -> mesh_pb2.Data | None:
        return self.mesh_packet.decoded if self.mesh_packet and self.mesh_packet.HasField("decoded") else None

    @property
    def port_num(self) -> Optional[portnums_pb2.PortNum]:  # noqa: UP045
        return self.data.portnum if self.data is not None else None

    @cached_property
    def app_payload(self) -> T:  # noqa: PLR0911
        data = self.data
        if data is None or data.portnum is None:
            return None

        port_num = data.portnum
        payload = data.payload

        if port_num == portnums_pb2.PortNum.ROUTING_APP:
            routing = mesh_pb2.Routing()
            routing.ParseFromString(payload)
            return routing
        if port_num == portnums_pb2.PortNum.TEXT_MESSAGE_APP:
            return payload.decode()
        if port_num == portnums_pb2.PortNum.TELEMETRY_APP:
            telemetry = telemetry_pb2.Telemetry()
            telemetry.ParseFromString(payload)
            return telemetry
        if port_num == portnums_pb2.PortNum.ADMIN_APP:
            admin_message = admin_pb2.AdminMessage()
            admin_message.ParseFromString(payload)
            return admin_message
        if port_num == portnums_pb2.PortNum.POSITION_APP:
            position_message = mesh_pb2.Position()
            position_message.ParseFromString(payload)
            return position_message
        if port_num == portnums_pb2.PortNum.NODEINFO_APP:
            node_info = mesh_pb2.NodeInfo()
            node_info.user.ParseFromString(payload)
            node_info.num = self.from_id
            return node_info
        if port_num == portnums_pb2.PortNum.TRACEROUTE_APP:
            route_discovery = mesh_pb2.RouteDiscovery()
            route_discovery.ParseFromString(payload)
            return route_discovery
        if port_num == portnums_pb2.PortNum.NEIGHBORINFO_APP:
            neighbor_info = mesh_pb2.NeighborInfo()
            neighbor_info.ParseFromString(payload)
            return neighbor_info
        self._logger.debug("Unhandled portnum %s", port_num)
        return None

    @property
    def pki_encrypted(self) -> bool:
        return self.mesh_packet.pki_encrypted if self.mesh_packet is not None else False

    @property
    def xeddsa_signed(self) -> bool:
        return self.mesh_packet.xeddsa_signed if self.mesh_packet is not None else False

    @property
    def channel_index(self) -> int | None:
        return self.mesh_packet.channel if self.mesh_packet is not None else None


class FullNodeInfoPacket(Packet[mesh_pb2.NodeInfo]):
    def __init__(self, packet: mesh_pb2.FromRadio) -> None:
        if not packet.HasField("node_info"):
            msg = "Not a node_info packet"
            raise ValueError(msg)
        super().__init__(packet)

    @property
    def port_num(self) -> Optional[portnums_pb2.PortNum]:  # noqa: UP045
        return portnums_pb2.PortNum.NODEINFO_APP

    @cached_property
    def app_payload(self) -> mesh_pb2.NodeInfo:
        return self._packet.node_info


class DatabaseNodeInfoPacket(FullNodeInfoPacket):
    def __init__(self, database: Mapping[str, Any]) -> None:
        from_radio = mesh_pb2.FromRadio()
        try:
            google.protobuf.json_format.ParseDict(database, from_radio.node_info, ignore_unknown_fields=True)
        except Exception:  # noqa: BLE001
            from_radio.node_info.num = database["num"]
            google.protobuf.json_format.ParseDict(database["user"], from_radio.node_info.user)

        super().__init__(from_radio)

# SPDX-FileCopyrightText: 2024-2025 Pascal Brogle @broglep
#
# SPDX-License-Identifier: MIT

import asyncio
import contextlib
from asyncio import StreamReader, StreamWriter
from types import TracebackType
from typing import Self

from google.protobuf import message

from custom_components.meshtastic.aiomeshtastic import MeshInterface
from custom_components.meshtastic.aiomeshtastic.connection import ClientApiConnection
from custom_components.meshtastic.aiomeshtastic.connection.streaming import StreamingClientTransport
from custom_components.meshtastic.aiomeshtastic.protobuf import mesh_pb2
from custom_components.meshtastic.const import LOGGER

from .auth import PasswordGate, lockdown_auth_of, lockdown_status

_LOGGER = LOGGER.getChild(__name__.removeprefix(f"{LOGGER.name}."))

# czas na wpisanie hasła; aplikacje wysyłają zapamiętane od razu
_AUTH_TIMEOUT_S = 180.0
# Android po odblokowaniu sam ponawia prośbę o konfigurację, iOS czeka na odpowiedź na pierwszą
_CONFIG_REPEAT_GRACE_S = 2.0


class ClientProxyTransport(StreamingClientTransport):
    def __init__(self, reader: StreamReader, writer: StreamWriter) -> None:
        super().__init__()
        self._reader = reader
        self._writer = writer

    async def read_to_radio_packet(self) -> tuple[bytes, mesh_pb2.ToRadio] | None:
        packet = await self._read_packet_bytes()
        if packet is None:
            return None

        to_radio = mesh_pb2.ToRadio()
        try:
            to_radio.ParseFromString(packet)
        except message.DecodeError:
            self._logger.debug("Error while parsing ToRadio (%d bytes)", len(packet), exc_info=True)
        else:
            return packet, to_radio

    async def write_from_radio_packet(self, from_radio: mesh_pb2.FromRadio) -> None:
        binary = from_radio.SerializeToString()
        await self._write_bytes(StreamingClientTransport.build_frame(binary))

    async def _read_bytes(self, n: int = -1, *, exactly: int | None = None) -> bytes | None:
        if exactly is not None:
            return await self._reader.readexactly(n=exactly)
        return await self._reader.read(n=n)

    async def _write_bytes(self, data: bytes) -> bool:
        self._writer.write(data)
        # Program, który przestał czytać, nie może bez końca zjadać pamięci.
        await asyncio.wait_for(self._writer.drain(), timeout=30)
        return True

    def _can_read(self) -> bool:
        return not self._reader.at_eof()

    async def connect(self) -> None:
        pass

    async def disconnect(self) -> None:
        await self._disconnect()

    async def _connect(self) -> None:
        pass

    async def _disconnect(self) -> None:
        self._writer.close()
        await self._writer.wait_closed()

    @property
    def is_connected(self) -> bool:
        return True


# Hasło dla klientów: wg oryginału meshtastic/home-assistant (MIT, Yevhen Fastiuk).
class LockedClientProxyTransport(ClientProxyTransport):
    """
    A client that has to send the proxy's password first.

    Until then nothing it sends is handed on, and nothing the radio sends reaches it.
    """

    def __init__(
        self, reader: StreamReader, writer: StreamWriter, gate: PasswordGate, interface: MeshInterface
    ) -> None:
        super().__init__(reader, writer)
        self._gate = gate
        self._interface = interface
        self._address = str(writer.transport.get_extra_info("peername", (None, None))[0])
        self._locked = True
        # the client's unanswered configuration request, and when to hand it on if it is not repeated
        self._held_config: tuple[bytes, mesh_pb2.ToRadio] | None = None
        self._held_until = 0.0
        self._pending_read: asyncio.Task[tuple[bytes, mesh_pb2.ToRadio] | None] | None = None

    async def read_to_radio_packet(self) -> tuple[bytes, mesh_pb2.ToRadio] | None:
        if self._locked:
            with self._gate.waiting(self._address):
                async with asyncio.timeout(_AUTH_TIMEOUT_S):
                    await self._unlock()

        packet = await self._read_unlocked()
        if packet is None or (auth := lockdown_auth_of(packet[1])) is None:
            return packet
        # meant for the proxy, so the radio never sees it
        if auth.lock_now:
            disconnect = mesh_pb2.ToRadio(disconnect=True)
            return disconnect.SerializeToString(), disconnect
        await super().write_from_radio_packet(self._gate.check(self._address, auth))
        return None

    async def write_from_radio_packet(self, from_radio: mesh_pb2.FromRadio) -> None:
        # the radio's own lockdown state would replace the proxy's: DISABLED makes the apps forget the password
        if not self._locked and not from_radio.HasField("lockdown_status"):
            await super().write_from_radio_packet(from_radio)

    async def _disconnect(self) -> None:
        if self._pending_read is not None:
            self._pending_read.cancel()
        await super()._disconnect()

    async def _read_unlocked(self) -> tuple[bytes, mesh_pb2.ToRadio] | None:
        if self._held_config is None and self._pending_read is None:
            return await super().read_to_radio_packet()

        # a read cut short would lose the start of a frame, so it carries on past the held request
        if self._pending_read is None:
            self._pending_read = asyncio.create_task(super().read_to_radio_packet(), name="tcp_proxy_pending_read")
        if self._held_config is not None:
            remaining = max(0.0, self._held_until - asyncio.get_running_loop().time())
            done, _ = await asyncio.wait({self._pending_read}, timeout=remaining)
            if not done:
                held, self._held_config = self._held_config, None
                return held
        packet = await self._pending_read
        self._pending_read = None
        if packet is not None and packet[1].HasField("want_config_id"):
            self._held_config = None
        return packet

    async def _unlock(self) -> None:
        send = super().write_from_radio_packet
        while True:
            packet = await super().read_to_radio_packet()
            await asyncio.sleep(0)  # a burst that is already buffered must not hold the event loop
            if packet is None:
                continue
            to_radio = packet[1]

            if to_radio.HasField("disconnect"):
                raise ConnectionAbortedError
            if to_radio.HasField("want_config_id"):
                node_num = self._interface.my_node_num()
                if node_num is None:
                    # the apps address the password to this node number, so they cannot answer without it
                    raise ConnectionAbortedError
                self._held_config = packet
                await send(mesh_pb2.FromRadio(my_info=mesh_pb2.MyNodeInfo(my_node_num=node_num)))
                await send(lockdown_status(mesh_pb2.LockdownStatus.State.LOCKED, reason="needs_auth"))
            elif to_radio.HasField("heartbeat"):
                # PhoneAPI answers a heartbeat with its queue status, locked or not
                await send(mesh_pb2.FromRadio(queueStatus=mesh_pb2.QueueStatus()))
            elif (auth := lockdown_auth_of(to_radio)) is not None:
                answer = self._gate.check(self._address, auth)
                await send(answer)
                if answer.lockdown_status.state == mesh_pb2.LockdownStatus.State.UNLOCKED:
                    self._held_until = asyncio.get_running_loop().time() + _CONFIG_REPEAT_GRACE_S
                    self._locked = False
                    return


class MeshtasticTcpProxy:
    def __init__(
        self,
        interface: MeshInterface,
        host: str | None = None,
        port: int | None = None,
        password: str | None = None,
    ) -> None:
        self._gate = PasswordGate(password) if password else None
        self._client_queues: set[asyncio.Queue] = set()
        self._clients = {}
        self._forward_task = None
        self._interface = interface
        self._should_stop = False
        self._host = host
        self._port = port or 4403
        self._server: asyncio.Server | None = None

        self._packet_queue = asyncio.Queue()

    async def __aenter__(self) -> Self:
        await self.start()
        return self

    async def __aexit__(
        self, exc_type: type[BaseException] | None, exc: BaseException | None, tb: TracebackType | None
    ) -> None:
        await self.stop()

    async def start(self) -> None:
        if not self._interface.is_running:
            self._should_stop = True
            await self._interface.start()

        self._server = await asyncio.start_server(self._handle_client, self._host, self._port)
        self._forward_task = asyncio.create_task(self._forward_from_radio(), name="tcp_proxy_read_from_gateway")

    async def stop(self) -> None:
        self._forward_task.cancel()

        if self._server:
            self._server.close()

        # po zmianie hasła lub wyłączeniu nikt nie może zostać na starych zasadach
        for writer in list(self._clients.values()):
            writer.close()

        if self._should_stop:
            await self._interface.stop()
            self._should_stop = False

    async def _wait_for_reconnect_idle(self) -> None:
        while self._interface._reconnect_lock.locked():  # noqa: SLF001
            await asyncio.sleep(0.05)

    async def _handle_client(self, reader: StreamReader, writer: StreamWriter) -> None:
        queue = asyncio.Queue(maxsize=1000)
        self._client_queues.add(queue)
        self._clients[queue] = writer
        client_connection = (
            ClientProxyTransport(reader, writer)
            if self._gate is None
            else LockedClientProxyTransport(reader, writer, self._gate, self._interface)
        )
        disconnect_event = asyncio.Event()
        try:
            peer = writer.transport.get_extra_info("peername", (None, None, None, None))
            peer_name = "{}:{}".format(*peer[0:2])

            async def forward_to_radio() -> None:
                while True:
                    packet = await client_connection.read_to_radio_packet()
                    if packet is None:
                        continue
                    packet_bytes, to_radio = packet

                    # Prośba o rozłączenie dotyczy tylko tego klienta. Radio reaguje na samo pole,
                    # także z wartością false, więc nigdy nie przekazujemy go dalej.
                    if to_radio.WhichOneof("payload_variant") == "disconnect":
                        disconnect_event.set()
                        await client_connection.disconnect()
                        continue

                    if to_radio.HasField("want_config_id"):
                        cached = self._interface.get_config_reply_cache()
                        if cached is not None:
                            _LOGGER.info(
                                "Answering want_config for %s from our own cached config instead of "
                                "asking the device for a second full copy",
                                peer_name,
                            )
                            for raw in cached:
                                from_radio = mesh_pb2.FromRadio()
                                from_radio.ParseFromString(raw)
                                await queue.put(from_radio)
                            complete = mesh_pb2.FromRadio()
                            complete.config_complete_id = to_radio.want_config_id
                            await queue.put(complete)
                            continue
                        _LOGGER.debug(
                            "No cached config yet for %s, forwarding want_config to the device as usual", peer_name
                        )

                    if to_radio.HasField("heartbeat"):
                        _LOGGER.debug(
                            "Answering keep-alive heartbeat for %s locally, not forwarding to the device",
                            peer_name,
                        )
                        continue

                    _LOGGER.debug(
                        "Forwarding from %s to gateway: %s",
                        peer_name,
                        ClientApiConnection._protobuf_log(packet[1]),  # noqa: SLF001
                    )

                    with contextlib.suppress(TimeoutError):
                        await asyncio.wait_for(self._wait_for_reconnect_idle(), timeout=5)

                    try:
                        await self._interface._connection._send_packet(packet[0])  # noqa: SLF001
                    except Exception:  # noqa: BLE001
                        # A transient hiccup on the upstream connection (e.g. mid-reconnect)
                        # shouldn't tear down this client's whole proxy session — just drop
                        # this one forwarded packet and keep listening.
                        _LOGGER.debug(
                            "Failed forwarding packet from %s to gateway, dropping", peer_name, exc_info=True
                        )

            async def forward_from_radio() -> None:
                while client_connection.is_connected:
                    from_radio = await queue.get()
                    _LOGGER.debug(
                        "Forwarding from gateway to %s: %s",
                        peer_name,
                        ClientApiConnection._protobuf_log(from_radio),  # noqa: SLF001
                    )
                    await client_connection.write_from_radio_packet(from_radio)

            task_read = asyncio.create_task(forward_to_radio(), name=f"tcp_proxy_read_{peer_name}")
            task_write = asyncio.create_task(forward_from_radio(), name=f"tcp_proxy_write_{peer_name}")
            task_wait_disconnect = asyncio.create_task(
                disconnect_event.wait(), name=f"tcp_proxy_disconnect_wait_{peer_name}"
            )

            try:
                done, _pending = await asyncio.wait(
                    [task_wait_disconnect, task_read, task_write], return_when=asyncio.FIRST_COMPLETED
                )
                for task in done:
                    if not task.cancelled() and task.exception() is not None:
                        _LOGGER.debug(
                            "Proxy connection %s: %s ended with an error",
                            peer_name,
                            task.get_name(),
                            exc_info=task.exception(),
                        )
            finally:
                task_read.cancel()
                task_write.cancel()
                task_wait_disconnect.cancel()
            _LOGGER.debug("Closed proxy connection %s", peer_name)
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Failed handling proxy connection")
        finally:
            self._client_queues.discard(queue)
            self._clients.pop(queue, None)
            await client_connection.disconnect()

    async def _forward_from_radio(self) -> None:
        while True:
            try:
                async for packet in self._interface.from_radio_stream():
                    for queue in list(self._client_queues):
                        try:
                            queue.put_nowait(packet)
                        except asyncio.QueueFull:
                            # Jeden zbyt wolny program nie może wstrzymać pozostałych.
                            _LOGGER.warning("Dropping a TCP proxy client that does not keep up")
                            self._client_queues.discard(queue)
                            if (writer := self._clients.pop(queue, None)) is not None:
                                writer.close()
            except asyncio.CancelledError:
                return
            except Exception:  # noqa: BLE001
                _LOGGER.warning(
                    "Failure while forwarding from gateway, waiting for reconnect before retrying", exc_info=True
                )
                # Retry the moment the upstream connection is ready again instead of always
                # padding with a flat sleep on top — every client's queue sits empty for the
                # whole recovery window, so keeping this short matters more now that the
                # underlying connection reconnects more often.
                try:
                    await asyncio.wait_for(self._interface.connected_node_ready(), timeout=10)
                except TimeoutError:
                    await asyncio.sleep(2)

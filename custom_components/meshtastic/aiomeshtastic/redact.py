# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Kopie wiadomości radia bez haseł i kluczy — do logów, zdarzeń HA i snifera."""

from __future__ import annotations

from typing import Any

from .protobuf import admin_pb2, portnums_pb2

# Nazwy pól z definicji protokołu. Nowe pole z hasłem lub kluczem dopisz tutaj.
SECRET_FIELDS = frozenset(
    {"psk", "wifi_psk", "private_key", "password", "fixed_pin", "passphrase", "session_passkey"}
)


def without_secrets(message: Any) -> Any:
    """Kopia wiadomości z wyczyszczonymi sekretami; oryginał zostaje bez zmian."""
    copy = type(message)()
    copy.CopyFrom(message)
    _scrub(copy)
    return copy


def safe_repr(message: Any) -> str:
    """Tekst wiadomości do logu."""
    return repr(without_secrets(message)).replace("\n", "")


def admin_payload_without_secrets(payload: bytes) -> bytes:
    """Zserializowany AdminMessage bez sekretów; nieczytelny odrzucamy w całości."""
    admin = admin_pb2.AdminMessage()
    try:
        admin.ParseFromString(payload)
    except Exception:  # noqa: BLE001
        return b""
    _scrub(admin)
    return admin.SerializeToString()


def _scrub(message: Any) -> None:
    for field, value in message.ListFields():
        if field.name in SECRET_FIELDS:
            message.ClearField(field.name)
        elif hasattr(value, "DESCRIPTOR"):
            _scrub(value)
        elif field.message_type is not None:
            for item in value:
                if hasattr(item, "DESCRIPTOR"):
                    _scrub(item)
        elif (
            field.name == "payload"
            and message.DESCRIPTOR.name == "Data"
            and message.portnum == portnums_pb2.PortNum.ADMIN_APP
        ):
            message.payload = admin_payload_without_secrets(value)

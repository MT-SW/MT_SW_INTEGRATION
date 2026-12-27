# SPDX-FileCopyrightText: 2026 Meshtastic Home Assistant contributors
# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Encje kanału trzymają się swojego kanału, gdy na radiu zmieni się kolejność kanałów."""

from __future__ import annotations

import hashlib
from typing import TYPE_CHECKING, Any, NamedTuple

from homeassistant.core import callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import entity_registry as er

from .const import DOMAIN, LOGGER, OPTION_CHANNEL

if TYPE_CHECKING:
    from collections.abc import Iterable, Mapping

    from homeassistant.core import HomeAssistant


class ChannelIdentity(NamedTuple):
    name: str
    key: str  # skrót klucza — sam klucz nie trafia do rejestru encji


def channel_identities(channels: Iterable[Mapping[str, Any]]) -> dict[int, ChannelIdentity]:
    """Nazwa i skrót klucza każdego włączonego kanału według miejsca."""
    return {
        channel["index"]: ChannelIdentity(
            channel["settings"].get("name", ""),
            hashlib.blake2b(
                channel["settings"].get("psk", "").encode(), key=b"channel_identity", digest_size=16
            ).hexdigest(),
        )
        for channel in channels
        if channel.get("role") != "DISABLED"
    }


def follow_channels(
    known: Mapping[int, ChannelIdentity], current: Mapping[int, ChannelIdentity]
) -> dict[int, int | None]:
    """
    Gdzie teraz jest każdy znany kanał (miejsce wg dawnego miejsca); None, gdy go nie ma.

    Kanał rozpoznajemy po nazwie i kluczu. Gdy zmieniono mu jedno z nich, zostaje na swoim miejscu.
    """
    slots: dict[int, int | None] = {slot: slot for slot, channel in known.items() if current.get(slot) == channel}
    free = {slot: channel for slot, channel in current.items() if slot not in slots}
    for slot, channel in known.items():
        if slot not in slots and (moved_to := next((s for s, c in free.items() if c == channel), None)) is not None:
            slots[slot] = moved_to
            del free[moved_to]
    for slot, channel in known.items():
        if slot not in slots:
            edited = free.get(slot)
            same_name = edited is not None and edited.name == channel.name and (channel.name != "" or slot == 0)
            slots[slot] = slot if same_name or (edited is not None and edited.key == channel.key) else None
    return slots


async def async_current_channel_index(client: Any, index: int, identity: ChannelIdentity | None) -> int:
    """Miejsce, na którym jest teraz kanał zapamiętany dla ``index``."""
    current = channel_identities(await client.async_get_channels())
    if identity is None or not current:
        return index
    slot = follow_channels({index: identity}, current)[index]
    if slot is None:
        msg = f"Channel {identity.name or index} is no longer on the radio"
        raise ServiceValidationError(msg)
    return slot


@callback
def async_follow_moved_channels(
    hass: HomeAssistant,
    entry_id: str,
    unique_id_prefix: str,
    current: Mapping[int, ChannelIdentity],
) -> None:
    """
    Przed dodaniem encji przenosi te, których kanał zmienił miejsce, na identyfikator nowego miejsca.

    Encję, której miejsce zajął inny kanał, a jej własnego już nie ma, usuwamy — żeby nowy kanał
    nie przejął jej automatyzacji.
    """
    if not current:
        return
    registry = er.async_get(hass)
    entity_ids: dict[int, str] = {}
    known: dict[int, ChannelIdentity] = {}
    for entry in er.async_entries_for_config_entry(registry, entry_id):
        if not entry.unique_id.startswith(unique_id_prefix):
            continue
        rest = entry.unique_id.removeprefix(unique_id_prefix)
        if not rest.isdigit():
            continue
        entity_ids[int(rest)] = entry.entity_id
        if stored := entry.options.get(DOMAIN, {}).get(OPTION_CHANNEL):
            known[int(rest)] = ChannelIdentity(**stored)

    slots = follow_channels(known, current)
    taken = set(slots.values())
    # encja sprzed tej poprawki nie ma zapisanego kanału: należy do kanału na swoim miejscu
    slots.update({index: None if index in taken else index for index in entity_ids if index not in known})

    moved: dict[str, str] = {}
    for index, slot in slots.items():
        if slot is None:
            if index in current:
                registry.async_update_entity(entity_ids[index], new_unique_id=f"{unique_id_prefix}{index}_replaced")
                registry.async_remove(entity_ids[index])
        elif slot != index:
            moved[entity_ids[index]] = f"{unique_id_prefix}{slot}"
    for entity_id, unique_id in moved.items():
        registry.async_update_entity(entity_id, new_unique_id=f"{unique_id}_moving")
    for entity_id, unique_id in moved.items():
        registry.async_update_entity(entity_id, new_unique_id=unique_id)
    if moved:
        LOGGER.info("Kanały zmieniły miejsce na radiu — przeniesiono encje: %d", len(moved))
    for index, slot in slots.items():
        if slot is not None and slot in current:
            registry.async_update_entity_options(entity_ids[index], DOMAIN, {OPTION_CHANNEL: current[slot]._asdict()})

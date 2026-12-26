# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Okno naprawy (Ustawienia → Naprawy): „Scalić urządzenie?”."""

from __future__ import annotations

import typing

from homeassistant.components.repairs import RepairsFlow

from .node_replace import async_replace_node, decline_replacement

if typing.TYPE_CHECKING:
    from homeassistant.core import HomeAssistant
    from homeassistant.data_entry_flow import FlowResult


class NodeReplacementFlow(RepairsFlow):
    def __init__(self, data: dict[str, typing.Any]) -> None:
        self._data = data

    async def async_step_init(self, user_input: dict[str, str] | None = None) -> FlowResult:  # noqa: ARG002
        return self.async_show_menu(
            step_id="init",
            menu_options=["merge", "keep"],
            description_placeholders={key: str(self._data.get(key, "")) for key in ("name", "old_id", "new_id")},
        )

    async def async_step_merge(self, user_input: dict[str, str] | None = None) -> FlowResult:  # noqa: ARG002
        entry = self.hass.config_entries.async_get_entry(self._data["entry_id"])
        if entry is None or not await async_replace_node(
            self.hass, entry, self._data["old_num"], self._data["new_num"], self._data["new_key"]
        ):
            return self.async_abort(reason="outdated")
        return self.async_create_entry(title="", data={})

    async def async_step_keep(self, user_input: dict[str, str] | None = None) -> FlowResult:  # noqa: ARG002
        entry = self.hass.config_entries.async_get_entry(self._data["entry_id"])
        if entry is None or not decline_replacement(self.hass, entry, self._data["old_num"], self._data["new_key"]):
            return self.async_abort(reason="outdated")
        return self.async_create_entry(title="", data={})


async def async_create_fix_flow(
    hass: HomeAssistant,  # noqa: ARG001
    issue_id: str,  # noqa: ARG001
    data: dict[str, typing.Any] | None,
) -> RepairsFlow:
    return NodeReplacementFlow(data or {})

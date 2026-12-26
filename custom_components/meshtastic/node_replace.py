# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""
Pytanie „Scalić?” w Ustawienia → Naprawy i wykonanie odpowiedzi (tylko zbieranie danych).

Kiedy pytać, rozstrzyga czysta funkcja identity.plan_replacements(); tutaj są rejestry HA.
Logi bez nazw i kluczy.
"""

from __future__ import annotations

import hashlib
import typing

from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers import issue_registry as ir

from .const import CONF_OPTION_FILTER_NODES, DOMAIN, LOGGER
from .groups import device_for_node
from .helpers import device_by_identifier
from .identity import (
    MergePlan,
    ReplacementPlan,
    find_filter_successors,
    node_identity_key,
    node_signature,
    number_taken_over,
    plan_replacements,
    public_keys,
)
from .node_merge import apply_merge_plan, migrate_entities

if typing.TYPE_CHECKING:
    from collections.abc import Mapping

    from homeassistant.core import HomeAssistant

    from .data import MeshtasticConfigEntry

TRANSLATION_KEY = "node_replacement"
DECLINED = "merge_declined"


def _issue_prefix(entry: MeshtasticConfigEntry) -> str:
    return f"merge_{entry.entry_id}_"


def _name_and_keys(hass: HomeAssistant, entry: MeshtasticConfigEntry, el: Mapping[str, typing.Any]) -> tuple[str, set[str]]:
    """Długa nazwa z radia (z urządzenia, bo ta w opcjach bywa stara) i klucze, które urządzenie już miało."""
    device = device_for_node(hass, entry, el["id"])
    keys = [el.get("identity_key")]
    # urządzenie sklejone przez automat ma klucze obu wpisów — wtedy liczy się tylko klucz z wpisu
    shared = device is not None and any(
        e["id"] != el["id"] and getattr(device_for_node(hass, entry, e["id"]), "id", None) == device.id
        for e in entry.options.get(CONF_OPTION_FILTER_NODES, [])
    )
    if device is not None and not shared:
        keys += [ident for domain, ident in device.identifiers if domain == DOMAIN]
    name = (device.name if device is not None else None) or el.get("name") or ""
    return name, public_keys(keys)


def number_taken_over_now(
    hass: HomeAssistant, entry: MeshtasticConfigEntry, num: int, node: Mapping[str, typing.Any]
) -> bool:
    """Czy zbierany numer zgłasza właśnie inny klucz pod tą samą nazwą (bramki to nie dotyczy)."""
    try:
        if num == (getattr(entry.runtime_data, "gateway_node", None) or {}).get("num"):
            return False
        el = next((e for e in entry.options.get(CONF_OPTION_FILTER_NODES, []) if e["id"] == num), None)
        if el is None:
            return False
        name, keys = _name_and_keys(hass, entry, el)
        return number_taken_over(node, num, name, keys)
    except Exception:  # noqa: BLE001
        LOGGER.warning("Checking the key of node %s failed", num, exc_info=True)
        return False


def _device_ages(
    hass: HomeAssistant, entry: MeshtasticConfigEntry, filter_nodes: list[dict[str, typing.Any]]
) -> dict[int, float]:
    """Kiedy powstały urządzenia zbieranych węzłów (starsze HA tego nie zapisuje)."""
    ages = {}
    for el in filter_nodes:
        created = getattr(device_for_node(hass, entry, el["id"]), "created_at", None)
        if created is not None:
            ages[el["id"]] = created.timestamp()
    return ages


def plan_node_replacements(  # noqa: PLR0913
    hass: HomeAssistant,
    entry: MeshtasticConfigEntry,
    filter_nodes: list[dict[str, typing.Any]],
    node_infos: Mapping[int, Mapping[str, typing.Any]],
    gateway_num: int | None,
    successors: Mapping[int, int],
) -> ReplacementPlan:
    """Plan pytań dla tego odświeżenia; błąd nie może zatrzymać zbierania."""
    try:
        found = {el["id"]: _name_and_keys(hass, entry, el) for el in filter_nodes}
        plan = plan_replacements(
            filter_nodes,
            node_infos,
            {num: name for num, (name, _) in found.items()},
            {num: keys for num, (_, keys) in found.items()},
            [gateway_num] if gateway_num is not None else [],
            successors,
            created=_device_ages(hass, entry, filter_nodes),
        )
    except Exception:  # noqa: BLE001
        LOGGER.warning("Looking for replaced nodes failed", exc_info=True)
        return ReplacementPlan()
    for message in plan.skipped:
        LOGGER.info("%s", message)
    return plan


def proposed_replacements(
    hass: HomeAssistant,
    entry: MeshtasticConfigEntry,
    node_infos: Mapping[int, Mapping[str, typing.Any]],
    gateway_num: int | None,
) -> ReplacementPlan:
    """Pary stary → nowy do pokazania w opcjach integracji (te same, o które pytają Naprawy)."""
    filter_nodes = [dict(el) for el in entry.options.get(CONF_OPTION_FILTER_NODES, [])]
    successors = find_filter_successors(filter_nodes, node_infos, [gateway_num] if gateway_num is not None else [])
    return plan_node_replacements(hass, entry, filter_nodes, node_infos, gateway_num, successors)


def _drop_issues(hass: HomeAssistant, entry: MeshtasticConfigEntry, old_num: int) -> None:
    """Sprawa węzła załatwiona (w opcjach albo w Naprawach) — przypomnienie znika od razu."""
    prefix = f"{_issue_prefix(entry)}{old_num}_"
    for domain, issue_id in list(ir.async_get(hass).issues):
        if domain == DOMAIN and issue_id.startswith(prefix):
            ir.async_delete_issue(hass, DOMAIN, issue_id)


def sync_replacement_issues(hass: HomeAssistant, entry: MeshtasticConfigEntry, plan: ReplacementPlan) -> None:
    """Naprawy zgodne z planem: nowe pytania powstają, nieaktualne znikają."""
    try:
        wanted = {}
        for question in plan.questions:
            digest = hashlib.sha256(question.new_key.encode()).hexdigest()[:12]
            wanted[f"{_issue_prefix(entry)}{question.old_num}_{question.new_num}_{digest}"] = question
        existing = {
            issue_id
            for domain, issue_id in ir.async_get(hass).issues
            if domain == DOMAIN and issue_id.startswith(_issue_prefix(entry))
        }
        for issue_id in existing - wanted.keys():
            ir.async_delete_issue(hass, DOMAIN, issue_id)
        for issue_id, question in wanted.items():
            if issue_id not in existing:
                LOGGER.info("Asking whether node %s replaces node %s", question.new_num, question.old_num)
            placeholders = {
                "name": question.name,
                "old_id": f"!{question.old_num:08x}",
                "new_id": f"!{question.new_num:08x}",
            }
            ir.async_create_issue(
                hass,
                DOMAIN,
                issue_id,
                is_fixable=True,
                severity=ir.IssueSeverity.WARNING,
                translation_key=f"{TRANSLATION_KEY}_tracked" if question.tracked else TRANSLATION_KEY,
                translation_placeholders=placeholders,
                data={
                    "entry_id": entry.entry_id,
                    "old_num": question.old_num,
                    "new_num": question.new_num,
                    "new_key": question.new_key,
                    **placeholders,
                },
            )
    except Exception:  # noqa: BLE001
        LOGGER.warning("Updating merge questions failed", exc_info=True)


def remove_replacement_issues(hass: HomeAssistant, entry: MeshtasticConfigEntry) -> None:
    """Zbieranie wyłączone albo integracja usunięta — pytania nie mają sensu."""
    sync_replacement_issues(hass, entry, ReplacementPlan())


def _save_nodes(hass: HomeAssistant, entry: MeshtasticConfigEntry, nodes: list[dict[str, typing.Any]]) -> None:
    hass.config_entries.async_update_entry(entry, options={**entry.options, CONF_OPTION_FILTER_NODES: nodes})


def decline_replacement(hass: HomeAssistant, entry: MeshtasticConfigEntry, old_num: int, new_key: str) -> bool:
    """„Nie”: zapamiętaj parę we wpisie węzła, żeby więcej o nią nie pytać."""
    nodes = [dict(el) for el in entry.options.get(CONF_OPTION_FILTER_NODES, [])]
    el = next((e for e in nodes if e["id"] == old_num), None)
    if el is None:
        return False
    el[DECLINED] = sorted({*el.get(DECLINED, []), new_key})
    _save_nodes(hass, entry, nodes)
    _drop_issues(hass, entry, old_num)
    LOGGER.info("User chose not to merge node %s", old_num)
    return True


def _keep_old_notify(hass: HomeAssistant, old_num: int, new_num: int) -> None:
    """Powiadomienie węzła ma numer w unique_id: zostaje stara encja (automatyzacje), pod nowym numerem."""
    try:
        registry = er.async_get(hass)
        old = registry.async_get_entity_id("notify", DOMAIN, f"meshtastic_node_{old_num}")
        if old is None:
            return
        new = registry.async_get_entity_id("notify", DOMAIN, f"meshtastic_node_{new_num}")
        if new is not None:
            registry.async_remove(new)
        registry.async_update_entity(old, new_unique_id=f"meshtastic_node_{new_num}")
    except Exception:  # noqa: BLE001
        LOGGER.warning("Could not keep the notify entity of node %s", old_num, exc_info=True)


async def async_replace_node(
    hass: HomeAssistant, entry: MeshtasticConfigEntry, old_num: int, new_num: int, new_key: str
) -> bool:
    """„Tak”: nowy węzeł zajmuje miejsce starego na tym samym urządzeniu. False = pytanie nieaktualne."""
    runtime = getattr(entry, "runtime_data", None)
    if runtime is None or not runtime.client or not runtime.coordinator:
        return False
    try:
        live = await runtime.client.async_get_all_nodes()
    except Exception:  # noqa: BLE001
        LOGGER.warning("Could not read nodes from the radio", exc_info=True)
        return False
    info = live.get(new_num)
    nodes = [dict(el) for el in entry.options.get(CONF_OPTION_FILTER_NODES, [])]
    el = next((e for e in nodes if e["id"] == old_num), None)
    if el is None or info is None or node_identity_key(new_num, info) != new_key:
        return False
    user = info.get("user") or {}

    device = device_for_node(hass, entry, old_num)
    if device is not None:
        registry = dr.async_get(hass)
        losers = set()
        added = device_for_node(hass, entry, new_num) if new_num != old_num else None
        if added is not None and added.id != device.id:
            losers.add(added.id)
        for ident in (str(new_num), new_key):
            other = device_by_identifier(registry, (DOMAIN, ident), entry.entry_id)
            if other is not None and other.id != device.id:
                losers.add(other.id)
        sources = {ident for domain, ident in device.identifiers if domain == DOMAIN and not ident.isdigit()}
        sources |= {el.get("identity_key"), f"num_{old_num}", runtime.coordinator.identity_key_for(old_num)}
        # najpierw encje dodanego już nowego węzła, potem starego: przy kolizji wygrywa stare (ma historię)
        newer = {f"num_{new_num}"}
        for loser_id in losers:
            loser = registry.async_get(loser_id)
            newer |= {i for d, i in loser.identifiers if d == DOMAIN and not i.isdigit()} if loser else set()
        migrate_entities(hass, entry, newer - {el.get("identity_key"), f"num_{old_num}"}, new_key)
        apply_merge_plan(
            hass,
            entry,
            MergePlan(
                survivor_id=device.id,
                loser_ids=tuple(sorted(losers)),
                nums=frozenset({new_num}),
                keys=frozenset({new_key}),
                target_key=new_key,
                source_keys=frozenset(sources - {None, new_key}),
                name=user.get("longName"),
                reason="user decision",
            ),
        )
        merged = registry.async_get(device.id)
        if merged is None or (DOMAIN, new_key) not in merged.identifiers:
            return False

    if new_num != old_num:
        _keep_old_notify(hass, old_num, new_num)
        nodes = [e for e in nodes if e is el or e["id"] != new_num]  # dodany osobno wpis nowego węzła znika
    el.pop(DECLINED, None)
    el.update(id=new_num, identity_key=new_key, name=user.get("longName") or el.get("name"))
    sig = node_signature(info)
    if sig is not None:
        el.update(short_name=sig[1], hw_model=sig[2])
    runtime.coordinator.forget_number(old_num, new_num)
    if new_num != old_num and old_num in live:
        # jak przy zwykłym scalaniu: stary wpis znika też z bazy radia
        hass.async_create_task(runtime.coordinator.async_request_node_removal(old_num))
    _save_nodes(hass, entry, nodes)
    _drop_issues(hass, entry, old_num)
    # przeładowanie, żeby encje dostały nowe unique_id
    hass.config_entries.async_schedule_reload(entry.entry_id)
    LOGGER.info("Node %s merged into the device of node %s at the user's request", new_num, old_num)
    return True

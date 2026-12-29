# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Dodatek MT_SW_Radio_USB: instalacja i start przez Supervisor (tylko Home Assistant OS)."""

from __future__ import annotations

import asyncio
from contextlib import suppress
from typing import TYPE_CHECKING

from homeassistant.helpers.hassio import is_hassio

from .const import LOGGER

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

_LOGGER = LOGGER.getChild("radio_usb")

REPOSITORY_URL = "https://github.com/MT-SW/MT_SW_INTEGRATION"
ADDON_NAME = "MT_SW_Radio_USB"
ADDON_SLUG = "mt_sw_radio_usb"
PORT = 4403
_PORT_TIMEOUT = 120


class RadioUsbError(Exception):
    """Powód niepowodzenia; `reason` to klucz tłumaczenia."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


def supported(hass: HomeAssistant) -> bool:
    return is_hassio(hass)


def is_own_addon(slug: str) -> bool:
    """Czy slug z Supervisora (`<skrót repozytorium>_mt_sw_radio_usb`) to nasz dodatek."""
    return slug.endswith(f"_{ADDON_SLUG}")


def hostname_from_slug(slug: str) -> str:
    return slug.replace("_", "-")


def is_own_host(host: str | None) -> bool:
    return bool(host) and host.endswith(f"-{hostname_from_slug(ADDON_SLUG)}")


def _normalize(url: str) -> str:
    return url.lower().rstrip("/").removesuffix(".git")


async def _async_repository_slug(hass: HomeAssistant) -> str:
    """Dodaje nasze repozytorium dodatków (jeśli trzeba) i zwraca jego skrót."""
    # Import dopiero tutaj: poza Home Assistant OS nie ma Supervisora.
    from aiohasupervisor.models import StoreAddRepository
    from homeassistant.components.hassio import get_supervisor_client

    store = get_supervisor_client(hass).store

    async def find() -> str | None:
        for repository in await store.repositories_list():
            if _normalize(repository.source) == _normalize(REPOSITORY_URL):
                return repository.slug
        return None

    if slug := await find():
        # Odświeżenie: repozytorium mogło być dodane, zanim pojawił się w nim dodatek.
        await store.reload()
        return slug
    _LOGGER.info("Adding the add-on repository")
    await store.add_repository(StoreAddRepository(repository=REPOSITORY_URL))
    if slug := await find():
        return slug
    raise RadioUsbError("radio_usb_repository")


async def _async_port_open(host: str) -> bool:
    try:
        async with asyncio.timeout(3):
            _, writer = await asyncio.open_connection(host, PORT)
    except (OSError, TimeoutError):
        return False
    writer.close()
    with suppress(OSError):
        await writer.wait_closed()
    return True


async def async_prepare(hass: HomeAssistant) -> str:
    """Instaluje i uruchamia dodatek, czeka na radio. Zwraca nazwę hosta dodatku."""
    from aiohasupervisor import SupervisorError
    from homeassistant.components.hassio import AddonError, AddonManager, AddonState

    stage = "radio_usb_repository"
    try:
        repository = await _async_repository_slug(hass)
        manager = AddonManager(hass, _LOGGER, ADDON_NAME, f"{repository}_{ADDON_SLUG}")

        stage = "radio_usb_install"
        info = await manager.async_get_addon_info()
        if info.state == AddonState.NOT_INSTALLED:
            if not info.available:
                _LOGGER.warning("The add-on is not available on this system")
                raise RadioUsbError("radio_usb_unavailable")
            _LOGGER.info("Installing the add-on")
            await manager.async_install_addon()
            info = await manager.async_get_addon_info()

        stage = "radio_usb_start"
        if info.state == AddonState.NOT_RUNNING:
            _LOGGER.info("Starting the add-on")
            await manager.async_start_addon()
    except (SupervisorError, AddonError) as err:
        _LOGGER.warning("Add-on setup failed (%s): %s", stage, err)
        raise RadioUsbError(stage) from err

    if not info.hostname:
        _LOGGER.warning("Supervisor returned no host name for the add-on")
        raise RadioUsbError("radio_usb_start")

    # Dodatek otwiera port dopiero, gdy rozpozna radio na USB.
    try:
        async with asyncio.timeout(_PORT_TIMEOUT):
            while not await _async_port_open(info.hostname):
                await asyncio.sleep(3)
    except TimeoutError as err:
        _LOGGER.warning("The add-on runs but the radio is not ready after %s s", _PORT_TIMEOUT)
        raise RadioUsbError("radio_usb_no_radio") from err
    return info.hostname

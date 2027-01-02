# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Dodatek MT_SW_Radio_USB: instalacja i start przez Supervisor (tylko Home Assistant OS)."""

from __future__ import annotations

import asyncio
import hashlib
import json
import platform
import shutil
from contextlib import suppress
from pathlib import Path
from typing import TYPE_CHECKING

import aiohttp
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.hassio import is_hassio

from .const import DOMAIN, LOGGER

if TYPE_CHECKING:
    from homeassistant.components.hassio import AddonManager
    from homeassistant.core import HomeAssistant

_LOGGER = LOGGER.getChild("radio_usb")

REPOSITORY_URL = "https://github.com/MT-SW/MT_SW_INTEGRATION"
ADDON_NAME = "MT_SW_Radio_USB"
ADDON_SLUG = "mt_sw_radio_usb"
PORT = 4403
# Te same wartości co w schemacie mt_sw_radio_usb/config.yaml; pierwsza jest domyślna.
DEVICES = ("auto", "meshstick", "meshtoad", "meshtadpole", "umesh_1262", "umesh_1268", "pinedio", "piggystick", "custom")
FIRMWARES = ("stable", "alpha", "custom")
# Własne oprogramowanie: integracja kładzie plik w /share, dodatek ma ten folder tylko do odczytu.
FIRMWARE_FILE = Path("/share/mt_sw_radio_usb/firmware")
_MAX_FIRMWARE = 100 * 1024 * 1024
# Numer procesora w nagłówku programu linuksowego (ELF).
_ELF_MACHINES = {"x86_64": 62, "aarch64": 183}
_PORT_TIMEOUT = 120
# Supervisor pobiera repozytorium i buduje dodatek dłużej, niż czeka jego klient.
_REPOSITORY_TIMEOUT = 600
_REBUILD_TIMEOUT = 900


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


def _save_firmware(hass: HomeAssistant, file_id: str) -> None:
    from homeassistant.components.file_upload import process_uploaded_file

    with process_uploaded_file(hass, file_id) as path:
        with path.open("rb") as handle:
            head = handle.read(20)
        size = path.stat().st_size
        if head.startswith(b"!<arch>\n"):
            kind = "deb"
        elif head.startswith(b"\x7fELF") and len(head) == 20:
            kind = "program"
            expected = _ELF_MACHINES.get(platform.machine())
            if expected and int.from_bytes(head[18:20], "little") != expected:
                raise RadioUsbError("radio_usb_file_cpu")
        else:
            raise RadioUsbError("radio_usb_file_type")
        if size > _MAX_FIRMWARE:
            raise RadioUsbError("radio_usb_file_type")
        FIRMWARE_FILE.parent.mkdir(parents=True, exist_ok=True)
        temporary = FIRMWARE_FILE.with_name("firmware.tmp")
        shutil.copyfile(path, temporary)
        temporary.replace(FIRMWARE_FILE)
        _LOGGER.info("Own radio firmware saved (%s, %s bytes)", kind, size)


async def async_save_firmware(hass: HomeAssistant, file_id: str) -> None:
    """Sprawdza i zapisuje wgrany plik z własnym oprogramowaniem radia."""
    try:
        await hass.async_add_executor_job(_save_firmware, hass, file_id)
    except (OSError, ValueError) as err:
        _LOGGER.warning("Cannot save the firmware file: %s", err)
        raise RadioUsbError("radio_usb_file_save") from err


async def async_has_firmware(hass: HomeAssistant) -> bool:
    return await hass.async_add_executor_job(FIRMWARE_FILE.is_file)


def hostname_from_slug(slug: str) -> str:
    return slug.replace("_", "-")


def is_own_host(host: str | None) -> bool:
    return bool(host) and host.endswith(f"-{hostname_from_slug(ADDON_SLUG)}")


def _normalize(url: str) -> str:
    return url.lower().rstrip("/").removesuffix(".git")


async def _async_repository_slug(hass: HomeAssistant) -> str:
    """Dodaje nasze repozytorium dodatków (jeśli trzeba) i zwraca jego skrót."""
    # Import dopiero tutaj: poza Home Assistant OS nie ma Supervisora.
    from aiohasupervisor import SupervisorTimeoutError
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
    try:
        await store.add_repository(StoreAddRepository(repository=REPOSITORY_URL))
    except SupervisorTimeoutError:
        # Klient czeka tylko 10 s, a Supervisor dalej pobiera repozytorium.
        _LOGGER.info("The repository is still being downloaded, waiting")
    try:
        async with asyncio.timeout(_REPOSITORY_TIMEOUT):
            while not (slug := await find()):
                await asyncio.sleep(5)
    except TimeoutError as err:
        raise RadioUsbError("radio_usb_repository") from err
    return slug


async def _async_start(hass: HomeAssistant, manager: AddonManager) -> None:
    """Uruchamia dodatek; gdy brakuje jego obrazu (przerwana instalacja), buduje go od nowa."""
    from homeassistant.components.hassio import AddonError, get_supervisor_client

    try:
        await manager.async_start_addon()
        return
    except AddonError as err:
        if "does not exist" not in str(err):
            raise
    from aiohasupervisor import SupervisorTimeoutError

    _LOGGER.info("The add-on image is missing, building it again")
    with suppress(SupervisorTimeoutError):
        await get_supervisor_client(hass).addons.rebuild_addon(manager.addon_slug)
    async with asyncio.timeout(_REBUILD_TIMEOUT):
        while True:
            await asyncio.sleep(10)
            try:
                await manager.async_start_addon()
            except AddonError:
                continue
            return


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


async def async_config_folder(hass: HomeAssistant) -> str:
    """Nazwa folderu konfiguracji dodatku w `addon_configs`, także przed jego instalacją."""
    from aiohasupervisor import SupervisorError
    from homeassistant.components.hassio import get_supervisor_client

    # Tak Supervisor liczy skrót repozytorium.
    slug = hashlib.sha1(REPOSITORY_URL.lower().encode(), usedforsecurity=False).hexdigest()[:8]
    try:
        for repository in await get_supervisor_client(hass).store.repositories_list():
            if _normalize(repository.source) == _normalize(REPOSITORY_URL):
                slug = repository.slug
    except SupervisorError as err:
        _LOGGER.debug("Cannot list the add-on repositories: %s", err)
    return f"{slug}_{ADDON_SLUG}"


async def async_current_options(hass: HomeAssistant) -> dict[str, str]:
    """Obecny model i wersja z zainstalowanego dodatku; puste, gdy go nie ma."""
    from aiohasupervisor import SupervisorError
    from homeassistant.components.hassio import AddonError, AddonManager, AddonState, get_supervisor_client

    try:
        for repository in await get_supervisor_client(hass).store.repositories_list():
            if _normalize(repository.source) != _normalize(REPOSITORY_URL):
                continue
            manager = AddonManager(hass, _LOGGER, ADDON_NAME, f"{repository.slug}_{ADDON_SLUG}")
            info = await manager.async_get_addon_info()
            if info.state != AddonState.NOT_INSTALLED:
                return {key: info.options[key] for key in ("device", "firmware") if key in info.options}
    except (SupervisorError, AddonError) as err:
        _LOGGER.debug("Cannot read the add-on options: %s", err)
    return {}


async def async_stop(hass: HomeAssistant) -> None:
    """Zatrzymuje dodatek po przerwanym dodawaniu, żeby nie szukał radia w kółko."""
    from aiohasupervisor import SupervisorError
    from homeassistant.components.hassio import AddonError, AddonManager, AddonState, get_supervisor_client

    try:
        for repository in await get_supervisor_client(hass).store.repositories_list():
            if _normalize(repository.source) != _normalize(REPOSITORY_URL):
                continue
            manager = AddonManager(hass, _LOGGER, ADDON_NAME, f"{repository.slug}_{ADDON_SLUG}")
            if (await manager.async_get_addon_info()).state == AddonState.RUNNING:
                _LOGGER.info("Adding the radio was abandoned, stopping the add-on")
                await manager.async_stop_addon()
    except (SupervisorError, AddonError) as err:
        _LOGGER.warning("Could not stop the add-on: %s", err)


async def async_prepare(hass: HomeAssistant, device: str | None, firmware: str) -> str:
    """Instaluje, ustawia i uruchamia dodatek, czeka na radio. Zwraca nazwę hosta dodatku."""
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
        elif info.update_available:
            _LOGGER.info("Updating the add-on")
            await manager.async_update_addon()
            info = await manager.async_get_addon_info()

        stage = "radio_usb_start"
        # bez podanego modelu zostaje ten, który dodatek ma ustawiony
        options = {**info.options, "firmware": firmware, **({"device": device} if device else {})}
        changed = options != info.options
        if changed:
            _LOGGER.info("Setting the radio model (%s) and firmware (%s)", options.get("device"), firmware)
            await manager.async_set_addon_options(options)
        if info.state == AddonState.NOT_RUNNING:
            _LOGGER.info("Starting the add-on")
            await _async_start(hass, manager)
        else:
            # Także bez zmian: ponowna próba ma zacząć szukanie od nowa.
            _LOGGER.info("Restarting the add-on")
            await manager.async_restart_addon()
    except (SupervisorError, AddonError, TimeoutError) as err:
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


_UPDATE_KEY = f"{DOMAIN}_radio_usb_update"


def update_task(hass: HomeAssistant) -> asyncio.Task | None:
    return hass.data.get(_UPDATE_KEY)


def update_state(hass: HomeAssistant) -> str:
    """Stan ostatniego wgrywania własnego pliku do dodanego radia: idle, running, done albo error."""
    task = update_task(hass)
    if task is None:
        return "idle"
    if not task.done():
        return "running"
    return "error" if task.cancelled() or task.exception() else "done"


def start_update(hass: HomeAssistant, firmware: str = "custom") -> asyncio.Task:
    """Uruchamia dodane radio na wybranej wersji; zadanie działa dalej także po zamknięciu okna."""
    if (task := update_task(hass)) and not task.done():
        return task

    async def run() -> None:
        _LOGGER.info("Restarting the radio with firmware: %s", firmware)
        try:
            await async_prepare(hass, None, firmware)
        except RadioUsbError as err:
            _LOGGER.warning("The radio did not start with the chosen firmware: %s", err.reason)
            raise
        _LOGGER.info("The radio runs the chosen firmware")

    task = hass.data[_UPDATE_KEY] = hass.async_create_background_task(run(), "meshtastic_radio_usb_update")
    return task


# Oficjalne paczki na Linuksa (Debian trixie, jak obraz dodatku); w repozytorium jest tylko najnowsza z kanału.
_ORIGINAL_REPOSITORY = "https://download.opensuse.org/repositories/network:/Meshtastic:/{channel}/Debian_13/"
_OURS_RELEASES = "https://api.github.com/repos/MT-SW/MT_SW_FIRMWARE/releases?per_page=10"
_DEB_ARCHITECTURES = {"x86_64": "amd64", "aarch64": "arm64"}


async def _async_get(hass: HomeAssistant, url: str) -> bytes:
    session = async_get_clientsession(hass)
    async with session.get(url, timeout=aiohttp.ClientTimeout(total=120)) as response:
        response.raise_for_status()
        return await response.content.read(-1)


async def _async_original(hass: HomeAssistant, channel: str, architecture: str) -> dict[str, str] | None:
    base = _ORIGINAL_REPOSITORY.format(channel=channel)
    index = (await _async_get(hass, base + "Packages")).decode()
    for stanza in index.split("\n\n"):
        fields = dict(line.split(": ", 1) for line in stanza.splitlines() if ": " in line and line[0] != " ")
        if fields.get("Package") == "meshtasticd" and fields.get("Architecture") == architecture:
            return {
                "id": channel,
                "version": fields["Version"].split("~")[0],
                "url": base + fields["Filename"],
                "sha256": fields["SHA256"],
            }
    return None


async def _async_ours(hass: HomeAssistant, architecture: str) -> dict[str, str] | None:
    """Nasza paczka pojawi się na liście, gdy któreś wydanie będzie miało plik .deb dla tego procesora."""
    for release in json.loads(await _async_get(hass, _OURS_RELEASES)):
        for asset in release.get("assets", []):
            kind, _, value = (asset.get("digest") or "").partition(":")
            if asset["name"].endswith(f"{architecture}.deb") and kind == "sha256":
                return {
                    "id": "ours",
                    "version": release["tag_name"],
                    "url": asset["browser_download_url"],
                    "sha256": value,
                }
    return None


async def async_releases(hass: HomeAssistant) -> list[dict[str, str]]:
    """Wersje do pobrania dla tego komputera; niedostępne źródło jest pomijane."""
    architecture = _DEB_ARCHITECTURES.get(platform.machine())
    if not architecture:
        return []
    found = await asyncio.gather(
        _async_ours(hass, architecture),
        _async_original(hass, "beta", architecture),
        _async_original(hass, "alpha", architecture),
        return_exceptions=True,
    )
    for item in found:
        if isinstance(item, BaseException):
            _LOGGER.warning("Cannot list radio firmware (%s)", type(item).__name__)
    return [item for item in found if isinstance(item, dict)]


def _write_firmware(data: bytes) -> None:
    FIRMWARE_FILE.parent.mkdir(parents=True, exist_ok=True)
    temporary = FIRMWARE_FILE.with_name("firmware.tmp")
    temporary.write_bytes(data)
    temporary.replace(FIRMWARE_FILE)


async def async_download_firmware(hass: HomeAssistant, release_id: str) -> None:
    """Pobiera wybraną wersję z listy, sprawdza sumę i zapisuje jak wgrany plik."""
    try:
        item = next((item for item in await async_releases(hass) if item["id"] == release_id), None)
        if item is None:
            raise RadioUsbError("radio_usb_download")
        data = await _async_get(hass, item["url"])
        if hashlib.sha256(data).hexdigest() != item["sha256"] or len(data) > _MAX_FIRMWARE:
            _LOGGER.warning("The downloaded firmware has a wrong checksum")
            raise RadioUsbError("radio_usb_download")
        await hass.async_add_executor_job(_write_firmware, data)
    except (aiohttp.ClientError, TimeoutError, OSError) as err:
        _LOGGER.warning("Cannot download the firmware (%s)", type(err).__name__)
        raise RadioUsbError("radio_usb_download") from err
    _LOGGER.info("Radio firmware %s %s downloaded", release_id, item["version"])


async def async_change_firmware(hass: HomeAssistant, version: str, file_id: str | None) -> None:
    """Zmiana wersji dodanego radia: stable, file (wgrany plik) albo pozycja z listy do pobrania."""
    if version == "file":
        if not file_id:
            raise RadioUsbError("radio_usb_file_missing")
        await async_save_firmware(hass, file_id)
    elif version != "stable":
        await async_download_firmware(hass, version)
    start_update(hass, "stable" if version == "stable" else "custom")

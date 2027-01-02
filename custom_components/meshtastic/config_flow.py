# SPDX-FileCopyrightText: 2024-2025 Pascal Brogle @broglep
#
# SPDX-License-Identifier: MIT

from __future__ import annotations

import re
import socket
from contextlib import suppress
from copy import deepcopy
from typing import TYPE_CHECKING

import homeassistant.helpers.config_validation as cv
import voluptuous as vol
from homeassistant import config_entries, data_entry_flow
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError, IntegrationError
from homeassistant.helpers.selector import (
    FileSelector,
    FileSelectorConfig,
    SelectOptionDict,
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)

from . import CONF_OPTION_WEB_CLIENT, CURRENT_CONFIG_VERSION_MINOR, radio_usb
from .aiomeshtastic import TcpConnection
from .aiomeshtastic.connection.errors import ClientApiPairingError
from .api import (
    MeshtasticApiClient,
)
from .const import (
    CONF_CONNECTION_BLUETOOTH_ADDRESS,
    CONF_CONNECTION_BLUETOOTH_PIN,
    CONF_CONNECTION_SERIAL_PORT,
    CONF_CONNECTION_TCP_HOST,
    CONF_CONNECTION_TCP_PORT,
    CONF_CONNECTION_TYPE,
    CONF_OPTION_ADD_ANOTHER_NODE,
    CONF_OPTION_FILTER_NODES,
    CONF_OPTION_NODE_GROUPS,
    CONF_OPTION_NODE,
    CONF_OPTION_NOTIFY_PLATFORM,
    CONF_OPTION_NOTIFY_PLATFORM_CHANNELS,
    CONF_OPTION_NOTIFY_PLATFORM_CHANNELS_DEFAULT,
    CONF_OPTION_NOTIFY_PLATFORM_NODES,
    CONF_OPTION_NOTIFY_PLATFORM_NODES_DEFAULT,
    CONF_OPTION_TCP_PROXY,
    CONF_OPTION_TCP_PROXY_ENABLE,
    CONF_OPTION_TCP_PROXY_ENABLE_DEFAULT,
    CONF_OPTION_TCP_PROXY_PASSWORD,
    CONF_OPTION_TCP_PROXY_PORT,
    CONF_OPTION_TCP_PROXY_PORT_DEFAULT,
    CONF_OPTION_WEB_CLIENT_ENABLE,
    CONF_OPTION_WEB_CLIENT_ENABLE_DEFAULT,
    CONF_OPTION_WEB_CLIENT_PORT,
    CONF_OPTION_WEB_CLIENT_PORT_DEFAULT,
    CONF_OPTION_FEATURES,
    CONF_OPTION_FEATURES_PANEL,
    CONF_OPTION_FEATURES_PANEL_DEFAULT,
    CONF_OPTION_FEATURES_STATS,
    CONF_OPTION_FEATURES_STATS_DEFAULT,
    CONF_OPTION_FEATURES_MODE,
    FEATURES_MODE_PANEL_AND_STATS,
    FEATURES_MODE_PANEL_ONLY,
    FEATURES_MODE_STATS_ONLY,
    FEATURES_MODES,
    CURRENT_CONFIG_VERSION_MAJOR,
    DOMAIN,
    LOGGER,
    ConfigOptionNotifyPlatformNodes,
    ConnectionType,
)
from .meshtastic_tcp.auth import PASSWORD_MAX_BYTES, PASSWORD_MIN_BYTES
from .helpers import device_config_entry_ids, node_identity_key
from .identity import node_signature

if TYPE_CHECKING:
    import asyncio
    from collections.abc import Mapping
    from typing import Any

    from habluetooth import BluetoothServiceInfo
    from homeassistant.components import zeroconf
    from homeassistant.components.usb import UsbServiceInfo
    from homeassistant.components.zeroconf import ZeroconfServiceInfo
    from homeassistant.helpers.service_info.hassio import HassioServiceInfo
    from homeassistant.config_entries import ConfigEntry, ConfigFlowResult
    from homeassistant.core import HomeAssistant
    from homeassistant.data_entry_flow import FlowResult

_LOGGER = LOGGER.getChild(__name__.removeprefix(f"{LOGGER.name}."))


def _step_user_data_connection_tcp_schema_factory(host: str = "", port: int | None = None) -> vol.Schema:
    return vol.Schema(
        {
            vol.Required(CONF_CONNECTION_TCP_HOST, default=host): cv.string,
            vol.Required(CONF_CONNECTION_TCP_PORT, default=port or TcpConnection.DEFAULT_TCP_PORT): cv.positive_int,
        }
    )


def _step_user_data_connection_bluetooth_schema_factory(address: str = "") -> vol.Schema:
    return vol.Schema(
        {
            vol.Required(CONF_CONNECTION_BLUETOOTH_ADDRESS, default=address): cv.string,
            # zapisany PIN nigdy nie wraca do formularza
            vol.Optional(CONF_CONNECTION_BLUETOOTH_PIN): TextSelector(
                TextSelectorConfig(type=TextSelectorType.PASSWORD, autocomplete="off")
            ),
        }
    )


def _read_bluetooth_input(errors: dict[str, str], user_input: dict[str, Any] | None) -> dict[str, Any] | None:
    """Dane formularza Bluetooth bez pustego PIN-u; błędny PIN trafia do errors."""
    if user_input is None:
        return None
    if not (pin := user_input.get(CONF_CONNECTION_BLUETOOTH_PIN, "").strip()):
        return {key: value for key, value in user_input.items() if key != CONF_CONNECTION_BLUETOOTH_PIN}
    if not re.fullmatch(r"[0-9]{6}", pin):
        errors[CONF_CONNECTION_BLUETOOTH_PIN] = "invalid_pin"
    return {**user_input, CONF_CONNECTION_BLUETOOTH_PIN: pin}


def _step_user_data_connection_serial_schema_factory(device: str = "") -> vol.Schema:
    return vol.Schema(
        {
            vol.Required(CONF_CONNECTION_SERIAL_PORT, default=device): cv.string,
        }
    )


NODE_SCHEMA = vol.Schema(
    {
        vol.Required(CONF_OPTION_NODE): cv.string,
        vol.Optional(CONF_OPTION_ADD_ANOTHER_NODE): cv.boolean,
    }
)


def _build_add_node_schema(
    options: dict[str, Any],
    nodes: dict[int, Any],
    node_selection_required: bool = True,  # noqa: FBT001, FBT002
) -> vol.Schema:
    already_selected_node_nums = [el["id"] for el in options[CONF_OPTION_FILTER_NODES]]
    selectable_nodes = {
        node_id: node_info for node_id, node_info in nodes.items() if node_id not in already_selected_node_nums
    }
    if not selectable_nodes:
        return vol.Schema({})

    selector_options = [
        SelectOptionDict(
            value=str(node_id),
            label=f"{node_info.get('user', {}).get('longName') or 'Unknown'} ({node_info.get('user', {}).get('id') or node_id})",
        )
        for node_id, node_info in sorted(
            selectable_nodes.items(),
            key=lambda el: el[1].get("isFavorite", False),
            reverse=True,
        )
    ]

    return vol.Schema(
        {
            vol.Required(CONF_OPTION_NODE)
            if node_selection_required
            else vol.Optional(CONF_OPTION_NODE): SelectSelector(SelectSelectorConfig(options=selector_options)),
            vol.Optional(CONF_OPTION_ADD_ANOTHER_NODE): cv.boolean,
        }
    )


def _signature_fields(node: Mapping[str, Any]) -> dict[str, str]:
    """Krótka nazwa i model zapamiętane we wpisie filtra — pozwalają rozpoznać węzeł po zmianie numeru bez klucza."""
    sig = node_signature(node)
    return {"short_name": sig[1], "hw_model": sig[2]} if sig else {}


def _build_notify_platform_schema(
    options: dict[str, Any],
) -> vol.Schema:
    node_selector = SelectSelector(
        SelectSelectorConfig(
            options=[str(v) for v in ConfigOptionNotifyPlatformNodes],
            translation_key="option_notify_platform_node_selector",
        )
    )

    return vol.Schema(
        {
            vol.Required(
                CONF_OPTION_NOTIFY_PLATFORM_CHANNELS,
                default=options.get(CONF_OPTION_NOTIFY_PLATFORM_CHANNELS, CONF_OPTION_NOTIFY_PLATFORM_CHANNELS_DEFAULT),
            ): cv.boolean,
            vol.Required(
                CONF_OPTION_NOTIFY_PLATFORM_NODES,
                default=options.get(CONF_OPTION_NOTIFY_PLATFORM_NODES, CONF_OPTION_NOTIFY_PLATFORM_NODES_DEFAULT),
            ): node_selector,
        }
    )


def _mode_to_features(mode: str) -> dict[str, bool]:
    """Wariant „Trybu pracy” → zapisywane opcje panel/stats."""
    return {
        CONF_OPTION_FEATURES_PANEL: mode != FEATURES_MODE_STATS_ONLY,
        CONF_OPTION_FEATURES_STATS: mode != FEATURES_MODE_PANEL_ONLY,
    }


def _features_mode_selector() -> SelectSelector:
    """
    Wybór trybu jako lista opcji z opisami (przyciski radiowe).

    Wcześniej były to dwa gołe przełączniki bez wyjaśnienia, co każda część
    robi. Etykiety wariantów i szczegółowe opisy są w tłumaczeniach
    (selector.option_features_mode_selector oraz opis kroku).
    """
    return SelectSelector(
        SelectSelectorConfig(
            options=list(FEATURES_MODES),
            mode=SelectSelectorMode.LIST,
            translation_key="option_features_mode_selector",
            sort=False,
        )
    )


def _build_meshtastic_web_schema(
    options: dict[str, Any],
) -> vol.Schema:
    return vol.Schema(
        {
            vol.Required(
                CONF_OPTION_WEB_CLIENT_ENABLE,
                default=options.get(CONF_OPTION_WEB_CLIENT_ENABLE, CONF_OPTION_WEB_CLIENT_ENABLE_DEFAULT),
            ): cv.boolean,
            vol.Required(
                CONF_OPTION_WEB_CLIENT_PORT,
                default=options.get(CONF_OPTION_WEB_CLIENT_PORT, CONF_OPTION_WEB_CLIENT_PORT_DEFAULT),
            ): cv.positive_int,
        }
    )


# zastępuje w formularzu zapisane hasło, żeby nie trafiało do przeglądarki
_PASSWORD_UNCHANGED = "__**password_not_changed**__"  # noqa: S105


def _resolve_proxy_password(proxy: dict[str, Any], kept: str | None) -> tuple[dict[str, Any], str | None]:
    """Opcje proxy z właściwym hasłem i ewentualny błąd pola; puste pole znaczy bez hasła."""
    password = proxy.get(CONF_OPTION_TCP_PROXY_PASSWORD)
    proxy = {key: value for key, value in proxy.items() if key != CONF_OPTION_TCP_PROXY_PASSWORD}
    if not password:
        return proxy, None
    if password == _PASSWORD_UNCHANGED:
        if not kept:
            return proxy, "password_missing"
        password = kept
    valid = PASSWORD_MIN_BYTES <= len(password.encode()) <= PASSWORD_MAX_BYTES
    return {**proxy, CONF_OPTION_TCP_PROXY_PASSWORD: password}, None if valid else "password_length"


def _proxy_password_field(options: dict[str, Any]) -> dict[Any, Any]:
    suggested = _PASSWORD_UNCHANGED if options.get(CONF_OPTION_TCP_PROXY_PASSWORD) else ""
    return {
        vol.Optional(CONF_OPTION_TCP_PROXY_PASSWORD, description={"suggested_value": suggested}): TextSelector(
            TextSelectorConfig(type=TextSelectorType.PASSWORD, autocomplete="new-password")
        )
    }


def _build_meshtastic_tcp_schema(
    options: dict[str, Any],
) -> vol.Schema:
    return vol.Schema(
        {
            vol.Required(
                CONF_OPTION_TCP_PROXY_ENABLE,
                default=options.get(CONF_OPTION_TCP_PROXY_ENABLE, CONF_OPTION_TCP_PROXY_ENABLE_DEFAULT),
            ): cv.boolean,
            vol.Required(
                CONF_OPTION_TCP_PROXY_PORT,
                default=options.get(CONF_OPTION_TCP_PROXY_PORT, CONF_OPTION_TCP_PROXY_PORT_DEFAULT),
            ): cv.positive_int,
            **_proxy_password_field(options),
        }
    )

async def validate_web_client_port(hass: HomeAssistant, config_entry: ConfigEntry | None, data: dict[str, Any]) -> bool:
    if not data.get(CONF_OPTION_WEB_CLIENT, {}).get(CONF_OPTION_WEB_CLIENT_ENABLE, CONF_OPTION_WEB_CLIENT_ENABLE_DEFAULT):
        return True

    if config_entry is None:
        other_active_entries = hass.config_entries.async_entries(DOMAIN, include_ignore=False, include_disabled=False)
    else:
        other_active_entries = [
            e
            for e in hass.config_entries.async_entries(DOMAIN, include_ignore=False, include_disabled=False)
            if e.entry_id != config_entry.entry_id
        ]
    other_web_clients = [e.options.get(CONF_OPTION_WEB_CLIENT, {}) for e in other_active_entries]

    other_ports = {
        c.get(CONF_OPTION_WEB_CLIENT_PORT, CONF_OPTION_WEB_CLIENT_PORT_DEFAULT)
        for c in other_web_clients
        if c.get(CONF_OPTION_WEB_CLIENT_ENABLE, CONF_OPTION_WEB_CLIENT_ENABLE_DEFAULT)
    }

    port = data[CONF_OPTION_WEB_CLIENT].get(CONF_OPTION_WEB_CLIENT_PORT, CONF_OPTION_WEB_CLIENT_PORT_DEFAULT)
    if port in other_ports:
        return False

    port_changed = config_entry is None or port != config_entry.options.get(CONF_OPTION_WEB_CLIENT, {}).get(
        CONF_OPTION_WEB_CLIENT_PORT, CONF_OPTION_WEB_CLIENT_PORT_DEFAULT
    )
    if port_changed:
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                if s.connect_ex(("localhost", port)) == 0:
                    return False
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Failed to validate web client port", exc_info=True)

    return True


async def validate_input_for_connection(
    hass: HomeAssistant, data: dict[str, Any], *, no_nodes: bool = False, replace_bluetooth_bond: bool = False
) -> tuple[Mapping[str, Any], Mapping[int, Mapping[str, Any]]]:
    try:
        async with MeshtasticApiClient(
            data,
            hass=hass,
            config_entry_id=None,
            no_nodes=no_nodes,
            replace_bluetooth_bond=replace_bluetooth_bond,
        ) as client:
            gateway_node = await client.async_get_own_node()
            nodes = await client.async_get_all_nodes()
            nodes = {
                node_id: node_info
                for node_id, node_info in nodes.items()
                if node_info.get("user", {}).get("hwModel") != "UNSET"
            }
            return gateway_node, nodes
    except IntegrationError as e:
        _LOGGER.warning("Failed to connect to meshtastic device", exc_info=True)
        if isinstance(e.__cause__, ClientApiPairingError):
            raise PairingFailedError from e
        raise CannotConnectError from e


async def validate_tcp_proxy_port(hass: HomeAssistant, config_entry: ConfigEntry | None, data: dict[str, Any]) -> bool:
    if not data.get(CONF_OPTION_TCP_PROXY, {}).get(CONF_OPTION_TCP_PROXY_ENABLE, CONF_OPTION_TCP_PROXY_ENABLE_DEFAULT):
        return True

    if config_entry is None:
        other_active_entries = hass.config_entries.async_entries(DOMAIN, include_ignore=False, include_disabled=False)
    else:
        other_active_entries = [
            e
            for e in hass.config_entries.async_entries(DOMAIN, include_ignore=False, include_disabled=False)
            if e.entry_id != config_entry.entry_id
        ]
    other_tcp_proxies = [e.options.get(CONF_OPTION_TCP_PROXY, {}) for e in other_active_entries]

    other_ports = {
        c.get(CONF_OPTION_TCP_PROXY_PORT, CONF_OPTION_TCP_PROXY_PORT_DEFAULT)
        for c in other_tcp_proxies
        if c.get(CONF_OPTION_TCP_PROXY_ENABLE, CONF_OPTION_TCP_PROXY_ENABLE_DEFAULT)
    }

    port = data[CONF_OPTION_TCP_PROXY].get(CONF_OPTION_TCP_PROXY_PORT, CONF_OPTION_TCP_PROXY_PORT_DEFAULT)
    if port in other_ports:
        return False

    port_changed = config_entry is None or port != config_entry.options.get(CONF_OPTION_TCP_PROXY, {}).get(
        CONF_OPTION_TCP_PROXY_PORT, CONF_OPTION_TCP_PROXY_PORT_DEFAULT
    )
    if port_changed:
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                if s.connect_ex(("localhost", port)) == 0:
                    return False
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Failed to validate tcp proxy port", exc_info=True)
            return False

    return True


class ConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = CURRENT_CONFIG_VERSION_MAJOR
    MINOR_VERSION = CURRENT_CONFIG_VERSION_MINOR

    def __init__(self) -> None:
        self._bluetooth_discovery_info: BluetoothServiceInfo | None = None
        self._zeroconf_discovery_info: ZeroconfServiceInfo | None = None
        self._usb_discovery_info: UsbServiceInfo | None = None
        self.user_input_from_step_user: dict = None
        self.data = {}
        self.options = {}

        self._load_nodes_task: asyncio.Task | None = None
        # czy krok wyboru węzłów ma dociągnąć pełną bazę (połączenie bez węzłów)
        self._load_nodes_on_node_step = False

        # MT_SW_Radio_USB: instalacja dodatku w tle
        self._radio_usb_task: asyncio.Task | None = None
        self._radio_usb_host: str | None = None
        self._radio_usb_error: str | None = None
        self._radio_usb_options: dict[str, str] | None = None
        self._radio_usb_custom_shown = False
        self._radio_usb_file_done = False

    async def _handle_connection_user_input(
        self, errors: dict[str, str], user_input: dict[str, Any] | None = None, *, no_full_load: bool = False
    ) -> ConfigFlowResult | None:
        try:
            # Wpisane dane zostają w formularzu także po nieudanym połączeniu.
            # PIN z wcześniejszej próby nie może zostać po wyczyszczeniu pola
            self.data.pop(CONF_CONNECTION_BLUETOOTH_PIN, None)
            self.data.update(user_input)
            data = dict(self.data)
            gateway_node, nodes = await validate_input_for_connection(
                self.hass,
                data,
                no_nodes=no_full_load,
                replace_bluetooth_bond=CONF_CONNECTION_BLUETOOTH_PIN in user_input,
            )
        except CannotConnectError as e:
            errors["base"] = e.form_error
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Unexpected exception", exc_info=True)
            errors["base"] = "unknown"
        else:
            # Checks that the device is actually unique, otherwise abort
            await self.async_set_unique_id(str(gateway_node["num"]))
            # znana bramka dodana inną drogą: nie dopisujemy nowego adresu do starych ustawień
            updates = user_input
            existing = self.hass.config_entries.async_entry_for_domain_unique_id(DOMAIN, str(gateway_node["num"]))
            if existing and existing.data.get(CONF_CONNECTION_TYPE) != self.data.get(CONF_CONNECTION_TYPE):
                connection_keys = (
                    CONF_CONNECTION_TCP_HOST,
                    CONF_CONNECTION_TCP_PORT,
                    CONF_CONNECTION_BLUETOOTH_ADDRESS,
                    CONF_CONNECTION_BLUETOOTH_PIN,
                    CONF_CONNECTION_SERIAL_PORT,
                )
                updates = {key: value for key, value in (user_input or {}).items() if key not in connection_keys}
            # ponowna konfiguracja z pustym polem usuwa zapisany PIN
            if (
                existing
                and self.source == config_entries.SOURCE_RECONFIGURE
                and self.data[CONF_CONNECTION_TYPE] == ConnectionType.BLUETOOTH.value
                and CONF_CONNECTION_BLUETOOTH_PIN not in user_input
                and CONF_CONNECTION_BLUETOOTH_PIN in existing.data
            ):
                self.hass.config_entries.async_update_entry(
                    existing,
                    data={k: v for k, v in existing.data.items() if k != CONF_CONNECTION_BLUETOOTH_PIN},
                )
                self.hass.config_entries.async_schedule_reload(existing.entry_id)
            self._abort_if_unique_id_configured(updates=updates)

            self.gateway_node = gateway_node
            self.nodes = nodes
            self.options = {CONF_OPTION_FILTER_NODES: []}
            self._load_nodes_on_node_step = no_full_load

            # Najpierw tryb pracy — od niego zależy, czy wybór węzłów ma sens.
            return await self.async_step_features()

        return None

    async def _handle_bluetooth_user_input(
        self, errors: dict[str, str], user_input: dict[str, Any]
    ) -> ConfigFlowResult | None:
        """Przy ponownej konfiguracji z PIN-em zatrzymaj na czas parowania bramkę, bo sama łączy się z radiem."""
        unloaded = False
        entry_id = self.context.get("entry_id")
        if self.source == config_entries.SOURCE_RECONFIGURE and CONF_CONNECTION_BLUETOOTH_PIN in user_input:
            entry = self.hass.config_entries.async_get_entry(entry_id)
            async with entry.setup_lock:
                pass  # trwającego uruchamiania nie da się przerwać
            with suppress(config_entries.OperationNotAllowed):
                unloaded = await self.hass.config_entries.async_unload(entry_id)
            if not unloaded:
                errors["base"] = "reconfigure_not_possible"
                return None
        try:
            return await self._handle_connection_user_input(errors, user_input)
        finally:
            if unloaded:
                self.hass.config_entries.async_schedule_reload(entry_id)

    async def async_step_user(
        self,
        user_input: dict[str, Any] | None = None,  # noqa: ARG002
    ) -> FlowResult:
        return self.async_show_menu(
            step_id="user", menu_options=["manual_tcp", "manual_bluetooth", "manual_serial", "radio_usb"]
        )

    @callback
    def async_remove(self) -> None:
        """Okno zamknięte: HA przerywa zadanie; bez dodanego radia zatrzymujemy też dodatek."""
        if self._radio_usb_options is None or any(
            radio_usb.is_own_host(entry.data.get(CONF_CONNECTION_TCP_HOST))
            for entry in self.hass.config_entries.async_entries(DOMAIN, include_ignore=False)
        ):
            return
        self.hass.async_create_task(radio_usb.async_stop(self.hass))

    async def async_step_radio_usb(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Radio USB obsługiwane przez dodatek: wybór modelu i wersji, instalacja i oczekiwanie na radio."""
        if not radio_usb.supported(self.hass):
            return self.async_abort(reason="radio_usb_no_supervisor")
        # Już dodane: nie sprawdzamy portu, żeby nie rozłączyć działającego połączenia.
        if any(
            radio_usb.is_own_host(entry.data.get(CONF_CONNECTION_TCP_HOST))
            for entry in self.hass.config_entries.async_entries(DOMAIN, include_ignore=False)
        ):
            return self.async_abort(reason="already_configured")
        if self._radio_usb_task is None:
            if user_input is None:
                return await self._async_radio_usb_form()
            self._radio_usb_options = user_input
            if user_input["device"] == "custom" and not self._radio_usb_custom_shown:
                return await self.async_step_radio_usb_custom()
            if user_input["firmware"] == "custom" and not self._radio_usb_file_done:
                return await self.async_step_radio_usb_firmware()
            self._radio_usb_custom_shown = False
            self._radio_usb_file_done = False
            self._radio_usb_error = None
            # eager_start=False: krok postępu musi być pokazany, zanim zadanie się skończy
            self._radio_usb_task = self.hass.async_create_task(
                radio_usb.async_prepare(self.hass, user_input["device"], user_input["firmware"]), eager_start=False
            )
        if not self._radio_usb_task.done():
            return self.async_show_progress(
                step_id="radio_usb",
                progress_action="radio_usb_install",
                progress_task=self._radio_usb_task,
            )

        task, self._radio_usb_task = self._radio_usb_task, None
        try:
            self._radio_usb_host = task.result()
        except radio_usb.RadioUsbError as err:
            self._radio_usb_error = err.reason
            if err.reason == "radio_usb_no_radio" and self._radio_usb_options["device"] == "custom":
                self._radio_usb_error = "radio_usb_custom_failed"
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Unexpected exception", exc_info=True)
            self._radio_usb_error = "unknown"
        else:
            return self.async_show_progress_done(next_step_id="radio_usb_connect")
        return self.async_show_progress_done(next_step_id="radio_usb")

    async def async_step_radio_usb_custom(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Przykład własnego pliku radio.yaml przed uruchomieniem."""
        if user_input is None:
            return self.async_show_form(
                step_id="radio_usb_custom",
                data_schema=vol.Schema({}),
                description_placeholders={"folder": await radio_usb.async_config_folder(self.hass)},
            )
        self._radio_usb_custom_shown = True
        return await self.async_step_radio_usb(self._radio_usb_options)

    async def async_step_radio_usb_firmware(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Wgranie własnego oprogramowania radia; bez nowego pliku zostaje poprzednio wgrany."""
        errors: dict[str, str] = {}
        have_file = await radio_usb.async_has_firmware(self.hass)
        if user_input is not None:
            try:
                if file_id := user_input.get("firmware_file"):
                    await radio_usb.async_save_firmware(self.hass, file_id)
                elif not have_file:
                    raise radio_usb.RadioUsbError("radio_usb_file_missing")
            except radio_usb.RadioUsbError as err:
                errors["base"] = err.reason
            else:
                self._radio_usb_file_done = True
                return await self.async_step_radio_usb(self._radio_usb_options)
        key = vol.Optional("firmware_file") if have_file else vol.Required("firmware_file")
        return self.async_show_form(
            step_id="radio_usb_firmware",
            data_schema=vol.Schema({key: FileSelector(FileSelectorConfig(accept=".deb,application/octet-stream,*"))}),
            errors=errors,
        )

    async def _async_radio_usb_form(self) -> FlowResult:
        """Okno wyboru; po błędzie to samo z komunikatem i poprzednim wyborem."""
        current = self._radio_usb_options or await radio_usb.async_current_options(self.hass)
        fields = {}
        for key, values in (("device", radio_usb.DEVICES), ("firmware", radio_usb.FIRMWARES)):
            default = current.get(key) if current.get(key) in values else values[0]
            fields[vol.Required(key, default=default)] = SelectSelector(
                SelectSelectorConfig(
                    options=list(values), mode=SelectSelectorMode.DROPDOWN, translation_key=f"radio_usb_{key}"
                )
            )
        return self.async_show_form(
            step_id="radio_usb",
            data_schema=vol.Schema(fields),
            errors={"base": self._radio_usb_error} if self._radio_usb_error else None,
        )

    async def async_step_radio_usb_connect(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        errors: dict[str, str] = {}
        self.data = {CONF_CONNECTION_TYPE: ConnectionType.TCP.value}
        res = await self._handle_connection_user_input(
            errors,
            {CONF_CONNECTION_TCP_HOST: self._radio_usb_host, CONF_CONNECTION_TCP_PORT: radio_usb.PORT},
        )
        if res is not None:
            return res
        self._radio_usb_error = errors.get("base", "cannot_connect")
        return await self.async_step_radio_usb()

    async def async_step_hassio(self, discovery_info: HassioServiceInfo) -> ConfigFlowResult:
        """Ogłoszenie uruchomionego dodatku MT_SW_Radio_USB (np. zainstalowanego ręcznie)."""
        if not radio_usb.is_own_addon(discovery_info.slug):
            return self.async_abort(reason="not_meshtastic_device")
        host = radio_usb.hostname_from_slug(discovery_info.slug)
        # Bez łączenia się z radiem: ma jedno miejsce dla klienta.
        if any(
            entry.data.get(CONF_CONNECTION_TCP_HOST) == host
            for entry in self.hass.config_entries.async_entries(DOMAIN, include_disabled=True, include_ignore=True)
        ):
            return self.async_abort(reason="already_configured")
        if self._async_in_progress(include_uninitialized=True):
            return self.async_abort(reason="already_in_progress")
        await self.async_set_unique_id(discovery_info.slug)
        self._abort_if_unique_id_configured()
        self._radio_usb_host = host
        self.context["title_placeholders"] = {"name": radio_usb.ADDON_NAME}
        return await self.async_step_radio_usb_confirm()

    async def async_step_radio_usb_confirm(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            return await self.async_step_radio_usb_connect()
        return self.async_show_form(step_id="radio_usb_confirm", data_schema=vol.Schema({}))

    async def async_step_manual_tcp(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        self.data[CONF_CONNECTION_TYPE] = ConnectionType.TCP.value
        errors: dict[str, str] = {}
        if user_input is not None:
            res = await self._handle_connection_user_input(errors, user_input)
            if res is not None:
                return res

        # Show the form for step 1 with the user/host/pass as defined in STEP_USER_DATA_SCHEMA
        return self.async_show_form(
            step_id="manual_tcp",
            data_schema=_step_user_data_connection_tcp_schema_factory(
                self.data.get(CONF_CONNECTION_TCP_HOST), self.data.get(CONF_CONNECTION_TCP_PORT)
            ),
            errors=errors,
        )

    async def async_step_manual_bluetooth(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        self.data[CONF_CONNECTION_TYPE] = ConnectionType.BLUETOOTH.value
        errors: dict[str, str] = {}
        user_input = _read_bluetooth_input(errors, user_input)
        if user_input is not None and not errors:
            res = await self._handle_bluetooth_user_input(errors, user_input)
            if res is not None:
                return res

        return self.async_show_form(
            step_id="manual_bluetooth",
            data_schema=_step_user_data_connection_bluetooth_schema_factory(
                self.data.get(CONF_CONNECTION_BLUETOOTH_ADDRESS)
            ),
            errors=errors,
        )

    async def async_step_manual_serial(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        self.data[CONF_CONNECTION_TYPE] = ConnectionType.SERIAL.value
        errors: dict[str, str] = {}
        if user_input is not None:
            res = await self._handle_connection_user_input(errors, user_input)
            if res is not None:
                return res

        return self.async_show_form(
            step_id="manual_serial",
            data_schema=_step_user_data_connection_serial_schema_factory(self.data.get(CONF_CONNECTION_SERIAL_PORT)),
            errors=errors,
        )

    async def async_step_bluetooth(self, discovery_info: BluetoothServiceInfo) -> ConfigFlowResult:
        self._bluetooth_discovery_info = discovery_info

        self.data = {
            CONF_CONNECTION_TYPE: ConnectionType.BLUETOOTH.value,
            CONF_CONNECTION_BLUETOOTH_ADDRESS: self._bluetooth_discovery_info.address,
        }

        all_entries = self.hass.config_entries.async_entries(DOMAIN, include_disabled=True, include_ignore=True)
        matching_entry = next(
            (
                c
                for c in all_entries
                if c.data.get(CONF_CONNECTION_TYPE) == self.data[CONF_CONNECTION_TYPE]
                and c.data.get(CONF_CONNECTION_BLUETOOTH_ADDRESS) == self.data[CONF_CONNECTION_BLUETOOTH_ADDRESS]
            ),
            None,
        )
        if matching_entry:
            # extract unique id from existing config entry (so that we don't need to connect to node to get node id
            # and might be interrupting the connection)
            await self.async_set_unique_id(matching_entry.unique_id)
        else:
            await self.async_set_unique_id(discovery_info.address)

        self._abort_if_unique_id_configured()

        return await self.async_step_discovery_bluetooth_confirm()

    async def async_step_discovery_bluetooth_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        title = f"{self._bluetooth_discovery_info.name} ({self._bluetooth_discovery_info.address})"
        errors: dict[str, str] = {}

        self.context["title_placeholders"] = {
            "name": title,
        }

        user_input = _read_bluetooth_input(errors, user_input)
        if user_input is not None and not errors:
            res = await self._handle_connection_user_input(errors, user_input)
            if res is not None:
                return res

        return self.async_show_form(
            step_id="discovery_bluetooth_confirm",
            data_schema=_step_user_data_connection_bluetooth_schema_factory(
                self.data.get(CONF_CONNECTION_BLUETOOTH_ADDRESS)
            ),
            description_placeholders=self.context["title_placeholders"],
            errors=errors,
        )

    async def async_step_zeroconf(self, discovery_info: zeroconf.ZeroconfServiceInfo) -> ConfigFlowResult:
        self._zeroconf_discovery_info = discovery_info
        if discovery_info.type == "_http._tcp.local." and discovery_info.name != "Meshtastic._http._tcp.local.":
            return self.async_abort(reason="not_meshtastic_device")

        if discovery_info.type == "_meshtastic._tcp.local.":
            port = discovery_info.port or TcpConnection.DEFAULT_TCP_PORT
        else:
            port = TcpConnection.DEFAULT_TCP_PORT

        self.data = {
            CONF_CONNECTION_TYPE: ConnectionType.TCP.value,
            CONF_CONNECTION_TCP_HOST: discovery_info.host,
            CONF_CONNECTION_TCP_PORT: port,
        }

        all_entries = self.hass.config_entries.async_entries(DOMAIN, include_disabled=True, include_ignore=True)
        matching_entry = next(
            (
                c
                for c in all_entries
                if c.data.get(CONF_CONNECTION_TYPE) == self.data[CONF_CONNECTION_TYPE]
                and c.data.get(CONF_CONNECTION_TCP_HOST) == self.data[CONF_CONNECTION_TCP_HOST]
            ),
            None,
        )
        if matching_entry:
            # extract unique id from existing config entry (so that we don't need to connect to node to get node id
            # and might be interrupting the connection)
            await self.async_set_unique_id(matching_entry.unique_id)
        else:
            # Zmiana adresu IP: radio ogłasza się z innego hosta, ale w ogłoszeniu mDNS jest jego identyfikator
            # („!xxxxxxxx” = numer węzła). Jeśli pasuje do istniejącego wpisu, tylko aktualizujemy jego adres
            # zamiast proponować drugie, zdublowane urządzenie.
            known_entry = self._entry_for_announced_node(all_entries, discovery_info)
            if known_entry is not None:
                await self.async_set_unique_id(known_entry.unique_id)
                self._abort_if_unique_id_configured(updates={CONF_CONNECTION_TCP_HOST: discovery_info.host})
            await self.async_set_unique_id(discovery_info.host)

        self._abort_if_unique_id_configured()

        return await self.async_step_discovery_zeroconf_confirm()

    @staticmethod
    def _entry_for_announced_node(entries: list[Any], discovery_info: Any) -> Any | None:
        """Wpis TCP, którego numer węzła zgadza się z identyfikatorem w ogłoszeniu mDNS (albo None)."""
        try:
            raw = (discovery_info.properties or {}).get("id")
            if isinstance(raw, bytes):
                raw = raw.decode("utf-8", "ignore")
            raw = str(raw or "").strip().lstrip("!")
            if len(raw) != 8:
                return None
            num = str(int(raw, 16))
        except (TypeError, ValueError):
            return None
        return next(
            (
                entry
                for entry in entries
                if entry.unique_id == num and entry.data.get(CONF_CONNECTION_TYPE) == ConnectionType.TCP.value
            ),
            None,
        )

    async def async_step_discovery_zeroconf_confirm(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        title = self._zeroconf_discovery_info.host
        errors: dict[str, str] = {}

        self.context["title_placeholders"] = {
            "name": title,
        }

        if user_input is not None:
            res = await self._handle_connection_user_input(errors, user_input)
            if res is not None:
                return res

        return self.async_show_form(
            step_id="discovery_zeroconf_confirm",
            data_schema=_step_user_data_connection_tcp_schema_factory(
                host=self.data.get(CONF_CONNECTION_TCP_HOST, ""),
                port=self.data.get(CONF_CONNECTION_TCP_PORT, None),
            ),
            description_placeholders=self.context["title_placeholders"],
            errors=errors,
        )

    async def async_step_usb(self, discovery_info: UsbServiceInfo) -> ConfigFlowResult:
        self._usb_discovery_info = discovery_info

        self.data = {
            CONF_CONNECTION_TYPE: ConnectionType.SERIAL.value,
            CONF_CONNECTION_SERIAL_PORT: discovery_info.device,
        }

        all_entries = self.hass.config_entries.async_entries(DOMAIN, include_disabled=True, include_ignore=True)
        matching_entry = next(
            (
                c
                for c in all_entries
                if c.data.get(CONF_CONNECTION_TYPE) == self.data[CONF_CONNECTION_TYPE]
                and (c.data.get(CONF_CONNECTION_SERIAL_PORT) == self.data[CONF_CONNECTION_SERIAL_PORT])
            ),
            None,
        )
        if matching_entry:
            # extract unique id from existing config entry (so that we don't need to connect to node to get node id
            # and might be interrupting the connection)
            await self.async_set_unique_id(matching_entry.unique_id)
        else:
            await self.async_set_unique_id(discovery_info.device)

        self._abort_if_unique_id_configured()

        return await self.async_step_discovery_usb_confirm()

    async def async_step_discovery_usb_confirm(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        names = (self._usb_discovery_info.manufacturer, self._usb_discovery_info.description)
        device_name = " ".join(name for name in names if name) or "USB"
        title = f"{device_name} ({self._usb_discovery_info.device})"
        errors: dict[str, str] = {}

        self.context["title_placeholders"] = {
            "name": title,
        }

        if user_input is not None:
            res = await self._handle_connection_user_input(errors, user_input)
            if res is not None:
                return res

        return self.async_show_form(
            step_id="discovery_usb_confirm",
            data_schema=_step_user_data_connection_serial_schema_factory(
                device=self.data.get(CONF_CONNECTION_SERIAL_PORT, ""),
            ),
            description_placeholders=self.context["title_placeholders"],
            errors=errors,
        )

    async def async_step_features(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Tryb pracy: panel i/lub statystyki — z opisem, co każda część daje."""
        if user_input is not None:
            mode = user_input.get(CONF_OPTION_FEATURES_MODE, FEATURES_MODE_PANEL_AND_STATS)
            features = _mode_to_features(mode)
            self.options[CONF_OPTION_FEATURES] = features
            if features[CONF_OPTION_FEATURES_STATS]:
                return await self.async_step_node(
                    user_input=None, load_nodes=self._load_nodes_on_node_step
                )
            # bez statystyk nie ma encji, więc wybór węzłów i encji powiadomień odpada
            return await self.async_step_web_client()

        schema = vol.Schema(
            {
                vol.Required(
                    CONF_OPTION_FEATURES_MODE, default=FEATURES_MODE_PANEL_AND_STATS
                ): _features_mode_selector(),
            }
        )
        return self.async_show_form(step_id="features", data_schema=schema)

    async def async_step_node(
        self, user_input: dict[str, Any] | None = None, *, load_nodes: bool = False
    ) -> FlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            node_id = int(user_input[CONF_OPTION_NODE])
            if node_id not in self.nodes:
                errors["base"] = "invalid_node"

            if not errors:
                self.options[CONF_OPTION_FILTER_NODES].append(
                    {
                        "id": node_id,
                        "name": self.nodes[node_id]["user"]["longName"],
                        "identity_key": node_identity_key(node_id, self.nodes[node_id]),
                        **_signature_fields(self.nodes[node_id]),
                    }
                )
                if not user_input.get(CONF_OPTION_ADD_ANOTHER_NODE, False):
                    return await self.async_step_notify_platform()
        elif load_nodes:
            _, self.nodes = await validate_input_for_connection(self.hass, self.data, no_nodes=False)

        schema = _build_add_node_schema(self.options, self.nodes)
        if not schema.schema:
            # nie ma już węzłów do dodania — pusty formularz kończył się błędem
            return await self.async_step_notify_platform()
        return self.async_show_form(step_id="node", data_schema=schema, errors=errors)

    async def async_step_notify_platform(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            self.options[CONF_OPTION_NOTIFY_PLATFORM] = user_input
            return await self.async_step_web_client()

        schema = _build_notify_platform_schema(user_input or {})
        return self.async_show_form(step_id="notify_platform", data_schema=schema, errors=errors)

    async def async_step_web_client(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            if not await validate_web_client_port(self.hass, None, {CONF_OPTION_WEB_CLIENT: user_input}):
                errors[CONF_OPTION_WEB_CLIENT_PORT] = "port_in_use"

            if not errors:
                self.options[CONF_OPTION_WEB_CLIENT] = user_input
                return await self.async_step_tcp_proxy()

        schema = _build_meshtastic_web_schema(user_input or {})
        return self.async_show_form(step_id="web_client", data_schema=schema, errors=errors)

    async def async_step_tcp_proxy(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            kept = self.options.get(CONF_OPTION_TCP_PROXY, {}).get(CONF_OPTION_TCP_PROXY_PASSWORD)
            user_input, password_error = _resolve_proxy_password(user_input, kept)
            # hasło zostaje na wypadek ponownego pokazania formularza
            self.options[CONF_OPTION_TCP_PROXY] = user_input
            if password_error:
                errors[CONF_OPTION_TCP_PROXY_PASSWORD] = password_error
            if not await validate_tcp_proxy_port(self.hass, None, {CONF_OPTION_TCP_PROXY: user_input}):
                errors[CONF_OPTION_TCP_PROXY_PORT] = "port_in_use"

            if not errors:
                return await self._finish_steps()

        schema = _build_meshtastic_tcp_schema(user_input or {})
        return self.async_show_form(step_id="tcp_proxy", data_schema=schema, errors=errors)

    async def _finish_steps(self) -> ConfigFlowResult:
        return self.async_create_entry(
            title=self.gateway_node["user"]["longName"], data=self.data, options=self.options
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlowHandler:
        return OptionsFlowHandler(config_entry)

    async def async_step_reconfigure(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        config_entry = self.hass.config_entries.async_get_entry(self.context.get("entry_id"))

        self.data.update(config_entry.data)
        connection_type = config_entry.data[CONF_CONNECTION_TYPE]
        if connection_type == ConnectionType.TCP.value:
            return await self.async_step_manual_tcp()
        if connection_type == ConnectionType.BLUETOOTH.value:
            return await self.async_step_manual_bluetooth()
        if connection_type == ConnectionType.SERIAL.value:
            return await self.async_step_manual_serial()
        return self.async_abort(reason="invalid_connection_type")


class CannotConnectError(HomeAssistantError):
    form_error = "cannot_connect"


class PairingFailedError(CannotConnectError):
    """Radio nie sparowało się z wpisanym PIN-em."""

    form_error = "pairing_failed"


NO_AREA = "_none"


class OptionsFlowHandler(config_entries.OptionsFlow):
    """
    Opcje integracji: włączone części, urządzenia i obszary (tylko zbieranie danych), ustawienia części.

    Każde okno zapisuje od razu i wraca do swojego menu.
    """

    def __init__(self, config_entry: config_entries.ConfigEntry) -> None:  # noqa: ARG002
        self._num: int | None = None
        self._area_id: str | None = None
        self._remove: set[int] = set()
        self._remove_back = "devices"

    # --- pomocnicze -------------------------------------------------------

    def _t(self, pl: str, en: str) -> str:
        return pl if (self.hass.config.language or "").lower().startswith("pl") else en

    def _option(self, key: str) -> dict[str, Any]:
        return dict(self.config_entry.options.get(key) or {})

    def _save(self, key: str, value: Any) -> None:
        self.hass.config_entries.async_update_entry(
            self.config_entry, options={**self.config_entry.options, key: value}
        )

    def _tracked(self) -> list[dict[str, Any]]:
        return [dict(el) for el in self.config_entry.options.get(CONF_OPTION_FILTER_NODES, [])]

    @staticmethod
    def _checklist(options: list[SelectOptionDict]) -> SelectSelector:
        return SelectSelector(SelectSelectorConfig(options=options, multiple=True, mode=SelectSelectorMode.LIST))

    @staticmethod
    def _dropdown(options: list[SelectOptionDict]) -> SelectSelector:
        return SelectSelector(SelectSelectorConfig(options=options, mode=SelectSelectorMode.DROPDOWN))

    @staticmethod
    def _choice(options: list[SelectOptionDict]) -> SelectSelector:
        return SelectSelector(SelectSelectorConfig(options=options, mode=SelectSelectorMode.LIST))

    def _device(self, num: int) -> Any | None:
        from .groups import device_for_node  # noqa: PLC0415

        return device_for_node(self.hass, self.config_entry, num)

    def _node_name(self, num: int) -> str:
        device = self._device(num)
        el = next((e for e in self._tracked() if e["id"] == num), {})
        return (device.name_by_user if device is not None else None) or el.get("name") or f"!{num:08x}"

    def _node_area_id(self, num: int) -> str | None:
        device = self._device(num)
        if device is not None:
            return device.area_id
        # urządzenie jeszcze nie powstało — obszar czeka na jego utworzenie
        return self.hass.data.get(f"{DOMAIN}_pending_areas", {}).get(self.config_entry.entry_id, {}).get(num)

    def _area_name(self, area_id: str | None) -> str:
        from homeassistant.helpers import area_registry as ar  # noqa: PLC0415

        area = ar.async_get(self.hass).async_get_area(area_id) if area_id else None
        return area.name if area is not None else self._t("bez obszaru", "no area")

    def _node_label(self, num: int) -> str:
        return f"{self._node_name(num)} (!{num:08x}) — {self._area_name(self._node_area_id(num))}"

    def _node_options(self) -> list[SelectOptionDict]:
        return [SelectOptionDict(value=str(el["id"]), label=self._node_label(el["id"])) for el in self._tracked()]

    def _areas(self) -> list[Any]:
        from homeassistant.helpers import area_registry as ar  # noqa: PLC0415

        return sorted(ar.async_get(self.hass).async_list_areas(), key=lambda a: a.name.lower())

    def _area_options(self, *, with_none: bool) -> list[SelectOptionDict]:
        options = [SelectOptionDict(value=a.id, label=a.name) for a in self._areas()]
        if with_none:
            options.insert(0, SelectOptionDict(value=NO_AREA, label=self._t("Bez obszaru", "No area")))
        return options

    def _set_area(self, nums: set[int], area_id: str | None) -> None:
        from homeassistant.helpers import device_registry as dr  # noqa: PLC0415

        from .groups import assign_nodes_to_area  # noqa: PLC0415

        if area_id:
            assign_nodes_to_area(self.hass, self.config_entry, nums, area_id)
            return
        pending = self.hass.data.get(f"{DOMAIN}_pending_areas", {}).get(self.config_entry.entry_id, {})
        registry = dr.async_get(self.hass)
        for num in nums:
            pending.pop(num, None)
            device = self._device(num)
            if device is not None:
                registry.async_update_device(device.id, area_id=None)

    async def _load_radio(self) -> tuple[dict[int, Any], int | None] | None:
        """Węzły z bazy radia (bez nieznanych) i numer własnego węzła; None, gdy integracja jeszcze nie działa."""
        runtime = getattr(self.config_entry, "runtime_data", None)
        if runtime is None or not runtime.client:
            return None
        try:
            nodes = dict(await runtime.client.async_get_all_nodes())
        except Exception:  # noqa: BLE001
            nodes = dict(runtime.coordinator.data or {}) if runtime.coordinator else {}
        nodes = {n: i for n, i in nodes.items() if (i.get("user") or {}).get("hwModel") != "UNSET"}
        return nodes, (runtime.gateway_node or {}).get("num")

    # --- menu główne i części ---------------------------------------------

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        menu = ["parts", "devices", "merge", "areas", "notify", "web_client", "tcp_proxy"]
        if radio_usb.supported(self.hass) and radio_usb.is_own_host(
            self.config_entry.data.get(CONF_CONNECTION_TCP_HOST)
        ):
            menu.append("radio_usb_update")
        return self.async_show_menu(step_id="init", menu_options=menu)

    async def async_step_radio_usb_update(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Zmiana wersji oprogramowania już dodanego radia na USB."""
        errors: dict[str, str] = {}
        if user_input is not None:
            if radio_usb.update_state(self.hass) == "running":
                return await self.async_step_radio_usb_updating()
            try:
                await radio_usb.async_change_firmware(
                    self.hass, user_input["version"], user_input.get("firmware_file")
                )
            except radio_usb.RadioUsbError as err:
                errors["base"] = err.reason
            else:
                return await self.async_step_radio_usb_updating()
        polish = self.hass.config.language.startswith("pl")
        labels = {
            "ours": "Nasze MT_SW_FIRMWARE" if polish else "Our MT_SW_FIRMWARE",
            "beta": "Oryginalne stabilne (beta)" if polish else "Original stable (beta)",
            "alpha": "Oryginalne próbne (alpha)" if polish else "Original trial (alpha)",
        }
        options = [
            SelectOptionDict(value=item["id"], label=f"{labels[item['id']]} {item['version']}")
            for item in await radio_usb.async_releases(self.hass)
        ]
        options.append(
            SelectOptionDict(
                value="stable",
                label="Wbudowane w dodatek 2.7.26 (zalecane)" if polish else "Built into the app 2.7.26 (recommended)",
            )
        )
        options.append(SelectOptionDict(value="file", label="Własny plik" if polish else "Own file"))
        return self.async_show_form(
            step_id="radio_usb_update",
            data_schema=vol.Schema(
                {
                    vol.Required("version", default=(user_input or {}).get("version", "stable")): self._dropdown(options),
                    vol.Optional("firmware_file"): FileSelector(
                        FileSelectorConfig(accept=".deb,application/octet-stream,*")
                    ),
                }
            ),
            errors=errors,
        )

    async def async_step_radio_usb_updating(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        task = radio_usb.update_task(self.hass)
        if task and not task.done():
            return self.async_show_progress(
                step_id="radio_usb_updating", progress_action="radio_usb_update", progress_task=task
            )
        done = radio_usb.update_state(self.hass) == "done"
        return self.async_show_progress_done(next_step_id="radio_usb_updated" if done else "radio_usb_update_failed")

    async def async_step_radio_usb_updated(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        return self.async_abort(reason="radio_usb_updated")

    async def async_step_radio_usb_update_failed(
        self,
        user_input: dict[str, Any] | None = None,  # noqa: ARG002
    ) -> FlowResult:
        return self.async_abort(reason="radio_usb_update_failed")

    async def async_step_parts(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Włączanie części — każda działa osobno."""
        errors: dict[str, str] = {}
        features = self._option(CONF_OPTION_FEATURES)
        web = self._option(CONF_OPTION_WEB_CLIENT)
        tcp = self._option(CONF_OPTION_TCP_PROXY)
        if user_input is not None:
            web_new = {**web, CONF_OPTION_WEB_CLIENT_ENABLE: user_input["web_client"]}
            web_new.setdefault(CONF_OPTION_WEB_CLIENT_PORT, CONF_OPTION_WEB_CLIENT_PORT_DEFAULT)
            tcp_new = {**tcp, CONF_OPTION_TCP_PROXY_ENABLE: user_input["tcp_proxy"]}
            tcp_new.setdefault(CONF_OPTION_TCP_PROXY_PORT, CONF_OPTION_TCP_PROXY_PORT_DEFAULT)
            if not await validate_web_client_port(self.hass, self.config_entry, {CONF_OPTION_WEB_CLIENT: web_new}):
                errors["web_client"] = "port_in_use"
            if not await validate_tcp_proxy_port(self.hass, self.config_entry, {CONF_OPTION_TCP_PROXY: tcp_new}):
                errors["tcp_proxy"] = "port_in_use"
            if not errors:
                options = {
                    **self.config_entry.options,
                    CONF_OPTION_FEATURES: {
                        **features,
                        CONF_OPTION_FEATURES_STATS: user_input["stats"],
                        CONF_OPTION_FEATURES_PANEL: user_input["panel"],
                    },
                    CONF_OPTION_WEB_CLIENT: web_new,
                    CONF_OPTION_TCP_PROXY: tcp_new,
                }
                self.hass.config_entries.async_update_entry(self.config_entry, options=options)
                return await self.async_step_init()
        defaults = user_input or {
            "stats": features.get(CONF_OPTION_FEATURES_STATS, CONF_OPTION_FEATURES_STATS_DEFAULT),
            "panel": features.get(CONF_OPTION_FEATURES_PANEL, CONF_OPTION_FEATURES_PANEL_DEFAULT),
            "web_client": web.get(CONF_OPTION_WEB_CLIENT_ENABLE, CONF_OPTION_WEB_CLIENT_ENABLE_DEFAULT),
            "tcp_proxy": tcp.get(CONF_OPTION_TCP_PROXY_ENABLE, CONF_OPTION_TCP_PROXY_ENABLE_DEFAULT),
        }
        schema = vol.Schema({vol.Required(key, default=value): cv.boolean for key, value in defaults.items()})
        return self.async_show_form(step_id="parts", data_schema=schema, errors=errors)

    async def async_step_notify(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        if user_input is not None:
            self._save(CONF_OPTION_NOTIFY_PLATFORM, user_input)
            return await self.async_step_init()
        schema = _build_notify_platform_schema(self._option(CONF_OPTION_NOTIFY_PLATFORM))
        return self.async_show_form(step_id="notify", data_schema=schema)

    async def _port_step(
        self, step_id: str, key: str, port_key: str, default: int, validate: Any, user_input: dict[str, Any] | None
    ) -> FlowResult:
        errors: dict[str, str] = {}
        current = self._option(key)
        if user_input is not None:
            new = {**current, port_key: user_input[port_key]}
            if await validate(self.hass, self.config_entry, {key: new}):
                self._save(key, new)
                return await self.async_step_init()
            errors[port_key] = "port_in_use"
        # po błędzie zostaje to, co wpisano
        entered = (user_input or current).get(port_key, default)
        schema = vol.Schema({vol.Required(port_key, default=entered): cv.port})
        return self.async_show_form(
            step_id=step_id,
            data_schema=schema,
            errors=errors,
            description_placeholders={"path": f"/meshtastic/web/gateway_{self.config_entry.entry_id}"},
        )

    async def async_step_web_client(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        return await self._port_step(
            "web_client",
            CONF_OPTION_WEB_CLIENT,
            CONF_OPTION_WEB_CLIENT_PORT,
            CONF_OPTION_WEB_CLIENT_PORT_DEFAULT,
            validate_web_client_port,
            user_input,
        )

    async def async_step_tcp_proxy(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        errors: dict[str, str] = {}
        current = self._option(CONF_OPTION_TCP_PROXY)
        if user_input is not None:
            entered, password_error = _resolve_proxy_password(user_input, current.get(CONF_OPTION_TCP_PROXY_PASSWORD))
            new = {k: v for k, v in current.items() if k != CONF_OPTION_TCP_PROXY_PASSWORD} | entered
            if password_error:
                errors[CONF_OPTION_TCP_PROXY_PASSWORD] = password_error
            if not await validate_tcp_proxy_port(self.hass, self.config_entry, {CONF_OPTION_TCP_PROXY: new}):
                errors[CONF_OPTION_TCP_PROXY_PORT] = "port_in_use"
            if not errors:
                self._save(CONF_OPTION_TCP_PROXY, new)
                return await self.async_step_init()
        port = (user_input or current).get(CONF_OPTION_TCP_PROXY_PORT, CONF_OPTION_TCP_PROXY_PORT_DEFAULT)
        schema = vol.Schema(
            {vol.Required(CONF_OPTION_TCP_PROXY_PORT, default=port): cv.port, **_proxy_password_field(current)}
        )
        return self.async_show_form(step_id="tcp_proxy", data_schema=schema, errors=errors)

    # --- urządzenia (tylko zbieranie danych) --------------------------------

    async def async_step_devices(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        loaded = await self._load_radio()
        if loaded is None:
            return self.async_abort(reason="not_loaded")
        menu = ["devices_add"]
        if self._tracked():
            menu += ["devices_pick", "devices_remove"]
        menu.append("init")
        return self.async_show_menu(
            step_id="devices",
            menu_options=menu,
            description_placeholders={"count": str(len(self._tracked()))},
        )

    async def async_step_devices_add(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        loaded = await self._load_radio()
        if loaded is None:
            return self.async_abort(reason="not_loaded")
        nodes, own = loaded
        tracked = self._tracked()
        known = {el["id"] for el in tracked}
        untracked = {n: i for n, i in nodes.items() if n not in known and n != own}
        if user_input is not None:
            added = {int(v) for v in user_input.get("nodes", [])} & set(untracked)
            if added:
                area = user_input.get("area")
                if area and area != NO_AREA:
                    self._set_area(added, area)
                tracked += [
                    {
                        "id": num,
                        "name": (nodes[num].get("user") or {}).get("longName") or f"!{num:08x}",
                        "identity_key": node_identity_key(num, nodes[num]),
                        **_signature_fields(nodes[num]),
                    }
                    for num in sorted(added)
                ]
                self._save(CONF_OPTION_FILTER_NODES, tracked)
            return await self.async_step_devices()
        fields: dict[Any, Any] = {}
        if untracked:
            ordered = sorted(
                untracked.items(),
                key=lambda kv: (0 if kv[1].get("isFavorite") else 1, self._radio_node_label(kv[0], kv[1]).lower()),
            )
            fields[vol.Optional("nodes", default=[])] = self._checklist(
                [SelectOptionDict(value=str(n), label=self._radio_node_label(n, i)) for n, i in ordered]
            )
            fields[vol.Required("area", default=NO_AREA)] = self._choice(self._area_options(with_none=True))
        return self.async_show_form(
            step_id="devices_add",
            data_schema=vol.Schema(fields),
            description_placeholders={"count": str(len(untracked))},
        )

    @staticmethod
    def _radio_node_label(num: int, node: Mapping[str, Any]) -> str:
        user = node.get("user", {}) or {}
        details = ", ".join(part for part in (user.get("shortName") or "", user.get("id") or f"!{num:08x}") if part)
        return f"{user.get('longName')} ({details})" if user.get("longName") else details

    async def async_step_devices_pick(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        if user_input is not None:
            self._num = int(user_input["node"])
            return await self.async_step_device()
        schema = vol.Schema({vol.Required("node"): self._choice(self._node_options())})
        return self.async_show_form(step_id="devices_pick", data_schema=schema)

    async def async_step_device(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        return self.async_show_menu(
            step_id="device",
            menu_options=["device_rename", "device_data", "device_area", "device_remove", "devices"],
            description_placeholders={
                "name": self._node_name(self._num),
                "area": self._area_name(self._node_area_id(self._num)),
            },
        )

    async def async_step_device_missing(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Urządzenie jeszcze nie powstało (zbieranie wyłączone albo trwa start)."""
        if user_input is not None:
            return await self.async_step_device()
        return self.async_show_form(step_id="device_missing", data_schema=vol.Schema({}))

    async def async_step_device_rename(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        from homeassistant.helpers import device_registry as dr  # noqa: PLC0415

        device = self._device(self._num)
        if device is None:
            return await self.async_step_device_missing()
        if user_input is not None:
            name = (user_input.get("name") or "").strip()
            # pusta nazwa (albo taka jak z radia) = znowu nazwa z radia
            dr.async_get(self.hass).async_update_device(
                device.id, name_by_user=name if name and name != device.name else None
            )
            return await self.async_step_device()
        current = device.name_by_user or device.name or ""
        schema = vol.Schema({vol.Optional("name", description={"suggested_value": current}): str})
        return self.async_show_form(step_id="device_rename", data_schema=schema)

    async def async_step_device_data(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        from .entity_selection import GROUPS, apply_selection, group_of, selection_choices  # noqa: PLC0415

        choices = selection_choices(self.hass, self.config_entry, self._num)
        if not choices:
            return await self.async_step_device_missing()
        if user_input is not None:
            selected = {item for section in user_input.values() for item in section.get("entities", [])}
            self._save(
                CONF_OPTION_FILTER_NODES, apply_selection(self.hass, self.config_entry, self._num, selected)
            )
            return await self.async_step_device()
        fields: dict[Any, Any] = {}
        for group in GROUPS:
            items = sorted(
                (name, item, enabled)
                for item, (name, enabled) in choices.items()
                if group_of(*item.split(":", 1)) == group
            )
            if not items:
                continue
            checklist = self._checklist([SelectOptionDict(value=item, label=name) for name, item, _ in items])
            default = [item for _, item, enabled in items if enabled]
            fields[vol.Required(group)] = data_entry_flow.section(
                # suggested_value, nie default: po odznaczeniu wszystkiego brak pola ma znaczyć „nic”
                vol.Schema({vol.Optional("entities", description={"suggested_value": default}): checklist}),
                {"collapsed": True},
            )
        return self.async_show_form(
            step_id="device_data",
            data_schema=vol.Schema(fields),
            description_placeholders={"name": self._node_name(self._num)},
        )

    async def async_step_device_area(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        if user_input is not None:
            area = user_input["area"]
            self._set_area({self._num}, None if area == NO_AREA else area)
            return await self.async_step_device()
        current = self._node_area_id(self._num) or NO_AREA
        schema = vol.Schema(
            {vol.Required("area", default=current): self._choice(self._area_options(with_none=True))}
        )
        return self.async_show_form(
            step_id="device_area",
            data_schema=schema,
            description_placeholders={"name": self._node_name(self._num)},
        )

    async def async_step_device_remove(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        self._remove = {self._num}
        self._remove_back = "device"
        return await self.async_step_devices_remove_confirm()

    async def async_step_devices_remove(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        if user_input is not None:
            self._remove = {int(v) for v in user_input.get("nodes", [])}
            self._remove_back = "devices"
            if self._remove:
                return await self.async_step_devices_remove_confirm()
            return await self.async_step_devices()
        schema = vol.Schema({vol.Optional("nodes", default=[]): self._checklist(self._node_options())})
        return self.async_show_form(step_id="devices_remove", data_schema=schema)

    async def async_step_devices_remove_confirm(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Potwierdzenie usunięcia ze zbierania (urządzenia znikają też z radia i z panelu)."""
        if user_input is not None:
            if not user_input.get("confirm"):
                return await (self.async_step_device() if self._remove_back == "device" else self.async_step_devices())
            runtime = getattr(self.config_entry, "runtime_data", None)
            if runtime is not None and runtime.coordinator:
                for num in self._remove:
                    self.hass.async_create_task(runtime.coordinator.async_request_node_removal(num))
            self._save(CONF_OPTION_FILTER_NODES, [el for el in self._tracked() if el["id"] not in self._remove])
            return await self.async_step_devices()
        return self.async_show_form(
            step_id="devices_remove_confirm",
            data_schema=vol.Schema({vol.Required("confirm", default=False): cv.boolean}),
            description_placeholders={"names": ", ".join(self._node_name(n) for n in sorted(self._remove))},
        )

    # --- scalanie urządzeń (tylko zbieranie danych) --------------------------

    async def _load_merge_pairs(self) -> bool:
        """Proponowane pary: te z pytań w Naprawach i pewne duplikaty urządzeń."""
        from .node_merge import find_merge_plans  # noqa: PLC0415
        from .node_replace import proposed_replacements  # noqa: PLC0415

        loaded = await self._load_radio()
        if loaded is None:
            return False
        self._merge_nodes, self._merge_gateway = loaded
        pairs: list[tuple[str, Any]] = []
        covered: set[int] = set()
        for question in proposed_replacements(self.hass, self.config_entry, *loaded).questions:
            new_label = self._radio_node_label(question.new_num, self._merge_nodes[question.new_num])
            label = f"{self._node_name(question.old_num)} (!{question.old_num:08x}) → {new_label}"
            pairs.append((label, question))
            covered |= {question.old_num, question.new_num}
        for plan in find_merge_plans(self.hass, self.config_entry, *loaded):
            if not covered & plan.nums:
                numbers = ", ".join(f"!{n:08x}" for n in sorted(plan.nums))
                pairs.append((f"{plan.name or '?'} — {numbers}", plan))
        self._merge_pairs = pairs
        return True

    async def async_step_merge(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        if not await self._load_merge_pairs():
            return self.async_abort(reason="not_loaded")
        menu = ["merge_proposals"] if self._merge_pairs else []
        if self._tracked():
            menu.append("merge_manual")
        menu.append("init")
        if self._merge_pairs:
            found = "\n".join(f"- {label}" for label, _ in self._merge_pairs)
        else:
            found = self._t("Nie ma nic do scalenia.", "There is nothing to merge.")
        return self.async_show_menu(step_id="merge", menu_options=menu, description_placeholders={"found": found})

    async def async_step_merge_proposals(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        from .identity import Replacement  # noqa: PLC0415

        if user_input is not None:
            label, pair = self._merge_pairs[int(user_input["pair"])]
            self._pair = pair
            self._pair_label = label
            if isinstance(pair, Replacement):
                return await self.async_step_merge_pair()
            return await self.async_step_merge_confirm()
        options = [SelectOptionDict(value=str(i), label=label) for i, (label, _) in enumerate(self._merge_pairs)]
        schema = vol.Schema({vol.Required("pair"): self._choice(options)})
        return self.async_show_form(step_id="merge_proposals", data_schema=schema)

    async def async_step_merge_manual(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        from .identity import Replacement  # noqa: PLC0415

        errors: dict[str, str] = {}
        if user_input is not None:
            old, new = int(user_input["old"]), int(user_input["new"])
            info = self._merge_nodes.get(new)
            el = next((e for e in self._tracked() if e["id"] == old), None)
            if info is None or el is None or (old == new and node_identity_key(new, info) == el.get("identity_key")):
                errors["base"] = "same_device"
            else:
                self._pair = Replacement(old, new, node_identity_key(new, info), self._node_name(old))
                self._pair_label = f"{self._node_label(old)} → {self._radio_node_label(new, info)}"
                return await self.async_step_merge_confirm()
        nodes = sorted(
            ((n, i) for n, i in self._merge_nodes.items() if n != self._merge_gateway),
            key=lambda kv: self._radio_node_label(*kv).lower(),
        )
        schema = vol.Schema(
            {
                vol.Required("old"): self._dropdown(self._node_options()),
                vol.Required("new"): self._dropdown(
                    [SelectOptionDict(value=str(n), label=self._radio_node_label(n, i)) for n, i in nodes]
                ),
            }
        )
        return self.async_show_form(step_id="merge_manual", data_schema=schema, errors=errors)

    async def async_step_merge_pair(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        return self.async_show_menu(
            step_id="merge_pair",
            menu_options=["merge_yes", "merge_no", "merge"],
            description_placeholders={"pair": self._pair_label},
        )

    async def async_step_merge_confirm(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        return self.async_show_menu(
            step_id="merge_confirm",
            menu_options=["merge_yes", "merge"],
            description_placeholders={"pair": self._pair_label},
        )

    async def async_step_merge_yes(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        from .identity import Replacement  # noqa: PLC0415
        from .node_replace import async_replace_node  # noqa: PLC0415

        pair = self._pair
        if isinstance(pair, Replacement):
            if not await async_replace_node(
                self.hass, self.config_entry, pair.old_num, pair.new_num, pair.new_key
            ):
                return self.async_abort(reason="merge_failed")
        else:
            self._merge_options = deepcopy(dict(self.config_entry.options))
            self._merge_removals = []
            self._merge_changed = 0
            nodes = self._merge_live_nodes()
            kept = max(pair.nums, key=lambda n: (nodes.get(n) or {}).get("lastHeard") or 0)
            self._apply_merge_choice(pair, kept, remove_from_radio=True)
            self._merge_finish()
        # integracja się przeładowuje, więc kończymy okno zamiast wracać do menu
        return self.async_abort(reason="merged")

    async def async_step_merge_no(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        from .node_replace import decline_replacement  # noqa: PLC0415

        decline_replacement(self.hass, self.config_entry, self._pair.old_num, self._pair.new_key)
        return await self.async_step_merge()

    def _merge_live_nodes(self) -> dict[int, Any]:
        return dict(getattr(self, "_merge_nodes", {}) or {})

    def _apply_merge_choice(self, plan: Any, kept: int, remove_from_radio: bool) -> None:
        """Scal jedną grupę duplikatów: zostaje ``kept``, reszta znika z listy, a opcjonalnie z bazy radia."""
        from .node_merge import apply_merge_plan, plan_with_kept_node  # noqa: PLC0415

        nodes = self._merge_live_nodes()
        gateway = getattr(self, "_merge_gateway", None)
        plan = plan_with_kept_node(plan, kept, nodes)
        self._merge_changed += apply_merge_plan(self.hass, self.config_entry, plan)
        dropped = [n for n in plan.nums if n != kept and n != gateway]
        options = self._merge_options
        tracked = list(options.get(CONF_OPTION_FILTER_NODES, []))
        user = (nodes.get(kept) or {}).get("user") or {}
        was_tracked = any(e["id"] in plan.nums for e in tracked)
        new_tracked, seen_kept = [], False
        for entry_el in tracked:
            if entry_el["id"] == kept:
                seen_kept = True
                new_tracked.append({**entry_el, "identity_key": plan.target_key})
            elif entry_el["id"] in dropped:
                continue
            else:
                new_tracked.append(entry_el)
        if was_tracked and not seen_kept:
            template = next((e for e in tracked if e["id"] in dropped), {})
            new_tracked.append(
                {
                    **template,
                    "id": kept,
                    "name": user.get("longName") or template.get("name"),
                    "short_name": user.get("shortName") or template.get("short_name"),
                    "identity_key": plan.target_key,
                }
            )
        options[CONF_OPTION_FILTER_NODES] = new_tracked
        if remove_from_radio:
            self._merge_removals.extend(n for n in dropped if n in nodes)

    def _merge_finish(self) -> None:
        from .node_merge import canonicalise_keys  # noqa: PLC0415

        runtime = getattr(self.config_entry, "runtime_data", None)
        if runtime is not None:
            canonicalise_keys(self.hass, self.config_entry, self._merge_live_nodes())
            for num in dict.fromkeys(self._merge_removals):
                self.hass.async_create_task(runtime.coordinator.async_request_node_removal(num))
        self.hass.config_entries.async_update_entry(self.config_entry, options=self._merge_options)
        # przeładowanie, żeby encje dostały nowe unique_id
        self.hass.config_entries.async_schedule_reload(self.config_entry.entry_id)

    # --- obszary (tylko zbieranie danych) ----------------------------------

    async def async_step_areas(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        areas = self._areas()
        counts = [self._area_members(a.id) for a in areas]
        summary = "\n".join(f"- {a.name}: {len(members)}" for a, members in zip(areas, counts, strict=True))
        menu = ["areas_pick"] if areas else []
        return self.async_show_menu(
            step_id="areas",
            menu_options=[*menu, "areas_new", "init"],
            description_placeholders={"areas": summary or "—"},
        )

    def _area_members(self, area_id: str) -> set[int]:
        return {el["id"] for el in self._tracked() if self._node_area_id(el["id"]) == area_id}

    async def async_step_areas_pick(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        if user_input is not None:
            self._area_id = user_input["area"]
            return await self.async_step_area()
        schema = vol.Schema({vol.Required("area"): self._choice(self._area_options(with_none=False))})
        return self.async_show_form(step_id="areas_pick", data_schema=schema)

    async def async_step_areas_new(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        from .groups import get_or_create_area  # noqa: PLC0415

        if user_input is not None:
            name = (user_input.get("name") or "").strip()
            if not name:
                return await self.async_step_areas()
            self._area_id = get_or_create_area(self.hass, name)
            return await self.async_step_area()
        return self.async_show_form(step_id="areas_new", data_schema=vol.Schema({vol.Optional("name"): str}))

    async def async_step_area(self, user_input: dict[str, Any] | None = None) -> FlowResult:  # noqa: ARG002
        return self.async_show_menu(
            step_id="area",
            menu_options=["area_devices", "area_rename", "area_delete", "areas"],
            description_placeholders={
                "area": self._area_name(self._area_id),
                "count": str(len(self._area_members(self._area_id))),
            },
        )

    async def async_step_area_devices(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Zaznaczone = w tym obszarze."""
        members = self._area_members(self._area_id)
        if user_input is not None:
            chosen = {int(v) for v in user_input.get("nodes", [])} & {el["id"] for el in self._tracked()}
            self._set_area(chosen - members, self._area_id)
            self._set_area(members - chosen, None)
            return await self.async_step_area()
        fields: dict[Any, Any] = {}
        if self._tracked():
            current = [str(n) for n in sorted(members)]
            fields[vol.Optional("nodes", description={"suggested_value": current})] = self._checklist(
                self._node_options()
            )
        return self.async_show_form(
            step_id="area_devices",
            data_schema=vol.Schema(fields),
            description_placeholders={"area": self._area_name(self._area_id)},
        )

    async def async_step_area_rename(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        from homeassistant.helpers import area_registry as ar  # noqa: PLC0415

        registry = ar.async_get(self.hass)
        area = registry.async_get_area(self._area_id)
        errors: dict[str, str] = {}
        if user_input is not None:
            name = (user_input.get("name") or "").strip()
            if area is None or not name or name == area.name:
                return await self.async_step_area()
            try:
                registry.async_update(self._area_id, name=name)
            except ValueError:
                errors["name"] = "name_in_use"
            else:
                return await self.async_step_area()
        current = area.name if area else ""
        schema = vol.Schema({vol.Optional("name", description={"suggested_value": current}): str})
        return self.async_show_form(step_id="area_rename", data_schema=schema, errors=errors)

    async def async_step_area_delete(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        from homeassistant.helpers import area_registry as ar  # noqa: PLC0415

        if user_input is not None:
            if not user_input.get("confirm"):
                return await self.async_step_area()
            self._set_area(self._area_members(self._area_id), None)
            ar.async_get(self.hass).async_delete(self._area_id)
            return await self.async_step_areas()
        return self.async_show_form(
            step_id="area_delete",
            data_schema=vol.Schema({vol.Required("confirm", default=False): cv.boolean}),
            description_placeholders={"area": self._area_name(self._area_id)},
        )

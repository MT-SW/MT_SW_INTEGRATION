/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Zakładka Węzły — pełna lista z bazy urządzenia, filtry i akcje.
 *
 * Źródłem jest baza węzłów radia, a nie coordinator.data. Opcja "nodes"
 * wpisu konfiguracyjnego decyduje wyłącznie o tym, dla których węzłów
 * powstają encje Home Assistanta — panel pokazuje wszystko, co widzi radio,
 * tak jak klient WWW. Węzły z encjami są oznaczone, żeby nadal było wiadomo,
 * które trafiają do automatyzacji.
 */

import { restoreView, saveView } from "./shared-prefs.js";
import { PL } from "./pl-settings.js";
import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { deviceImageUrl, deviceImageFailed, hasDeviceImage, hasDeviceModel } from "./device-images.js";
import { layoutStyles, emptyStateStyles } from "./styles.js";
import { t, formatUptime, formatRelative, formatHops } from "./i18n.js";
import { viaInfo, relayLabel, relayMatches, relayNodes, signalInfo } from "./hops.js";
import { pickRelay } from "./relay-pick.js";
import "./chart.js";
import "./minimap.js";
import { validPoint } from "./minimap.js";
import { SIGNAL_HEX } from "./signal-quality.js";
import "./node-ondemand.js";
import { presenceState, presenceText, autoAskEnabled, setAutoAsk, askPresenceOnOpen } from "./presence.js";
import { unwrapNodeResult } from "./remote-admin.js";
import "./node-watch.js";
import "./share.js";
import "./node-menu.js";
import { aqiChart } from "./telemetry-charts.js";
import { aqiText, gasText, pmStatus } from "./metric-cards.js";
import "./horizon.js";
import { isMuted } from "./message-tools.js";
import { buildTraceView, hasValidPosition, renderTracerouteMapAction, UNKNOWN_SNR } from "./traceroute-layer.js";
import { screenStyles } from "./health-metrics.js";
import { applyPoints } from "./display-prefs.js";
import { signalValue, signalQuality, signalLabel, signalBadge, getSignalPreset } from "./signal-quality.js";

/* Kategorie danych w szczegółach węzła, nazwane jak w aplikacji na Androida.
   ask: polecenie WS wysyłane przyciskiem "Poproś"; telemetry: rodzaj telemetrii
   dla request_telemetry. Kategoria bez ask/telemetry ma tylko historię —
   jakość sygnału, pakiety i zasoby węzeł zgłasza sam. */
const CATEGORIES = [
  { id: "userinfo", ask: "request_user_info", noHistory: true },
  { id: "traceroute", ask: "traceroute" },
  { id: "neighbors", ask: "request_neighbors" },
  { id: "signal", telemetry: "local_stats" },
  { id: "device", telemetry: "device_metrics" },
  { id: "environment", telemetry: "environment_metrics" },
  { id: "air", telemetry: "air_quality_metrics" },
  { id: "power", telemetry: "power_metrics" },
  { id: "host", telemetry: "host_metrics" },
  { id: "pax", ask: "request_pax" },
  { id: "position", ask: "request_position" },
];

/* Kategorie, których wykresy rysuje mtsw-health-metrics: id kategorii -> widok metryk. */
const METRIC_VIEWS = { signal: "signal", device: "device", environment: "environment", air: "air", power: "power", host: "resources", pax: "pax" };

const TELEMETRY_KINDS = {
  device: "device_metrics",
  environment: "environment_metrics",
  power: "power_metrics",
};

const CATEGORY_ICONS = {
  traceroute: "mdi:routes",
  neighbors: "mdi:account-group",
  signal: "mdi:signal-cellular-outline",
  device: "mdi:cellphone-charging",
  environment: "mdi:thermometer",
  power: "mdi:power-plug",
  air: "mdi:weather-windy",
  host: "mdi:server",
  pax: "mdi:account-multiple",
  userinfo: "mdi:account",
  position: "mdi:map-marker",
};

const COLUMNS = [
  { key: "short_name", labelKey: "nodes.col.short_name", numeric: false },
  { key: "name", labelKey: "nodes.col.name", numeric: false },
  { key: "signal", labelKey: "nodes.col.signal", numeric: true },
  { key: "hops_away", labelKey: "nodes.col.hops", numeric: true },
  { key: "last_heard", labelKey: "nodes.col.last_heard", numeric: true },
];

const FILTERS = [
  { key: "favorites", labelKey: "nodes.filter.favorites" },
  { key: "direct", labelKey: "nodes.filter.direct" },
  { key: "positioned", labelKey: "nodes.filter.positioned" },
  { key: "tracked", labelKey: "nodes.filter.tracked" },
  { key: "hideMqtt", labelKey: "nodes.filter.hide_mqtt" },
  { key: "showIgnored", labelKey: "nodes.filter.show_ignored" },
  { key: "activeOnly", labelKey: "presence.filter_active" },
  { key: "byActivity", labelKey: "presence.sort" },
];

/* Filtry i sortowanie pamiętane na wszystkich urządzeniach. */
const VIEW_FIELDS = ["_sortKey", "_sortAsc", "_toggles"];

class MeshNodesTab extends LitElement {
  static get properties() {
    return {
      openNodeId: { type: Number },
      hass: { type: Object },
      entryId: { type: String },
      nodes: { type: Array },
      _filter: { type: String },
      _toggles: { type: Object },
      firmware: { type: String },
      _manage: { state: true },
      _latestFirmware: { state: true },
      _sortKey: { type: String },
      _filtersOpen: { state: true },
      _sortAsc: { type: Boolean },
      _detail: { type: Object },
      _adding: { state: true },
      _addResult: { state: true },
      _busy: { type: String },
      _error: { type: String },
      _notice: { type: String },
      _traceroute: { type: Object },
      _traceHistory: { type: Array },
      _neighborRequests: { type: Array },
      _nodeAqi: { type: Object },
      _remote: { type: Object },
      _securityHelp: { type: Number },
      _neighborHistory: { type: Array },
      _positionHistory: { type: Array },
      _ondemandOpen: { type: Boolean },
      _activeCategory: { type: String },
      _historyRange: { type: String },
      _selectedTs: { type: Number },
      _mtsw: { type: Boolean },
      _screen: { state: true },
      _devicePicture: { state: true },
      _expanded: { state: true },
      _neighborWindow: { state: true },
      _meshView: { state: true },
      _mutes: { state: true },
      _onlineSheet: { state: true },
    };
  }

  constructor() {
    super();
    this.nodes = [];
    this._filter = "";
    this._toggles = {};
    this._sortKey = "last_heard";
    this._sortAsc = false;
    this._detail = null;
    this._busy = null;
    this._error = null;
    this._notice = null;
    this._traceroute = null;
    this._traceHistory = [];
    this._neighborHistory = [];
    this._positionHistory = [];
    this._ondemandOpen = false;
    this._activeCategory = null;
    this._historyRange = "24h";
    this._selectedTs = undefined;
    this._mtsw = null;
    this._mtswRequested = false;
    restoreView(this, "nodes", VIEW_FIELDS);
  }

  _displayName(node) {
    return node.long_name || node.short_name || node.node_hex || String(node.node_id);
  }

  _current() {
    // Dialog trzyma kopię sprzed odświeżenia, więc szukamy aktualnej wersji.
    if (!this._detail) {
      return null;
    }
    return (this.nodes || []).find((n) => n.node_id === this._detail.node_id) || this._detail;
  }

  _sortValue(node, key) {
    if (key === "name") {
      return this._displayName(node).toLowerCase();
    }
    if (key === "short_name") {
      return (node.short_name || "").toLowerCase();
    }
    if (key === "hops_away") {
      const { hops } = viaInfo(node);
      return hops === null ? -Infinity : hops;
    }
    if (key === "signal") {
      const info = signalInfo(node);
      return info && info.snr !== null ? info.snr : -Infinity;
    }
    const value = node[key];
    return value === null || value === undefined ? -Infinity : value;
  }

  /* Ręczne dodanie węzła do bazy radia po ID: „!a1b2c3d4” (szesnastkowo) albo numer dziesiętny. */
  async _addContact(event) {
    event.preventDefault();
    const form = event.target;
    const id = form.elements.id.value.trim();
    const number = /^!?[0-9a-f]{8}$/i.test(id) && (id.startsWith("!") || /[a-f]/i.test(id))
      ? parseInt(id.replace("!", ""), 16)
      : /^\d+$/.test(id)
        ? Number(id)
        : NaN;
    if (!(number > 0 && number < 0xffffffff)) {
      this._addResult = "contact.bad_id";
      return;
    }
    try {
      await this.hass.callWS({
        type: "meshtastic/add_contact",
        entry_id: this.entryId,
        node_id: number,
        long_name: form.elements.long.value.trim(),
        short_name: form.elements.short.value.trim(),
      });
      form.reset();
      this._addResult = "contact.added";
    } catch (err) {
      console.error("MT_SW: dodawanie kontaktu", err);
      this._addResult = "contact.failed";
    }
  }

  /* Liczniki jak w aplikacji: online (słyszane w ciągu 2 godzin), aktywne (status aktywności),
     wyświetlone i łącznie. */
  _renderCounts(shown) {
    const pl = (this.hass.language || "").startsWith("pl");
    const all = this.nodes || [];
    const since = Date.now() / 1000 - 7200;
    const states = all.map((n) => presenceState(n)).filter(Boolean);
    const items = [
      [all.filter((n) => n.last_heard > since).length, "online"],
      states.length ? [states.filter((s) => s === "online").length, pl ? "aktywnych" : "active"] : null,
      [shown.length, pl ? "wyświetlonych" : "shown"],
      [all.length, pl ? "łącznie" : "total"],
    ].filter(Boolean);
    return html`<div class="counts">${items.map(([n, label]) => html`<span><b>${n}</b>${label}</span>`)}</div>`;
  }

  _visibleNodes() {
    const needle = (this._filter || "").trim().toLowerCase();
    const on = this._toggles;
    let list = this.nodes || [];

    list = list.filter((node) => {
      if (node.is_ignored && !on.showIgnored) return false;
      if (on.favorites && !node.is_favorite) return false;
      if (on.direct && viaInfo(node).hops !== 0) return false;
      if (on.positioned && typeof node.latitude !== "number") return false;
      if (on.tracked && !node.is_tracked) return false;
      if (on.hideMqtt && node.via_mqtt) return false;
      if (on.activeOnly && presenceState(node) !== "online") return false;
      if (needle) {
        const haystack = [node.long_name, node.short_name, node.node_hex, node.role, node.note]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });

    const direction = this._sortAsc ? 1 : -1;
    return [...list].sort((a, b) => {
      // Jak w aplikacji: najpierw bramka, potem ulubione, dalej wybrane sortowanie (domyślnie najświeższe).
      if (a.is_gateway !== b.is_gateway) {
        return a.is_gateway ? -1 : 1;
      }
      if (a.is_favorite !== b.is_favorite) {
        return a.is_favorite ? -1 : 1;
      }
      if (on.byActivity) {
        const rank = (node) => ({ online: 0, offline: 1 })[presenceState(node)] ?? 2;
        if (rank(a) !== rank(b)) return rank(a) - rank(b);
      }
      const va = this._sortValue(a, this._sortKey);
      const vb = this._sortValue(b, this._sortKey);
      if (va < vb) return -1 * direction;
      if (va > vb) return 1 * direction;
      return 0;
    });
  }

  _toggleSort(key) {
    if (this._sortKey === key) {
      this._sortAsc = !this._sortAsc;
    } else {
      this._sortKey = key;
      this._sortAsc = key === "name";
    }
  }

  _toggleFilter(key) {
    this._toggles = { ...this._toggles, [key]: !this._toggles[key] };
  }

  _formatValue(value, suffix, digits) {
    if (value === null || value === undefined) {
      return t(this.hass, "common.unknown");
    }
    const shown = typeof value === "number" && digits !== undefined ? value.toFixed(digits) : value;
    return suffix ? `${shown}${suffix}` : String(shown);
  }

  /* lastHeard przychodzi z radia jako uniksowy czas w sekundach.
     Na liście liczy się "jak dawno", nie "kiedy dokładnie" — pełna data
     zostaje w tooltipie i w szczegółach węzła. */
  _formatLastHeard(seconds) {
    return formatRelative(this.hass, seconds ? seconds * 1000 : null);
  }

  _absoluteTime(seconds) {
    return seconds ? new Date(seconds * 1000).toLocaleString(this.hass.language) : "";
  }

  async _call(kind, payload) {
    if (!this.entryId || this._busy) {
      return;
    }
    this._busy = kind;
    this._error = null;
    this._notice = null;
    try {
      const result = await this.hass.callWS({
        type: `meshtastic/${kind}`,
        entry_id: this.entryId,
        ...payload,
      });
      // Radio potrafi przyjąć polecenie bez potwierdzenia — wtedy nic się nie
      // stało i nie wolno tego meldować jako sukcesu.
      if (result && result.confirmed === false) {
        this._error = t(this.hass, "nodes.action.unconfirmed");
        return false;
      }
      this._notice = t(
        this.hass,
        kind === "remove_node" ? "nodes.action.removed" : "nodes.action.sent"
      );
      // Lista węzłów aktualizuje się sama (subskrypcja na żywo) — pełne
      // odświeżenie panelu jest potrzebne tylko dla pozostałych danych.
      if (kind !== "remove_node") {
        this.dispatchEvent(new CustomEvent("mtsw-refresh", { bubbles: true, composed: true }));
      }
      return result && result.result !== undefined ? result.result || true : true;
    } catch (err) {
      console.error("MT_SW: akcja nie powiodła się", kind, err);
      this._error = t(this.hass, "nodes.action.failed");
      return false;
    } finally {
      this._busy = null;
    }
  }

  /* Zmiana węzła w liście panelu od razu, zanim radio potwierdzi —
     jak w aplikacji. Przy błędzie wracamy do poprzedniego stanu. */
  _patchNode(nodeId, patch, removed = false) {
    this.dispatchEvent(
      new CustomEvent("mtsw-node-patch", {
        detail: { nodeId, patch, removed },
        bubbles: true,
        composed: true,
      })
    );
  }

  async _toggleFlag(node, kind, payload, patch) {
    if (!this.entryId) {
      return;
    }
    const revert = {};
    for (const key of Object.keys(patch)) {
      revert[key] = node[key];
    }
    this._patchNode(node.node_id, patch);
    this._error = null;
    try {
      const result = await this.hass.callWS({
        type: `meshtastic/${kind}`,
        entry_id: this.entryId,
        node_id: node.node_id,
        ...payload,
      });
      if (result && result.confirmed === false) {
        throw new Error(t(this.hass, "nodes.action.unconfirmed"));
      }
    } catch (err) {
      console.error("MT_SW: akcja nie powiodła się", kind, err);
      this._patchNode(node.node_id, revert);
      const unconfirmed = t(this.hass, "nodes.action.unconfirmed");
      this._error = err && err.message === unconfirmed ? unconfirmed : t(this.hass, "nodes.action.failed");
    }
  }

  _toggleFavorite(node) {
    const favorite = !node.is_favorite;
    return this._toggleFlag(node, "set_favorite", { favorite }, { is_favorite: favorite });
  }

  /* Śledzenie w Home Assistancie (encje węzła) — bez wchodzenia w opcje integracji. */
  _toggleTracked(node) {
    const tracked = !node.is_tracked;
    if (!tracked) {
      const lang = ((this.hass && this.hass.language) || "pl").startsWith("pl") ? "pl" : "en";
      const text =
        lang === "pl"
          ? `Przestać zbierać dane węzła ${this._displayName(node)}? Zostanie też usunięty z urządzenia, a więc zniknie z listy.`
          : `Stop collecting data for ${this._displayName(node)}? It will also be removed from the device and from the list.`;
      // eslint-disable-next-line no-alert
      if (!window.confirm(text)) {
        return Promise.resolve();
      }
    }
    return this._toggleFlag(node, "set_tracked", { node_ids: [node.node_id], tracked }, { is_tracked: tracked });
  }

  _toggleIgnored(node) {
    const ignored = !node.is_ignored;
    // firmware zdejmuje ulubienie z ignorowanego węzła
    const patch = ignored ? { is_ignored: true, is_favorite: false } : { is_ignored: false };
    return this._toggleFlag(node, "set_ignored", { ignored }, patch);
  }

  _openDm(node) {
    this.dispatchEvent(
      new CustomEvent("mtsw-open-dm", {
        detail: { nodeId: node.node_id },
        bubbles: true,
        composed: true,
      })
    );
  }

  async _confirmRemove(node, confirmed = false) {
    const message = t(this.hass, "nodes.action.remove_confirm", { name: this._displayName(node) });
    // eslint-disable-next-line no-alert
    if (!confirmed && !window.confirm(message)) {
      return;
    }
    const removed = await this._call("remove_node", { node_id: node.node_id });
    if (removed) {
      // Usuwamy też z listy panelu, żeby wiersz zniknął natychmiast.
      this._patchNode(node.node_id, null, true);
      this.nodes = (this.nodes || []).filter((n) => n.node_id !== node.node_id);
      this._detail = null;
    }
  }

  _renderStar(node) {
    return html`
      <button
        class="star ${node.is_favorite ? "on" : ""}"
        title=${t(this.hass, node.is_favorite ? "nodes.action.unfavorite" : "nodes.action.favorite")}
        @click=${(e) => {
          e.stopPropagation();
          this._toggleFavorite(node);
        }}
      >
        ${node.is_favorite ? "★" : "☆"}
      </button>
    `;
  }

  /* Siedem kresek skoków jak w aplikacji: świeci tylko ta z numerem skoku, w kolorze od żółtego po fioletowy. */
  _renderHopBars(hops) {
    const colors = ["#EBB60C", "#F59E0B", "#F97316", "#F4581E", "#F4212E", "#D230A0", "#B03CFF"];
    const lit = Math.min(7, hops);
    return html`<span class="hop-bars" aria-hidden="true"
      >${colors.map(
        (color, i) => html`<i class=${i + 1 === lit ? "lit" : ""} style=${i + 1 === lit ? `background:${color}` : ""}></i>`
      )}</span
    >`;
  }

  /* Odczyty na karcie węzła, pogrupowane w wiersze tak jak w aplikacji. */
  _renderExtraLine(node) {
    const pl = (this.hass.language || "").startsWith("pl");
    const has = (v) => typeof v === "number";
    const item = (icon, label, value, unit = "", digits = 0) =>
      has(value)
        ? html`<span class="r"
            >${icon ? html`<ha-icon icon=${icon}></ha-icon>` : ""}${label}
            <b>${this._cardValue(value, unit, digits)}</b></span
          >`
        : null;
    const row = (items, cls = "") => {
      const shown = items.filter(Boolean);
      return shown.length ? html`<div class="stat-row ${cls}">${shown}</div>` : "";
    };
    const distance = this._distanceText(node);
    return html`
      <div class="stat-row">
        <span class="r"
          >${has(node.battery_level)
            ? node.battery_level > 100
              ? html`<ha-icon icon="mdi:power-plug"></ha-icon><b>${pl ? "ZASIL." : "PWD"}</b>`
              : html`<ha-icon icon="mdi:battery"></ha-icon><b>${node.battery_level}%</b>`
            : ""}
          ${has(node.voltage) ? this._cardValue(node.voltage, " V", 2) : ""}</span
        >
        <span class="place">
          ${distance
            ? html`<span class="r"
                ><ha-icon icon="mdi:map-marker-distance"></ha-icon>${pl ? "Odległość" : "Distance"} <b>${distance}</b></span
              >`
            : ""}
          ${item("mdi:image-filter-hdr", pl ? "Wys." : "Alt.", node.altitude, " m MSL")}
        </span>
      </div>
      ${this._renderLink(node, [
        ["mdi:signal-cellular-outline", "ChUtil", node.channel_utilization, "%", 1],
        ["mdi:waves", "AirUtil", node.air_util_tx, "%", 1],
        ["mdi:waveform", pl ? "Szum" : "Noise", node.noise_floor, " dBm", 0],
      ])}
      ${row([
        item("mdi:flash", pl ? "Nap." : "Volt.", node.supply_voltage, " V", 2),
        item("mdi:current-dc", pl ? "Prąd" : "Curr.", node.current, " mA", 1),
        item("mdi:thermometer", "Temp.", node.temperature, "°C", 1),
        item("mdi:water-percent", pl ? "Wilg." : "Hum.", node.humidity, "%"),
        item("mdi:gauge", "Baro", node.pressure, " hPa", 1),
        item("mdi:weather-windy", pl ? "Wiatr" : "Wind", node.wind_speed === null || node.wind_speed === undefined ? null : node.wind_speed * 3.6,
          ` km/h${node.wind_direction === null || node.wind_direction === undefined ? "" : ` ${node.wind_direction}°`}`, 1),
        item("mdi:speedometer", pl ? "Poryw" : "Gust", node.wind_gust ? node.wind_gust * 3.6 : null, " km/h", 1),
        item("mdi:weather-rainy", pl ? "Deszcz 1 h" : "Rain 1 h", node.rainfall_1h, " mm", 1),
        item("mdi:weather-pouring", pl ? "Deszcz 24 h" : "Rain 24 h", node.rainfall_24h, " mm", 1),
        item("mdi:white-balance-sunny", pl ? "Jasność" : "Lux", node.lux, " lx"),
        item("mdi:sun-wireless", "UV Lux", node.uv_lux, " lx", 0),
        item("mdi:radioactive", pl ? "Promien." : "Radiation", node.radiation, " µR/h", 1),
        item("mdi:ruler", pl ? "Odległość" : "Distance", node.distance_mm, " mm"),
        item("mdi:weight", pl ? "Waga" : "Weight", node.weight, " kg", 1),
        item("mdi:thermometer-lines", pl ? "Temp. gleby" : "Soil temp.", node.soil_temperature, "°C", 1),
        item("mdi:sprout", pl ? "Wilg. gleby" : "Soil hum.", node.soil_moisture, "%"),
        item("mdi:air-filter", "IAQ", node.iaq || null, ""),
        item("mdi:molecule", pl ? "Gaz" : "Gas", node.gas_resistance, " MΩ", 2),
        item("mdi:white-balance-sunny", pl ? "Światło białe" : "White light", node.white_lux, " lx"),
        item("mdi:remote", "IR", node.ir_lux, " lx"),
        item("mdi:weather-windy-variant", pl ? "Cisza" : "Lull", node.wind_lull ? node.wind_lull * 3.6 : null, " km/h", 1),
        ...(node.one_wire || []).map((v, i) => item("mdi:thermometer", `Temp. ${i + 1}`, v, "°C", 1)),
        item("mdi:molecule-co2", "CO2", node.co2, " ppm"),
        item("mdi:blur", "PM1.0", node.pm10, " µg/m³"),
        item("mdi:blur", "PM2.5", node.pm25, " µg/m³"),
        item("mdi:blur", "PM10", node.pm100, " µg/m³"),
        item("mdi:account-multiple", "PAX B:", node.pax_ble || node.pax_wifi ? node.pax_ble || 0 : null, ` W:${node.pax_wifi || 0}`),
      ], "sensors")}
      ${row(
        (node.power_channels || []).flatMap((c) => [
          item("mdi:flash", `${pl ? "Kan." : "Ch."} ${c.channel}`, c.voltage, " V", 2),
          item("mdi:current-dc", `${pl ? "Kan." : "Ch."} ${c.channel}`, c.current, " mA", 1),
        ]),
        "sensors"
      )}
      ${row(
        [
          item("", "TX:", node.packets_tx),
          item("", "RX:", node.packets_rx),
          item("", "B:", node.packets_rx_bad),
          item("", "D:", node.packets_rx_dupe),
          item("", pl ? "Przek.:" : "Relay:", node.packets_tx_relay),
        ],
        "packets"
      )}
      ${row([
        item("mdi:chip", "CPU", node.cpu_usage, "%"),
        item("mdi:chart-donut", "RAM", node.ram_percent, "%"),
        item("mdi:harddisk", "Flash", node.flash_percent, "%"),
        item("mdi:memory", "PSRAM", node.psram_percent, "%"),
        item("mdi:wifi", "Wi-Fi", node.wifi_rssi, " dBm"),
        item("mdi:bluetooth", "BLE", node.ble_rssi, " dBm"),
      ], "resources")}
    `;
  }

  /* Jak w aplikacji: przy skokach eter (same ikony) w tym samym wierszu, przy bezpośrednim
     połączeniu osobno SNR, RSSI i jakość, a eter z podpisami pod spodem. */
  _renderLink(node, ether) {
    const hops = node.is_gateway ? null : viaInfo(node).hops;
    const inHops = hops !== null && hops > 0;
    const readings = ether
      .filter(([, , value]) => typeof value === "number")
      .map(
        ([icon, label, value, unit, digits]) =>
          html`<span class="r" title=${label}
            ><ha-icon icon=${icon}></ha-icon>${inHops ? "" : label} <b>${this._cardValue(value, unit, digits)}</b></span
          >`
      );
    const info = hops === 0 && !node.via_mqtt ? signalInfo(node) : null;
    return html`
      ${info && (info.snr !== null || info.rssi !== null)
        ? html`<div class="stat-row signal">
            <span>${info.snr !== null ? html`SNR ${signalValue(this.hass, "snr", info.snr, `${info.snr.toFixed(2)} dB`)}` : ""}</span>
            <span>${info.rssi !== null ? html`RSSI ${signalValue(this.hass, "rssi", info.rssi, `${info.rssi} dBm`)}` : ""}</span>
            <span class="quality">${info.snr !== null ? signalBadge(this.hass, signalQuality(info.snr, null, getSignalPreset())) : ""}</span>
          </div>`
        : ""}
      ${inHops
        ? html`<div class="stat-row">
            <span class="r"
              ><ha-icon icon="mdi:rabbit"></ha-icon>${(this.hass.language || "").startsWith("pl") ? "Skoków" : "Hops"}
              <b>${hops}</b> ${this._renderHopBars(hops)} ${this._renderRelay(node)}</span
            >
            <span class="place">${readings}</span>
          </div>`
        : readings.length
          ? html`<div class="stat-row">${readings}</div>`
          : ""}
    `;
  }

  _cardValue(value, unit = "", digits = 0) {
    const text = value.toFixed(digits);
    return `${(this.hass.language || "").startsWith("pl") ? text.replace(".", ",") : text}${unit}`;
  }

  _renderRelay(node) {
    const { relay } = viaInfo(node);
    if (!relay) return "";
    const pool = relayNodes(this.nodes, node, relay);
    if (!pool.length) return "";
    const word = (this.hass.language || "").startsWith("pl") ? "przez" : "via";
    return html`${word}
    ${pool.map(
      (n) => html`<button class="relay node" style=${this._chipStyle(n)} title=${this._displayName(n)}
        @pointerdown=${(e) => e.stopPropagation()}
        @click=${(e) => {
          e.stopPropagation();
          pickRelay(relayMatches(this.nodes, node, relay), this.hass, (picked) => this._openDetail(picked));
        }}>${n.short_name || n.node_hex}</button>`
    )}`;
  }

  /* Nazwy ról jak w aplikacji. */
  _roleName(role) {
    if (!role) return "—";
    const names = {
      CLIENT: ["Klient", "Client"],
      CLIENT_MUTE: ["Klient pasywny", "Client Mute"],
      CLIENT_HIDDEN: ["Klient ukryty", "Client Hidden"],
      CLIENT_BASE: ["Klient bazowy", "Client Base"],
      ROUTER: ["Router", "Router"],
      ROUTER_LATE: ["Router opóźniony", "Router Late"],
      REPEATER: ["Przekaźnik", "Repeater"],
      TRACKER: ["Tracker", "Tracker"],
      SENSOR: ["Czujnik", "Sensor"],
    }[role];
    return names ? names[(this.hass.language || "").startsWith("pl") ? 0 : 1] : role;
  }

  /* Kolor węzła z jego numeru, tak samo jak w aplikacji. */
  _chipStyle(node) {
    const num = node.node_id >>> 0;
    const [r, g, b] = [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    const dark = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5;
    return `background:rgb(${r},${g},${b});color:${dark ? "#000" : "#fff"}`;
  }

  /* Status aktywności jak w aplikacji: ludzik obok tarczy i globusa. */
  _renderPresence(node) {
    const state = presenceState(node);
    if (!state) return "";
    return html`<ha-icon
      class="row-icon presence ${state}"
      icon=${state === "online" ? "mdi:account-check" : "mdi:account-off-outline"}
      title=${presenceText(this.hass, node)}
    ></ha-icon>`;
  }

  /* Ikony w prawym rogu karty jak NodeStatusIcons w aplikacji, w tej samej kolejności: status aktywności,
     niepełne dane, nie przyjmuje wiadomości, wyciszony, ulubiony; przy własnym węźle ikona radia. */
  _renderCornerIcons(node) {
    const pl = (this.hass.language || "").startsWith("pl");
    const own = Boolean(node.is_gateway);
    const icon = (name, title, cls = "") => html`<ha-icon class=${cls} icon=${name} title=${title}></ha-icon>`;
    return html`<span class="corner">
      ${own ? "" : this._renderPresence(node)}
      ${!node.hw_model || node.hw_model === "UNSET"
        ? icon("mdi:account-question-outline", pl ? "Niepełne dane węzła" : "Incomplete node")
        : ""}
      ${node.is_unmessagable ? icon("mdi:cellphone-off", pl ? "Niemonitorowany lub infrastruktura" : "Unmonitored or infrastructure") : ""}
      ${!own && (node.is_muted || isMuted(this._mutes, `dm:${node.node_id}`))
        ? icon("mdi:volume-off", pl ? "Wyciszony" : "Muted")
        : ""}
      ${!own && node.is_favorite
        ? html`<button class="star on" title=${t(this.hass, "nodes.action.unfavorite")}
            @click=${(e) => {
              e.stopPropagation();
              this._toggleFavorite(node);
            }}><ha-icon icon="mdi:star-outline"></ha-icon></button>`
        : ""}
      ${own ? icon("mdi:radio-handheld", pl ? "Twoje radio" : "Your radio", "own") : ""}
    </span>`;
  }

  updated() {
    saveView(this, "nodes", VIEW_FIELDS);
    // szczegóły zamówione plakietką z innego miejsca panelu
    if (this.openNodeId != null) {
      const wanted = (this.nodes || []).find((n) => n.node_id === this.openNodeId);
      if (wanted) {
        this.openNodeId = null;
        this.dispatchEvent(new CustomEvent("mtsw-node-opened"));
        this._openDetail(wanted);
      }
    }
    if (this.hass && this.entryId && this._mutesFor !== this.entryId) {
      this._mutesFor = this.entryId;
      this._loadMutes();
    }
  }

  async _loadMutes() {
    if (!this.entryId || !this.hass?.user?.is_admin) return;
    try {
      this._mutes = (await this.hass.callWS({ type: "meshtastic/mutes", entry_id: this.entryId })).mutes || {};
    } catch (err) {
      console.warn("MT_SW: nie udało się odczytać wyciszeń", err);
    }
  }

  _renderRow(node) {
    return html`
      <div
        class="node-card ${node.is_ignored ? "ignored" : ""} ${this._detail && this._detail.node_id === node.node_id ? "selected" : ""}"
        style="--node:rgb(${(node.node_id >>> 16) & 255},${(node.node_id >>> 8) & 255},${node.node_id & 255})"
        @click=${() => this._cardClick(node)}
        @pointerdown=${(e) => this._pressStart(e, node)}
        @pointermove=${(e) => this._pressMove(e)}
        @pointerup=${() => this._pressEnd()}
        @pointercancel=${() => this._pressEnd()}
        @contextmenu=${(e) => this._contextMenu(e, node)}
      >
        <div class="node-head">
          <span class="chip" style=${this._chipStyle(node)}>${node.short_name || "—"}</span>
          <div class="head-main">
          <div class="name-line">
          <span class="name">${this._displayName(node)}</span>
                    ${node.silent_since
            ? html`<span title=${t(this.hass, "watch.silent_badge")}>🔕</span>`
            : ""}
          ${node.is_gateway ? html`<span class="tag">${t(this.hass, "nodes.gateway")}</span>` : ""}
          ${node.via_mqtt ? html`<span class="tag mqtt">MQTT</span>` : ""}
          ${node.is_ignored ? html`<span class="tag muted">${t(this.hass, "nodes.ignored")}</span>` : ""}
          ${node.is_tracked ? html`<span class="dot" title=${t(this.hass, "nodes.tracked_hint")}></span>` : ""}
          ${node.signed ? html`<ha-icon class="row-icon" icon="mdi:shield-check" title=${t(this.hass, "nodes.signed_hint")}></ha-icon>` : ""}
          ${typeof node.latitude === "number" ? html`<ha-icon class="row-icon" icon="mdi:earth" title=${t(this.hass, "nodes.positioned_hint")}></ha-icon>` : ""}
          </div>
            <div class="sub-line">
              <span class="heard ${node.is_gateway || node.last_heard > Date.now() / 1000 - 7200 ? "" : "old"}" title=${this._absoluteTime(node.last_heard)}
                ><ha-icon icon="mdi:access-point"></ha-icon>${this._formatLastHeard(node.last_heard)}</span
              >
              ${node.uptime_seconds > 0
                ? html`<span><ha-icon icon="mdi:timer-outline"></ha-icon>${formatUptime(this.hass, node.uptime_seconds)}</span>`
                : ""}
              ${typeof node.nodes_online === "number"
                ? html`<span class="nb-count" @click=${(e) => { e.stopPropagation(); this._onlineSheet = node.node_id; }}
                    title=${(this.hass.language || "").startsWith("pl") ? "Aktywne węzły widziane przez to urządzenie (także przez przekaźniki)" : "Active nodes seen by this device (also through relays)"}
                    ><ha-icon icon="mdi:lan"></ha-icon>${node.nodes_online}</span>`
                : ""}
              ${node.neighbors && node.neighbors.length
                ? html`<span
                    class="nb-count"
                    title=${t(this.hass, "nodes.cat.neighbors")}
                    @click=${(e) => { e.stopPropagation(); this._openNeighbors(node); }}
                    ><ha-icon icon="mdi:account-group"></ha-icon>${node.neighbors.length}</span
                  >`
                : ""}
            </div>
          </div>
          ${this._renderCornerIcons(node)}
        </div>
        ${node.status_message
          ? html`<div class="node-desc"><ha-icon icon="mdi:text"></ha-icon>${node.status_message}</div>`
          : ""}
        ${this._renderExtraLine(node)}
        <div class="node-foot">
          <span>${hasDeviceImage(node.hw_model)
            ? html`<img class="device-thumb" src=${deviceImageUrl(node.hw_model)} alt="" loading="lazy" decoding="async" @error=${deviceImageFailed} />`
            : html`<ha-icon icon="mdi:radio-handheld"></ha-icon>`}${node.hw_model || "—"}</span>
          <span><ha-icon icon="mdi:account-outline"></ha-icon>${this._roleName(node.role)}</span>
          <span class="hex"><ha-icon icon="mdi:fingerprint"></ha-icon>${node.node_hex}</span>
        </div>
      </div>
    `;
  }

  /* AQI liczone jak w aplikacji (NowCast) z historii PM2.5 węzła. */
  async _loadNodeAqi(node) {
    if (typeof node.pm25 !== "number") return;
    const points = (await this._loadNodeHistory(node, "air_quality_metrics")) || [];
    const last = aqiChart(points)?.points.at(-1);
    // tylko aktualny odczyt: starszy niż 3 godziny nie jest już NowCast
    this._nodeAqi = { id: node.node_id, value: last && Date.now() - last.ts < 3 * 3600e3 ? last["air.aqi"] : null };
  }

  async _openDetail(node) {
    if (this._detail && this._detail.node_id !== node.node_id) {
      this._closeDetail();
      await this.updateComplete;
    }
    this._detail = node;
    this._loadNodeAqi(node);
    this._securityHelp = null;
    this._loadRemoteSession(node);
    this._loadMutes();
    this._traceHistory = [];
    this._neighborHistory = [];
    this._screen = null;
    this._neighborWindow = null;
    this._positionHistory = [];
    this._ondemandOpen = false;
    this._activeCategory = null;
    this._ensureCapabilities();
    if (!node.is_gateway) askPresenceOnOpen(this.hass, this.entryId, node.node_id);
  }

  /* Panorama dla jednego węzła: bramka i ten węzeł (aplikacja też pokazuje tylko jego). */
  _renderMeshView() {
    const pl = (this.hass.language || "").startsWith("pl");
    const nodes = (this.nodes || []).filter((n) => n.is_gateway || n.node_id === this._meshView);
    return html`<div class="mesh-view">
      <button class="mesh-view-close" aria-label=${pl ? "Zamknij" : "Close"} @click=${() => (this._meshView = null)}><ha-icon icon="mdi:close"></ha-icon></button>
      <mtsw-horizon-tab .hass=${this.hass} .nodes=${nodes} .focus=${this._meshView}></mtsw-horizon-tab>
    </div>`;
  }

  /* Przytrzymanie karty (dotyk) albo prawy przycisk myszy otwiera menu węzła. Ruch palca
     (przewijanie) przerywa odliczanie. */
  _pressStart(e, node) {
    this._pressEnd();
    this._pressed = false;
    if (e.pointerType === "mouse" || e.button) return;
    const { clientX: x, clientY: y } = e;
    this._press = { x, y, timer: setTimeout(() => this._openNodeMenu(node, x, y), 500) };
  }

  _pressMove(e) {
    if (this._press && Math.hypot(e.clientX - this._press.x, e.clientY - this._press.y) > 10) this._pressEnd();
  }

  _pressEnd() {
    if (this._press) clearTimeout(this._press.timer);
    this._press = null;
  }

  _contextMenu(e, node) {
    e.preventDefault();
    this._pressEnd();
    // Android zgłasza przytrzymanie także jako „contextmenu” — menu otwieramy raz
    if (!this._pressed) this._openNodeMenu(node, e.clientX, e.clientY);
  }

  _cardClick(node) {
    // kliknięcie po puszczeniu przytrzymanej karty nie otwiera szczegółów
    if (this._pressed) {
      this._pressed = false;
      return;
    }
    this._openDetail(node);
  }

  async _openNodeMenu(node, x, y) {
    this._pressEnd();
    this._pressed = true;
    const admin = Boolean(this.hass.user && this.hass.user.is_admin);
    if (node.is_gateway && !admin) return;
    let mutes = {};
    if (admin && !node.is_gateway) {
      try {
        mutes = (await this.hass.callWS({ type: "meshtastic/mutes", entry_id: this.entryId })).mutes || {};
        this._mutes = mutes;
      } catch (err) {
        console.warn("MT_SW: nie udało się odczytać wyciszeń", err);
      }
    }
    if (admin) await this._ensureCapabilities();
    this.renderRoot.querySelector("mtsw-node-menu").open(this._nodeMenuItems(node, mutes, admin), this._menuPlace(node, y));
  }

  /* Jak w aplikacji: okienko przy lewej krawędzi karty, pod polem wyszukiwania i nad paskiem zakładek. */
  _menuPlace(node, y) {
    const card = this.renderRoot.querySelector(".node-card");
    const search = this.renderRoot.querySelector(".search-bar");
    const tabs = this.getRootNode().querySelector?.(".tab-bar")?.getBoundingClientRect();
    return {
      x: card ? card.getBoundingClientRect().left : 8,
      y,
      top: Math.max(8, search ? search.getBoundingClientRect().bottom + 4 : 8),
      bottom: tabs && tabs.top > window.innerHeight / 2 ? tabs.top - 4 : window.innerHeight - 8,
    };
  }

  /* Pozycje, kolejność i potwierdzenia jak w menu węzła aplikacji (NodeContextMenu.kt). */
  _nodeMenuItems(node, mutes, admin) {
    const pl = (this.hass.language || "").startsWith("pl");
    const tr = (a, b) => (pl ? a : b);
    const name = this._displayName(node);
    const done = () => this._error || "";
    if (node.is_gateway) {
      // własny węzeł ma w aplikacji tylko zmianę statusu
      return [{
        icon: "mdi:note-text-outline",
        label: tr("Status aktualizacji", "Update status"),
        input: { title: tr("Status aktualizacji", "Update status"), value: node.status_message || "", max: 79 },
        run: async (value) => {
          const ok = await this._call("set_config", { group: "module", section: "statusmessage", values: { node_status: value.trim() } });
          return ok ? tr("Status zapisany.", "Status saved.") : done();
        },
      }];
    }
    const ignored = Boolean(node.is_ignored);
    const muteKey = `dm:${node.node_id}`;
    const muted = isMuted(mutes, muteKey);
    const items = [
      { icon: "mdi:message-text-outline", label: tr("Wiadomość", "Message"), disabled: ignored || Boolean(node.is_unmessagable), run: () => this._openDm(node) },
    ];
    if (admin) {
      items.push(
        {
          icon: "mdi:star-outline",
          label: node.is_favorite ? tr("Usuń z ulubionych", "Remove from favorites") : tr("Dodaj do ulubionych", "Add to favorites"),
          disabled: ignored,
          confirm: {
            title: tr("Ulubione", "Favorite"),
            text: node.is_favorite
              ? tr(`Usunąć węzeł '${name}' z ulubionych?`, `Remove '${name}' from favorites?`)
              : tr(`Dodać węzeł '${name}' do ulubionych?`, `Add '${name}' to favorites?`),
          },
          run: () => this._toggleFavorite(node).then(done),
        },
        {
          icon: muted ? "mdi:volume-off" : "mdi:volume-high",
          label: muted ? tr("Wyłącz wyciszenie", "Unmute") : tr("Wycisz powiadomienia", "Mute notifications"),
          confirm: {
            title: muted ? tr("Wyłącz wyciszenie", "Unmute") : tr("Wycisz powiadomienia", "Mute notifications"),
            text: muted
              ? tr(`Wyłączyć wyciszenie powiadomień dla '${name}'?`, `Unmute notifications for '${name}'?`)
              : tr(`Wyciszyć powiadomienia dla '${name}'?`, `Mute notifications for '${name}'?`),
          },
          run: async () => {
            const ok = await this._call("set_mute", { key: muteKey, duration: muted ? 0 : null });
            if (ok) await this._loadMutes();
            return ok ? (muted ? tr("Wyciszenie wyłączone.", "Unmuted.") : tr("Powiadomienia wyciszone.", "Notifications muted.")) : done();
          },
        }
      );
    }
    if (admin) {
      items.push(
        {
          icon: "mdi:routes",
          label: tr("Wyznaczanie trasy", "Trace route"),
          disabled: ignored,
          // radio przyjmuje jedno zapytanie o trasę na 30 s
          until: (this._lastTrace || 0) + 30000,
          waitLabel: (s) => tr(`Trasa za ${s} s`, `Trace route in ${s} s`),
          run: async () => {
            this._lastTrace = Date.now();
            await this._openDetail(node);
            await this._askNode(node, { id: "traceroute" });
          },
        },
        // bez MT_SW_FIRMWARE w bramce to zapytanie nie ma jak zadziałać
        ...(!this._mtsw ? [] : [{
          icon: "mdi:account-outline",
          label: tr("Zapytaj o status aktywności", "Ask for activity status"),
          run: async () => {
            const ok = await this._call("ondemand", { node_id: node.node_id, query: "presence" });
            return ok ? tr("Zapytanie wysłane.", "Request sent.") : done();
          },
        }])
      );
    }
    // jak w aplikacji: tylko dla węzła z pozycją; u nas widok sieci to panorama terenu z bramki
    if (validPoint(node)) {
      items.push({
        icon: "mdi:image-filter-center-focus",
        label: tr("Otwórz widok sieci", "Open mesh view"),
        run: () => {
          this._meshView = node.node_id;
        },
      });
    }
    if (admin) {
      items.push(
        { divider: true },
        {
          icon: "mdi:minus-circle-outline",
          label: ignored ? tr("Usuń z listy ignorowanych", "Remove from ignored") : tr("Zignoruj", "Ignore"),
          danger: true,
          confirm: {
            title: tr("Zignoruj", "Ignore"),
            text: ignored
              ? tr(`Usunąć '${name}' z listy ignorowanych? Twoje urządzenie zostanie zrestartowane po tej zmianie.`, `Remove '${name}' from the ignore list? Your device will reboot after this change.`)
              : tr(`Dodać '${name}' do listy ignorowanych?`, `Add '${name}' to the ignore list?`),
          },
          run: () => this._toggleIgnored(node).then(done),
        },
        {
          icon: "mdi:delete-outline",
          label: tr("Usuń", "Remove"),
          danger: true,
          disabled: ignored,
          confirm: {
            title: tr("Usuń", "Remove"),
            text: tr("Węzeł będzie usunięty z listy dopóki nie otrzymasz ponownie danych od niego.", "This node will be removed from your list until your node receives data from it again."),
          },
          run: () => this._confirmRemove(node, true).then(done),
        }
      );
    }
    return items;
  }

  /* "2 skoki via (ABCD)": liczba skoków z odmianą i — dla połączenia
     wieloskokowego — krótka nazwa przekaźnika, który ostatni przekazał pakiet. */
  /* SNR nad RSSI w jednej kolumnie — węższa tabela; tylko dla połączenia
     bezpośredniego (przy skokach oba odczyty dotyczą przekaźnika). */
  _renderSignal(node) {
    const info = signalInfo(node);
    if (!info || (info.snr === null && info.rssi === null)) {
      return t(this.hass, "common.unknown");
    }
    return html`${info.snr !== null ? html`<div>${signalValue(this.hass, "snr", info.snr, `${info.snr.toFixed(1)} dB`)}</div>` : ""}${info.rssi !== null
      ? html`<div class="rssi">${signalValue(this.hass, "rssi", info.rssi, `${info.rssi} dBm`)}</div>`
      : ""}`;
  }

  _renderHops(node) {
    const { hops, relay } = viaInfo(node);
    if (hops === null) {
      return t(this.hass, "common.unknown");
    }
    if (hops === 0) {
      return t(this.hass, "hops.direct");
    }
    return html`${formatHops(this.hass, hops)} ${this._renderHopBars(hops)}${relay && relayLabel(this.nodes, node, relay)
      ? html`<span class="via">${t(this.hass, "nodes.via")} (${relayLabel(this.nodes, node, relay)})</span>`
      : ""}`;
  }

  /* Wiadomość statusu, którą węzeł rozgłasza po sieci (moduł Status Message), i kiedy
     ją ostatnio odebraliśmy. Własna bramka nie ma czasu odbioru — status bierzemy z jej konfiguracji. */
  _statusText(node) {
    if (!node.status_message) {
      return "";
    }
    return html`${node.status_message}${node.status_ts
      ? html`<span class="via">${formatRelative(this.hass, node.status_ts)}</span>`
      : ""}`;
  }

  /* "5.5 dB / -101 dBm" z kolorami jakości (jak formatSignal w hops.js). */
  _signalDetail(info) {
    if (!info || (info.snr === null && info.rssi === null)) {
      return "";
    }
    const snr = info.snr !== null ? signalValue(this.hass, "snr", info.snr, `${info.snr.toFixed(1)} dB`) : "";
    const rssi = info.rssi !== null ? signalValue(this.hass, "rssi", info.rssi, `${info.rssi} dBm`) : "";
    return html`${snr}${info.snr !== null && info.rssi !== null ? " / " : ""}${rssi}`;
  }

  _detailRow(labelKey, value) {
    if (value === null || value === undefined || value === "") {
      return html``;
    }
    return html`
      <div class="detail-row">
        <span class="detail-label">${t(this.hass, labelKey)}</span>
        <span class="detail-value">${value}</span>
      </div>
    `;
  }

  _nameOf(nodeId) {
    const node = (this.nodes || []).find((n) => n.node_id === nodeId);
    if (node) {
      return this._displayName(node);
    }
    return `!${(nodeId >>> 0).toString(16).padStart(8, "0")}`;
  }

  /* Szybkie komendy z aplikacji: prywatna wiadomość, tylko po wymianie kluczy. */
  _renderQuickCommands(node) {
    if (node.is_gateway || !(this.hass.user && this.hass.user.is_admin)) return "";
    const ready = node.has_public_key && !node.key_mismatch;
    return html`
      <div class="detail-section">${t(this.hass, "commands.title")}</div>
      <div class="route-note">${t(this.hass, "commands.hint")}</div>
      ${ready ? "" : html`<div class="status error">🔒 ${t(this.hass, "commands.need_keys")}</div>`}
      ${[["/ping", "mdi:navigation-variant-outline"], ["/hello", "mdi:hand-wave-outline"], ["/test", "mdi:tune-variant"]].map(
        ([command, icon]) => html`<button class="cmd" ?disabled=${!ready || Boolean(this._busy)} @click=${() => this._sendCommand(node, command)}>
          <ha-icon icon=${icon}></ha-icon>
          <span><b>${command}</b><small>${t(this.hass, `commands.${command.slice(1)}`)}</small></span>
          <ha-icon icon="mdi:send-outline"></ha-icon>
        </button>`
      )}
    `;
  }

  async _sendCommand(node, text) {
    this._busy = text;
    this._notice = null;
    this._error = null;
    try {
      const result = await this.hass.callWS({
        type: "meshtastic/send_message",
        entry_id: this.entryId,
        node_id: node.node_id,
        text,
      });
      if (result.outcome === "queued") this._notice = t(this.hass, "commands.sent");
      else this._error = t(this.hass, "commands.failed");
    } catch (err) {
      console.error("MT_SW: szybka komenda", err);
      this._error = t(this.hass, "commands.failed");
    } finally {
      this._busy = null;
    }
  }

  _hopsValue(node) {
    const { hops, relay } = viaInfo(node);
    if (hops === null) return "";
    const pl = (this.hass.language || "").startsWith("pl");
    const via = relay ? relayLabel(this.nodes, node, relay) : "";
    return via ? `${hops} (${pl ? "przez" : "via"} ${via})` : `${hops}`;
  }

  _renderActions(node) {
    const busy = Boolean(this._busy);
    const tr = (key) => t(this.hass, key);
    const pl = (this.hass.language || "").startsWith("pl");
    const admin = this.hass.user && this.hass.user.is_admin;
    const toggle = (icon, label, on, run) => html`<label class="trow">
      <ha-icon icon=${icon}></ha-icon><span>${label}</span>
      <input type="checkbox" class="switch" .checked=${Boolean(on)} @change=${run} />
    </label>`;

    // jak w aplikacji: bez wiadomości dla własnego radia, węzłów bez odbierania i bez klucza
    const own = node.is_gateway;
    const licensed = (this.nodes || []).some((n) => n.is_gateway && n.is_licensed);
    const canMessage = !own && !node.is_unmessagable && (node.has_public_key || licensed);
    const muted = isMuted(this._mutes, `dm:${node.node_id}`);

    return html`
      <div class="arow">
        ${canMessage
          ? html`<button class="pill" ?disabled=${busy} @click=${() => this._openDm(node)}>
              <ha-icon icon="mdi:message-text-outline"></ha-icon>${pl ? "Bezpośrednia wiadomość" : "Direct message"}
            </button>`
          : ""}
        ${node.has_public_key && admin
          ? html`<mesh-share ?compact=${canMessage} .hass=${this.hass} .entryId=${this.entryId} .nodeId=${node.node_id}></mesh-share>`
          : ""}
        ${own
          ? ""
          : html`<button class="starbtn" title=${pl ? "Ulubiony" : "Favorite"} @click=${() => this._toggleFavorite(node)}>
              <ha-icon icon=${node.is_favorite ? "mdi:star" : "mdi:star-outline"}></ha-icon>
            </button>`}
      </div>
      ${toggle("mdi:bell-outline", pl ? "Zbieraj dane (śledź)" : "Collect data (track)", node.is_tracked, () => this._toggleTracked(node))}
      ${own
        ? ""
        : html`${toggle(node.is_ignored ? "mdi:volume-mute" : "mdi:volume-high", pl ? "Zignoruj" : "Ignore", node.is_ignored, () => this._toggleIgnored(node))}
            ${admin
              ? toggle(muted ? "mdi:volume-off" : "mdi:volume-high", pl ? "Wycisz powiadomienia" : "Mute notifications", muted, async () => {
                  if (await this._call("set_mute", { key: `dm:${node.node_id}`, duration: muted ? 0 : null })) await this._loadMutes();
                  this.requestUpdate();
                })
              : ""}
            <button class="trow del" ?disabled=${busy} @click=${() => this._confirmRemove(node)}>
              <ha-icon icon="mdi:delete-outline"></ha-icon><span>${pl ? "Usuń" : "Remove"}</span>
            </button>`}

      ${this._busy ? html`<div class="status">${tr("nodes.action.working")}</div>` : ""}
      ${this._notice ? html`<div class="status ok">${this._notice}</div>` : ""}
      ${this._error ? html`<div class="status error">${this._error}</div>` : ""}
    `;
  }

  /* Funkcje MT_SW (diagnostyka na żądanie) mają sens tylko na firmware MT_SW_FW w wersji 2 lub nowszej.
     Pytamy bramkę raz, przy pierwszym otwarciu szczegółów węzła — backend pamięta wynik,
     a na starym firmware nie zaczynamy od zbędnego pakietu do radia przy starcie panelu. */
  async _ensureCapabilities() {
    if (this._mtswRequested || !this.hass || !this.entryId) {
      return;
    }
    this._mtswRequested = true;
    try {
      const result = await this.hass.callWS({ type: "meshtastic/capabilities", entry_id: this.entryId });
      this._mtsw = Boolean(result && result.supported);
    } catch (err) {
      // bramka jeszcze niegotowa — spróbujemy przy następnym otwarciu
      this._mtswRequested = false;
      this._mtsw = false;
    }
  }

  /* Widok jednej kategorii naraz — po wybraniu następnej poprzednia znika,
     żeby okno nie rosło z każdym kliknięciem. */
  _resetViews() {
    this._selectedTs = undefined;
    this._traceroute = null;
    this._traceHistory = [];
    this._neighborHistory = [];
    this._positionHistory = [];
    this._activeCategory = null;
    this._screen = null;
    this._neighborWindow = null;
  }

  async _showHistory(node, id) {
    // jak w aplikacji: historia kategorii to osobny ekran nad szczegółami węzła
    this._resetViews();
    this._activeCategory = id;
    this._screen = id;
    this._expanded = false;
    this._historyRange = "24h";
    switch (id) {
      case "position":
        await this._loadPositionHistory(node);
        break;
      case "traceroute":
        await this._loadTraceHistory(node);
        break;
      case "neighbors":
        await this._loadNeighborHistory(node);
        break;
      default:
        break;
    }
  }

  /* "Poproś": wysyła zapytanie do węzła, a po udanej odpowiedzi od razu
     pokazuje historię tej kategorii, żeby nowy odczyt było widać bez drugiego
     kliknięcia. Trasa pokazuje sam wynik. */
  async _askNode(node, category) {
    const payload = { node_id: node.node_id };
    if (category.id === "traceroute") {
      const started = performance.now();
      const route = await this._call("traceroute", payload);
      if (route && typeof route === "object") {
        this._traceroute = { ...route, seconds: (performance.now() - started) / 1000 };
        if (this._screen === "traceroute") await this._loadTraceHistory(node);
      }
      return;
    }
    // jak w aplikacji: prośba nie zmienia ekranu, odpowiedź pojawia się w historii
    const done = category.telemetry
      ? await this._call("request_telemetry", { ...payload, telemetry_type: category.telemetry })
      : await this._call(category.ask, payload);
    if (done && this._screen === "neighbors") {
      await new Promise((resolve) => setTimeout(resolve, 600));
      await this._loadNeighborHistory(node);
    }
  }

  /* RouteDiscovery niesie same przeskoki pośrednie — bez nadawcy i celu.
     Żeby trasa dała się przeczytać, doklejamy oba końce i budujemy łańcuch:
     bramka -> przeskok -> ... -> cel. SNR dotyczy odcinków, więc jest ich
     o jeden mniej niż węzłów; wartości są w czwartych częściach decybela. */
  _closeDetail() {
    this._devicePicture = null;
    this._detail = null;
    this._manage = null;
    this._traceroute = null;
    this._traceHistory = [];
    this._neighborHistory = [];
    this._positionHistory = [];
    this._ondemandOpen = false;
    this._activeCategory = null;
    this._notice = null;
    this._error = null;
    this._screen = null;
    this._neighborWindow = null;
  }

  async _loadTraceHistory(node) {
    if (!this.entryId) {
      return;
    }
    try {
      const result = await this.hass.callWS({
        type: "meshtastic/traceroute_history",
        entry_id: this.entryId,
        node_id: node.node_id,
      });
      this._traceHistory = (result && result.routes) || [];
    } catch (err) {
      console.error("MT_SW: nie udało się pobrać historii tras", err);
      this._traceHistory = [];
    }
  }

  async _loadNodeHistory(node, kind) {
    try {
      const result = await this.hass.callWS({
        type: "meshtastic/node_history",
        entry_id: this.entryId,
        node_id: node.node_id,
        kind,
      });
      return applyPoints(node.node_id, (result && result.points) || []);
    } catch (err) {
      console.error("MT_SW: nie udało się pobrać historii", kind, err);
      return [];
    }
  }

  /* Ikonka sąsiadów na liście: od razu okno z ostatnio odebranym pakietem, jak w aplikacji. */
  async _openNeighbors(node) {
    const list = (node.neighbors || []).map((nb) => ({ node_id: nb.node_id, snr: nb.snr }));
    const current = { nodeId: node.node_id, ts: null, count: list.length, list };
    this._neighborWindow = current;
    if (!this.entryId) return;
    const last = (await this._loadNodeHistory(node, "neighbor_count")).at(-1);
    // tylko gdy okno nadal jest to samo i nikt nie przeszedł już do mapy
    if (last?.neighbors && this._neighborWindow === current) this._showNeighborPacket(node.node_id, last, false);
  }

  /* Okno jednego pakietu. Starsze wpisy mają tylko liczbę sąsiadów, bez listy. */
  _showNeighborPacket(nodeId, point, inPanel) {
    this._neighborWindow = {
      nodeId,
      inPanel,
      ts: point.ts,
      count: point.count,
      list: point.neighbors ? point.neighbors.map(([id, snr]) => ({ node_id: id, snr })) : null,
    };
  }

  async _loadNeighborHistory(node) {
    this._neighborHistory = await this._loadNodeHistory(node, "neighbor_count");
    this._neighborRequests = (await this._loadNodeHistory(node, "neighbor_request")) || [];
  }

  /* Lista jak w aplikacji: odebrane same z siebie, ręczne prośby i prośby bez odpowiedzi. */
  _neighborRows(history) {
    const answered = new Set();
    const rows = history.map((p) => {
      const ask = (this._neighborRequests || []).find((r) => !answered.has(r.ts) && p.ts >= r.ts - 30e3 && p.ts - r.ts < 180e3);
      if (ask) answered.add(ask.ts);
      return { p, ts: p.ts, requested: Boolean(ask) };
    });
    const open = this._ranged(this._neighborRequests || []).filter((r) => !answered.has(r.ts) && Date.now() - r.ts > 180e3);
    return [...rows, ...open.map((r) => ({ p: null, ts: r.ts, requested: true }))].sort((a, b) => b.ts - a.ts).slice(0, 200);
  }

  async _loadPositionHistory(node) {
    if (!this.entryId) {
      return;
    }
    this._positionHistory = await this._loadNodeHistory(node, "position");
  }

  _gatewayId() {
    const gateway = (this.nodes || []).find((n) => n.is_gateway);
    return gateway ? gateway.node_id : null;
  }

  _fullName(nodeId) {
    const node = (this.nodes || []).find((n) => n.node_id === nodeId);
    const name = this._nameOf(nodeId);
    return node?.short_name && node.short_name !== name ? `${name} (${node.short_name})` : name;
  }

  _renderChain(labelKey, chain, snrs, preset) {
    if (!chain || chain.length < 2) {
      return html``;
    }
    return html`
      <div class="sheet-title">${t(this.hass, labelKey)}:</div>
      ${chain.map((hop, index) => {
        const raw = snrs && snrs[index] !== undefined && snrs[index] !== UNKNOWN_SNR ? snrs[index] / 4 : null;
        return html`
          <div class="hop-name">■ ${this._fullName(hop)}</div>
          ${index < chain.length - 1
            ? html`<div class="hop-snr">
                ⇊ ${raw === null ? t(this.hass, "common.unknown") : signalValue(this.hass, "snr", raw, `${raw.toFixed(2)} dB`, preset)}
              </div>`
            : ""}
        `;
      })}
    `;
  }

  /* Okno jak w aplikacji: tytuł, zamknięcie, treść. */
  _renderSheet(title, body, close) {
    return html`<div class="scrim sheet-scrim" @click=${(e) => { e.stopPropagation(); close(); }}>
      <div class="dialog sheet" @click=${(e) => e.stopPropagation()}>
        <div class="dialog-header">
          <span>${title}</span>
          <button class="close" @click=${close}><ha-icon icon="mdi:close"></ha-icon></button>
        </div>
        <div class="dialog-body">${body}</div>
      </div>
    </div>`;
  }

  /* Urządzenie przysyła tylko liczbę aktywnych węzłów, bez ich listy. */
  _renderOnlineSheet() {
    const node = (this.nodes || []).find((n) => n.node_id === this._onlineSheet);
    if (!node || typeof node.nodes_online !== "number") return "";
    const pl = (this.hass.language || "pl").startsWith("pl");
    return this._renderSheet(
      pl ? "Aktywne węzły" : "Online nodes",
      html`
        <p>${pl
          ? `To urządzenie widzi ${node.nodes_online} aktywnych węzłów: słyszanych bezpośrednio i przez przekaźniki. Samo je liczy i przysyła tylko liczbę, bez listy.`
          : `This device sees ${node.nodes_online} online nodes, heard directly or through relays. It counts them itself and sends only the number, not the list.`}</p>
        <p>${pl
          ? "Węzły słyszane bezpośrednio to sąsiedzi (ikonka z ludzikami)."
          : "Directly heard nodes are the neighbours (the people icon)."}</p>
      `,
      () => (this._onlineSheet = null)
    );
  }

  /* Dodawanie kontaktu w okienku, jak inne okna panelu. */
  _renderAddContact() {
    if (!this._adding) return "";
    const field = (name, key, extra) => html`<label class="add-field">
      <span>${t(this.hass, key)}</span>
      <input name=${name} ?required=${extra.required} maxlength=${extra.max} autocomplete="off" />
    </label>`;
    return this._renderSheet(
      t(this.hass, "contact.add"),
      html`<form class="add-form" @submit=${(e) => this._addContact(e)}>
        ${field("id", "contact.id", { required: true, max: 12 })}
        ${field("long", "contact.long", { required: true, max: 39 })}
        ${field("short", "contact.short", { max: 4 })}
        ${this._addResult ? html`<div class="status">${t(this.hass, this._addResult)}</div>` : ""}
        <button class="sheet-button" type="submit">${t(this.hass, "contact.save")}</button>
      </form>`,
      () => (this._adding = false)
    );
  }

  _closeScreen() {
    this._resetViews();
  }

  _iconButton(icon, label, action, disabled = false) {
    return html`<button class="icon-btn" title=${label} aria-label=${label} ?disabled=${disabled} @click=${action}><ha-icon icon=${icon}></ha-icon></button>`;
  }

  /* Ekran historii jak w aplikacji: pasek tytułu, zakres czasu, wykres, pod nim lista. */
  _screenFrame(node, id, count, { controls = "", chart = "", list = "" }) {
    const pl = (this.hass.language || "pl").startsWith("pl");
    const category = CATEGORIES.find((c) => c.id === id);
    const ask = this.hass.user?.is_admin && category?.ask;
    return html`<div class="screen ${this._expanded ? "expanded" : ""}">
      <div class="screen-bar">
        ${this._iconButton("mdi:arrow-left", pl ? "Wstecz" : "Back", () => this._closeScreen())}
        <span class="screen-title"><b>${this._displayName(node)}</b>
          <small>${t(this.hass, `nodes.cat.${id}`)}${count === null ? "" : ` (${pl ? "odczyty" : "readings"}: ${count})`}</small></span>
        ${chart ? this._iconButton(this._expanded ? "mdi:format-list-bulleted" : "mdi:chart-bar",
          this._expanded ? (pl ? "Pokaż listę" : "Show list") : pl ? "Powiększ wykres" : "Expand chart",
          () => (this._expanded = !this._expanded)) : ""}
        ${ask ? this._iconButton("mdi:refresh", t(this.hass, `nodes.cat.ask.${id}`), () => this._askNode(node, category), Boolean(this._busy)) : ""}
      </div>
      <div class="screen-controls">${controls}</div>
      ${chart ? html`<div class="screen-chart">${chart}</div>` : ""}
      <div class="screen-list">${list}</div>
    </div>`;
  }

  /* Wykres z dotknięciem: zaznacza najbliższy wpis i przewija do niego listę. */
  _screenChart(points, series) {
    if (points.length < 2) {
      const pl = (this.hass.language || "pl").startsWith("pl");
      return html`<p class="route-note">${pl ? "Wykres pojawi się od dwóch wpisów." : "The chart appears from two entries."}</p>`;
    }
    return html`<div @mtsw-point=${async (e) => {
        this._selectedTs = e.detail;
        await this.updateComplete;
        this.renderRoot.querySelector(".screen-list .log.on")?.scrollIntoView({ block: "nearest" });
      }}>
      <mesh-line-chart legend-below .points=${points} .series=${series} .selected=${this._selectedTs} .unit=${""}
        .height=${this._expanded ? 380 : 190} .fit=${true} .language=${this.hass.language}
        .emptyLabel=${t(this.hass, "nodes.history.empty")}></mesh-line-chart>
    </div>`;
  }

  /* Sąsiedzi: jak w aplikacji najpierw wykres i lista zgłoszeń; mapa dopiero z okna szczegółów. */
  _renderNeighborScreen(node) {
    const pl = (this.hass.language || "pl").startsWith("pl");
    const history = this._ranged(this._neighborHistory || []);
    const points = history.map((p) => {
      const snrs = (p.neighbors || []).map(([, snr]) => snr).filter((v) => typeof v === "number");
      return { ...p, snr: snrs.length ? snrs.reduce((a, b) => a + b, 0) / snrs.length : null };
    });
    return this._screenFrame(node, "neighbors", history.length, {
      controls: this._renderRangeBar(true),
      chart: this._screenChart(points, [
        { key: "count", label: t(this.hass, "nodes.history.neighbor_count"), color: "#4FC3F7" },
        { key: "snr", label: pl ? "Średni SNR (dB)" : "Mean SNR (dB)", color: "#F5C839", axis: "right" },
      ]),
      list: this._neighborRows(history).length
        ? this._neighborRows(history).map(({ p, ts, requested }) => html`<button class="log ${ts === this._selectedTs ? "on" : ""}"
            @click=${() => {
              this._selectedTs = ts;
              if (p) this._showNeighborPacket(node.node_id, p, true);
            }}>
            <span class="log-icon"><ha-icon icon=${p ? "mdi:account-group" : "mdi:account-off-outline"}></ha-icon></span>
            <b>${this._absoluteTime(ts / 1000)} - ${requested ? (pl ? "Poproszono ręcznie" : "Requested manually") : pl ? "Odebrano automatycznie" : "Received automatically"}${p ? "" : ` - ${pl ? "Brak odpowiedzi" : "No response"}`}</b>
          </button>`)
        : html`<p class="route-note">${t(this.hass, "nodes.history.empty")}</p>`,
    });
  }

  /* Okno wybranego pakietu; mapa dopiero po kliknięciu przycisku na dole, jak w aplikacji. */
  _renderNeighborWindow(inPanel) {
    const view = this._neighborWindow;
    if (!view || Boolean(view.inPanel) !== inPanel) return "";
    const node = (this.nodes || []).find((n) => n.node_id === view.nodeId);
    if (!node) return "";
    const pl = (this.hass.language || "pl").startsWith("pl");
    const list = view.list || [];
    const title = t(this.hass, "nodes.cat.neighbors");
    const close = () => (this._neighborWindow = null);
    if (view.map) {
      const byId = new Map((this.nodes || []).map((n) => [n.node_id, n]));
      const missing = list.filter((nb) => !hasValidPosition(byId.get(nb.node_id))).length;
      return this._renderSheet(
        title,
        html`${this._renderNeighborMap(node, list, byId)}
          ${missing
            ? html`<div class="sheet-warn">${pl
                ? `Na mapie nie ma ${missing} z ${list.length} sąsiadów, bo nie znamy ich pozycji.`
                : `${missing} of ${list.length} neighbours are not on the map: their position is unknown.`}</div>`
            : ""}`,
        close
      );
    }
    const empty = view.list
      ? pl ? "Brak listy sąsiadów." : "No neighbour list."
      : pl ? `Ten wpis ma tylko liczbę sąsiadów (${view.count}), bez listy.` : `This entry has only the number of neighbours (${view.count}), no list.`;
    return this._renderSheet(
      title,
      html`${view.ts ? html`<div class="route-note">${this._absoluteTime(view.ts / 1000)}</div>` : ""}
        ${list.map((nb) => html`<div class="hop-name">• ${this._fullName(nb.node_id)}
          ${typeof nb.snr === "number" ? html`(SNR: ${signalValue(this.hass, "snr", nb.snr, `${nb.snr.toFixed(1)} dB`)})` : ""}</div>`)}
        ${list.length
          ? html`<div class="sheet-actions"><button class="sheet-button" @click=${() => (this._neighborWindow = { ...view, map: true })}>${pl ? "Pokaż na mapie" : "Show on map"}</button></div>`
          : html`<div class="route-note">${empty}</div>`}`,
      close
    );
  }

  _renderNeighborMap(node, list, byId) {
    if (!hasValidPosition(node)) {
      return html`<div class="sheet-warn">${(this.hass.language || "pl").startsWith("pl")
        ? "Nie znamy pozycji tego węzła, więc nie ma mapy."
        : "This node's position is unknown, so there is no map."}</div>`;
    }
    const dark = Boolean(this.hass.themes && this.hass.themes.darkMode);
    const at = (n) => ({ latitude: n.latitude, longitude: n.longitude, label: n.short_name || n.long_name || n.node_hex });
    const near = list.map((nb) => ({ nb, peer: byId.get(nb.node_id) })).filter(({ peer }) => hasValidPosition(peer));
    return html`<mesh-mini-map
      .height=${260}
      .dark=${dark}
      .markers=${[{ ...at(node), main: true }, ...near.map(({ peer }) => at(peer))]}
      .links=${near.map(({ nb, peer }) => ({
        from: at(node),
        to: at(peer),
        color: SIGNAL_HEX[dark ? "dark" : "light"][typeof nb.snr === "number" ? signalQuality(nb.snr) : "none"],
        label: typeof nb.snr === "number" ? `${nb.snr.toFixed(1)} dB` : "",
      }))}
    ></mesh-mini-map>`;
  }

  _renderTraceroute(node) {
    const route = this._traceroute;
    if (!route) {
      return html``;
    }
    const gateway = this._gatewayId();
    const towards = [gateway, ...(route.route || []), node.node_id].filter(
      (id) => id !== null && id !== undefined
    );
    const back = [node.node_id, ...(route.routeBack || []), gateway].filter(
      (id) => id !== null && id !== undefined
    );

    const direct = (route.route || []).length === 0;

    return this._renderSheet(
      t(this.hass, "nodes.cat.traceroute"),
      html`
      ${this._renderChain("nodes.traceroute.towards", towards, route.snrTowards, route.modemPreset)}
      ${route.routeBack ? this._renderChain("nodes.traceroute.back", back, route.snrBack, route.modemPreset) : ""}
      ${route.seconds
        ? html`<div class="route-note">${PL("Route time: {s} s").replace("{s}", route.seconds.toFixed(1))}</div>`
        : ""}
      ${direct
        ? html`<div class="route-note">${t(this.hass, "nodes.traceroute.direct")}</div>`
        : ""}
      ${renderTracerouteMapAction({
        hass: this.hass,
        view: buildTraceView(route, node.node_id, gateway),
        nodes: this.nodes,
        onShow: (view) => this._showTraceOnMap(view),
      })}
      `,
      () => (this._traceroute = null)
    );
  }

  /* Okno szczegółów zamykamy, a panel przełącza się na zakładkę Mapa. */
  _showTraceOnMap(view) {
    this._closeDetail();
    this.dispatchEvent(
      new CustomEvent("mtsw-show-traceroute", { detail: { view }, bubbles: true, composed: true })
    );
  }

  /* Liczba skoków w kolejnych pomiarach trasy: jedna oś czasu dla całej historii,
     dwie linie — w przód (route) i powrotna (routeBack). Skoki to pośrednie węzły
     z RouteDiscovery, tak samo jak w opisie trasy ("bez skoków" = pusta lista). */
  _traceHopPoints() {
    return (this._traceHistory || []).filter((entry) => !entry.no_response).map((entry) => {
      const route = entry.route || {};
      return {
        ts: entry.ts,
        towards: (route.route || []).length,
        back: Array.isArray(route.routeBack) ? route.routeBack.length : null,
      };
    });
  }

  _renderTraceScreen(node) {
    const pl = (this.hass.language || "pl").startsWith("pl");
    const history = this._ranged(this._traceHistory || []);
    const points = this._ranged(this._traceHopPoints());
    return this._screenFrame(node, "traceroute", history.length, {
      controls: this._renderRangeBar(true),
      chart: this._screenChart(points, [
        { key: "towards", label: t(this.hass, "nodes.traceroute.hops_towards"), color: "#4FC3F7" },
        { key: "back", label: t(this.hass, "nodes.traceroute.hops_back"), color: "#66BB6A" },
      ]),
      list: history.length
        ? history.slice().reverse().map((entry) => this._renderTraceCard(entry, pl))
        : html`<p class="route-note">${t(this.hass, "nodes.history.empty")}</p>`,
    });
  }

  /* Karta trasy jak w aplikacji (TracerouteLog.kt): czas, skąd się wzięła, wynik i skoki. */
  _renderTraceCard(entry, pl) {
    const route = entry.route || {};
    const towards = (route.route || []).length;
    const back = Array.isArray(route.routeBack) ? route.routeBack.length : 0;
    const traced = entry.kind === "traced_by";
    const hopsText = (n) => `${n} ${!pl ? (n === 1 ? "hop" : "hops") : n === 1 ? "skok" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "skoki" : "skoków"}`;
    let summary;
    let icon;
    if (entry.no_response) [summary, icon] = [pl ? "Brak odpowiedzi" : "No response", "mdi:account-off-outline"];
    else if (!towards && (traced || !back)) [summary, icon] = [pl ? "Bezpośrednio" : "Direct", "mdi:account-group"];
    else if (traced || towards === back) [summary, icon] = [hopsText(towards), "mdi:routes"];
    else [summary, icon] = [pl ? `Skoki do: ${towards}. Skoki od: ${back}` : `Hops towards: ${towards}. Hops back: ${back}`, "mdi:routes"];
    const tracer = traced ? (this.nodes || []).find((n) => n.node_id === route.origin) : null;
    const label = traced
      ? `${pl ? "Trasę sprawdził" : "Traced by"}: ${tracer ? this._displayName(tracer) : `!${(route.origin >>> 0).toString(16)}`}`
      : entry.kind === "observed"
        ? pl ? "Odebrana automatycznie" : "Received automatically"
        : pl ? "Zlecona ręcznie" : "Requested manually";
    if (traced) icon = "mdi:account-search";
    if (entry.kind === "observed") icon = "mdi:eye-outline";
    const metric = (color, text) => html`<span><i style="background:${color}"></i>${text}</span>`;
    return html`<div class="position-card trace ${entry.ts === this._selectedTs ? "selected" : ""}" @click=${() => {
        this._selectedTs = entry.ts;
        if (!entry.no_response) this._traceroute = route;
      }}>
      <div><b>${this._absoluteTime(entry.ts / 1000)}</b><ha-icon class="end" icon=${icon}></ha-icon></div>
      <span class="label">${label}</span>
      <span class="muted">${summary}</span>
      ${entry.no_response ? "" : html`<div>
        ${metric("#2196F3", `${pl ? "Skoki w przód" : "Forward hops"}: ${towards}`)}
        ${traced ? "" : metric("#4CAF50", `${pl ? "Skoki powrotne" : "Return hops"}: ${back}`)}
        ${typeof entry.rtt === "number" ? metric("#FF8800", `${pl ? "Trasa w obie strony" : "Round trip"}: ${entry.rtt.toLocaleString(this.hass.language, { minimumFractionDigits: 1 })} s`) : ""}
      </div>`}
    </div>`;
  }

  /* Zakres historii jak w aplikacji (1 godz., 1 dzień, 7 dni…); "all" = wszystko, co zapisano. */
  static get RANGES() {
    return [
      ["1h", 3600e3],
      ["24h", 86400e3],
      ["7d", 7 * 86400e3],
      ["14d", 14 * 86400e3],
      ["30d", 30 * 86400e3],
      ["all", 0],
    ];
  }

  _ranged(points) {
    const entry = MeshNodesTab.RANGES.find(([id]) => id === this._historyRange);
    const span = entry ? entry[1] : 0;
    if (!span || !points) {
      return points || [];
    }
    const from = Date.now() - span;
    return points.filter((p) => p.ts >= from);
  }

  _renderRangeBar(force = false) {
    if (!force) {
      return html``;
    }
    return html`
      <div class="range-bar">
        ${MeshNodesTab.RANGES.map(
          ([key]) => html`
            <button
              class="range-chip ${this._historyRange === key ? "active" : ""}"
              @click=${() => {
                this._historyRange = key;
                this._selectedTs = undefined;
              }}
            >
              ${t(this.hass, `nodes.range.${key}`)}
            </button>
          `
        )}
      </div>
    `;
  }

  _distanceText(node) {
    const gateway = (this.nodes || []).find((n) => n.is_gateway);
    if (!gateway || gateway.node_id === node.node_id || !validPoint(gateway) || !validPoint(node)) {
      return "";
    }
    const rad = (d) => (d * Math.PI) / 180;
    const dLat = rad(node.latitude - gateway.latitude);
    const dLon = rad(node.longitude - gateway.longitude);
    const h =
      Math.sin(dLat / 2) ** 2 + Math.cos(rad(gateway.latitude)) * Math.cos(rad(node.latitude)) * Math.sin(dLon / 2) ** 2;
    const metres = 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
    return metres < 1000
      ? `${Math.round(metres)} m`
      : `${(metres / 1000).toLocaleString(this.hass.language, { maximumFractionDigits: 1 })} km`;
  }

  /* Minimapa pozycji węzła (jak w aplikacji); przy historii pozycji zastępuje ją mapa ze śladem. */
  _renderMiniMap(node) {
    if (!validPoint(node)) {
      return html``;
    }
    const url = `https://www.openstreetmap.org/?mlat=${node.latitude}&mlon=${node.longitude}#map=16/${node.latitude}/${node.longitude}`;
    return html`
      <mesh-mini-map
        .points=${[{ latitude: node.latitude, longitude: node.longitude }]}
        .badge=${this._distanceText(node)}
        .dark=${Boolean(this.hass && this.hass.themes && this.hass.themes.darkMode)}
      ></mesh-mini-map>
      <div class="route-note">
        <a href=${url} target="_blank" rel="noopener noreferrer">
          ${node.latitude.toFixed(5)}, ${node.longitude.toFixed(5)}
        </a>
      </div>
    `;
  }

  _renderPositionScreen(node) {
    const ranged = this._ranged(this._positionHistory || []);
    const track = ranged.filter((p) => !p.empty && validPoint(p));
    return this._screenFrame(node, "position", ranged.length, {
      controls: this._renderRangeBar(true),
      chart: track.length
        ? html`<mesh-mini-map
            .points=${track}
            .track=${true}
            .height=${this._expanded ? 420 : 240}
            .selected=${this._selectedTs}
            .dark=${Boolean(this.hass && this.hass.themes && this.hass.themes.darkMode)}
            @point-select=${(e) => (this._selectedTs = e.detail.ts)}
          ></mesh-mini-map>`
        : "",
      list: ranged.length
        ? html`${ranged.slice().reverse().slice(0, 100).map((p) => this._renderPositionCard(p))}`
        : html`<p class="route-note">${t(this.hass, "nodes.history.empty")}</p>`,
    });
  }

  /* Wpis pozycji jak w aplikacji (PositionLogComponents.kt): czas, współrzędne, satelity, wysokość, prędkość, kierunek. */
  _renderPositionCard(p) {
    const pl = (this.hass.language || "pl").startsWith("pl");
    const has = (v) => v !== null && v !== undefined;
    const item = (color, text) => html`<span><i style="background:${color}"></i>${text}</span>`;
    const fix = !p.empty && has(p.latitude) && has(p.longitude);
    return html`<div class="position-card ${p.ts === this._selectedTs ? "selected" : ""}" @click=${() => (this._selectedTs = p.ts)}>
      <b>${this._absoluteTime(p.ts / 1000)}</b>
      <div>
        ${fix
          ? html`${item("#2196F3", `${pl ? "Szerokość geograficzna" : "Latitude"}: ${Number(p.latitude).toFixed(5)}`)}
              ${item("#4CAF50", `${pl ? "Długość geograficzna" : "Longitude"}: ${Number(p.longitude).toFixed(5)}`)}`
          : html`<span>${t(this.hass, "nodes.history.position_empty")}</span>`}
        ${has(p.satsInView) ? html`<span class="end">${pl ? "Sat." : "Sats"}: ${p.satsInView}</span>` : ""}
      </div>
      ${fix
        ? html`<div>
            ${has(p.altitude) ? item("#9C27B0", `Alt: ${p.altitude} m`) : ""}
            ${p.groundSpeed ? item("#FFD700", `${p.groundSpeed} km/h`) : ""}
            ${p.groundTrack ? html`<span class="end">${pl ? "Kierunek" : "Heading"}: ${Math.round(p.groundTrack * 1e-5)}°</span>` : ""}
          </div>`
        : ""}
    </div>`;
  }

  /* Ekran wybranej kategorii, nad szczegółami węzła. */
  _renderScreen(node) {
    const id = this._screen;
    if (!id) return "";
    let body;
    if (METRIC_VIEWS[id]) {
      body = html`<mtsw-health-metrics screen .hass=${this.hass} .entryId=${this.entryId} .nodes=${this.nodes}
          .embed=${{ node, metric: METRIC_VIEWS[id] }} @mtsw-screen-close=${() => this._closeScreen()}>
        </mtsw-health-metrics>`;
    } else if (id === "neighbors") {
      body = this._renderNeighborScreen(node);
    } else if (id === "traceroute") {
      body = this._renderTraceScreen(node);
    } else if (id === "position") {
      body = this._renderPositionScreen(node);
    } else {
      body = this._screenFrame(node, id, null, {});
    }
    return html`<div class="screen-layer">${body}</div>`;
  }

  /* Kafelek odczytu w karcie Telemetria. */
  _tile(icon, label, value, unit, digits = 0) {
    if (typeof value !== "number") return "";
    return html`<div class="tile"><ha-icon icon=${icon}></ha-icon>
      <span><small>${label}</small><b>${this._cardValue(value, unit, digits)}</b></span></div>`;
  }

  _categoryTiles(node, id) {
    const pl = (this.hass.language || "").startsWith("pl");
    // jak w aplikacji: kafle mają tylko środowisko, zasilanie i jakość powietrza
    const num = (v) => typeof v === "number";
    if (id === "environment") {
      const { temperature: temp, humidity: hum } = node;
      let dew = null;
      if (typeof temp === "number" && typeof hum === "number" && hum > 0) {
        const g = Math.log(hum / 100) + (17.62 * temp) / (243.12 + temp);
        dew = (243.12 * g) / (17.62 - g);
      }
      return [
        this._tile("mdi:thermometer", "Temp.°", temp, "°C", 1),
        this._tile("mdi:water-percent", pl ? "Wilg." : "Hum.", hum, "%", 0),
        this._tile("mdi:flash", pl ? "Nap." : "Volt.", node.supply_voltage, " V", 2),
        this._tile("mdi:thermometer-water", pl ? "Punkt rosy" : "Dew point", dew, "°C"),
        this._tile("mdi:gauge", pl ? "Ciśnienie" : "Pressure", node.pressure, " hPa", 0),
        this._tile("mdi:current-dc", pl ? "Prąd" : "Current", node.current, " mA", 1),
        this._tile("mdi:weather-windy", pl ? "Wiatr" : "Wind", num(node.wind_speed) ? node.wind_speed * 3.6 : null, " km/h", 1),
        this._tile("mdi:white-balance-sunny", pl ? "Światło" : "Light", node.lux, " lx", 0),
        this._tile("mdi:sun-wireless", "UV", node.uv_lux, "", 1),
        this._tile("mdi:radioactive", pl ? "Promieniowanie" : "Radiation", node.radiation, " µR/h", 1),
        this._tile("mdi:ruler", pl ? "Dystans" : "Range", node.distance_mm, " mm", 0),
        this._tile("mdi:weight", pl ? "Waga" : "Weight", node.weight, " kg", 1),
        this._tile("mdi:thermometer-lines", pl ? "Gleba" : "Soil", node.soil_temperature, "°C", 1),
        this._tile("mdi:sprout", pl ? "Wilg. gleby" : "Soil humidity", node.soil_moisture, "%", 0),
        this._tile("mdi:air-filter", "IAQ", node.iaq || null, "", 0),
        this._tile("mdi:molecule", pl ? "Rezystancja gazu" : "Gas resistance", node.gas_resistance, " MΩ", 2),
        ...(node.one_wire || []).map((v, i) => this._tile("mdi:thermometer", `Temp. 1-Wire ${i + 1}`, v, "°C", 1)),
        ...(node.adc_voltage || []).map((v, i) => this._tile("mdi:flash", `${pl ? "Napięcie ADC" : "ADC voltage"} ${i + 1}`, v, " V", 2)),
        this._tile("mdi:flash-alert", pl ? "Wyładowania (1h)" : "Lightning (1h)", node.lightning_count, "", 0),
        this._tile("mdi:map-marker-distance", pl ? "Odległość do burzy" : "Storm distance", node.lightning_km, " km", 0),
      ];
    }
    if (id === "power") {
      return (node.power_channels || []).flatMap((c) => [
        this._tile("mdi:flash", `${pl ? "Kanał" : "Channel"} ${c.channel}`, c.voltage, " V", 2),
        this._tile("mdi:current-dc", `${pl ? "Kanał" : "Channel"} ${c.channel}`, c.current, " mA", 1),
      ]);
    }
    if (id === "air") {
      // jak w aplikacji: AQI (tylko gdy jest PM2.5), indeksy VOC i NOx, CO₂ z temperaturą i wilgotnością, pyły, stan czujnika
      const banded = (label, band) => html`<div class="tile"><ha-icon icon="mdi:air-filter"></ha-icon>
        <span><small>${label}</small><b style="color:${band.color}">${band.text}</b></span></div>`;
      const aqi = this._nodeAqi?.id === node.node_id ? this._nodeAqi.value : null;
      return [
        typeof aqi === "number" && typeof node.pm25 === "number" ? banded("AQI", aqiText(aqi, pl)) : "",
        typeof node.voc_index === "number" ? banded(pl ? "Indeks VOC" : "VOC index", gasText("voc", node.voc_index, pl)) : "",
        typeof node.nox_index === "number" ? banded(pl ? "Indeks NOx" : "NOx index", gasText("nox", node.nox_index, pl)) : "",
        this._tile("mdi:molecule-co2", "CO₂", node.co2, " ppm", 0),
        this._tile("mdi:thermometer", pl ? "Temp. CO₂" : "CO₂ temp.", node.co2_temperature, "°C", 1),
        this._tile("mdi:water-percent", pl ? "Wilg. CO₂" : "CO₂ humidity", node.co2_humidity, "%", 0),
        this._tile("mdi:blur", "PM2.5", node.pm25, " µg/m³", 0),
        this._tile("mdi:blur", "PM1.0", node.pm10, " µg/m³", 0),
        this._tile("mdi:blur", "PM10", node.pm100, " µg/m³", 0),
        ...pmStatus(node.pm_status, pl).map(([text, fault]) =>
          banded(pl ? "Stan czujnika" : "Sensor status", { text, color: fault ? "var(--error-color, #db4437)" : "inherit" })),
      ];
    }
    return [];
  }

  _renderTelemetryCard(node) {
    const busy = Boolean(this._busy);
    const tr = (key) => t(this.hass, key);
    return html`<section class="sec">
      <h3>${(this.hass.language || "").startsWith("pl") ? "Telemetria" : "Telemetry"}</h3>
      ${CATEGORIES.filter((c) => c.id !== "position" && !(node.is_gateway && (c.id === "userinfo" || c.id === "traceroute"))).map((category) => {
        const tiles = this._categoryTiles(node, category.id).filter(Boolean);
        return html`<div class="cat">
          <div class="cat-row">
            <ha-icon icon=${CATEGORY_ICONS[category.id] || "mdi:chart-line"}></ha-icon>
            <span>${tr(`nodes.cat.${category.id}`)}</span>
            ${category.noHistory ? html`<span class="round-space"></span>` : html`<button
              class="round"
              title=${tr("nodes.cat.history")}
              ?disabled=${busy}
              @click=${() => this._showHistory(node, category.id)}
            >
              <ha-icon icon="mdi:chart-line"></ha-icon>
            </button>`}
            ${category.ask || category.telemetry
              ? html`<button
                  class="round"
                  title=${tr(`nodes.cat.ask.${category.id}`)}
                  ?disabled=${busy}
                  @click=${() => this._askNode(node, category)}
                >
                  <ha-icon icon="mdi:refresh"></ha-icon>
                </button>`
              : html`<span class="round-space"></span>`}
          </div>
          ${tiles.length ? html`<div class="tiles">${tiles}</div>` : ""}
        </div>`;
      })}
      ${this._renderPositionRow(node)}
    </section>`;
  }

  _renderPositionRow(node) {
    const category = CATEGORIES.find((c) => c.id === "position");
    const busy = Boolean(this._busy);
    return html`<div class="cat">
      <div class="cat-row">
        <ha-icon icon="mdi:map-marker"></ha-icon>
        <span>${t(this.hass, "nodes.cat.position")}</span>
        <button class="round" title=${t(this.hass, "nodes.cat.history")} ?disabled=${busy}
          @click=${() => this._showHistory(node, "position")}>
          <ha-icon icon="mdi:chart-line"></ha-icon>
        </button>
        ${category && (category.ask || category.telemetry)
          ? html`<button class="round" title=${t(this.hass, "nodes.cat.ask.position")} ?disabled=${busy}
              @click=${() => this._askNode(node, category)}><ha-icon icon="mdi:refresh"></ha-icon></button>`
          : html`<span class="round-space"></span>`}
      </div>
      ${this._renderMiniMap(node)}
    </div>`;
  }

  _signalFields(node, field) {
    const info = signalInfo(node);
    if (!info) return "";
    const quality = signalBadge(this.hass, signalQuality(info.snr, info.rssi, getSignalPreset()));
    return html`${info.snr === null || info.snr === undefined ? "" : field("mdi:waveform", "SNR", html`${signalValue(this.hass, "snr", info.snr, `${info.snr.toFixed(2)} dB`)} · ${quality}`)}
    ${info.rssi === null || info.rssi === undefined ? "" : field("mdi:access-point", "RSSI", signalValue(this.hass, "rssi", info.rssi, `${info.rssi} dBm`))}`;
  }

  /* Kolejność i teksty jak w aplikacji (NodeSecurityIndicator). */
  _security(node) {
    const pl = (this.hass.language || "").startsWith("pl");
    const rows = node.key_mismatch
      ? ["mdi:key-remove", "Niezgodność klucza publicznego", "Public key mismatch",
          "Od tego węzła odebrano klucz publiczny niezgodny z zapisanym. Porównaj oba klucze z właścicielem.",
          "A public key that does not match the stored one was received. Compare both keys with the owner."]
      : node.is_gateway
        ? ["mdi:account-check", "To urządzenie", "This device", "To jest radio, z którym połączony jest Home Assistant.", "This is the radio Home Assistant is connected to."]
        : node.key_verified
          ? ["mdi:account-check", "Zweryfikowany kontakt", "Verified contact",
              "Klucz tego węzła zweryfikowano osobiście kodem QR.", "The key of this node was verified in person with a QR code."]
          : node.signed
            ? ["mdi:shield-check", "Podpisany węzeł", "Signed node",
                "Radio zweryfikowało podpisane transmisje tego węzła. Tożsamości nie potwierdzono osobiście.",
                "The radio verified signed transmissions of this node. The identity was not confirmed in person."]
            : node.has_public_key
              ? ["mdi:lock", "Szyfrowanie klucza publicznego", "Public key encryption",
                  "Bezpośrednie wiadomości są szyfrowane kluczem publicznym.", "Direct messages are encrypted with the public key."]
              : !node.long_name
                ? ["mdi:lock-open-variant-outline", "Oczekiwanie na dane węzła", "Waiting for node info",
                    "Ten węzeł nie przesłał jeszcze swoich danych.", "This node has not sent its info yet."]
                : ["mdi:lock-open-variant-outline", "Brak klucza publicznego", "No public key",
                    "Ten węzeł nie udostępnił jeszcze klucza publicznego, więc nie można wysłać do niego bezpośredniej wiadomości.",
                    "This node has not shared a public key yet, so it cannot receive a direct message."];
    return { icon: rows[0], title: rows[pl ? 1 : 2], help: rows[pl ? 3 : 4] };
  }

  _renderSecurity(node) {
    const pl = (this.hass.language || "").startsWith("pl");
    const info = this._security(node);
    const key = (label, value) =>
      value
        ? html`<div class="field wide link" title=${pl ? "Kopiuj" : "Copy"} @click=${() => this._copyKey(value)}>
            <small><ha-icon icon="mdi:lock-outline"></ha-icon>${label}</small>
            <b>${value}</b>
          </div>`
        : "";
    const mismatch = node.key_mismatch && node.public_key_on_file;
    return html`<div class="field wide link" @click=${() => (this._securityHelp = this._securityHelp === node.node_id ? null : node.node_id)}>
        <small><ha-icon icon=${info.icon}></ha-icon>${pl ? "Bezpieczeństwo" : "Security"}</small>
        <b>${info.title}</b>
        ${this._securityHelp === node.node_id ? html`<span class="via">${info.help}</span>` : ""}
      </div>
      ${key(mismatch ? (pl ? "Zapisany klucz publiczny" : "Public key on file") : pl ? "Klucz publiczny" : "Public key",
        mismatch ? node.public_key_on_file : node.public_key)}
      ${mismatch ? key(pl ? "Nowy klucz publiczny" : "New public key", node.public_key_new) : ""}
      ${node.public_key || mismatch || node.is_gateway
        ? ""
        : html`<div class="field wide">
            <small><ha-icon icon="mdi:lock-open-variant-outline"></ha-icon>${pl ? "Brak klucza publicznego" : "No public key"}</small>
            <span class="via">${pl
              ? "Nie można wysłać bezpośredniej wiadomości. Poproś o informacje użytkownika, aby uzyskać klucz."
              : "A direct message cannot be sent. Request user info to get the key."}</span>
            <button class="textbtn" ?disabled=${Boolean(this._busy)} @click=${() => this._call("request_user_info", { node_id: node.node_id })}>
              ${pl ? "Poproś o informacje użytkownika" : "Request user info"}
            </button>
          </div>`}`;
  }

  async _copyKey(value) {
    const pl = (this.hass.language || "").startsWith("pl");
    try {
      await navigator.clipboard.writeText(value);
      this._notice = pl ? "Skopiowano." : "Copied.";
    } catch (err) {
      console.warn("MT_SW: kopiowanie klucza", err);
    }
  }

  /* Stan sesji zdalnej i metadane węzła z pamięci integracji — bez wysyłania do radia. */
  async _loadRemoteSession(node) {
    this._remote = null;
    if (node.is_gateway || !this.hass?.user?.is_admin) return;
    try {
      const result = await this.hass.callWS({ type: "meshtastic/admin_session_status", entry_id: this.entryId, node_id: node.node_id });
      this._remote = { nodeId: node.node_id, ...unwrapNodeResult(result) };
    } catch (err) {
      console.warn("MT_SW: stan sesji zdalnej", err);
    }
  }

  async _refreshMetadata(node) {
    const pl = (this.hass.language || "").startsWith("pl");
    this._busy = "metadata";
    this._notice = null;
    this._error = null;
    try {
      const result = await this.hass.callWS({ type: "meshtastic/admin_session", entry_id: this.entryId, node_id: node.node_id, force: true });
      this._remote = { nodeId: node.node_id, ...unwrapNodeResult(result) };
      this._notice = pl ? "Metadane odświeżone." : "Metadata refreshed.";
    } catch (err) {
      console.error("MT_SW: odświeżenie metadanych", err);
      this._error = pl ? "Węzeł nie odpowiedział." : "The node did not answer.";
    } finally {
      this._busy = null;
    }
  }

  _renderFirmware(node, field) {
    const pl = (this.hass.language || "").startsWith("pl");
    const version = node.is_gateway
      ? this._gatewayFirmware()
      : this._remote?.nodeId === node.node_id
        ? this._remote.metadata?.firmwareVersion
        : "";
    if (!version) return "";
    return html`<section class="sec">
      <h3>${pl ? "Oprogramowanie" : "Firmware"}</h3>
      <div class="fields">
        ${/mtsw/i.test(version) ? field("mdi:source-fork", pl ? "Edycja firmware" : "Firmware edition", "MT_SW_FIRMWARE", true) : ""}
        ${field("mdi:chip", pl ? "Obecnie zainstalowana wersja" : "Installed version", version, true)}
        ${this._latestFirmware ? field("mdi:update", pl ? "Ostatnia wydana wersja MT_SW_FIRMWARE" : "Latest MT_SW_FIRMWARE release", this._latestFirmware, true) : ""}
      </div>
    </section>`;
  }

  _sessionChip(node, pl) {
    const remote = this._remote;
    if (!remote || remote.nodeId !== node.node_id || (!remote.active && !remote.metadata)) return "";
    return html`<span class="session ${remote.active ? "on" : ""}">${remote.active
      ? pl ? "Sesja aktywna" : "Session active"
      : pl ? "Wymagane odświeżenie" : "Refresh required"}</span>`;
  }

  _openOwnSettings() {
    this._closeDetail();
    this.dispatchEvent(new CustomEvent("mtsw-goto", { detail: { where: "tab:settings" }, bubbles: true, composed: true }));
  }

  _manageRow(id, icon, title, note, content) {
    const open = this._manage === id;
    return html`<div class="cat">
      <div class="cat-row link" @click=${() => (this._manage = open ? null : id)}>
        <ha-icon icon=${icon}></ha-icon>
        <span>${title}${note ? html`<small>${note}</small>` : ""}</span>
        <ha-icon icon=${open ? "mdi:chevron-up" : "mdi:chevron-right"}></ha-icon>
      </div>
      ${open ? content() : ""}
    </div>`;
  }

  /* Raz na otwarcie panelu; lista wydań jest tylko dla administratora, brak odpowiedzi nic nie psuje. */
  async _loadLatestFirmware() {
    if (this._latestAsked || !this.hass.user?.is_admin || !this.entryId) return;
    this._latestAsked = true;
    try {
      const data = await this.hass.callWS({ type: "meshtastic/ota_catalog", entry_id: this.entryId, source: "ours" });
      const list = data.versions || [];
      this._latestFirmware = (list.find((v) => !v.alpha) || list[0])?.name || "";
    } catch (err) {
      console.error("MT_SW: lista wydań", err);
    }
  }

  _gatewayFirmware() {
    return (String(this.firmware || "").match(/\d+\.\d+\.\d+/) || [""])[0];
  }

  /* Jak w aplikacji: obrazek w kółku w kolorze węzła z lupką; dotknięcie powiększa. */
  _renderDevice(node) {
    const pl = (this.hass.language || "").startsWith("pl");
    const enlarge = pl ? "Powiększ obrazek urządzenia" : "Enlarge the device picture";
    return html`<div class="field wide device">
      <button class="device-avatar" title=${enlarge} aria-label=${enlarge}
        style="--node:rgb(${(node.node_id >>> 16) & 255},${(node.node_id >>> 8) & 255},${node.node_id & 255})"
        @click=${() => { this._devicePicture = { model: node.hw_model, target: node.pio_env }; }}>
        <img src=${deviceImageUrl(node.hw_model, false, node.pio_env)} alt=${node.hw_model} @error=${deviceImageFailed} />
        <ha-icon icon="mdi:magnify-plus-outline"></ha-icon>
      </button>
      <span><small>${t(this.hass, "radio.hw_model")}</small><b>${node.hw_model}</b></span>
    </div>`;
  }

  _renderDetail() {
    const node = this._current();
    if (node?.is_gateway) this._loadLatestFirmware();
    if (!node) {
      return html``;
    }
    const pl = (this.hass.language || "").startsWith("pl");
    const field = (icon, label, value, wide = false) =>
      value === null || value === undefined || value === ""
        ? ""
        : html`<div class="field ${wide ? "wide" : ""}">
            <small><ha-icon icon=${icon}></ha-icon>${label}</small>
            <b>${value}</b>
          </div>`;
    const admin = this.hass.user && this.hass.user.is_admin;

    return html`
      ${this._devicePicture
        ? html`<mesh-device-viewer .model=${this._devicePicture.model} .target=${this._devicePicture.target} .label=${pl ? "Zamknij" : "Close"}
            @close=${() => { this._devicePicture = null; }}></mesh-device-viewer>`
        : ""}
      <div class="scrim detail" @click=${() => this._closeDetail()}>
        <div class="dialog node-detail ${this._screen ? "with-screen" : ""}" @click=${(e) => e.stopPropagation()}>
          ${this._renderScreen(node)}
          <div class="dialog-header">
            <button class="close" @click=${() => this._closeDetail()}><ha-icon icon="mdi:arrow-left"></ha-icon></button>
            <span class="title"
              >${pl ? "Szczegóły" : "Details"}<small>${this._displayName(node)}</small></span
            >
            <span class="chip" style=${this._chipStyle(node)}>${node.short_name || "—"}</span>
            ${this._renderStar(node)}
          </div>
          <div class="dialog-body">
            <section class="sec">
              <h3>${pl ? "Szczegóły" : "Details"}</h3>
              <div class="fields">
                ${hasDeviceModel(node.hw_model)
                  ? this._renderDevice(node)
                  : field("mdi:radio-handheld", t(this.hass, "radio.hw_model"), node.hw_model, true)}
                ${field("mdi:account-outline", pl ? "Krótka nazwa" : "Short name", node.short_name)}
                ${field("mdi:account-cog-outline", t(this.hass, "radio.role"), this._roleName(node.role))}
                ${field("mdi:text", t(this.hass, "nodes.status_message"), this._statusText(node), true)}
                ${field("mdi:pound", pl ? "ID węzła" : "Node ID", node.node_hex)}
                ${field("mdi:pound", pl ? "Numer węzła" : "Node number", node.node_id)}
                ${field("mdi:history", pl ? "Aktywność" : "Last heard", node.last_heard ? formatRelative(this.hass, node.last_heard) : "")}
                ${node.is_gateway ? "" : field("mdi:rabbit", pl ? "Skoków" : "Hops away", this._hopsValue(node))}
                ${field("mdi:account-outline", pl ? "ID użytkownika" : "User ID", node.user_id)}
                ${field(
                  "mdi:timer-outline",
                  pl ? "Czas pracy" : "Uptime",
                  node.uptime_seconds ? formatUptime(this.hass, node.uptime_seconds) : ""
                )}
                ${this._signalFields(node, field)}
                ${node.is_gateway ? "" : field("mdi:access-point", "Transport", node.via_mqtt ? "MQTT" : "LoRa")}
                ${this._renderSecurity(node)}
                ${presenceState(node) ? field("mdi:account-check", t(this.hass, "presence.title"), presenceText(this.hass, node)) : ""}
                ${field("mdi:eye-outline", t(this.hass, "nodes.tracked"), t(this.hass, node.is_tracked ? "common.yes" : "common.no"))}
              </div>
            </section>

            <section class="sec">
              <h3>${pl ? "Akcje" : "Actions"}</h3>
              ${this._renderActions(node)}
            </section>

            ${this._renderTelemetryCard(node)}

            ${node.is_gateway
              ? ""
              : html`<mesh-node-watch .hass=${this.hass} .entryId=${this.entryId} .nodeId=${node.node_id}></mesh-node-watch>
                  <section class="sec">
                    <h3>${pl ? "Zarządzanie" : "Administration"}${this._sessionChip(node, pl)}</h3>
                    ${this._manageRow("admin", "mdi:cog-outline", pl ? "Zdalne zarządzanie" : "Remote administration", "", () => html`<mesh-remote-admin
                        part="admin" .hass=${this.hass} .entryId=${this.entryId} .nodeId=${node.node_id} .nodeHex=${node.node_hex} .nodes=${this.nodes}
                      ></mesh-remote-admin>`)}
                    <div class="cat">
                      <div class="cat-row link" @click=${() => !this._busy && this._refreshMetadata(node)}>
                        <ha-icon icon="mdi:memory"></ha-icon>
                        <span>${pl ? "Odśwież metadane" : "Refresh metadata"}</span>
                      </div>
                    </div>
                    ${this._mtsw
                      ? this._manageRow("ondemand", "mdi:chip", t(this.hass, "nodes.cat.ondemand"), "", () => html`<mesh-node-ondemand
                          .hass=${this.hass} .entryId=${this.entryId} .nodeId=${node.node_id} .nodes=${this.nodes}
                        ></mesh-node-ondemand>`)
                      : ""}
                    ${this._manageRow("contacts", "mdi:card-account-phone-outline", pl ? "Zdalne kontakty i listy" : "Remote contacts and lists",
                      pl ? "Ulubione, ignorowane i kontakty na tym urządzeniu" : "Favourites, ignored and contacts on that device",
                      () => html`<mesh-remote-admin
                        part="contacts" .hass=${this.hass} .entryId=${this.entryId} .nodeId=${node.node_id} .nodeHex=${node.node_hex} .nodes=${this.nodes}
                      ></mesh-remote-admin>`)}
                  </section>
                  <section class="sec">
                    <mesh-remote-admin
                      part="gpio" .hass=${this.hass} .entryId=${this.entryId} .nodeId=${node.node_id} .nodeHex=${node.node_hex} .nodes=${this.nodes}
                    ></mesh-remote-admin>
                    ${this._renderQuickCommands(node)}
                  </section>`}

            ${node.is_gateway
              ? html`<section class="sec">
                  <h3>${pl ? "Zarządzanie" : "Administration"}</h3>
                  <div class="cat">
                    <div class="cat-row link" @click=${() => this._openOwnSettings()}>
                      <ha-icon icon="mdi:cog-outline"></ha-icon>
                      <span>${pl ? "Zdalne zarządzanie" : "Remote administration"}</span>
                      <ha-icon icon="mdi:chevron-right"></ha-icon>
                    </div>
                  </div>
                </section>`
              : ""}
            ${this._renderFirmware(node, field)}
          </div>
        </div>
        ${this._renderNeighborWindow(true)}
        ${this._renderTraceroute(node)}
      </div>
    `;
  }

  render() {
    if (!this.hass) {
      return html``;
    }
    const nodes = this._visibleNodes();

    return html`
      <mtsw-node-menu .hass=${this.hass}></mtsw-node-menu>
      ${this._meshView ? this._renderMeshView() : ""}
      <div class="master">
      <div class="tab-content">
        ${this._renderCounts(nodes)}
        <div class="search-bar">
          <ha-icon icon="mdi:magnify"></ha-icon>
          <input
            type="search"
            .value=${this._filter}
            placeholder=${t(this.hass, "nodes.filter")}
            @input=${(e) => {
              this._filter = e.target.value;
            }}
          />
          ${this._filter
            ? html`<button
                title=${(this.hass.language || "").startsWith("pl") ? "Wyczyść" : "Clear"}
                @click=${() => {
                  this._filter = "";
                  this.renderRoot.querySelector(".search-bar input").focus();
                }}
              >
                <ha-icon icon="mdi:close"></ha-icon>
              </button>`
            : ""}
          ${this.hass.user && this.hass.user.is_admin
            ? html`<button
                title=${t(this.hass, "contact.add")}
                @click=${() => ((this._adding = !this._adding), (this._addResult = null))}
              >
                <ha-icon icon="mdi:account-plus"></ha-icon>
              </button>`
            : ""}
          <button
            class=${this._filtersOpen || Object.values(this._toggles).some(Boolean) ? "on" : ""}
            title=${(this.hass.language || "").startsWith("pl") ? "Filtry i sortowanie" : "Filters and sorting"}
            @click=${() => (this._filtersOpen = !this._filtersOpen)}
          >
            <ha-icon icon="mdi:filter-variant"></ha-icon>
          </button>
        </div>
        ${(this.nodes || []).some((n) => n.silent_since)
          ? html`<div class="status error">
              🔕 ${t(this.hass, "watch.banner")}
              ${this.nodes
                .filter((n) => n.silent_since)
                .map(
                  (n) => html`<button class="chip" @click=${() => (this._detail = n)}>${this._displayName(n)}</button>`
                )}
            </div>`
          : ""}

        ${this._filtersOpen
          ? html`<div class="filter-shade" @click=${() => (this._filtersOpen = false)}></div>
          <div class="filter-anchor"><div class="filter-box">
        <div class="chips">
          ${FILTERS.map(
            (filter) => html`
              <button
                class="chip ${this._toggles[filter.key] ? "on" : ""}"
                @click=${() => this._toggleFilter(filter.key)}
              >
                ${t(this.hass, filter.labelKey)}
              </button>
            `
          )}
          <button
            class="chip ${autoAskEnabled() ? "on" : ""}"
            title=${t(this.hass, "presence.ask_summary")}
            @click=${() => {
              setAutoAsk(!autoAskEnabled());
              this.requestUpdate();
            }}
          >
            ${t(this.hass, "presence.ask")}
          </button>
        </div>
              <div class="sort-bar">
                ${COLUMNS.map(
                  (column) => html`<button
                    class=${this._sortKey === column.key ? "on" : ""}
                    @click=${() => this._toggleSort(column.key)}
                  >
                    ${t(this.hass, column.labelKey)}${this._sortKey === column.key ? (this._sortAsc ? " ▲" : " ▼") : ""}
                  </button>`
                )}
              </div>
            </div></div>`
          : ""}

        ${nodes.length === 0
          ? html`<div class="empty-state">${t(this.hass, "nodes.empty")}</div>`
          : html`
              <div class="node-grid">${nodes.map((node) => this._renderRow(node))}</div>
            `}
      </div>
      ${this._renderNeighborWindow(false)}
      ${this._renderOnlineSheet()}
      ${this._renderAddContact()}
      ${this._current()
        ? this._renderDetail()
        : html`<div class="pick">${(this.hass.language || "").startsWith("pl") ? "Wybierz węzeł z listy" : "Pick a node from the list"}</div>`}
      </div>
    `;
  }

  static get styles() {
    return [
      layoutStyles,
      emptyStateStyles,
      screenStyles,
      css`
        .sort-bar { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 10px; }
        .sort-bar button { border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--secondary-text-color); border-radius: 16px; padding: 4px 12px; font: inherit; font-size: 12px; cursor: pointer; }
        .sort-bar button.on { border-color: var(--primary-color); color: var(--primary-text-color); }
        .node-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; max-width: 900px; margin: 0 auto; }
        .mesh-view { position: fixed; inset: var(--header-height, 56px) 0 0 0; z-index: 1500; overflow: auto; background: var(--primary-background-color, var(--card-background-color)); }
        .mesh-view mtsw-horizon-tab { height: auto; overflow: visible; padding-bottom: 72px; }
        .mesh-view-close { position: sticky; top: 8px; float: right; z-index: 1; margin: 8px; width: 40px; height: 40px; border: 1px solid var(--divider-color); border-radius: 50%; background: var(--card-background-color); color: var(--primary-text-color); cursor: pointer; }
        @media (pointer: coarse) {
          .node-card { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
        }
        .node-card { background: var(--card-background-color); border: 1px solid var(--node, var(--divider-color)); border-radius: 16px; padding: 12px; display: flex; flex-direction: column; gap: 8px; cursor: pointer; min-width: 0; }
        .node-card:hover { background: var(--secondary-background-color); }
        .node-card.ignored { opacity: 0.45; }
        .node-head { display: flex; align-items: center; gap: 8px; }
        .node-head .name-line { flex: 1; min-width: 0; }
        .chip { border-radius: 8px; padding: 3px 8px; font-weight: 600; font-size: 13px; white-space: nowrap; }
        .heard { font-size: 12px; color: var(--secondary-text-color); white-space: nowrap; }
        .node-radio, .node-foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; font-size: 13px; }
        .node-radio .sig { display: flex; gap: 10px; }
        .node-foot { border-top: 1px solid var(--divider-color); padding-top: 6px; font-size: 12px; color: var(--secondary-text-color); }
        .hop-bars { display: inline-flex; align-items: center; gap: 2px; margin: 0 4px; vertical-align: middle; }
        .hop-bars i { width: 3px; height: 8px; border-radius: 1px; background: var(--divider-color); }
        .hop-bars i.lit { width: 4px; height: 14px; }
        .name-line { display: flex; align-items: center; gap: 4px; white-space: nowrap; }
        .name-line ha-icon { --mdc-icon-size: 16px; }
        .extra-line {
          display: flex;
          flex-wrap: nowrap;
          gap: 8px;
          white-space: nowrap;
          font-size: 12px;
          color: var(--secondary-text-color);
          font-variant-numeric: tabular-nums;
        }
        .extra-line span { display: inline-flex; align-items: center; gap: 2px; }
        .extra-line ha-icon { --mdc-icon-size: 13px; }
        tr.extra-row td { border-top: none; padding-top: 0; }
        tr.extra-row { cursor: pointer; }
        .presence.online { color: var(--success-color); }
        .presence.offline { color: var(--secondary-text-color); }
        .tab-content {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          padding: 16px;
        }

        .toolbar {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-bottom: 8px;
        }

        input[type="search"] {
          flex: 1;
          max-width: 360px;
          padding: 8px 12px;
          border-radius: 8px;
          border: 1px solid var(--divider-color);
          background: var(--card-background-color);
          color: var(--primary-text-color);
          font-family: inherit;
          font-size: 14px;
        }

        .count {
          font-size: 13px;
          color: var(--secondary-text-color);
        }

        .chips {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin-bottom: 12px;
        }

        .chip {
          border: 1px solid var(--divider-color);
          border-radius: 999px;
          background: var(--card-background-color);
          color: var(--secondary-text-color);
          font-family: inherit;
          font-size: 12px;
          padding: 5px 12px;
          cursor: pointer;
        }

        .chip:hover {
          color: var(--primary-text-color);
        }

        .chip.on {
          background: var(--primary-color);
          border-color: var(--primary-color);
          color: var(--text-primary-color, #fff);
        }

        .card {
          overflow-x: auto;
        }

        table {
          width: 100%;
          min-width: 560px;
          border-collapse: collapse;
          font-size: 14px;
        }

        /* Jak w oryginalnym meshtastic-ui-ha: tabela zostaje tabelą,
           tylko przewija się poziomo (.card { overflow-x: auto } już
           jest domyślne), z mniejszą czcionką i węższym paddingiem. */
        @media (max-width: 640px) {
          th,
          td {
            padding: 8px 6px;
            font-size: 13px;
          }
        }

        th,
        td {
          text-align: left;
          padding: 8px 16px;
          border-top: 1px solid var(--divider-color);
        }

        th {
          font-size: 12px;
          font-weight: 500;
          text-transform: uppercase;
          color: var(--secondary-text-color);
          cursor: pointer;
          user-select: none;
          white-space: nowrap;
        }

        th:hover {
          color: var(--primary-text-color);
        }

        td.num,
        th.num {
          text-align: right;
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
        }

        .star-cell {
          width: 32px;
          padding-inline-end: 0;
        }

        .star {
          background: none;
          border: none;
          cursor: pointer;
          font-size: 16px;
          line-height: 1;
          padding: 0;
          color: var(--secondary-text-color);
        }

        .star.on {
          color: #f5c839;
        }

        tbody tr {
          cursor: pointer;
        }

        tbody tr:hover {
          background: var(--secondary-background-color);
        }

        tbody tr.ignored {
          opacity: 0.45;
        }

        .name {
          font-weight: 500;
        }

        /* kolumna skrótu tylko tak szeroka jak treść, żeby nazwa stała tuż obok */
        th:nth-child(2),
        td.short {
          width: 1%;
          padding-inline-end: 4px;
        }

        td.short + td,
        th:nth-child(3) {
          padding-inline-start: 4px;
        }

        td.short {
          font-weight: 600;
          white-space: nowrap;
        }

        .via {
          margin-inline-start: 6px;
          font-size: 12px;
          font-weight: 400;
          color: var(--secondary-text-color);
        }

        .hex {
          margin-inline-start: 4px;
          font-size: 12px;
          color: var(--secondary-text-color);
          font-family: var(--code-font-family, monospace);
          white-space: nowrap;
        }

        .tag {
          margin-inline-start: 6px;
          padding: 1px 6px;
          border-radius: 4px;
          font-size: 11px;
          background: var(--primary-color);
          color: var(--text-primary-color, #fff);
        }

        .tag.mqtt,
        .tag.muted {
          background: var(--secondary-text-color);
        }

        .dot {
          display: inline-block;
          width: 6px;
          height: 6px;
          border-radius: 50%;
          margin-inline-start: 6px;
          background: var(--primary-color);
          vertical-align: middle;
        }

        .corner { display: flex; align-items: center; align-self: flex-start; gap: 6px; color: var(--secondary-text-color); --mdc-icon-size: 20px; }
        .corner .row-icon { --mdc-icon-size: 20px; margin: 0; }
        .corner .star { display: flex; }
        .corner .own { color: #f5c839; }
        .row-icon {
          --mdc-icon-size: 14px;
          color: var(--secondary-text-color);
          vertical-align: middle;
          margin-inline-start: 6px;
        }

        .scrim {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.45);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 10;
          padding: 16px;
        }

        .dialog {
          width: min(560px, 100%);
          max-height: 85vh;
          display: flex;
          flex-direction: column;
          background: var(--card-background-color);
          border-radius: 12px;
          border: 1px solid var(--divider-color);
          overflow: hidden;
        }

        .dialog-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 14px 16px;
          font-size: 16px;
          font-weight: 500;
          border-bottom: 1px solid var(--divider-color);
        }

        .close {
          background: none;
          border: none;
          font-size: 16px;
          cursor: pointer;
          color: var(--secondary-text-color);
        }

        .dialog-body {
          overflow-y: auto;
          padding: 8px 0;
        }

        .actions {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          padding: 8px 16px 12px;
          border-bottom: 1px solid var(--divider-color);
        }

        .categories {
          padding: 0 16px 8px;
          border-bottom: 1px solid var(--divider-color);
        }

        .category {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 6px 0;
          border-top: 1px solid var(--divider-color);
        }

        .category:first-child {
          border-top: none;
        }

        .category-name {
          font-size: 14px;
        }

        .category.active .category-name {
          color: var(--primary-color);
          font-weight: 600;
        }

        .category-buttons {
          display: flex;
          gap: 6px;
          flex-shrink: 0;
        }

        .category-buttons .action,
        .action-placeholder {
          min-width: 78px;
          box-sizing: border-box;
        }

        .action-placeholder {
          display: inline-block;
        }

        .rssi {
          font-size: 11px;
          color: var(--secondary-text-color);
        }

        .action {
          border: 1px solid var(--divider-color);
          border-radius: 8px;
          background: var(--card-background-color);
          color: var(--primary-text-color);
          font-family: inherit;
          font-size: 12px;
          padding: 6px 10px;
          cursor: pointer;
        }

        .action:hover:not([disabled]) {
          background: var(--secondary-background-color);
        }

        .trace-history {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin-bottom: 12px;
        }

        .trace-history-item {
          border: 1px solid var(--divider-color);
          border-radius: 6px;
          background: var(--card-background-color);
          color: var(--secondary-text-color);
          font-family: inherit;
          font-size: 11px;
          padding: 4px 8px;
          cursor: pointer;
        }

        .trace-history-item:hover {
          background: var(--secondary-background-color);
          color: var(--primary-text-color);
        }

        .chart-wrap {
          background: var(--card-background-color);
          border-radius: 8px;
          padding: 8px;
          margin-bottom: 12px;
        }

        .position-card.trace .label { color: var(--primary-color); }
        .position-card.trace .muted { color: var(--secondary-text-color); }
        .position-card.trace ha-icon { --mdc-icon-size: 20px; color: var(--secondary-text-color); }
        .position-card { display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px; padding: 12px; border: 2px solid transparent; border-radius: 16px; background: var(--secondary-background-color); font-size: 13px; cursor: pointer; }
        .position-card.selected { border-color: var(--primary-color); }
        .position-card b { font-size: 15px; margin-bottom: 4px; }
        .position-card div { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; }
        .position-card .end { margin-inline-start: auto; }
        .position-card i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-inline-end: 6px; }

        .range-bar {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin-bottom: 8px;
        }

        .range-chip {
          padding: 4px 10px;
          border-radius: 14px;
          border: 1px solid var(--divider-color);
          background: transparent;
          color: var(--primary-text-color);
          font-size: 12px;
          cursor: pointer;
        }

        .range-chip.active {
          background: var(--primary-color);
          border-color: var(--primary-color);
          color: var(--text-primary-color, #fff);
        }

        .action[disabled] {
          opacity: 0.5;
          cursor: default;
        }

        .action.primary {
          background: var(--primary-color);
          border-color: var(--primary-color);
          color: var(--text-primary-color, #fff);
        }

        .action.danger {
          color: var(--error-color, #db4437);
        }

        .status {
          padding: 6px 16px;
          font-size: 12px;
          color: var(--secondary-text-color);
        }

        .status.ok {
          color: var(--success-color, #4caf50);
        }

        .status.error {
          color: var(--error-color, #db4437);
        }

        .detail-card, .detail-tiles { margin: 8px 12px; }
        .detail-card { background: var(--secondary-background-color); border-radius: 16px; padding: 4px 0; }
        .detail-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; }
        .detail-tiles .detail-row { flex-direction: column; justify-content: flex-start; gap: 2px; background: var(--secondary-background-color); border-radius: 12px; padding: 10px 12px; }
        .detail-tiles .detail-value { text-align: start; font-size: 16px; font-weight: 600; }
        .detail-row {
          display: flex;
          justify-content: space-between;
          gap: 16px;
          padding: 6px 16px;
        }

        .detail-label {
          color: var(--secondary-text-color);
          font-size: 13px;
        }

        .detail-value {
          font-size: 14px;
          font-variant-numeric: tabular-nums;
          text-align: end;
        }

        .route {
          padding: 4px 16px 8px;
        }

        .route-node {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 14px;
        }

        .route-dot {
          width: 9px;
          height: 9px;
          border-radius: 50%;
          background: var(--secondary-text-color);
          flex: none;
        }

        .route-dot.start,
        .route-dot.end {
          background: var(--primary-color);
        }

        .route-link {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-inline-start: 4px;
          min-height: 22px;
        }

        .route-line {
          width: 1px;
          align-self: stretch;
          background: var(--divider-color);
          margin-inline-start: 4px;
        }

        .route-snr {
          font-size: 12px;
          font-variant-numeric: tabular-nums;
          color: var(--secondary-text-color);
          padding-inline-start: 8px;
        }

        .route-note {
          padding: 0 16px 8px;
          font-size: 12px;
          color: var(--secondary-text-color);
        }

        .detail-section {
          padding: 12px 16px 4px;
          margin-top: 8px;
          border-top: 1px solid var(--divider-color);
          font-size: 12px;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--secondary-text-color);
        }
        .counts { display: flex; justify-content: center; gap: 8px; max-width: 900px; margin: 0 auto 8px; font-size: 12px; color: var(--secondary-text-color); }
        .counts span { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; padding: 6px 2px; background: var(--card-background-color); border: 1px solid var(--divider-color); border-radius: 16px; overflow-wrap: anywhere; }
        .counts b { font-size: 17px; color: var(--primary-text-color); }
        .search-bar { display: flex; align-items: center; gap: 8px; max-width: 900px; margin: 0 auto 10px; padding: 6px 10px 6px 16px; background: var(--card-background-color); border: 1px solid var(--divider-color); border-radius: 28px; }
        .search-bar input { flex: 1 1 auto; width: 100%; max-width: none; margin: 0; min-width: 0; border: none; background: none; outline: none; color: var(--primary-text-color); font: inherit; font-size: 15px; padding: 8px 0; }
        .search-bar button { border: none; background: none; color: var(--secondary-text-color); border-radius: 50%; width: 38px; height: 38px; display: grid; place-items: center; cursor: pointer; }
        input[type="search"]::-webkit-search-cancel-button { display: none; }
        .add-form { display: flex; flex-direction: column; gap: 14px; }
        .add-field { display: flex; flex-direction: column; gap: 2px; border: 1px solid var(--divider-color); border-radius: 22px; padding: 8px 16px; }
        .add-field:focus-within { border-color: var(--primary-color); }
        .add-field span { font-size: 12px; color: var(--secondary-text-color); }
        .add-field input { border: none; background: none; outline: none; color: var(--primary-text-color); font: inherit; font-size: 15px; width: 100%; padding: 2px 0; }
        .add-form .sheet-button { align-self: flex-end; }
        .search-bar button.on { background: var(--secondary-background-color); color: var(--primary-color); }
        .filter-shade { position: fixed; inset: 0; z-index: 7; }
        .filter-anchor { position: relative; max-width: 900px; margin: -6px auto 0; height: 0; z-index: 8; }
        .filter-box { position: absolute; top: 0; right: 0; width: min(280px, 100%); max-height: 70vh; overflow-y: auto; padding: 8px; background: var(--card-background-color); border: 1px solid var(--divider-color); border-radius: 16px; box-shadow: 0 8px 28px rgba(0, 0, 0, 0.4); }
        .filter-box .chips, .filter-box .sort-bar { display: flex; flex-direction: column; flex-wrap: nowrap; gap: 2px; }
        .filter-box .chips button, .filter-box .sort-bar button { width: 100%; text-align: start; border: none; border-radius: 10px; padding: 10px 12px; font-size: 14px; }
        .filter-box .chips button.on, .filter-box .sort-bar button.on { background: var(--secondary-background-color); color: var(--primary-color); }
        .filter-box .sort-bar { margin: 8px 0 0; padding-top: 8px; border-top: 1px solid var(--divider-color); }
        .node-card { background: linear-gradient(180deg, color-mix(in srgb, var(--node) 16%, var(--card-background-color)), var(--card-background-color) 65%); border-width: 2px; }
        .node-card ha-icon { --mdc-icon-size: 16px; margin-inline-end: 4px; flex: none; }
        .head-main { flex: 1; min-width: 0; }
        .head-main .name { font-size: 16px; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        .head-main .name-line > :not(.name) { flex: none; }
        .sub-line { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; color: var(--secondary-text-color); margin-top: 2px; }
        .sub-line .heard { color: var(--primary-color); }
        .sub-line .heard.old { color: var(--secondary-text-color); }
        .node-head .chip { font-size: 15px; padding-block: 7px; flex: none; box-sizing: border-box; width: 4em; padding-inline: 1px; text-align: center; overflow: hidden; }
        .node-desc { display: flex; align-items: center; font-size: 14px; font-weight: 500; }
        .stat-row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 14px; font-size: 13px; color: var(--secondary-text-color); }
        .stat-row b { color: var(--primary-text-color); font-weight: 600; }
        .stat-row .r { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; }
        .stat-row.sensors { justify-content: flex-start; }
        .stat-row.signal { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); column-gap: 6px; white-space: nowrap; font-size: 13px; }
        .stat-row.signal > :nth-child(2) { text-align: center; }
        .stat-row.signal > .quality { justify-self: end; }
        .stat-row .place { display: inline-flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px 12px; margin-inline-start: auto; }
        .stat-row.resources { justify-content: flex-end; }
        .relay.node { cursor: pointer; font-family: inherit; display: inline-block; box-sizing: border-box; width: 4em; padding-inline: 1px; text-align: center; overflow: hidden; white-space: nowrap; vertical-align: middle; }
        .relay { border: 1px solid var(--divider-color); border-radius: 8px; padding: 1px 8px; background: var(--secondary-background-color); color: var(--primary-text-color); font-weight: 600; font-size: 12px; }
        .stat-row.signal { justify-content: flex-start; gap: 4px 40px; }
        .stat-row.packets { justify-content: flex-end; font-size: 12px; }
        .node-foot ha-icon { --mdc-icon-size: 14px; }
        .device-thumb { width: 18px; height: 18px; object-fit: contain; vertical-align: middle; margin-right: 2px; }
        .field.device { flex-direction: row; align-items: center; gap: 16px; }
        .field.device > span { display: flex; flex-direction: column; min-width: 0; }
        .device-avatar { position: relative; flex: none; width: 80px; height: 80px; padding: 12px; box-sizing: border-box; border: none; border-radius: 50%; background: color-mix(in srgb, var(--node) 50%, transparent); cursor: pointer; }
        .device-avatar img { display: block; width: 100%; height: 100%; object-fit: contain; }
        .device-avatar ha-icon { position: absolute; right: -2px; bottom: -2px; --mdc-icon-size: 18px; padding: 5px; border-radius: 50%; background: var(--card-background-color); color: var(--secondary-text-color); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35); }
        .dialog.node-detail { width: min(720px, 100%); max-height: 92vh; border-radius: 24px; background: var(--primary-background-color, var(--card-background-color)); }
        .node-detail .dialog-header { gap: 10px; justify-content: flex-start; }
        .node-detail .title { flex: 1; display: flex; flex-direction: column; font-size: 20px; min-width: 0; }
        .node-detail .title small { font-size: 13px; color: var(--secondary-text-color); }
        .node-detail .dialog-body { padding: 4px 12px 16px; }
        .sec { background: var(--card-background-color); border-radius: 22px; padding: 12px 4px; margin-bottom: 12px; }
        .sec:empty { display: none; }
        .sec h3 { margin: 2px 14px 10px; font-size: 18px; font-weight: 600; color: var(--primary-color); }
        .fields { display: grid; grid-template-columns: 1fr 1fr; padding: 0 14px; column-gap: 16px; }
        .field { display: flex; flex-direction: column; gap: 4px; padding: 10px 0; border-top: 1px solid var(--divider-color); min-width: 0; overflow-wrap: anywhere; }
        .field.wide { grid-column: 1 / -1; }
        .field.link { cursor: pointer; }
        .field .textbtn { align-self: flex-start; border: none; background: none; padding: 4px 0; color: var(--primary-color); font: inherit; font-weight: 600; cursor: pointer; }
        .session { float: right; font-size: 12px; font-weight: 600; text-transform: none; padding: 2px 10px; border-radius: 12px; border: 1px solid var(--divider-color); }
        .session.on { border-color: var(--primary-color); color: var(--primary-color); }
        .field small { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--secondary-text-color); }
        .field small ha-icon { --mdc-icon-size: 16px; color: var(--primary-color); }
        .field b { font-size: 15px; font-weight: 600; }
        .sec .actions { border-bottom: none; }
        .sec .actions .action { flex: 1 1 100%; border-radius: 24px; padding: 11px; border-color: var(--primary-color); color: var(--primary-color); }
        .sec .actions .action.danger { border-color: var(--error-color, #db4437); color: var(--error-color, #db4437); }
        .cat { border-top: 1px solid var(--divider-color); margin: 0 12px; }
        .cat-row { display: flex; align-items: center; gap: 12px; padding: 8px 2px; }
        .cat-row > span:not(.round-space) { flex: 1; font-size: 15px; font-weight: 500; }
        .cat-row > ha-icon { color: var(--primary-color); }
        .cat-row.link { cursor: pointer; padding: 6px 14px; }
        .round { width: 42px; height: 42px; flex: none; border-radius: 50%; border: 1px solid var(--divider-color); background: none; color: var(--primary-text-color); display: grid; place-items: center; cursor: pointer; }
        .round.on { border-color: var(--primary-color); color: var(--primary-color); background: var(--secondary-background-color); }
        .round-space { width: 42px; flex: none; }
        .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 8px; padding: 0 0 10px 36px; }
        .tile { display: flex; align-items: center; gap: 8px; background: var(--secondary-background-color); border-radius: 14px; padding: 8px 10px; }
        button.tile { border: none; color: inherit; font: inherit; text-align: start; cursor: pointer; }
        button.tile:hover { outline: 1px solid var(--primary-color); }
        .tile ha-icon { color: var(--primary-color); --mdc-icon-size: 20px; }
        .tile span { display: flex; flex-direction: column; }
        .tile small { font-size: 11px; color: var(--secondary-text-color); }
        .tile b { font-size: 15px; }
        @media (max-width: 640px) {
          /* Telefon: karta między górnym paskiem HA a dolnymi zakładkami, na całą szerokość — przycisk wyjścia zawsze widoczny. */
          .scrim.detail { padding: 0; z-index: 100; top: calc(var(--header-height, 56px) + max(var(--safe-area-inset-top, 0px), env(safe-area-inset-top, 0px))); bottom: calc(58px + max(var(--safe-area-inset-bottom, 0px), env(safe-area-inset-bottom, 0px))); }
          .dialog.node-detail { width: 100%; max-width: 100%; height: 100%; max-height: 100%; border-radius: 0; border: none; }
          .node-detail .dialog-header { flex: none; }
          .node-detail .dialog-header .close { padding: 8px; }
          .node-detail .dialog-body { flex: 1; min-height: 0; }
          .tiles { padding-left: 0; }
        }
        .nb-count { cursor: pointer; }
        .sheet-scrim { z-index: 120; }
        .dialog.sheet { border-radius: 28px; width: min(520px, 100%); box-shadow: 0 10px 40px rgba(0, 0, 0, 0.5); color: var(--primary-text-color); }
        .sheet .dialog-header { border-bottom: none; font-size: 22px; font-weight: 700; }
        .sheet .dialog-body { padding: 0 20px 18px; font-size: 15px; }
        .node-detail { position: relative; }
        .dialog.with-screen { height: 92vh; }
        .screen-layer { position: absolute; inset: 0; z-index: 5; border-radius: inherit; overflow: hidden; background: var(--primary-background-color, var(--card-background-color)); }
        .screen-layer mtsw-health-metrics { display: block; height: 100%; }
        .log { display: flex; align-items: center; gap: 16px; width: 100%; box-sizing: border-box; min-height: 64px; margin-bottom: 8px; padding: 10px 14px; border: 2px solid transparent; border-radius: 16px; background: var(--secondary-background-color); color: var(--primary-text-color); font: inherit; text-align: start; cursor: pointer; }
        .log.on { border-color: var(--primary-color); }
        .log span { display: flex; flex-direction: column; min-width: 0; }
        .log small { color: var(--secondary-text-color); }
        .log .log-icon { flex: none; width: 40px; height: 40px; box-sizing: border-box; border: 1.5px solid var(--primary-color); border-radius: 50%; align-items: center; justify-content: center; color: var(--primary-color); }
        .sheet-title { font-weight: 600; margin: 14px 0 8px; }
        .hop-name { padding: 3px 0; overflow-wrap: anywhere; }
        .hop-snr { color: var(--primary-color); font-weight: 600; padding: 2px 0; }
        .sheet-warn { color: var(--error-color, #db4437); font-size: 13px; margin-top: 14px; }
        .sheet-actions { display: flex; justify-content: flex-end; margin-top: 14px; }
        .sheet-button, .sheet .action { border: 1px solid var(--primary-color); border-radius: 24px; background: none; color: var(--primary-color); font: inherit; font-weight: 600; padding: 12px 24px; cursor: pointer; }
        .sheet-button:disabled, .sheet .action:disabled { opacity: 0.4; cursor: default; }
        .route-note a { color: var(--primary-color); }
        .pick { display: none; }
        .node-card.selected { box-shadow: 0 0 0 2px var(--primary-color); }
        /* Komputer: lista i szczegóły obok siebie, każde przewijane osobno. */
        @media (min-width: 1000px) {
          .master { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); height: var(--mtsw-tab-height, 90vh); overflow: hidden; }
          .master > :first-child { min-height: 0; overflow-y: auto; }
          .master .pick { display: grid; place-items: center; color: var(--secondary-text-color); }
          /* okna szczegółów (wpis, trasa) zakrywają tylko ten panel, lista węzłów zostaje widoczna */
          .master > .scrim.detail .sheet-scrim { position: absolute; }
          .master > .scrim.detail { position: relative; min-height: 0; box-sizing: border-box; background: none; padding: 8px 12px; }
          .master > .scrim.detail .dialog.node-detail { width: 100%; height: 100%; max-height: 100%; }
        }
        .sec .actions .action.primary { background: none; color: var(--primary-color); }
        .sec .actions .action:hover { background: color-mix(in srgb, var(--primary-color) 14%, transparent); }
        .cat mtsw-health-metrics { display: block; padding-bottom: 8px; }
        .cmd { display: flex; align-items: center; gap: 14px; width: calc(100% - 24px); margin: 0 12px 8px; padding: 12px 14px; border-radius: 18px; border: 1px solid var(--divider-color); background: var(--secondary-background-color); color: var(--primary-text-color); font: inherit; text-align: start; cursor: pointer; }
        .cmd ha-icon { color: var(--primary-color); }
        .cmd span { flex: 1; display: flex; flex-direction: column; }
        .cmd b { font-family: monospace; font-size: 15px; }
        .cmd small { color: var(--secondary-text-color); }
        .cmd:disabled { opacity: 0.5; cursor: default; }
        .arow { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 0 14px 12px; border-bottom: 1px solid var(--divider-color); margin-bottom: 6px; }
        .pill { flex: 1; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 12px; border-radius: 26px; border: 1px solid var(--primary-color); background: color-mix(in srgb, var(--primary-color) 14%, transparent); color: var(--primary-color); font: inherit; font-weight: 600; cursor: pointer; }
        .starbtn { border: none; background: none; color: var(--primary-color); cursor: pointer; padding: 8px; }
        .arow mesh-share[opened] { flex-basis: 100%; order: 5; }
        .trow { display: flex; align-items: center; gap: 14px; width: 100%; box-sizing: border-box; padding: 11px 16px; border: none; background: none; color: var(--primary-text-color); font: inherit; font-size: 15px; text-align: start; cursor: pointer; }
        .trow > span { flex: 1; }
        .trow.del { color: var(--error-color, #db4437); }
        .switch { appearance: none; width: 46px; height: 26px; border-radius: 13px; border: 2px solid var(--secondary-text-color); background: transparent; position: relative; cursor: pointer; flex: none; margin: 0; }
        .switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: var(--secondary-text-color); transition: left 0.15s; }
        .switch:checked { border-color: var(--primary-color); background: var(--primary-color); }
        .switch:checked::after { left: 23px; background: var(--text-primary-color, #000); }
        .cat-row > span small { display: block; font-size: 13px; font-weight: 400; color: var(--secondary-text-color); }
      `,
    ];
  }
}

if (!customElements.get("mesh-nodes-tab")) {
  customElements.define("mesh-nodes-tab", MeshNodesTab);
}

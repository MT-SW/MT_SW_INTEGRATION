/*
 * SPDX-FileCopyrightText: 2026 Daring Designs
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 */

import "./mtsw-config.js";
import {
  LitElement,
  html,
  css,
} from "./vendor/lit/lit-element.js";
import "./components.js";
import "./node-color.js";
import "./share.js";
import "./node-watch.js";
import "./intervals.js";
import { registerVersionClick, intervalsUnlocked } from "./intervals.js";
import { PL } from "./pl-settings.js";
import "./modules.js";
import "./sniffer-panel.js";
import "./debug-logs.js";
import "./support.js";
import "./nodedb-panel.js";
import "./security-keys.js";
import { posixTimeZone } from "./timezone.js";
import "./ota-panel.js";
import { MTSW_SEARCH } from "./functions.js";
import "./keys-settings.js";
import {
  REGIONS,
  MODEM_PRESETS,
  APPROX_PRECISION_BITS,
  PRECISE_BITS,
  DEFAULT_APPROX_BITS,
  precisionLabel,
  presetCodingRate,
  codingRateOverrides,
  codingRateOverride,
} from "./lora-options.js";
import { settingsStyles, formStyles, dialogStyles, channelStyles, deviceActionStyles, saveBarStyles, emptyStateStyles, badgeStyles, controlStyles, cardStyles } from "./styles.js";

/* ── LoRa modem presets & region enum maps ── */


/* NetworkConfig.enabled_protocols to maska bitów; UDP_BROADCAST to bit 1. */
const UDP_BROADCAST = 1;

const CHANNEL_ROLES = [
  { value: "DISABLED", label: PL("Disabled") },
  { value: "PRIMARY", label: PL("Primary") },
  { value: "SECONDARY", label: PL("Secondary") },
];

/* ── Device role enum ──
   ROUTER_CLIENT i REPEATER mają w aktualnym firmware flagę deprecated
   (sprawdzone w protobuf Config.DeviceConfig.Role) — nie proponujemy
   ich nowym userom, ale _deviceRoleOptions() dokłada je z powrotem,
   jeśli to akurat aktualna rola urządzenia. */
const DEVICE_ROLES = [
  { value: "CLIENT", label: PL("Client") },
  { value: "CLIENT_MUTE", label: PL("Client Mute") },
  { value: "CLIENT_HIDDEN", label: PL("Client Hidden") },
  { value: "CLIENT_BASE", label: PL("Client Base") },
  { value: "ROUTER", label: PL("Router") },
  { value: "ROUTER_LATE", label: PL("Router Late") },
  { value: "TRACKER", label: PL("Tracker") },
  { value: "SENSOR", label: PL("Sensor") },
  { value: "TAK", label: PL("TAK") },
  { value: "TAK_TRACKER", label: PL("TAK Tracker") },
  { value: "LOST_AND_FOUND", label: PL("Lost and Found") },
];

const DEPRECATED_DEVICE_ROLES = [
  { value: "ROUTER_CLIENT", label: `${PL("Router Client")} (${PL("Deprecated")})` },
  { value: "REPEATER", label: `${PL("Repeater")} (${PL("Deprecated")})` },
];

function _deviceRoleOptions(currentValue) {
  if (!currentValue || DEVICE_ROLES.some((r) => r.value === currentValue)) {
    return DEVICE_ROLES;
  }
  const deprecated = DEPRECATED_DEVICE_ROLES.find((r) => r.value === currentValue);
  return deprecated ? [...DEVICE_ROLES, deprecated] : DEVICE_ROLES;
}

const REBROADCAST_MODES = [
  { value: "ALL", label: PL("All") },
  { value: "ALL_SKIP_DECODING", label: PL("All (Skip Decoding)") },
  { value: "LOCAL_ONLY", label: PL("Local Only") },
  { value: "KNOWN_ONLY", label: PL("Known Only") },
  { value: "NONE", label: PL("None") },
];

/* ── Position / GPS enums ── */
const GPS_MODES = [
  { value: "DISABLED", label: PL("Disabled") },
  { value: "ENABLED", label: PL("Enabled") },
  { value: "NOT_PRESENT", label: PL("Not Present") },
];

/* ── Display enums ── */
const DISPLAY_MODES = [
  { value: "DEFAULT", label: PL("Default") },
  { value: "TWOCOLOR", label: PL("Two Color") },
  { value: "INVERTED", label: PL("Inverted") },
  { value: "COLOR", label: PL("Color") },
];

const DISPLAY_UNITS = [
  { value: "METRIC", label: PL("Metric") },
  { value: "IMPERIAL", label: PL("Imperial") },
];

const OLED_TYPES = [
  { value: "OLED_AUTO", label: PL("Auto Detect") },
  { value: "OLED_SSD1306", label: PL("SSD1306") },
  { value: "OLED_SH1106", label: PL("SH1106") },
  { value: "OLED_SH1107", label: PL("SH1107") },
];

/* ── Bluetooth enums ── */
const BT_PAIRING_MODES = [
  { value: "RANDOM_PIN", label: PL("Random PIN") },
  { value: "FIXED_PIN", label: PL("Fixed PIN") },
  { value: "NO_PIN", label: PL("No PIN") },
];

/* ── Security enums (fw 2.8) ── */
const PACKET_SIGNATURE_POLICIES = [
  { value: "PACKET_SIGNATURE_POLICY_COMPATIBLE", label: PL("Compatible — Accept Unsigned") },
  { value: "PACKET_SIGNATURE_POLICY_BALANCED", label: PL("Balanced — Prefer Authenticated") },
  { value: "PACKET_SIGNATURE_POLICY_STRICT", label: PL("Strict — Require Authentication") },
];

/* ── Screen (Device UI, fw 2.8) enums ── */
const SCREEN_THEMES = [
  { value: "DARK", label: PL("Dark") },
  { value: "LIGHT", label: PL("Light") },
  { value: "RED", label: PL("Red") },
];

const COMPASS_MODES = [
  { value: "DYNAMIC", label: PL("Dynamic") },
  { value: "FIXED_RING", label: PL("Fixed Ring") },
  { value: "FREEZE_HEADING", label: PL("Freeze Heading") },
];

const GPS_FORMATS = [
  { value: "DEC", label: PL("Decimal") },
  { value: "DMS", label: PL("Degrees/Minutes/Seconds") },
  { value: "UTM", label: "UTM" },
  { value: "MGRS", label: "MGRS" },
  { value: "OLC", label: PL("Open Location Code") },
  { value: "OSGR", label: "OSGR" },
];

/* ── Navigation items ── */
/* Zdalny węzeł: co trzeba odczytać z radia, żeby zakładka miała dane. Każda zakładka
   wczytuje się osobno (jak w aplikacji), bo odczyt całości przez eter trwa minutami. */
const REMOTE_PARTS = {
  lora: { sections: ["lora"] },
  channels: { sections: ["lora"], channels: true },
  user: { owner: true },
  status_message: { sections: ["statusmessage"] },
  device: { sections: ["device"] },
  position: { sections: ["position"] },
  power: { sections: ["power"] },
  network: { sections: ["network"] },
  display: { sections: ["display"] },
  bluetooth: { sections: ["bluetooth"] },
  security: { sections: ["security"] },
  screen: { sections: ["device_ui"] },
  mqtt: { sections: ["mqtt"] },
  serial: { sections: ["serial"] },
  ext_notification: { sections: ["external_notification"] },
  store_forward: { sections: ["store_forward"] },
  range_test: { sections: ["range_test"] },
  telemetry: { sections: ["telemetry"] },
  canned_message: { sections: ["canned_message"], canned: true },
  audio: { sections: ["audio"] },
  remote_hardware: { sections: ["remote_hardware"] },
  neighbor_info: { sections: ["neighbor_info"] },
  ambient_lighting: { sections: ["ambient_lighting"] },
  detection_sensor: { sections: ["detection_sensor"] },
  paxcounter: { sections: ["paxcounter"] },
  traffic_management: { sections: ["traffic_management"] },
  tak: { sections: ["tak"] },
  mesh_beacon: { sections: ["mesh_beacon"] },
};

const DEVICE_ITEMS = [
      { id: "device", label: PL("Device"), icon: "mdi:cellphone-cog" },
      { id: "position", label: PL("Position"), icon: "mdi:crosshairs-gps" },
      { id: "power", label: PL("Power"), icon: "mdi:battery-charging" },
      { id: "network", label: PL("Network"), icon: "mdi:wifi" },
      { id: "display", label: PL("Display"), icon: "mdi:monitor" },
      { id: "bluetooth", label: PL("Bluetooth"), icon: "mdi:bluetooth" },
      { id: "screen", label: PL("Screen"), icon: "mdi:monitor-dashboard" },
      { id: "status_message", label: PL("Status Message"), icon: "mdi:message-badge" },
];

const MODULE_ITEMS = [
      { id: "mqtt", label: PL("MQTT"), icon: "mdi:transit-connection-variant" },
      { id: "serial", label: PL("Serial"), icon: "mdi:serial-port" },
      { id: "ext_notification", label: PL("Ext. Notification"), icon: "mdi:bell-ring" },
      { id: "store_forward", label: PL("Store & Forward"), icon: "mdi:database-arrow-right" },
      { id: "range_test", label: PL("Range Test"), icon: "mdi:signal-distance-variant" },
      { id: "telemetry", label: PL("Telemetry"), icon: "mdi:chart-line" },
      { id: "canned_message", label: PL("Canned Messages"), icon: "mdi:message-reply-text" },
      { id: "audio", label: PL("Audio"), icon: "mdi:microphone" },
      { id: "remote_hardware", label: PL("Remote Hardware"), icon: "mdi:chip" },
      { id: "neighbor_info", label: PL("Neighbor Info"), icon: "mdi:account-group" },
      { id: "ambient_lighting", label: PL("Ambient Lighting"), icon: "mdi:led-on" },
      { id: "detection_sensor", label: PL("Detection Sensor"), icon: "mdi:motion-sensor" },
      { id: "paxcounter", label: PL("Paxcounter"), icon: "mdi:counter" },
      { id: "traffic_management", label: PL("Traffic Management"), icon: "mdi:traffic-light" },
      { id: "tak", label: PL("TAK (ATAK)"), icon: "mdi:shield-account" },
      { id: "mesh_beacon", label: PL("Mesh Beacon"), icon: "mdi:access-point" },
];

/* Kolejność i działy jak na głównym ekranie ustawień w aplikacji. */
const NAV_ITEMS = [
  {
    group: "Configuration",
    items: [
      { id: "user", label: PL("User"), icon: "mdi:account" },
      { id: "lora", label: PL("LoRa"), icon: "mdi:antenna" },
      { id: "channels", label: PL("Channels"), icon: "mdi:forum" },
      { id: "security", label: PL("Security"), icon: "mdi:shield-lock" },
      { id: "_device", label: PL("Device Config"), icon: "mdi:cellphone-cog", sub: DEVICE_ITEMS },
      { id: "_modules", label: PL("Module Config"), icon: "mdi:cog", sub: MODULE_ITEMS },
    ],
  },
  {
    group: "Backup and restore",
    items: [{ id: "backup", label: PL("Configuration backup"), icon: "mdi:content-save" }],
  },
  {
    group: "",
    items: [{ id: "actions", label: PL("Administration"), icon: "mdi:cog" }],
  },
  {
    group: "Advanced",
    items: [
      { id: "mtsw_functions", label: "Funkcje MT_SW", icon: "mdi:tune" },
      { id: "ota", label: PL("Firmware update"), icon: "mdi:update" },
      { id: "nodedb", label: PL("Clean node database"), icon: "mdi:broom", mtsw: { page: "nodedb" } },
      { id: "debug_logs", label: PL("Debugging"), icon: "mdi:bug-outline" },
      { id: "sniffer", label: "Sniffer", icon: "mdi:radar" },
    ],
  },
];

/* ══════════════════════════════════════════════════════════
   <mesh-settings-tab>  —  Container with sidebar navigation
   ══════════════════════════════════════════════════════════ */

/* Wersja integracji: adres panelu ma postać .../frontend/<wersja>~<znacznik>/panel.js,
   a <wersja> serwer bierze z manifest.json. */
const INTEGRATION_VERSION = (import.meta.url.match(/\/frontend\/([^/~]+)[^/]*\//) || [])[1] || "?";

/* „Funkcje MT_SW”: powrót w to samo miejsce, z tymi samymi rozwiniętymi pozycjami. */
const NAV_ICONS = {
  lora: "mdi:radio-tower",
  user: "mdi:account",
  channels: "mdi:forum",
  security: "mdi:shield-lock",
  device: "mdi:cellphone-cog",
  position: "mdi:map-marker",
  power: "mdi:flash",
  network: "mdi:wifi",
  display: "mdi:monitor",
  bluetooth: "mdi:bluetooth",
  mtsw_functions: "mdi:star-four-points",
  status_message: "mdi:message-badge",
  screen: "mdi:cellphone",
  mqtt: "mdi:cloud-sync",
  serial: "mdi:serial-port",
  ext_notification: "mdi:bell-ring",
  store_forward: "mdi:archive-arrow-down",
  range_test: "mdi:map-marker-distance",
  telemetry: "mdi:chart-line",
  canned_message: "mdi:message-flash",
  audio: "mdi:volume-high",
  neighbor_info: "mdi:account-group",
  tak: "mdi:shield-account",
  detection_sensor: "mdi:motion-sensor",
  backup: "mdi:content-save",
  actions: "mdi:power",
  ota: "mdi:update",
  nodedb: "mdi:broom",
  debug_logs: "mdi:bug-outline",
  sniffer: "mdi:radar",
};

export const mtswNav = { back: false, page: null };

export class MeshSettingsTab extends LitElement {
  static get properties() {
    return {
      firmware: { type: String },
      entryId: { type: String },
      hass: { type: Object },
      wsCommand: { type: Object }, // function reference
      remote: { type: Boolean }, // ustawienia zdalnego węzła, nie bramki
    };
  }

  constructor() {
    super();
    this.remote = false;
    this._missing = [];
    this._parts = {}; // zdalny węzeł: zakładka -> "loading" | "done" | "failed"
    this._activePanel = mtswNav.back ? "mtsw_functions" : "lora";
    this._fromMtsw = false;
    // telefon: najpierw lista pozycji, po wybraniu sam panel (jak w aplikacji)
    this._open = mtswNav.back;
    this._config = null;
    this._loading = true;
    this._error = null;
  }

  static get styles() {
    return [
      settingsStyles,
      emptyStateStyles,
      css`
        :host { display: block; }
        .loading {
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 48px;
          color: var(--secondary-text-color);
          font-size: 14px;
        }
        .version-box {
          margin-top: 16px;
          padding: 8px 12px;
          border-top: 1px solid var(--divider-color);
          cursor: pointer;
          user-select: none;
          -webkit-user-select: none;
          font-size: 13px;
        }
        .version-box .version-label { color: var(--secondary-text-color); font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
        .version-box .version-note { color: var(--primary-color); font-size: 12px; margin-top: 2px; }
        /* Wąski ekran: podzakładki są w jednym rzędzie, więc wersja też w
           jednej linii — dwie linie z odstępem rozpychały cały pasek. */
        @media (max-width: 600px) {
          .settings-nav { align-items: center; }
          .version-box {
            display: flex;
            align-items: baseline;
            gap: 4px;
            flex-shrink: 0;
            white-space: nowrap;
            margin: 0;
            padding: 6px 12px;
            border-top: none;
          }
          .version-box .version-note { margin-top: 0; }
        }
        .error-banner {
          background: rgba(244,67,54,0.1);
          border: 1px solid rgba(244,67,54,0.3);
          border-radius: 8px;
          padding: 12px 16px;
          margin-bottom: 16px;
          color: #f44336;
          font-size: 14px;
        }
        .settings-nav-group { background: var(--card-background-color); border-radius: 22px; padding: 6px; margin: 0 8px 12px; }
        .settings-nav-header { color: var(--primary-color); font-size: 15px; text-transform: none; letter-spacing: normal; padding: 8px 20px; }
        .settings-nav-item { display: flex; align-items: center; gap: 14px; border-radius: 16px; padding: 12px; }
        .settings-nav-item ha-icon { --mdc-icon-size: 22px; flex: none; opacity: 0.85; }
        .settings-nav-item .nav-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
        .settings-nav-item .nav-text b { font-weight: 600; font-size: 15px; }
        .settings-nav-item .nav-text small { font-size: 12px; color: var(--secondary-text-color); white-space: normal; }
        .settings-nav-item.active { background: color-mix(in srgb, var(--primary-color) 18%, transparent); color: var(--primary-text-color); }
        .settings-nav-item .nav-more { margin-inline-start: auto; --mdc-icon-size: 20px; opacity: 0.6; }
        /* Na węższym ekranie podmenu zastępuje główne menu, żeby formularz miał miejsce. */
        @media (max-width: 1199px) { .settings-layout .settings-nav.has-sub { display: none; } }
        .settings-nav-item.danger, .settings-nav-item.danger ha-icon { color: var(--error-color, #db4437); }
        .nav-search { display: flex; align-items: center; gap: 10px; margin: 4px 8px 12px; padding: 0 16px; border: 1px solid var(--divider-color); border-radius: 18px; background: var(--card-background-color); }
        .nav-search input { flex: 1; min-width: 0; height: 48px; border: none; outline: none; background: none; color: var(--primary-text-color); font: inherit; }
        .settings-nav-item.nav-up { font-weight: 600; font-size: 18px; color: var(--primary-color); }
        .settings-content .card, .settings-content .section { border-radius: 16px; }
        .phone-back { display: none; }
        @media (min-width: 601px) {
          .settings-layout .settings-nav { width: 300px; min-width: 300px; }
          .settings-layout .settings-nav.settings-sub { width: 280px; min-width: 280px; }
          .settings-layout .settings-content > * { max-width: 760px; margin-left: auto; margin-right: auto; }
          .settings-layout .settings-content > button { display: flex; }
          .settings-layout .settings-content > .phone-back { display: none; }
        }
        @media (max-width: 600px) {
          .settings-layout.closed .settings-content { display: none; }
          .settings-layout .settings-nav.has-sub { display: none !important; }
          .settings-layout.open .settings-nav { display: none !important; }
          .settings-layout .settings-nav { display: block; width: 100%; overflow: visible; padding: 8px 0; }
          .settings-layout .settings-nav-group { display: block; margin: 0 8px 12px; }
          .settings-layout .settings-nav-header { display: block; padding: 6px 12px; }
          .settings-layout .settings-nav-item { padding: 14px 12px; font-size: 15px; white-space: normal; }
          .settings-layout .settings-nav-item.active { background: none; color: inherit; }
          .settings-layout .version-box { display: block; }
          .phone-back { display: flex; align-items: center; gap: 10px; width: 100%; border: none; background: none; color: var(--primary-text-color); font: inherit; font-size: 18px; font-weight: 500; padding: 12px 16px; cursor: pointer; }
        }
      `,
      controlStyles, cardStyles,
    ];
  }

  connectedCallback() {
    super.connectedCallback();
    this._loadConfig();
  }

  /* Dla zdalnego węzła chowamy narzędzia, które działają tylko na bramce. */
  _navItems() {
    if (!this.remote) {
      /* „Ekran” tylko dla radia z ekranem dotykowym — bez jego ustawień strona byłaby pozorna. */
      if (this._config?.local_config?.device_ui) return NAV_ITEMS;
      return NAV_ITEMS.map((group) => ({
        ...group,
        items: group.items.map((item) => item.sub ? { ...item, sub: item.sub.filter((sub) => sub.id !== "screen") } : item),
      }));
    }
    return NAV_ITEMS.filter((group) => !group.items.some((item) => item.id === "mtsw_functions"));
  }

  /* W podmenu (urządzenie, moduły) widać tylko jego pozycje i powrót. */
  /* Szukanie po nazwach, także w podmenu urządzenia i modułów. */
  _navMatches() {
    const query = (this._navQuery || "").trim().toLowerCase();
    if (!query) return this._navItems();
    const lang = (this.hass?.language || "pl").startsWith("pl") ? "pl" : "en";
    const ours = this.remote ? [] : MTSW_SEARCH.filter((row) => row[lang].join(" ").toLowerCase().includes(query))
      .map((row) => ({ id: `mtsw:${row.page || row.where}:${row.icon}`, label: row[lang][0], icon: row.icon, mtsw: row }));
    const radio = this._navItems()
      .map((group) => ({
        ...group,
        items: group.items
          .flatMap((item) => [item, ...(item.sub || []).map((sub) => ({ ...sub, parentId: item.id }))])
          .filter((item) => item.id !== "mtsw_functions" && String(item.label).toLowerCase().includes(query)),
      }))
      .filter((group) => group.items.length);
    return ours.length ? [...radio, { group: "Funkcje MT_SW", items: ours }] : radio;
  }

  /* Wynik wyszukiwania z Funkcji MT_SW: podstrona, panel ustawień albo inna zakładka. */
  _openMtsw(row) {
    this._navQuery = "";
    this._sub = null;
    this._open = true;
    if (row.page) {
      mtswNav.back = true;
      mtswNav.page = row.page;
      this._fromMtsw = false;
      this._selectPanel("mtsw_functions");
    } else if (row.where.startsWith("settings:")) {
      mtswNav.page = null;
      this._fromMtsw = true;
      this._selectPanel(row.where.slice(9));
    } else {
      mtswNav.back = true;
      mtswNav.page = null;
      this._selectPanel("mtsw_functions");
      this._gotoTab(row.where);
    }
  }

  _navRow(item, top) {
    const active = this._activePanel === item.id || this._sub === item.id;
    return html`<div class="settings-nav-item ${active ? "active" : ""} ${item.id === "actions" ? "danger" : ""}" @click=${() => {
        if (item.mtsw) {
          this._openMtsw(item.mtsw);
          return;
        }
        if (item.parentId) {
          this._sub = item.parentId;
          this._navQuery = "";
        } else if (top && !item.sub) this._sub = null;
        this._navClick(item);
      }}>
      <ha-icon icon=${NAV_ICONS[item.id] || item.icon || "mdi:tune"}></ha-icon>
      <span class="nav-text"><b>${item.label}</b></span>
      <ha-icon class="nav-more" icon="mdi:chevron-right"></ha-icon>
    </div>`;
  }

  _navClick(item) {
    if (item.sub) {
      this._sub = item.id;
      this.requestUpdate();
      return;
    }
    this._fromMtsw = false;
    this._open = true;
    mtswNav.page = null;
    this.requestUpdate();
    if (item.goto) {
      mtswNav.back = false;
      this._gotoTab(item.goto);
    } else {
      mtswNav.back = item.id === "mtsw_functions";
      this._selectPanel(item.id);
    }
  }

  /* Po zapisie na bramce odświeżamy dane; na zdalnym węźle to byłby kolejny
     kilkuminutowy odczyt przez eter, więc formularz zostaje, jak jest. */
  _onSaved() {
    if (!this.remote) {
      this._loadConfig();
    }
  }

  async _loadConfig() {
    this._loading = true;
    this._error = null;
    this.requestUpdate();

    const result = await this._ws("meshtastic_ui/get_config");
    if (result) {
      this._config = result;
    } else {
      this._error = PL("Failed to load config from radio. Is the radio connected?");
    }
    this._loading = false;
    this.requestUpdate();
  }

  async _ws(type, data = {}) {
    if (this.wsCommand) return this.wsCommand(type, data);
    if (!this.hass) return null;
    try {
      return await this.hass.callWS({ type, ...data });
    } catch (err) {
      console.error(`WS command ${type} failed:`, err);
      return null;
    }
  }

  render() {
    if (this._loading) {
      return html`<div class="loading">${PL("Loading radio configuration...")}</div>`;
    }

    const parent = this._sub ? this._navItems().flatMap((g) => g.items).find((i) => i.id === this._sub) : null;
    return html`
      ${this._error ? html`<div class="error-banner">${this._error}</div>` : ""}
      <div class="settings-layout ${this._open ? "open" : "closed"}">
        <div class="settings-nav ${parent ? "has-sub" : ""}">
          <label class="nav-search">
            <ha-icon icon="mdi:magnify"></ha-icon>
            <input type="search" .value=${this._navQuery || ""}
              placeholder=${(this.hass?.language || "pl").startsWith("pl") ? "Szukaj w ustawieniach" : "Search settings"}
              @input=${(e) => { this._navQuery = e.target.value; this.requestUpdate(); }} />
          </label>
          ${this._navMatches().map((group) => html`
            ${group.group ? html`<div class="settings-nav-header">${PL(group.group)}</div>` : ""}
            <div class="settings-nav-group">
              ${group.items.map((item) => item.id === "backup"
                ? html`<mesh-settings-backup .wsCommand=${(type, data) => this._ws(type, data)}></mesh-settings-backup>`
                : this._navRow(item, !item.parentId))}
            </div>
          `)}
          <div class="version-box" @click=${this._onVersionClick}>
            <div class="version-label">${PL("Version")}</div>
            <div>${INTEGRATION_VERSION}${intervalsUnlocked() ? " 🔓" : ""}</div>
            ${this._versionNote ? html`<div class="version-note">${this._versionNote}</div>` : ""}
          </div>
        </div>
        ${parent
          ? html`<div class="settings-nav settings-sub">
              <div class="settings-nav-item nav-up" @click=${() => { this._sub = null; this.requestUpdate(); }}>
                <ha-icon icon="mdi:arrow-left"></ha-icon><span>${parent.label}</span>
              </div>
              <div class="settings-nav-group">${parent.sub.map((item) => this._navRow(item, false))}</div>
            </div>`
          : ""}
        <div class="settings-content">
          ${this._fromMtsw ? "" : html`<button
            class="phone-back"
            @click=${() => {
              this._open = false;
              this.requestUpdate();
            }}
          >
            <ha-icon icon="mdi:arrow-left"></ha-icon>
            ${this._navItems().flatMap((g) => g.items).find((i) => i.id === this._activePanel)?.label || ""}
          </button>`}
          ${this._fromMtsw && this._activePanel !== "mtsw_functions"
            ? html`<button
                class="mtsw-back"
                style="margin: 8px 16px; padding: 8px 14px; border-radius: 8px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); cursor: pointer;"
                @click=${() => {
                  this._fromMtsw = false;
                  this._selectPanel("mtsw_functions");
                }}
              >← Funkcje MT_SW</button>`
            : ""}
          ${this._renderContent()}
        </div>
      </div>
    `;
  }

  /* Jak w aplikacji: 5 szybkich kliknięć odblokowuje listy czasu bez dolnych limitów. */
  _onVersionClick() {
    const result = registerVersionClick();
    if (!result) {
      return;
    }
    this._versionNote = result === "unlocked" ? PL("Modules unlocked") : PL("Modules already unlocked");
    this.requestUpdate();
    clearTimeout(this._versionNoteTimer);
    this._versionNoteTimer = setTimeout(() => {
      this._versionNote = null;
      this.requestUpdate();
    }, 3000);
  }

  _renderMtswPage() {
    return html`
      <style>.mtsw-page { padding: 8px 16px 24px; }</style>
      <div class="mtsw-page">
        <mtsw-functions-tab
          .hass=${this.hass}
          .entryId=${this.entryId}
          .wsCommand=${(type, data) => this._ws(type, data)}
          .page=${mtswNav.page}
          @mtsw-page=${(e) => {
            mtswNav.page = e.detail.page;
            this.requestUpdate();
          }}
          @mtsw-goto=${(e) => {
            const w = (e.detail && e.detail.where) || "";
            if (w.startsWith("settings:")) {
              e.stopPropagation();
              this._fromMtsw = true;
              this._selectPanel(w.slice(9));
            } else {
              mtswNav.back = true;
            }
          }}
        ></mtsw-functions-tab>
      </div>
    `;
  }

  _gotoTab(where) {
    this.dispatchEvent(new CustomEvent("mtsw-goto", { detail: { where }, bubbles: true, composed: true }));
  }

  _selectPanel(id) {
    this._activePanel = id;
    this._ensurePart(id);
    this.requestUpdate();
  }

  _needsPart(id) {
    return this.remote && Boolean(REMOTE_PARTS[id]);
  }

  /* Zdalny węzeł: wczytaj z radia tylko to, czego potrzebuje wybrana zakładka. */
  async _ensurePart(id) {
    if (!this._needsPart(id) || this._parts[id] === "loading" || this._parts[id] === "done") {
      return;
    }
    this._parts = { ...this._parts, [id]: "loading" };
    this.requestUpdate();
    const spec = REMOTE_PARTS[id];
    const result = await this._ws("meshtastic_ui/load_part", {
      sections: spec.sections || [],
      channels: Boolean(spec.channels),
      owner: Boolean(spec.owner),
      canned: Boolean(spec.canned),
    });
    if (!result) {
      this._parts = { ...this._parts, [id]: "failed" };
      this.requestUpdate();
      return;
    }
    // Pokazujemy wyłącznie to, co węzeł naprawdę oddał. Brakującej sekcji nie wolno zastąpić
    // wartościami domyślnymi formularza, bo wyglądałyby jak prawdziwe ustawienia węzła.
    const fetched = new Set(result.fetched || []);
    const wanted = [...(spec.sections || [])];
    if (spec.owner) wanted.push("owner");
    if (spec.canned) wanted.push("canned");
    const absent = wanted.filter((name) => !fetched.has(name));
    if (spec.channels && !(result.channels || []).length) {
      absent.push("channels");
    }
    if (absent.length) {
      const reasons = Object.entries(result.errors || {})
        .filter(([label]) => label === "session" || absent.includes(label) || label.startsWith("channel_"))
        .map(([label, text]) => `${label}: ${text}`);
      this._partErrors = { ...(this._partErrors || {}), [id]: { absent, reasons } };
      this._parts = { ...this._parts, [id]: "failed" };
      this.requestUpdate();
      return;
    }
    const base = this._config || {};
    const local = { ...(base.local_config || {}) };
    const module = { ...(base.module_config || {}) };
    for (const name of spec.sections || []) {
      if (result.local_config && name in result.local_config) {
        local[name] = result.local_config[name];
      }
      if (result.module_config && name in result.module_config) {
        module[name] = result.module_config[name];
      }
    }
    this._config = {
      ...base,
      local_config: local,
      module_config: module,
      channels: spec.channels ? result.channels || [] : base.channels,
      owner: spec.owner && result.owner ? result.owner : base.owner,
    };
    this._parts = { ...this._parts, [id]: "done" };
    this.requestUpdate();
  }

  _renderContent() {
    if (this._needsPart(this._activePanel)) {
      const state = this._parts[this._activePanel];
      if (state === undefined) {
        this._ensurePart(this._activePanel);
      }
      if (state !== "done") {
        if (state === "failed") {
          return html`<div class="error-banner">
            ${PL("Could not read this tab from the remote node.")}
            ${((this._partErrors || {})[this._activePanel]?.reasons || []).map((line) => html`<div>${line}</div>`)}
            <div>${PL("Nothing is shown instead of real settings, so you do not see made-up defaults.")}</div>
            <button @click=${() => { this._parts = { ...this._parts, [this._activePanel]: undefined }; this._ensurePart(this._activePanel); }}>${PL("Try again")}</button>
          </div>`;
        }
        return html`<div class="loading">${PL("Reading this tab from the remote node... it can take a few minutes.")}</div>`;
      }
    }
    return this._renderPanel();
  }

  _renderPanel() {
    switch (this._activePanel) {
      case "lora":
        return html`<mesh-settings-lora
          .config=${this._config}
          .wsCommand=${(type, data) => this._ws(type, data)}
          @config-saved=${this._onSaved}
          >${this.remote
            ? ""
            : html`<mesh-node-watch slot="extra" .hass=${this.hass} .entryId=${this.entryId} .nodeId=${0} .lnaOnly=${true}></mesh-node-watch>`}</mesh-settings-lora
        >`;
      case "channels":
        return html`<mesh-settings-channels
          .config=${this._config}
          .remote=${this.remote}
          .firmware=${this.remote ? "" : this.firmware}
          .wsCommand=${(type, data) => this._ws(type, data)}
          @config-saved=${this._onSaved}
          >${!this.remote && this.hass.user && this.hass.user.is_admin
            ? html`<mesh-share slot="extra" .hass=${this.hass} .entryId=${this.entryId}></mesh-share>`
            : ""}</mesh-settings-channels
        >`;
      case "user":
        return html`<mesh-settings-user
          .hass=${this.hass}
          .config=${this._config}
          .wsCommand=${(type, data) => this._ws(type, data)}
          @config-saved=${this._onSaved}
        ></mesh-settings-user>`;
      case "screen":
        return html`<mesh-settings-screen
          .config=${this._config}
          .wsCommand=${(type, data) => this._ws(type, data)}
          @config-saved=${this._onSaved}
        ></mesh-settings-screen>`;
      case "device":
        return html`<mesh-settings-device .files=${this.remote ? null : this._config?.files || []}
          .hass=${this.hass}
          .config=${this._config}
          .wsCommand=${(type, data) => this._ws(type, data)}
          @config-saved=${this._onSaved}
        ></mesh-settings-device>`;
      case "position":
        return html`<mesh-settings-position
          .hass=${this.hass}
          .config=${this._config}
          .wsCommand=${(type, data) => this._ws(type, data)}
          @config-saved=${this._onSaved}
        ></mesh-settings-position>`;
      case "power":
        return html`<mesh-settings-power
          .config=${this._config}
          .wsCommand=${(type, data) => this._ws(type, data)}
          @config-saved=${this._onSaved}
        ></mesh-settings-power>`;
      case "network":
        return html`<mesh-settings-network
          .config=${this._config}
          .wsCommand=${(type, data) => this._ws(type, data)}
          @config-saved=${this._onSaved}
        ></mesh-settings-network>`;
      case "display":
        return html`<mesh-settings-display
          .config=${this._config}
          .wsCommand=${(type, data) => this._ws(type, data)}
          @config-saved=${this._onSaved}
        ></mesh-settings-display>`;
      case "bluetooth":
        return html`<mesh-settings-bluetooth
          .config=${this._config}
          .wsCommand=${(type, data) => this._ws(type, data)}
          @config-saved=${this._onSaved}
        ></mesh-settings-bluetooth>`;
      case "security":
        return html`<mesh-settings-security
          .hass=${this.hass}
          .entryId=${this.remote ? null : this.entryId}
          .config=${this._config}
          .wsCommand=${(type, data) => this._ws(type, data)}
          @config-saved=${this._onSaved}
        ></mesh-settings-security>`;
      case "mqtt":
        return html`<mesh-settings-mqtt .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-mqtt>`;
      case "serial":
        return html`<mesh-settings-serial .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-serial>`;
      case "ext_notification":
        return html`<mesh-settings-ext-notification .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-ext-notification>`;
      case "store_forward":
        return html`<mesh-settings-store-forward .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-store-forward>`;
      case "range_test":
        return html`<mesh-settings-range-test .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-range-test>`;
      case "telemetry":
        return html`<mesh-settings-telemetry .hass=${this.hass} .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-telemetry>`;
      case "canned_message":
        return html`<mesh-settings-canned-message .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-canned-message>`;
      case "audio":
        return html`<mesh-settings-audio .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-audio>`;
      case "remote_hardware":
        return html`<mesh-settings-remote-hardware .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-remote-hardware>`;
      case "neighbor_info":
        return html`<mesh-settings-neighbor-info .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-neighbor-info>`;
      case "ambient_lighting":
        return html`<mesh-settings-ambient-lighting .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-ambient-lighting>`;
      case "detection_sensor":
        return html`<mesh-settings-detection-sensor .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-detection-sensor>`;
      case "paxcounter":
        return html`<mesh-settings-paxcounter .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-paxcounter>`;
      case "tak":
        return html`<mesh-settings-tak .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-tak>`;
      case "traffic_management":
        return html`<mesh-settings-traffic-management .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-traffic-management>`;
      case "mesh_beacon":
        return html`<mesh-settings-mesh-beacon .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-mesh-beacon>`;
      case "sniffer":
        return html`<mesh-settings-sniffer .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-sniffer>`;
      case "status_message":
        return html`<mesh-settings-status-message .config=${this._config} .wsCommand=${(type, data) => this._ws(type, data)} @config-saved=${this._onSaved}></mesh-settings-status-message>`;
      case "actions":
        return html`<mesh-settings-actions
          .wsCommand=${(type, data) => this._ws(type, data)}
        ></mesh-settings-actions>`;
      case "mtsw_functions":
        return this._renderMtswPage();
      case "ota":
        return html`<mesh-settings-ota
          .hass=${this.hass}
          .wsCommand=${(type, data) => this._ws(type, data)}
        ></mesh-settings-ota>`;
      case "debug_logs":
        return html`<mesh-settings-debug-logs
          .wsCommand=${(type, data) => this._ws(type, data)}
        ></mesh-settings-debug-logs>`;
      case "support":
        return html`<mesh-settings-support
          .hass=${this.hass}
          .wsCommand=${(type, data) => this._ws(type, data)}
        ></mesh-settings-support>`;
      default:
        return html`<div class="empty-state">${PL("Select a settings panel")}</div>`;
    }
  }
}
if (!customElements.get("mesh-settings-tab")) {
  customElements.define("mesh-settings-tab", MeshSettingsTab);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-lora>  —  LoRa radio configuration
   ══════════════════════════════════════════════════════════ */

class MeshSettingsLora extends LitElement {
  static get properties() {
    return {
      config: { type: Object },
      wsCommand: { type: Object },
    };
  }

  constructor() {
    super();
    this._draft = {};
    this._dirty = false;
    this._saving = false;
  }

  static get styles() {
    return [
      settingsStyles,
      formStyles,
      saveBarStyles,
      css`
        :host { display: block; }
      `,
      controlStyles, cardStyles,
    ];
  }

  updated(changedProps) {
    if (changedProps.has("config") && this.config && !this._dirty) {
      this._resetDraft();
    }
  }

  _resetDraft() {
    const lora = this.config?.local_config?.lora || {};
    this._draft = { ...lora };
    this._dirty = false;
    this.requestUpdate();
  }

  _updateField(field, value) {
    this._draft = { ...this._draft, [field]: value };
    this._dirty = true;
    this.requestUpdate();
  }

  /* Jak w aplikacji: przy presecie można podnieść szybkość kodowania ponad domyślną presetu.
     Firmware stosuje tylko wyższą wartość, więc niższej nie oferujemy, a „domyślny” to 0. */
  _renderCodingRate(d) {
    const preset = presetCodingRate(d.modem_preset || "LONG_FAST");
    if (!preset) {
      return "";
    }
    const overrides = codingRateOverrides(d.modem_preset || "LONG_FAST");
    const stored = String(codingRateOverride(d.modem_preset || "LONG_FAST", d.coding_rate ?? 0));
    const options = [
      { value: "0", label: `${PL("Preset default")} (4/${preset})` },
      ...overrides.map((rate) => ({ value: String(rate), label: `4/${rate}` })),
    ];
    return html`<mesh-select
      .label=${PL("Coding Rate")}
      .description=${overrides.length
        ? PL("Adds error correction on top of the preset. A higher coding rate makes every packet longer on air and uses more of the duty cycle and channel utilization budget.")
        : PL("This preset already uses the highest coding rate.")}
      .value=${stored}
      .options=${options}
      ?disabled=${!overrides.length}
      @change=${(e) => this._updateField("coding_rate", Number(e.detail.value))}
    ></mesh-select>`;
  }

  async _save() {
    this._saving = true;
    this.requestUpdate();

    // Zapisujemy tylko wartość, którą firmware naprawdę zastosuje (jak w aplikacji).
    const values = { ...this._draft };
    if (values.use_preset !== false) {
      values.coding_rate = codingRateOverride(values.modem_preset || "LONG_FAST", values.coding_rate ?? 0);
    }
    const result = await this.wsCommand("meshtastic_ui/set_config", {
      section: "lora",
      values,
    });

    this._saving = false;
    if (result?.success) {
      this._dirty = false;
      this.dispatchEvent(new CustomEvent("config-saved", { bubbles: true, composed: true }));
    }
    this.requestUpdate();
  }

  render() {
    const d = this._draft;
    // Przy presecie szerokość pasma, współczynnik rozproszenia i szybkość kodowania
    // wynikają z niego, więc pokazujemy je dopiero po odznaczeniu "Użyj presetu".
    const usePreset = d.use_preset !== false;

    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("LoRa Configuration")}</h3>
          <p>${PL("Configure radio frequency, modem preset, and transmission settings.")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Options")}</div>
            <div class="form-grid">
            <mesh-select
              .label=${PL("Region")}
              .description=${PL("The region where you will be using your radios.")}
              .value=${String(d.region || "UNSET")}
              .options=${REGIONS}
              @change=${(e) => this._updateField("region", e.detail.value)}
            ></mesh-select>
            <mesh-toggle
              .label=${PL("Use Preset")}
              .description=${PL("Use the modem preset settings instead of a manual bandwidth, spread factor and coding rate")}
              .checked=${d.use_preset !== false}
              @change=${(e) => this._updateField("use_preset", e.detail.checked)}
            ></mesh-toggle>
            ${usePreset
              ? html`<mesh-select
                  .label=${PL("Presets")}
                  .description=${PL("Default preset for MT_SW_FIRMWARE: Narrow Fast.")}
                  .value=${String(d.modem_preset || "LONG_FAST")}
                  .options=${MODEM_PRESETS}
                  @change=${(e) => this._updateField("modem_preset", e.detail.value)}
                ></mesh-select>
                  ${this._renderCodingRate(d)}`
              : html`
                  <mesh-number-input
                    .label=${PL("Bandwidth")}
                    .description=${PL("Override bandwidth (0 = use preset)")}
                    .value=${d.bandwidth ?? 0}
                    .min=${0}
                    @change=${(e) => this._updateField("bandwidth", e.detail.value)}
                  ></mesh-number-input>
                  <mesh-number-input
                    .label=${PL("Spread Factor")}
                    .description=${PL("Number of chirps per symbol, as 2 raised to this value.")}
                    .value=${d.spread_factor ?? 0}
                    .min=${0}
                    .max=${12}
                    @change=${(e) => this._updateField("spread_factor", e.detail.value)}
                  ></mesh-number-input>
                  <mesh-number-input
                    .label=${PL("Coding Rate")}
                    .description=${PL("Error-correction redundancy, as the denominator of 4/n. Higher values survive noisier links but make every packet longer.")}
                    .value=${d.coding_rate ?? 0}
                    .min=${0}
                    .max=${8}
                    @change=${(e) => this._updateField("coding_rate", e.detail.value)}
                  ></mesh-number-input>
                `}
            </div>
          </div>
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Advanced")}</div>
            <div class="form-grid">
            <mesh-toggle
              .label=${PL("Ignore MQTT")}
              .description=${PL("Ignore packets received over LoRa that travelled via MQTT anywhere on their path.")}
              .checked=${d.ignore_mqtt === true}
              @change=${(e) => this._updateField("ignore_mqtt", e.detail.checked)}
            ></mesh-toggle>
            <mesh-toggle
              .label=${PL("OK to MQTT")}
              .description=${PL("Allow messages from this node to be forwarded to the internet through MQTT by other nodes. Turn off if you do not want your messages to leave the radio network. We recommend leaving it on, so the network and its state can be monitored.")}
              .checked=${d.config_ok_to_mqtt === true}
              @change=${(e) => this._updateField("config_ok_to_mqtt", e.detail.checked)}
            ></mesh-toggle>
            <mesh-toggle
              .label=${PL("Transmit Enabled")}
              .description=${PL("Allow the LoRa radio to transmit. Turn off while hot-swapping antennas or bench testing.")}
              .checked=${d.tx_enabled !== false}
              @change=${(e) => this._updateField("tx_enabled", e.detail.checked)}
            ></mesh-toggle>
            <mesh-toggle
              .label=${PL("Override Duty Cycle")}
              .description=${PL("Ignores the region's limit on how long the radio may transmit (duty cycle). The radio then transmits as much as it wants, which loads the channel for everyone around.\n\nWARNING!!! ENABLING THIS OPTION BREAKS THE REGULATIONS IN MOST REGIONS!!! TURN IT ON ONLY WHERE THE REGULATIONS ALLOW IT!!!")}
              .checked=${d.override_duty_cycle === true}
              @change=${(e) => this._updateField("override_duty_cycle", e.detail.checked)}
            ></mesh-toggle>
            <mesh-number-input
              .label=${PL("Hop Limit")}
              .description=${PL("How many times a message may be repeated before it stops being forwarded.")}
              .value=${d.hop_limit ?? 3}
              .min=${1}
              .max=${7}
              @change=${(e) => this._updateField("hop_limit", e.detail.value)}
            ></mesh-number-input>
            <mesh-number-input
              .label=${PL("Frequency Slot")}
              .description=${PL("Your node's operating frequency is calculated based on the region, modem preset, and this field. When 0, the region picks the slot, usually from the primary channel name.")}
              .value=${d.channel_num ?? 0}
              .min=${0}
              @change=${(e) => this._updateField("channel_num", e.detail.value)}
            ></mesh-number-input>
            <mesh-toggle
              .label=${PL("RX Boosted Gain")}
              .description=${PL("Enable RX boosted gain mode on SX126x-based radios.")}
              .checked=${d.sx126x_rx_boosted_gain === true}
              @change=${(e) => this._updateField("sx126x_rx_boosted_gain", e.detail.checked)}
            ></mesh-toggle>
            <mesh-number-input
              .label=${PL("Frequency Override")}
              .description=${PL("Overrides the operating frequency (0 = calculated from the region, preset and slot)")}
              .value=${d.override_frequency ?? 0}
              .min=${0}
              .step=${0.001}
              @change=${(e) => this._updateField("override_frequency", e.detail.value)}
            ></mesh-number-input>
            <mesh-number-input
              .label=${PL("Frequency offset (kHz)")}
              .description=${PL("Shifts the operating frequency by this many kHz, for example to correct a radio's crystal error. 0 means no offset.")}
              .value=${Math.round((d.frequency_offset ?? 0) * 1000 * 1000) / 1000}
              .min=${-1000}
              .max=${1000}
              .step=${0.001}
              @change=${(e) => this._updateField("frequency_offset", Math.max(-1000, Math.min(1000, e.detail.value)) / 1000)}
            ></mesh-number-input>
            <mesh-number-input
              .label=${PL("Transmit Power")}
              .description=${PL("Radio transmit power. Leave at zero to use the highest level legal for the region, which is what most radios should use.")}
              .value=${d.tx_power ?? 0}
              .min=${0}
              .max=${30}
              @change=${(e) => this._updateField("tx_power", e.detail.value)}
            ></mesh-number-input>
            <mesh-toggle .label=${PL("PA Fan Disabled")} .description=${PL("Turns off the amplifier fan (boards that have one)")}
              .checked=${d.pa_fan_disabled === true}
              @change=${(e) => this._updateField("pa_fan_disabled", e.detail.checked)}></mesh-toggle>
            </div>
          </div>
          <slot name="extra"></slot>
        </div>
        <mesh-save-bar
          .dirty=${this._dirty}
          .saving=${this._saving}
          @save=${this._save}
          @discard=${this._resetDraft}
        ></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-lora")) {
  customElements.define("mesh-settings-lora", MeshSettingsLora);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-channels>  —  Channel editor for all 8 channels
   ══════════════════════════════════════════════════════════ */

class MeshSettingsChannels extends LitElement {
  static get properties() {
    return {
      config: { type: Object },
      wsCommand: { type: Object },
      remote: { type: Boolean },
      firmware: { type: String },
    };
  }

  constructor() {
    super();
    this._expandedIndex = null;
    this._drafts = {};
    this._dirtyIndexes = new Set();
    this._pskVisible = new Set();
    this._saving = false;
  }

  static get styles() {
    return [
      settingsStyles,
      formStyles,
      channelStyles,
      badgeStyles,
      saveBarStyles,
      css`
        :host { display: block; }
        .channel-handle { flex: none; cursor: grab; touch-action: none; color: var(--secondary-text-color); }
        .channel-card.dragging { border-color: var(--primary-color); opacity: 0.8; }
        .add-channel {
          display: flex; align-items: center; gap: 8px; margin: 4px 0 12px auto; padding: 12px 20px;
          border: 0; border-radius: 22px; cursor: pointer; font: 600 14px inherit;
          background: var(--primary-color); color: var(--text-primary-color);
        }
        .channel-scrim {
          position: fixed; inset: 0; z-index: 20; display: grid; place-items: center; background: rgba(0, 0, 0, 0.6);
          padding: calc(64px + env(safe-area-inset-top, 0px)) 12px calc(72px + env(safe-area-inset-bottom, 0px));
        }
        .channel-dialog {
          width: min(520px, 100%); max-height: 100%; overflow-y: auto; box-sizing: border-box; padding: 16px;
          border-radius: 24px; background: var(--card-background-color); border: 1px solid var(--divider-color);
        }
        .dialog-title { display: flex; justify-content: space-between; align-items: center; font-size: 20px; font-weight: 600; margin-bottom: 12px; }
        .aead-backdrop { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(0, 0, 0, 0.6); }
        .aead-box { width: min(420px, 100%); max-height: 100%; overflow-y: auto; box-sizing: border-box; padding: 20px; border-radius: 24px; text-align: center; background: var(--card-background-color); border: 2px solid var(--error-color, #db4437); }
        .aead-box ha-icon { --mdc-icon-size: 96px; color: var(--error-color, #db4437); }
        .aead-box .dialog-actions { justify-content: center; }
        .aead-box .gen-btn { flex: 1; padding: 12px; }
        .aead-box .aead-on { border-color: var(--error-color, #db4437); color: var(--error-color, #db4437); }
        .dialog-title button { background: none; border: 0; color: inherit; cursor: pointer; }
        .dialog-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 16px; }
        .delete-channel { margin-right: auto; color: var(--error-color, #db4437); }
        .psk-row {
          display: flex; gap: 8px; align-items: flex-end;
        }
        .psk-row mesh-text-input { flex: 1; }
        .gen-btn {
          padding: 8px 14px;
          border: 1px solid var(--divider-color);
          border-radius: 8px;
          background: var(--secondary-background-color);
          color: var(--primary-text-color);
          cursor: pointer; font-size: 13px; white-space: nowrap;
        }
        .gen-btn:hover { border-color: var(--primary-color); }
        .position-block { margin-top: 8px; }
        .precision-slider { margin: 8px 0 4px; }
        .precision-title {
          display: flex;
          justify-content: space-between;
          font-size: 13px;
          margin-bottom: 4px;
        }
        .precision-value { color: var(--primary-color); font-weight: 600; }
        .precision-slider input[type="range"] { width: 100%; accent-color: var(--primary-color); }
        .precision-ends {
          display: flex;
          justify-content: space-between;
          font-size: 11px;
          color: var(--secondary-text-color);
        }
        .position-warning {
          margin-top: 8px;
          padding: 8px 12px;
          font-size: 12px;
          border-radius: 8px;
          color: #f57c00;
          background: rgba(245, 124, 0, 0.1);
          border: 1px solid rgba(245, 124, 0, 0.3);
        }
      `,
      controlStyles, cardStyles,
    ];
  }

  updated(changedProps) {
    if (changedProps.has("config") && this.config) {
      this._resetAllDrafts();
    }
  }

  _resetAllDrafts() {
    const channels = this.config?.channels || [];
    // Kanały z niezapisanymi zmianami zostają — wcześniej każde odświeżenie
    // konfiguracji (np. po zapisie innego kanału) kasowało wszystkie edycje.
    const previous = this._drafts || {};
    const dirty = this._dirtyIndexes || new Set();
    this._drafts = {};
    channels.forEach((ch, i) => {
      if (dirty.has(i) && previous[i]) {
        this._drafts[i] = previous[i];
        return;
      }
      this._drafts[i] = {
        role: ch.role || "DISABLED",
        name: ch.settings?.name || "",
        psk: ch.settings?.psk ? btoa(String.fromCharCode(...new Uint8Array(
          typeof ch.settings.psk === "string" ? Uint8Array.from(atob(ch.settings.psk), c => c.charCodeAt(0)) : []
        ))) : "",
        uplink_enabled: ch.settings?.uplink_enabled ?? false,
        downlink_enabled: ch.settings?.downlink_enabled ?? false,
        use_aead: ch.settings?.use_aead ?? false,
        position_precision: ch.settings?.module_settings?.position_precision ?? 0,
        is_muted: ch.settings?.module_settings?.is_muted ?? false,
        // ostatnia dokładność przybliżona — do niej wracamy po wyłączeniu "precyzyjnej lokalizacji"
        approx_precision: (() => {
          const bits = ch.settings?.module_settings?.position_precision ?? 0;
          return bits >= APPROX_PRECISION_BITS[0] && bits <= APPROX_PRECISION_BITS.at(-1) ? bits : DEFAULT_APPROX_BITS;
        })(),
      };
    });
    this._dirtyIndexes = new Set([...dirty].filter((i) => this._drafts[i] === previous[i]));
    this.requestUpdate();
  }

  /* Wzmocnione szyfrowanie (AEAD) działa od firmware 2.8.1; nieznanej wersji nie blokujemy. */
  get _aeadSupported() {
    const found = String(this.firmware || "").match(/(\d+)\.(\d+)\.(\d+)/);
    if (!found) return true;
    const [major, minor, patch] = found.slice(1).map(Number);
    return major > 2 || (major === 2 && (minor > 8 || (minor === 8 && patch >= 1)));
  }

  _setAead(index, event) {
    if (!event.detail.checked) {
      this._updateChannelField(index, "use_aead", false);
      return;
    }
    // włączenie dopiero po ostrzeżeniu — do tego czasu przełącznik zostaje wyłączony
    const toggle = event.target;
    toggle.checked = false;
    const input = toggle.shadowRoot?.querySelector("input");
    if (input) input.checked = false;
    this._aeadAsk = index;
    this.requestUpdate();
  }

  /* Własne okno zamiast systemowego: zawsze ma „Anuluj” i duży czerwony trójkąt. */
  _renderAeadWarning() {
    if (this._aeadAsk == null) return "";
    const close = () => { this._aeadAsk = null; this.requestUpdate(); };
    return html`<div class="aead-backdrop" @click=${(e) => { e.stopPropagation(); if (e.target === e.currentTarget) close(); }}>
      <div class="aead-box" role="alertdialog">
        <ha-icon icon="mdi:alert"></ha-icon>
        <h3>${PL("Read before you turn this on!")}</h3>
        <p>${PL("Everyone on this channel must turn it on at the same time. Otherwise nobody will see messages from the others. This is an experimental feature and requires firmware 2.8.1 or newer.")}</p>
        <div class="dialog-actions">
          <button class="gen-btn" @click=${close}>${PL("Cancel")}</button>
          <button class="gen-btn aead-on" @click=${() => { this._updateChannelField(this._aeadAsk, "use_aead", true); close(); }}>${PL("Turn on")}</button>
        </div>
      </div>
    </div>`;
  }

  _updateChannelField(index, field, value) {
    if (!this._drafts[index]) {
      // kanał, którego radio nie przysłało (np. lista krótsza niż 8) — pusty wyłączony
      this._drafts[index] = {
        role: "DISABLED", name: "", psk: "", uplink_enabled: false, downlink_enabled: false,
        position_precision: 0, is_muted: false, approx_precision: DEFAULT_APPROX_BITS,
      };
    }
    this._drafts[index] = { ...this._drafts[index], [field]: value };
    this._dirtyIndexes.add(index);
    this.requestUpdate();
  }

  /* Udostępnianie lokalizacji na kanale: 0 = wyłączone, 10-19 = przybliżona (suwak), 32 = dokładna. */
  _setSharing(index, on) {
    const draft = this._drafts[index];
    this._updateChannelField(index, "position_precision", on ? draft.approx_precision : 0);
  }

  _setPrecise(index, on) {
    const draft = this._drafts[index];
    this._updateChannelField(index, "position_precision", on ? PRECISE_BITS : draft.approx_precision);
  }

  _setApproxPrecision(index, bits) {
    this._drafts[index] = { ...this._drafts[index], approx_precision: bits };
    this._updateChannelField(index, "position_precision", bits);
  }

  /* Klucz jednobajtowy (domyślny AQ==) albo brak klucza znają wszyscy — lokalizacja poszłaby w eter jawnie. */
  _isKnownKey(psk) {
    try {
      return !psk || atob(psk).length <= 1;
    } catch (err) {
      return false;
    }
  }

  _renderPosition(index, draft) {
    const bits = Number(draft.position_precision) || 0;
    const sharing = bits > 0;
    const precise = bits === PRECISE_BITS;
    const approx = Number(draft.approx_precision) || DEFAULT_APPROX_BITS;
    return html`
      <div class="position-block">
        <mesh-toggle
          .label=${PL("Location sharing")}
          .description=${PL("Periodically send this node's position on this channel")}
          .checked=${sharing}
          @change=${(e) => this._setSharing(index, e.detail.checked)}
        ></mesh-toggle>
        ${sharing
          ? html`
              <mesh-toggle
                .label=${PL("Precise location")}
                .description=${PL("Send the exact position instead of an approximate one")}
                .checked=${precise}
                @change=${(e) => this._setPrecise(index, e.detail.checked)}
              ></mesh-toggle>
              ${precise
                ? ""
                : html`
                    <div class="precision-slider">
                      <div class="precision-title">
                        <span>${PL("Location accuracy")}</span>
                        <span class="precision-value">${precisionLabel(approx)}</span>
                      </div>
                      <input
                        type="range"
                        min=${APPROX_PRECISION_BITS[0]}
                        max=${APPROX_PRECISION_BITS.at(-1)}
                        step="1"
                        .value=${String(approx)}
                        @input=${(e) => this._setApproxPrecision(index, Number(e.target.value))}
                      />
                      <div class="precision-ends">
                        <span>${precisionLabel(APPROX_PRECISION_BITS[0])}</span>
                        <span>${precisionLabel(APPROX_PRECISION_BITS.at(-1))}</span>
                      </div>
                    </div>
                  `}
              ${this._isKnownKey(draft.psk)
                ? html`<div class="position-warning">${PL("This channel uses a known key, so anyone can read the location you send.")}</div>`
                : ""}
            `
          : ""}
      </div>
    `;
  }

  _generatePsk(index) {
    const arr = new Uint8Array(32);
    crypto.getRandomValues(arr);
    const b64 = btoa(String.fromCharCode(...arr));
    this._updateChannelField(index, "psk", b64);
  }

  async _saveChannel(index) {
    this._saving = true;
    this.requestUpdate();

    const draft = this._drafts[index];
    // Rola należy do samego kanału, a pozycja i wyciszenie do jego module_settings —
    // w złym miejscu radio je pomijało (kanał dodatkowy wracał wyłączony).
    const settings = {
      name: draft.name,
      uplink_enabled: draft.uplink_enabled,
      downlink_enabled: draft.downlink_enabled,
      use_aead: Boolean(draft.use_aead),
      module_settings: {
        position_precision: draft.position_precision,
        is_muted: draft.is_muted,
      },
    };
    if (draft.psk) {
      settings.psk = draft.psk;
    }

    const result = await this.wsCommand("meshtastic_ui/set_channel", {
      channel: { index, role: draft.role, settings },
    });

    this._saving = false;
    if (result?.success) {
      this._dirtyIndexes.delete(index);
      this.dispatchEvent(new CustomEvent("config-saved", { bubbles: true, composed: true }));
    }
    this.requestUpdate();
  }

  /* Numery włączonych kanałów w kolejności na radiu. */
  get _active() {
    return (this.config?.channels || [])
      .map((channel, i) => (channel.role && channel.role !== "DISABLED" ? i : -1))
      .filter((i) => i >= 0);
  }

  _addChannel() {
    const active = this._active;
    const free = Array.from({ length: 8 }, (_, i) => i).find((i) => !active.includes(i));
    if (free === undefined) return;
    this._updateChannelField(free, "role", active.length ? "SECONDARY" : "PRIMARY");
    this._generatePsk(free);
    this._expandedIndex = free;
  }

  _closeDialog() {
    this._expandedIndex = null;
    this._dirtyIndexes.clear();
    this._resetAllDrafts();
  }

  async _reorder(order) {
    this._saving = true;
    this.requestUpdate();
    const result = await this.wsCommand("meshtastic_ui/reorder_channels", { order });
    this._saving = false;
    if (result?.success) {
      this._expandedIndex = null;
      this._dirtyIndexes.clear();
      this.dispatchEvent(new CustomEvent("config-saved", { bubbles: true, composed: true }));
    }
    this.requestUpdate();
  }

  _deleteChannel(index) {
    if (!window.confirm(PL("Delete this channel? The channels below move up."))) return;
    this._reorder(this._active.filter((i) => i !== index));
  }

  _dragStart(event, index) {
    event.preventDefault();
    event.target.setPointerCapture(event.pointerId);
    this._drag = { index, order: this._active };
    this.requestUpdate();
  }

  _dragMove(event) {
    if (!this._drag) return;
    const cards = [...this.renderRoot.querySelectorAll(".channel-card.active")];
    const to = cards.findIndex((card) => event.clientY < card.getBoundingClientRect().bottom);
    const order = this._drag.order.filter((i) => i !== this._drag.index);
    order.splice(to < 0 ? order.length : to, 0, this._drag.index);
    if (order.join() === this._drag.order.join()) return;
    this._drag = { ...this._drag, order };
    this.requestUpdate();
  }

  _dragEnd() {
    const drag = this._drag;
    this._drag = null;
    this.requestUpdate();
    if (drag && drag.order.join() !== this._active.join()) this._reorder(drag.order);
  }

  render() {
    const channels = this.config?.channels || [];
    const maxChannels = Math.max(channels.length, 8);
    const active = this._drag ? this._drag.order : this._active;
    const order = [...active, ...Array.from({ length: maxChannels }, (_, i) => i).filter((i) => !active.includes(i))];

    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Channels")}</h3>
          <p>${PL("Configure up to 8 channels. Each channel can have its own name and encryption key.")}</p>
        </div>
        <div class="settings-panel-body">
          ${order.filter((i) => this._active.includes(i)).map((i) => this._renderChannel(i))}
          ${this._active.length < 8
            ? html`<button class="add-channel" @click=${this._addChannel}><ha-icon icon="mdi:plus"></ha-icon>${PL("Add channel")}</button>`
            : ""}
          ${this._expandedIndex !== null && !this._active.includes(this._expandedIndex) ? this._renderChannel(this._expandedIndex, true) : ""}
          <slot name="extra"></slot>
        </div>
      </div>
    `;
  }

  /* Kanał bez własnej nazwy nazywa się jak preset LoRa — tak jak w firmware i aplikacji. */
  _presetName(index) {
    const channel = (this.config?.channels || [])[index];
    return channel?.preset_name || (this.config?.channels || [])[0]?.preset_name || "";
  }

  _renderChannel(index, dialogOnly = false) {
    const draft = this._drafts[index] || { role: "DISABLED", name: "", psk: "", uplink_enabled: false, downlink_enabled: false };
    const isExpanded = this._expandedIndex === index;
    const isDirty = this._dirtyIndexes.has(index);
    const roleName = CHANNEL_ROLES.find((r) => r.value === draft.role)?.label || PL("Disabled");

    const active = this._active.includes(index);
    const movable = active && !this.remote && this._active.length > 1;

    return html`
      ${dialogOnly ? "" : html`<div class="channel-card active ${this._drag?.index === index ? "dragging" : ""}">
        <div class="channel-card-header"
          @click=${() => { this._expandedIndex = index; this.requestUpdate(); }}>
          ${movable ? html`<ha-icon class="channel-handle" icon="mdi:drag" title=${PL("Drag to reorder")}
            @click=${(e) => e.stopPropagation()}
            @pointerdown=${(e) => this._dragStart(e, index)}
            @pointermove=${this._dragMove}
            @pointerup=${this._dragEnd}
            @pointercancel=${this._dragEnd}></ha-icon>` : ""}
          <span class="channel-index">${index}</span>
          <span class="channel-card-title ${draft.role === "PRIMARY" ? "main" : ""}">
            ${draft.role !== "DISABLED" ? draft.name || this._presetName(index) || `${PL("Channel")} ${index}` : roleName}
            ${isDirty ? html` <span style="color: var(--primary-color);">*</span>` : ""}
          </span>
          ${draft.role === "DISABLED" ? "" : html`
            ${draft.uplink_enabled ? html`<ha-icon icon="mdi:cloud-upload-outline" title=${PL("Uplink Enabled")}></ha-icon>` : ""}
            ${draft.downlink_enabled ? html`<ha-icon icon="mdi:cloud-download-outline" title=${PL("Downlink Enabled")}></ha-icon>` : ""}
            <ha-icon class=${String(draft.psk || "").length > 4 ? "lock-own" : "lock-open"}
              icon=${String(draft.psk || "").length > 4 ? "mdi:lock" : "mdi:lock-open-alert"}></ha-icon>`}
          <ha-icon icon="mdi:chevron-right"></ha-icon>
        </div>
      </div>`}
        ${isExpanded ? html`
          <div class="channel-scrim" @click=${(e) => { if (e.target === e.currentTarget) this._closeDialog(); }}>
          <div class="channel-dialog">
            <div class="dialog-title">
              <span>${PL("Channel")} ${index}</span>
              <button title=${PL("Close")} @click=${this._closeDialog}><ha-icon icon="mdi:close"></ha-icon></button>
            </div>
            <div class="form-grid">
              <mesh-select
                .label=${PL("Role")}
                .value=${String(draft.role)}
                .options=${CHANNEL_ROLES}
                @change=${(e) => this._updateChannelField(index, "role", e.detail.value)}
              ></mesh-select>

              <mesh-text-input
                .label=${PL("Name")}
                .value=${draft.name}
                .maxlength=${11}
                placeholder=${this._presetName(index) ? `${this._presetName(index)} (${PL("from the LoRa preset")})` : PL("Channel name")}
                @change=${(e) => this._updateChannelField(index, "name", e.detail.value)}
              ></mesh-text-input>
            </div>

            <div style="margin-top: 16px;">
              <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 8px;">
                ${PL("Encryption Key (PSK)")}
              </div>
              <div class="psk-row">
                <mesh-text-input
                  type=${this._pskVisible.has(index) ? "text" : "password"}
                  .value=${draft.psk}
                  placeholder=${PL("Base64 encoded key")}
                  @change=${(e) => this._updateChannelField(index, "psk", e.detail.value)}
                ></mesh-text-input>
                <button class="gen-btn" @click=${() => {
                  if (this._pskVisible.has(index)) { this._pskVisible.delete(index); } else { this._pskVisible.add(index); }
                  this.requestUpdate();
                }}>${this._pskVisible.has(index) ? PL("Hide") : PL("Show")}</button>
                <button class="gen-btn" @click=${() => this._generatePsk(index)}>${PL("Generate")}</button>
              </div>
            </div>

            <div style="margin-top: 16px;">
              <mesh-toggle
                .label=${PL("Uplink Enabled")}
                .description=${PL("Forward packets from this channel to MQTT")}
                .checked=${draft.uplink_enabled}
                @change=${(e) => this._updateChannelField(index, "uplink_enabled", e.detail.checked)}
              ></mesh-toggle>
              <mesh-toggle
                .label=${PL("Downlink Enabled")}
                .description=${PL("Forward packets from MQTT to this channel")}
                .checked=${draft.downlink_enabled}
                @change=${(e) => this._updateChannelField(index, "downlink_enabled", e.detail.checked)}
              ></mesh-toggle>
              <mesh-toggle
                .label=${PL("Enhanced encryption")}
                .description=${PL("Requires firmware 2.8.1 or newer. Experimental.")}
                .checked=${Boolean(draft.use_aead)}
                .disabled=${!draft.use_aead && !this._aeadSupported}
                @change=${(e) => this._setAead(index, e)}
              ></mesh-toggle>
            </div>

            ${this._renderPosition(index, draft)}

            <div class="dialog-actions">
              ${active && index > 0 && !this.remote
                ? html`<button class="gen-btn delete-channel" ?disabled=${this._saving} @click=${() => this._deleteChannel(index)}>${PL("Delete channel")}</button>`
                : ""}
              <button class="gen-btn" @click=${this._closeDialog}>${PL("Discard")}</button>
              <button class="gen-btn" style="background: var(--primary-color); color: var(--text-primary-color); border-color: var(--primary-color);"
                ?disabled=${this._saving || !isDirty}
                @click=${async () => { await this._saveChannel(index); if (!this._dirtyIndexes.has(index)) { this._expandedIndex = null; this.requestUpdate(); } }}>
                ${this._saving ? PL("Saving...") : PL("Save Channel")}
              </button>
            </div>
          </div>
          ${this._renderAeadWarning()}
          </div>
        ` : ""}
    `;
  }
}
if (!customElements.get("mesh-settings-channels")) {
  customElements.define("mesh-settings-channels", MeshSettingsChannels);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-user>  —  Owner / user configuration
   ══════════════════════════════════════════════════════════ */

class MeshSettingsUser extends LitElement {
  static get properties() {
    return {
      hass: { attribute: false },
      config: { type: Object },
      wsCommand: { type: Object },
    };
  }

  constructor() {
    super();
    this._draft = {};
    this._dirty = false;
    this._saving = false;
  }

  static get styles() {
    return [
      settingsStyles,
      formStyles,
      saveBarStyles,
      css`
        :host { display: block; }
        .info-row { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; font-size: 14px; }
        .info-row span { color: var(--secondary-text-color); overflow-wrap: anywhere; }
      `,
      controlStyles, cardStyles,
    ];
  }

  updated(changedProps) {
    if (changedProps.has("config") && this.config && !this._dirty) {
      this._resetDraft();
    }
  }

  _resetDraft() {
    const owner = this.config?.owner || {};
    this._draft = {
      longName: owner.longName || "",
      shortName: owner.shortName || "",
      isLicensed: owner.isLicensed || false,
      isUnmessagable: owner.isUnmessagable || false,
      status: this.config?.module_config?.statusmessage?.node_status || "",
    };
    this._dirty = false;
    this.requestUpdate();
  }

  _updateField(field, value) {
    this._draft = { ...this._draft, [field]: value };
    this._dirty = true;
    this.requestUpdate();
  }

  async _save() {
    this._saving = true;
    this.requestUpdate();

    const result = await this.wsCommand("meshtastic_ui/set_owner", {
      long_name: this._draft.longName || undefined,
      short_name: this._draft.shortName || undefined,
      is_licensed: this._draft.isLicensed,
      is_unmessagable: this._draft.isUnmessagable,
    });

    const status = this.config?.module_config?.statusmessage;
    let statusOk = true;
    if (result?.success && status && this._draft.status !== (status.node_status || "")) {
      const saved = await this.wsCommand("meshtastic_ui/set_config", {
        section: "statusmessage",
        values: { ...status, node_status: this._draft.status },
      });
      statusOk = Boolean(saved?.success);
    }

    this._saving = false;
    if (result?.success && statusOk) {
      this._dirty = false;
      this.dispatchEvent(new CustomEvent("config-saved", { bubbles: true, composed: true }));
    }
    this.requestUpdate();
  }

  render() {
    const d = this._draft;

    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("User Configuration")}</h3>
          <p>${PL("Set the name and identity of your radio node on the mesh.")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("User Configuration")}</div>
            ${this.config?.owner?.id
              ? html`<div class="info-row"><b>${PL("Node ID")}</b><span>${this.config.owner.id}</span></div>`
              : ""}
            <div class="form-grid">
            <mesh-text-input
              .label=${PL("Long Name")}
              .description=${PL("Your radio's display name on the mesh (max 39 chars)")}
              .value=${d.longName || ""}
              .maxlength=${39}
              placeholder="My MT_SW Radio"
              @change=${(e) => this._updateField("longName", e.detail.value)}
            ></mesh-text-input>
            <mesh-text-input
              .label=${PL("Short Name")}
              .description=${PL("4-character abbreviation shown on compact displays")}
              .value=${d.shortName || ""}
              .maxlength=${4}
              placeholder="ABCD"
              @change=${(e) => this._updateField("shortName", e.detail.value)}
            ></mesh-text-input>
            ${this.config?.module_config?.statusmessage
              ? html`<mesh-text-input
                  .label=${PL("Status Message")}
                  .description=${PL("A public status message that is broadcast to the mesh on change and every 12 hours.")}
                  .value=${d.status || ""}
                  .maxlength=${40}
                  @change=${(e) => this._updateField("status", e.detail.value)}
                ></mesh-text-input>`
              : ""}
            </div>
            ${this.config?.owner?.hwModel
              ? html`<div class="info-row"><b>${PL("Hardware model")}</b><span>${this.config.owner.hwModel}</span></div>`
              : ""}
          </div>
          <div class="settings-section">
            <mesh-toggle
              .label=${PL("Unmessageable")}
              .description=${PL("Unmonitored or Infrastructure")}
              .checked=${d.isUnmessagable === true}
              @change=${(e) => this._updateField("isUnmessagable", e.detail.checked)}
            ></mesh-toggle>
            <mesh-mtsw-config kind="presence" .hass=${this.hass} .wsCommand=${this.wsCommand}></mesh-mtsw-config>
            <mesh-toggle
              .label=${PL("Licensed amateur radio (Ham)")}
              .description=${PL("Enabling this option disables encryption and is not compatible with the default mesh network.")}
              .checked=${d.isLicensed === true}
              @change=${(e) => this._updateField("isLicensed", e.detail.checked)}
            ></mesh-toggle>
          </div>
        </div>
        <mesh-save-bar
          .dirty=${this._dirty}
          .saving=${this._saving}
          @save=${this._save}
          @discard=${this._resetDraft}
        ></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-user")) {
  customElements.define("mesh-settings-user", MeshSettingsUser);
}

class MeshSettingsBackup extends LitElement {
  static get properties() {
    return {
      wsCommand: { type: Object },
      _feedback: { type: String, state: true },
      _feedbackError: { type: Boolean, state: true },
    };
  }

  constructor() {
    super();
    this._feedback = "";
    this._feedbackError = false;
  }

  static get styles() {
    return [
      settingsStyles,
      css`
        :host { display: block; }
        .row { display: flex; gap: 14px; align-items: center; width: 100%; padding: 12px; border: none; border-radius: 16px; background: none; color: var(--primary-text-color); font: inherit; text-align: left; cursor: pointer; }
        .row:hover { background: var(--secondary-background-color); }
        .row b { font-size: 15px; font-weight: 600; }
        .row ha-icon { --mdc-icon-size: 22px; flex: none; opacity: 0.85; }
        .hint { padding: 4px 12px 8px; font-size: 12px; color: var(--secondary-text-color); }
        .feedback { margin-top: 16px; padding: 10px 16px; border-radius: 8px; font-size: 14px; font-weight: 500; }
        .feedback.success { background: rgba(76,175,80,0.1); color: #4caf50; border: 1px solid rgba(76,175,80,0.3); }
        .feedback.error { background: rgba(244,67,54,0.1); color: #f44336; border: 1px solid rgba(244,67,54,0.3); }
      `,
      controlStyles, cardStyles,
    ];
  }

  _tx(pl, en) {
    return (document.querySelector("home-assistant")?.hass?.language || "pl").startsWith("pl") ? pl : en;
  }

  /* Kopia konfiguracji do pliku. Sekcji Bezpieczeństwo (klucze) nie zapisujemy ani nie wczytujemy. */
  async _saveBackup() {
    const config = await this.wsCommand("meshtastic_ui/get_config", {});
    this._feedbackError = !config?.local_config;
    if (this._feedbackError) {
      this._feedback = this._tx("Nie udało się pobrać konfiguracji.", "Could not read the configuration.");
      return;
    }
    const { security: _security, ...local } = config.local_config;
    const data = { format: "mtsw-config", version: 1, local_config: local, module_config: config.module_config };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `konfiguracja-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this._feedback = this._tx("Zapisano plik. Może zawierać hasła (Wi-Fi, MQTT) — nie udostępniaj go.", "File saved. It may contain passwords (Wi-Fi, MQTT) — do not share it.");
  }

  /* Zapisujemy tylko sekcje różne od bieżących; LoRa i sieć na końcu. */
  async _loadBackup(input) {
    const file = input.files && input.files[0];
    input.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.format !== "mtsw-config") throw new Error("format");
      const current = await this.wsCommand("meshtastic_ui/get_config", {});
      const late = ["network", "bluetooth", "lora"];
      const changes = [];
      for (const part of ["local_config", "module_config"]) {
        for (const [section, values] of Object.entries(data[part] || {})) {
          if (section === "security" || section === "version" || typeof values !== "object") continue;
          if (JSON.stringify(current?.[part]?.[section]) !== JSON.stringify(values)) changes.push({ section, values });
        }
      }
      changes.sort((a, b) => late.indexOf(a.section) - late.indexOf(b.section));
      const question = this._tx(
        `Zapisać do radia zmienione sekcje: ${changes.map((c) => c.section).join(", ")}? Radio może się uruchomić ponownie.`,
        `Write the changed sections to the radio: ${changes.map((c) => c.section).join(", ")}? The radio may restart.`
      );
      if (!changes.length) {
        this._feedbackError = false;
        this._feedback = this._tx("Plik nie różni się od ustawień radia.", "The file matches the radio settings.");
        return;
      }
      if (!window.confirm(question)) return;
      const failed = [];
      for (const change of changes) {
        const result = await this.wsCommand("meshtastic_ui/set_config", change);
        if (!result?.success) failed.push(change.section);
      }
      this._feedbackError = failed.length > 0;
      this._feedback = failed.length
        ? this._tx(`Nie zapisano sekcji: ${failed.join(", ")}.`, `Sections not saved: ${failed.join(", ")}.`)
        : this._tx("Konfiguracja zapisana.", "Configuration written.");
    } catch (err) {
      console.error("MT_SW: wczytywanie konfiguracji", err);
      this._feedbackError = true;
      this._feedback = this._tx("To nie jest plik konfiguracji MT_SW.", "This is not an MT_SW configuration file.");
    }
  }

  render() {
    return html`
      <button class="row" @click=${() => this.renderRoot.querySelector("#backup-file").click()}>
        <ha-icon icon="mdi:download"></ha-icon>
        <b>${this._tx("Import konfiguracji", "Import configuration")}</b>
      </button>
      <button class="row" @click=${() => this._saveBackup()}>
        <ha-icon icon="mdi:upload"></ha-icon>
        <b>${this._tx("Eksport konfiguracji", "Export configuration")}</b>
      </button>
      <input id="backup-file" type="file" accept=".json" hidden @change=${(e) => this._loadBackup(e.target)} />
      ${this._feedback ? html`<div class="feedback ${this._feedbackError ? "error" : "success"}">${this._feedback}</div>` : ""}
      <div class="hint">${this._tx("Kopia ustawień radia w pliku. Kluczy bezpieczeństwa w niej nie ma.", "A copy of the radio settings in a file. Security keys are not included.")}</div>
    `;
  }
}
if (!customElements.get("mesh-settings-backup")) {
  customElements.define("mesh-settings-backup", MeshSettingsBackup);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-actions>  —  Device management actions
   ══════════════════════════════════════════════════════════ */

class MeshSettingsActions extends LitElement {
  static get properties() {
    return {
      wsCommand: { type: Object },
      _confirmAction: { type: Object, state: true },
      _feedback: { type: String, state: true },
      _feedbackError: { type: Boolean, state: true },
    };
  }

  constructor() {
    super();
    this._confirmAction = null;
    this._feedback = "";
    this._feedbackError = false;
  }

  static get styles() {
    return [
      settingsStyles,
      deviceActionStyles,
      dialogStyles,
      css`
        :host { display: block; }
        .feedback {
          margin-top: 16px;
          padding: 10px 16px;
          border-radius: 8px;
          font-size: 14px;
          font-weight: 500;
        }
        .feedback.success {
          background: rgba(76,175,80,0.1);
          color: #4caf50;
          border: 1px solid rgba(76,175,80,0.3);
        }
        .feedback.error {
          background: rgba(244,67,54,0.1);
          color: #f44336;
          border: 1px solid rgba(244,67,54,0.3);
        }
      `,
      controlStyles, cardStyles,
    ];
  }

  _actions() {
    return [
      {
        id: "reboot",
        name: PL("Reboot"),
        desc: PL("Restart the radio device"),
        icon: "mdi:restart",
        danger: false,
      },
      {
        id: "reboot_ota",
        name: PL("Reboot to OTA"),
        desc: PL("Reboot into OTA update mode"),
        icon: "mdi:cellphone-arrow-down",
        danger: false,
      },
      {
        id: "shutdown",
        name: PL("Shutdown"),
        desc: PL("Power off the radio device"),
        icon: "mdi:power",
        danger: false,
      },
      {
        id: "factory_reset_config",
        name: PL("Factory Reset Config"),
        desc: PL("Reset all configuration to defaults"),
        icon: "mdi:cog-refresh",
        danger: true,
      },
      {
        id: "factory_reset_device",
        name: PL("Full Factory Reset"),
        desc: PL("Reset config and clear all data"),
        icon: "mdi:delete-forever",
        danger: true,
      },
      {
        id: "reset_nodedb",
        name: PL("Reset NodeDB"),
        desc: PL("Clear the mesh node database"),
        icon: "mdi:database-remove",
        danger: true,
      },
    ];
  }

  render() {
    const action = this._confirmAction;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Device Actions")}</h3>
          <p>${PL("Manage and control your LoRa radio. Destructive actions require confirmation.")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="device-actions-grid">
            ${this._actions().map((a) => html`
              <div
                class="device-action-card ${a.danger ? "danger" : ""}"
                @click=${() => { this._confirmAction = a; }}
              >
                <ha-icon icon="${a.icon}"></ha-icon>
                <span class="action-name">${a.name}</span>
                <span class="action-desc">${a.desc}</span>
              </div>
            `)}
          </div>
          ${this._feedback ? html`
            <div class="feedback ${this._feedbackError ? "error" : "success"}">
              ${this._feedback}
            </div>
          ` : ""}
        </div>
      </div>

      <mesh-confirm-dialog
        .open=${action != null}
        .title=${action?.name || ""}
        .message=${action
          ? `${PL("Are you sure you want to run this action?")}${action.danger ? ` ${PL("This action cannot be undone.")}` : ""}`
          : ""}
        .confirmLabel=${action?.name || PL("Confirm")}
        .danger=${action?.danger || false}
        @confirm=${this._executeAction}
        @cancel=${() => { this._confirmAction = null; }}
      ></mesh-confirm-dialog>
    `;
  }

  async _executeAction() {
    const action = this._confirmAction;
    if (!action) return;

    this._confirmAction = null;
    this._feedback = "";
    this._feedbackError = false;

    const result = await this.wsCommand("meshtastic_ui/device_action", {
      action: action.id,
    });

    if (result?.success) {
      this._feedback = `${action.name}: ${PL("command sent")}`;
    } else {
      this._feedbackError = true;
      this._feedback = `${action.name}: ${PL("command failed")}`;
    }

    setTimeout(() => {
      this._feedback = "";
    }, 5000);
  }
}
if (!customElements.get("mesh-settings-actions")) {
  customElements.define("mesh-settings-actions", MeshSettingsActions);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-storage> — Local data management (#37)
   ══════════════════════════════════════════════════════════ */

class MeshSettingsStorage extends LitElement {
  static get properties() {
    return {
      wsCommand: { type: Object },
      _stats: { type: Object, state: true },
      _confirmAction: { type: Object, state: true },
      _feedback: { type: String, state: true },
      _feedbackError: { type: Boolean, state: true },
    };
  }

  constructor() {
    super();
    this._stats = null;
    this._confirmAction = null;
    this._feedback = "";
    this._feedbackError = false;
  }

  connectedCallback() {
    super.connectedCallback();
    this._loadStats();
  }

  static get styles() {
    return [
      settingsStyles,
      deviceActionStyles,
      dialogStyles,
      css`
        :host { display: block; }
        .stats-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
          gap: 8px;
          margin-bottom: 16px;
        }
        .stat-card {
          background: var(--secondary-background-color);
          border-radius: 8px;
          padding: 10px 12px;
        }
        .stat-num {
          font-size: 22px;
          font-weight: 600;
          color: var(--primary-text-color);
          font-variant-numeric: tabular-nums;
        }
        .stat-label {
          font-size: 11px;
          color: var(--secondary-text-color);
          text-transform: uppercase;
          letter-spacing: 0.5px;
          margin-top: 2px;
        }
        .section-title {
          color: var(--primary-color);
          margin: 0 0 8px;
          font-size: 15px;
        }
        .feedback {
          margin-top: 16px;
          padding: 10px 16px;
          border-radius: 8px;
          font-size: 14px;
          font-weight: 500;
        }
        .feedback.success {
          background: rgba(76,175,80,0.1);
          color: #4caf50;
          border: 1px solid rgba(76,175,80,0.3);
        }
        .feedback.error {
          background: rgba(244,67,54,0.1);
          color: #f44336;
          border: 1px solid rgba(244,67,54,0.3);
        }
      `,
      controlStyles, cardStyles,
    ];
  }

  async _loadStats() {
    const res = await this.wsCommand("meshtastic_ui/storage_stats");
    if (res) {
      this._stats = res;
    }
  }

  async _saveRetention(patch) {
    const s = this._stats || {};
    const retention_days = Math.min(60, Math.max(1, Number(patch.retention_days ?? s.retention_days ?? 60) || 60));
    this._stats = { ...s, retention_days };
    this.requestUpdate();
    await this.wsCommand("meshtastic_ui/retention_set", { retention_days });
    this._loadStats();
  }

  async _saveOwnInterval(minutes) {
    this._stats = { ...(this._stats || {}), own_save_minutes: minutes };
    this.requestUpdate();
    await this.wsCommand("meshtastic_ui/own_interval_set", { minutes });
    this._loadStats();
  }

  /* Jak w aplikacji: okres trzymania historii (maks. 60 dni) */
  _renderRetention(s) {
    const days = [1, 3, 7, 14, 21, 30, 45, 60];
    const pick = (value, key) => html`
      <select @change=${(e) => this._saveRetention({ [key]: Number(e.target.value) })}>
        ${[...new Set([...days, value])].sort((a, b) => a - b).map(
          (d) => html`<option value=${d} ?selected=${d === value}>${d} ${d === 1 ? PL("day") : PL("days")}</option>`
        )}
      </select>`;
    return html`
      <div class="settings-section">
      <h4 class="section-title">${PL("Saving our radio's data")}</h4>
      <p class="hint">${PL("How often the panel saves and charts the statistics of the radio connected to Home Assistant. Saving less often makes charts easier to read; skipped readings cannot be recovered. Data of other nodes is saved as before.")}</p>
      <div class="field-row">
        <select @change=${(e) => this._saveOwnInterval(Number(e.target.value))}>
          ${[1, 5, 15, 30, 60].map(
            (m) => html`<option value=${m} ?selected=${m === (s.own_save_minutes ?? 15)}>${m === 1 ? PL("every minute (everything)") : PL("every {n} min").replace("{n}", m)}</option>`
          )}
        </select>
      </div>
      </div>
      <div class="settings-section">
      <h4 class="section-title">${PL("Packet and node history")}</h4>
      <p class="hint">${PL("How long the panel keeps saved node data (60 days at most). A longer period takes more disk space.")}</p>
      <div class="field-row">${pick(s.retention_days ?? 60, "retention_days")}</div>
      </div>
    `;
  }

  _actions() {
    return [
      {
        id: "clear_messages",
        name: PL("Clear Message History"),
        desc: PL("Delete all stored chat history (channels and DMs)"),
        icon: "mdi:message-off",
        danger: true,
        wsType: "meshtastic_ui/clear_messages",
      },
      {
        id: "clear_nodes",
        name: PL("Clear Node History"),
        desc: PL("Delete traceroute results, neighbor info, node history and remembered statistics"),
        icon: "mdi:database-remove",
        danger: true,
        wsType: "meshtastic_ui/clear_nodes",
      },
      {
        id: "clear_all",
        name: PL("Clear All Stored Data"),
        desc: PL("Wipe messages, traceroutes, node history and saved statistics"),
        icon: "mdi:delete-sweep",
        danger: true,
        wsType: "meshtastic_ui/clear_all",
      },
    ];
  }

  render() {
    const s = this._stats || {};
    const tiles = [
      ["messages", "Messages"],
      ["conversations", "Conversations"],
      ["nodes", "Nodes"],
      ["traceroutes", "Traceroutes"],
      ["history_points", "Node history samples"],
    ];
    const action = this._confirmAction;

    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Storage")}</h3>
          <p>${PL("Manage data this integration has stored locally in Home Assistant. Useful when switching to a new radio or starting fresh.")}</p>
        </div>
        <div class="settings-panel-body">
          ${this._renderRetention(s)}

          <div class="settings-section">
          <h4 class="section-title">${PL("Panel data")}</h4>
          <div class="stats-grid">
            ${tiles.map(([key, label]) => html`
              <div class="stat-card">
                <div class="stat-num">${s[key] ?? "—"}</div>
                <div class="stat-label">${PL(label)}</div>
              </div>
            `)}
          </div>
          <div class="device-actions-grid">
            ${this._actions().map((a) => html`
              <div
                class="device-action-card ${a.danger ? "danger" : ""}"
                @click=${() => { this._confirmAction = a; }}
              >
                <ha-icon icon="${a.icon}"></ha-icon>
                <span class="action-name">${a.name}</span>
                <span class="action-desc">${a.desc}</span>
              </div>
            `)}
          </div>
          </div>
          ${this._feedback ? html`
            <div class="feedback ${this._feedbackError ? "error" : "success"}">
              ${this._feedback}
            </div>
          ` : ""}
        </div>
      </div>

      <mesh-confirm-dialog
        .open=${action != null}
        .title=${action?.name || ""}
        .message=${action ? `${PL("Are you sure you want to run this action?")} ${PL("This action cannot be undone.")}` : ""}
        .confirmLabel=${action?.name || PL("Confirm")}
        .danger=${true}
        @confirm=${this._executeAction}
        @cancel=${() => { this._confirmAction = null; }}
      ></mesh-confirm-dialog>
    `;
  }

  async _executeAction() {
    const action = this._confirmAction;
    if (!action) return;
    this._confirmAction = null;
    this._feedback = "";
    this._feedbackError = false;

    const result = await this.wsCommand(action.wsType);
    if (result != null) {
      this._feedback = `${action.name}: ${PL("done")}`;
      await this._loadStats();
      // Tell the panel to refresh its in-memory caches.
      this.dispatchEvent(new CustomEvent("storage-cleared", {
        detail: { kind: action.id }, bubbles: true, composed: true,
      }));
    } else {
      this._feedbackError = true;
      this._feedback = `${action.name}: ${PL("failed")}`;
    }
    setTimeout(() => { this._feedback = ""; }, 5000);
  }
}
if (!customElements.get("mesh-settings-storage")) {
  customElements.define("mesh-settings-storage", MeshSettingsStorage);
}

/* ══════════════════════════════════════════════════════════
   Reusable base class for simple config-section panels
   ══════════════════════════════════════════════════════════ */

class ConfigSectionPanel extends LitElement {
  static get properties() {
    return {
      config: { type: Object },
      wsCommand: { type: Object },
    };
  }

  constructor() {
    super();
    this._draft = {};
    this._dirty = false;
    this._saving = false;
  }

  static get styles() {
    return [
      settingsStyles,
      formStyles,
      saveBarStyles,
      css` :host { display: block; } `,
      controlStyles, cardStyles,
    ];
  }

  /** Subclasses override — return the config section name (e.g. "device") */
  get _section() { return ""; }

  /** Subclasses override — return the nested path inside local_config (e.g. "device") */
  get _configPath() { return this._section; }

  updated(changedProps) {
    if (changedProps.has("config") && this.config && !this._dirty) {
      this._resetDraft();
    }
  }

  _resetDraft() {
    const src = this.config?.local_config?.[this._configPath] || {};
    this._draft = { ...src };
    this._dirty = false;
    this.requestUpdate();
  }

  _updateField(field, value) {
    this._draft = { ...this._draft, [field]: value };
    this._dirty = true;
    this.requestUpdate();
  }

  async _save() {
    this._saving = true;
    this.requestUpdate();

    const result = await this.wsCommand("meshtastic_ui/set_config", {
      section: this._section,
      values: this._draft,
    });

    this._saving = false;
    if (result?.success) {
      this._dirty = false;
      this.dispatchEvent(new CustomEvent("config-saved", { bubbles: true, composed: true }));
    }
    this.requestUpdate();
  }
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-device>  —  Device role, rebroadcast, GPIO, etc.
   ══════════════════════════════════════════════════════════ */

class MeshSettingsDevice extends ConfigSectionPanel {
  get _section() { return "device"; }

  static get properties() {
    return { ...super.properties, hass: { type: Object }, files: { type: Array } };
  }

  _tx(pl, en) {
    return (this.hass?.language || "pl").startsWith("pl") ? pl : en;
  }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Device Configuration")}</h3>
          <p>${PL("Configure the device role, rebroadcast mode, and hardware options.")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Options")}</div>
            <div class="form-grid">
            <mesh-select
              .label=${PL("Device Role")}
              .description=${PL("Determines how the device behaves on the mesh")}
              .value=${String(d.role || "CLIENT")}
              .options=${_deviceRoleOptions(d.role)}
              @change=${(e) => this._updateField("role", e.detail.value)}
            ></mesh-select>
            <mesh-select
              .label=${PL("Rebroadcast Mode")}
              .description=${PL("Controls which messages this node rebroadcasts")}
              .value=${String(d.rebroadcast_mode || "ALL")}
              .options=${REBROADCAST_MODES}
              @change=${(e) => this._updateField("rebroadcast_mode", e.detail.value)}
            ></mesh-select>
            <mesh-interval-select kind="node_info" .minSecs=${0}
              .label=${PL("Node Info Broadcast Interval")}
              .description=${PL("How often node information is sent. Defaults to 3 hours, minimum 1 hour.")}
              .value=${d.node_info_broadcast_secs ?? 0}
              @change=${(e) => this._updateField("node_info_broadcast_secs", e.detail.value)}
            ></mesh-interval-select>
            </div>
          </div>
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Hardware")}</div>
            <mesh-toggle
              .label=${PL("Double Tap as Button")}
              .description=${PL("Treat double tap on supported accelerometers as a user button press.")}
              .checked=${d.double_tap_as_button_press === true}
              @change=${(e) => this._updateField("double_tap_as_button_press", e.detail.checked)}
            ></mesh-toggle>
            <mesh-toggle
              .label=${PL("Disable LED Heartbeat")}
              .description=${PL("Controls the blinking LED on the device. For most devices this will control one of the up to 4 LEDs, the charger and GPS LEDs are not controllable.")}
              .checked=${d.led_heartbeat_disabled === true}
              @change=${(e) => this._updateField("led_heartbeat_disabled", e.detail.checked)}
            ></mesh-toggle>
          </div>
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Time Zone")}</div>
            <mesh-text-input
              .label=${PL("Time Zone")}
              .description=${PL("POSIX timezone definition string")}
              .value=${d.tzdef || ""}
              @change=${(e) => this._updateField("tzdef", e.detail.value)}
            ></mesh-text-input>
            <button class="gen-btn" @click=${() => {
              const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
              this._updateField("tzdef", posixTimeZone(this.hass?.config?.time_zone || zone));
            }}>${PL("Use Home Assistant time zone")}</button>
            ${d.tzdef ? html`<button class="gen-btn" @click=${() => this._updateField("tzdef", "")}>${PL("Clear time zone")}</button>` : ""}
          </div>
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("GPIO")}</div>
            <div class="form-grid">
            <mesh-number-input
              .label=${PL("Button GPIO")}
              .description=${PL("GPIO pin for the user button, can be remapped on boards with multiple buttons")}
              .value=${d.button_gpio ?? 0}
              .min=${0}
              .max=${48}
              @change=${(e) => this._updateField("button_gpio", e.detail.value)}
            ></mesh-number-input>
            <mesh-number-input
              .label=${PL("Buzzer GPIO")}
              .description=${PL("GPIO pin for the PWM buzzer")}
              .value=${d.buzzer_gpio ?? 0}
              .min=${0}
              .max=${48}
              @change=${(e) => this._updateField("buzzer_gpio", e.detail.value)}
            ></mesh-number-input>
            </div>
          </div>
          ${this.files?.length
            ? html`<div class="settings-section">
                <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${this._tx("Pamięć urządzenia i UI (tylko odczyt)", "Device storage and UI (read-only)")}</div>
                <div>${this._tx("Dostępne pliki", "Available files")} (${this.files.length}):</div>
                ${this.files.map((file) => html`<div style="font-size: 13px; overflow-wrap: anywhere;">- ${file.name} (${file.size} ${this._tx("bajtów", "bytes")})</div>`)}
              </div>`
            : ""}
        </div>
        <mesh-save-bar
          .dirty=${this._dirty}
          .saving=${this._saving}
          @save=${this._save}
          @discard=${this._resetDraft}
        ></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-device")) {
  customElements.define("mesh-settings-device", MeshSettingsDevice);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-position>  —  GPS mode, fixed position, broadcast intervals
   ══════════════════════════════════════════════════════════ */

class MeshSettingsPosition extends ConfigSectionPanel {
  get _section() { return "position"; }

  static get properties() {
    return { ...super.properties, hass: { type: Object } };
  }

  /** Lokalizacja domowa Home Assistanta (ustawienia HA) — tylko do wstawienia w formularz na życzenie. */
  _useHomeAssistantLocation() {
    const cfg = this.hass?.config;
    if (!cfg || typeof cfg.latitude !== "number" || typeof cfg.longitude !== "number") return;
    this._updateField("fixed_lat", Number(cfg.latitude.toFixed(7)));
    this._updateField("fixed_lng", Number(cfg.longitude.toFixed(7)));
    this._updateField("fixed_altitude", Math.round(Number(cfg.elevation) || 0));
  }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Position Configuration")}</h3>
          <p>${PL("Configure GPS, fixed position, and position broadcast settings.")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Position Packet")}</div>
            <mesh-interval-select kind="position_broadcast" .minSecs=${21600}
              .label=${PL("Broadcast Interval")}
              .description=${PL("The longest a node will go without broadcasting a position.")}
              .value=${d.position_broadcast_secs ?? 0}
              @change=${(e) => this._updateField("position_broadcast_secs", e.detail.value)}
            ></mesh-interval-select>
            <mesh-toggle
              .label=${PL("Smart Position")}
              .description=${PL("Only broadcast position when movement is detected")}
              .checked=${d.position_broadcast_smart_enabled === true}
              @change=${(e) => this._updateField("position_broadcast_smart_enabled", e.detail.checked)}
            ></mesh-toggle>
            <mesh-interval-select kind="smart_minimum" .minSecs=${0}
              .label=${PL("Minimum Interval")}
              .description=${PL("The shortest interval between position updates once the minimum distance has been met.")}
              .value=${d.broadcast_smart_minimum_interval_secs ?? 0}
              @change=${(e) => this._updateField("broadcast_smart_minimum_interval_secs", e.detail.value)}
            ></mesh-interval-select>
            <mesh-number-input
              .label=${PL("Minimum Distance")}
              .description=${PL("The minimum change in distance before a smart position broadcast is considered.")}
              .value=${d.broadcast_smart_minimum_distance ?? 0}
              .min=${0}
              @change=${(e) => this._updateField("broadcast_smart_minimum_distance", e.detail.value)}
            ></mesh-number-input>
          </div>
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Device GPS")}</div>
            <mesh-toggle
              .label=${PL("Fixed Position")}
              .description=${PL("The last known latitude, longitude and altitude are broadcast over the mesh on the position interval, rather than a live GPS fix.")}
              .checked=${d.fixed_position === true}
              @change=${(e) => this._updateField("fixed_position", e.detail.checked)}
            ></mesh-toggle>
            ${d.fixed_position ? html`
              <div class="form-grid" style="margin-top: 12px;">
                <mesh-number-input
                  .label=${PL("Latitude")}
                  .value=${d.fixed_lat ?? 0}
                  .step=${0.000001}
                  @change=${(e) => this._updateField("fixed_lat", e.detail.value)}
                ></mesh-number-input>
                <mesh-number-input
                  .label=${PL("Longitude")}
                  .value=${d.fixed_lng ?? 0}
                  .step=${0.000001}
                  @change=${(e) => this._updateField("fixed_lng", e.detail.value)}
                ></mesh-number-input>
                <mesh-number-input
                  .label=${PL("Altitude")}
                  .value=${d.fixed_altitude ?? 0}
                  @change=${(e) => this._updateField("fixed_altitude", e.detail.value)}
                ></mesh-number-input>
              </div>
              ${!d.fixed_lat && !d.fixed_lng ? html`
                <p style="margin: 12px 0 0; font-size: 12px; color: var(--secondary-text-color);">
                  ${PL("The radio did not report the coordinates of its fixed position. Enter them or use the Home Assistant location.")}
                </p>` : ""}
              ${this.hass?.config ? html`
                <button
                  style="margin-top: 12px; padding: 8px 14px; border-radius: 8px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); cursor: pointer;"
                  @click=${() => this._useHomeAssistantLocation()}
                >${PL("Use Home Assistant location")}</button>` : ""}
            ` : ""}
            <mesh-select
              .label=${PL("GPS Mode")}
              .description=${PL("How the device obtains its position")}
              .value=${String(d.gps_mode || "ENABLED")}
              .options=${GPS_MODES}
              @change=${(e) => this._updateField("gps_mode", e.detail.value)}
            ></mesh-select>
            <mesh-interval-select kind="gps_update" .minSecs=${0}
              .label=${PL("Update Interval")}
              .description=${PL("How often to try to get a GPS position.")}
              .value=${d.gps_update_interval ?? 0}
              @change=${(e) => this._updateField("gps_update_interval", e.detail.value)}
            ></mesh-interval-select>
          </div>
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Position flags")}</div>
            ${[[1, PL("Altitude")], [2, PL("Altitude above sea level")], [4, PL("Geoidal separation")], [8, PL("DOP (precision)")], [16, PL("Separate HDOP and VDOP")], [32, PL("Satellites in view")], [64, PL("Sequence number")], [128, PL("Timestamp")], [256, PL("Heading")], [512, PL("Speed")]].map(([bit, label]) => html`<mesh-toggle .label=${label}
              .checked=${(Number(d.position_flags || 0) & bit) !== 0}
              @change=${(e) => this._updateField("position_flags",
                e.detail.checked ? Number(this._draft.position_flags || 0) | bit : Number(this._draft.position_flags || 0) & ~bit)}></mesh-toggle>`)}
          </div>
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Advanced Device GPS")}</div>
            <div class="form-grid">
            <mesh-number-input
              .label=${PL("GPS Receive GPIO")}
              .description=${PL("GPIO pin for GPS RX")}
              .value=${d.rx_gpio ?? 0}
              .min=${0}
              .max=${48}
              @change=${(e) => this._updateField("rx_gpio", e.detail.value)}
            ></mesh-number-input>
            <mesh-number-input
              .label=${PL("GPS Transmit GPIO")}
              .description=${PL("GPIO pin for GPS TX")}
              .value=${d.tx_gpio ?? 0}
              .min=${0}
              .max=${48}
              @change=${(e) => this._updateField("tx_gpio", e.detail.value)}
            ></mesh-number-input>
            <mesh-number-input .label=${PL("GPS Enable GPIO")}
              .description=${PL("GPIO pin for GPS enable")} .value=${d.gps_en_gpio ?? 0} .min=${0} .max=${62}
              @change=${(e) => this._updateField("gps_en_gpio", e.detail.value)}></mesh-number-input>
            </div>
          </div>
        </div>
        <mesh-save-bar
          .dirty=${this._dirty}
          .saving=${this._saving}
          @save=${this._save}
          @discard=${this._resetDraft}
        ></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-position")) {
  customElements.define("mesh-settings-position", MeshSettingsPosition);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-power>  —  Power saving, sleep, ADC
   ══════════════════════════════════════════════════════════ */

class MeshSettingsPower extends ConfigSectionPanel {
  get _section() { return "power"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Power Configuration")}</h3>
          <p>${PL("Configure power saving, sleep behavior, and battery management.")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Power Config")}</div>
            <div class="form-grid">
            <mesh-toggle
              .label=${PL("Power Saving")}
              .description=${PL("Will sleep everything as much as possible, for the Tracker and Sensor roles this also includes the LoRa radio. Don't use this setting if you want to use your device with the phone apps or are using a device without a user button.")}
              .checked=${d.is_power_saving === true}
              @change=${(e) => this._updateField("is_power_saving", e.detail.checked)}
            ></mesh-toggle>
            <mesh-interval-select kind="all" .minSecs=${0}
              .label=${PL("Shutdown on Power Loss")}
              .description=${PL("How long after external power is removed before the device powers off. Zero to disable; values under 30 seconds are raised to 30.")}
              .value=${d.on_battery_shutdown_after_secs ?? 0}
              @change=${(e) => this._updateField("on_battery_shutdown_after_secs", e.detail.value)}
            ></mesh-interval-select>
            <mesh-number-input
              .label=${PL("ADC Override")}
              .description=${PL("Override voltage divider ratio for battery reading (0 = auto)")}
              .value=${d.adc_multiplier_override ?? 0}
              .min=${0}
              .step=${0.01}
              @change=${(e) => this._updateField("adc_multiplier_override", e.detail.value)}
            ></mesh-number-input>
            <mesh-interval-select kind="nag_timeout" .minSecs=${0}
              .label=${PL("Wait for Bluetooth Duration")}
              .description=${PL("Seconds to wait for Bluetooth before sleeping")}
              .value=${d.wait_bluetooth_secs ?? 0}
              @change=${(e) => this._updateField("wait_bluetooth_secs", e.detail.value)}
            ></mesh-interval-select>
            <mesh-interval-select kind="all" .minSecs=${0} .label=${PL("Super Deep Sleep Duration")}
              .description=${PL("How long the radio stays in super deep sleep before waking, unless the button is pressed. Zero leaves the firmware default of one year.")}
            .value=${d.sds_secs ?? 0}
            @change=${(e) => this._updateField("sds_secs", e.detail.value)}></mesh-interval-select>
            <mesh-interval-select kind="nag_timeout" .minSecs=${0}
              .label=${PL("Minimum Wake Time")}
              .description=${PL("How long the radio stays awake after handling a packet received during light sleep. Zero leaves the firmware default of ten seconds.")}
              .value=${d.min_wake_secs ?? 0}
              @change=${(e) => this._updateField("min_wake_secs", e.detail.value)}
            ></mesh-interval-select>
            <mesh-interval-select kind="all" .minSecs=${0}
              .label=${PL("Light Sleep Interval (secs)")}
              .description=${PL("Light sleep interval for power saving")}
              .value=${d.ls_secs ?? 0}
              @change=${(e) => this._updateField("ls_secs", e.detail.value)}
            ></mesh-interval-select>
            <mesh-number-input .label=${PL("Battery INA_2XX I2C Address")}
              .description=${PL("I2C address of the INA_2XX sensor used to read battery voltage.")} .value=${d.device_battery_ina_address ?? 0} .min=${0} .max=${127}
            @change=${(e) => this._updateField("device_battery_ina_address", e.detail.value)}></mesh-number-input>
            </div>
          </div>
        </div>
        <mesh-save-bar
          .dirty=${this._dirty}
          .saving=${this._saving}
          @save=${this._save}
          @discard=${this._resetDraft}
        ></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-power")) {
  customElements.define("mesh-settings-power", MeshSettingsPower);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-network>  —  WiFi, Ethernet, NTP, Syslog
   ══════════════════════════════════════════════════════════ */

class MeshSettingsNetwork extends ConfigSectionPanel {
  get _section() { return "network"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Network Configuration")}</h3>
          <p>${PL("Configure WiFi, UDP broadcast, NTP server, and syslog settings.")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("WiFi Settings")}</div>
            <mesh-toggle
              .label=${PL("WiFi Enabled")}
              .description=${PL("Enabling WiFi will disable the Bluetooth connection to the app.")}
              .checked=${d.wifi_enabled === true}
              @change=${(e) => this._updateField("wifi_enabled", e.detail.checked)}
            ></mesh-toggle>
            ${d.wifi_enabled ? html`
              <div class="form-grid" style="margin-top: 12px;">
                <mesh-text-input
                  .label=${PL("SSID")}
              .description=${PL("WiFi network name to connect to")}
                  .value=${d.wifi_ssid || ""}
                  placeholder=${PL("Network name")}
                  @change=${(e) => this._updateField("wifi_ssid", e.detail.value)}
                ></mesh-text-input>
                <mesh-text-input
                  .label=${PL("Password")}
              .description=${PL("WiFi password for authentication")}
                  type="password"
                  .value=${d.wifi_psk || ""}
                  placeholder=${PL("Password")}
                  @change=${(e) => this._updateField("wifi_psk", e.detail.value)}
                ></mesh-text-input>
              </div>
            ` : ""}
          </div>
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Ethernet Settings")}</div>
            <mesh-toggle .label=${PL("Ethernet Enabled")} .description=${PL("On ESP32 boards, enabling Ethernet will disable the Bluetooth connection to the app.")}
              .checked=${d.eth_enabled === true}
              @change=${(e) => this._updateField("eth_enabled", e.detail.checked)}></mesh-toggle>
          </div>
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Advanced")}</div>
            <div class="form-grid">
            <mesh-text-input
                .label=${PL("NTP Server")}
                .description=${PL("NTP server address. Defaults to meshtastic.pool.ntp.org")}
                .value=${d.ntp_server || ""}
                placeholder="0.pool.ntp.org"
                @change=${(e) => this._updateField("ntp_server", e.detail.value)}
              ></mesh-text-input>
            <mesh-text-input
                .label=${PL("Rsyslog Server")}
                .description=${PL("Remote syslog server (host:port)")}
                .value=${d.rsyslog_server || ""}
                placeholder="192.168.1.100:514"
                @change=${(e) => this._updateField("rsyslog_server", e.detail.value)}
              ></mesh-text-input>
            <mesh-toggle
              .label=${PL("UDP broadcasting")}
              .description=${PL("Enable broadcasting packets via UDP over the local network.")}
              .checked=${(Number(d.enabled_protocols) & UDP_BROADCAST) !== 0}
              @change=${(e) => this._updateField(
                "enabled_protocols",
                e.detail.checked ? (Number(d.enabled_protocols) | UDP_BROADCAST) : (Number(d.enabled_protocols) & ~UDP_BROADCAST)
              )}
            ></mesh-toggle>
            <mesh-text-input
                .label=${PL("IPv4 Address")}
                .description=${PL("Static IPv4 address (leave empty for DHCP)")}
                .value=${d.ipv4_config?.ip ? this._intToIp(d.ipv4_config.ip) : ""}
                placeholder="0.0.0.0"
                @change=${(e) => this._updateField("ipv4_config", { ...d.ipv4_config, ip: this._ipToInt(e.detail.value) })}
              ></mesh-text-input>
            <mesh-text-input
                .label=${PL("Gateway")}
                .value=${d.ipv4_config?.gateway ? this._intToIp(d.ipv4_config.gateway) : ""}
                placeholder="0.0.0.0"
                @change=${(e) => this._updateField("ipv4_config", { ...d.ipv4_config, gateway: this._ipToInt(e.detail.value) })}
              ></mesh-text-input>
            <mesh-text-input
                .label=${PL("Subnet Mask")}
                .value=${d.ipv4_config?.subnet ? this._intToIp(d.ipv4_config.subnet) : ""}
                placeholder="255.255.255.0"
                @change=${(e) => this._updateField("ipv4_config", { ...d.ipv4_config, subnet: this._ipToInt(e.detail.value) })}
              ></mesh-text-input>
            <mesh-text-input
                .label=${PL("DNS Server")}
                .value=${d.ipv4_config?.dns ? this._intToIp(d.ipv4_config.dns) : ""}
                placeholder="0.0.0.0"
                @change=${(e) => this._updateField("ipv4_config", { ...d.ipv4_config, dns: this._ipToInt(e.detail.value) })}
              ></mesh-text-input>
            </div>
          </div>
        </div>
        <mesh-save-bar
          .dirty=${this._dirty}
          .saving=${this._saving}
          @save=${this._save}
          @discard=${this._resetDraft}
        ></mesh-save-bar>
      </div>
    `;
  }

  _intToIp(n) {
    if (!n) return "";
    return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff].join(".");
  }

  _ipToInt(ip) {
    if (!ip) return 0;
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4) return 0;
    return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  }
}
if (!customElements.get("mesh-settings-network")) {
  customElements.define("mesh-settings-network", MeshSettingsNetwork);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-display>  —  Screen, units, OLED, flip
   ══════════════════════════════════════════════════════════ */

class MeshSettingsDisplay extends ConfigSectionPanel {
  get _section() { return "display"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Display Configuration")}</h3>
          <p>${PL("Configure screen timeout, units, OLED type, and display options.")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Display Settings")}</div>
            <mesh-toggle .label=${PL("12 Hour Clock")}
              .description=${PL("Sets the screen clock format to 12-hour.")}
              .checked=${d.use_12h_clock === true}
              @change=${(e) => this._updateField("use_12h_clock", e.detail.checked)}></mesh-toggle>
            <mesh-toggle .label=${PL("Long Node Names")}
              .description=${PL("Show full node names on the device screen instead of short names.")}
              .checked=${d.use_long_node_name === true}
              @change=${(e) => this._updateField("use_long_node_name", e.detail.checked)}></mesh-toggle>
            <mesh-toggle .label=${PL("Message Bubbles")}
              .description=${PL("Draw messages on the device screen as bubbles.")}
              .checked=${d.enable_message_bubbles === true}
              @change=${(e) => this._updateField("enable_message_bubbles", e.detail.checked)}></mesh-toggle>
            <mesh-toggle .label=${PL("Bold Heading")}
              .description=${PL("Bold the heading text on the screen.")}
              .checked=${d.heading_bold === true}
              @change=${(e) => this._updateField("heading_bold", e.detail.checked)}></mesh-toggle>
            <mesh-select
              .label=${PL("Display Units")}
              .description=${PL("Units shown on the device screen.")}
              .value=${String(d.units || "METRIC")}
              .options=${DISPLAY_UNITS}
              @change=${(e) => this._updateField("units", e.detail.value)}
            ></mesh-select>
          </div>
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Advanced")}</div>
            <mesh-interval-select kind="screen_on" .minSecs=${0}
              .label=${PL("Screen on for")}
              .description=${PL("How long the screen remains on after the user button is pressed or messages are received.")}
              .value=${d.screen_on_secs ?? 0}
              @change=${(e) => this._updateField("screen_on_secs", e.detail.value)}
            ></mesh-interval-select>
            <mesh-interval-select kind="screen_carousel" .minSecs=${0}
              .label=${PL("Carousel Interval")}
              .description=${PL("Automatically moves to the next screen page, like a carousel, on this interval.")}
              .value=${d.auto_screen_carousel_secs ?? 0}
              @change=${(e) => this._updateField("auto_screen_carousel_secs", e.detail.value)}
            ></mesh-interval-select>
            <mesh-toggle
              .label=${PL("Wake Screen on tap or motion")}
              .description=${PL("Requires that there be an accelerometer on your device.")}
              .checked=${d.wake_on_tap_or_motion === true}
              @change=${(e) => this._updateField("wake_on_tap_or_motion", e.detail.checked)}
            ></mesh-toggle>
            <mesh-toggle
              .label=${PL("Flip Screen")}
              .description=${PL("Flip screen vertically")}
              .checked=${d.flip_screen === true}
              @change=${(e) => this._updateField("flip_screen", e.detail.checked)}
            ></mesh-toggle>
            <mesh-select
              .label=${PL("Display Mode")}
              .description=${PL("Override default screen layout.")}
              .value=${String(d.displaymode || "DEFAULT")}
              .options=${DISPLAY_MODES}
              @change=${(e) => this._updateField("displaymode", e.detail.value)}
            ></mesh-select>
            <mesh-select
              .label=${PL("OLED Type")}
              .description=${PL("Override automatic OLED screen detection.")}
              .value=${String(d.oled || "OLED_AUTO")}
              .options=${OLED_TYPES}
              @change=${(e) => this._updateField("oled", e.detail.value)}
            ></mesh-select>
            <mesh-select .label=${PL("Compass Orientation")}
              .description=${PL("Indicates how to rotate or invert the compass output for accurate display.")} .value=${d.compass_orientation || "DEGREES_0"}
              .options=${["0", "90", "180", "270", "0_INVERTED", "90_INVERTED", "180_INVERTED", "270_INVERTED"].map((v) => ({ value: `DEGREES_${v}`, label: `${v.replace("_INVERTED", "")}°${v.includes("INV") ? ` ${PL("inverted")}` : ""}` }))}
              @change=${(e) => this._updateField("compass_orientation", e.detail.value)}></mesh-select>
          </div>
        </div>
        <mesh-save-bar
          .dirty=${this._dirty}
          .saving=${this._saving}
          @save=${this._save}
          @discard=${this._resetDraft}
        ></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-display")) {
  customElements.define("mesh-settings-display", MeshSettingsDisplay);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-bluetooth>  —  Enable, pairing, PIN
   ══════════════════════════════════════════════════════════ */

class MeshSettingsBluetooth extends ConfigSectionPanel {
  get _section() { return "bluetooth"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Bluetooth Configuration")}</h3>
          <p>${PL("Configure Bluetooth connectivity, pairing mode, and PIN.")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="settings-section">
            <mesh-toggle
              .label=${PL("Bluetooth Enabled")}
              .description=${PL("Enable Bluetooth on the device")}
              .checked=${d.enabled !== false}
              @change=${(e) => this._updateField("enabled", e.detail.checked)}
            ></mesh-toggle>
          </div>

          ${d.enabled !== false ? html`
            <div class="settings-section">
              <div class="form-grid">
                <mesh-select
                  .label=${PL("Pairing Mode")}
                  .description=${PL("Bluetooth pairing strategy")}
                  .value=${String(d.mode || "RANDOM_PIN")}
                  .options=${BT_PAIRING_MODES}
                  @change=${(e) => this._updateField("mode", e.detail.value)}
                ></mesh-select>

                ${String(d.mode) === "FIXED_PIN" ? html`
                  <mesh-number-input
                    .label=${PL("Fixed Pin")}
                    .description=${PL("Six digits, 100000 to 999999")}
                    .value=${d.fixed_pin ?? 123456}
                    .min=${100000}
                    .max=${999999}
                    @change=${(e) => this._updateField("fixed_pin", e.detail.value)}
                  ></mesh-number-input>
                ` : ""}
              </div>
            </div>
          ` : ""}
        </div>
        <mesh-save-bar
          .dirty=${this._dirty}
          .saving=${this._saving}
          @save=${this._save}
          @discard=${this._resetDraft}
        ></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-bluetooth")) {
  customElements.define("mesh-settings-bluetooth", MeshSettingsBluetooth);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-security>  —  PKI keys (display), admin channel, debug
   ══════════════════════════════════════════════════════════ */

class MeshSettingsSecurity extends ConfigSectionPanel {
  get _section() { return "security"; }

  async _save() {
    // Exclude read-only PKI key fields — sending bytes back causes writeConfig to fail
    const { public_key, private_key, admin_key, ...values } = this._draft;
    this._saving = true;
    this.requestUpdate();
    const result = await this.wsCommand("meshtastic_ui/set_config", {
      section: this._section,
      values,
    });
    this._saving = false;
    if (result?.success) {
      this._dirty = false;
      this.dispatchEvent(new CustomEvent("config-saved", { bubbles: true, composed: true }));
    }
    this.requestUpdate();
  }

  static get styles() {
    return [
      settingsStyles,
      formStyles,
      saveBarStyles,
      css`
        :host { display: block; }
        .key-display {
          font-family: monospace;
          font-size: 12px;
          word-break: break-all;
          background: var(--primary-background-color);
          padding: 14px 16px;
          border-radius: 18px;
          border: 1px solid var(--divider-color);
          color: var(--secondary-text-color);
        }
        .key-label {
          font-size: 14px;
          font-weight: 600;
          margin-bottom: 6px;
        }
        .key-section { margin-bottom: 16px; }
        .key-reveal {
          margin-inline-start: 8px;
          font-size: 11px;
          text-transform: none;
          font-weight: 500;
          color: var(--primary-color);
          background: none;
          border: none;
          cursor: pointer;
          padding: 0;
        }
      `,
      controlStyles, cardStyles,
    ];
  }

  render() {
    const d = this._draft;

    // Try to display public key from config
    const pubKey = d.public_key || this.config?.owner?.publicKey || "";
    const privKey = d.private_key || "";
    const adminKeys = Array.isArray(d.admin_key) ? d.admin_key.filter(Boolean) : [];

    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Security Configuration")}</h3>
          <p>${PL("View PKI keys, configure admin channel, and debug logging settings.")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Direct Message Key")}</div>
            <div class="key-section">
              <div class="key-label">${PL("Public Key")}</div>
              <div class="key-display">${pubKey || PL("Not available")}</div>
            </div>
            <div class="key-section">
              <div class="key-label">
                ${PL("Private Key")}
                ${privKey
                  ? html`<button class="key-reveal" @click=${() => { this._showPrivateKey = !this._showPrivateKey; this.requestUpdate(); }}>
                      ${this._showPrivateKey ? PL("Hide") : PL("Show")}
                    </button>`
                  : ""}
              </div>
              <div class="key-display">
                ${privKey ? (this._showPrivateKey ? privKey : "•".repeat(44)) : PL("Not available")}
              </div>
            </div>
            <mesh-security-keys
              .wsCommand=${(type, data) => this.wsCommand(type, data)}
              .publicKey=${pubKey}
              .privateKey=${privKey}
              .adminKeys=${adminKeys}
            ></mesh-security-keys>
          </div>
          ${this.entryId
            ? html`<div class="settings-section">
                <mesh-node-color .hass=${this.hass} .entryId=${this.entryId}></mesh-node-color>
              </div>`
            : ""}
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Logs")}</div>
            <mesh-toggle
              .label=${PL("Serial Console")}
              .description=${PL("Serial Console over the Stream API.")}
              .checked=${d.serial_enabled === false}
              @change=${(e) => this._updateField("serial_enabled", !e.detail.checked)}
            ></mesh-toggle>
            <mesh-toggle
              .label=${PL("Debug Logs")}
              .description=${PL("Output live debug logging over serial, view and export position-redacted device logs over Bluetooth.")}
              .checked=${d.debug_log_api_enabled === true}
              @change=${(e) => this._updateField("debug_log_api_enabled", e.detail.checked)}
            ></mesh-toggle>
          </div>
          <div class="settings-section">
            <div style="font-size: 16px; font-weight: 600; color: var(--primary-color); margin-bottom: 12px;">${PL("Administration")}</div>
            <mesh-toggle
              .label=${PL("Managed Device")}
              .description=${PL("Settings are changed by a mesh administrator using an admin key, not from the local app. Needs at least one admin key.")}
              .checked=${d.is_managed === true}
              @change=${(e) => this._updateField("is_managed", e.detail.checked)}
            ></mesh-toggle>
            <mesh-toggle
              .label=${PL("Admin Channel Enabled")}
              .description=${PL("Allow configuration via a dedicated admin channel")}
              .checked=${d.admin_channel_enabled === true}
              @change=${(e) => this._updateField("admin_channel_enabled", e.detail.checked)}
            ></mesh-toggle>
            <mesh-select
                .label=${PL("Packet Signature Policy")}
                .description=${PL("How strictly this node verifies signed packets (firmware 2.8+)")}
                .value=${String(d.packet_signature_policy || "PACKET_SIGNATURE_POLICY_COMPATIBLE")}
                .options=${PACKET_SIGNATURE_POLICIES}
                @change=${(e) => this._updateField("packet_signature_policy", e.detail.value)}
              ></mesh-select>
          </div>
        </div>
        <mesh-save-bar
          .dirty=${this._dirty}
          .saving=${this._saving}
          @save=${this._save}
          @discard=${this._resetDraft}
        ></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-security")) {
  customElements.define("mesh-settings-security", MeshSettingsSecurity);
}

/* ── Screen (Device UI) — firmware 2.8 ── */
class MeshSettingsScreen extends ConfigSectionPanel {
  get _section() { return "device_ui"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Screen")}</h3>
          <p>${PL("On-device UI: theme, brightness, lock and language (firmware 2.8+).")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="settings-section">
            <div class="form-grid">
              <mesh-select
                .label=${PL("Theme")}
                .value=${String(d.theme || "DARK")}
                .options=${SCREEN_THEMES}
                @change=${(e) => this._updateField("theme", e.detail.value)}
              ></mesh-select>
              <mesh-number-input
                .label=${PL("Screen Brightness")}
                .description=${PL("0-255 (0 = default)")}
                .value=${d.screen_brightness ?? 0}
                .min=${0} .max=${255}
                @change=${(e) => this._updateField("screen_brightness", e.detail.value)}
              ></mesh-number-input>
              <mesh-number-input
                .label=${PL("Screen Timeout (secs)")}
                .value=${d.screen_timeout ?? 0}
                .min=${0}
                @change=${(e) => this._updateField("screen_timeout", e.detail.value)}
              ></mesh-number-input>
              <mesh-toggle
                .label=${PL("Screen Lock")}
                .description=${PL("Require a PIN to wake the screen")}
                .checked=${d.screen_lock === true}
                @change=${(e) => this._updateField("screen_lock", e.detail.checked)}
              ></mesh-toggle>
              <mesh-toggle
                .label=${PL("Settings Lock")}
                .description=${PL("Require a PIN to change settings on the device")}
                .checked=${d.settings_lock === true}
                @change=${(e) => this._updateField("settings_lock", e.detail.checked)}
              ></mesh-toggle>
              ${d.screen_lock || d.settings_lock ? html`
                <mesh-number-input
                  .label=${PL("PIN Code")}
                  .value=${d.pin_code ?? 0}
                  .min=${0}
                  @change=${(e) => this._updateField("pin_code", e.detail.value)}
                ></mesh-number-input>
              ` : ""}
            </div>
          </div>
          <div class="settings-section">
            <div class="form-grid">
              <mesh-toggle
                .label=${PL("Alerts Enabled")}
                .checked=${d.alert_enabled !== false}
                @change=${(e) => this._updateField("alert_enabled", e.detail.checked)}
              ></mesh-toggle>
              <mesh-toggle
                .label=${PL("Banners Enabled")}
                .checked=${d.banner_enabled !== false}
                @change=${(e) => this._updateField("banner_enabled", e.detail.checked)}
              ></mesh-toggle>
              <mesh-toggle
                .label=${PL("Analog Clock Face")}
                .checked=${d.is_clockface_analog === true}
                @change=${(e) => this._updateField("is_clockface_analog", e.detail.checked)}
              ></mesh-toggle>
              <mesh-select
                .label=${PL("Compass Mode")}
                .value=${String(d.compass_mode || "DYNAMIC")}
                .options=${COMPASS_MODES}
                @change=${(e) => this._updateField("compass_mode", e.detail.value)}
              ></mesh-select>
              <mesh-select
                .label=${PL("GPS Coordinate Format")}
                .value=${String(d.gps_format || "DEC")}
                .options=${GPS_FORMATS}
                @change=${(e) => this._updateField("gps_format", e.detail.value)}
              ></mesh-select>
            </div>
          </div>
        </div>
        <mesh-save-bar
          .dirty=${this._dirty}
          .saving=${this._saving}
          @save=${this._save}
          @discard=${this._resetDraft}
        ></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-screen")) {
  customElements.define("mesh-settings-screen", MeshSettingsScreen);
}

/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Sekcja "Administracja zdalna" w oknie szczegółów węzła: sesja administratora,
 * ulubione / ignorowanie / dodanie do bazy węzłów, sterowanie GPIO oraz pełne
 * ustawienia zdalnego węzła (to samo okno ustawień co dla bramki, tylko że
 * każdy odczyt i zapis idzie przez radio bramki do wybranego węzła).
 *
 * Wszystko jest wysyłane przez eter, więc nic nie dzieje się samo: każdy
 * przycisk to jedno świadome polecenie. Zmiany, które mogą odciąć węzeł od
 * sieci (LoRa, Bezpieczeństwo, wyłączenie, kasowanie), wymagają potwierdzenia.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import "./settings.js";

const TEXT = {
  pl: {
    title: "Administracja zdalna",
    lists_read: "Odczytaj listy z węzła",
    lists_reading: "Odczytywanie list…",
    lists_fav: "Ulubione na tym węźle",
    lists_ign: "Ignorowane na tym węźle",
    lists_empty: "Lista jest pusta.",
    lists_help: "Odczyt wymaga MT_SW_FIRMWARE v3 i klucza administratora. Kliknięcie pozycji wpisuje jej numer w polu powyżej.",
    lists_old: "Ten węzeł ma starsze firmware niż MT_SW_FIRMWARE v3, więc nic nie wysłano.",
    lists_failed: "Węzeł nie oddał list.",
    open: "Otwórz",
    close: "Zamknij",
    session: "Sesja administratora",
    session_none: "brak — zostanie nawiązana przy pierwszej zmianie",
    session_active: "aktywna ({s} s temu)",
    session_btn: "Nawiąż / odnów",
    session_help:
      "Węzeł przyjmuje zmiany tylko z ważnym kluczem sesji (ok. 5 minut). Panel odnawia go sam, ale możesz to zrobić ręcznie. Bramka musi mieć klucz administratora tego węzła (zakładka Bezpieczeństwo → Klucze administratora).",
    node_db: "Baza węzłów i ulubione",
    fav_add: "Dodaj do ulubionych",
    fav_remove: "Zdejmij z ulubionych",
    ign_add: "Ignoruj",
    ign_remove: "Przestań ignorować",
    node_db_help: "Polecenie wykonuje się na tym węźle (nie na bramce) i dotyczy węzła o podanym numerze.",
    target: "Numer węzła (!hex)",
    on_this: "Ten węzeł",
    add_contact: "Dodaj kontakt do bazy tego węzła",
    long_name: "Nazwa długa",
    short_name: "Nazwa krótka (max 4)",
    add: "Dodaj",
    gpio: "GPIO",
    pin: "Numer pinu GPIO",
    high: "1",
    low: "0",
    read: "Odczyt",
    gpio_help_title: "Jak działa sterowanie GPIO",
    gpio_help:
      "1. Na węźle docelowym włącz moduł „Zdalny sprzęt” (Remote Hardware) i w polu „Dostępne piny” wpisz piny, którymi wolno sterować (albo zezwól na dowolne).\n2. Na obu urządzeniach, Twoim i docelowym, utwórz kanał o nazwie „gpio” na pozycji 1 (zaraz po kanale głównym, który ma pozycję 0) i ustaw na obu ten sam klucz (PSK).\n3. Tutaj wpisz numer pinu i użyj przycisków: „1” ustawia na pinie stan wysoki (włącza go), „0” ustawia stan niski (wyłącza go), a „Odczyt” sprawdza, jaki stan jest teraz (1 = włączony, 0 = wyłączony).\nIntegracja zawsze wysyła polecenia kanałem na pozycji 1. Bez tego kanału albo bez włączonego modułu polecenie nie zadziała, a przy odczycie zobaczysz brak odpowiedzi.",
    gpio_state: "Odczyt GPIO: {v}",
    gpio_no_response: "Brak odpowiedzi ze zdalnego radia — może jeszcze dotrzeć.",
    settings: "Ustawienia zdalnego węzła",
    settings_open: "Pobierz i edytuj ustawienia",
    settings_help:
      "Pobranie ustawień z odległego węzła przez radio może potrwać kilka minut. Zmiany zapisują się na tym węźle, nie na bramce.",
    loading: "Pobieram ustawienia zdalnego węzła… to może potrwać kilka minut.",
    load_failed: "Nie udało się pobrać ustawień zdalnego węzła.",
    missing: "Węzeł nie odpowiedział dla: {s}. Te sekcje mogą być puste.",
    risky_section:
      "UWAGA: zmiana ustawień „{s}” na zdalnym węźle może go trwale odciąć od sieci (np. węzeł na szczycie). Na pewno zapisać?",
    risky_action:
      "UWAGA: ta akcja na zdalnym węźle może go wyłączyć albo wyczyścić i nie będzie można go zdalnie uratować. Na pewno wykonać?",
    saved: "Zapisano na zdalnym węźle.",
    saved_reboot: "Zapisano na zdalnym węźle. Węzeł uruchomi się ponownie.",
    done: "Wykonano.",
    failed: "Nie udało się.",
    bad_id: "Nieprawidłowy numer węzła.",
    busy: "Wysyłam…",
    remote_banner: "Edytujesz ustawienia ZDALNEGO węzła:",
    back: "Wróć do szczegółów",
    quick: "Szybkie komendy",
    quick_help: "Wysyła do tego węzła zwykłą wiadomość prywatną (nawet jeśli nie ma go na liście kontaktów). Odpowiedź zobaczysz w zakładce Wiadomości.",
    quick_sent: "Wysłano {c}.",
  },
  en: {
    lists_read: "Read the lists from the node",
    lists_reading: "Reading the lists…",
    lists_fav: "Favorites on this node",
    lists_ign: "Ignored on this node",
    lists_empty: "The list is empty.",
    lists_help: "Reading needs MT_SW_FIRMWARE v3 and the admin key. Clicking an entry puts its ID in the field above.",
    lists_old: "This node's firmware is older than MT_SW_FIRMWARE v3, so nothing was sent.",
    lists_failed: "The node did not return the lists.",
    title: "Remote administration",
    open: "Open",
    close: "Close",
    session: "Admin session",
    session_none: "none — it will be set up on the first change",
    session_active: "active ({s} s ago)",
    session_btn: "Start / renew",
    session_help:
      "The node accepts changes only with a valid session key (about 5 minutes). The panel renews it by itself, but you can do it by hand. The gateway must hold this node's admin key (Security → Admin keys).",
    node_db: "Node database and favorites",
    fav_add: "Add to favorites",
    fav_remove: "Remove from favorites",
    ign_add: "Ignore",
    ign_remove: "Stop ignoring",
    node_db_help: "The command runs on this node (not on the gateway) and applies to the node with the given ID.",
    target: "Node ID (!hex)",
    on_this: "This node",
    add_contact: "Add a contact to this node's database",
    long_name: "Long name",
    short_name: "Short name (max 4)",
    add: "Add",
    gpio: "GPIO",
    pin: "GPIO pin",
    high: "1",
    low: "0",
    read: "Read",
    gpio_help_title: "How GPIO control works",
    gpio_help:
      "1. On the target node, enable the Remote Hardware module and list the pins it may control under Available pins (or allow any pin).\n2. On both devices, yours and the target, create a channel named gpio at position 1 (right after the primary channel at position 0) and set the same key (PSK) on both.\n3. Enter the pin number here and use the buttons: 1 sets the pin high (turns it on), 0 sets it low (turns it off), and Read checks its current state (1 = on, 0 = off).\nThe integration always sends the commands on the channel at position 1. Without that channel, or without the module enabled, the command will not work and a read shows no response.",
    gpio_state: "GPIO read: {v}",
    gpio_no_response: "No response from node",
    settings: "Remote node settings",
    settings_open: "Fetch and edit settings",
    settings_help:
      "Fetching settings from a distant node over the radio can take several minutes. Changes are saved on that node, not on the gateway.",
    loading: "Fetching remote node settings… this can take several minutes.",
    load_failed: "Could not fetch the remote node settings.",
    missing: "The node did not answer for: {s}. Those sections may be empty.",
    risky_section:
      "WARNING: changing “{s}” on a remote node can cut it off from the mesh for good (e.g. a hilltop node). Save anyway?",
    risky_action:
      "WARNING: this action on a remote node may shut it down or wipe it, and it cannot be rescued remotely. Proceed?",
    saved: "Saved on the remote node.",
    saved_reboot: "Saved on the remote node. It will restart.",
    done: "Done.",
    failed: "Failed.",
    bad_id: "Invalid node ID.",
    busy: "Sending…",
    remote_banner: "You are editing settings of the REMOTE node:",
    back: "Back to details",
    quick: "Quick commands",
    quick_help: "Sends a plain direct message to this node (even if it is not in your contacts). The reply appears in the Messages tab.",
    quick_sent: "Sent {c}.",
  },
};

const SECTIONS_WITHOUT_REBOOT = new Set(["device_ui", "statusmessage", "mesh_beacon", "traffic_management"]);
const RISKY_SECTIONS = new Set(["lora", "security"]);
const RISKY_ACTIONS = new Set(["shutdown", "factory_reset", "factory_reset_device", "reboot_ota"]);
const DEVICE_ACTIONS = {
  reset_nodedb: "nodedb_reset",
  factory_reset_config: "factory_reset",
  factory_reset_device: "factory_reset_device",
  reboot_ota: "reboot_ota",
};

function toSnake(value) {
  if (Array.isArray(value)) {
    return value.map(toSnake);
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase()] = toSnake(inner);
    }
    return out;
  }
  return value;
}

const toCamel = (key) => key.replace(/_([a-z0-9])/g, (_m, c) => c.toUpperCase());

/* "!1a2b3c4d", "1a2b3c4d" albo liczba dziesiętna → numer węzła albo null */
export /* Backend odsyła wynik akcji na węźle jako {confirmed, result: {...}} — rozpakowujemy go, żeby panel widział dane. */
function unwrapNodeResult(reply) {
  if (reply && typeof reply === "object" && "confirmed" in reply && reply.result && typeof reply.result === "object") {
    return { ...reply.result, confirmed: reply.confirmed };
  }
  return reply;
}

function parseNodeId(text) {
  const raw = String(text || "").trim();
  if (!raw) {
    return null;
  }
  if (/^!?[0-9a-fA-F]{8}$/.test(raw)) {
    return parseInt(raw.replace("!", ""), 16);
  }
  if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    return n > 0 && n <= 0xffffffff ? n : null;
  }
  return null;
}

class MeshRemoteAdmin extends LitElement {
  static get properties() {
    return {
      hass: { attribute: false },
      entryId: { type: String },
      nodeId: { type: Number },
      nodeHex: { type: String },
      nodes: { type: Array },
      _lists: { state: true },
      _listsState: { type: String, state: true },
      _session: { type: Object, state: true },
      _busy: { type: String, state: true },
      _notice: { type: String, state: true },
      _error: { type: String, state: true },
      _target: { type: String, state: true },
      _longName: { type: String, state: true },
      _shortName: { type: String, state: true },
      _pin: { type: Number, state: true },
      _pinState: { type: String, state: true },
      _settings: { type: Boolean, state: true },
      _missing: { type: Array, state: true },
    };
  }

  constructor() {
    super();
    this._session = null;
    this._busy = "";
    this._notice = "";
    this._error = "";
    this._target = "";
    this._longName = "";
    this._shortName = "";
    this._pin = 0;
    this._pinState = "";
    this._settings = false;
    this._missing = [];
    this._lists = null;
    this._listsState = "";
    this._bridge = (type, data) => this._settingsWs(type, data);
  }

  _tr(key, vars = {}) {
    const lang = String(this.hass?.language || "pl").toLowerCase().startsWith("pl") ? "pl" : "en";
    let text = TEXT[lang][key] ?? TEXT.pl[key] ?? key;
    for (const [name, value] of Object.entries(vars)) {
      text = text.replace(`{${name}}`, value);
    }
    return text;
  }

  updated(changed) {
    if (changed.has("nodeId") && changed.get("nodeId") !== undefined) {
      this._lists = null;
      this._listsState = "";
      this._session = null;
      this._notice = "";
      this._error = "";
      this._pinState = "";
      this._settings = false;
    }
    if (changed.has("nodeId") || changed.has("entryId")) {
      this._loadSession();
    }
  }

  async _loadSession() {
    if (!this.hass || !this.entryId || typeof this.nodeId !== "number") {
      return;
    }
    try {
      this._session = unwrapNodeResult(
        await this.hass.callWS({
          type: "meshtastic/admin_session_status",
          entry_id: this.entryId,
          node_id: this.nodeId,
        })
      );
    } catch (err) {
      // stan sesji jest tylko informacją — brak odpowiedzi nie blokuje reszty
      console.warn("MT_SW: stan sesji administratora", err);
    }
  }

  async _ws(type, extra = {}, label = "") {
    if (this._busy) {
      return null;
    }
    this._busy = label || type;
    this._error = "";
    this._notice = "";
    try {
      return unwrapNodeResult(
        await this.hass.callWS({
          type: `meshtastic/${type}`,
          entry_id: this.entryId,
          node_id: this.nodeId,
          ...extra,
        })
      );
    } catch (err) {
      console.error("MT_SW: polecenie zdalne nie powiodło się", type, err);
      this._error = this._tr("failed");
      return null;
    } finally {
      this._busy = "";
    }
  }

  async _quick(text) {
    if (this._busy) {
      return;
    }
    this._busy = "quick";
    this._error = "";
    this._notice = "";
    try {
      await this.hass.callWS({
        type: "meshtastic/send_message",
        entry_id: this.entryId,
        node_id: this.nodeId,
        text,
      });
      this._notice = this._tr("quick_sent", { c: text });
    } catch (err) {
      console.error("MT_SW: wiadomość predefiniowana", err);
      this._error = this._tr("failed");
    } finally {
      this._busy = "";
    }
  }

  async _startSession() {
    const result = await this._ws("admin_session", { force: true }, "session");
    if (result) {
      this._session = { ...(this._session || {}), ...result, active: true };
      this._notice = this._tr("done");
    }
  }

  async _flag(kind, value) {
    const target = parseNodeId(this._target) ?? (this._target.trim() === "" ? this.nodeId : null);
    if (target === null) {
      this._error = this._tr("bad_id");
      return;
    }
    const payload = { dest_node_id: this.nodeId, node_id: target };
    payload[kind === "fav" ? "favorite" : "ignored"] = value;
    const result = await this._ws(kind === "fav" ? "set_favorite" : "set_ignored", payload, kind);
    if (result) {
      if (result.confirmed === false) {
        this._error = this._tr("failed");
      } else {
        this._notice = this._tr("done");
        // pokazane listy odświeżamy, żeby nie kłamały po zmianie
        if (this._lists) await this._readLists();
      }
    }
  }

  async _readLists() {
    const nodeId = this.nodeId;
    this._listsState = "reading";
    try {
      const result = await this.hass.callWS({
        type: "meshtastic/ondemand",
        entry_id: this.entryId,
        node_id: nodeId,
        query: "favorite_ignored",
        timeout: 40,
      });
      if (nodeId !== this.nodeId) return;
      this._lists = (result.data && result.data.nodes) || [];
      this._listsState = "";
    } catch (err) {
      console.error("MT_SW: odczyt list węzła", err);
      if (nodeId !== this.nodeId) return;
      this._listsState = String(err && err.message).startsWith("old_firmware") ? "old" : "failed";
    }
  }

  _renderLists() {
    const name = (id) => {
      const hex = `!${(id >>> 0).toString(16).padStart(8, "0")}`;
      const node = (this.nodes || []).find((n) => n.node_id === id);
      const label = node && (node.long_name || node.short_name);
      return { hex, label: label ? `${label} (${hex})` : hex };
    };
    const list = (key, flag) => {
      const items = this._lists.filter((entry) => entry[flag]);
      return html`
        <div class="sub">${this._tr(key)} (${items.length})</div>
        ${items.length
          ? html`<div class="buttons">
              ${items.map((entry) => {
                const node = name(entry.nodeId);
                return html`<button @click=${() => (this._target = node.hex)}>${node.label}</button>`;
              })}
            </div>`
          : html`<div class="help">${this._tr("lists_empty")}</div>`}
      `;
    };
    const reading = this._listsState === "reading";
    return html`
      <div class="buttons">
        <button ?disabled=${reading || Boolean(this._busy)} @click=${() => this._readLists()}>
          ${this._tr(reading ? "lists_reading" : "lists_read")}
        </button>
      </div>
      ${this._listsState === "old" ? html`<div class="help">${this._tr("lists_old")}</div>` : ""}
      ${this._listsState === "failed" ? html`<div class="help">${this._tr("lists_failed")}</div>` : ""}
      ${this._lists ? html`${list("lists_fav", "favorite")}${list("lists_ign", "ignored")}` : ""}
      <div class="help">${this._tr("lists_help")}</div>
    `;
  }

  async _addContact() {
    const target = parseNodeId(this._target);
    if (target === null || !this._longName.trim()) {
      this._error = this._tr("bad_id");
      return;
    }
    const result = await this._ws(
      "add_contact",
      {
        dest_node_id: this.nodeId,
        node_id: target,
        long_name: this._longName.trim(),
        short_name: this._shortName.trim(),
      },
      "contact"
    );
    if (result) {
      this._notice = this._tr("done");
    }
  }

  async _gpioWrite(high) {
    const result = await this._ws("gpio_write", { pin: Number(this._pin), high }, "gpio");
    if (result) {
      this._pinState = "";
      this._notice = this._tr("done");
    }
  }

  async _gpioRead() {
    const result = await this._ws("gpio_read", { pin: Number(this._pin) }, "gpio");
    if (result) {
      this._pinState = this._tr("gpio_state", { v: result.high ? "1" : "0" });
    } else {
      this._pinState = this._tr("gpio_no_response");
    }
  }

  /* Most dla okna ustawień: ta sama składnia poleceń co dla bramki, ale każde
     trafia do zdalnego węzła. */
  async _settingsWs(type, data = {}) {
    const name = String(type).replace(/^meshtastic_ui\//, "");
    const base = { entry_id: this.entryId, dest_node_id: this.nodeId };
    try {
      switch (name) {
        case "get_config": {
          // Szkielet bez ruchu w eterze — dane każdej zakładki wczytuje "load_part".
          this._remoteLocal = {};
          this._missing = [];
          return {
            local_config: {},
            module_config: {},
            channels: [],
            owner: { longName: "", shortName: "", isLicensed: false, isUnmessagable: false },
          };
        }
        case "load_part": {
          let result;
          try {
            result = await this.hass.callWS({
              type: "meshtastic/remote_config",
              entry_id: this.entryId,
              node_id: this.nodeId,
              sections: data.sections || [],
              channels: Boolean(data.channels),
              owner: Boolean(data.owner),
              canned: Boolean(data.canned),
            });
          } catch (err) {
            // Cała prośba padła (np. brak sesji administratora) — oddajemy przyczynę, żeby panel ją pokazał.
            console.error("MT_SW: odczyt ustawień zdalnych", err);
            const reason = this._tr("failed");
            return { fetched: [], errors: { session: reason }, local_config: {}, module_config: {}, channels: [], owner: null, missing: [] };
          }
          result = unwrapNodeResult(result) || {};
          // zapamiętujemy, które sekcje należą do części "local", żeby zapis trafił do właściwej grupy
          for (const name of data.sections || []) {
            if (result.local_config && Object.prototype.hasOwnProperty.call(result.local_config, name)) {
              this._remoteLocal = { ...(this._remoteLocal || {}), [name]: true };
            }
          }
          const missing = result.missing || [];
          return {
            fetched: result.fetched || [],
            errors: result.errors || {},
            local_config: toSnake(result.local_config || {}),
            module_config: toSnake(result.module_config || {}),
            // edytor kanałów czyta config.channels[i].settings.* (tak jak dla bramki), a serwer oddaje płaskie wiersze
            channels: (result.channels || []).map((channel) => ({
              index: channel.index,
              role: channel.role,
              preset_name: channel.preset_name || "",
              settings: {
                name: channel.name || "",
                psk: channel.psk || "",
                uplink_enabled: Boolean(channel.uplink_enabled),
                downlink_enabled: Boolean(channel.downlink_enabled),
                module_settings: {
                  position_precision: channel.position_precision ?? 0,
                  is_muted: Boolean(channel.is_muted),
                },
              },
            })),
            owner: result.owner,
            missing,
          };
        }
        case "set_config": {
          const section = data.section;
          if (RISKY_SECTIONS.has(section) && !window.confirm(this._tr("risky_section", { s: section }))) {
            return { success: false };
          }
          const group = Object.prototype.hasOwnProperty.call(this._remoteLocal || {}, section) ? "local" : "module";
          const values = {};
          for (const [key, value] of Object.entries(data.values || {})) {
            values[toCamel(key)] = value;
          }
          await this.hass.callWS({
            type: "meshtastic/set_config",
            ...base,
            node_id: this.nodeId,
            group,
            section,
            values,
            confirm_risky: RISKY_SECTIONS.has(section),
          });
          this._notice = SECTIONS_WITHOUT_REBOOT.has(section) ? this._tr("saved") : this._tr("saved_reboot");
          return { success: true };
        }
        case "set_owner":
          await this.hass.callWS({
            type: "meshtastic/set_owner",
            ...base,
            long_name: data.long_name ?? data.longName ?? "",
            short_name: data.short_name ?? data.shortName ?? "",
            is_licensed: Boolean(data.is_licensed ?? data.isLicensed),
            ...(data.is_unmessagable === undefined && data.isUnmessagable === undefined
              ? {}
              : { is_unmessagable: Boolean(data.is_unmessagable ?? data.isUnmessagable) }),
          });
          this._notice = this._tr("saved");
          return { success: true };
        case "set_channel":
          await this.hass.callWS({
            type: "meshtastic/set_channel",
            ...base,
            channel: data.channel || data,
          });
          this._notice = this._tr("saved");
          return { success: true };
        case "device_action": {
          const action = DEVICE_ACTIONS[data.action] || data.action;
          const risky = RISKY_ACTIONS.has(action);
          if (risky && !window.confirm(this._tr("risky_action"))) {
            return { success: false };
          }
          await this.hass.callWS({
            type: "meshtastic/device_action",
            ...base,
            action,
            confirm_risky: risky,
          });
          this._notice = this._tr("done");
          return { success: true };
        }
        case "node_names":
          return { ok: true, names: {}, long_names: {} };
        default:
          // narzędzia lokalne (sniffer, pamięć, czat, logi) nie mają sensu dla zdalnego węzła
          return { ok: false, error: "local-only" };
      }
    } catch (err) {
      console.error("MT_SW: zdalne ustawienia", name, err);
      this._error = this._tr("failed");
      return null;
    }
  }

  _renderSession() {
    const s = this._session;
    const status = s && s.active ? this._tr("session_active", { s: Math.round(s.age || 0) }) : this._tr("session_none");
    return html`
      <div class="row">
        <span class="label">${this._tr("session")}</span>
        <span class="value">${status}</span>
        <button ?disabled=${Boolean(this._busy)} @click=${() => this._startSession()}>${this._tr("session_btn")}</button>
      </div>
      <div class="help">${this._tr("session_help")}</div>
    `;
  }

  /* Okno zdalnych kontaktów i list w układzie z aplikacji. */
  _renderNodeDb() {
    const busy = Boolean(this._busy);
    const pl = (this.hass.language || "").startsWith("pl");
    const kind = this._listKind || "fav";
    const head = (icon, title, text) => html`<div class="head">
      <ha-icon icon=${icon}></ha-icon>
      <div><b>${title}</b>${text ? html`<small>${text}</small>` : ""}</div>
    </div>`;
    const seg = (id, icon, label) => html`<button
      class="seg ${kind === id ? "on" : ""}"
      @click=${() => { this._listKind = id; this.requestUpdate(); }}
    >
      <ha-icon icon=${icon}></ha-icon>${label}
    </button>`;
    const toggle = html`<button class="fold" @click=${() => { this._dbOpen = !this._dbOpen; this.requestUpdate(); }}>
      <ha-icon icon="mdi:card-account-phone-outline"></ha-icon>
      <span>${pl ? "Zdalne kontakty i listy" : "Remote contacts and lists"}</span>
      <ha-icon icon=${this._dbOpen ? "mdi:chevron-up" : "mdi:chevron-right"}></ha-icon>
    </button>`;
    if (!this._dbOpen) return toggle;
    return html`${toggle}<div class="card">
      ${head("mdi:card-account-phone-outline", pl ? "Teraz na urządzeniu" : "On the device now",
        this._lists ? "" : pl ? "Jeszcze nie odczytano" : "Not read yet")}
      ${this._renderLists()}
      <hr />
      ${head("mdi:playlist-star", pl ? "Listy i kontakty na zdalnym urządzeniu" : "Lists and contacts on the remote device", this._tr("node_db_help"))}
      <input
        class="wide"
        placeholder=${`${this._tr("target")} — ${this._tr("on_this")}: ${this.nodeHex || ""}`}
        .value=${this._target}
        @input=${(e) => (this._target = e.target.value)}
      />
      <select class="wide" @change=${(e) => { if (e.target.value) this._target = e.target.value; e.target.value = ""; }}>
        <option value="">${pl ? "Wybierz z listy węzłów" : "Pick from the node list"}</option>
        ${(this.nodes || []).map((node) => {
          const hex = `!${(node.node_id >>> 0).toString(16).padStart(8, "0")}`;
          return html`<option value=${hex}>${node.long_name || node.short_name || hex} (${hex})</option>`;
        })}
      </select>
      <div class="pair">
        ${seg("fav", "mdi:star-outline", pl ? "Ulubione" : "Favourites")}
        ${seg("ign", "mdi:minus-circle-outline", pl ? "Ignorowane" : "Ignored")}
      </div>
      <button class="big" ?disabled=${busy} @click=${() => this._flag(kind, true)}>${pl ? "Dodaj do listy" : "Add to list"}</button>
      <button class="big" ?disabled=${busy} @click=${() => this._flag(kind, false)}>${pl ? "Usuń z listy" : "Remove from list"}</button>
      <hr />
      ${head("mdi:account-plus-outline", this._tr("add_contact"), "")}
      <input class="wide" placeholder=${this._tr("long_name")} maxlength="39" .value=${this._longName}
        @input=${(e) => (this._longName = e.target.value)} />
      <input class="wide" placeholder=${this._tr("short_name")} maxlength="4" .value=${this._shortName}
        @input=${(e) => (this._shortName = e.target.value)} />
      <button class="big" ?disabled=${busy} @click=${() => this._addContact()}>${this._tr("add")}</button>
    </div>`;
  }

  _renderGpio() {
    const busy = Boolean(this._busy);
    const tile = (icon, label, cls, run) => html`<button class="tile ${cls}" ?disabled=${busy} @click=${run}>
      <ha-icon icon=${icon}></ha-icon>${label}
    </button>`;
    return html`<div class="card">
      <h3>
        ${this._tr("gpio")}
        <button class="info" title=${this._tr("gpio_help_title")}
          @click=${() => { this._gpioHelp = !this._gpioHelp; this.requestUpdate(); }}>
          <ha-icon icon="mdi:information-outline"></ha-icon>
        </button>
      </h3>
      ${this._gpioHelp ? html`<div class="help">${this._tr("gpio_help")}</div>` : ""}
      <input class="wide" type="number" min="0" max="62" placeholder=${this._tr("pin")} .value=${String(this._pin)}
        @input=${(e) => (this._pin = Number(e.target.value))} />
      <div class="tiles">
        ${tile("mdi:power", this._tr("high"), "", () => this._gpioWrite(true))}
        ${tile("mdi:power-off", this._tr("low"), "off", () => this._gpioWrite(false))}
        ${tile("mdi:magnify", this._tr("read"), "", () => this._gpioRead())}
      </div>
      ${this._pinState ? html`<div class="help">${this._pinState}</div>` : ""}
    </div>`;
  }

  _renderSettings() {
    if (!this._settings) {
      return html`
        <div class="sub">${this._tr("settings")}</div>
        <div class="buttons">
          <button ?disabled=${Boolean(this._busy)} @click=${() => (this._settings = true)}>
            ${this._tr("settings_open")}
          </button>
        </div>
        <div class="help">${this._tr("settings_help")}</div>
      `;
    }
    return html`
      <div class="sub">${this._tr("remote_banner")} ${this.nodeHex || ""}</div>
      <div class="buttons">
        <button @click=${() => (this._settings = false)}>${this._tr("back")}</button>
      </div>
      <div class="help">${this._tr("loading")}</div>
      <mesh-settings-tab
        .hass=${this.hass}
        .remote=${true}
        .wsCommand=${this._bridge}
      ></mesh-settings-tab>
    `;
  }

  render() {
    return html`
      <div class="detail-section">${this._tr("title")}</div>
      ${this._busy ? html`<div class="status">${this._tr("busy")}</div>` : ""}
      ${this._notice ? html`<div class="status ok">${this._notice}</div>` : ""}
      ${this._error ? html`<div class="status err">${this._error}</div>` : ""}
      ${this._renderSession()} ${this._renderNodeDb()} ${this._renderGpio()} ${this._renderSettings()}
    `;
  }

  static get styles() {
    return css`
      :host {
        display: block;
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
      .sub {
        padding: 10px 16px 2px;
        font-size: 12px;
        font-weight: 600;
        color: var(--secondary-text-color);
      }
      .row,
      .buttons {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        padding: 4px 16px;
      }
      .label {
        font-size: 14px;
      }
      .value {
        font-size: 14px;
        color: var(--secondary-text-color);
      }
      .help {
        white-space: pre-line;
        padding: 0 16px 6px;
        font-size: 12px;
        color: var(--secondary-text-color);
      }
      .help.warn {
        color: var(--warning-color, #ff9800);
      }
      input {
        padding: 6px 8px;
        border: 1px solid var(--divider-color);
        border-radius: 6px;
        background: var(--card-background-color, transparent);
        color: var(--primary-text-color);
        font: inherit;
        min-width: 0;
      }
      input.grow {
        flex: 1 1 200px;
      }
      input.short {
        width: 110px;
      }
      button {
        padding: 6px 12px;
        border: 1px solid var(--divider-color);
        border-radius: 6px;
        background: transparent;
        color: var(--primary-text-color);
        font: inherit;
        cursor: pointer;
      }
      button:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .status {
        margin: 4px 16px;
        padding: 6px 10px;
        border-radius: 6px;
        font-size: 13px;
        background: var(--secondary-background-color);
      }
      .status.ok {
        color: var(--success-color, #4caf50);
      }
      .status.err {
        color: var(--error-color, #f44336);
      }
      .card { margin: 0 8px 12px; padding: 12px; border-radius: 22px; background: var(--secondary-background-color); display: flex; flex-direction: column; gap: 10px; }
      .card h3 { display: flex; justify-content: space-between; align-items: center; margin: 0; font-size: 18px; color: var(--primary-color); }
      .card hr { width: 100%; border: none; border-top: 1px solid var(--divider-color); margin: 4px 0; }
      .card .buttons, .card .help, .card .sub, .card .row { padding-left: 0; padding-right: 0; }
      .head { display: flex; gap: 12px; align-items: flex-start; }
      .head > ha-icon { color: var(--primary-color); background: var(--card-background-color); border-radius: 50%; padding: 9px; flex: none; }
      .head small { display: block; font-size: 13px; color: var(--secondary-text-color); }
      .card .wide { width: 100%; box-sizing: border-box; border-radius: 18px; padding: 13px 14px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); font: inherit; }
      .card .big, .card .seg, .card .tile { display: flex; align-items: center; justify-content: center; gap: 8px; border-radius: 22px; padding: 12px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); font: inherit; cursor: pointer; }
      .card .seg.on, .card .tile { border-color: var(--primary-color); color: var(--primary-color); }
      .card .tile.off { border-color: var(--error-color, #db4437); color: var(--error-color, #db4437); }
      .card button:disabled { opacity: 0.5; }
      .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
      .tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
      .card .tile { flex-direction: column; }
      .info { border: none; background: none; color: var(--primary-color); cursor: pointer; }
      .fold { display: flex; align-items: center; gap: 12px; width: 100%; padding: 12px 16px; border: none; border-top: 1px solid var(--divider-color); background: none; color: var(--primary-text-color); font: inherit; font-size: 15px; text-align: start; cursor: pointer; }
      .fold ha-icon { color: var(--primary-color); }
      .fold span { flex: 1; }
    `;
  }
}

if (!customElements.get("mesh-remote-admin")) customElements.define("mesh-remote-admin", MeshRemoteAdmin);

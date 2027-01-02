/*
 * SPDX-FileCopyrightText: 2024-2025 Pascal Brogle @broglep
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Powłoka panelu MT_SW_INTEGRATION — pasek zakładek, router po URL
 * i pobieranie danych przez WebSocket API integracji.
 */

import { conversationKey, unreadCounts, unreadBadge, unreadBadgeStyles } from "./unread.js";
import { showWhatsNew } from "./whats-new.js";
import { applyNode } from "./display-prefs.js";
import { syncPrefs } from "./shared-prefs.js";
import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { t } from "./i18n.js";
import { setSignalPresetFromConfig, setLnaGain } from "./signal-quality.js";

import "./views.js";
import { syncBoardPictures } from "./device-images.js";
import "./sos.js";
import "./help.js";
import "./messages.js";
import "./nodes.js";
import "./map.js";
import "./health.js";
import "./functions.js";
import { mtswNav } from "./settings.js";
import "./settings.js";

const POLL_MS = 10000;
const REFRESH_STUCK_MS = 30000;
const RESYNC_WAIT_MS = 8000;

/* iPhone i iPad potrafią po powrocie z tła zostawić powiększony ekran, a Home Assistant blokuje uszczypnięcie.
   Na chwilę dokładamy do ustawień widoku skalę 1 i przywracamy poprzednie; wygląd się nie zmienia. */
function resetZoom() {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const meta = document.querySelector('meta[name="viewport"]');
  if (!ios || !meta || meta.dataset.mtswZoom) return;
  const before = meta.getAttribute("content") || "";
  const scale = window.visualViewport?.scale;
  if (scale > 1.01) console.info("MT_SW: cofam powiększenie ekranu, skala", scale);
  meta.dataset.mtswZoom = "1";
  meta.setAttribute("content", `${before}, minimum-scale=1, maximum-scale=1`);
  setTimeout(() => {
    meta.setAttribute("content", before);
    delete meta.dataset.mtswZoom;
  }, 500);
}

/* Nazwy akcji urządzenia z przeniesionego panelu ustawień -> nazwy w naszym
   backendzie (websocket_api.ws_device_action). */
/* sekcje zapisywane bez restartu radia — po pozostałych integracja restartuje radio,
   żeby zmiana na pewno weszła (patrz _REBOOT_AFTER_CONFIG w interface.py) */
const SECTIONS_WITHOUT_REBOOT = new Set(["device_ui", "statusmessage", "mesh_beacon", "traffic_management"]);

const DEVICE_ACTIONS = {
  reset_nodedb: "nodedb_reset",
  factory_reset_config: "factory_reset",
  factory_reset_device: "factory_reset_device",
  reboot_ota: "reboot_ota",
};
const TABS = ["radio", "messages", "nodes", "health", "map", "settings"];

const TAB_ICONS = {
  radio: "mdi:radio-handheld",
  messages: "mdi:message-text",
  nodes: "mdi:account-group",
  health: "mdi:heart-pulse",
  map: "mdi:map",
  settings: "mdi:cog",
};

function tabFromPath() {
  const parts = location.pathname.replace(/\/+$/, "").split("/");
  const tab = parts[parts.length - 1];
  return TABS.includes(tab) ? tab : TABS[0];
}

class MeshtasticPanel extends LitElement {
  static get properties() {
    return {
      hass: { type: Object },
      narrow: { type: Boolean },
      route: { type: Object },
      panel: { type: Object },
      _activeTab: { type: String },
      _gateways: { type: Array },
      _channels: { type: Object },
      _channelsError: { type: Object },
      _nodes: { type: Array },
      _outbox: { type: Object },
      _messages: { type: Array },
      _read: { state: true },
      _timeseries: { type: Object },
      _selectedEntryId: { type: String },
      _selectedConversation: { type: String },
      _pending: { type: Object },
      _localConfig: { type: Object },
      _moduleConfig: { type: Object },
      _configError: { type: Boolean },
      _configSchema: { type: Object },
      _linkUp: { type: Boolean },
      _traceView: { type: Object },
    };
  }

  constructor() {
    super();
    this._activeTab = tabFromPath();
    this.addEventListener("mtsw-goto", (e) => this._onGoto(e));
    this._traceView = null;
    this._gateways = [];
    this._channels = {};
    this._channelsError = {};
    this._nodes = [];
    this._messages = [];
    this._timeseries = {};
    // Ostatnio wybrane radio pamięta przeglądarka (osobno na każdym urządzeniu).
    try {
      this._selectedEntryId = localStorage.getItem("mtsw-selected-gateway");
    } catch {
      this._selectedEntryId = null;
    }
    this._selectedConversation = null;
    this._pending = {};
    this._localConfig = null;
    this._moduleConfig = null;
    this._configError = false;
    this._configSchema = null;
    this._pollTimer = null;
    this._unsubscribe = null;
    this._subscribedEntryId = null;
    // Lista węzłów na żywo: migawka + zmiany z meshtastic/subscribe_nodes
    this._nodeMap = new Map();
    this._unsubscribeNodes = null;
    this._nodeSubEntryId = null;
    this._nodeSubSession = null;
    this._linkUp = null;
    this._onNodePatch = (event) => this._applyNodePatch(event.detail || {});
    this._onLocationChanged = () => {
      this._activeTab = tabFromPath();
    };
    // Akcja na węźle zmienia stan po stronie radia, więc po niej dociągamy
    // świeże dane zamiast czekać na kolejny cykl odpytywania.
    this._onRefreshRequest = () => this._refresh();
    this._onConfigSaved = () => {
      // Radio mogło znormalizować zapisane wartości, więc czytamy je od nowa.
      this._configEntryId = null;
      this._refresh();
    };
    this._onShowTraceroute = (event) => {
      this._traceView = event.detail.view;
      this._selectTab("map");
    };
    this._onCloseTraceroute = () => {
      this._traceView = null;
    };
    this._onOpenNode = (event) => {
      this._openNodeId = event.detail.nodeId;
      this._selectTab("nodes");
      this.requestUpdate();
    };
    this._onOpenDm = (event) => {
      this._dmKey = `dm:${event.detail.nodeId}`;
      this._selectTab("messages");
      this.requestUpdate();
    };
  }

  /* Po powrocie z tła (telefon, zminimalizowana przeglądarka) dane i subskrypcje pobieramy od nowa. */
  async _resync() {
    if (!this.hass || !this.isConnected) return;
    // nie ścigamy się z trwającym odświeżeniem, ale na zawieszone nie czekamy w nieskończoność
    await Promise.race([this._refreshing, new Promise((done) => setTimeout(done, RESYNC_WAIT_MS))]);
    if (this._refreshing) this._refreshStarted = 0;
    this._unsubscribeMessages();
    this._unsubscribeNodesNow();
    this._configEntryId = null;
    await this._refresh();
  }

  connectedCallback() {
    super.connectedCallback();
    // Home Assistant po 5 minutach w tle wyjmuje panel z ekranu; pamiętamy, gdzie siedział
    this._host = this.parentElement;
    document.removeEventListener("visibilitychange", this._onRevive);
    this._onVisibility = () => {
      if (!document.hidden) resetZoom();
      if (!document.hidden && this.hass) syncPrefs(this.hass);
      if (document.hidden) {
        this._hiddenAt = Date.now();
      } else if (this._hiddenAt && Date.now() - this._hiddenAt > 5000) {
        this._hiddenAt = 0;
        this._resync();
      }
    };
    document.addEventListener("visibilitychange", this._onVisibility);
    window.addEventListener("location-changed", this._onLocationChanged);
    this.addEventListener("mtsw-refresh", this._onRefreshRequest);
    this.addEventListener("mtsw-config-saved", this._onConfigSaved);
    this.addEventListener("mtsw-open-dm", this._onOpenDm);
    this.addEventListener("mtsw-open-node", this._onOpenNode);
    this.addEventListener("mtsw-show-traceroute", this._onShowTraceroute);
    this.addEventListener("mtsw-traceroute-close", this._onCloseTraceroute);
    this.addEventListener("mtsw-node-patch", this._onNodePatch);
    this._onDisplayPrefs = () => this._publishNodes();
    window.addEventListener("mtsw-display-prefs", this._onDisplayPrefs);
    this._startPolling();
    resetZoom();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener("visibilitychange", this._onVisibility);
    this._watchForBlankScreen();
    window.removeEventListener("mtsw-display-prefs", this._onDisplayPrefs);
    if (this._onReconnect) {
      this._readyConnection.removeEventListener?.("ready", this._onReconnect);
      this._onReconnect = null;
    }
    window.removeEventListener("location-changed", this._onLocationChanged);
    this.removeEventListener("mtsw-refresh", this._onRefreshRequest);
    this.removeEventListener("mtsw-config-saved", this._onConfigSaved);
    this.removeEventListener("mtsw-open-dm", this._onOpenDm);
    this.removeEventListener("mtsw-open-node", this._onOpenNode);
    this.removeEventListener("mtsw-show-traceroute", this._onShowTraceroute);
    this.removeEventListener("mtsw-traceroute-close", this._onCloseTraceroute);
    this.removeEventListener("mtsw-node-patch", this._onNodePatch);
    this._stopPolling();
    this._unsubscribeMessages();
    this._unsubscribeNodesNow();
  }

  /* Starsze wersje Home Assistanta po powrocie zostawiają pusty ekran (panel usunięty i nie utworzony
     od nowa) — wtedy sami odświeżamy stronę. Gdy HA odtworzy panel, nic nie robimy. */
  _watchForBlankScreen() {
    const host = this._host;
    if (!host || !document.hidden) return;
    this._onRevive = () => {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", this._onRevive);
      setTimeout(() => {
        if (host.isConnected && !host.firstElementChild) {
          console.warn("MT_SW: po powrocie z tła panel był pusty, odświeżam stronę");
          window.location.reload();
        }
      }, 3000);
    };
    document.addEventListener("visibilitychange", this._onRevive);
  }

  /* Po zmianie radia nic z poprzedniego nie może zostać na ekranie: zakładka powstaje od nowa.
     Inaczej Ustawienia pokazywałyby poprzednie radio, a zapis szedłby do nowo wybranego. */
  _checkRadioSwitch() {
    const entryId = this._primaryEntryId;
    const previous = this._shownEntryId;
    if (!entryId || previous === entryId) {
      return;
    }
    this._shownEntryId = entryId;
    if (!previous) {
      return;
    }
    console.info("MT_SW: zmiana radia, zakładka od nowa");
    this._traceView = null;
    this._dmKey = null;
    this._openNodeId = null;
    this._outbox = null;
    this._linkUp = null;
    this._nodeMap = new Map();
    this._nodes = [];
    this._blank = true;
    this.requestUpdate();
    this.updateComplete.then(() => {
      this._blank = false;
      this.requestUpdate();
    });
  }

  updated(changed) {
    this._checkRadioSwitch();
    // zakładki powstają dopiero z ustawieniami z Home Assistanta; najwyżej po 3 s bez nich
    if (!this._prefsStarted && this.hass) {
      this._prefsStarted = true;
      Promise.race([syncPrefs(this.hass), new Promise((done) => setTimeout(done, 3000))]).then(() => {
        this._prefsReady = true;
        this.requestUpdate();
      });
    }
    if (!this._picturesSynced && this.hass) {
      this._picturesSynced = true;
      syncBoardPictures(this.hass);
    }
    // barwy aplikacji: jasny albo ciemny zestaw zależnie od motywu HA
    this.toggleAttribute("dark", Boolean(this.hass?.themes?.darkMode));
    if (!this._whatsNewShown && this.hass) {
      this._whatsNewShown = true;
      showWhatsNew(this.shadowRoot, this.hass.language);
    }
    // hass wjeżdża do panelu już po pierwszym renderze, więc pierwsze
    // pobranie danych odpalamy dopiero tutaj.
    if (changed.has("hass") && !changed.get("hass") && this.hass) {
      this._refresh();
    }
  }

  /* Wpis, którego dotyczą wiadomości, węzły, mapa i wykresy.
     Wybór użytkownika wygrywa; gdy wybrana bramka zniknie, wracamy do pierwszej. */
  get _primaryEntryId() {
    if (!this._gateways.length) {
      return null;
    }
    const chosen = this._gateways.find((g) => g.entry_id === this._selectedEntryId);
    return chosen ? chosen.entry_id : this._gateways[0].entry_id;
  }

  _startPolling() {
    this._stopPolling();
    this._pollTimer = setInterval(() => this._refresh(), POLL_MS);
  }

  _stopPolling() {
    if (this._pollTimer !== null) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  }

  _unsubscribeMessages() {
    if (this._unsubscribe) {
      try {
        this._unsubscribe();
      } catch (err) {
        console.debug("MT_SW: odsubskrybowanie nie powiodło się", err);
      }
      this._unsubscribe = null;
      this._subscribedEntryId = null;
    }
  }

  /* Jedno odświeżenie naraz — dwa równoległe zakładałyby podwójne subskrypcje. Prośba złożona
     w trakcie (np. po zmianie radia) powoduje jeszcze jeden przebieg zaraz po nim. */
  _refresh() {
    // po uśpieniu telefonu zapytanie potrafi nigdy nie wrócić — takiego już nie czekamy
    if (this._refreshing && Date.now() - this._refreshStarted > REFRESH_STUCK_MS) {
      console.warn("MT_SW: odświeżanie utknęło, zaczynam od nowa");
      this._refreshing = null;
    }
    if (this._refreshing) {
      this._refreshAgain = true;
    } else {
      this._refreshStarted = Date.now();
      const run = (async () => {
        do {
          this._refreshAgain = false;
          await this._refreshAll();
        } while (this._refreshAgain && this.isConnected);
      })().finally(() => {
        if (this._refreshing === run) this._refreshing = null;
      });
      this._refreshing = run;
    }
    return this._refreshing;
  }

  async _refreshAll() {
    if (!this.hass) {
      return;
    }
    try {
      const result = await this.hass.callWS({ type: "meshtastic/gateways" });
      this._gateways = result.gateways || [];
      if (!this.isConnected) return;
    } catch (err) {
      // chwilowy brak połączenia: zostawiamy to, co już widać, spróbujemy w następnym cyklu
      console.error("MT_SW: nie udało się pobrać bramek", err);
      return;
    }

    await Promise.all(this._gateways.map((gateway) => this._refreshChannels(gateway.entry_id)));

    const entryId = this._primaryEntryId;
    if (!entryId) {
      return;
    }
    await Promise.all([
      this._ensureNodeSubscription(entryId),
      // zakładka Radio pokazuje wszystkie radia, więc każde dostaje swój wykres
      ...(this._gateways || []).map((g) => this._refreshTimeseries(g.entry_id)),
      this._ensureSubscription(entryId),
      this._refreshConfig(entryId),
    ]);
  }

  async _refreshChannels(entryId) {
    try {
      const result = await this.hass.callWS({ type: "meshtastic/channels", entry_id: entryId });
      this._channels = { ...this._channels, [entryId]: result.channels || [] };
      const { [entryId]: _dropped, ...rest } = this._channelsError;
      this._channelsError = rest;
    } catch (err) {
      console.warn("MT_SW: nie udało się pobrać kanałów", entryId, err);
      this._channelsError = { ...this._channelsError, [entryId]: true };
    }
  }

  /* Zapasowe jednorazowe pobranie listy — używane tylko, gdy subskrypcja
     na żywo się nie uda. */
  async _refreshNodes(entryId) {
    try {
      const result = await this.hass.callWS({ type: "meshtastic/nodes", entry_id: entryId });
      this._nodeMap = new Map((result.nodes || []).map((node) => [node.node_id, node]));
      this._publishNodes();
    } catch (err) {
      console.warn("MT_SW: nie udało się pobrać węzłów", err);
    }
  }

  /* Subskrypcja listy węzłów — odnawiana, gdy zmieni się bramka albo sesja
     połączenia (przeładowanie integracji tworzy nowego klienta). */
  async _ensureNodeSubscription(entryId) {
    const gateway = (this._gateways || []).find((g) => g.entry_id === entryId);
    const session = gateway ? gateway.session || null : null;
    if (
      this._unsubscribeNodes &&
      this._nodeSubEntryId === entryId &&
      this._nodeSubSession === session
    ) {
      return;
    }
    this._unsubscribeNodesNow();
    this._nodeSubEntryId = entryId;
    this._nodeSubSession = session;
    try {
      this._unsubscribeNodes = await this.hass.connection.subscribeMessage(
        (event) => this._onNodesEvent(entryId, event),
        { type: "meshtastic/subscribe_nodes", entry_id: entryId }
      );
    } catch (err) {
      console.warn("MT_SW: subskrypcja węzłów nie powiodła się, pobieram jednorazowo", err);
      this._nodeSubEntryId = null;
      this._nodeSubSession = null;
      await this._refreshNodes(entryId);
    }
  }

  _unsubscribeNodesNow() {
    if (this._unsubscribeNodes) {
      try {
        this._unsubscribeNodes();
      } catch (err) {
        console.debug("MT_SW: odsubskrybowanie węzłów nie powiodło się", err);
      }
    }
    this._unsubscribeNodes = null;
    this._nodeSubEntryId = null;
    this._nodeSubSession = null;
  }

  _onNodesEvent(entryId, event) {
    if (!event || entryId !== this._nodeSubEntryId) {
      return;
    }
    switch (event.kind) {
      case "snapshot":
        this._nodeMap = new Map((event.nodes || []).map((node) => [node.node_id, node]));
        this._linkUp = event.connected !== false;
        this._publishNodes();
        break;
      case "delta":
        for (const node of event.upsert || []) {
          this._nodeMap.set(node.node_id, node);
        }
        for (const nodeId of event.remove || []) {
          this._nodeMap.delete(nodeId);
        }
        this._publishNodes();
        break;
      case "connection":
        this._linkUp = Boolean(event.connected);
        if (event.state === "stopped") {
          // integracja się przeładowuje — ten klient już nie wróci
          this._unsubscribeNodesNow();
          setTimeout(() => this._refresh(), 3000);
        }
        break;
      default:
        break;
    }
  }

  async _loadLna() {
    try {
      const state = await this.hass.callWS({ type: "meshtastic/watch_get", entry_id: this._primaryEntryId, node_id: 0 });
      setLnaGain(state.lna);
    } catch (err) {
      console.error("MT_SW: korekta LNA", err);
    }
  }

  _publishNodes() {
    if (this._lnaEntry !== this._primaryEntryId && this._primaryEntryId) {
      this._lnaEntry = this._primaryEntryId;
      this._loadLna();
    }
    const list = Array.from(this._nodeMap.values(), applyNode);
    const key = (node) => (node.long_name || node.node_hex || "").toLowerCase();
    list.sort((a, b) => key(a).localeCompare(key(b)));
    this._nodes = list;
  }

  _applyNodePatch({ nodeId, patch, removed }) {
    if (nodeId === undefined || nodeId === null) {
      return;
    }
    if (removed) {
      this._nodeMap.delete(nodeId);
    } else {
      const current = this._nodeMap.get(nodeId);
      if (!current) {
        return;
      }
      this._nodeMap.set(nodeId, { ...current, ...(patch || {}) });
    }
    this._publishNodes();
  }

  async _refreshTimeseries(entryId) {
    try {
      const result = await this.hass.callWS({ type: "meshtastic/timeseries", entry_id: entryId });
      this._timeseries = { ...this._timeseries, [entryId]: result.points || [] };
    } catch (err) {
      console.warn("MT_SW: nie udało się pobrać szeregu czasowego", entryId, err);
    }
  }

  /* Konfiguracja zmienia się rzadko i każdy odczyt to round trip do radia,
     więc pobieramy ją raz na wpis, a nie w cyklu odpytywania. */
  async _refreshConfig(entryId) {
    if (this._configEntryId === entryId) {
      return;
    }
    try {
      const result = await this.hass.callWS({ type: "meshtastic/config", entry_id: entryId });
      setSignalPresetFromConfig(result.local_config); // kolory SNR wg presetu bramki, jak w aplikacji
      this._localConfig = result.local_config || {};
      this._moduleConfig = result.module_config || {};
      this._configSchema = result.schema || null;
      this._configError = false;
      this._configEntryId = entryId;
    } catch (err) {
      console.warn("MT_SW: nie udało się pobrać konfiguracji", err);
      this._configError = true;
    }
  }

  /* Historię pobieramy raz, potem utrzymuje ją subskrypcja — odpytywanie
     co 10 s przewijałoby czat pod palcami przy każdym odświeżeniu. */
  async _ensureSubscription(entryId) {
    const session = ((this._gateways || []).find((g) => g.entry_id === entryId) || {}).session || null;
    if (this._subscribedEntryId === entryId && this._messagesSession === session && this._unsubscribe) {
      return;
    }
    this._unsubscribeMessages();
    if (this._messagesEntry !== entryId) {
      this._messagesEntry = entryId;
      this._messages = [];
    }
    if (!this._onReconnect) {
      this._onReconnect = () => this._resync();
      this._readyConnection = this.hass.connection;
      this._readyConnection.addEventListener?.("ready", this._onReconnect);
    }

    try {
      const result = await this.hass.callWS({
        type: "meshtastic/messages",
        entry_id: entryId,
      });
      this._messages = result.messages || [];
      this._read = result.read_state || null;
    } catch (err) {
      console.warn("MT_SW: nie udało się pobrać historii wiadomości", err);
      return;
    }

    try {
      this._unsubscribe = await this.hass.connection.subscribeMessage(
        (event) => this._onStoreEvent(event),
        { type: "meshtastic/subscribe_messages", entry_id: entryId }
      );
      this._subscribedEntryId = entryId;
      this._messagesSession = session;
    } catch (err) {
      console.warn("MT_SW: subskrypcja wiadomości nie powiodła się", err);
    }
  }

  _onStoreEvent(event) {
    if (!event) {
      return;
    }
    if (event.kind === "cleared") {
      this._messages = [];
      return;
    }
    const incoming = event.message;
    if (!incoming) {
      return;
    }
    if (event.kind === "read") {
      this._read = incoming;
      return;
    }
    // usunięte mają zniknąć z otwartego panelu od razu
    if (event.kind === "deleted") {
      this._messages = this._messages.filter((m) => !(m.id === incoming.id && m.ts === incoming.ts));
      return;
    }
    if (event.kind === "conversation_deleted") {
      this._messages = this._messages.filter((m) => conversationKey(m) !== incoming.key);
      return;
    }
    if (event.kind === "sos") {
      return; // alarm i stan SOS obsługuje <mtsw-sos>
    }
    if (event.kind === "outbox") {
      this._outbox = incoming;
      return;
    }
    if (event.kind === "ack") {
      this._messages = this._messages.map((m) =>
        m.id === incoming.id && m.direction === "out" ? { ...m, ...incoming } : m
      );
      return;
    }
    this._messages = [...this._messages, incoming];
  }

  /* Mostek do przeniesionej zakładki ustawień.
     Jej komponenty wołają polecenia pod nazwami z projektu źródłowego
     (meshtastic_ui/...). Tłumaczymy nazwy i kształt odpowiedzi tutaj, żeby
     settings.js i modules.js zostały nietknięte poza przepuszczeniem napisów
     przez PL() — i dały się podmieniać na nowsze ich wydania. */
  /* Ich komponenty ustawień czytają nazwy pól w snake_case (d.modem_preset),
     a nasze MessageToDict zwraca camelCase (modemPreset) — ich backend
     oddawał pierwszą postać. Bez tej konwersji każda sekcja wyglądała na
     pustą, mimo że dane z radia dochodziły poprawnie. */
  _toSnake(value) {
    if (Array.isArray(value)) {
      return value.map((item) => this._toSnake(item));
    }
    if (value && typeof value === "object") {
      const out = {};
      for (const [key, inner] of Object.entries(value)) {
        const snake = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
        out[snake] = this._toSnake(inner);
      }
      return out;
    }
    return value;
  }

  /* Polecenia, po których panel ma pokazać przyczynę porażki (a nie tylko
     "coś poszło nie tak"): zamiast null oddajemy { ok:false, error }. */
  async _softWs(message) {
    try {
      const result = await this.hass.callWS(message);
      return { ok: true, ...result };
    } catch (err) {
      return { ok: false, error: (err && err.message) || String(err), code: err && err.code };
    }
  }

  async _settingsWs(type, data = {}) {
    const entryId = this._primaryEntryId;
    if (!entryId || !this.hass) {
      return null;
    }
    const name = String(type).replace(/^meshtastic_ui\//, "");

    try {
      switch (name) {
        case "get_config": {
          const result = await this.hass.callWS({ type: "meshtastic/config", entry_id: entryId });
          setSignalPresetFromConfig(result.local_config);
          this._localConfig = result.local_config || {};
          this._moduleConfig = result.module_config || {};
          // Ich edytor kanałów czyta config.channels, czego nasza komenda
          // konfiguracji nie zwraca — dokładamy je z osobnej komendy.
          let channels = [];
          try {
            const raw = await this.hass.callWS({ type: "meshtastic/channels", entry_id: entryId });
            channels = (raw.channels || []).map((channel) => ({
              index: channel.index,
              role: channel.role,
              // nazwa z presetu LoRa dla kanału bez własnej nazwy (np. „MediumFast”)
              preset_name: channel.preset_name || "",
              settings: {
                name: channel.name || "",
                psk: channel.psk || "",
                uplink_enabled: Boolean(channel.uplink_enabled),
                downlink_enabled: Boolean(channel.downlink_enabled),
                use_aead: Boolean(channel.use_aead),
                // is_muted też — bez niego zapis kanału po cichu zdejmował wyciszenie
                module_settings: {
                  position_precision: channel.position_precision ?? 0,
                  is_muted: Boolean(channel.is_muted),
                },
              },
            }));
          } catch (err) {
            console.warn("MT_SW: nie udało się pobrać kanałów", err);
          }
          // Sekcja Użytkownik czyta config.owner, którego nasza komenda
          // konfiguracji nie zwraca — bramka ma tę informację w gateway
          // node (patrz ws_gateways), więc czytamy ją stamtąd.
          const gateway = (this._gateways || []).find((g) => g.entry_id === entryId);
          return {
            local_config: this._toSnake(result.local_config || {}),
            module_config: this._toSnake(result.module_config || {}),
            channels,
            files: result.files || [],
            owner: {
              id: gateway?.node_hex || "",
              hwModel: gateway?.hw_model || "",
              longName: gateway?.long_name || "",
              shortName: gateway?.short_name || "",
              isLicensed: Boolean(gateway?.is_licensed),
              isUnmessagable: Boolean(gateway?.is_unmessagable),
            },
          };
        }
        case "set_config": {
          // Ich komponenty podają samą nazwę sekcji, więc grupę rozpoznajemy
          // po tym, w której części konfiguracji ta sekcja występuje.
          const group = Object.prototype.hasOwnProperty.call(this._localConfig || {}, data.section)
            ? "local"
            : "module";
          // Radio przyjmuje nazwy pól w camelCase, a ich formularz oddaje je
          // w snake_case — zamieniamy z powrotem przed zapisem.
          const values = {};
          for (const [key, value] of Object.entries(data.values || {})) {
            values[key.replace(/_([a-z0-9])/g, (_m, c) => c.toUpperCase())] = value;
          }
          await this.hass.callWS({
            type: "meshtastic/set_config",
            entry_id: entryId,
            group,
            section: data.section,
            values,
          });
          this._configEntryId = null;
          this._toast(
            !SECTIONS_WITHOUT_REBOOT.has(data.section)
              ? t(this.hass, "settings.saved_reboot")
              : t(this.hass, "settings.saved")
          );
          return { success: true };
        }
        case "set_owner":
          await this.hass.callWS({
            type: "meshtastic/set_owner",
            entry_id: entryId,
            long_name: data.long_name ?? data.longName ?? "",
            short_name: data.short_name ?? data.shortName ?? "",
            is_licensed: Boolean(data.is_licensed ?? data.isLicensed),
            // pomijamy, gdy panel go nie podał — wtedy radio zostawia dotychczasową wartość
            ...(data.is_unmessagable === undefined && data.isUnmessagable === undefined
              ? {}
              : { is_unmessagable: Boolean(data.is_unmessagable ?? data.isUnmessagable) }),
          });
          return { success: true };
        case "mtsw_config":
          return this._softWs({ type: "meshtastic/mtsw_config", entry_id: entryId, ...data });
        case "set_channel":
          await this.hass.callWS({
            type: "meshtastic/set_channel",
            entry_id: entryId,
            channel: data.channel || data,
          });
          this._toast(t(this.hass, "settings.channel_saved"));
          return { success: true };
        case "reorder_channels":
          await this.hass.callWS({ type: "meshtastic/reorder_channels", entry_id: entryId, order: data.order });
          this._toast(t(this.hass, "settings.channel_saved"));
          return { success: true };
        case "device_action":
          await this.hass.callWS({
            type: "meshtastic/device_action",
            entry_id: entryId,
            // ich nazwy akcji różnią się od naszych
            action: DEVICE_ACTIONS[data.action] || data.action,
          });
          return { success: true };
        case "storage_stats": {
          const stats = await this.hass.callWS({ type: "meshtastic/storage_stats", entry_id: entryId });
          return { success: true, ...stats, nodes: (this._nodes || []).length };
        }
        case "retention_set": {
          await this.hass.callWS({
            type: "meshtastic/retention_set",
            entry_id: entryId,
            retention_days: data.retention_days,
          });
          return { success: true };
        }
        case "own_interval_set": {
          await this.hass.callWS({ type: "meshtastic/own_interval_set", entry_id: entryId, minutes: data.minutes });
          return { success: true };
        }
        case "clear_messages":
        case "clear_nodes":
        case "clear_all": {
          await this.hass.callWS({
            type: "meshtastic/storage_clear",
            entry_id: entryId,
            kind: name.replace("clear_", ""),
          });
          await this._refresh();
          return { success: true };
        }
        case "node_names": {
          const names = {};
          const longNames = {};
          for (const node of this._nodes || []) {
            if (node.short_name) {
              names[node.node_id] = node.short_name;
            }
            if (node.long_name) {
              longNames[node.node_id] = node.long_name;
            }
          }
          return { ok: true, names, long_names: longNames };
        }
        case "sniffer_state":
          return this._softWs({ type: "meshtastic/sniffer_state", entry_id: entryId, force: Boolean(data.force) });
        case "sniffer_set":
          return this._softWs({ type: "meshtastic/sniffer_set", entry_id: entryId, enabled: Boolean(data.enabled) });
        case "sniffer_log":
          return this._softWs({ ...data, type: "meshtastic/sniffer_log", entry_id: entryId, since: data.since || 0 });
        case "sniffer_clear":
          return this._softWs({ type: "meshtastic/sniffer_clear", entry_id: entryId });
        case "sniffer_mqtt_set":
          return this._softWs({ type: "meshtastic/sniffer_mqtt_set", entry_id: entryId, enabled: Boolean(data.enabled) });
        case "debug_logs_status":
        case "debug_logs_list":
        case "debug_logs_index":
        case "debug_logs_get":
        case "sniffer_query":
        case "sniffer_entries":
        case "log_capacity_get":
        case "log_capacity_set":
        case "debug_logs_clear":
        case "debug_logs_collect":
        case "debug_logs_firmware_api":
        case "debug_logs_capture_debug":
          return this._softWs({ ...data, type: `meshtastic/${name}`, entry_id: entryId });
        case "ota_status":
        case "ota_start":
        case "ota_fetch":
        case "ota_catalog":
        case "ota_delete":
        case "link_pause":
        case "link_resume":
        case "device_backup":
        case "play_ringtone":
          return this._softWs({ ...data, type: `meshtastic/${name}`, entry_id: entryId });
        case "ui_settings":
          return this._softWs({ type: "meshtastic/ui_settings" });
        case "ui_settings_set":
          return this._softWs({ type: "meshtastic/ui_settings_set", settings: data.settings || {} });
        case "nodedb_status":
          return this._softWs({ type: "meshtastic/nodedb_status", entry_id: entryId });
        case "nodedb_preview":
        case "nodedb_clean":
          return this._softWs({
            type: `meshtastic/${name}`,
            entry_id: entryId,
            inactive_days: data.inactive_days || 0,
            kind: data.kind || "all",
          });
        case "nodedb_auto_set":
          return this._softWs({
            type: "meshtastic/nodedb_auto_set",
            entry_id: entryId,
            enabled: Boolean(data.enabled),
            inactivity_days: data.inactivity_days,
            interval_days: data.interval_days,
          });
        default:
          console.warn("MT_SW: nieobsługiwane polecenie ustawień", name);
          return null;
      }
    } catch (err) {
      console.error("MT_SW: polecenie ustawień nie powiodło się", name, err);
      // Wcześniej błąd znikał po cichu — przycisk „Zapisz” po prostu przestawał
      // się kręcić i nie było wiadomo, że radio niczego nie przyjęło.
      if (name.startsWith("set_") || name === "device_action") {
        this._toast(t(this.hass, "settings.save_failed"));
      }
      return { success: false, error: (err && err.message) || String(err) };
    }
  }

  _toast(message) {
    this.dispatchEvent(new CustomEvent("hass-notification", { detail: { message }, bubbles: true, composed: true }));
  }

  /* Z okna przycisku SOS prosto do ustawień SOS w Funkcjach MT_SW. */
  async _openSosSettings() {
    mtswNav.back = true;
    mtswNav.page = "sos";
    this._fromMtsw = false;
    if (this._activeTab === "settings") {
      await this._resetTab();
    } else {
      this._selectTab("settings");
    }
  }

  _onGoto(e) {
    const where = (e.detail && e.detail.where) || "";
    const [kind, name] = where.split(":");
    if (kind === "sos-test") {
      this.renderRoot.querySelector("mtsw-sos")?.testAlarm(name);
      return;
    }
    if (kind === "sos-start") {
      this.renderRoot.querySelector("mtsw-sos")?.startNow();
      return;
    }
    if (kind === "sos-settings") {
      this._openSosSettings();
      return;
    }
    this._fromMtsw = mtswNav.back;
    if (kind === "map") {
      this._mapTool = name;
      this.requestUpdate();
      this._selectTab("map");
    } else if (kind === "tab") {
      this._mapTool = undefined;
      this._selectTab(name);
    }
  }

  /* Drugie kliknięcie w otwartą zakładkę: widok od nowa, od góry. */
  async _resetTab() {
    this._mapTool = undefined;
    this._traceView = null;
    this._blank = true;
    this.requestUpdate();
    await this.updateComplete;
    this._blank = false;
    this.requestUpdate();
    await this.updateComplete;
    this._scrollAllUp();
  }

  /* Na telefonie przewija się nie okno, tylko któryś z kontenerów Home Assistanta: idziemy w górę przez wszystkie. */
  _scrollAllUp() {
    let el = this.renderRoot.querySelector(".layout");
    while (el) {
      if (el.scrollTop) el.scrollTop = 0;
      el.shadowRoot?.querySelectorAll("*").forEach((child) => {
        if (child.scrollTop) child.scrollTop = 0;
      });
      el = el.assignedSlot || el.parentElement || el.getRootNode?.().host;
    }
    window.scrollTo(0, 0);
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  }

  _selectTab(tab) {
    if (tab === this._activeTab) {
      return;
    }
    this._activeTab = tab;
    const base = `/${this.panel && this.panel.url_path ? this.panel.url_path : "meshtastic"}`;
    history.pushState(null, "", `${base}/${tab}`);
    window.dispatchEvent(new CustomEvent("location-changed"));
  }

  _renderTab() {
    const entryId = this._primaryEntryId;

    switch (this._activeTab) {
      case "messages":
        return html`<mesh-messages-tab
          .hass=${this.hass}
          .entryId=${entryId}
          .messages=${this._messages}
          .unread=${this._read}
          .nodes=${this._nodes}
          .channels=${entryId ? this._channels[entryId] || [] : []}
          .selectKey=${this._dmKey || null}
          .outboxEvent=${this._outbox || null}
        ></mesh-messages-tab>`;
      case "nodes":
        return html`<mesh-nodes-tab
          .hass=${this.hass}
          .entryId=${entryId}
          .nodes=${this._nodes}
          .openNodeId=${this._openNodeId ?? null}
          @mtsw-node-opened=${() => (this._openNodeId = null)}
          .firmware=${((this._gateways || []).find((g) => g.entry_id === entryId) || {}).firmware_version}
        ></mesh-nodes-tab>`;
      case "health":
        return html`<mtsw-health-tab .hass=${this.hass} .entryId=${entryId} .nodes=${this._nodes}></mtsw-health-tab>`;
      case "map":
        return html`<mesh-map-tab
          .hass=${this.hass}
          .nodes=${this._nodes}
          .entryId=${entryId}
          .traceroute=${this._traceView}
          .openTool=${this._mapTool}
        ></mesh-map-tab>`;
      case "settings":
        return entryId
          ? html`<mesh-settings-tab
              .firmware=${((this._gateways || []).find((g) => g.entry_id === entryId) || {}).firmware_version}
              .hass=${this.hass}
              .entryId=${entryId}
              .wsCommand=${(type, data) => this._settingsWs(type, data)}
            ></mesh-settings-tab>`
          : html`<div class="tab-placeholder">${t(this.hass, "common.loading")}</div>`;
      case "radio":
      default:
        return html`<mtsw-radio-tab
          .hass=${this.hass}
          .gateways=${this._gateways.map(applyNode)}
          .channels=${this._channels}
          .channelsError=${this._channelsError}
          .timeseries=${this._timeseries}
        ></mtsw-radio-tab>`;
    }
  }

  /* Stan łącza i warstwy statystyk — pływający pasek, żeby nie zmieniać
     wysokości zakładek (--mtsw-tab-height). */
  _renderStatusBanner() {
    const entryId = this._primaryEntryId;
    const gateway = (this._gateways || []).find((g) => g.entry_id === entryId);
    if (!gateway) {
      return "";
    }
    const linkUp = this._linkUp === null ? gateway.connected !== false : this._linkUp;
    const lines = [];
    if (!linkUp) {
      lines.push(t(this.hass, "panel.link_down"));
    }
    if (gateway.stats_ok === false) {
      lines.push(t(this.hass, "panel.stats_degraded"));
    }
    if (!lines.length) {
      return "";
    }
    return html`<div class="status-banner ${linkUp ? "warn" : "error"}">
      ${lines.map((line) => html`<div>${line}</div>`)}
    </div>`;
  }

  render() {
    const unreadTotal = [...unreadCounts(this._messages, this._read).values()].reduce((sum, n) => sum + n, 0);
    if (!this.hass) {
      return html``;
    }
    return html`
      <ha-top-app-bar-fixed>
        <ha-menu-button slot="navigationIcon" .hass=${this.hass} .narrow=${this.narrow}></ha-menu-button>
        <div slot="title">${t(this.hass, "panel.title")}</div>
        ${this._gateways.length > 1
          ? html`<select
              slot="actionItems"
              class="gateway-select"
              @change=${(e) => {
                this._selectedEntryId = e.target.value;
                try {
                  localStorage.setItem("mtsw-selected-gateway", e.target.value);
                } catch (err) {
                  console.debug("MT_SW: nie można zapamiętać wybranego radia", err);
                }
                this._refresh();
              }}
            >
              ${this._gateways.map(
                (gateway) => html`<option
                  value=${gateway.entry_id}
                  ?selected=${gateway.entry_id === this._primaryEntryId}
                >
                  ${gateway.long_name || gateway.title}
                </option>`
              )}
            </select>`
          : ""}
        <mtsw-help slot="actionItems" .hass=${this.hass} .tab=${this._activeTab}></mtsw-help>
        <mtsw-sos
          slot="actionItems"
          .hass=${this.hass}
          .gateways=${this._gateways.map(applyNode)}
          .entryId=${this._primaryEntryId}
          .channels=${this._channels[this._primaryEntryId] || []}
          .nodes=${this._nodes}
          .tab=${this._activeTab}
        ></mtsw-sos>
        <ha-icon-button
          slot="actionItems"
          .label=${t(this.hass, "common.refresh")}
          @click=${() => this._refresh()}
        >
          <ha-icon icon="mdi:refresh"></ha-icon>
        </ha-icon-button>

        <div class="layout">
        <div class="tab-bar">
          ${this._fromMtsw && this._activeTab !== "settings"
            ? html`<button
                class="tab active"
                @click=${() => {
                  this._fromMtsw = false;
                  this._selectTab("settings");
                }}
              >← Funkcje MT_SW</button>`
            : ""}
          ${TABS.map(
            (tab) => html`
              <button
                class="tab ${tab === this._activeTab ? "active" : ""}"
                @click=${() => {
                  this._fromMtsw = false;
                  if (tab === this._activeTab) this._resetTab();
                  else this._selectTab(tab);
                }}
              >
                <span class="tab-icon">
                  <ha-icon icon=${TAB_ICONS[tab]}></ha-icon>
                  ${tab === "messages" ? unreadBadge(unreadTotal) : ""}
                </span>
                <span>${t(this.hass, `tab.${tab}`)}</span>
              </button>
            `
          )}
        </div>

        <div class="layout-content">${this._blank || !this._prefsReady ? "" : this._renderTab()}</div>
        </div>
        <div class="tab-spacer"></div>
        ${this._renderStatusBanner()}
      </ha-top-app-bar-fixed>
    `;
  }

  static get styles() {
    return [unreadBadgeStyles, css`
      /* Kolory i zaokrąglenia jak w aplikacji; dziedziczą je wszystkie zakładki. */
      :host {
        --primary-color: #9a6f00;
        --text-primary-color: #ffffff;
        --primary-background-color: #f5f6fa;
        --secondary-background-color: #ecedf3;
        --card-background-color: #ffffff;
        --ha-card-background: #ffffff;
        --ha-card-border-radius: 16px;
        --mdc-theme-primary: #9a6f00;
        background: var(--primary-background-color);
      }
      :host([dark]) {
        --primary-color: #ecb31c;
        --text-primary-color: #3a2c00;
        --primary-background-color: #131313;
        --secondary-background-color: #2a2a31;
        --card-background-color: #1f1f24;
        --ha-card-background: #1f1f24;
        --mdc-theme-primary: #ecb31c;
      }
      :host {
        display: block;
        height: 100%;
        /* Wysokość obszaru zakładki, liczona z nagłówka Home Assistanta
           i naszego paska zakładek, zamiast zgadywanej stałej. Definiowana
           tutaj, bo własności niestandardowe dziedziczą się przez granicę
           shadow DOM — sięga więc każdej zakładki, także mapy, która
           renderuje do light DOM. */
        /* Te same odstępy bezpieczne, które odejmuje ha-top-app-bar-fixed
           (wycięcie i pasek gestów na iPhonie) — bez nich zakładka była o
           nie dłuższa niż widoczny obszar. Gdzie ich nie ma, wynoszą 0. */
        --mtsw-tab-height: calc(
          100dvh - var(--header-height, 56px) - var(--safe-area-inset-top, 0px) -
            var(--safe-area-inset-bottom, 0px) - 49px
        );
        background: var(--primary-background-color);
        color: var(--primary-text-color);
      }

      .tab-bar {
        display: flex;
        gap: 4px;
        padding: 0 16px;
        border-bottom: 1px solid var(--divider-color);
        background: var(--card-background-color);
        overflow-x: auto;
      }

      .tab {
        appearance: none;
        background: none;
        border: none;
        border-bottom: 3px solid transparent;
        border-radius: 12px 12px 0 0;
        padding: 14px 16px;
        font-family: inherit;
        font-size: 14px;
        font-weight: 500;
        color: var(--secondary-text-color);
        cursor: pointer;
        white-space: nowrap;
      }

      .tab:hover {
        color: var(--primary-text-color);
      }

      .tab ha-icon {
        --mdc-icon-size: 18px;
        margin-inline-end: 6px;
      }

      .tab-icon {
        position: relative;
      }

      .tab-icon .unread-badge {
        position: absolute;
        top: -8px;
        inset-inline-end: -4px;
      }

      .tab-spacer {
        display: none;
      }

      /* Na telefonie zakładki są na dole, jak w aplikacji. */
      @media (max-width: 640px) {
        :host {
          --mtsw-tab-height: calc(
            100dvh - var(--header-height, 56px) - var(--safe-area-inset-top, 0px) -
              var(--safe-area-inset-bottom, 0px) - 58px
          );
        }
        .tab-bar {
          position: fixed;
          left: 0;
          right: 0;
          bottom: 0;
          z-index: 6;
          gap: 0;
          height: 58px;
          box-sizing: content-box;
          padding: 0 2px var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px));
          border-bottom: none;
          border-top: 1px solid var(--divider-color);
        }
        .tab {
          flex: 1 0 auto;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 2px;
          padding: 4px 6px;
          font-size: 11px;
          border: none;
          border-radius: 16px;
          margin: 3px 0;
        }
        .tab ha-icon {
          --mdc-icon-size: 22px;
          margin: 0;
        }
        .tab-spacer {
          display: block;
          height: 58px;
        }
        .status-banner {
          bottom: calc(72px + env(safe-area-inset-bottom, 0px));
        }
      }

      /* Na komputerze menu z boku, jak w aplikacji. */
      @media (min-width: 900px) {
        :host {
          --mtsw-tab-height: calc(
            100dvh - var(--header-height, 56px) - var(--safe-area-inset-top, 0px) -
              var(--safe-area-inset-bottom, 0px)
          );
        }
        .layout {
          display: flex;
          align-items: flex-start;
        }
        .layout-content {
          flex: 1;
          min-width: 0;
        }
        .tab-bar {
          position: sticky;
          top: 0;
          flex: none;
          flex-direction: column;
          box-sizing: border-box;
          width: 96px;
          height: var(--mtsw-tab-height);
          padding: 8px 6px;
          gap: 6px;
          overflow-y: auto;
          border-bottom: none;
          border-right: 1px solid var(--divider-color);
        }
        .tab {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
          padding: 10px 4px;
          border: none;
          border-radius: 16px;
          font-size: 12px;
          white-space: normal;
          text-align: center;
        }
        .tab ha-icon {
          --mdc-icon-size: 24px;
          margin: 0;
        }
      }

      .tab-placeholder {
        padding: 24px 16px;
        color: var(--secondary-text-color);
        font-size: 14px;
      }

      .tab.active {
        background: var(--secondary-background-color);
        color: var(--primary-color);
        border-bottom-color: var(--primary-color);
      }

      .status-banner {
        position: fixed;
        left: 50%;
        bottom: calc(16px + env(safe-area-inset-bottom, 0px));
        transform: translateX(-50%);
        z-index: 5;
        max-width: min(560px, calc(100vw - 32px));
        padding: 10px 16px;
        border-radius: 12px;
        font-size: 13px;
        line-height: 1.4;
        color: var(--text-primary-color, #fff);
        background: var(--warning-color, #ff9800);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
        pointer-events: none;
      }

      .status-banner.error {
        background: var(--error-color, #db4437);
      }

      .gateway-select {
        margin-inline-end: 8px;
        padding: 6px 8px;
        border-radius: 8px;
        border: 1px solid var(--divider-color);
        background: var(--card-background-color);
        color: var(--primary-text-color);
        font-family: inherit;
        font-size: 13px;
      }
    `];
  }
}

if (!customElements.get("meshtastic-frontend")) {
  customElements.define("meshtastic-frontend", MeshtasticPanel);
}

/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Zdrowie sieci jak w aplikacji: siedem zakładek metryk (Zasilanie, Sygnał, Eter, Środowisko, Zasoby,
 * Ruch, Sąsiedzi), lista węzłów z oceną i małym wykresem, a po kliknięciu węzła duże wykresy
 * z wyborem zakresu czasu oraz minimum, maksimum i ostatnią wartością.
 */

import { restoreView, saveView, share } from "./shared-prefs.js";
import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import "./chart.js";
import { t } from "./i18n.js";
import { signalBadge, signalLevel } from "./signal-quality.js";
import { applyPoints, nodePrefs, setNodeText, swapBattery } from "./display-prefs.js";
import { renderMetricInfo, metricInfoStyles } from "./metric-info.js";
import { csvSafe } from "./planner/planner-format.js";
import { aqiChart, buildTelemetryCharts, combineCharts } from "./telemetry-charts.js";
import { buildResourceRows, buildResourceCharts } from "./stats-history.js";
import { buildSignalCharts, signalViews, signalEntries, renderSignalList, signalCsvRows, signalListStyles } from "./signal-screen.js";
import { renderMetricCards, metricCardStyles } from "./metric-cards.js";
import { ratePoints, toReadings, trafficIntervals, trafficStats } from "./traffic.js";
import { trafficUnit, UNIT_EVENT } from "./traffic-views.js";

const H = 3600e3;
const D = 24 * H;

/* kinds: klucz historii dla wykresów -> rodzaj serii w magazynie */
export const METRICS = [
  { id: "power", pl: "Zasilanie", en: "Power", charts: ["battery", "voltage", "current"], kinds: { device: "device_metrics", environment: "environment_metrics", power: "power_metrics" } },
  { id: "signal", pl: "Sygnał", en: "Signal", charts: ["snr", "rssi", "noise"], kinds: { signal: "signal", stats: "local_stats" } },
  { id: "ether", pl: "Eter", en: "Airtime", charts: ["airtime"], kinds: { device: "device_metrics" } },
  { id: "environment", pl: "Środowisko", en: "Environment", charts: ["temperature", "humidity", "pressure"], kinds: { environment: "environment_metrics" } },
  { id: "resources", pl: "Zasoby", en: "Resources", kinds: { stats: "local_stats", extended: "local_stats_extended", host: "host_metrics" } },
  { id: "traffic", pl: "Ruch", en: "Traffic", kinds: { stats: "local_stats" } },
  { id: "neighbors", pl: "Sąsiedzi", en: "Neighbors", kinds: { neighbors: "neighbor_count" } },
];

const RANGES = [
  ["1 h", H],
  ["24 h", D],
  ["2 dni", 2 * D],
  ["7 dni", 7 * D],
  ["2 tyg.", 14 * D],
  ["30 dni", 30 * D],
  ["Wszystko", null],
];

const ACTIVITY = [
  ["any", 0],
  ["1 h", H],
  ["6 h", 6 * H],
  ["24 h", D],
  ["2 dni", 2 * D],
  ["7 dni", 7 * D],
  ["30 dni", 30 * D],
];

const TRAFFIC_SERIES = [
  { key: "rx", labelKey: "nodes.packets.rx", color: "#4FC3F7" },
  { key: "tx", labelKey: "nodes.packets.tx", color: "#F5C839" },
  { key: "dupe", labelKey: "nodes.packets.rx_dupe", color: "#9575CD" },
  { key: "relay", labelKey: "nodes.packets.tx_relay", color: "#81C784" },
  { key: "bad", labelKey: "nodes.packets.rx_bad", color: "#FF8A65" },
];

const TEXT = {
  pl: { search: "Szukaj węzła", sort_value: "Wg wartości", sort_heard: "Wg ostatnio słyszanych", back: "Wróć", empty: "Brak węzłów.", nodata: "Brak danych", min: "min", max: "maks", last: "ostatnio", chart_empty: "Za mało danych na wykres w tym zakresie.", powered: "zasilanie", sort: "Sortowanie", f_activity: "Aktywność", f_any: "Wszystkie", f_fav: "Ulubione", f_fav_only: "Tylko ulubione", f_fav_no: "Bez ulubionych", f_hops: "Odległość", f_hops_all: "Dowolna", f_hops_0: "Bezpośrednio", f_hops_1: "1 skok", f_hops_2: "2 skoki", f_hops_3: "3+ skoków", f_group: "Grupa", f_group_all: "Wszystkie węzły", f_pos: "Tylko z pozycją", f_nomqtt: "Bez MQTT", f_ign: "Ukryj ignorowane", f_reset: "Wyczyść filtry", f_favtop: "Ulubione na górze", shown: "Pokazano", of: "z" },
  en: { search: "Search node", sort_value: "By value", sort_heard: "By last heard", back: "Back", empty: "No nodes.", nodata: "No data", min: "min", max: "max", last: "latest", chart_empty: "Not enough data for a chart in this range.", powered: "powered", sort: "Sorting", f_activity: "Activity", f_any: "All", f_fav: "Favorites", f_fav_only: "Favorites only", f_fav_no: "Without favorites", f_hops: "Distance", f_hops_all: "Any", f_hops_0: "Direct", f_hops_1: "1 hop", f_hops_2: "2 hops", f_hops_3: "3+ hops", f_group: "Group", f_group_all: "All nodes", f_pos: "With position only", f_nomqtt: "Hide MQTT", f_ign: "Hide ignored", f_reset: "Clear filters", f_favtop: "Favorites on top", shown: "Shown", of: "of" },
};

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/* Progi ocen jak w aplikacji (NetworkHealthLevel.kt). Zakładki bez progów: są dane = dobrze. */
function levelOf(metric, v) {
  if (!isNum(v)) return "";
  const step = (good, medium, bad) => (v >= good ? "good" : v >= medium ? "ok" : v >= bad ? "bad" : "critical");
  switch (metric) {
    case "power": return step(50, 20, 5);
    case "signal": return signalLevel(v);
    case "ether": return v < 15 ? "good" : v < 25 ? "ok" : v < 40 ? "bad" : "critical";
    case "neighbors": return v >= 3 ? "good" : v >= 2 ? "ok" : v >= 1 ? "bad" : "critical";
    default: return "good";
  }
}

/* Stany i kolory jak w aplikacji. */
const STATES = [
  { id: "good", color: "var(--primary-color)", pl: "Dobrze", en: "Good" },
  { id: "ok", color: "#f4212e", pl: "Średnio", en: "Fair" },
  { id: "bad", color: "#b03cff", pl: "Źle", en: "Bad" },
  { id: "critical", color: "var(--primary-text-color)", pl: "Bardzo źle", en: "Very bad" },
  { id: "", color: "#4ea1ff", pl: "Brak danych", en: "No data" },
];
const stateOf = (id) => STATES.find((s) => s.id === id) || STATES[4];
const CHART_LEVEL = { battery: "power", snr: "signal", airtime: "ether" };
const TAB_ICON = { power: "mdi:battery-outline", signal: "mdi:signal-cellular-outline", ether: "mdi:signal", environment: "mdi:thermometer", resources: "mdi:chip", traffic: "mdi:swap-vertical", neighbors: "mdi:account-group" };
const TYPES = [["line", "Linia", "Line"], ["gauge", "Zegar", "Gauge"], ["bars", "Słupki", "Bars"], ["heat", "Mapa cieplna", "Heatmap"]];

/* Widoki w szczegółach węzła. Bez listy "charts" pokazujemy wszystkie wykresy z podanych źródeł. */
const EMBEDDED = [
  { id: "device", pl: "Metryka urządzenia", en: "Device metrics", charts: ["battery", "voltage", "airtime"], kinds: { device: "device_metrics" } },
  { id: "environment", pl: "Środowisko", en: "Environment", kinds: { environment: "environment_metrics" } },
  { id: "air", pl: "Jakość powietrza", en: "Air quality", kinds: { air: "air_quality_metrics" } },
  { id: "pax", pl: "PAX", en: "PAX", kinds: { pax: "paxcounter" } },
  { id: "signal", pl: "Jakość sygnału", en: "Signal quality", kinds: { signal: "signal", stats: "local_stats", extended: "local_stats_extended" } },
  { id: "power", pl: "Zasilanie (kanały)", en: "Power channels", charts: ["voltage", "current"], kinds: { power: "power_metrics" } },
];
/* Układ wykresów w szczegółach węzła: połączone albo pojedyncze; zapamiętany w tej przeglądarce. */
const LAYOUT_KEY = "mtsw-chart-layout";
const savedSingle = () => {
  try {
    return localStorage.getItem(LAYOUT_KEY) === "single";
  } catch (err) {
    return false;
  }
};

const metricById = (id, embed) =>
  (embed && EMBEDDED.find((m) => m.id === id)) || METRICS.find((m) => m.id === id) || EMBEDDED.find((m) => m.id === id);

/* Ekran metryk w szczegółach węzła, układ jak w aplikacji: pasek tytułu, filtry, wykres u góry,
   pod nim przewijana lista odczytów. Te same style ma zakładka Węzły (sąsiedzi, trasy, pozycje). */
export const screenStyles = css`
  @media (min-width: 1000px) { .screen .mi-back { position: absolute; } }
  .screen { position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; color: var(--primary-text-color); }
  .screen-bar { display: flex; align-items: center; gap: 2px; padding: 8px 8px 4px; flex: none; }
  .screen-title { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 0 6px; }
  .screen-title b { font-size: 19px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .screen-title small { font-size: 12px; color: var(--secondary-text-color); }
  .icon-btn { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border: none; border-radius: 50%; background: none; color: var(--primary-text-color); cursor: pointer; }
  .icon-btn:disabled { opacity: 0.4; }
  .screen-controls { flex: none; padding: 0 12px; }
  .screen-controls .bar, .screen-controls .range-bar { display: flex; flex-wrap: nowrap; overflow-x: auto; gap: 8px; margin: 4px 0 8px; }
  .screen-controls .range-chip { flex: none; white-space: nowrap; }
  .screen-chart { flex: 0 1 auto; max-height: 45%; min-height: 0; overflow-y: auto; padding: 0 12px; }
  .screen.expanded .screen-chart { flex: 1; max-height: none; }
  .screen-list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 8px 12px; }
  .screen.expanded .screen-list { display: none; }
  .screen-bottom { flex: none; display: flex; justify-content: center; gap: 8px; padding: 8px 12px; border-top: 1px solid var(--divider-color); }
`;

/* Filtry i sortowanie pamiętane na wszystkich urządzeniach. */
const VIEW_FIELDS = ["_type", "_sort", "_range", "_act", "_fav", "_hops", "_pos", "_nomqtt", "_ign", "_favTop", "_problems"];

class MtswHealthMetrics extends LitElement {
  static get properties() {
    return {
      embed: { attribute: false },
      _type: { state: true },
      _problems: { state: true },
      _more: { state: true },
      hass: { type: Object },
      entryId: { type: String },
      nodes: { type: Array },
      metric: { type: String },
      _metric: { type: String },
      _search: { type: String },
      _sort: { type: String },
      _series: { type: Object },
      _detail: { type: Object },
      _hist: { type: Object },
      _range: { type: Number },
      _act: { type: Number },
      _fav: { type: String },
      _hops: { type: String },
      _group: { type: String },
      _groups: { type: Object },
      _pos: { type: Boolean },
      _nomqtt: { type: Boolean },
      _ign: { type: Boolean },
      _favTop: { type: Boolean },
      _loading: { type: Boolean },
      _days: { state: true },
      _ownMinutes: { state: true },
      _info: { state: true },
      _sel: { state: true },
      _field: { state: true },
      _expanded: { state: true },
      _envPower: { state: true },
      _single: { state: true },
      _channel: { state: true },
      _asked: { state: true },
    };
  }

  constructor() {
    super();
    this._type = "line";
    this._field = null;
    this._envPower = null;
    this._single = savedSingle();
    this._channel = null;
    this._problems = false;
    this._more = false;
    this.nodes = [];
    this._metric = "power";
    this._search = "";
    this._sort = "value";
    this._series = {};
    this._detail = null;
    this._hist = null;
    this._range = 3;
    this._act = 0;
    this._fav = "all";
    this._hops = "all";
    this._group = "";
    this._groups = {};
    this._pos = false;
    this._nomqtt = false;
    this._ign = true;
    this._favTop = true;
    this._loading = false;
    this._timer = null;
    restoreView(this, "metrics", VIEW_FIELDS);
  }

  connectedCallback() {
    super.connectedCallback();
    this._loadSeries();
    this._loadGroups();
    this._timer = setInterval(() => this._loadSeries(), 60000);
    // przełączniki w oknie informacji zmieniają wskazania — wczytaj historię od nowa
    // przełączniki węzła działają od razu: przeliczamy pobrane już dane, bez ponownego pobierania
    this._onPrefs = () => {
      if (this._detail && this._hist) this._hist = this._applyPrefs(this._detail, this._raw);
      this.requestUpdate();
    };
    window.addEventListener("mtsw-display-prefs", this._onPrefs);
    // korektę LNA nakłada serwer, więc po jej zmianie pobieramy historię od nowa
    this._onLna = () => this._detail && this._open(this._detail);
    window.addEventListener("mtsw-lna", this._onLna);
    this._onUnit = () => this.requestUpdate();
    window.addEventListener(UNIT_EVENT, this._onUnit);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearInterval(this._timer);
    window.removeEventListener("mtsw-display-prefs", this._onPrefs);
    window.removeEventListener("mtsw-lna", this._onLna);
    window.removeEventListener(UNIT_EVENT, this._onUnit);
  }

  _tr(key) {
    const lang = (this.hass && this.hass.language) || "pl";
    return (TEXT[lang.startsWith("pl") ? "pl" : "en"] || TEXT.pl)[key] || key;
  }

  _label(m) {
    return ((this.hass && this.hass.language) || "pl").startsWith("pl") ? m.pl : m.en;
  }

  async _loadGroups() {
    try {
      const r = await this.hass.callWS({ type: "meshtastic/ui_settings" });
      this._groups = { ...((r && r.settings && r.settings.area_groups) || {}), ...((r && r.settings && r.settings.node_groups) || {}) };
    } catch (err) {
      console.warn("MT_SW: grupy węzłów", err);
    }
  }

  _resetFilters() {
    this._search = "";
    this._act = 0;
    this._fav = "all";
    this._hops = "all";
    this._group = "";
    this._pos = false;
    this._nomqtt = false;
    this._ign = true;
  }

  _passes(n) {
    if (this._act) {
      const ms = ACTIVITY[this._act][1];
      if (!n.last_heard || Date.now() - n.last_heard * 1000 > ms) return false;
    }
    if (this._fav === "fav" && !n.is_favorite) return false;
    if (this._fav === "nofav" && n.is_favorite) return false;
    if (this._hops !== "all") {
      const h = n.hops_away;
      if (typeof h !== "number") return false;
      if (this._hops === "3" ? h < 3 : h !== Number(this._hops)) return false;
    }
    if (this._group && this._groups[this._group] && !this._groups[this._group].includes(n.node_id)) return false;
    if (this._pos && typeof n.latitude !== "number") return false;
    if (this._nomqtt && n.via_mqtt) return false;
    if (this._ign && n.is_ignored) return false;
    return true;
  }

  async _loadSeries() {
    if (!this.hass || !this.entryId) return;
    const metric = this._metric;
    try {
      const r = await this.hass.callWS({ type: "meshtastic/health_series", entry_id: this.entryId, metric, days: 7 });
      if (metric === this._metric) this._series = (r && r.nodes) || {};
    } catch (err) {
      console.warn("MT_SW: zdrowie sieci", err);
      this._series = {};
    }
  }

  /* Powrót z węzła do listy (ponowne kliknięcie otwartej zakładki). */
  reset() {
    this._detail = null;
    this._hist = null;
  }

  async _loadRetention() {
    try {
      const r = await this.hass.callWS({ type: "meshtastic/storage_stats", entry_id: this.entryId });
      this._days = r && r.retention_days;
      this._ownMinutes = r && r.own_save_minutes;
    } catch (err) {
      this._days = null;
    }
  }

  async _setRetention(days) {
    try {
      await this.hass.callWS({ type: "meshtastic/retention_set", entry_id: this.entryId, retention_days: days });
      this._days = days;
    } catch (err) {
      console.error("MT_SW: czas przechowywania statystyk", err);
    }
  }

  async _setOwnInterval(minutes) {
    try {
      await this.hass.callWS({ type: "meshtastic/own_interval_set", entry_id: this.entryId, minutes });
      this._ownMinutes = minutes;
      this._open(this._detail);
    } catch (err) {
      console.error("MT_SW: częstość zapisu statystyk", err);
    }
  }

  /* Tylko przy naszym radiu: jak często zapisywać i pokazywać jego statystyki. */
  _ownIntervalPicker() {
    if (!this._detail?.is_gateway || !this._ownMinutes || !this.hass.user?.is_admin) return "";
    const pl = this._pl();
    return html`<label class="keep">${pl ? "Zapis danych naszego radia" : "Saving our radio's data"}
      <select @change=${(e) => this._setOwnInterval(Number(e.target.value))}>
        ${[1, 5, 15, 30, 60].map((m) => html`<option value=${m} ?selected=${m === this._ownMinutes}>
          ${m === 1 ? (pl ? "co minutę (wszystko)" : "every minute (all)") : pl ? `co ${m} min` : `every ${m} min`}</option>`)}
      </select></label>`;
  }

  _retentionPicker() {
    if (!this._days || !(this.hass.user && this.hass.user.is_admin)) return "";
    const pl = this._pl();
    const options = [...new Set([7, 14, 30, 45, 60, this._days])].sort((a, b) => a - b);
    return html`<label class="keep">${pl ? "Trzymaj statystyki" : "Keep statistics"}
      <select @change=${(e) => this._setRetention(Number(e.target.value))}>
        ${options.map((d) => html`<option value=${d} ?selected=${d === this._days}>${d} ${pl ? "dni" : "days"}</option>`)}
      </select></label>`;
  }

  _pick(id) {
    this._metric = id;
    this._series = {};
    this._detail = null;
    this._hist = null;
    this._loadSeries();
  }

  _name(n) {
    return n.long_name || n.short_name || n.node_hex || String(n.node_id);
  }

  _value(node) {
    const s = this._series[String(node.node_id)];
    if (!s || !isNum(s.last)) return null;
    // ostatnia wartość zasilania z uwzględnieniem zamiany dla węzła
    if (this._metric === "power" && nodePrefs(node.node_id).battery) return swapBattery(s.last, node.voltage);
    return s.last;
  }

  _fmt(v) {
    if (!isNum(v)) return "–";
    switch (this._metric) {
      case "power": return v > 100 ? this._tr("powered") : `${Math.round(v)} %`;
      case "signal": return `${v.toFixed(1)} dB`;
      case "ether": return `${v.toFixed(1)} %`;
      case "environment": return `${v.toFixed(1)} °C`;
      case "resources": return `${v.toFixed(0)} %`;
      case "traffic": return `RX ${Math.round(v)}`;
      default: return String(Math.round(v));
    }
  }

  _rows() {
    const q = this._search.trim().toLowerCase();
    const rows = (this.nodes || [])
      .filter((n) => this._passes(n))
      .filter((n) => !q || this._name(n).toLowerCase().includes(q) || (n.node_hex || "").toLowerCase().includes(q))
      .map((n) => ({ node: n, value: this._value(n) }));
    const byHeard = (a, b) => (b.node.last_heard || 0) - (a.node.last_heard || 0);
    const byValue = (a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity) || this._name(a.node).localeCompare(this._name(b.node));
    const cmp = this._sort === "heard" ? byHeard : byValue;
    rows.sort((a, b) => {
      if (this._favTop) {
        const fa = a.node.is_favorite ? 1 : 0;
        const fb = b.node.is_favorite ? 1 : 0;
        if (fa !== fb) return fb - fa;
      }
      return cmp(a, b);
    });
    return rows;
  }

  _spark(values) {
    const pts = (values || []).map((v, i) => [i, v]).filter(([, v]) => isNum(v));
    if (pts.length < 2) return html`<span class="nospark"></span>`;
    const ys = pts.map(([, v]) => v);
    const lo = Math.min(...ys);
    const hi = Math.max(...ys);
    const span = hi - lo || 1;
    const n = values.length - 1 || 1;
    const line = pts.map(([i, v]) => `${((i / n) * 100).toFixed(1)},${(22 - ((v - lo) / span) * 20).toFixed(1)}`).join(" ");
    return html`<svg class="spark" viewBox="0 0 100 24" preserveAspectRatio="none"><polyline points=${line} fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"></polyline></svg>`;
  }

  async _open(node) {
    if (this._detail !== node) this._field = null;
    this._detail = node;
    this._hist = null;
    this._loading = true;
    this._sel = null;
    this._asked = "";
    this._loadRetention();
    const metric = metricById(this._metric, this.embed);
    const hist = {};
    await Promise.all(
      Object.entries(metric.kinds).map(async ([key, kind]) => {
        try {
          const r = await this.hass.callWS({ type: "meshtastic/node_history", entry_id: this.entryId, node_id: node.node_id, kind });
          hist[key] = (r && r.points) || [];
        } catch (err) {
          console.warn("MT_SW: historia węzła", kind, err);
          hist[key] = [];
        }
      })
    );
    this._raw = hist;
    this._hist = this._applyPrefs(node, hist);
    this._loading = false;
  }

  _applyPrefs(node, raw) {
    return Object.fromEntries(Object.entries(raw || {}).map(([key, points]) => [key, applyPoints(node.node_id, points)]));
  }

  /* Mały wykres przy węźle: zamiana zasilanie/bateria tak samo jak przy ostatniej wartości. */
  _sparkFor(node, s) {
    if (this._metric !== "power" || !nodePrefs(node.node_id).battery) return this._spark(s.values);
    return this._spark((s.values || []).map((v) => (isNum(v) ? swapBattery(v, node.voltage) : v)));
  }

  _ranged(points) {
    const ms = RANGES[this._range][1];
    if (ms === null) return points || [];
    const from = Date.now() - ms;
    return (points || []).filter((p) => p && p.ts >= from);
  }

  /* minPoints 1: lista odczytów pokazuje też pojedynczy odczyt. */
  _charts(minPoints = 2) {
    const tr = (k) => t(this.hass, k);
    const h = this._hist || {};
    const m = metricById(this._metric, this.embed);
    const r = (k) => this._ranged(h[k]);
    const options = { pl: this._pl(), minPoints };
    if (this.embed && m.id === "signal") {
      return buildSignalCharts({ signal: r("signal"), stats: r("stats"), extended: r("extended") }, this._pl(), minPoints);
    }
    switch (m.id) {
      case "air": {
        const points = r("air");
        const aqi = aqiChart(points);
        return [...(aqi ? [aqi] : []), ...buildTelemetryCharts({ air: points }, tr, options)];
      }
      case "pax": {
        const points = r("pax").map((p) => ({ ...p, total: Number(p.ble || 0) + Number(p.wifi || 0) }));
        return buildTelemetryCharts({ pax: points }, tr, options);
      }
      case "resources":
        return [
          ...buildResourceCharts(buildResourceRows({ stats: r("stats"), extended: r("extended") }), tr),
          ...buildTelemetryCharts({ host: r("host") }, tr, options),
        ];
      case "traffic": {
        // odcinki liczymy z całej historii, żeby pierwszy w zakresie miał poprzedni odczyt
        const ms = RANGES[this._range][1];
        const intervals = trafficIntervals(toReadings(h.stats)).filter((i) => ms === null || i.end >= Date.now() - ms);
        const unit = trafficUnit();
        const points = ratePoints(intervals).map((p) =>
          Object.fromEntries(Object.entries(p).map(([k, v]) => [k, k === "ts" ? v : v * unit.minutes])));
        if (points.length < minPoints) return [];
        const series = TRAFFIC_SERIES.map((s) => ({ key: s.key, label: tr(s.labelKey), color: s.color }));
        const suffix = this._pl() ? unit.sufPl : unit.sufEn;
        return [{ id: "traffic", unit: ` ${suffix}`, points, series, traffic: true, maxGap: 2.5 * H }];
      }
      case "neighbors": {
        const points = r("neighbors");
        return points.length >= minPoints ? [{ id: "neighbors", unit: "", points, series: [{ key: "count", label: this._label(m), color: "#4FC3F7" }] }] : [];
      }
      default: {
        const ranged = {};
        for (const key of Object.keys(m.kinds)) ranged[key] = r(key);
        return buildTelemetryCharts(ranged, tr, options).filter((c) => !m.charts || m.charts.includes(c.id));
      }
    }
  }

  /* Numery kanałów zasilania, które mają odczyty. */
  _channels(charts) {
    const found = charts.flatMap((c) => c.series.map((s) => /^power\.ch(\d)/.exec(s.key)?.[1])).filter(Boolean);
    return [...new Set(found.map(Number))].sort((a, b) => a - b);
  }

  _chosenChannel(channels) {
    return channels.includes(this._channel) ? this._channel : channels[0];
  }

  _channelName(number) {
    return nodePrefs(this._detail.node_id)[`ch${number}`] || `${this._pl() ? "Kanał" : "Channel"} ${number}`;
  }

  _setSingle(single) {
    this._single = single;
    this._sel = null;
    try {
      localStorage.setItem(LAYOUT_KEY, single ? "single" : "combined");
      share(LAYOUT_KEY);
    } catch (err) {
      console.warn("MT_SW: nie udało się zapisać układu wykresów", err);
    }
  }

  /* Wykresy w szczegółach węzła: kilka serii razem (jak w aplikacji) albo każda wielkość osobno. */
  _views(charts) {
    if (!this.embed) return charts;
    const id = metricById(this._metric, this.embed).id;
    if (id === "signal") return signalViews(charts, this._single, this._pl());
    if (id === "power") {
      const channel = this._chosenChannel(this._channels(charts));
      const own = charts
        .map((c) => ({
          ...c,
          series: c.series
            .filter((s) => s.key.startsWith(`power.ch${channel}`))
            .map((s) => ({ ...s, label: c.id === "voltage" ? (this._pl() ? "Napięcie" : "Voltage") : this._pl() ? "Prąd" : "Current" })),
        }))
        .filter((c) => c.series.length);
      return this._single ? own : combineCharts(id, own);
    }
    if (this._single) {
      if (id !== "environment") return charts;
      // ten sam podział: pogoda albo zasilanie czujnika
      const isPower = (c) => c.id === "voltage" || c.id === "current";
      const weather = charts.filter((c) => !isPower(c));
      const power = charts.filter(isPower);
      return this._showPower(weather, power) ? power : weather;
    }
    const views = combineCharts(id, charts);
    if (id !== "environment") return views;
    // jeden pakiet, dwa wykresy: pogoda i zasilanie (napięcie i prąd czujnika)
    const weather = views.filter((v) => v.id !== "env_power");
    const power = views.filter((v) => v.id === "env_power");
    return this._showPower(weather, power) ? power : weather;
  }

  /* Bez wyboru: pogoda, a gdy węzeł ma tylko pomiary zasilania — zasilanie (jak w aplikacji). */
  _showPower(weather, power) {
    return this._envPower ?? (!weather.length && power.length > 0);
  }

  /* Przełączniki nad wykresem: pogoda / zasilanie albo kanał zasilania. */
  _viewBar(charts) {
    const pl = this._pl();
    const id = metricById(this._metric, this.embed).id;
    const chip = (on, label, action) => html`<button class="chip ${on ? "on" : ""}" @click=${action}>${label}</button>`;
    if (id === "environment") {
      // przełącznik widoczny zawsze, także gdy jedna strona nie ma danych
      const isPower = (c) => c.id === "voltage" || c.id === "current";
      const shown = this._showPower(charts.filter((c) => !isPower(c)), charts.filter(isPower));
      return html`<div class="bar scroll">
        ${chip(!shown, pl ? "Pogoda" : "Weather", () => { this._envPower = false; this._sel = null; })}
        ${chip(shown, pl ? "Zasilanie" : "Power", () => { this._envPower = true; this._sel = null; })}
      </div>`;
    }
    if (id !== "power") return "";
    const channels = this._channels(charts);
    const chosen = this._chosenChannel(channels);
    if (chosen === undefined) return "";
    return html`<div class="bar scroll">${channels.map((n) => chip(n === chosen, this._channelName(n), () => { this._channel = n; this._sel = null; }))}</div>
      <label class="chname">${pl ? "Nazwa kanału" : "Channel name"}
        <input maxlength="24" .value=${nodePrefs(this._detail.node_id)[`ch${chosen}`] || ""} placeholder="${pl ? "Kanał" : "Channel"} ${chosen}"
          @change=${(e) => { setNodeText(this._detail.node_id, `ch${chosen}`, e.target.value); this.requestUpdate(); }}></label>`;
  }

  _stats(chart) {
    return chart.series.map((s) => {
      const vals = chart.derivative || chart.traffic ? [] : chart.points.map((p) => p[s.key]).filter(isNum);
      if (!vals.length) return null;
      const f = (v) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1));
      return html`<span><i style="background:${s.color}"></i>${s.label}: ${this._tr("min")} ${f(Math.min(...vals))}, ${this._tr("max")} ${f(Math.max(...vals))}, ${this._tr("last")} ${f(vals[vals.length - 1])}${chart.unit}</span>`;
    });
  }

  _pl() {
    return ((this.hass && this.hass.language) || "pl").startsWith("pl");
  }

  _num(v, digits = 1) {
    const text = v.toFixed(digits);
    return this._pl() ? text.replace(".", ",") : text;
  }

  _word(level) {
    const s = stateOf(level);
    return this._pl() ? s.pl : s.en;
  }

  /* W zakładce Sygnał słowo ze znaczkiem zasięgu w kolorze oceny. */
  _levelBadge(level) {
    if (this._metric !== "signal") return this._word(level);
    return signalBadge(this.hass, { good: "good", ok: "fair", bad: "bad" }[level] || "none");
  }

  _online(node) {
    return Boolean(node.last_heard) && Date.now() / 1000 - node.last_heard < 7200;
  }

  /* Wypełnienie paska pod węzłem (0–100). */
  _percent(v) {
    if (!isNum(v)) return 0;
    const p = this._metric === "signal" ? ((v + 20) / 30) * 100 : v;
    return Math.max(0, Math.min(100, p));
  }

  _scoreCard(rows) {
    const pl = this._pl();
    const counts = STATES.map((s) => rows.filter((r) => levelOf(this._metric, r.value) === s.id).length);
    const rated = counts[0] + counts[1] + counts[2] + counts[3];
    let from = 0;
    const slices = STATES.map((s, i) => {
      const to = from + (rows.length ? (counts[i] / rows.length) * 100 : 0);
      const slice = `${s.color} ${from}% ${to}%`;
      from = to;
      return slice;
    });
    return html`<div class="score">
      <div class="donut" style="background:conic-gradient(${rows.length ? slices.join(",") : "var(--divider-color) 0 100%"})">
        <span>${rated ? `${Math.round((counts[0] / rated) * 100)}%` : "–"}</span>
      </div>
      <div>
        <b>${pl ? "Kondycja sieci" : "Network health"}</b>
        <small>${pl ? `${counts[0]} z ${rated} węzłów w dobrym stanie` : `${counts[0]} of ${rated} nodes in good state`}</small>
        <small>Online ${rows.filter((r) => this._online(r.node)).length} / ${rows.length}</small>
        <div class="legend">${STATES.map((s, i) => html`<span><i style="background:${s.color}"></i>${counts[i]} ${pl ? s.pl : s.en}</span>`)}</div>
      </div>
    </div>`;
  }

  _nodeCard(r) {
    const pl = this._pl();
    const s = this._series[String(r.node.node_id)];
    const level = levelOf(this._metric, r.value);
    const color = stateOf(level).color;
    return html`<div class="hnode" style="--state:${color}" @click=${() => this._open(r.node)}>
      <span class="badge">${r.node.short_name || "?"}</span>
      <span class="nm">
        <b>${r.node.is_favorite ? "★ " : ""}${this._name(r.node)}</b>
        <small><i class=${this._online(r.node) ? "on" : ""}></i>${this._online(r.node) ? "Online" : pl ? "Nieaktywny" : "Offline"}</small>
      </span>
      <span class="spk">${s ? this._sparkFor(r.node, s) : ""}</span>
      <span class="val"><b>${r.value === null ? "–" : this._fmt(r.value)}</b><small>${this._levelBadge(level)}</small></span>
      <span class="meter"><i style="width:${this._percent(r.value)}%"></i></span>
    </div>`;
  }

  _gauge(last, lo, hi) {
    const span = hi - lo || 1;
    const share = Math.max(0, Math.min(1, (last - lo) / span));
    return html`<svg class="gauge" viewBox="0 0 120 66">
      <path d="M10 60 A50 50 0 0 1 110 60" fill="none" stroke="var(--divider-color)" stroke-width="10"></path>
      <path d="M10 60 A50 50 0 0 1 110 60" fill="none" stroke="currentColor" stroke-width="10" pathLength="100" stroke-dasharray="${share * 100} 100"></path>
    </svg>`;
  }

  /* Słupki: średnie z 24 równych odcinków czasu. */
  _bars(points) {
    const t0 = points[0].ts;
    const span = points[points.length - 1].ts - t0 || 1;
    const sums = Array.from({ length: 24 }, () => [0, 0]);
    points.forEach((p) => {
      const i = Math.min(23, Math.floor(((p.ts - t0) / span) * 24));
      sums[i][0] += p.v;
      sums[i][1] += 1;
    });
    const values = sums.map(([sum, count]) => (count ? sum / count : null));
    const present = values.filter(isNum);
    const lo = Math.min(0, ...present);
    const hi = Math.max(...present, lo + 1);
    return html`<div class="bars">${values.map(
      (v) => html`<i title=${isNum(v) ? this._num(v) : ""} style="height:${isNum(v) ? Math.max(3, ((v - lo) / (hi - lo)) * 100) : 0}%"></i>`
    )}</div>`;
  }

  /* Mapa cieplna: wiersz na dzień, pole na godzinę (ostatnie 14 dni). */
  _heat(points) {
    const days = new Map();
    points.forEach((p) => {
      const d = new Date(p.ts);
      const key = `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (!days.has(key)) days.set(key, Array.from({ length: 24 }, () => [0, 0]));
      const cell = days.get(key)[d.getHours()];
      cell[0] += p.v;
      cell[1] += 1;
    });
    const lo = Math.min(...points.map((p) => p.v));
    const hi = Math.max(...points.map((p) => p.v));
    return html`<div class="heat">
      <span></span>${[0, 6, 12, 18].map((h) => html`<small class="hour">${h}:00</small>`)}
      ${[...days].slice(-14).map(
        ([day, cells]) => html`<small>${day}</small>${cells.map(([sum, count]) => {
          const v = count ? sum / count : null;
          const alpha = v === null ? 0 : 0.35 + 0.65 * ((v - lo) / (hi - lo || 1));
          return html`<i title=${v === null ? "" : this._num(v)} class=${v === null ? "none" : ""} style="opacity:${v === null ? 1 : alpha}"></i>`;
        })}`
      )}
    </div>`;
  }

  _seriesCard(chart, s) {
    const pl = this._pl();
    const points = chart.points.map((p) => ({ ts: p.ts, v: p[s.key] })).filter((p) => isNum(p.v) && p.ts);
    const vals = points.map((p) => p.v);
    const type = chart.derivative || chart.traffic || !vals.length ? "line" : this._type;
    const lo = vals.length ? Math.min(...vals) : 0;
    const hi = vals.length ? Math.max(...vals) : 0;
    const last = vals[vals.length - 1];
    const unit = chart.unit || "";
    const f = (v) => `${this._num(v, Math.abs(v) >= 100 ? 0 : 2)} ${unit}`;
    const metric = CHART_LEVEL[chart.id];
    const shares = metric && !chart.derivative && vals.length
      ? STATES.slice(0, 4).map((st) => (vals.filter((v) => levelOf(metric, v) === st.id).length / vals.length) * 100)
      : null;
    return html`<div class="scard" style="color:${s.color || "var(--primary-color)"}">
      <div class="shead"><span><i></i>${s.label}</span>${vals.length && !chart.derivative && !chart.traffic ? html`<b>${f(last)}</b>` : ""}</div>
      ${shares
        ? html`<small>${pl ? "Czas w każdym stanie" : "Time in each state"}</small>
            <div class="states">${shares.map((share, i) => html`<i style="width:${share}%;background:${STATES[i].color}"></i>`)}</div>
            <div class="legend">${shares.map((share, i) =>
              share ? html`<span><i style="background:${STATES[i].color}"></i>${Math.round(share)}% ${(pl ? STATES[i].pl : STATES[i].en).toLowerCase()}</span>` : "")}</div>`
        : ""}
      ${type === "gauge" ? this._gauge(last, Math.min(0, lo), chart.id === "battery" ? 100 : hi) : ""}
      ${type === "bars" ? this._bars(points) : ""}
      ${type === "heat" ? this._heat(points) : ""}
      ${type === "line"
        ? html`<mesh-line-chart .points=${chart.points} .series=${[s]} .unit=${unit} .height=${150} .fit=${!chart.derivative && !chart.traffic} .maxGap=${chart.maxGap}
            .derivative=${!!chart.derivative} .rate=${!!chart.derivative} .language=${this.hass.language}
            .emptyLabel=${this._tr("chart_empty")}></mesh-line-chart>`
        : ""}
      ${vals.length && !chart.derivative && !chart.traffic
        ? html`<div class="minmax">
            <span><small>${this._tr("min")}</small>${f(lo)}</span>
            <span><small>${this._tr("max")}</small>${f(hi)}</span>
            <span><small>${this._tr("last")}</small>${f(last)}</span>
          </div>`
        : ""}
      ${chart.derivative || chart.traffic ? "" : this._listButton(chart)}
    </div>`;
  }

  async _request(type) {
    const node = this._detail;
    const pl = this._pl();
    try {
      const what = type === "pax" ? { type: "meshtastic/request_pax" } : { type: "meshtastic/request_telemetry", telemetry_type: type };
      await this.hass.callWS({ ...what, entry_id: this.entryId, node_id: node.node_id });
    } catch (err) {
      console.error("MT_SW: prośba o telemetrię", err);
      this._asked = pl ? "Nie udało się wysłać prośby." : "Could not send the request.";
      return;
    }
    this._asked = pl ? "Wysłano prośbę, czekam na odpowiedź…" : "Request sent, waiting…";
    // odpowiedź z mesh przychodzi po chwili — wtedy wczytujemy historię jeszcze raz
    setTimeout(() => {
      if (this.isConnected && this._detail === node) this._open(node);
    }, 15000);
  }

  _rowsByTime(charts) {
    const byTime = new Map();
    charts.filter((c) => !c.derivative && !c.traffic).forEach((c) =>
      c.series.forEach((s) =>
        c.points.forEach((p) => {
          if (!isNum(p[s.key]) || !p.ts) return;
          if (!byTime.has(p.ts)) byTime.set(p.ts, []);
          byTime.get(p.ts).push({ label: s.label, color: s.color, value: p[s.key], unit: s.unit ?? c.unit ?? "" });
        })
      )
    );
    return [...byTime].sort((a, b) => b[0] - a[0]);
  }

  _saveCsv(charts) {
    const rows = this._rowsByTime(charts);
    const title = (v) => (v.unit ? `${v.label} [${v.unit.trim()}]` : v.label);
    const labels = [...new Set(rows.flatMap(([, values]) => values.map(title)))];
    // liczby bez osłony przed formułami — inaczej ujemne stałyby się tekstem
    const cell = (v) => (typeof v === "number" ? String(v) : `"${String(csvSafe(v)).replace(/"/g, '""')}"`);
    const lines = [[this._pl() ? "Czas" : "Time", ...labels]];
    rows.forEach(([ts, values]) => {
      const byLabel = new Map(values.map((v) => [title(v), v.value]));
      lines.push([new Date(ts).toISOString(), ...labels.map((l) => byLabel.get(l) ?? "")]);
    });
    this._download(lines, this._metric, cell);
  }

  _download(lines, name, cell = (v) => (typeof v === "number" ? String(v) : `"${String(csvSafe(v)).replace(/"/g, '""')}"`)) {
    const text = `\ufeff${lines.map((l) => l.map(cell).join(";")).join("\n")}`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `mtsw-${name}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  /* Stuknięty punkt wykresu: zaznacz i pokaż ten (lub najbliższy) odczyt na liście. */
  async _pickPoint(ts, chart) {
    const times = this._rowsByTime([chart]).map(([at]) => at);
    if (!times.length) return;
    if (!this.embed) this._field = chart.id;
    this._sel = times.reduce((best, at) => (Math.abs(at - ts) < Math.abs(best - ts) ? at : best));
    await this.updateComplete;
    const box = this.renderRoot.querySelector(this.embed ? ".screen-list" : ".field-win .records");
    const row = box?.querySelector(".rec.on");
    if (row) row.scrollIntoView({ block: "nearest" });
  }

  _closeField() {
    this._field = null;
    this._sel = null;
  }

  /* Okno jednego pola: wykres i lista odczytów — otwiera się dopiero po kliknięciu pola. */
  _renderField() {
    if (!this._field) return "";
    const pl = this._pl();
    const single = this._hist ? this._charts(1) : [];
    const chart = single.find((c) => c.id === this._field) || this._views(single).find((c) => c.id === this._field) || null;
    const title = (chart ? chart.series.map((s) => s.label).join(", ") : "");
    return html`<div class="field-back" @click=${(e) => e.target === e.currentTarget && this._closeField()}>
      <div class="field-win" role="dialog">
        <div class="field-head"><b>${title} — ${this._name(this._detail)}</b>
          <button class="chip" title=${pl ? "Zamknij" : "Close"} @click=${() => this._closeField()}><ha-icon icon="mdi:close"></ha-icon></button></div>
        ${this._rangeBar()}
        ${this._loading ? html`<p class="hint">…</p>` : ""}
        ${!this._loading && !chart ? html`<p class="hint">${this._tr("nodata")}</p>` : ""}
        ${chart
          ? html`<div class="scard" @mtsw-point=${(e) => this._pickPoint(e.detail, chart)}>
                <mesh-line-chart .selected=${this._sel} .points=${chart.points} .series=${chart.series} .unit=${chart.unit || ""} .height=${180} .fit=${!chart.derivative}
                  .derivative=${!!chart.derivative} .rate=${!!chart.derivative} .language=${this.hass.language}
                  .emptyLabel=${this._tr("chart_empty")}></mesh-line-chart>
              </div>
              <div class="records">${this._records([chart])}</div>`
          : ""}
      </div>
    </div>`;
  }

  _listButton(chart) {
    const count = this._rowsByTime([chart]).length;
    if (!count) return "";
    return html`<button class="listbtn" @click=${() => { this._field = chart.id; this._sel = null; }}>
      <span>${this._pl() ? "Lista odczytów" : "Readings"} (${count})</span><ha-icon icon="mdi:chevron-right"></ha-icon></button>`;
  }

  _rangeBar() {
    // w szczegółach węzła jak w aplikacji: tylko zakresy, do których sięgają dane (1 h i „Wszystko” zawsze)
    const oldest = Math.min(Date.now(), ...Object.values(this._hist || {}).map((points) => points[0]?.ts || Date.now()));
    const offered = RANGES.map(([label, ms], i) => ({ label, ms, i })).filter(
      (range) => !this.embed || range.i === 0 || range.ms === null || range.i === this._range || Date.now() - oldest >= range.ms
    );
    return html`<div class="bar scroll">${offered.map(
      ({ label, i }) => html`<button class="chip ${i === this._range ? "on" : ""}" @click=${() => (this._range = i)}>${label}</button>`
    )}</div>`;
  }

  /* Lista odczytów w oknie pola, najnowsze na górze — jak w aplikacji. */
  _records(charts) {
    return this._rowsByTime(charts).slice(0, 500).map(
      ([ts, values]) => html`<div class="rec ${ts === this._sel ? "on" : ""}" @click=${() => (this._sel = ts === this._sel ? null : ts)}>
        <b>${new Date(ts).toLocaleString(this.hass.language)}</b>
        <div>${values.map((v) => html`<span><i style="background:${v.color}"></i>${v.label}: ${this._num(v.value, Math.abs(v.value) >= 100 ? 0 : 1)} ${v.unit}</span>`)}</div>
      </div>`
    );
  }

  /* Wpisy hosta jak w aplikacji (HostMetricsLog.kt): czas pracy, pamięć, dysk, obciążenie, zajętość i ciąg użytkownika. */
  _hostRecords() {
    const pl = this._pl();
    const h = this._hist || {};
    const byTime = new Map();
    // pakiety z jednego cyklu telemetrii (ta sama sekunda) to jeden wpis
    const add = (p) => {
      const key = Math.floor(p.ts / 1000);
      const row = byTime.get(key) || { ts: p.ts };
      byTime.set(key, Object.assign(row, p, { ts: row.ts }));
    };
    this._ranged(h.host).forEach(add);
    buildResourceRows({ stats: this._ranged(h.stats), extended: this._ranged(h.extended) }).forEach(add);
    const size = (b) => (b >= 1073741824 ? `${this._num(b / 1073741824, 1)} GB` : `${this._num(b / 1048576, 0)} MB`);
    const up = (v) => [[Math.floor(v / 86400), "d"], [Math.floor((v % 86400) / 3600), "h"], [Math.floor((v % 3600) / 60), "min"]]
      .filter(([n, u]) => n || u === "min").map(([n, u]) => `${n} ${u}`).join(" ");
    const used = (m) => `${this._num(m.used / 1024, 0)} / ${this._num(m.total / 1024, 0)} kB (${this._num(m.pct, 1)}%)`;
    return [...byTime.values()].sort((a, b) => b.ts - a.ts).slice(0, 500).map((r) => {
      const lines = [];
      const line = (label, value) => lines.push(html`<span>${label}: ${value}</span>`);
      if (isNum(r.uptimeSeconds)) line(pl ? "Czas pracy" : "Uptime", up(r.uptimeSeconds));
      if (isNum(r.freememBytes)) line(pl ? "Wolna pamięć" : "Free memory", size(r.freememBytes));
      [1, 2, 3].forEach((i) => isNum(r[`diskfree${i}Bytes`]) && line(`${pl ? "Wolne miejsce na dysku" : "Free disk"} ${i}`, size(r[`diskfree${i}Bytes`])));
      [1, 5, 15].forEach((m) => isNum(r[`load${m}`]) && line(`${pl ? "Obciążenie" : "Load"} ${m} min`, this._num(r[`load${m}`] / 100, 2)));
      if (r.heap) line("RAM", used(r.heap));
      if (isNum(r.cpu)) line("CPU", `${this._num(r.cpu, 0)}%`);
      if (r.flash) line("Flash", used(r.flash));
      if (r.psram) line("PSRAM", used(r.psram));
      if (r.userString) line(pl ? "Ciąg użytkownika" : "User string", r.userString);
      return html`<div class="rec ${r.ts === this._sel ? "on" : ""}" @click=${() => (this._sel = r.ts === this._sel ? null : r.ts)}>
        <b>${new Date(r.ts).toLocaleString(this.hass.language)}</b>
        <div>${lines}</div>
      </div>`;
    });
  }

  /* Wpisy historii jako karty jak w aplikacji (metric-cards.js). */
  _cardList(all) {
    const id = metricById(this._metric, this.embed).id;
    if (!this.embed || !["device", "environment", "power", "air", "pax"].includes(id)) return this._records(all);
    const points = this._ranged((this._hist || {})[id]);
    const aqi = id === "air" ? new Map((aqiChart(points)?.points || []).map((p) => [p.ts, p["air.aqi"]])) : null;
    return renderMetricCards(id, points, {
      lang: this.hass.language,
      pl: this._pl(),
      aqi,
      selected: this._sel,
      select: (ts) => (this._sel = ts === this._sel ? null : ts),
      channelName: (number) => this._channelName(number),
    });
  }

  /* Karty ruchu jak w aplikacji; „w wybranym zakresie” liczy się od początku zakresu wykresu. */
  _trafficCards(...kinds) {
    if (!this._hist) return "";
    const ms = RANGES[this._range][1];
    const now = Date.now();
    const stats = trafficStats(toReadings(this._hist.stats), now, ms === null ? 0 : now - ms);
    return kinds.map((kind) => html`<mtsw-traffic-card .kind=${kind} .hass=${this.hass} .stats=${stats}></mtsw-traffic-card>`);
  }

  _renderDetail() {
    const node = this._detail;
    const pl = this._pl();
    const charts = this._hist ? this._charts() : [];
    const m = metricById(this._metric, this.embed);
    const value = this._value(node);
    const level = levelOf(this._metric, value);
    const series = this._series[String(node.node_id)];
    return html`
      ${this.embed ? "" : html`
      <div class="bar"><button class="chip" @click=${() => { this._detail = null; this._hist = null; }}>← ${this._tr("back")}</button>
        <b>${this._label(m)} — ${this._name(node)}</b></div>
      <div class="hero" style="--state:${stateOf(level).color}">
        <div class="ring"><ha-icon icon=${TAB_ICON[m.id] || "mdi:chart-line"}></ha-icon></div>
        <div>
          <b>${this._name(node)}</b>
          <small>${this._label(m)}</small>
          <strong>${value === null ? "–" : this._fmt(value)}</strong>
          <small>${this._levelBadge(level)}</small>
        </div>
        <span class="spk">${series ? this._sparkFor(node, series) : ""}</span>
      </div>`}
      ${this._info ? renderMetricInfo(this, this._metric, node.node_id, () => (this._info = false)) : ""}
      ${this._rangeBar()}
      ${this.embed ? "" : html`<div class="bar scroll">${TYPES.map(
        ([id, plName, enName]) => html`<button class="chip ${this._type === id ? "on" : ""}" @click=${() => (this._type = id)}>${pl ? plName : enName}</button>`
      )}</div>`}
      ${this._loading ? html`<p class="hint">…</p>` : ""}
      ${!this._loading && !charts.length ? html`<p class="hint">${this._tr("chart_empty")}</p>` : ""}
      ${m.id === "traffic" ? this._trafficCards("totals") : ""}
      ${charts.map((c) => c.series.map((s) => this._seriesCard(c, s)))}
      ${m.id === "traffic" ? this._trafficCards("counters", "tendencies") : ""}
      ${this._ownIntervalPicker()}
      ${this._retentionPicker()}
      ${this._renderField()}
    `;
  }

  /* Ekran metryk węzła: jak w aplikacji wykres u góry, a pod nim jedna lista wszystkich odczytów. */
  _renderScreen() {
    const node = this._detail;
    const pl = this._pl();
    const charts = this._hist ? this._charts() : [];
    const all = this._hist ? this._charts(1) : [];
    const signal = this._metric === "signal" ? this._signalEntries() : null;
    const count = signal ? signal.length : this._rowsByTime(all).length;
    const metric = metricById(this._metric, this.embed);
    const type = { device: "device_metrics", environment: "environment_metrics", power: "power_metrics", air: "air_quality_metrics", resources: "host_metrics", pax: "pax", signal: "local_stats" }[this._metric];
    const icon = (name, label, action) => html`<button class="icon-btn" title=${label} aria-label=${label} @click=${action}><ha-icon icon=${name}></ha-icon></button>`;
    return html`<div class="screen ${this._expanded ? "expanded" : ""}">
      <div class="screen-bar">
        ${icon("mdi:arrow-left", this._tr("back"), () => this.dispatchEvent(new CustomEvent("mtsw-screen-close", { bubbles: true, composed: true })))}
        <span class="screen-title"><b>${this._name(node)}</b>
          <small>${this._label(metric)} (${pl ? "odczyty" : "readings"}: ${this._metric === "traffic" ? toReadings(this._ranged(this._hist?.stats)).length : count})</small></span>
        ${count ? icon("mdi:content-save-outline", pl ? "Zapisz CSV" : "Save CSV", () => this._saveCsv(all)) : ""}
        ${icon(this._expanded ? "mdi:format-list-bulleted" : "mdi:chart-bar", this._expanded ? (pl ? "Pokaż listę" : "Show list") : pl ? "Powiększ wykres" : "Expand chart", () => (this._expanded = !this._expanded))}
        ${icon("mdi:information-outline", pl ? "Informacja" : "Info", () => (this._info = true))}
        ${type && this.hass.user?.is_admin ? icon("mdi:refresh", pl ? "Żądaj danych" : "Request", () => this._request(type)) : ""}
      </div>
      ${this._info ? renderMetricInfo(this, this._metric, node.node_id, () => (this._info = false)) : ""}
      <div class="screen-controls">
        ${this._rangeBar()}
        ${this._viewBar(charts)}
        ${this._asked ? html`<p class="hint">${this._asked}</p>` : ""}
      </div>
      <div class="screen-chart">
        ${this._loading ? html`<p class="hint">…</p>` : ""}
        ${!this._loading && !this._views(charts).length ? html`<p class="hint">${this._tr("chart_empty")}</p>` : ""}
        ${this._views(charts).map((c) => this._embedChart(c))}
      </div>
      <div class="screen-list">
        ${this._metric === "traffic" ? this._trafficCards("totals", "counters", "tendencies") : signal ? this._renderSignal(signal) : this._metric === "resources" ? this._hostRecords() : this._cardList(all)}
        ${this._ownIntervalPicker()}
        ${this._retentionPicker()}
      </div>
      ${charts.length > 1
        ? html`<div class="screen-bottom">${[[false, pl ? "Połączone" : "Combined"], [true, pl ? "Pojedyncze" : "Separate"]].map(
            ([single, label]) => html`<button class="chip ${single === this._single ? "on" : ""}" @click=${() => this._setSingle(single)}>${label}</button>`
          )}</div>`
        : ""}
    </div>`;
  }

  _signalEntries() {
    const hist = this._hist || {};
    return signalEntries({ signal: this._ranged(hist.signal), stats: this._ranged(hist.stats), extended: this._ranged(hist.extended) });
  }

  /* Lista wpisów ekranu "Jakość sygnału" i zapis statystyk do pliku, jak w aplikacji. */
  _renderSignal(entries) {
    const pl = this._pl();
    const save = (type, label) => entries.some((e) => e.type === type)
      ? html`<button class="chip" @click=${() => this._download(signalCsvRows(entries, type), type === "wifi" ? "wifi" : "statystyki")}>
          <ha-icon icon="mdi:content-save-outline"></ha-icon> ${label}</button>`
      : "";
    return html`${renderSignalList(this.hass, entries, this._sel, (ts) => (this._sel = ts === this._sel ? null : ts))}
      <div class="signal-buttons">
        ${save("stats", pl ? "Zapisz" : "Save")}
        ${save("wifi", pl ? "Zapisz WiFi" : "Save WiFi")}
      </div>`;
  }

  _embedChart(chart) {
    return html`<div @mtsw-point=${(e) => this._pickPoint(e.detail, chart)}>
      <mesh-line-chart ?legend-below=${this._metric !== "air"} .choiceKey=${chart.series.length > 1 ? chart.id : ""} .selected=${this._sel} .points=${chart.points} .series=${chart.series} .unit=${chart.unit || ""} .height=${this._expanded ? 380 : 190} .fit=${!chart.derivative && !chart.traffic} .maxGap=${chart.maxGap}
        .derivative=${!!chart.derivative} .rate=${!!chart.derivative} .language=${this.hass.language}
        .emptyLabel=${this._tr("chart_empty")}></mesh-line-chart>
    </div>`;
  }

  /* Zmiana zakładki w Zdrowiu sieci; osadzone w szczegółach węzła: od razu wykresy wskazanego węzła. */
  updated(changed) {
    // w szczegółach węzła zakres ustawia się sam, więc nie zastępuje tego ze Zdrowia sieci
    if (!this.embed) saveView(this, "metrics", VIEW_FIELDS);
    if (changed.has("metric") && this.metric && this.metric !== this._metric) this._pick(this.metric);
    if (!changed.has("embed") || !this.embed) return;
    const key = `${this.embed.node.node_id}:${this.embed.metric}`;
    if (key === this._embedKey) return;
    this._embedKey = key;
    this._metric = this.embed.metric;
    this._field = null;
    this._sel = null;
    // w szczegółach węzła domyślnie ostatnia doba, jak w aplikacji
    this._range = 1;
    this._envPower = null;
    this._channel = null;
    this._open(this.embed.node);
  }

  render() {
    if (this.embed && !this._detail) return html``;
    if (this.embed) return this._renderScreen();
    if (this._detail) return html`<div class="wrap">${this._renderDetail()}</div>`;
    const all = this._rows();
    const rows = this._problems ? all.filter((r) => ["bad", "critical"].includes(levelOf(this._metric, r.value))) : all;
    const pl = this._pl();
    return html`
      <div class="wrap">
        ${this._scoreCard(all)}
        <div class="bar scroll">
          <button class="chip ${this._sort === "value" ? "on" : ""}" @click=${() => (this._sort = "value")}>${this._tr("sort_value")}</button>
          <button class="chip ${this._sort === "heard" ? "on" : ""}" @click=${() => (this._sort = "heard")}>${this._tr("sort_heard")}</button>
          <button class="chip ${this._problems ? "on" : ""}" @click=${() => (this._problems = !this._problems)}>${pl ? "Tylko problemy" : "Problems only"}</button>
          <button class="chip ${this._fav === "fav" ? "on" : ""}" title=${this._tr("f_fav_only")} @click=${() => (this._fav = this._fav === "fav" ? "all" : "fav")}><ha-icon icon="mdi:star-outline"></ha-icon></button>
          <button class="chip" title=${this._tr("f_reset")} @click=${() => { this._resetFilters(); this._problems = false; }}><ha-icon icon="mdi:filter-off-outline"></ha-icon></button>
          <button class="chip ${this._more ? "on" : ""}" title=${this._tr("sort")} @click=${() => (this._more = !this._more)}><ha-icon icon=${this._more ? "mdi:chevron-up" : "mdi:chevron-down"}></ha-icon></button>
        </div>
        ${this._more
          ? html`<div class="more">
        <div class="bar filters">
          <label>${this._tr("f_activity")}
            <select @change=${(e) => (this._act = Number(e.target.value))}>
              ${ACTIVITY.map(([label], i) => html`<option value=${i} ?selected=${this._act === i}>${i === 0 ? this._tr("f_any") : label}</option>`)}
            </select></label>
          <label>${this._tr("f_fav")}
            <select @change=${(e) => (this._fav = e.target.value)}>
              <option value="all" ?selected=${this._fav === "all"}>${this._tr("f_any")}</option>
              <option value="fav" ?selected=${this._fav === "fav"}>${this._tr("f_fav_only")}</option>
              <option value="nofav" ?selected=${this._fav === "nofav"}>${this._tr("f_fav_no")}</option>
            </select></label>
          <label>${this._tr("f_hops")}
            <select @change=${(e) => (this._hops = e.target.value)}>
              ${[["all", "f_hops_all"], ["0", "f_hops_0"], ["1", "f_hops_1"], ["2", "f_hops_2"], ["3", "f_hops_3"]].map(
                ([v, k]) => html`<option value=${v} ?selected=${this._hops === v}>${this._tr(k)}</option>`
              )}
            </select></label>
          ${Object.keys(this._groups).length
            ? html`<label>${this._tr("f_group")}
                <select @change=${(e) => (this._group = e.target.value)}>
                  <option value="" ?selected=${!this._group}>${this._tr("f_group_all")}</option>
                  ${Object.keys(this._groups).map((g) => html`<option value=${g} ?selected=${this._group === g}>${g}</option>`)}
                </select></label>`
            : ""}
        </div>
        <div class="bar filters">
          <label class="chk"><input type="checkbox" .checked=${this._pos} @change=${(e) => (this._pos = e.target.checked)} />${this._tr("f_pos")}</label>
          <label class="chk"><input type="checkbox" .checked=${this._nomqtt} @change=${(e) => (this._nomqtt = e.target.checked)} />${this._tr("f_nomqtt")}</label>
          <label class="chk"><input type="checkbox" .checked=${this._favTop} @change=${(e) => (this._favTop = e.target.checked)} />${this._tr("f_favtop")}</label>
          <label class="chk"><input type="checkbox" .checked=${this._ign} @change=${(e) => (this._ign = e.target.checked)} />${this._tr("f_ign")}</label>
          <button class="chip" @click=${() => this._resetFilters()}>${this._tr("f_reset")}</button>
          <span class="hint">${this._tr("shown")}: ${rows.length} ${this._tr("of")} ${(this.nodes || []).length}</span>
        </div>
          </div>`
          : ""}
        <input class="search wide" placeholder=${this._tr("search")} .value=${this._search} @input=${(e) => (this._search = e.target.value)} />
        ${rows.length ? rows.map((r) => this._nodeCard(r)) : html`<p class="hint">${this._tr("empty")}</p>`}
      </div>
    `;
  }

  static get styles() {
    return [metricInfoStyles, screenStyles, signalListStyles, metricCardStyles, css`
      :host { display: block; }
      :host([screen]) { height: 100%; min-height: 0; }
      .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 6px 0; }
      .tools ha-icon { --mdc-icon-size: 16px; }
      .rec { cursor: pointer; }
      .rec.on { outline: 2px solid var(--primary-color); outline-offset: -2px; }
      .records { margin: 8px 0; }
      .field-back { position: fixed; inset: 0; z-index: 1900; background: rgba(0, 0, 0, 0.55); display: flex; align-items: center; justify-content: center; padding: 12px; }
      .field-win { width: min(640px, 100%); max-height: 100%; overflow-y: auto; overscroll-behavior: contain; box-sizing: border-box; padding: 14px 16px; border-radius: 24px; background: var(--primary-background-color, var(--card-background-color)); color: var(--primary-text-color); }
      .field-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
      .listbtn { display: flex; justify-content: space-between; align-items: center; width: 100%; margin-top: 10px; padding: 10px 14px; border: 1px solid var(--divider-color); border-radius: 16px; background: none; color: var(--primary-text-color); font: inherit; cursor: pointer; }
      .keep { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin: 8px 0; font-size: 13px; color: var(--secondary-text-color); }
      .keep select { background: var(--card-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 16px; padding: 6px 10px; font: inherit; }
      .wrap { padding: 8px 0 24px; }
      .bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 8px 0; }
      .chip { appearance: none; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); border-radius: 16px; padding: 4px 12px; font: inherit; font-size: 13px; cursor: pointer; }
      .chip.on { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color: var(--primary-color); }
      .search { flex: 1; min-width: 160px; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); font: inherit; }
      select { padding: 6px 8px; border-radius: 8px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); font: inherit; }
      .row { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-bottom: 1px solid var(--divider-color); cursor: pointer; }
      .row:hover { background: var(--secondary-background-color); }
      .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nm small, .hex { color: var(--secondary-text-color); font-size: 11px; margin-left: 6px; }
      .spk { width: 90px; flex: none; color: var(--secondary-text-color); }
      .spk.good { color: var(--success-color, #43a047); }
      .spk.ok { color: var(--warning-color, #ffa000); }
      .spk.bad { color: var(--error-color, #db4437); }
      .spark { width: 90px; height: 24px; display: block; }
      .val { width: 90px; text-align: right; flex: none; font-size: 14px; }
      .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; background: var(--disabled-text-color, #999); }
      .dot.good { background: var(--success-color, #43a047); }
      .dot.ok { background: var(--warning-color, #ffa000); }
      .dot.bad { background: var(--error-color, #db4437); }
      .card { background: var(--card-background-color); border: 1px solid var(--divider-color); border-radius: 16px; padding: 10px 14px; margin: 10px 0; }
      .stats { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--secondary-text-color); margin-bottom: 6px; }
      .stats i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }
      .filters label { font-size: 12px; color: var(--secondary-text-color); display: flex; flex-direction: column; gap: 2px; }
      .filters .chk { flex-direction: row; align-items: center; gap: 6px; color: var(--primary-text-color); font-size: 13px; }
      .hint { font-size: 13px; color: var(--secondary-text-color); }
      .bar.scroll { flex-wrap: nowrap; overflow-x: auto; }
      .bar.scroll .chip { flex: none; border-radius: 14px; padding: 8px 14px; }
      .chip.on { background: color-mix(in srgb, var(--primary-color) 18%, transparent); color: var(--primary-color); }
      .chip ha-icon { --mdc-icon-size: 18px; display: block; }
      .search.wide { width: 100%; box-sizing: border-box; border-radius: 22px; padding: 13px 16px; margin-bottom: 10px; }
      .score, .hero { display: flex; gap: 18px; align-items: center; padding: 18px; border-radius: 24px; background: linear-gradient(180deg, color-mix(in srgb, var(--primary-color) 20%, var(--card-background-color)), var(--card-background-color)); margin-bottom: 10px; }
      .donut { width: 112px; height: 112px; flex: none; border-radius: 50%; display: grid; place-items: center; }
      .donut span { width: 86px; height: 86px; border-radius: 50%; display: grid; place-items: center; background: var(--card-background-color); font-size: 24px; font-weight: 700; }
      .score b, .hero b { display: block; font-size: 17px; }
      .score small, .hero small { display: block; color: var(--secondary-text-color); margin-top: 2px; }
      .legend { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; margin-top: 6px; color: var(--primary-text-color); }
      .legend i, .shead i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 6px; }
      .shead i { background: currentColor; }
      .hnode { display: grid; grid-template-columns: auto minmax(0, 1fr) 100px auto; gap: 8px 12px; align-items: center; padding: 12px; margin-bottom: 8px; border-radius: 20px; border-left: 6px solid var(--state); background: linear-gradient(180deg, color-mix(in srgb, var(--state) 12%, var(--card-background-color)), var(--card-background-color)); cursor: pointer; }
      .badge { width: 52px; height: 52px; border-radius: 50%; border: 3px solid var(--state); display: grid; place-items: center; font-weight: 700; font-size: 12px; box-sizing: border-box; }
      .hnode .nm { white-space: normal; }
      .hnode .nm b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .hnode .nm small { margin: 0; display: flex; align-items: center; gap: 6px; }
      .hnode .nm small i { width: 9px; height: 9px; border-radius: 50%; background: var(--disabled-text-color, #999); }
      .hnode .nm small i.on { background: var(--primary-color); }
      .hnode .spk, .hero .spk { color: var(--state); }
      .hnode .val { width: auto; min-width: 70px; color: var(--state); display: flex; flex-direction: column; text-align: right; }
      .hnode .val b { font-size: 18px; }
      .meter { grid-column: 1 / -1; height: 8px; border-radius: 5px; border: 1px solid var(--divider-color); overflow: hidden; }
      .meter i { display: block; height: 100%; background: var(--state); }
      .hero .ring { width: 80px; height: 80px; flex: none; border-radius: 50%; border: 3px solid var(--state); color: var(--state); display: grid; place-items: center; }
      .hero .ring ha-icon { --mdc-icon-size: 34px; }
      .hero strong { display: block; font-size: 30px; color: var(--state); }
      .hero .spk { margin-left: auto; }
      .scard { border-radius: 22px; background: var(--card-background-color); padding: 14px; margin: 10px 0; }
      .shead { display: flex; justify-content: space-between; align-items: center; font-weight: 600; margin-bottom: 8px; }
      .shead span { color: var(--primary-text-color); }
      .shead b { font-size: 22px; }
      .scard > small { color: var(--secondary-text-color); }
      .chname { display: flex; gap: 8px; align-items: center; font-size: 13px; color: var(--secondary-text-color); margin: 4px 0; }
      .chname input { flex: 1; min-width: 0; max-width: 220px; font: inherit; color: var(--primary-text-color); background: var(--card-background-color); border: 1px solid var(--divider-color); border-radius: 8px; padding: 4px 8px; }
      .states { display: flex; height: 12px; border-radius: 6px; overflow: hidden; border: 1px solid var(--divider-color); margin-top: 6px; }
      .states i { display: block; height: 100%; }
      .gauge { display: block; width: min(280px, 100%); margin: 8px auto; }
      .bars { display: flex; align-items: flex-end; gap: 3px; height: 150px; margin-top: 8px; }
      .bars i { flex: 1; border-radius: 4px 4px 0 0; background: currentColor; }
      .heat { display: grid; grid-template-columns: 40px repeat(24, minmax(0, 1fr)); gap: 2px; margin-top: 8px; align-items: center; }
      .heat small { font-size: 10px; color: var(--secondary-text-color); }
      .heat .hour { grid-column: span 6; }
      .heat i { height: 18px; border-radius: 3px; background: currentColor; }
      .heat i.none { background: var(--divider-color); }
      .minmax { display: flex; gap: 28px; margin-top: 10px; }
      .minmax span { display: flex; flex-direction: column; font-size: 15px; }
      .minmax small { color: var(--secondary-text-color); font-size: 12px; }
      @media (max-width: 500px) { .hnode { grid-template-columns: auto minmax(0, 1fr) auto; } .hnode .spk { display: none; } }
      .rec { background: var(--secondary-background-color); border-radius: 16px; padding: 10px 14px; margin-bottom: 8px; }
      .rec div { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 6px; font-size: 14px; }
      .rec i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 6px; }
    `];
  }
}

if (!customElements.get("mtsw-health-metrics")) customElements.define("mtsw-health-metrics", MtswHealthMetrics);

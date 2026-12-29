/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Zakładka Mapa — pozycje węzłów i linie topologii z danych NeighborInfo.
 *
 * Leaflet jest biblioteką UMD operującą na prawdziwym DOM-ie, więc ten
 * komponent świadomie rezygnuje z shadow DOM (createRenderRoot zwraca
 * sam element). Inaczej trzeba by wstrzykiwać arkusz Leafleta do każdego
 * cienia z osobna i walczyć z pozycjonowaniem kontrolek.
 *
 * Źródło kafli i klucze API dostawców wybiera użytkownik. Zapisujemy je
 * po stronie serwera (meshtastic/map_settings), żeby klucz wpisany raz był
 * widoczny w każdej przeglądarce i w aplikacji mobilnej HA; localStorage
 * zostaje tylko szybkim buforem, żeby mapa nie mrugała przy starcie.
 * Dostawcy zmieniają zasady w trakcie życia integracji
 * (CARTO zaczęło wymagać klucza w sierpniu 2026, OpenStreetMap blokuje
 * klientów spoza swojej polityki), więc zaszycie jednego na stałe oznacza
 * zepsutą mapę przy każdej takiej zmianie.
 */

import { LitElement, html } from "./vendor/lit/lit-element.js";
import { t } from "./i18n.js";
import { signalQuality, SIGNAL_HEX } from "./signal-quality.js";
import "./antenna.js";
import "./horizon.js";
import { attachPlanner } from "./planner/planner-ui.js";
import "./trails.js";
import { escapeHtml } from "./planner/planner-format.js";
import { MapExtras, MAP_EXTRAS_CSS } from "./map-extras.js";
import { TracerouteOverlay } from "./traceroute-layer.js";

const STORAGE_KEY = "mtsw.map.tiles";

const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const ESRI_ATTR = "Kafle &copy; Esri";

/* Domyślny jest Esri: nie wymaga rejestracji ani klucza, ma dobre pokrycie
   Polski i od lat jest jednym z dostawców wymienianych jako darmowe
   w leaflet-providers. */
const TILE_PRESETS = {
  /* Standardowa mapa OpenStreetMap (Mapnik) — ta sama, którą pokazuje
     aplikacja na telefon. HA ustawia w nagłówku strony
     <meta name="referrer" content="same-origin">, więc przeglądarka nie wysyła
     Referera do zewnętrznych serwerów, a serwery kafli OSM odrzucają żądania
     bez niego (zob. operations.osmfoundation.org/policies/tiles). Dlatego kafle
     dostają własny referrerPolicy — Leaflet 1.9 ustawia go na każdym <img>. */
  osm: {
    labelKey: "map.tiles.osm",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: OSM_ATTR,
    maxZoom: 19,
    referrerPolicy: "origin",
  },
  esri_street: {
    labelKey: "map.tiles.esri_street",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    attribution: ESRI_ATTR,
    maxZoom: 19,
  },
  esri_topo: {
    labelKey: "map.tiles.esri_topo",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
    attribution: ESRI_ATTR,
    maxZoom: 19,
  },
  esri_imagery: {
    labelKey: "map.tiles.esri_imagery",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: ESRI_ATTR,
    maxZoom: 19,
  },
  opentopo: {
    labelKey: "map.tiles.opentopo",
    url: "https://tile.opentopomap.org/{z}/{x}/{y}.png",
    attribution: `${OSM_ATTR}, SRTM | &copy; OpenTopoMap (CC-BY-SA)`,
    maxZoom: 17,
  },
  /* CARTO wygląda najlepiej i ma wariant ciemny, ale od sierpnia 2026
     wymaga darmowego klucza — bez niego kafle wracają ze znakiem wodnym. */
  carto: {
    labelKey: "map.tiles.carto",
    url: "https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png",
    darkUrl: "https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png",
    attribution: `${OSM_ATTR} &copy; CARTO`,
    maxZoom: 20,
    needsKey: true,
    keyHintKey: "map.tiles.key_hint_carto",
  },
  /* Dane OSM w stylu OSM Bright, renderowane przez Stadia Maps (darmowy
     poziom, wymaga klucza). To NIE jest standardowa mapa z aplikacji — ta jest
     w presecie "osm" powyżej. */
  osm_bright: {
    labelKey: "map.tiles.osm_bright",
    url: "https://tiles.stadiamaps.com/tiles/osm_bright/{z}/{x}/{y}.png",
    attribution: `${OSM_ATTR} &copy; <a href="https://stadiamaps.com/">Stadia Maps</a>`,
    maxZoom: 20,
    needsKey: true,
    keyParam: "api_key",
    keyHintKey: "map.tiles.key_hint_stadia",
  },
  custom: {
    labelKey: "map.tiles.custom",
    url: "",
    attribution: "",
    maxZoom: 19,
    isCustom: true,
    referrerPolicy: "origin",
  },
};

const DEFAULT_PRESET = "osm";
/* Ciemny motyw: te same kafle OpenStreetMap z odwróconą jasnością, jak
   „OpenStreetMap – ciemna” w aplikacji. Dostawcy kafli nie zmieniamy. */
const DARK_TILES_CLASS = "mtsw-dark-tiles";
const DARK_TILES_CSS = `.${DARK_TILES_CLASS} { filter: invert(1) hue-rotate(180deg) brightness(0.95) contrast(0.9); }`;
const SETTINGS_VERSION = 2;

const BASE_URL = import.meta.url.replace(/\/[^/]+$/, "");

let leafletPromise = null;
let leafletCssText = null;

/* Skrypt Leafleta jest globalny, więc ładujemy go raz na dokument i dopiero
   przy pierwszym wejściu na zakładkę — nie ma powodu ciągnąć 148 KB, jeśli
   ktoś ogląda tylko Radio. */
function loadLeafletScript() {
  if (leafletPromise) {
    return leafletPromise;
  }

  leafletPromise = new Promise((resolve, reject) => {
    if (window.L) {
      resolve(window.L);
      return;
    }
    const script = document.createElement("script");
    script.src = `${BASE_URL}/vendor/leaflet/leaflet.js`;
    script.onload = () => resolve(window.L);
    script.onerror = () => reject(new Error("Nie udało się wczytać Leafleta"));
    document.head.appendChild(script);
  });

  return leafletPromise;
}

/* Arkusz Leafleta musi trafić do tego samego drzewa, w którym stoi mapa.
   Ten komponent renderuje do light DOM, ale sam siedzi w shadow roocie
   panelu — a style z document.head nie przenikają przez granicę cienia.
   Bez nich kafle są zwykłymi obrazkami bez pozycjonowania i rozjeżdżają się
   po stronie. Pobieramy arkusz raz jako tekst i wstawiamy go jako <style>
   do właściwego korzenia. */
async function ensureLeafletCss(root) {
  if (!root || root.querySelector("style[data-mtsw-leaflet]")) {
    return;
  }
  if (leafletCssText === null) {
    const response = await fetch(`${BASE_URL}/vendor/leaflet/leaflet.css`);
    if (!response.ok) {
      throw new Error(`Arkusz Leafleta: HTTP ${response.status}`);
    }
    leafletCssText = await response.text();
  }
  if (root.querySelector("style[data-mtsw-leaflet]")) {
    return;
  }
  const style = document.createElement("style");
  style.setAttribute("data-mtsw-leaflet", "");
  style.textContent = `${leafletCssText}\n${DARK_TILES_CSS}`;
  root.appendChild(style);
}

/* Ustawienia kafli: { preset, customUrl, keys: { <preset>: "klucz" } }.
   Każdy dostawca ma własny klucz — wspólne pole psuło przełączanie między
   nimi. Starszy format miał jedno pole `key`; przypisujemy je temu
   dostawcy, który był wtedy wybrany. */
function normalizeTileSettings(raw) {
  const out = { preset: DEFAULT_PRESET, customUrl: "", keys: {} };
  if (!raw || typeof raw !== "object") {
    return out;
  }
  if (TILE_PRESETS[raw.preset]) {
    out.preset = raw.preset;
  }
  out.customUrl = String(raw.customUrl ?? raw.custom_url ?? "");
  const keys = raw.keys && typeof raw.keys === "object" ? raw.keys : {};
  for (const [id, value] of Object.entries(keys)) {
    if (TILE_PRESETS[id] && TILE_PRESETS[id].needsKey && typeof value === "string" && value.trim()) {
      out.keys[id] = value.trim();
    }
  }
  if (typeof raw.key === "string" && raw.key.trim()) {
    const chosen = TILE_PRESETS[out.preset];
    if (chosen && chosen.needsKey && !out.keys[out.preset]) {
      out.keys[out.preset] = raw.key.trim();
    }
  }
  return out;
}

function loadTileSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const settings = normalizeTileSettings(parsed);
      // Wcześniej domyślnym dostawcą było Esri. Jeśli nikt nie zapisał wyboru
      // już w nowym formacie, traktujemy to jako "nie wybrano" i dajemy OSM.
      if (parsed && !parsed.version && parsed.preset === "esri_street") {
        settings.preset = DEFAULT_PRESET;
      }
      return settings;
    }
  } catch (err) {
    console.debug("MT_SW: nie udało się odczytać ustawień kafli", err);
  }
  return normalizeTileSettings(null);
}

function saveTileSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...settings, version: SETTINGS_VERSION }));
  } catch (err) {
    console.debug("MT_SW: nie udało się zapisać ustawień kafli", err);
  }
}

/* Meshtastic obcina współrzędne do `precisionBits`, więc pozycja jest
   w istocie kwadratem, nie punktem. Promień koła niepewności maleje
   dwukrotnie z każdym bitem — 10 bitów to ~23 km, 19 bitów ~45 m. */
const PRECISION_BASE_METERS = 23905787;
const MIN_PRECISION_BITS = 1;
const MAX_PRECISION_BITS = 31;

function precisionRadius(bits) {
  if (typeof bits !== "number" || bits < MIN_PRECISION_BITS || bits > MAX_PRECISION_BITS) {
    return null;
  }
  return PRECISION_BASE_METERS / Math.pow(2, bits);
}

/* Rozsuwanie nakładających się węzłów.
   Grupujemy po odległości w pikselach przy bieżącym powiększeniu, więc ta sama
   grupa rozjeżdża się płynnie w miarę przybliżania — dokładnie jak w aplikacji.
   Offset liczony jest w przestrzeni ekranu, żeby odstęp był stały wizualnie. */
const CLUSTER_PX = 18;
const SPREAD_PX = 16;
/* Powyżej tylu węzłów w jednym miejscu pojedyncze etykiety i tak nie dadzą
   się przeczytać — zwijamy je w jeden znacznik z liczbą, tak jak w apce. */
const CLUSTER_COLLAPSE_MIN = 5;
/* Startowy widok na telefonie: węzły bez linii, dalej niż tyle od bramki, nie oddalają mapy. */
const PHONE_MAX_WIDTH = 600;
const PHONE_NETWORK_RADIUS_M = 150000;

/* Poniżej tego powiększenia markery zostają na prawdziwych pozycjach.
   Wcześniej rozsuwanie działało na każdym poziomie, więc z oddali grupa
   węzłów zamieniała się w okrąg kółek zamiast wyglądać jak jeden punkt. */
const SPREAD_MIN_ZOOM = 13;
const SPREAD_FULL_ZOOM = 16;

function spreadOverlapping(map, nodes) {
  const zoom = map.getZoom();
  if (zoom < SPREAD_MIN_ZOOM) {
    // Grupujemy po odległości w pikselach na ekranie, nie po dokładnej
    // współrzędnej — węzły oddalone od siebie o kilkadziesiąt metrów i tak
    // renderują się w tym samym miejscu przy dużym oddaleniu, a poprzednie
    // grupowanie po współrzędnej ich nie łapało.
    const groups = [];
    for (const node of nodes) {
      const point = map.latLngToLayerPoint([node.latitude, node.longitude]);
      let group = groups.find((g) => {
        const dx = g.point.x - point.x;
        const dy = g.point.y - point.y;
        return Math.sqrt(dx * dx + dy * dy) <= CLUSTER_PX;
      });
      if (!group) {
        group = { point, members: [] };
        groups.push(group);
      }
      group.members.push(node);
    }

    const placed = [];
    for (const group of groups) {
      if (group.members.length > CLUSTER_COLLAPSE_MIN) {
        // Zbyt wiele węzłów, żeby czytelnie rozpisać etykiety — jeden
        // znacznik z liczbą, klik przybliża i rozsuwa je pojedynczo.
        const lat = group.members.reduce((sum, n) => sum + n.latitude, 0) / group.members.length;
        const lng = group.members.reduce((sum, n) => sum + n.longitude, 0) / group.members.length;
        placed.push({ isCluster: true, count: group.members.length, latlng: [lat, lng] });
        continue;
      }
      group.members.forEach((node, index) => {
        placed.push({
          node,
          latlng: [node.latitude, node.longitude],
          offset: false,
          stackIndex: index,
        });
      });
    }
    return placed;
  }
  // Od progu do pełnego przybliżenia rozsunięcie narasta płynnie,
  // żeby nie „wystrzeliwało" skokowo przy jednym kliknięciu zoomu.
  const ramp = Math.min(1, (zoom - SPREAD_MIN_ZOOM) / (SPREAD_FULL_ZOOM - SPREAD_MIN_ZOOM));

  const placed = [];
  const groups = [];

  for (const node of nodes) {
    const point = map.latLngToLayerPoint([node.latitude, node.longitude]);
    let group = groups.find((g) => {
      const dx = g.point.x - point.x;
      const dy = g.point.y - point.y;
      return Math.sqrt(dx * dx + dy * dy) <= CLUSTER_PX;
    });
    if (!group) {
      group = { point, members: [] };
      groups.push(group);
    }
    group.members.push({ node, point });
  }

  for (const group of groups) {
    if (group.members.length === 1) {
      const only = group.members[0];
      placed.push({
        node: only.node,
        latlng: [only.node.latitude, only.node.longitude],
        offset: false,
        stackIndex: 0,
      });
      continue;
    }
    // Promień rośnie z liczbą węzłów, żeby przy kilkunastu nadal dało się je rozróżnić.
    const radius = (SPREAD_PX + group.members.length * 1.5) * ramp;
    group.members.forEach((member, index) => {
      const angle = (2 * Math.PI * index) / group.members.length;
      const shifted = map.layerPointToLatLng([
        group.point.x + radius * Math.cos(angle),
        group.point.y + radius * Math.sin(angle),
      ]);
      placed.push({ node: member.node, latlng: [shifted.lat, shifted.lng], offset: true });
    });
  }

  return placed;
}

/* Linia sąsiada w kolorze oceny sygnału, takim jak w reszcie panelu (progi presetu bramki). */
function snrColor(snr, dark) {
  if (snr === null || snr === undefined) {
    return "#9E9E9E";
  }
  return SIGNAL_HEX[dark ? "dark" : "light"][signalQuality(snr)];
}

class MeshMapTab extends LitElement {
  static get properties() {
    return {
      hass: { type: Object },
      nodes: { type: Array },
      traceroute: { type: Object },
      neighborsOf: { type: Number },
      openTool: { type: String },
      entryId: { type: String },
      _tool: { type: String },
      showLinks: { type: Boolean },
      showLabels: { type: Boolean },
      showPrecision: { type: Boolean },
      showMqtt: { type: Boolean },
      _maxHops: { type: Number },
      _maxKm: { type: Number },
      _tiles: { type: Object },
      _showFilters: { state: true },
      _showStyles: { state: true },
      _hillshade: { state: true },
      _favOnly: { state: true },
      _maxAge: { state: true },
      _hideInactive: { state: true },
      _hiddenRoles: { state: true },
      _showTileSettings: { type: Boolean },
    };
  }

  constructor() {
    super();
    this.nodes = [];
    this.traceroute = null;
    this._trace = null;
    this.showLinks = true;
    this.showLabels = true;
    this.showPrecision = true;
    this.showMqtt = true;
    this._maxHops = -1; // -1 = bez limitu
    this._maxKm = 0; // 0 = bez limitu
    this._maxAge = 0; // godziny, 0 = dowolny
    this._hiddenRoles = new Set();
    this._hillshade = Boolean(localStorage.getItem("mtsw-hillshade"));
    this._tiles = loadTileSettings();
    this._showTileSettings = false;
    this._extras = new MapExtras(this);
    this._map = null;
    this._markerLayer = null;
    this._linkLayer = null;
    this._tileLayer = null;
    this._tileSignature = null;
    this._fitted = false;
    this._error = null;
    this._remoteRequested = false;
    this._pushTimer = null;
  }

  createRenderRoot() {
    return this;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    this._drawnSignature = null;
    this._zooming = false;
    if (this._trace) {
      this._trace.clear();
      this._trace = null;
    }
    if (this._map) {
      if (this._planner) { this._planner.destroy(); this._planner = null; }
      this._extras.detach();
      this._map.remove();
      this._map = null;
      this._tileLayer = null;
      this._tileSignature = null;
      this._fitted = false;
    }
  }

  _isDark() {
    return Boolean(this.hass && this.hass.themes && this.hass.themes.darkMode);
  }

  /* Adres kafli wraz z kluczem, jeśli dostawca go wymaga. */
  _tileSpec() {
    const preset = TILE_PRESETS[this._tiles.preset] || TILE_PRESETS[DEFAULT_PRESET];
    let url = preset.isCustom ? (this._tiles.customUrl || "").trim() : preset.url;

    if (preset.darkUrl && this._isDark()) {
      url = preset.darkUrl;
    }
    const key = this._tiles.keys[this._tiles.preset];
    if (preset.needsKey && key && url) {
      const keyParam = preset.keyParam || "key";
      url += `${url.includes("?") ? "&" : "?"}${keyParam}=${encodeURIComponent(key)}`;
    }

    return {
      url,
      attribution: preset.isCustom ? OSM_ATTR : preset.attribution,
      maxZoom: preset.maxZoom || 19,
      referrerPolicy: preset.referrerPolicy || false,
      className: preset === TILE_PRESETS.osm && this._isDark() ? DARK_TILES_CLASS : "",
      preset,
    };
  }

  /* Tylko poprawne współrzędne: skończone liczby w zakresie. NaN też jest
     typu "number", a jedna taka linia topologii psuła cały rysownik Canvas
     Leafleta (TypeError: can't access property "x" przy każdym ruchu myszą). */
  /* Filtry jak w aplikacji: liczba skoków i odległość od własnej bramki.
     Węzeł bez znanej liczby skoków albo bez bramki z pozycją nie jest chowany. */
  _passesFilters(node, gateway) {
    if (node.is_gateway) return true;
    if (this._favOnly && !node.is_favorite) return false;
    if (node.role && this._hiddenRoles.has(node.role)) return false;
    const heard = typeof node.last_heard === "number" ? node.last_heard * 1000 : Date.parse(node.last_heard);
    const age = Number.isFinite(heard) ? (Date.now() - heard) / 3600000 : Infinity;
    if (this._maxAge && age > this._maxAge) return false;
    if (this._hideInactive && age > 2) return false;
    if (this._maxHops >= 0 && Number.isFinite(node.hops_away) && node.hops_away > this._maxHops) return false;
    if (this._maxKm > 0 && gateway && window.L) {
      const m = window.L.latLng(gateway.latitude, gateway.longitude).distanceTo([node.latitude, node.longitude]);
      if (m > this._maxKm * 1000) return false;
    }
    return true;
  }

  _positioned() {
    const gateway = (this.nodes || []).find((n) => n.is_gateway && Number.isFinite(n.latitude) && Number.isFinite(n.longitude));
    return (this.nodes || []).filter(
      (node) =>
        (this.showMqtt || !node.via_mqtt) &&
        Number.isFinite(node.latitude) &&
        Number.isFinite(node.longitude) &&
        Math.abs(node.latitude) <= 90 &&
        Math.abs(node.longitude) <= 180 &&
        !(node.latitude === 0 && node.longitude === 0) &&
        this._passesFilters(node, gateway)
    );
  }

  /* Mapa ma sens tylko z rzeczywistym rozmiarem kontenera. fitBounds na
     kontenerze 0×0 (zakładka jeszcze bez układu) dawało powiększenie NaN i od
     tej chwili każda warstwa miała nieprawidłowe granice. */
  _mapReady() {
    if (!this._map) {
      return false;
    }
    const size = this._map.getSize();
    if (!size || size.x <= 0 || size.y <= 0) {
      return false;
    }
    const center = this._map.getCenter();
    if (!Number.isFinite(this._map.getZoom()) || !Number.isFinite(center.lat) || !Number.isFinite(center.lng)) {
      // stan mapy już zepsuty — wracamy do widoku domyślnego i kadrujemy od nowa
      this._map.setView([50.87, 20.63], 9, { animate: false });
      this._fitted = false;
    }
    return true;
  }

  /* Podpis tego, co faktycznie widać na mapie — bez niego mapa rysowała się od
     nowa przy każdej zmianie stanu HA (wiele razy na sekundę). */
  _drawSignature(nodes) {
    return JSON.stringify([
      this.showLinks,
      this.showLabels,
      this.showPrecision,
      nodes.map((node) => [
        node.node_id,
        node.latitude,
        node.longitude,
        node.long_name,
        node.short_name,
        node.is_gateway,
        node.altitude,
        node.snr,
        node.precision_bits,
        (node.neighbors || []).map((neighbor) => [neighbor.node_id, neighbor.snr]),
      ]),
    ]);
  }

  async _ensureMap() {
    // Po błędzie nie próbujemy w kółko: requestUpdate z obsługi błędu wywołuje updated, a ono znów tę funkcję.
    if (this._map || this._error) {
      return;
    }
    const container = this.querySelector(".map-canvas");
    if (!container) {
      return;
    }

    let L;
    try {
      // Arkusz musi być na miejscu przed inicjalizacją — Leaflet odczytuje
      // rozmiar kontenera, a bez stylów ten rozmiar jest bez sensu.
      await ensureLeafletCss(this.getRootNode());
      L = await loadLeafletScript();
    } catch (err) {
      console.error("MT_SW: Leaflet nie wstał", err);
      this._error = t(this.hass, "map.load_failed");
      this.requestUpdate();
      return;
    }
    // w czasie wczytywania mogło przyjść drugie wywołanie i zbudować mapę, albo zakładka zniknęła
    if (this._map || !container.isConnected) {
      return;
    }

    this._map = L.map(container, { preferCanvas: true, zoomControl: false }).setView([50.87, 20.63], 9);
    L.control.zoom({ position: "bottomright" }).addTo(this._map);
    this._applyHillshade(L);
    this._applyTileLayer(L);
    this._extras.attach(L, this._map);
    this._markerLayer = L.layerGroup().addTo(this._map);
    this._linkLayer = L.layerGroup().addTo(this._map);
    this._precisionLayer = L.layerGroup().addTo(this._map);
    this._planner = attachPlanner({ host: this, map: this._map, L, container, hass: this.hass, nodes: this.nodes });
    // Rozsunięcie liczone jest w pikselach, więc po każdej zmianie
    // powiększenia trzeba je przeliczyć od nowa.
    // Warstw nie przebudowujemy w trakcie animacji powiększenia — dodawanie
    // linii do rysownika Canvas w tym momencie kończyło się błędami Leafleta.
    this._map.on("zoomstart", () => {
      this._zooming = true;
    });
    this._map.on("zoomend", () => {
      this._zooming = false;
      this._redraw(true);
    });
    // Kontener zmienia rozmiar (zakładka, obrót telefonu, pasek boczny HA) —
    // mapa musi o tym wiedzieć, a pierwsze kadrowanie czeka na prawdziwy rozmiar.
    if (typeof ResizeObserver !== "undefined") {
      this._resizeObserver = new ResizeObserver(() => {
        if (this._map) {
          this._map.invalidateSize({ animate: false });
          this._redraw(true);
        }
      });
      this._resizeObserver.observe(container);
    }
  }

  /* Warstwę kafli przestawiamy tylko przy faktycznej zmianie adresu —
     odtwarzanie jej przy każdym odświeżeniu migałoby na ekranie. */
  /* Cieniowanie terenu: półprzezroczysta nakładka, domyślnie wyłączona, pamiętana w tej przeglądarce. */
  _applyHillshade(L) {
    if (this._hillLayer) {
      this._map.removeLayer(this._hillLayer);
      this._hillLayer = null;
    }
    if (!this._hillshade) return;
    this._hillLayer = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 19,
      maxNativeZoom: 16,
      opacity: 0.35,
      zIndex: 5,
      attribution: "Hillshade © Esri",
    }).addTo(this._map);
  }

  _toggleHillshade(on) {
    this._hillshade = on;
    localStorage.setItem("mtsw-hillshade", on ? "1" : "");
    if (this._map && window.L) this._applyHillshade(window.L);
  }

  _applyTileLayer(L) {
    const spec = this._tileSpec();
    if (!spec.url) {
      if (this._tileLayer) {
        this._map.removeLayer(this._tileLayer);
        this._tileLayer = null;
        this._tileSignature = null;
      }
      return;
    }
    const tileSignature = `${spec.url}|${spec.className}`;
    if (this._tileLayer && this._tileSignature === tileSignature) {
      return;
    }
    if (this._tileLayer) {
      this._map.removeLayer(this._tileLayer);
    }
    this._tileLayer = L.tileLayer(spec.url, {
      maxZoom: spec.maxZoom,
      attribution: spec.attribution,
      referrerPolicy: spec.referrerPolicy,
      className: spec.className,
    }).addTo(this._map);
    this._tileSignature = tileSignature;
  }

  /* Widok sąsiadów jednego węzła: kadr na niego i sąsiadów, którzy mają pozycję. */
  _fitNeighbors() {
    const node = (this.nodes || []).find((n) => n.node_id === this.neighborsOf);
    if (!node) return;
    const ids = new Set([node.node_id, ...(node.neighbors || []).map((n) => n.node_id)]);
    const points = (this.nodes || [])
      .filter((n) => ids.has(n.node_id) && Number.isFinite(n.latitude) && Number.isFinite(n.longitude) && (n.latitude || n.longitude))
      .map((n) => [n.latitude, n.longitude]);
    if (points.length) this._map.fitBounds(points, { padding: [40, 40], maxZoom: 13 });
  }

  _redraw(force = false) {
    if (!this._map || !window.L || this._zooming || !this._mapReady()) {
      return;
    }
    if (this._syncTraceroute()) {
      return;
    }
    const L = window.L;
    const nodes = this._positioned();
    // rozsunięcie markerów zależy od powiększenia, więc wchodzi do podpisu
    const signature = `${this._map.getZoom()}|${this._drawSignature(nodes)}`;
    if (!force && signature === this._drawnSignature) {
      return;
    }
    this._drawnSignature = signature;

    this._markerLayer.clearLayers();
    this._linkLayer.clearLayers();
    this._precisionLayer.clearLayers();

    const byId = new Map(nodes.map((node) => [node.node_id, node]));

    if (this.showLinks || this.neighborsOf) {
      // Każda para rysowana raz — NeighborInfo bywa obustronne.
      const drawn = new Set();
      for (const node of nodes) {
        if (this.neighborsOf && node.node_id !== this.neighborsOf) continue;
        for (const neighbor of node.neighbors || []) {
          const peer = byId.get(neighbor.node_id);
          if (!peer || peer === node) {
            continue;
          }
          if (peer.latitude === node.latitude && peer.longitude === node.longitude) {
            // linia zerowej długości nie ma czego pokazać
            continue;
          }
          const key = [node.node_id, neighbor.node_id].sort().join("-");
          if (drawn.has(key)) {
            continue;
          }
          drawn.add(key);

          L.polyline(
            [
              [node.latitude, node.longitude],
              [peer.latitude, peer.longitude],
            ],
            { color: snrColor(neighbor.snr, this._isDark()), weight: 2, opacity: 0.7 }
          )
            .bindTooltip(
              `${escapeHtml(node.long_name || node.node_hex)} ↔ ${escapeHtml(
                peer.long_name || peer.node_hex
              )}<br>SNR ${escapeHtml(neighbor.snr ?? "—")} dB`
            )
            .addTo(this._linkLayer);
        }
      }
    }

    if (this.showPrecision) {
      for (const node of nodes) {
        const radius = precisionRadius(node.precision_bits);
        if (radius) {
          L.circle([node.latitude, node.longitude], {
            radius,
            color: "#4FC3F7",
            weight: 1,
            opacity: 0.5,
            fillColor: "#4FC3F7",
            fillOpacity: 0.08,
            interactive: false,
          }).addTo(this._precisionLayer);
        }
      }
    }

    // Linie topologii łączą prawdziwe pozycje; rozsuwamy tylko markery,
    // żeby obraz zasięgu pozostał zgodny z rzeczywistością.
    for (const placement of spreadOverlapping(this._map, nodes)) {
      if (placement.isCluster) {
        L.circleMarker(placement.latlng, {
          radius: Math.min(10 + placement.count * 0.4, 18),
          color: "#2C2D3C",
          weight: 2,
          fillColor: "#F5C839",
          fillOpacity: 0.95,
        })
          .bindTooltip(`${placement.count}`, {
            direction: "center",
            permanent: true,
            className: "mtsw-node-cluster",
          })
          .on("click", () => this._map.flyTo(placement.latlng, SPREAD_MIN_ZOOM + 1, { duration: 0.5 }))
          .addTo(this._markerLayer);
        continue;
      }
      const node = placement.node;
      const name = node.long_name || node.short_name || node.node_hex;
      const marker = L.circleMarker(placement.latlng, {
        radius: node.is_gateway ? 9 : 6,
        color: node.is_gateway ? "#F5C839" : "#2C2D3C",
        weight: 2,
        fillColor: node.is_gateway ? "#F5C839" : "#4FC3F7",
        fillOpacity: 0.9,
      })
        .bindPopup(
          `<strong>${escapeHtml(name)}</strong><br>${escapeHtml(node.node_hex)}` +
            (node.altitude !== null && node.altitude !== undefined ? `<br>${escapeHtml(node.altitude)} m` : "") +
            (node.snr !== null && node.snr !== undefined ? `<br>SNR ${escapeHtml(node.snr)} dB` : "") +
            (placement.offset ? `<br><em>${t(this.hass, "map.offset_note")}</em>` : "")
        )
        .addTo(this._markerLayer);

      // Gdy markery nie są rozsunięte (małe powiększenie), same etykiety
      // rozsuwamy pionowo — inaczej kilka węzłów w jednym punkcie dawałoby
      // jeden napis i nie byłoby widać, że jest ich więcej.
      const stack = placement.offset ? 0 : placement.stackIndex || 0;
      marker.bindTooltip(escapeHtml(this.showLabels ? node.short_name || name : name), {
        direction: "top",
        permanent: Boolean(this.showLabels),
        className: "mtsw-node-label",
        offset: [0, -4 - stack * 9],
      });
    }

    // Kadrujemy tylko raz — inaczej mapa skakałaby przy każdym odświeżeniu.
    if (!this._fitted && nodes.length) {
      this._fitted = true;
      if (nodes.length === 1) {
        this._map.setView([nodes[0].latitude, nodes[0].longitude], 13);
      } else {
        this._fitNodes(nodes);
      }
    }
  }

  /* Kadr obejmuje całą naszą sieć. Na wąskim ekranie węzeł bardzo daleko od
     bramki (bez bramki z pozycją: od środka węzłów) oddala mapę tylko wtedy,
     gdy rysuje się do niego linia połączenia. Sam punkt z pojedynczego pakietu
     zostaje na mapie, ale nie zmienia kadru. */
  _fitNodes(nodes) {
    let points = nodes.map((node) => [node.latitude, node.longitude]);
    const options = { padding: [40, 40], maxZoom: 13 };
    if (this._map.getSize().x < PHONE_MAX_WIDTH) {
      const gateway = nodes.find((node) => node.is_gateway);
      const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
      const center = gateway
        ? [gateway.latitude, gateway.longitude]
        : [median(points.map((p) => p[0])), median(points.map((p) => p[1]))];
      const linked = new Set();
      if (this.showLinks) {
        const byId = new Map(nodes.map((node) => [node.node_id, node]));
        for (const node of nodes) {
          for (const neighbor of node.neighbors || []) {
            const peer = byId.get(neighbor.node_id);
            if (peer && (peer.latitude !== node.latitude || peer.longitude !== node.longitude)) {
              linked.add(node).add(peer);
            }
          }
        }
      }
      const network = nodes
        .filter((node) => linked.has(node) || this._map.distance(center, [node.latitude, node.longitude]) <= PHONE_NETWORK_RADIUS_M)
        .map((node) => [node.latitude, node.longitude]);
      if (network.length) {
        points = network;
      }
      options.padding = [20, 20];
    }
    this._map.fitBounds(points, options);
  }

  /* Podgląd trasy traceroute (traceroute-layer.js) zastępuje zwykłe warstwy:
     pokazuje wyłącznie węzły trasy. Zwraca true, gdy trasa jest aktywna. */
  _syncTraceroute() {
    const layers = [this._markerLayer, this._linkLayer, this._precisionLayer].filter(Boolean);
    if (!this.traceroute) {
      if (this._trace && this._trace.active) {
        this._trace.clear();
        this._drawnSignature = null;
        for (const layer of layers) {
          if (!this._map.hasLayer(layer)) {
            layer.addTo(this._map);
          }
        }
      }
      return false;
    }
    for (const layer of layers) {
      if (this._map.hasLayer(layer)) {
        this._map.removeLayer(layer);
      }
    }
    this._trace = this._trace || new TracerouteOverlay();
    this._trace.sync({
      L: window.L,
      map: this._map,
      view: this.traceroute,
      nodes: this.nodes,
      hass: this.hass,
      onClose: () =>
        this.dispatchEvent(new CustomEvent("mtsw-traceroute-close", { bubbles: true, composed: true })),
    });
    return true;
  }

  /* Planer leży nad kalkulatorem i panoramą, więc otwierając narzędzie zamykamy planer. */
  _toggleTool(tool) {
    this._tool = this._tool === tool ? null : tool;
    if (this._tool && this._planner && this._planner.isOpen) {
      this._planner.close();
    }
  }

  _updateTiles(patch) {
    this._tiles = { ...this._tiles, ...patch };
    saveTileSettings(this._tiles);
    this._pushRemoteTiles();
    if (this._map && window.L) {
      this._applyTileLayer(window.L);
    }
    this.requestUpdate();
  }

  /* Klucz jest przypisany do aktualnie wybranego dostawcy. Pusty klucz
     usuwamy, zamiast trzymać pusty napis. */
  _updateKey(value) {
    const keys = { ...this._tiles.keys };
    const trimmed = String(value || "").trim();
    if (trimmed) {
      keys[this._tiles.preset] = trimmed;
    } else {
      delete keys[this._tiles.preset];
    }
    this._updateTiles({ keys });
  }

  /* Zapis na serwerze z krótkim opóźnieniem — wpisywanie klucza generuje
     serię zmian, a jeden zapis po ostatniej wystarcza. */
  _pushRemoteTiles() {
    if (!this.hass) {
      return;
    }
    clearTimeout(this._pushTimer);
    this._pushTimer = setTimeout(async () => {
      try {
        await this.hass.callWS({
          type: "meshtastic/map_settings_set",
          settings: {
            preset: this._tiles.preset,
            custom_url: this._tiles.customUrl,
            keys: this._tiles.keys,
          },
        });
      } catch (err) {
        console.debug("MT_SW: nie udało się zapisać ustawień mapy na serwerze", err);
      }
    }, 500);
  }

  /* Serwer jest źródłem prawdy. Jeśli jeszcze nic tam nie ma, a w tej
     przeglądarce są ustawienia zapisane wcześniej, przenosimy je na serwer —
     dzięki temu klucz wpisany przed aktualizacją nie przepada. */
  async _loadRemoteTiles() {
    try {
      const result = await this.hass.callWS({ type: "meshtastic/map_settings" });
      const remote = result && result.settings;
      if (remote && Object.keys(remote).length) {
        this._tiles = normalizeTileSettings(remote);
        saveTileSettings(this._tiles);
        if (this._map && window.L) {
          this._applyTileLayer(window.L);
        }
        this.requestUpdate();
      } else if (
        Object.keys(this._tiles.keys).length ||
        this._tiles.preset !== DEFAULT_PRESET ||
        this._tiles.customUrl
      ) {
        this._pushRemoteTiles();
      }
    } catch (err) {
      console.debug("MT_SW: nie udało się odczytać ustawień mapy z serwera", err);
    }
  }

  async updated(changed) {
    if (changed.has("neighborsOf") && this._map) {
      this._redraw(true);
      this._fitNeighbors();
    }
    if (changed.has("openTool") && this.openTool) {
      this._tool = this.openTool;
    }
    if (changed && changed.has("hass") && this.hass && !this._remoteRequested) {
      this._remoteRequested = true;
      this._loadRemoteTiles();
    }
    await this._ensureMap();
    if (this._planner) this._planner.update(this.hass, this.nodes);
    if (this._map) {
      // Kontener dostaje wymiary dopiero po wstawieniu do drzewa.
      this._map.invalidateSize();
      if (window.L) {
        this._applyTileLayer(window.L);
      }
      this._redraw();
    }
  }

  _renderTileSettings() {
    const preset = TILE_PRESETS[this._tiles.preset] || TILE_PRESETS[DEFAULT_PRESET];
    return html`
      <div class="map-tilebar">
        <label class="map-field">
          <span>${t(this.hass, "map.tiles.source")}</span>
          <select
            @change=${(e) => this._updateTiles({ preset: e.target.value })}
          >
            ${Object.entries(TILE_PRESETS).map(
              ([id, cfg]) => html`<option value=${id} ?selected=${id === this._tiles.preset}>
                ${t(this.hass, cfg.labelKey)}
              </option>`
            )}
          </select>
        </label>

        ${preset.isCustom
          ? html`<label class="map-field grow">
              <span>${t(this.hass, "map.tiles.url")}</span>
              <input
                type="text"
                .value=${this._tiles.customUrl}
                placeholder="https://…/{z}/{x}/{y}.png"
                @change=${(e) => this._updateTiles({ customUrl: e.target.value })}
              />
            </label>`
          : ""}

        ${preset.needsKey
          ? html`<label class="map-field grow">
              <span>${t(this.hass, "map.tiles.key")}</span>
              <input
                type="text"
                .value=${this._tiles.keys[this._tiles.preset] || ""}
                placeholder=${t(this.hass, preset.keyHintKey || "map.tiles.key_hint")}
                @change=${(e) => this._updateKey(e.target.value)}
              />
            </label>`
          : ""}
      </div>
      ${preset.needsKey && !this._tiles.keys[this._tiles.preset]
        ? html`<div class="map-hint">${t(this.hass, "map.tiles.key_missing")}</div>`
        : ""}
      ${preset.needsKey && this._tiles.keys[this._tiles.preset]
        ? html`<div class="map-hint">${t(this.hass, "map.tiles.key_saved")}</div>`
        : ""}
    `;
  }

  render() {
    if (!this.hass) {
      return html``;
    }
    const positioned = this._positioned().length;
    const total = (this.nodes || []).length;

    return html`
      <div class="mtsw-map" style="position:relative">
        <div class="map-toolbar">
          <button class="mbtn ${this._showFilters ? "on" : ""}" title=${(this.hass.language || "pl").startsWith("pl") ? "Filtry" : "Filters"} @click=${() => { this._showFilters = !this._showFilters; this._showStyles = false; }}><ha-icon icon="mdi:filter-variant"></ha-icon></button>
          <button class="mbtn ${this._showStyles ? "on" : ""}" title=${t(this.hass, "map.tiles.toggle")} @click=${() => { this._showStyles = !this._showStyles; this._showFilters = false; }}><ha-icon icon="mdi:map-outline"></ha-icon></button>
          <button class="mbtn ${this._extras.open ? "on" : ""}" title=${(this.hass.language || "pl").startsWith("pl") ? "Warstwy" : "Layers"} @click=${() => { this._extras.open = !this._extras.open; this.requestUpdate(); }}><ha-icon icon="mdi:layers-outline"></ha-icon></button>
          <span class="mlp-slot"></span>
          <button class="mbtn ${this._tool === "horizon" ? "on" : ""}" title=${(this.hass.language || "pl").startsWith("pl") ? "Panorama terenu" : "Terrain panorama"} @click=${() => this._toggleTool("horizon")}><ha-icon icon="mdi:image-filter-hdr"></ha-icon></button>
          <button class="mbtn ${this._tool === "antenna" ? "on" : ""}" title=${(this.hass.language || "pl").startsWith("pl") ? "Kalkulator anten" : "Antenna calculator"} @click=${() => this._toggleTool("antenna")}><ha-icon icon="mdi:calculator-variant-outline"></ha-icon></button>
          ${this.neighborsOf
            ? html`<button class="mbtn" title=${(this.hass.language || "pl").startsWith("pl") ? "Zamknij widok sąsiadów" : "Close neighbour view"}
                @click=${() => this.dispatchEvent(new CustomEvent("mtsw-neighbors-close", { bubbles: true, composed: true }))}><ha-icon icon="mdi:account-off"></ha-icon></button>`
            : ""}
          <button class="mbtn" title=${(this.hass.language || "pl").startsWith("pl") ? "Pokaż całą sieć" : "Show whole network"} @click=${() => { this._fitted = false; this._redraw(); }}><ha-icon icon="mdi:crosshairs-gps"></ha-icon></button>
          ${this.hass.user?.is_admin ? html`<button class="mbtn ${this._tool === "trails" ? "on" : ""}" title=${(this.hass.language || "pl").startsWith("pl") ? "Wędrówki i badanie sygnału" : "Hikes and signal survey"} @click=${() => this._toggleTool("trails")}><ha-icon icon="mdi:hiking"></ha-icon></button>` : ""}
        </div>
        ${this._showStyles
          ? html`<div class="map-styles">
              ${Object.entries(TILE_PRESETS).map(
                ([id, cfg]) => html`<button @click=${() => { this._updateTiles({ preset: id }); this._showStyles = false; this._showTileSettings = Boolean(cfg.isCustom || cfg.needsKey); }}>
                  <span>${t(this.hass, cfg.labelKey)}</span>${id === this._tiles.preset ? html`<ha-icon icon="mdi:check"></ha-icon>` : ""}
                </button>`
              )}
              <button @click=${() => { this._showTileSettings = !this._showTileSettings; this._showStyles = false; }}><span>${(this.hass.language || "pl").startsWith("pl") ? "Własne źródło i klucze" : "Custom source and keys"}</span></button>
              <button @click=${() => this._toggleHillshade(!this._hillshade)}><span>${(this.hass.language || "pl").startsWith("pl") ? "Cieniowanie rzeźby terenu" : "Terrain hillshading"}</span>${this._hillshade ? html`<ha-icon icon="mdi:check"></ha-icon>` : ""}</button>
            </div>`
          : ""}
        ${this._showFilters
          ? html`<div class="map-filters">
          <div class="fhead"><b>${(this.hass.language || "pl").startsWith("pl") ? "Filtruj mapę" : "Filter map"}</b>
            <button @click=${() => { this._showFilters = false; }}><ha-icon icon="mdi:close"></ha-icon></button></div>
          <h5>${(this.hass.language || "pl").startsWith("pl") ? "Wyświetlanie" : "Display"}</h5>
          <label><input type="checkbox" .checked=${Boolean(this._favOnly)} @change=${(e) => { this._favOnly = e.target.checked; this._redraw(); }} />${(this.hass.language || "pl").startsWith("pl") ? "Tylko ulubione" : "Favourites only"}</label>
          <label>${(this.hass.language || "pl").startsWith("pl") ? "Ostatnia aktywność" : "Last heard"}
            <select @change=${(e) => { this._maxAge = Number(e.target.value); this._redraw(); }}>
              ${[0, 1, 2, 8, 24, 72, 168].map((v) => html`<option value=${v} ?selected=${v === this._maxAge}>${v ? (v < 48 ? `≤ ${v} h` : `≤ ${v / 24} d`) : (this.hass.language || "pl").startsWith("pl") ? "dowolna" : "any"}</option>`)}
            </select></label>
          <label>
            <input
              type="checkbox"
              .checked=${this.showLinks}
              @change=${(e) => {
                this.showLinks = e.target.checked;
              }}
            />
            ${t(this.hass, "map.show_links")}
          </label>
          <label>
            <input
              type="checkbox"
              .checked=${this.showLabels}
              @change=${(e) => {
                this.showLabels = e.target.checked;
                this._fitted = true;
                this._redraw();
              }}
            />
            ${t(this.hass, "map.show_labels")}
          </label>
          <label>
            <input
              type="checkbox"
              .checked=${this.showPrecision}
              @change=${(e) => {
                this.showPrecision = e.target.checked;
                this._redraw();
              }}
            />
            ${t(this.hass, "map.show_precision")}
          </label>
          <label>
            <input
              type="checkbox"
              .checked=${this.showMqtt}
              @change=${(e) => {
                this.showMqtt = e.target.checked;
                this._redraw();
              }}
            />
            ${t(this.hass, "map.show_mqtt")}
          </label>
          <label>${(this.hass.language || "pl").startsWith("pl") ? "Skoki" : "Hops"}
            <select @change=${(e) => { this._maxHops = Number(e.target.value); this._redraw(); }}>
              ${[-1, 0, 1, 2, 3, 4, 5, 6, 7].map((v) => html`<option value=${v} ?selected=${v === this._maxHops}>${v < 0 ? ((this.hass.language || "pl").startsWith("pl") ? "wszystkie" : "all") : `≤ ${v}`}</option>`)}
            </select></label>
          <label>${(this.hass.language || "pl").startsWith("pl") ? "Odległość" : "Distance"}
            <select @change=${(e) => { this._maxKm = Number(e.target.value); this._redraw(); }}>
              ${[0, 1, 5, 10, 25, 50, 100, 250].map((v) => html`<option value=${v} ?selected=${v === this._maxKm}>${v ? `≤ ${v} km` : ((this.hass.language || "pl").startsWith("pl") ? "bez limitu" : "any")}</option>`)}
            </select></label>
          <h5>${(this.hass.language || "pl").startsWith("pl") ? "Role węzłów" : "Node roles"}</h5>
          <div class="roles">
            ${[...new Set((this.nodes || []).map((x) => x.role).filter(Boolean))].sort().map(
              (role) => html`<button class=${this._hiddenRoles.has(role) ? "" : "on"} @click=${() => {
                const next = new Set(this._hiddenRoles);
                if (!next.delete(role)) next.add(role);
                this._hiddenRoles = next;
                this._redraw();
              }}>${role}</button>`
            )}
          </div>
          <h5>${(this.hass.language || "pl").startsWith("pl") ? "Węzeł" : "Node"}</h5>
          <label><input type="checkbox" .checked=${Boolean(this._hideInactive)} @change=${(e) => { this._hideInactive = e.target.checked; this._redraw(); }} />${(this.hass.language || "pl").startsWith("pl") ? "Schowaj nieaktywne węzły" : "Hide inactive nodes"}</label>
          </div>`
          : ""}
        <span class="map-count">${t(this.hass, "map.count", { n: positioned, total })}</span>
        ${this._showTileSettings ? this._renderTileSettings() : ""}
        ${this._error ? html`<div class="map-error">${this._error}</div>` : ""}
        <div class="map-canvas"></div>
        ${this._extras.render()}
        ${this._tool
          ? html`<div class="tool-pane" style="--mtsw-tab-height:auto;position:absolute;top:64px;right:8px;bottom:8px;width:min(620px,96%);z-index:1000;overflow:auto;background:var(--card-background-color);border:1px solid var(--divider-color);border-radius:16px;box-shadow:0 4px 18px rgba(0,0,0,.3)">
              <button class="map-settings-toggle" style="float:right;margin:8px" @click=${() => { this._tool = null; }}>✕</button>
              ${this._tool === "antenna"
                ? html`<mtsw-antenna-tab .hass=${this.hass}></mtsw-antenna-tab>`
                : this._tool === "trails"
                  ? html`<mtsw-trails .hass=${this.hass} .entryId=${this.entryId} .map=${this._map}></mtsw-trails>`
                  : html`<mtsw-horizon-tab .hass=${this.hass} .nodes=${this.nodes}></mtsw-horizon-tab>`}
            </div>`
          : ""}
      </div>
      <style>
        ${MAP_EXTRAS_CSS}
        .mtsw-map {
          display: flex;
          flex-direction: column;
          height: var(--mtsw-tab-height, calc(100vh - 105px));
          min-height: 320px;
        }
        .mtsw-map .map-toolbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 8px 16px;
          padding: 10px 16px;
          border-bottom: 1px solid var(--divider-color);
          background: var(--card-background-color);
          font-size: 13px;
        }
        .mtsw-map .map-toolbar label {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          cursor: pointer;
        }
        .mtsw-map .map-toolbar-right {
          display: inline-flex;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
        }
        .mtsw-map .map-count {
          color: var(--secondary-text-color);
        }
        .mtsw-map .map-settings-toggle {
          border: 1px solid var(--divider-color);
          border-radius: 8px;
          background: none;
          color: var(--primary-text-color);
          font-family: inherit;
          font-size: 12px;
          padding: 5px 10px;
          cursor: pointer;
        }
        .mtsw-map .map-settings-toggle:hover {
          background: var(--secondary-background-color);
        }
        .mtsw-map .map-tilebar {
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
          padding: 10px 16px;
          border-bottom: 1px solid var(--divider-color);
          background: var(--secondary-background-color);
        }
        .mtsw-map .map-field {
          display: flex;
          flex-direction: column;
          gap: 4px;
          font-size: 12px;
          color: var(--secondary-text-color);
        }
        .mtsw-map .map-field.grow {
          flex: 1;
          min-width: 240px;
        }
        .mtsw-map .map-field select,
        .mtsw-map .map-field input {
          padding: 6px 8px;
          border-radius: 8px;
          border: 1px solid var(--divider-color);
          background: var(--card-background-color);
          color: var(--primary-text-color);
          font-family: inherit;
          font-size: 13px;
        }
        .mtsw-map .map-hint {
          padding: 8px 16px;
          font-size: 12px;
          color: var(--warning-color, #ffa600);
          border-bottom: 1px solid var(--divider-color);
          background: var(--secondary-background-color);
        }
        .mtsw-map .map-error {
          padding: 8px 16px;
          color: var(--error-color, #db4437);
          font-size: 13px;
        }
        .mtsw-map .map-canvas {
          flex: 1;
          min-height: 320px;
          background: var(--secondary-background-color);
        }
        .mtsw-map .mtsw-node-label {
          background: rgba(44, 45, 60, 0.85);
          border: none;
          border-radius: 4px;
          box-shadow: none;
          color: #fff;
          font-size: 11px;
          font-weight: 500;
          line-height: 13px;
          padding: 0px 4px;
          white-space: nowrap;
        }
        .mtsw-map .mtsw-node-label::before {
          display: none;
        }
        .mtsw-map .mtsw-node-cluster {
          background: #f5c839;
          border: 2px solid #2c2d3c;
          border-radius: 50%;
          box-shadow: none;
          color: #2c2d3c;
          font-size: 11px;
          font-weight: 700;
          padding: 2px 6px;
        }
        .mtsw-map .mtsw-node-cluster::before {
          display: none;
        }
        .mtsw-map .leaflet-control-zoom.leaflet-bar { border: none; box-shadow: none; background: none; display: flex; flex-direction: column; gap: 10px; margin: 0 12px 18px 0; }
        .mtsw-map .leaflet-control-zoom.leaflet-bar a { width: 46px; height: 46px; line-height: 44px; font-size: 24px; font-weight: 400; border: 1px solid var(--divider-color) !important; border-radius: 50% !important; background: var(--card-background-color); color: var(--primary-color); box-shadow: 0 2px 8px rgba(0,0,0,.35); }
        .mtsw-map .leaflet-control-zoom.leaflet-bar a.leaflet-disabled { opacity: .4; }
        .mtsw-map .leaflet-container {
          font-family: inherit;
          background: var(--secondary-background-color);
        }
        .mtsw-map .map-toolbar { position: absolute; top: 10px; left: 50%; transform: translateX(-50%); z-index: 1001; display: flex; flex-wrap: nowrap; justify-content: center; align-items: center; gap: 4px; margin: 0; padding: 6px 8px; max-width: calc(100% - 100px); overflow-x: auto; border: 1px solid var(--divider-color); border-radius: 30px; background: var(--card-background-color); box-shadow: 0 4px 16px rgba(0,0,0,.35); }
        .mtsw-map .mbtn { flex: none; width: 44px; height: 44px; border: none; border-radius: 50%; background: none; color: var(--primary-text-color); cursor: pointer; display: grid; place-items: center; }
        .mtsw-map .mbtn.on { background: color-mix(in srgb, var(--primary-color) 22%, transparent); color: var(--primary-color); }
        .mtsw-map .map-filters { position: absolute; top: 72px; left: 50%; transform: translateX(-50%); z-index: 1001; width: min(320px, 92%); max-height: calc(100% - 90px); overflow: auto; display: flex; flex-direction: column; gap: 4px; padding: 14px 18px; border-radius: 22px; background: var(--card-background-color); box-shadow: 0 4px 18px rgba(0,0,0,.35); font-size: 14px; }
        .mtsw-map .map-filters label { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 7px 0; cursor: pointer; }
        .mtsw-map .map-filters select { background: var(--card-background-color); color: inherit; font: inherit; border: 1px solid var(--divider-color); border-radius: 12px; padding: 4px 8px; }
        .mtsw-map .map-filters input { width: 18px; height: 18px; accent-color: var(--primary-color); order: 2; }
        .mtsw-map .map-toolbar .mlp-open { flex: none; width: 44px; height: 44px; padding: 0; border: none; border-radius: 50%; display: grid; place-items: center; background: none; color: var(--primary-text-color); position: relative; }
        .mtsw-map .map-toolbar .mlp-open > span:not(.mlp-badge) { display: none; }
        .mtsw-map .map-toolbar .mlp-open[aria-pressed="true"] { background: color-mix(in srgb, var(--primary-color) 22%, transparent); color: var(--primary-color); }
        .mtsw-map .map-toolbar .mlp-slot { display: contents; }
        .mtsw-map .map-styles { position: absolute; top: 72px; left: 50%; transform: translateX(-50%); z-index: 1002; width: min(300px, 92%); max-height: calc(100% - 90px); overflow: auto; border-radius: 22px; background: var(--card-background-color); box-shadow: 0 4px 18px rgba(0,0,0,.35); padding: 8px 0; }
        .mtsw-map .map-styles button { display: flex; justify-content: space-between; align-items: center; width: 100%; border: none; background: none; color: var(--primary-text-color); font: inherit; padding: 12px 18px; cursor: pointer; text-align: start; }
        .mtsw-map .map-filters .fhead { display: flex; justify-content: space-between; align-items: center; font-size: 20px; }
        .mtsw-map .map-filters .fhead button { border: none; background: none; color: inherit; cursor: pointer; }
        .mtsw-map .map-filters h5 { margin: 12px 0 2px; font-size: 13px; color: var(--primary-color); }
        .mtsw-map .map-filters .roles { display: flex; flex-wrap: wrap; gap: 8px; padding: 6px 0; }
        .mtsw-map .map-filters .roles button { border: 1px solid var(--divider-color); border-radius: 12px; background: none; color: var(--secondary-text-color); font: inherit; font-size: 13px; padding: 7px 12px; cursor: pointer; }
        .mtsw-map .map-filters .roles button.on { border-color: var(--primary-color); color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 12%, transparent); }
        .mtsw-map .map-count { position: absolute; left: 10px; bottom: 10px; z-index: 1000; padding: 5px 12px; border-radius: 14px; background: var(--card-background-color); color: var(--secondary-text-color); font-size: 12px; }
      </style>
    `;
  }
}

/* Dla małych map w szczegółach węzła (minimap.js): ten sam Leaflet, te same
   ustawienia kafli co na zakładce Mapa — dostawcy kafli nie zmieniamy. */
export function resolveTileSpec(settings, dark = false) {
  const preset = TILE_PRESETS[settings.preset] || TILE_PRESETS[DEFAULT_PRESET];
  let url = preset.isCustom ? (settings.customUrl || "").trim() : preset.url;
  if (preset.darkUrl && dark) {
    url = preset.darkUrl;
  }
  const key = settings.keys && settings.keys[settings.preset];
  if (preset.needsKey && key && url) {
    url += `${url.includes("?") ? "&" : "?"}${preset.keyParam || "key"}=${encodeURIComponent(key)}`;
  }
  return {
    url,
    attribution: preset.isCustom ? OSM_ATTR : preset.attribution,
    maxZoom: preset.maxZoom || 19,
    referrerPolicy: preset.referrerPolicy || false,
    className: preset === TILE_PRESETS.osm && dark ? DARK_TILES_CLASS : "",
  };
}

export { loadLeafletScript, ensureLeafletCss, loadTileSettings };

if (!customElements.get("mesh-map-tab")) {
  customElements.define("mesh-map-tab", MeshMapTab);
}

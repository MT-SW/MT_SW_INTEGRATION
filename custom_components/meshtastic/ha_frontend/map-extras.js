/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Dodatki zakładki Mapa: punkty (waypointy), własne warstwy z plików, cieniowanie
 * terenu i radar pogodowy.
 */

import { html } from "./vendor/lit/lit-element.js";
import { escapeHtml } from "./planner/planner-format.js";
import { fileToGeoJson } from "./map-import.js";

const STORE_LAYERS = "mtsw.map.layers";
const STORE_OVERLAYS = "mtsw.map.overlays";

const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch (e) {
    return fallback;
  }
};

export class MapExtras {
  constructor(tab) {
    this.tab = tab;
    this.open = false;
    this.error = "";
    this.form = null;
    this.points = [];
    this.track = { node: null, hours: 24, info: "", list: [] };
    this.channels = [];
    this.files = read(STORE_LAYERS, []);
    this.overlays = { shade: false, radar: false, ...read(STORE_OVERLAYS, {}) };
    this.L = null;
    this.map = null;
  }

  tr(pl, en) {
    return ((this.tab.hass && this.tab.hass.language) || "pl").startsWith("pl") ? pl : en;
  }

  update() {
    this.tab.requestUpdate();
  }

  attach(L, map) {
    this.L = L;
    this.map = map;
    this.shown = new Map();
    this.trackLayer = L.layerGroup().addTo(map);
    this.pointLayer = L.layerGroup().addTo(map);
    map.createPane("mtswShade");
    Object.assign(map.getPane("mtswShade").style, { zIndex: 250, mixBlendMode: "multiply", pointerEvents: "none" });
    this.shade = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}", {
      pane: "mtswShade",
      opacity: 0.45,
      maxZoom: 20,
      maxNativeZoom: 16,
      attribution: "Cieniowanie &copy; Esri",
    });
    this.radar = L.tileLayer.wms("https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows", {
      layers: "conus_bref_qcd",
      format: "image/png",
      transparent: true,
      opacity: 0.6,
      attribution: "Radar: NOAA/NWS",
    });
    map.on("contextmenu", (e) => this.newPoint(e.latlng));
    this.applyOverlays();
    for (const file of this.files) this.showFile(file);
    this.load();
    this.timer = setInterval(() => this.load(), 30000);
  }

  detach() {
    clearInterval(this.timer);
    this.map = null;
  }

  applyOverlays() {
    for (const key of ["shade", "radar"]) {
      if (this.overlays[key]) this[key].addTo(this.map);
      else this[key].remove();
    }
  }

  toggleOverlay(key, on) {
    this.overlays[key] = on;
    localStorage.setItem(STORE_OVERLAYS, JSON.stringify(this.overlays));
    this.applyOverlays();
    this.update();
  }

  /* ── punkty ── */

  async ws(data) {
    return this.tab.hass.callWS({ type: "meshtastic/waypoints", entry_id: this.tab.entryId, ...data });
  }

  async load() {
    if (!this.map || !this.tab.entryId) return;
    try {
      this.setPoints((await this.ws({ action: "list" })).waypoints);
    } catch (err) {
      console.error("MT_SW: punkty na mapie", err);
    }
  }

  setPoints(points) {
    if (!this.map) return;
    this.points = points || [];
    this.pointLayer.clearLayers();
    for (const p of this.points) {
      const icon = p.icon ? String.fromCodePoint(p.icon) : "📍";
      this.L.marker([p.latitude, p.longitude], {
        icon: this.L.divIcon({ className: "mtsw-waypoint", html: escapeHtml(icon), iconSize: [28, 28], iconAnchor: [14, 26] }),
        title: p.name,
      })
        .on("click", () => this.edit(p))
        .addTo(this.pointLayer);
    }
    this.update();
  }

  async openForm(form) {
    this.form = form;
    this.error = "";
    this.open = true;
    this.update();
    try {
      const result = await this.tab.hass.callWS({ type: "meshtastic/channels", entry_id: this.tab.entryId });
      this.channels = (result.channels || []).filter((c) => c.role !== "DISABLED" && c.role !== 0);
      this.update();
    } catch (err) {
      console.error("MT_SW: kanały dla punktu", err);
    }
  }

  newPoint(latlng) {
    const at = latlng.wrap();
    this.openForm({ latitude: at.lat, longitude: at.lng, name: "", description: "", icon: "📍", hours: 24, channel: 0 });
  }

  edit(p) {
    this.openForm({ ...p, icon: p.icon ? String.fromCodePoint(p.icon) : "📍", hours: null });
  }

  async send(action) {
    const f = this.form;
    const data = { action };
    if (f.id) data.waypoint_id = f.id;
    if (action === "save") {
      const expire = f.hours === null ? f.expire || 0 : f.hours ? Math.floor(Date.now() / 1000) + f.hours * 3600 : 0;
      Object.assign(data, {
        latitude: f.latitude,
        longitude: f.longitude,
        name: f.name,
        description: f.description,
        icon: (f.icon || "📍").codePointAt(0),
        channel: f.channel,
        expire,
      });
    }
    try {
      const result = await this.ws(data);
      this.form = null;
      this.error = "";
      this.setPoints(result.waypoints);
    } catch (err) {
      console.error("MT_SW: punkt na mapie", err);
      this.error = this.tr("Nie udało się wysłać punktu.", "Could not send the point.");
      this.update();
    }
  }

  /* ── trasa węzła i pomiar zasięgu (z historii zapisywanej przez panel) ── */

  async showTrack() {
    const t = this.track;
    if (!t.node) return;
    this.error = "";
    try {
      const get = (kind) => this.tab.hass.callWS({ type: "meshtastic/node_history", entry_id: this.tab.entryId, node_id: t.node, kind });
      const [pos, sig] = await Promise.all([get("position"), get("signal")]);
      const from = t.hours ? Date.now() - t.hours * 3600000 : 0;
      t.list = (pos.points || []).filter((p) => p.ts >= from && Number.isFinite(p.latitude) && Number.isFinite(p.longitude) && (p.latitude || p.longitude));
      this.trackLayer.clearLayers();
      const line = t.list.map((p) => [p.latitude, p.longitude]);
      if (!line.length) {
        t.info = this.tr("Brak zapisanych pozycji w tym czasie.", "No positions saved in this period.");
        this.update();
        return;
      }
      const path = this.L.polyline(line, { color: "#7048e8", weight: 3 }).addTo(this.trackLayer);
      // pomiar zasięgu: punkt trasy dostaje sygnał odebrany najbliżej w czasie (do 5 min)
      const signal = (sig.points || []).filter((s) => Number.isFinite(s.snr));
      let measured = 0;
      for (const p of t.list) {
        let best = null;
        for (const s of signal) {
          const gap = Math.abs(s.ts - p.ts);
          if (gap <= 300000 && (!best || gap < Math.abs(best.ts - p.ts))) best = s;
        }
        if (best) measured++;
        const color = !best ? "#868e96" : best.snr >= 5 ? "#2e9e4f" : best.snr >= -7 ? "#f08c00" : "#d6453d";
        this.L.circleMarker([p.latitude, p.longitude], { radius: 5, color, fillOpacity: 0.9 })
          .bindPopup(`${escapeHtml(new Date(p.ts).toLocaleString())}${best ? `<br>SNR ${escapeHtml(best.snr)} dB` : ""}`)
          .addTo(this.trackLayer);
      }
      t.info = this.tr(`Punktów: ${t.list.length}, z pomiarem sygnału: ${measured}`, `Points: ${t.list.length}, with signal: ${measured}`);
      this.map.fitBounds(path.getBounds(), { maxZoom: 15, padding: [20, 20] });
    } catch (err) {
      console.error("MT_SW: trasa węzła", err);
      this.error = this.tr("Nie udało się pobrać trasy.", "Could not load the track.");
    }
    this.update();
  }

  clearTrack() {
    this.trackLayer.clearLayers();
    this.track.list = [];
    this.track.info = "";
    this.update();
  }

  exportGpx() {
    const points = this.track.list
      .map((p) => `<trkpt lat="${p.latitude}" lon="${p.longitude}">${Number.isFinite(p.altitude) ? `<ele>${p.altitude}</ele>` : ""}<time>${new Date(p.ts).toISOString()}</time></trkpt>`)
      .join("");
    const gpx = `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="MT_SW" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${points}</trkseg></trk></gpx>`;
    const url = URL.createObjectURL(new Blob([gpx], { type: "application/gpx+xml" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `trasa-${new Date().toISOString().slice(0, 10)}.gpx`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  renderTrack() {
    const t = this.track;
    const nodes = (this.tab.nodes || []).filter((n) => Number.isFinite(n.latitude));
    return html`<b>${this.tr("Trasa i pomiar zasięgu", "Track and range test")}</b>
      <div class="x-hint">${this.tr("Panel sam zapisuje pozycje węzłów. Kolor punktu pokazuje siłę sygnału (szary = brak pomiaru).", "The panel records node positions by itself. Point colour shows signal strength (grey = no reading).")}</div>
      <div class="x-row">
        <select class="x-grow" @change=${(e) => (t.node = Number(e.target.value) || null)}>
          <option value="">${this.tr("wybierz węzeł", "pick a node")}</option>
          ${nodes.map((n) => html`<option value=${n.node_id} ?selected=${n.node_id === t.node}>${n.long_name || n.short_name || n.node_hex}</option>`)}
        </select>
        <select @change=${(e) => (t.hours = Number(e.target.value))}>
          ${[1, 24, 168, 0].map((h) => html`<option value=${h} ?selected=${h === t.hours}>${h ? (h < 48 ? `${h} h` : `${h / 24} ${this.tr("dni", "days")}`) : this.tr("wszystko", "all")}</option>`)}
        </select>
      </div>
      <div class="x-row">
        <button class="map-settings-toggle" @click=${() => this.showTrack()}>${this.tr("Pokaż", "Show")}</button>
        <button class="map-settings-toggle" ?disabled=${!t.list.length} @click=${() => this.exportGpx()}>${this.tr("Zapisz GPX", "Save GPX")}</button>
        <button class="map-settings-toggle" ?disabled=${!t.list.length} @click=${() => this.clearTrack()}>${this.tr("Wyczyść", "Clear")}</button>
      </div>
      ${t.info ? html`<div class="x-hint">${t.info}</div>` : ""}`;
  }

  /* ── pliki ── */

  showFile(file) {
    if (!this.map || file.hidden) return;
    const layer = this.L.geoJSON(file.data, {
      style: (f) => {
        const p = (f && f.properties) || {};
        return { color: p.stroke || "#e8590c", weight: p["stroke-width"] || 2, fillColor: p.fill || p.stroke || "#e8590c", fillOpacity: p["fill-opacity"] ?? 0.2 };
      },
      pointToLayer: (f, latlng) => this.L.circleMarker(latlng, { radius: 6, color: "#e8590c", fillOpacity: 0.8 }),
      onEachFeature: (f, l) => {
        const p = f.properties || {};
        const text = [p.name, p.description].filter(Boolean).map((v) => escapeHtml(v)).join("<br>");
        if (text) l.bindPopup(text);
      },
    }).addTo(this.map);
    this.shown.set(file.id, layer);
    return layer;
  }

  saveFiles() {
    try {
      localStorage.setItem(STORE_LAYERS, JSON.stringify(this.files));
    } catch (e) {
      this.error = this.tr("Plik jest za duży, żeby go zapamiętać — zniknie po zamknięciu strony.", "The file is too big to be remembered — it disappears when the page is closed.");
    }
    this.update();
  }

  async addFile(input) {
    const file = input.files && input.files[0];
    input.value = "";
    if (!file) return;
    this.error = "";
    try {
      const entry = { id: Date.now(), name: file.name, data: await fileToGeoJson(file), hidden: false };
      const layer = this.showFile(entry);
      this.files = [...this.files, entry];
      const bounds = layer && layer.getBounds();
      if (bounds && bounds.isValid()) this.map.fitBounds(bounds, { maxZoom: 15 });
      this.saveFiles();
    } catch (err) {
      console.error("MT_SW: warstwa z pliku", err);
      this.error = this.tr("Nie udało się wczytać pliku.", "Could not load the file.");
      this.update();
    }
  }

  toggleFile(file, on) {
    file.hidden = !on;
    this.shown.get(file.id)?.remove();
    this.shown.delete(file.id);
    this.showFile(file);
    this.saveFiles();
  }

  removeFile(file) {
    this.shown.get(file.id)?.remove();
    this.shown.delete(file.id);
    this.files = this.files.filter((f) => f !== file);
    this.saveFiles();
  }

  /* ── widok ── */

  _field(label, key, type = "text", max = 100) {
    return html`<label>${label}<input type=${type} maxlength=${max} .value=${String(this.form[key] ?? "")}
      @input=${(e) => (this.form[key] = e.target.value)} /></label>`;
  }

  renderForm() {
    const f = this.form;
    return html`<div class="x-form">
      <b>${f.id ? this.tr("Punkt", "Point") : this.tr("Nowy punkt", "New point")}</b>
      ${this._field(this.tr("Nazwa", "Name"), "name", "text", 29)}
      ${this._field(this.tr("Opis", "Description"), "description", "text", 99)}
      ${this._field(this.tr("Ikona (emoji)", "Icon (emoji)"), "icon", "text", 4)}
      <label>${this.tr("Ważny", "Valid for")}
        <select @change=${(e) => (f.hours = e.target.value === "" ? null : Number(e.target.value))}>
          ${f.id ? html`<option value="" selected>${this.tr("bez zmian", "unchanged")}</option>` : ""}
          ${[1, 8, 24, 168, 0].map((h) => html`<option value=${h} ?selected=${h === f.hours}>${h ? (h < 24 ? `${h} h` : `${h / 24} ${this.tr("dni", "days")}`) : this.tr("bez końca", "forever")}</option>`)}
        </select></label>
      <label>${this.tr("Kanał", "Channel")}
        <select @change=${(e) => (f.channel = Number(e.target.value))}>
          ${(this.channels.length ? this.channels : [{ index: f.channel }]).map((c) => html`<option value=${c.index} ?selected=${c.index === f.channel}>${c.name || `#${c.index}`}</option>`)}
        </select></label>
      <div class="x-row">
        <button class="map-settings-toggle" @click=${() => this.send("save")}>${this.tr("Wyślij", "Send")}</button>
        ${f.id ? html`<button class="map-settings-toggle" @click=${() => this.send("delete")}>${this.tr("Usuń", "Delete")}</button>` : ""}
        <button class="map-settings-toggle" @click=${() => { this.form = null; this.update(); }}>${this.tr("Anuluj", "Cancel")}</button>
      </div>
    </div>`;
  }

  render() {
    if (!this.open) return "";
    return html`<div class="x-pane">
      <div class="x-row"><b class="x-grow">${this.tr("Warstwy i punkty", "Layers and points")}</b>
        <button class="map-settings-toggle" @click=${() => { this.open = false; this.form = null; this.update(); }}>✕</button></div>
      ${this.error ? html`<div class="map-error">${this.error}</div>` : ""}
      ${this.form ? this.renderForm() : ""}
      <label class="x-row"><input type="checkbox" .checked=${this.overlays.shade} @change=${(e) => this.toggleOverlay("shade", e.target.checked)} />${this.tr("Cieniowanie rzeźby terenu", "Terrain hillshade")}</label>
      <label class="x-row"><input type="checkbox" .checked=${this.overlays.radar} @change=${(e) => this.toggleOverlay("radar", e.target.checked)} />${this.tr("Radar pogodowy (tylko USA)", "Weather radar (USA only)")}</label>
      <b>${this.tr("Punkty", "Points")}</b>
      <div class="x-hint">${this.tr("Aby dodać punkt, kliknij mapę prawym przyciskiem lub przytrzymaj palec.", "To add a point, right-click or long-press the map.")}</div>
      <button class="map-settings-toggle" @click=${() => this.newPoint(this.map.getCenter())}>${this.tr("Dodaj na środku mapy", "Add at map centre")}</button>
      ${this.points.map((p) => html`<div class="x-row">
        <button class="x-link x-grow" @click=${() => { this.map.setView([p.latitude, p.longitude], 14); this.edit(p); }}>${p.icon ? String.fromCodePoint(p.icon) : "📍"} ${p.name || this.tr("bez nazwy", "unnamed")}</button></div>`)}
      ${this.renderTrack()}
      <b>${this.tr("Własne warstwy (KML, KMZ, GeoJSON)", "Your layers (KML, KMZ, GeoJSON)")}</b>
      <input type="file" accept=".kml,.kmz,.geojson,.json" @change=${(e) => this.addFile(e.target)} />
      ${this.files.map((f) => html`<div class="x-row">
        <label class="x-grow x-row"><input type="checkbox" .checked=${!f.hidden} @change=${(e) => this.toggleFile(f, e.target.checked)} />${f.name}</label>
        <button class="map-settings-toggle" @click=${() => this.removeFile(f)}>${this.tr("Usuń", "Delete")}</button></div>`)}
    </div>`;
  }
}

export const MAP_EXTRAS_CSS = `
.mtsw-map .x-pane { position: absolute; top: 56px; right: 8px; bottom: 8px; width: min(320px, 92%); z-index: 1000; overflow: auto; display: flex; flex-direction: column; gap: 8px; padding: 10px; font-size: 13px; background: var(--card-background-color); border: 1px solid var(--divider-color); border-radius: 16px; box-shadow: 0 4px 18px rgba(0,0,0,.3); }
.mtsw-map .x-pane > * { flex-shrink: 0; }
.mtsw-map .x-row { display: flex; gap: 6px; align-items: center; }
.mtsw-map .x-grow { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.mtsw-map .x-hint { font-size: 12px; color: var(--secondary-text-color); }
.mtsw-map .x-link { border: 0; background: none; color: var(--primary-text-color); font: inherit; text-align: left; cursor: pointer; }
.mtsw-map .x-form { display: flex; flex-direction: column; gap: 6px; border: 1px solid var(--divider-color); border-radius: 8px; padding: 8px; }
.mtsw-map .x-form label { display: flex; flex-direction: column; font-size: 12px; color: var(--secondary-text-color); }
@media (pointer: coarse) { .mtsw-map input, .mtsw-map select, .mtsw-map textarea { font-size: 16px !important; } }
.mtsw-map .x-form input, .mtsw-map .x-form select { padding: 6px 8px; border-radius: 8px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); font: inherit; }
.mtsw-map .mtsw-waypoint { font-size: 22px; text-align: center; line-height: 28px; }
`;

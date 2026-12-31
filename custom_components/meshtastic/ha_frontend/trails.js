/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Mapa → Wędrówki i badanie sygnału: nagrywanie w Home Assistancie z pozycji bramki,
 * rysowanie trasy i odczytów na mapie, zapis trasy do GPX.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { signalQuality, getSignalPreset } from "./signal-quality.js";

const COLORS = { good: "#ecb31c", fair: "#f4212e", bad: "#b03cff" };

class MtswTrails extends LitElement {
  static get properties() {
    return { hass: { type: Object }, entryId: { type: String }, map: { attribute: false }, _data: { state: true }, _error: { state: true } };
  }

  connectedCallback() {
    super.connectedCallback();
    this._timer = setInterval(() => this._load(), 15000);
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    super.disconnectedCallback();
  }

  updated(changed) {
    if (changed.has("entryId")) this._load();
  }

  async _load(extra = {}) {
    if (!this.hass || !this.entryId) return;
    try {
      this._data = await this.hass.callWS({ type: "meshtastic/trail", entry_id: this.entryId, ...extra });
      this._error = false;
      this._draw();
    } catch (err) {
      console.error("MT_SW: wędrówki", err);
      this._error = true;
    }
  }

  /* Rysunek zostaje na mapie także po zamknięciu okna, do wyczyszczenia zapisu. */
  _draw() {
    const L = window.L;
    if (!L || !this.map) return;
    if (this.map._mtswTrail) this.map.removeLayer(this.map._mtswTrail);
    const layer = L.layerGroup();
    const { track, survey } = this._data;
    if (track.length > 1) L.polyline(track.map((p) => [p[1], p[2]]), { color: "#4ea1ff", weight: 4 }).addTo(layer);
    for (const [, lat, lon, , snr, rssi] of survey) {
      const quality = signalQuality(snr, rssi, getSignalPreset());
      L.circleMarker([lat, lon], { radius: 5, weight: 1, color: COLORS[quality] || "#fff", fillOpacity: 0.7 }).addTo(layer);
    }
    this.map._mtswTrail = layer.addTo(this.map);
  }

  _gpx() {
    const points = this._data.track
      .map(([ts, lat, lon]) => `<trkpt lat="${lat}" lon="${lon}"><time>${new Date(ts * 1000).toISOString()}</time></trkpt>`)
      .join("");
    const xml = `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="MT_SW" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${points}</trkseg></trk></gpx>`;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([xml], { type: "application/gpx+xml" }));
    link.download = "wedrowka.gpx";
    link.click();
    URL.revokeObjectURL(link.href);
  }

  render() {
    const pl = (this.hass?.language || "pl").startsWith("pl");
    const d = this._data;
    if (this._error) return html`<p>${pl ? "Nie udało się wczytać zapisu." : "Could not load the recording."}</p>`;
    if (!d) return html``;
    return html`
      <h3>${pl ? "Wędrówki" : "Hikes"}</h3>
      <p>${pl
        ? "Nagrywa trasę z pozycji bramki. Ma sens, gdy bramka się przemieszcza. Nagrywanie trwa w Home Assistancie także po zamknięciu panelu."
        : "Records a route from the gateway position. Useful when the gateway moves. Recording continues in Home Assistant when the panel is closed."}</p>
      <button class="main" @click=${() => this._load({ hike_on: !d.hike_on })}>${d.hike_on ? (pl ? "Zatrzymaj" : "Stop") : "Start"}</button>
      <button ?disabled=${d.track.length < 2} @click=${() => this._gpx()}>${pl ? "Zapisz jako GPX" : "Save as GPX"}</button>
      <button ?disabled=${!d.track.length} @click=${() => this._load({ clear: "track" })}>${pl ? "Usuń trasę" : "Delete route"}</button>
      <p>${pl ? "Punktów trasy" : "Route points"}: ${d.track.length}</p>

      <h3>${pl ? "Badanie sygnału" : "Signal survey"}</h3>
      <p>${pl
        ? "Tylko nasłuchuje: zapisuje sygnał każdego słyszanego pakietu z pozycją bramki i rysuje go na mapie."
        : "Listen only: stores the signal of every heard packet with the gateway position and draws it on the map."}</p>
      <div class="legend">
        <i style="background:${COLORS.good}"></i>${pl ? "dobry" : "good"}
        <i style="background:${COLORS.fair}"></i>${pl ? "wystarczający" : "fair"}
        <i style="background:${COLORS.bad}"></i>${pl ? "słaby" : "weak"}
      </div>
      <label><input type="checkbox" .checked=${d.survey_on} @change=${(e) => this._load({ survey_on: e.target.checked })} />
        ${pl ? "Nagrywaj" : "Record"} · ${d.survey.length} ${pl ? "odczytów" : "readings"}</label>
      <button ?disabled=${!d.survey.length} @click=${() => this._load({ clear: "survey" })}>${pl ? "Usuń odczyty" : "Delete readings"}</button>
    `;
  }

  static get styles() {
    return css`
      /* iPhone powiększa cały ekran po dotknięciu pola z literami mniejszymi niż 16px i sam nie wraca */
      @media (pointer: coarse) { input, textarea, select { font-size: 16px !important; } }
      :host { display: block; padding: 8px 18px 18px; }
      h3 { margin: 14px 0 6px; }
      p { color: var(--secondary-text-color); font-size: 13px; }
      button { border: 1px solid var(--divider-color); border-radius: 20px; background: none; color: var(--primary-text-color); font: inherit; padding: 9px 16px; margin: 0 6px 6px 0; cursor: pointer; }
      button.main { border-color: var(--primary-color); color: var(--primary-color); }
      button:disabled { opacity: 0.45; cursor: default; }
      label { display: flex; gap: 10px; align-items: center; margin: 10px 0; }
      .legend { display: flex; align-items: center; gap: 6px; font-size: 13px; }
      .legend i { width: 12px; height: 12px; border-radius: 3px; margin-inline-start: 8px; }
    `;
  }
}

if (!customElements.get("mtsw-trails")) {
  customElements.define("mtsw-trails", MtswTrails);
}

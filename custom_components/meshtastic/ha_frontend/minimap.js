/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 */

/*
 * Mała mapa w szczegółach węzła: pozycja (jeden znacznik) albo ślad z historii pozycji.
 * Używa tego samego Leafleta i tych samych ustawień kafli co zakładka Mapa.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { resolveTileSpec, loadLeafletScript, ensureLeafletCss, loadTileSettings } from "./map.js";
import { escapeHtml } from "./planner/planner-format.js";

function validPoint(p) {
  return (
    p &&
    Number.isFinite(Number(p.latitude)) &&
    Number.isFinite(Number(p.longitude)) &&
    Math.abs(p.latitude) <= 90 &&
    Math.abs(p.longitude) <= 180 &&
    !(Number(p.latitude) === 0 && Number(p.longitude) === 0)
  );
}

export class MeshMiniMap extends LitElement {
  static get properties() {
    return {
      points: { type: Array }, // [{latitude, longitude, ts?}]
      track: { type: Boolean }, // true: linia ze śladem, false: jeden znacznik
      selected: { type: Number }, // ts zaznaczonego punktu śladu
      badge: { type: String },
      markers: { attribute: false }, // [{latitude, longitude, label, main}] — zamiast points
      links: { attribute: false }, // [{from, to, color, label}]
      height: { type: Number },
      dark: { type: Boolean },
      _failed: { state: true },
    };
  }

  constructor() {
    super();
    this.points = [];
    this.track = false;
    this.markers = null;
    this.links = null;
    this.height = 200;
    this.dark = false;
    this._map = null;
    this._layer = null;
  }

  static get styles() {
    return css`
      :host {
        display: block;
        position: relative;
        margin: 8px 0;
        /* warstwy Leafleta nie mogą wychodzić ponad ekrany i okna panelu */
        isolation: isolate;
      }
      /* przybliżanie jak w aplikacji: prawy dolny róg, zaokrąglona przezroczysta para */
      .box .leaflet-control-zoom {
        border: none;
        border-radius: 999px;
        overflow: hidden;
        padding: 3px;
        background: color-mix(in srgb, var(--card-background-color, #fff) 82%, transparent);
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
      }
      .box .leaflet-control-zoom a {
        width: var(--zoom-size);
        height: var(--zoom-size);
        line-height: var(--zoom-size);
        border: none;
        border-radius: 50%;
        background: transparent;
        color: var(--primary-text-color);
        font-size: 20px;
      }
      .box .leaflet-control-zoom a.leaflet-disabled {
        opacity: 0.4;
      }
      .box {
        border-radius: 12px;
        overflow: hidden;
        border: 1px solid var(--divider-color);
      }
      .failed {
        padding: 4px 2px;
        font-size: 13px;
        color: var(--error-color, #db4437);
      }
      .badge {
        position: absolute;
        top: 8px;
        right: 8px;
        z-index: 1000;
        background: var(--card-background-color, #fff);
        color: var(--primary-text-color);
        border-radius: 12px;
        padding: 2px 10px;
        font-size: 12px;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
      }
      .leaflet-container {
        font-family: inherit;
        background: var(--secondary-background-color);
      }
    `;
  }

  render() {
    return html`
      <div class="box"><div id="map" style="height:${this.height}px; --zoom-size:${this.height > 200 ? 44 : 32}px"></div></div>
      ${this._failed
        ? html`<div class="failed">${(document.documentElement.lang || navigator.language || "pl").startsWith("pl")
            ? "Nie udało się wczytać mapy."
            : "The map could not be loaded."}</div>`
        : ""}
      ${this.badge ? html`<div class="badge">${this.badge}</div>` : ""}
    `;
  }

  firstUpdated() {
    this._init();
  }

  /* Po odłączeniu i ponownym wpięciu do strony (telefon po powrocie do aplikacji)
     mapę trzeba zbudować od nowa, inaczej zostaje puste tło. */
  connectedCallback() {
    super.connectedCallback();
    if (this.hasUpdated) {
      this._init();
    }
  }

  async _init() {
    if (this._map || this._starting) {
      return;
    }
    this._starting = true;
    try {
      const L = await loadLeafletScript();
      await ensureLeafletCss(this.renderRoot);
      if (!this.isConnected) {
        return;
      }
      const container = this.renderRoot.querySelector("#map");
      this._map = L.map(container, { preferCanvas: true, scrollWheelZoom: false, zoomControl: false });
      const pl = (document.documentElement.lang || navigator.language || "pl").startsWith("pl");
      L.control.zoom({ position: "bottomright", zoomInTitle: pl ? "Przybliż" : "Zoom in", zoomOutTitle: pl ? "Oddal" : "Zoom out" }).addTo(this._map);
      const spec = resolveTileSpec(loadTileSettings(), this.dark);
      if (spec.url) {
        L.tileLayer(spec.url, {
          maxZoom: spec.maxZoom,
          attribution: spec.attribution,
          referrerPolicy: spec.referrerPolicy,
          className: spec.className,
        }).addTo(this._map);
      }
      this._layer = L.layerGroup().addTo(this._map);
      if (typeof ResizeObserver !== "undefined") {
        let empty = !container.clientWidth;
        this._resize = new ResizeObserver(() => {
          if (!this._map) return;
          this._map.invalidateSize({ animate: false });
          // pierwszy prawdziwy rozmiar: kadr trzeba ustawić jeszcze raz
          if (empty && container.clientWidth) {
            empty = false;
            this._draw(true);
          }
        });
        this._resize.observe(container);
      }
      this._draw(true);
    } catch (err) {
      console.error("MT_SW: minimapa", err);
      this._failed = true;
    } finally {
      this._starting = false;
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._resize) {
      this._resize.disconnect();
      this._resize = null;
    }
    if (this._map) {
      this._map.remove();
      this._map = null;
    }
  }

  updated(changed) {
    if (this._map && ["points", "track", "selected", "markers", "links"].some((key) => changed.has(key))) {
      // kadr zmieniamy tylko, gdy zmieniły się punkty — nie przy każdym odświeżeniu listy węzłów
      const key = JSON.stringify([this.points, this.markers, this.track]);
      this._draw(key !== this._fitKey);
    }
  }

  /* Węzeł i jego sąsiedzi: tylko oni, z liniami w kolorze oceny sygnału. */
  _drawNetwork(L, refit) {
    const marks = this.markers.filter(validPoint);
    for (const link of this.links || []) {
      L.polyline(
        [
          [link.from.latitude, link.from.longitude],
          [link.to.latitude, link.to.longitude],
        ],
        { color: link.color, weight: 3, opacity: 0.9 }
      )
        .bindTooltip(escapeHtml(link.label || ""))
        .addTo(this._layer);
    }
    for (const mark of marks) {
      L.circleMarker([mark.latitude, mark.longitude], {
        radius: mark.main ? 8 : 6,
        color: "#fff",
        weight: 2,
        fillColor: mark.main ? "#f44336" : "#4FC3F7",
        fillOpacity: 1,
      })
        .bindTooltip(escapeHtml(mark.label || ""), { permanent: true, direction: "top", offset: [0, -6] })
        .addTo(this._layer);
    }
    if (refit && marks.length) {
      this._map.invalidateSize({ animate: false });
      this._map.fitBounds(L.latLngBounds(marks.map((m) => [m.latitude, m.longitude])), { padding: [30, 30], maxZoom: 14 });
    }
  }

  _draw(refit) {
    const L = window.L;
    if (!L || !this._map || !this._layer) {
      return;
    }
    this._layer.clearLayers();
    this._fitKey = JSON.stringify([this.points, this.markers, this.track]);
    if (this.markers) {
      this._drawNetwork(L, refit);
      return;
    }
    const pts = (this.points || []).filter(validPoint);
    if (!pts.length) {
      return;
    }
    const latlngs = pts.map((p) => [Number(p.latitude), Number(p.longitude)]);
    if (this.track && pts.length > 1) {
      L.polyline(latlngs, { color: "#4FC3F7", weight: 3, opacity: 0.9 }).addTo(this._layer);
      pts.forEach((p, i) => {
        const first = i === 0;
        const last = i === pts.length - 1;
        const isSelected = this.selected !== undefined && p.ts === this.selected;
        if (!(first || last || isSelected)) {
          return;
        }
        const marker = L.circleMarker(latlngs[i], {
          radius: isSelected ? 8 : 6,
          color: "#fff",
          weight: 2,
          fillColor: isSelected ? "#F5C839" : last ? "#f44336" : "#4CAF50",
          fillOpacity: 1,
        }).addTo(this._layer);
        marker.on("click", () =>
          this.dispatchEvent(new CustomEvent("point-select", { detail: { ts: p.ts }, bubbles: true, composed: true }))
        );
      });
    } else {
      const last = latlngs[latlngs.length - 1];
      L.circleMarker(last, { radius: 8, color: "#fff", weight: 2, fillColor: "#f44336", fillOpacity: 1 }).addTo(this._layer);
    }
    if (refit) {
      this._map.invalidateSize({ animate: false });
      if (latlngs.length > 1 && this.track) {
        this._map.fitBounds(L.latLngBounds(latlngs), { padding: [20, 20], maxZoom: 17 });
      } else {
        this._map.setView(latlngs[latlngs.length - 1], 15);
      }
    }
  }
}

if (!customElements.get("mesh-mini-map")) {
  customElements.define("mesh-mini-map", MeshMiniMap);
}

export { validPoint };

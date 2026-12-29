/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 * SPDX-License-Identifier: MIT
 */
/* Kompas do węzła: kierunek i odległość od tego telefonu (położenie i czujniki z przeglądarki).
 * Nic nie jest wysyłane ani zapisywane. */
import { LitElement, html, css } from "./vendor/lit/lit-element.js";

/* Tylko urządzenia dotykowe na bezpiecznym połączeniu (https) z położeniem i czujnikami ruchu. */
export function compassSupported() {
  return Boolean(
    window.isSecureContext && navigator.geolocation && window.DeviceOrientationEvent && window.matchMedia("(pointer: coarse)").matches
  );
}

const rad = (d) => (d * Math.PI) / 180;

export function bearingAndDistance(from, to) {
  const [a, b, dLon] = [rad(from.latitude), rad(to.latitude), rad(to.longitude - from.longitude)];
  const y = Math.sin(dLon) * Math.cos(b);
  const x = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dLon);
  const h = Math.sin((b - a) / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(dLon / 2) ** 2;
  return { bearing: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, metres: 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h))) };
}

class MtswCompass extends LitElement {
  static get properties() {
    return { hass: { type: Object }, _node: { state: true }, _here: { state: true }, _heading: { state: true }, _error: { state: true } };
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.close();
  }

  /* Wołane prosto z dotknięcia: iPhone tylko wtedy pokaże pytanie o czujniki. */
  async open(node) {
    this.close();
    this._node = node;
    this._here = null;
    this._heading = null;
    this._error = "";
    this._onTurn = (e) => {
      const turn = (screen.orientation && screen.orientation.angle) || 0;
      if (typeof e.webkitCompassHeading === "number") this._heading = (e.webkitCompassHeading + turn) % 360;
      else if (e.absolute && typeof e.alpha === "number") this._heading = (360 - e.alpha + turn) % 360;
    };
    this._watch = navigator.geolocation.watchPosition(
      (p) => {
        this._here = p.coords;
        this._error = "";
      },
      (err) => {
        console.warn("MT_SW: kompas bez położenia", err.code);
        this._error = err.code === 1 ? "permission" : "location";
      },
      { enableHighAccuracy: true }
    );
    try {
      if (typeof DeviceOrientationEvent.requestPermission === "function") await DeviceOrientationEvent.requestPermission();
    } catch (err) {
      console.warn("MT_SW: brak zgody na czujniki", err);
    }
    if (!this._node) return;
    window.addEventListener("deviceorientationabsolute", this._onTurn);
    window.addEventListener("deviceorientation", this._onTurn);
  }

  close() {
    this._node = null;
    if (this._watch !== undefined) navigator.geolocation.clearWatch(this._watch);
    this._watch = undefined;
    window.removeEventListener("deviceorientationabsolute", this._onTurn);
    window.removeEventListener("deviceorientation", this._onTurn);
  }

  render() {
    const node = this._node;
    if (!node) return "";
    const pl = ((this.hass && this.hass.language) || "pl").startsWith("pl");
    const to = this._here ? bearingAndDistance(this._here, node) : null;
    const heading = this._heading;
    const dist = to ? (to.metres < 1000 ? `${Math.round(to.metres)} m` : `${(to.metres / 1000).toFixed(1)} km`) : "—";
    const note = this._error === "permission"
      ? pl ? "Aby pokazać odległość i kurs, wymagane jest uprawnienie do lokalizacji." : "Location permission is needed to show distance and bearing."
      : this._error
        ? pl ? "Lokalizacja jest wyłączona. Włącz usługi lokalizacji." : "Location is off. Turn on location services."
        : !to
          ? pl ? "Oczekiwanie na poprawkę GPS, aby obliczyć odległość i kurs." : "Waiting for a GPS fix to compute distance and bearing."
          : heading === null
            ? pl ? "Brak odczytu z czujnika kompasu. Strzałka liczona od północy u góry." : "No compass sensor reading. The arrow assumes north is up."
            : "";
    return html`<div class="back" @click=${(e) => e.target === e.currentTarget && this.close()}>
      <div class="box" role="dialog" aria-label=${pl ? "Kompas" : "Compass"}>
        <div class="head"><h3>${node.long_name || node.short_name || node.node_hex}</h3>
          <button aria-label=${pl ? "Zamknij" : "Close"} @click=${() => this.close()}><ha-icon icon="mdi:close"></ha-icon></button></div>
        <div class="dial" style="transform:rotate(${-(heading || 0)}deg)">
          <span class="north">N</span>
          ${to ? html`<div class="needle" style="transform:rotate(${to.bearing}deg)"><ha-icon icon="mdi:navigation"></ha-icon></div>` : ""}
        </div>
        <p>${pl ? "Kurs" : "Bearing"}: ${to ? `${Math.round(to.bearing)}°` : pl ? "B/D" : "n/a"} · ${pl ? "Dystans" : "Distance"}: ${dist}</p>
        ${note ? html`<p class="note">${note}</p>` : ""}
      </div>
    </div>`;
  }

  static get styles() {
    return css`
      .back { position: fixed; inset: 0; z-index: 2000; background: rgba(0, 0, 0, 0.55); display: flex; align-items: center; justify-content: center; padding: 16px; }
      .box { width: min(340px, 100%); box-sizing: border-box; padding: 16px 20px 20px; border-radius: 24px; background: var(--card-background-color); color: var(--primary-text-color); text-align: center; }
      .head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
      h3 { margin: 0; font-size: 18px; }
      button { border: none; background: none; color: inherit; cursor: pointer; }
      .dial { position: relative; width: 220px; height: 220px; margin: 16px auto; border: 2px solid var(--divider-color); border-radius: 50%; }
      .north { position: absolute; top: 6px; left: 0; right: 0; font-weight: 600; }
      .needle { position: absolute; inset: 0; display: flex; justify-content: center; align-items: flex-start; padding-top: 30px; color: var(--primary-color); --mdc-icon-size: 56px; }
      p { margin: 6px 0; font-size: 14px; }
      .note { color: var(--secondary-text-color); font-size: 13px; }
    `;
  }
}

customElements.define("mtsw-compass", MtswCompass);

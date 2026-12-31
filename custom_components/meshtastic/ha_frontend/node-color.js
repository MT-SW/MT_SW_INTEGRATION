/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Kolor węzła przy generowaniu klucza (Ustawienia → Bezpieczeństwo) — jak w aplikacji.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { t } from "./i18n.js";
import { controlStyles } from "./styles.js";

class MeshNodeColor extends LitElement {
  static get properties() {
    return {
      hass: {},
      entryId: {},
      _color: { state: true },
      _precise: { state: true },
      _seconds: { state: true },
      _result: { state: true },
      _status: { state: true },
    };
  }

  constructor() {
    super();
    this._color = "#ff8800";
    this._precise = false;
    this._seconds = null;
  }

  disconnectedCallback() {
    this._stop = true;
    super.disconnectedCallback();
  }

  async _search() {
    this._stop = false;
    this._result = null;
    this._status = null;
    const limit = this._precise ? 180 : 20;
    const started = Date.now();
    this._seconds = 0;
    try {
      while (!this._stop && Date.now() - started < limit * 1000) {
        const result = await this.hass.callWS({
          type: "meshtastic/vanity_search",
          entry_id: this.entryId,
          color: parseInt(this._color.slice(1), 16),
          precise: this._precise,
        });
        this._seconds = Math.round((Date.now() - started) / 1000);
        if (result.found) {
          this._result = result;
          break;
        }
      }
      if (!this._result && !this._stop) this._status = "color.timeout";
    } catch (err) {
      console.error("MT_SW: kolor węzła", err);
      this._status = "watch.error";
    }
    this._seconds = null;
  }

  async _apply() {
    if (!window.confirm(t(this.hass, "color.confirm"))) return;
    try {
      await this.hass.callWS({
        type: "meshtastic/vanity_apply",
        entry_id: this.entryId,
        public_key: this._result.public_key,
      });
      this._result = null;
      this._status = "color.saved";
    } catch (err) {
      console.error("MT_SW: zapis klucza", err);
      this._status = "watch.error";
    }
  }

  render() {
    if (!this.hass) return html``;
    const busy = this._seconds !== null;
    const found = this._result ? `#${this._result.color.toString(16).padStart(6, "0")}` : "";
    return html`
      <div class="title">${t(this.hass, "color.title")}</div>
      <div class="hint">${t(this.hass, "color.hint")}</div>
      <div class="row">
        <input type="color" .value=${this._color} ?disabled=${busy} @input=${(e) => (this._color = e.target.value)} />
        <select ?disabled=${busy} @change=${(e) => (this._precise = e.target.value === "precise")}>
          <option value="fast">${t(this.hass, "color.fast")}</option>
          <option value="precise">${t(this.hass, "color.precise")}</option>
        </select>
        ${busy
          ? html`<button @click=${() => (this._stop = true)}>${t(this.hass, "color.stop")}</button>
              <span>${t(this.hass, "color.searching", { s: this._seconds })}</span>`
          : html`<button @click=${() => this._search()}>${t(this.hass, "color.search")}</button>`}
      </div>
      ${this._result
        ? html`<div class="row">
            <span class="swatch" style="background:${this._color}"></span>${t(this.hass, "color.chosen")}
            <span class="swatch" style="background:${found}"></span>${t(this.hass, "color.result")} ${found}
            <button @click=${() => this._apply()}>${t(this.hass, "color.apply")}</button>
          </div>`
        : ""}
      ${this._status ? html`<div>${t(this.hass, this._status)}</div>` : ""}
    `;
  }

  static get styles() {
    return [css`
      /* iPhone powiększa cały ekran po dotknięciu pola z literami mniejszymi niż 16px i sam nie wraca */
      @media (pointer: coarse) { input, textarea, select { font-size: 16px !important; } }
      :host { display: block; }
      .title { font-size: 12px; font-weight: 600; text-transform: uppercase; color: var(--secondary-text-color); }
      .hint { font-size: 12px; color: var(--secondary-text-color); margin: 4px 0; }
      .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 8px 0; }
      select, button { background: var(--card-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 8px; padding: 8px 10px; font: inherit; cursor: pointer; }
      input[type="color"] { width: 48px; height: 38px; border: none; background: none; padding: 0; }
      .swatch { width: 24px; height: 24px; border-radius: 6px; border: 1px solid var(--divider-color); }
    `, controlStyles];
  }
}

if (!customElements.get("mesh-node-color")) {
  customElements.define("mesh-node-color", MeshNodeColor);
}

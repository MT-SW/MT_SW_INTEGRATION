/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Raport tygodniowy sieci (Funkcje MT_SW) — domyślnie wyłączony.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { t } from "./i18n.js";
import "./components.js";
import { controlStyles } from "./styles.js";

class MtswReportSettings extends LitElement {
  static get properties() {
    return { hass: {}, entryId: {}, _state: { state: true }, _error: { state: true } };
  }

  updated(changed) {
    if (changed.has("entryId") && this.hass && this.entryId) this._call();
  }

  async _call(data = {}) {
    this._error = false;
    try {
      this._state = await this.hass.callWS({ type: "meshtastic/report", entry_id: this.entryId, ...data });
    } catch (err) {
      console.error("MT_SW: raport tygodniowy", err);
      this._error = true;
    }
  }

  render() {
    if (!this.hass) return html``;
    const last = this._state && this._state.last;
    return html`
      <h4>${t(this.hass, "report.title")}</h4>
      <mesh-toggle
        .label=${t(this.hass, "report.enable")}
        .checked=${Boolean(this._state && this._state.enabled)}
        @change=${(e) => this._call({ enabled: e.detail.checked })}
      ></mesh-toggle>
      <p>${t(this.hass, "report.hint")}</p>
      ${last
        ? html`<div>
            ${new Date(last.at * 1000).toLocaleDateString(this.hass.language)}: ${t(this.hass, "report.message", last)}
          </div>`
        : ""}
      ${this._error ? html`<div class="error">${t(this.hass, "watch.error")}</div>` : ""}
    `;
  }

  static get styles() {
    return [css`
      :host { display: block; background: var(--card-background-color); border-radius: 22px; padding: 16px; }
      h4 { margin: 0 0 12px; font-weight: 500; color: var(--secondary-text-color); font-size: 14px; }
      label { display: flex; gap: 8px; align-items: center; }
      p { font-size: 12px; color: var(--secondary-text-color); }
      .error { color: var(--error-color); }
    `, controlStyles];
  }
}

if (!customElements.get("mtsw-report-settings")) {
  customElements.define("mtsw-report-settings", MtswReportSettings);
}

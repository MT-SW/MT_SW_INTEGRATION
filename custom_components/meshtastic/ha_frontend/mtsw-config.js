/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Ustawienia funkcji MT_SW własnego radia (MT_SW_FIRMWARE v3), czytane i
 * zapisywane przez OnDemand: status aktywności.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { t } from "./i18n.js";
import "./components.js";

class MeshMtswConfig extends LitElement {
  static get properties() {
    return {
      hass: { attribute: false },
      wsCommand: { attribute: false },
      kind: { type: String },
      _state: { state: true },
      _draft: { state: true },
      _busy: { state: true },
      _error: { state: true },
    };
  }

  static get styles() {
    return css`
      :host { display: block; margin-top: 16px; }
      .note { color: var(--secondary-text-color); font-size: 13px; }
      .error { color: var(--error-color); font-size: 13px; }
      button {
        margin-top: 8px; padding: 8px 16px; border: none; border-radius: 8px; cursor: pointer;
        background: var(--primary-color); color: var(--text-primary-color);
      }
      button[disabled] { opacity: 0.5; cursor: default; }
    `;
  }

  connectedCallback() {
    super.connectedCallback();
    if (this._state === undefined) this._load();
  }

  async _call(values) {
    this._busy = true;
    this._error = "";
    const result = await this.wsCommand("meshtastic_ui/mtsw_config", {
      kind: this.kind,
      ...(values ? { values } : {}),
    });
    this._busy = false;
    if (result && result.ok) return result;
    if (result) this._error = t(this.hass, values ? "mtsw.save_failed" : "mtsw.read_failed");
    return result;
  }

  async _load() {
    const result = await this._call();
    // brak wyniku = tego widoku nie obsługujemy (np. zdalne radio) — nic nie pokazujemy
    this._state = result || null;
    this._draft = result && result.config ? { ...result.config } : null;
  }

  async _save(values) {
    if (this._busy) return;
    const result = await this._call(values);
    if (result && result.ok && result.config) this._draft = { ...result.config };
  }

  render() {
    if (this._state === null) return html``;
    const tr = (key) => t(this.hass, key);
    let body;
    if (this._state === undefined) {
      body = html`<div class="note">${tr("mtsw.reading")}</div>`;
    } else if (this._state.ok && this._state.supported === false) {
      body = html`<div class="note">${tr("mtsw.needs_v3")}</div>`;
    } else if (!this._draft) {
      body = html`<button ?disabled=${this._busy} @click=${() => this._load()}>${tr("mtsw.retry")}</button>`;
    } else {
      body = this._renderForm(tr);
    }
    return html`${body}${this._error ? html`<div class="error">${this._error}</div>` : ""}`;
  }

  _renderForm(tr) {
    return html`<mesh-toggle
      .label=${tr("presence.title")}
      .description=${tr("presence.device_summary")}
      .checked=${this._draft.enabled === true}
      .disabled=${this._busy}
      @change=${(e) => this._save({ enabled: e.detail.checked })}
    ></mesh-toggle>`;
  }
}

if (!customElements.get("mesh-mtsw-config")) {
  customElements.define("mesh-mtsw-config", MeshMtswConfig);
}

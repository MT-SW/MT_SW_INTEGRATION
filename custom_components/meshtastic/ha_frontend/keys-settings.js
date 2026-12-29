/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Kto dostaje klucze kanałów: tylko administrator (domyślnie) czy każdy użytkownik
 * Home Assistanta. Sprawdza to serwer (websocket_api.ws_channels).
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { PL } from "./pl-settings.js";
import "./components.js";
import { controlStyles } from "./styles.js";

class MeshSettingsKeys extends LitElement {
  static get properties() {
    return {
      wsCommand: { type: Object },
      _forAll: { type: Boolean, state: true },
      _error: { type: String, state: true },
    };
  }

  constructor() {
    super();
    this._forAll = false;
    this._error = "";
  }

  connectedCallback() {
    super.connectedCallback();
    this._load();
  }

  async _load() {
    const result = await this.wsCommand("meshtastic_ui/ui_settings");
    if (result && result.ok && result.settings) {
      this._forAll = result.settings.keys_for_all === true;
    }
  }

  async _set(forAll) {
    const previous = this._forAll;
    this._forAll = forAll;
    this._error = "";
    const result = await this.wsCommand("meshtastic_ui/ui_settings_set", { settings: { keys_for_all: forAll } });
    if (!result || !result.ok) {
      this._forAll = previous;
      this._error = PL("Could not save the setting.");
    }
  }

  render() {
    return html`
      <mesh-toggle
        .label=${PL("Channel keys visible to all users")}
        .description=${PL("Off: only an administrator gets the channel keys. On: every Home Assistant user can read them.")}
        .checked=${this._forAll}
        @change=${(e) => this._set(e.detail.checked)}
      ></mesh-toggle>
      ${this._error ? html`<div class="error">${this._error}</div>` : ""}
    `;
  }

  static get styles() {
    return [css`
      :host { display: block; margin-bottom: 8px; }
      .error { margin-top: 8px; font-size: 13px; color: var(--error-color, #f44336); }
    `, controlStyles];
  }
}

if (!customElements.get("mesh-settings-keys")) {
  customElements.define("mesh-settings-keys", MeshSettingsKeys);
}

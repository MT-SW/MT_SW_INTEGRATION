/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Udostępnianie kanałów i kontaktu: kod QR i link, jak w aplikacji.
 * Bez nodeId — kanały (z wyborem), z nodeId — kontakt tego węzła.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { t } from "./i18n.js";
import { copyText } from "./message-tools.js";

class MeshShare extends LitElement {
  static get properties() {
    return {
      compact: { type: Boolean },
      hass: {},
      entryId: {},
      nodeId: {},
      _channels: { state: true },
      _result: { state: true },
      _status: { state: true },
    };
  }

  constructor() {
    super();
    this.nodeId = null;
    this._off = new Set();
  }

  updated(changed) {
    // rozwinięty kod zajmuje cały wiersz akcji
    this.toggleAttribute("opened", !this.renderRoot.querySelector("button.qr"));
    if (changed.has("nodeId") || changed.has("entryId")) {
      this._result = null;
      this._channels = null;
      this._status = null;
    }
  }

  async _call(data) {
    this._status = null;
    try {
      return await this.hass.callWS({ entry_id: this.entryId, ...data });
    } catch (err) {
      console.error("MT_SW: udostępnianie", err);
      this._status = "share.failed";
      return null;
    }
  }

  async _open() {
    if (this.nodeId !== null) {
      this._result = await this._call({ type: "meshtastic/share", node_id: this.nodeId });
      return;
    }
    const data = await this._call({ type: "meshtastic/channels" });
    if (!data) return;
    this._off = new Set();
    this._channels = data.channels.filter((c) => c.role !== "DISABLED");
    await this._build();
  }

  async _build() {
    const channels = this._channels.filter((c) => !this._off.has(c.index)).map((c) => c.index);
    this._result = channels.length ? await this._call({ type: "meshtastic/share", channels }) : null;
  }

  render() {
    if (!this.hass) return html``;
    const contact = this.nodeId !== null;
    if (!this._result && !this._channels) {
      return this.compact
        ? html`<button class="qr" title=${t(this.hass, "share.contact")} @click=${() => this._open()}><ha-icon icon="mdi:qrcode"></ha-icon></button>
            ${this._status ? html`<div>${t(this.hass, this._status)}</div>` : ""}`
        : html`<button @click=${() => this._open()}>${t(this.hass, contact ? "share.contact" : "share.channels")}</button>
        ${this._status ? html`<div>${t(this.hass, this._status)}</div>` : ""}`;
    }
    return html`
      ${(this._channels || []).map(
        (c) => html`<label>
          <input
            type="checkbox"
            .checked=${!this._off.has(c.index)}
            @change=${(e) => {
              if (e.target.checked) this._off.delete(c.index);
              else this._off.add(c.index);
              this._build();
            }}
          />
          ${c.display_name || c.name || c.index}
        </label>`
      )}
      ${this._result
        ? html`<img alt=${t(this.hass, "share.qr")} src=${this._result.qr} />
            <div>${t(this.hass, contact ? "share.hint_contact" : "share.hint_channels")}</div>
            <button
              @click=${async () => (this._status = (await copyText(this._result.url)) === false ? "share.failed" : "share.copied")}
            >
              ${t(this.hass, "share.copy")}
            </button>`
        : ""}
      <button
        @click=${() => {
          this._result = null;
          this._channels = null;
          this._status = null;
        }}
      >
        ${t(this.hass, "share.close")}
      </button>
      ${this._status ? html`<div>${t(this.hass, this._status)}</div>` : ""}
    `;
  }

  static get styles() {
    return css`
      /* iPhone powiększa cały ekran po dotknięciu pola z literami mniejszymi niż 16px i sam nie wraca */
      @media (pointer: coarse) { input, textarea, select { font-size: 16px !important; } }
      :host { display: block; margin: 8px 0; }
      label { display: flex; gap: 8px; align-items: center; margin: 4px 0; }
      img { display: block; width: 100%; max-width: 280px; height: auto; margin: 8px 0; image-rendering: pixelated; }
      :host([compact]) > button.qr { width: auto; margin: 0; padding: 10px 26px; background: color-mix(in srgb, var(--primary-color) 14%, transparent); }
      :host > button { display: block; width: calc(100% - 28px); margin: 0 14px 4px; padding: 11px; border-radius: 24px; border-color: var(--primary-color); color: var(--primary-color); }
      button { background: var(--card-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 8px; padding: 8px 12px; margin: 4px 4px 4px 0; font: inherit; cursor: pointer; }
    `;
  }
}

if (!customElements.get("mesh-share")) {
  customElements.define("mesh-share", MeshShare);
}

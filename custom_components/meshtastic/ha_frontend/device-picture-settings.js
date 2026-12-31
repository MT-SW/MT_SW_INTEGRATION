/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Ustawienia → Funkcje MT_SW → Obrazki urządzeń: obudowa czy sama płytka, jak w aplikacji.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import "./components.js";
import { boardPictures, saveBoardPictures } from "./device-images.js";

class MtswDevicePictures extends LitElement {
  static get properties() {
    return { hass: { type: Object }, _board: { state: true }, _info: { state: true } };
  }

  constructor() {
    super();
    this._board = boardPictures();
    this._info = false;
  }

  render() {
    const pl = ((this.hass && this.hass.language) || "pl").startsWith("pl");
    return html`<div class="panel">
      <div class="row">
        <mesh-toggle
          .label=${pl ? "Obrazki urządzeń: same płytki" : "Device pictures: bare boards"}
          .description=${pl
            ? "Dla urządzeń narysowanych w obu wersjach. Wyłączone: urządzenie w obudowie."
            : "For devices we have drawn in both forms. Off: the device in its case."}
          .checked=${this._board}
          @change=${(e) => {
            this._board = e.detail.checked;
            saveBoardPictures(this.hass, this._board);
          }}
        ></mesh-toggle>
        <ha-icon-button .label=${pl ? "Informacja" : "Info"} @click=${() => { this._info = !this._info; }}>
          <ha-icon icon="mdi:information-outline"></ha-icon>
        </ha-icon-button>
      </div>
      ${this._info
        ? html`<p>${pl
            ? "Obie wersje obrazka mają: RAK4631, Heltec V3 i T114. Pozostałe urządzenia mają jeden rysunek i on się nie zmienia. Wybór jest zapisany w Home Assistancie."
            : "We have both drawings for RAK4631, Heltec V3 and T114. The other devices have one drawing and it does not change. The choice is saved in Home Assistant."}</p>`
        : ""}
    </div>`;
  }

  static get styles() {
    return css`
      .panel { background: var(--card-background-color); border-radius: 22px; padding: 16px; }
      .row { display: flex; align-items: center; gap: 8px; }
      mesh-toggle { flex: 1; }
      p { margin: 12px 4px 0; color: var(--secondary-text-color); font-size: 13px; }
    `;
  }
}

if (!customElements.get("mtsw-device-pictures")) {
  customElements.define("mtsw-device-pictures", MtswDevicePictures);
}

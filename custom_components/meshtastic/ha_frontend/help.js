/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 * SPDX-License-Identifier: MIT
 */
/* Ikonka „i” obok SOS: co jest co na liście węzłów — jak „Pomoc listy węzłów” w aplikacji. */
import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import {
  signalBadge,
  snrBands,
  getSignalPreset,
  RSSI_GOOD_THRESHOLD as RG,
  RSSI_FAIR_THRESHOLD as RF,
  RSSI_BAD_THRESHOLD as RB,
} from "./signal-quality.js";

const num = (v) => String(Math.round(v * 10) / 10);

class MtswHelp extends LitElement {
  static get properties() {
    return { hass: { type: Object }, _open: { state: true } };
  }

  render() {
    const pl = ((this.hass && this.hass.language) || "pl").startsWith("pl");
    const title = pl ? "Co jest co" : "What is what";
    return html`
      <ha-icon-button .label=${title} @click=${() => (this._open = true)}><ha-icon icon="mdi:information-outline"></ha-icon></ha-icon-button>
      ${this._open ? this._dialog(pl, title) : ""}
    `;
  }

  _dialog(pl, title) {
    const b = snrBands(getSignalPreset());
    const good = num(b.good);
    const fair = num(b.fair);
    const bad = num(b.bad);
    const signal = [
      ["good", pl ? `Sygnał jest dobry. SNR powyżej ${good} dB, RSSI powyżej ${RG} dBm.` : `Good signal. SNR above ${good} dB, RSSI above ${RG} dBm.`],
      ["fair", pl ? `Sygnał jest wystarczający. SNR powyżej ${fair} do ${good} dB, RSSI powyżej ${RF} do ${RG} dBm.` : `Fair signal. SNR above ${fair} up to ${good} dB, RSSI above ${RF} up to ${RG} dBm.`],
      ["bad", pl ? `Sygnał jest słaby. SNR od ${bad} do ${fair} dB, RSSI powyżej ${RB} do ${RF} dBm.` : `Weak signal. SNR from ${bad} to ${fair} dB, RSSI above ${RB} up to ${RF} dBm.`],
      ["none", pl ? `Brak użytecznego sygnału. SNR poniżej ${bad} dB, RSSI ${RB} dBm lub mniej.` : `No usable signal. SNR below ${bad} dB, RSSI ${RB} dBm or lower.`],
    ];
    const battery = [
      ["var(--primary-color)", pl ? "50% i więcej: dużo energii. Kolor złoty." : "50% and more: plenty of power. Gold."],
      ["#f4212e", pl ? "20% do 49%: robi się mało, pora pomyśleć o ładowaniu. Kolor czerwony." : "20% to 49%: getting low. Red."],
      ["#b03cff", pl ? "Poniżej 20%: węzeł może wkrótce zniknąć z sieci. Kolor fioletowy." : "Below 20%: the node may soon drop off. Purple."],
    ];
    return html`<div class="back" @click=${(e) => e.target === e.currentTarget && (this._open = false)}>
      <div class="box" role="dialog" aria-label=${title}>
        <div class="head"><h2>${title}</h2><button aria-label=${pl ? "Zamknij" : "Close"} @click=${() => (this._open = false)}><ha-icon icon="mdi:close"></ha-icon></button></div>
        <h3>${pl ? "Jakość sygnału" : "Signal quality"}</h3>
        ${signal.map(([q, text]) => html`<div class="row"><span class="mark">${signalBadge(this.hass, q)}</span><p>${text}</p></div>`)}
        <p>${pl
          ? "Progi SNR zmieniają się razem z wybranym presetem modemu, a progi RSSI są takie same dla wszystkich presetów. SNR i RSSI mają kolor zależny od własnej wartości (RSSI po korekcie LNA). Ikona i słowo to ocena z SNR."
          : "SNR thresholds follow the modem preset; RSSI thresholds are the same for all presets. SNR and RSSI are coloured by their own value (RSSI after LNA correction). The icon and word rate the SNR."}</p>
        <h3>${pl ? "Skoki i „przez”" : "Hops and “via”"}</h3>
        <p>${pl
          ? "Skoki to liczba urządzeń, przez które pakiet przeszedł, zanim dotarł do Twojego radia. Im dalej, tym połączenie zwykle słabsze. „Przez” to urządzenie, przez które dotarł do Ciebie ostatni pakiet od tego węzła, czyli ostatni przekaźnik na trasie."
          : "Hops are the number of devices a packet passed before it reached your radio. “Via” is the last relay the latest packet from this node came through."}</p>
        <h3>${pl ? "Poziom baterii" : "Battery level"}</h3>
        ${battery.map(([c, text]) => html`<div class="row"><span class="mark"><ha-icon icon="mdi:battery" style="color:${c}"></ha-icon></span><p>${text}</p></div>`)}
        <div class="row"><span class="mark"><ha-icon icon="mdi:power-plug"></ha-icon></span><p>${pl ? "Zasilanie z zewnątrz (zasilacz lub panel słoneczny): pokazuje się jako zasilanie zewnętrzne, nigdy jako niski poziom." : "External power (mains or solar): shown as external power, never as low."}</p></div>
        <div class="row"><span class="mark">?</span><p>${pl ? "Brak informacji o baterii z tego węzła." : "No battery information from this node."}</p></div>
      </div>
    </div>`;
  }

  static get styles() {
    return css`
      .back { position: fixed; inset: 0; z-index: 2000; background: rgba(0, 0, 0, 0.55); display: flex; align-items: center; justify-content: center; padding: 16px; }
      .box { width: min(520px, 100%); max-height: 100%; overflow-y: auto; box-sizing: border-box; padding: 16px 20px 20px; border-radius: 24px; background: var(--card-background-color); color: var(--primary-text-color); font-size: 14px; line-height: 1.4; }
      .head { display: flex; justify-content: space-between; align-items: center; }
      .head button { border: none; background: none; color: inherit; cursor: pointer; }
      h2 { margin: 0; font-size: 20px; }
      h3 { margin: 18px 0 6px; font-size: 14px; color: var(--primary-color); }
      p { margin: 4px 0; color: var(--secondary-text-color); }
      .row { display: flex; align-items: center; gap: 12px; }
      .mark { flex: 0 0 110px; font-size: 13px; }
    `;
  }
}

customElements.define("mtsw-help", MtswHelp);

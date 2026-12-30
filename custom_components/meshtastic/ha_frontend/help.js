/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 * SPDX-License-Identifier: MIT
 */
/* Ikonka „i” obok SOS, zależna od zakładki — tylko tam, gdzie aplikacja ma własną pomoc: Węzły, Wiadomości, Zdrowie sieci. */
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
    return { hass: { type: Object }, tab: { type: String }, _open: { state: true } };
  }

  willUpdate(changed) {
    if (changed.has("tab")) this._open = false;
  }

  render() {
    if (!["nodes", "messages", "health"].includes(this.tab)) return "";
    const pl = ((this.hass && this.hass.language) || "pl").startsWith("pl");
    const title = {
      nodes: pl ? "Co jest co" : "What is what",
      messages: pl ? "Jak działają rozmowy" : "How conversations work",
      health: pl ? "Jak czytać kolory" : "How to read the colors",
    }[this.tab];
    return html`
      <ha-icon-button .label=${title} @click=${() => (this._open = true)}><ha-icon icon="mdi:information-outline"></ha-icon></ha-icon-button>
      ${this._open ? this._dialog(pl, title) : ""}
    `;
  }

  _dialog(pl, title) {
    const body = { nodes: () => this._nodesHelp(pl), messages: () => this._messagesHelp(pl), health: () => this._healthHelp(pl) }[this.tab]();
    return html`<div class="back" @click=${(e) => e.target === e.currentTarget && (this._open = false)}>
      <div class="box" role="dialog" aria-label=${title}>
        <div class="head"><h2>${title}</h2><button aria-label=${pl ? "Zamknij" : "Close"} @click=${() => (this._open = false)}><ha-icon icon="mdi:close"></ha-icon></button></div>
        ${body}
      </div>
    </div>`;
  }

  /* Jak „Jak działają rozmowy” w aplikacji (i pomoc o wysyłaniu później), opisane tak, jak działa panel. */
  _messagesHelp(pl) {
    const parts = pl
      ? [
          ["Lista rozmów", "Dotknij rozmowy, żeby ją otworzyć. W menu rozmowy (trzy kropki) są: wyszukiwanie, wyciszenie, automatyczne ponawianie i czyszczenie wiadomości. Wyciszone wiadomości nadal się zapisują."],
          ["Wewnątrz rozmowy", "Dotknij wiadomości, żeby dodać reakcję. Trzy kropki na pasku nad wiadomością pozwalają odpowiedzieć, skopiować, przekazać, zobaczyć szczegóły lub usunąć, a na kanale także wyciszyć jedno urządzenie."],
          ["Wyślij później", "Przycisk z zegarem przy polu pisania. Wiadomość czeka w Home Assistancie i wychodzi o wybranej godzinie. W rozmowie prywatnej może też wyjść, gdy nasze radio znów usłyszy tę osobę. Po 7 dniach od terminu przepada."],
          ["Automatyczne ponawianie", "Włączone: wiadomość, która się nie udała, jest wysyłana ponownie sama."],
        ]
      : [
          ["Chat list", "Tap a conversation to open it. The conversation menu (three dots) has: search, mute, automatic retry and clearing messages. Muted messages are still saved."],
          ["Inside a conversation", "Tap a message to add a reaction. The three dots on the bar above it let you reply, copy, forward, see details or delete, and on a channel also mute one device."],
          ["Send later", "The clock button next to the text field. The message waits in Home Assistant and goes out at the chosen time. In a private chat it can also go out when our radio hears that person again. It is dropped 7 days after its time."],
          ["Automatic retry", "When on, a message that failed is sent again by itself."],
        ];
    return parts.map(([h, text]) => html`<h3>${h}</h3><p>${text}</p>`);
  }

  /* Jak okno „Jak czytać kolory” w Kondycji sieci aplikacji (te same progi co w health-metrics.js). */
  _healthHelp(pl) {
    const b = snrBands(getSignalPreset());
    const [good, fair, bad] = [num(b.good), num(b.fair), num(b.bad)];
    const levels = [
      ["var(--primary-color)", pl ? "Dobrze" : "Good"],
      ["#f4212e", pl ? "Średnio" : "Fair"],
      ["#b03cff", pl ? "Źle" : "Bad"],
      ["var(--primary-text-color)", pl ? "Bardzo źle" : "Very bad"],
      ["#4ea1ff", pl ? "Brak danych" : "No data"],
    ];
    const texts = pl
      ? [
          ["Zasilanie", "Dobrze: 50% baterii lub więcej albo zasilanie zewnętrzne. Średnio: 20 do 49%. Źle: 5 do 19%. Bardzo źle: poniżej 5%."],
          ["Sygnał", `SNR ostatniego bezpośredniego odbioru. Dobrze: powyżej ${good} dB. Średnio: od ${fair} do ${good} dB. Źle: od ${bad} do ${fair} dB. Bardzo źle: poniżej ${bad} dB.`],
          ["Eter (zajętość kanału)", "Dobrze: poniżej 15%. Średnio: 15 do 25%. Źle: 25 do 40%. Bardzo źle: 40% lub więcej."],
          ["Sąsiedzi (ile węzłów słyszy dany węzeł)", "Dobrze: 3 lub więcej. Średnio: 2. Źle: 1. Bardzo źle: 0, węzeł jest odizolowany."],
          ["Pozostałe zakładki", "Nie mają ocen, bo ich wartości nie mają jednej granicy między dobrym a złym."],
        ]
      : [
          ["Power", "Good: 50% battery or more, or external power. Fair: 20 to 49%. Bad: 5 to 19%. Very bad: below 5%."],
          ["Signal", `SNR of the last direct reception. Good: above ${good} dB. Fair: ${fair} to ${good} dB. Bad: ${bad} to ${fair} dB. Very bad: below ${bad} dB.`],
          ["Airtime (channel utilization)", "Good: below 15%. Fair: 15 to 25%. Bad: 25 to 40%. Very bad: 40% or more."],
          ["Neighbors (how many nodes a node hears)", "Good: 3 or more. Fair: 2. Bad: 1. Very bad: 0, the node is isolated."],
          ["Other tabs", "They have no ratings, because their values have no single good or bad limit."],
        ];
    return html`<p>${pl ? "Kolor pokazuje, jak węzeł wypada w wybranej zakładce. Obok koloru zawsze jest opis słowny." : "The color shows how a node is doing in the selected tab. A word is always shown next to the color."}</p>
      ${levels.map(([c, word]) => html`<div class="row"><ha-icon icon="mdi:circle" style="color:${c};--mdc-icon-size:14px"></ha-icon><p>${word}</p></div>`)}
      ${texts.map(([h, text]) => html`<h3>${h}</h3><p>${text}</p>`)}`;
  }

  _nodesHelp(pl) {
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
    return html`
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
    `;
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

if (!customElements.get("mtsw-help")) customElements.define("mtsw-help", MtswHelp);

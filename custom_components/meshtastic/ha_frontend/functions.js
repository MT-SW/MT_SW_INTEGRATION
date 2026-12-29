/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Ustawienia → Funkcje MT_SW: wszystkie nasze funkcje w jednym miejscu, w grupach z podstronami.
 * Na końcu „Skróty”: tylko odsyłacze do rzeczy, które mieszkają gdzie indziej.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import "./history.js";
import "./archive.js";
import "./report.js";
import "./chat-settings.js";
import "./keys-settings.js";
import "./nodedb-panel.js";

/* page: podstrona tutaj; where: przejście (tab:, map:, settings: albo sos). */
const ROWS = [
  { where: "sos", icon: "mdi:alarm-light", pl: ["SOS", "Wołanie o pomoc i jego ustawienia"], en: ["SOS", "Call for help and its settings"] },
  { page: "storage", icon: "mdi:database", pl: ["Przechowywanie i baza węzłów", "Co ile i jak długo zapisywać, czyszczenie bazy, miejsce, archiwum wiadomości"], en: ["Storage and node database", "How often and how long to keep data, database cleanup, space, message archive"] },
  { page: "messages", icon: "mdi:message-cog", pl: ["Wiadomości i kanały", "Obrazki, uzupełnianie z sieci, kto widzi klucze"], en: ["Messages and channels", "Images, filling in from the internet, who sees the keys"] },
  { page: "report", icon: "mdi:chart-bar", pl: ["Raport tygodniowy", "Podsumowanie sieci co tydzień"], en: ["Weekly report", "A summary of the network every week"] },
  { page: "planning", icon: "mdi:map-search", pl: ["Planowanie sieci", "Planer łącza, panorama terenu, kalkulator anten"], en: ["Network planning", "Link planner, terrain panorama, antenna calculator"] },
  { page: "tools", icon: "mdi:tools", pl: ["Narzędzia", "Aktualizacja oprogramowania, sniffer, debugowanie"], en: ["Tools", "Firmware update, sniffer, debugging"] },
  { where: "settings:support", icon: "mdi:lifebuoy", pl: ["Pomoc", "Zgłoś błąd lub pomysł, wesprzyj projekt"], en: ["Help", "Report a bug or idea, support the project"] },
];

const SUBROWS = {
  planning: [
    { where: "map:planner", icon: "mdi:map-marker-path", pl: ["Mesh Link Planer", "Łącze radiowe między dwoma punktami, na mapie"], en: ["Mesh Link Planner", "Radio link between two points, on the map"] },
    { where: "map:horizon", icon: "mdi:image-filter-hdr", pl: ["Panorama terenu", "Sylwetka terenu dookoła z węzłami"], en: ["Terrain panorama", "Skyline around you with nodes"] },
    { where: "map:antenna", icon: "mdi:antenna", pl: ["Kalkulator anten", "Wymiary anten oraz straty kabla i złączy"], en: ["Antenna calculator", "Antenna sizes, cable and connector loss"] },
  ],
  tools: [
    { where: "settings:ota", icon: "mdi:update", pl: ["Aktualizacja oprogramowania"], en: ["Firmware update"] },
    { where: "settings:sniffer", icon: "mdi:radar", pl: ["Sniffer"], en: ["Sniffer"] },
    { where: "settings:debug_logs", icon: "mdi:bug-outline", pl: ["Debugowanie"], en: ["Debugging"] },
  ],
};

const SHORTCUTS = [
  { where: "tab:health", icon: "mdi:heart-pulse", pl: ["Zdrowie sieci", "Zakładka na pasku"], en: ["Network health", "A tab on the bar"] },
  { where: "settings:user", icon: "mdi:account-clock", pl: ["Status aktywności", "W ustawieniu „Użytkownik”"], en: ["Activity status", "Under “User”"] },
  { where: "settings:lora", icon: "mdi:signal", pl: ["Korekta sygnału", "W ustawieniu „LoRa”"], en: ["Signal correction", "Under “LoRa”"] },
  { where: "settings:telemetry", icon: "mdi:chart-timeline-variant", pl: ["Częstość statystyk", "W module „Telemetria”"], en: ["Statistics interval", "In the “Telemetry” module"] },
];

/* Wiersze dla wyszukiwarki ustawień: także to, co siedzi na podstronach. */
export const MTSW_SEARCH = [
  ...ROWS,
  ...SUBROWS.planning,
  ...SUBROWS.tools,
  { page: "storage", icon: "mdi:timer-outline", pl: ["Zapis danych naszego radia"], en: ["Saving our radio's data"] },
  { page: "storage", icon: "mdi:history", pl: ["Jak długo trzymać historię"], en: ["How long to keep history"] },
  { page: "storage", icon: "mdi:broom", pl: ["Wyczyść bazę węzłów"], en: ["Clean node database"] },
  { page: "storage", icon: "mdi:archive-outline", pl: ["Archiwum wiadomości"], en: ["Message archive"] },
  { page: "messages", icon: "mdi:image", pl: ["Czat i obrazki"], en: ["Chat and images"] },
  { page: "messages", icon: "mdi:cloud-download-outline", pl: ["Uzupełnij z sieci"], en: ["Fill in from the internet"] },
  { page: "messages", icon: "mdi:key-variant", pl: ["Klucze kanałów"], en: ["Channel keys"] },
];

class MtswFunctionsTab extends LitElement {
  static get properties() {
    return { hass: { type: Object }, entryId: { type: String }, wsCommand: { type: Object }, page: { type: String } };
  }

  _lang() {
    return ((this.hass && this.hass.language) || "pl").startsWith("pl") ? "pl" : "en";
  }

  _go(where) {
    this.dispatchEvent(new CustomEvent("mtsw-goto", { detail: { where }, bubbles: true, composed: true }));
  }

  _open(page) {
    this.dispatchEvent(new CustomEvent("mtsw-page", { detail: { page } }));
    this.scrollIntoView({ block: "start" });
  }

  _row(item) {
    const [title, note] = item[this._lang()];
    return html`<button class="item" @click=${() => (item.page ? this._open(item.page) : this._go(item.where))}>
      <ha-icon icon=${item.icon}></ha-icon>
      <span><b>${title}</b>${note ? html`<small>${note}</small>` : ""}</span>
      <ha-icon class="go" icon="mdi:chevron-right"></ha-icon>
    </button>`;
  }

  _renderPage(page) {
    switch (page) {
      case "storage":
        return html`<mesh-settings-storage .wsCommand=${this.wsCommand}></mesh-settings-storage>
          <mtsw-archive-settings .hass=${this.hass} .entryId=${this.entryId}></mtsw-archive-settings>`;
      case "messages":
        return html`<mesh-settings-chat .wsCommand=${this.wsCommand}></mesh-settings-chat>
          <mtsw-history-settings .hass=${this.hass} .entryId=${this.entryId}></mtsw-history-settings>
          <mesh-settings-keys .wsCommand=${this.wsCommand}></mesh-settings-keys>`;
      case "report":
        return html`<mtsw-report-settings .hass=${this.hass} .entryId=${this.entryId}></mtsw-report-settings>`;
      default:
        return html`<div class="list">${(SUBROWS[page] || []).map((i) => this._row(i))}</div>`;
    }
  }

  render() {
    const page = ROWS.find((x) => x.page && x.page === this.page);
    if (page) {
      return html`<div class="wrap">
        <button class="back" @click=${() => this._open(null)}>
          <ha-icon icon="mdi:arrow-left"></ha-icon>${page[this._lang()][0]}
        </button>
        ${this._renderPage(page.page)}
      </div>`;
    }
    return html`<div class="wrap">
      <div class="list">${ROWS.map((i) => this._row(i))}</div>
      <h4>${this._lang() === "pl" ? "Skróty" : "Shortcuts"}</h4>
      <div class="list">${SHORTCUTS.map((i) => this._row(i))}</div>
    </div>`;
  }

  static get styles() {
    return css`
      :host { display: block; }
      .wrap { max-width: 720px; margin: 0 auto; }
      h4 { margin: 20px 16px 8px; font-weight: 600; font-size: 15px; color: var(--primary-color); }
      .list { background: var(--card-background-color); border-radius: 22px; overflow: hidden; }
      .item { display: flex; gap: 16px; align-items: center; width: 100%; padding: 14px 16px; border: none; background: none; color: var(--primary-text-color); font: inherit; text-align: left; cursor: pointer; }
      .item:hover { background: var(--secondary-background-color); }
      ha-icon { color: var(--secondary-text-color); flex: none; }
      .go { margin-left: auto; }
      span { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
      b { font-weight: 600; }
      small { color: var(--secondary-text-color); font-size: 13px; }
      .back { display: flex; align-items: center; gap: 12px; border: none; background: none; color: var(--primary-text-color); font: inherit; font-size: 20px; padding: 6px 4px 14px; cursor: pointer; }
    `;
  }
}

if (!customElements.get("mtsw-functions-tab")) {
  customElements.define("mtsw-functions-tab", MtswFunctionsTab);
}

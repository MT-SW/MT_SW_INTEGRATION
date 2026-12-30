/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Ustawienia → Funkcje MT_SW: wszystkie nasze funkcje w jednym miejscu, w grupach z podstronami.
 * W „Skrótach”: tylko odsyłacze do rzeczy, które mieszkają gdzie indziej.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import "./sos.js";
import "./history.js";
import "./archive.js";
import "./report.js";
import "./chat-settings.js";
import "./keys-settings.js";
import "./nodedb-panel.js";
import "./device-picture-settings.js";

/* page: podstrona tutaj; where: przejście (tab:, map: albo settings:).
   Działy i kolejność jak na ekranie „Funkcje MT_SW” w aplikacji. */
const STORAGE = { page: "storage", icon: "mdi:database", pl: ["Dane, logi i diagnostyka", "Co ile i jak długo zapisywać, miejsce, archiwum wiadomości"], en: ["Data, logs and diagnostics", "How often and how long to keep data, space, message archive"] };

const NODEDB = { page: "nodedb", icon: "mdi:broom", pl: ["Wyczyść bazę węzłów", "Usuwanie starych i nieznanych węzłów z radia, także automatycznie"], en: ["Clean node database", "Removing old and unknown nodes from the radio, also automatically"] };

const PICTURES = { page: "pictures", icon: "mdi:cube-outline", pl: ["Obrazki urządzeń", "W obudowie albo sama płytka"], en: ["Device pictures", "In a case or the bare board"] };

const SECTIONS = [
  { pl: "Przełączniki", en: "Switches", rows: [
    { page: "messages", icon: "mdi:message-cog", pl: ["Wiadomości i kanały", "Obrazki, uzupełnianie z sieci, kto widzi klucze"], en: ["Messages and channels", "Images, filling in from the internet, who sees the keys"] },
    { page: "report", icon: "mdi:chart-bar", pl: ["Raport tygodniowy", "Podsumowanie sieci co tydzień"], en: ["Weekly report", "A summary of the network every week"] },
  ] },
  { pl: "Wygląd, dane i asystent", en: "Look, data and assistant", rows: [PICTURES, STORAGE, NODEDB] },
  { pl: "Planowanie sieci", en: "Network planning", rows: [
    { where: "map:planner", icon: "mdi:map-marker-path", pl: ["Mesh Link Planer", "Łącze radiowe między dwoma punktami, na mapie"], en: ["Mesh Link Planner", "Radio link between two points, on the map"] },
    { where: "map:horizon", icon: "mdi:image-filter-hdr", pl: ["Panorama terenu", "Sylwetka terenu dookoła z węzłami"], en: ["Terrain panorama", "Skyline around you with nodes"] },
    { where: "map:antenna", icon: "mdi:antenna", pl: ["Kalkulator anten", "Wymiary anten oraz straty kabla i złączy"], en: ["Antenna calculator", "Antenna sizes, cable and connector loss"] },
    { where: "settings:ota", icon: "mdi:update", pl: ["Aktualizacja oprogramowania"], en: ["Firmware update"] },
  ] },
  { pl: "Bezpieczeństwo i obecność", en: "Safety and presence", rows: [
    { page: "sos", icon: "mdi:alarm-light", pl: ["SOS", "Ustawienia alarmu i odebrane wezwania"], en: ["SOS", "Alarm settings and received calls"] },
    { where: "settings:user", icon: "mdi:account-clock", pl: ["Status aktywności", "W ustawieniu „Użytkownik”"], en: ["Activity status", "Under “User”"] },
  ] },
  { pl: "Skróty", en: "Shortcuts", rows: [
    { where: "settings:security", icon: "mdi:palette", pl: ["Kolor węzła", "W ustawieniu „Bezpieczeństwo”"], en: ["Node color", "Under “Security”"] },
    { where: "settings:lora", icon: "mdi:signal", pl: ["LoRa", "Także korekta sygnału"], en: ["LoRa", "Also signal correction"] },
        { where: "settings:sniffer", icon: "mdi:radar", pl: ["Sniffer"], en: ["Sniffer"] },
    { where: "settings:telemetry", icon: "mdi:chart-timeline-variant", pl: ["Częstość statystyk", "W module „Telemetria”"], en: ["Statistics interval", "In the “Telemetry” module"] },
    { where: "settings:debug_logs", icon: "mdi:bug-outline", pl: ["Debugowanie"], en: ["Debugging"] },
    { where: "tab:health", icon: "mdi:heart-pulse", pl: ["Zdrowie sieci", "Zakładka na pasku"], en: ["Network health", "A tab on the bar"] },
  ] },
  { pl: "Pomoc", en: "Help", rows: [
    { where: "settings:support", icon: "mdi:lifebuoy", pl: ["Pomoc", "Zgłoś błąd lub pomysł, wesprzyj projekt"], en: ["Help", "Report a bug or idea, support the project"] },
  ] },
];

const PAGES = SECTIONS.flatMap((section) => (section.pl === "Skróty" ? [] : section.rows)).filter((row) => row.page);

/* Wiersze dla wyszukiwarki ustawień: także to, co siedzi na podstronach. */
export const MTSW_SEARCH = [
  ...SECTIONS.filter((section) => section.pl !== "Skróty").flatMap((section) => section.rows),
  { page: "storage", icon: "mdi:timer-outline", pl: ["Zapis danych naszego radia"], en: ["Saving our radio's data"] },
  { page: "storage", icon: "mdi:history", pl: ["Jak długo trzymać historię"], en: ["How long to keep history"] },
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
      case "sos":
        return html`<mtsw-sos-settings .hass=${this.hass} .entryId=${this.entryId}></mtsw-sos-settings>`;
      case "storage":
        return html`<mesh-settings-storage .wsCommand=${this.wsCommand}></mesh-settings-storage>
          <mtsw-archive-settings .hass=${this.hass} .entryId=${this.entryId}></mtsw-archive-settings>`;
      case "nodedb":
        return html`<div class="panel"><mesh-nodedb-cleanup .wsCommand=${this.wsCommand}></mesh-nodedb-cleanup></div>`;
      case "messages":
        return html`<mesh-settings-chat .wsCommand=${this.wsCommand}></mesh-settings-chat>
          <mtsw-history-settings .hass=${this.hass} .entryId=${this.entryId}></mtsw-history-settings>
          <mesh-settings-keys .wsCommand=${this.wsCommand}></mesh-settings-keys>`;
      case "pictures":
        return html`<mtsw-device-pictures .hass=${this.hass}></mtsw-device-pictures>`;
      case "report":
        return html`<mtsw-report-settings .hass=${this.hass} .entryId=${this.entryId}></mtsw-report-settings>`;
      default:
        return html``;
    }
  }

  render() {
    const page = PAGES.find((x) => x.page === this.page);
    if (page) {
      return html`<div class="wrap">
        <button class="back" @click=${() => this._open(null)}>
          <ha-icon icon="mdi:arrow-left"></ha-icon>${page[this._lang()][0]}
        </button>
        ${this._renderPage(page.page)}
      </div>`;
    }
    return html`<div class="wrap">
      ${SECTIONS.map((section) => html`
        <h4>${section[this._lang()]}</h4>
        <div class="list">${section.rows.map((i) => this._row(i))}</div>`)}
    </div>`;
  }

  static get styles() {
    return css`
      :host { display: block; }
      .wrap { max-width: 720px; margin: 0 auto; }
      .panel { background: var(--card-background-color); border-radius: 22px; padding: 16px; }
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

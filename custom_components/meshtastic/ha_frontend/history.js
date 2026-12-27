/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * „Uzupełnij z sieci” jak w aplikacji MT_SW: źródła (ustawienia), okno uzupełniania kanału
 * i „Sprawdź w sieci” przy wiadomości. Strony czyta integracja i tylko po kliknięciu.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";

const STRINGS = {
  pl: {
    title: "Uzupełnij z sieci",
    info: "Kanał można uzupełnić o wiadomości z publicznych stron, które zapisują ruch w sieci mesh. Nic nie jest czytane samo — dopiero po kliknięciu chmurki w kanale. Strona widzi wtedy adres Twojego internetu i to, o co pytasz. Takie wiadomości są oznaczone „z internetu”.",
    how_far: "Jak daleko wstecz?",
    how_far_hint: "Od tylu godzin zaczyna się uzupełnianie w kanale.",
    mine: "Twoje źródła",
    none: "Brak źródeł. Dodaj poniżej — wtedy w kanale pojawi się chmurka.",
    mqtt: "Bufor MQTT",
    mqtt_text: "Integracja może sama pamiętać wiadomości z kanałów bramki usłyszane przez MQTT (serwer z ustawień radia). Osobne połączenie tylko do odbioru. Pamięć znika po restarcie Home Assistanta.",
    off: "Wyłączony",
    own: "Własna strona",
    address: "Adres strony",
    add: "Dodaj",
    remove: "Usuń",
    examples: "Przykłady",
    hours: "{n} godz.",
    days: "{n} dni",
    fetch: "Pobierz",
    pick: "Wybierz, które wiadomości wstawić do tej rozmowy:",
    count: "{n} wiad.",
    nothing: "Nic nie znaleziono.",
    added: "Dodano wiadomości: {n}",
    cancel: "Anuluj",
    close: "Zamknij",
    failed: "Nie udało się. Szczegóły w logu.",
    check: "Sprawdź w sieci",
    received: "Odebrały bramki: {n}",
    not_found: "Strony nie mają tej wiadomości.",
    again: "Sprawdź jeszcze raz",
  },
  en: {
    title: "Fill in from the internet",
    info: "A channel can be filled in with messages from public pages that record mesh traffic. Nothing is read on its own — only after you click the cloud in a channel. The page then sees your internet address and what you ask for. Such messages are marked \"from the internet\".",
    how_far: "How far back?",
    how_far_hint: "Filling in a channel starts with this many hours.",
    mine: "Your sources",
    none: "No sources. Add one below — then a cloud appears in the channel.",
    mqtt: "MQTT buffer",
    mqtt_text: "The integration can remember messages of the gateway's channels heard over MQTT (the server set in the radio). A separate, receive-only connection. The memory is cleared when Home Assistant restarts.",
    off: "Off",
    own: "Own page",
    address: "Page address",
    add: "Add",
    remove: "Remove",
    examples: "Examples",
    hours: "{n} h",
    days: "{n} days",
    fetch: "Fetch",
    pick: "Pick which messages to put into this conversation:",
    count: "{n} msg",
    nothing: "Nothing found.",
    added: "Messages added: {n}",
    cancel: "Cancel",
    close: "Close",
    failed: "That did not work. Details are in the log.",
    check: "Check on the internet",
    received: "Received by gateways: {n}",
    not_found: "The pages do not have this message.",
    again: "Check again",
  },
};

const FILL_HOURS = [1, 2, 3, 6, 12, 24, 48, 72, 168];
const KEEP_HOURS = [1, 2, 3, 6, 12, 24];
const TYPE_NAMES = { meshview: "MeshView", lorastats: "lorastats.pl", meshmap: "MeshMap", potatomesh: "PotatoMesh", mqtt: "MQTT" };

const source = (type, address) => ({ type, address });
const meshview = (address) => source("meshview", address);
/* Jak w aplikacji: nasza pierwsza, potem lorastats.pl po obszarach, format.ovh zamyka polskie. */
const POLISH = [
  meshview("meshview.mt-sw.pl"),
  ...["Kielce", "Warszawa", "ShortFast", "Rzeszów", "Lublin", "Gdańsk", "Zachód", "Szczecin", "Wschód"].map((area) =>
    source("lorastats", area)
  ),
  meshview("meshview.format.ovh"),
];
const WORLD = [source("meshmap", "meshtastic.liamcottle.net"), source("potatomesh", "potatomesh.net")];
const OTHERS = [
  "meshview.nyme.sh",
  "meshview.bayme.sh",
  "my.meshview.world/gb",
  "my.meshview.world/anz",
  "meshview.lsinfra.de",
  "my.meshview.world/argentina",
  "meshview.meshcolombia.co",
  "my.meshview.world/chile",
  "map.cromesh.eu",
  "mv.canadaverse.org",
].map(meshview);

export function historyText(hass, key, n) {
  const lang = ((hass && hass.language) || "pl").startsWith("pl") ? "pl" : "en";
  return STRINGS[lang][key].replace("{n}", n);
}

const hoursName = (hass, hours) =>
  hours > 24 ? historyText(hass, "days", hours / 24) : historyText(hass, "hours", hours);

const sharedStyles = css`
  .backdrop { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); z-index: 200; display: flex; align-items: center; justify-content: center; }
  .dialog { background: var(--card-background-color); color: var(--primary-text-color); border-radius: 12px; width: 92%; max-width: 440px; max-height: 80vh; overflow-y: auto; padding: 20px; box-sizing: border-box; }
  h3 { margin: 0 0 12px; font-size: 18px; font-weight: 600; }
  h4 { margin: 16px 0 8px; font-weight: 500; color: var(--secondary-text-color); font-size: 14px; }
  p { margin: 4px 0 10px; font-size: 13px; color: var(--secondary-text-color); line-height: 1.5; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; }
  button { font: inherit; font-size: 14px; cursor: pointer; color: var(--primary-text-color); background: var(--secondary-background-color); border: 1px solid var(--divider-color); border-radius: 8px; padding: 8px 14px; }
  button.on { background: var(--primary-color); color: var(--text-primary-color); border-color: var(--primary-color); }
  button:disabled { opacity: 0.5; cursor: default; }
  .row { display: flex; gap: 10px; align-items: center; justify-content: space-between; text-align: left; width: 100%; margin-bottom: 6px; box-sizing: border-box; }
  .row span { display: flex; flex-direction: column; min-width: 0; overflow-wrap: anywhere; }
  .row small { color: var(--secondary-text-color); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; flex-wrap: wrap; }
  input { flex: 1; min-width: 160px; font: inherit; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); }
  .error { color: var(--error-color); font-size: 13px; }
`;

class MtswHistoryBase extends LitElement {
  _text(key, n) {
    return historyText(this.hass, key, n);
  }

  async _ws(type, data = {}) {
    this._error = false;
    try {
      return await this.hass.callWS({ type: `meshtastic/${type}`, entry_id: this.entryId, ...data });
    } catch (err) {
      console.error("MT_SW: uzupełnianie z sieci:", err);
      this._error = true;
      return null;
    }
  }

  _changed() {
    this.dispatchEvent(new CustomEvent("mtsw-history-changed", { bubbles: true, composed: true }));
  }

  _close() {
    this.dispatchEvent(new CustomEvent("close"));
  }
}

class MtswHistorySettings extends MtswHistoryBase {
  static get properties() {
    return { hass: { type: Object }, entryId: { type: String }, _state: { type: Object }, _open: { type: Boolean }, _type: { type: String }, _error: { type: Boolean } };
  }

  constructor() {
    super();
    this._state = null;
    this._open = false;
    this._type = "meshview";
  }

  async _toggle() {
    this._open = !this._open;
    if (this._open && !this._state) {
      this._state = await this._ws("history_get");
    }
  }

  async _save(data) {
    const state = await this._ws("history_set", data);
    if (state) {
      this._state = state;
      this._changed();
    }
  }

  _sources(list) {
    this._save({ sources: list.map((s) => ({ type: s.type, address: s.address })) });
  }

  _label(s) {
    return s.label || (s.type === "lorastats" ? `lorastats.pl (${s.address})` : s.address);
  }

  _renderBody() {
    const state = this._state;
    if (!state) {
      return "";
    }
    const pages = state.sources.filter((s) => s.type !== "mqtt");
    const kept = state.sources.find((s) => s.type === "mqtt");
    const has = (e) => pages.some((s) => s.type === e.type && s.address === e.address);
    const polish = ((this.hass && this.hass.language) || "pl").startsWith("pl");
    const examples = polish ? [...POLISH, ...WORLD, ...OTHERS] : [...OTHERS, ...WORLD, ...POLISH];
    return html`
      <p>${this._text("info")}</p>
      <h4>${this._text("how_far")}</h4>
      <div class="chips">
        ${FILL_HOURS.map(
          (h) => html`<button class=${h === state.fill_hours ? "on" : ""} @click=${() => this._save({ fill_hours: h })}>${hoursName(this.hass, h)}</button>`
        )}
      </div>
      <p>${this._text("how_far_hint")}</p>
      <h4>${this._text("mine")}</h4>
      ${pages.length ? "" : html`<p>${this._text("none")}</p>`}
      ${pages.map(
        (s) => html`<button class="row" title=${this._text("remove")} @click=${() => this._sources(state.sources.filter((o) => o !== s))}>
          <span>${this._label(s)}<small>${TYPE_NAMES[s.type]}</small></span><ha-icon icon="mdi:trash-can-outline"></ha-icon>
        </button>`
      )}
      <h4>${this._text("mqtt")}</h4>
      <p>${this._text("mqtt_text")}</p>
      <div class="chips">
        <button class=${kept ? "" : "on"} @click=${() => this._sources(pages)}>${this._text("off")}</button>
        ${KEEP_HOURS.map(
          (h) => html`<button class=${kept?.address === String(h) ? "on" : ""} @click=${() => this._sources([...pages, source("mqtt", String(h))])}>${hoursName(this.hass, h)}</button>`
        )}
      </div>
      <h4>${this._text("own")}</h4>
      <div class="chips">
        ${["meshview", "meshmap", "potatomesh"].map(
          (type) => html`<button class=${this._type === type ? "on" : ""} @click=${() => (this._type = type)}>${TYPE_NAMES[type]}</button>`
        )}
      </div>
      <div class="chips" style="margin-top: 8px">
        <input placeholder=${this._text("address")} maxlength="200" />
        <button
          @click=${() => {
            const input = this.renderRoot.querySelector("input");
            if (input.value.trim()) {
              this._sources([...state.sources, source(this._type, input.value.trim())]);
              input.value = "";
            }
          }}
        >${this._text("add")}</button>
      </div>
      <h4>${this._text("examples")}</h4>
      ${examples
        .filter((e) => !has(e))
        .map(
          (e) => html`<button class="row" @click=${() => this._sources([...state.sources, e])}>
            <span>${this._label(e)}<small>${TYPE_NAMES[e.type]}</small></span><ha-icon icon="mdi:plus"></ha-icon>
          </button>`
        )}
    `;
  }

  render() {
    return html`
      <button class="row" @click=${() => this._toggle()}>
        <span><b>${this._text("title")}</b></span>
        <ha-icon icon=${this._open ? "mdi:chevron-up" : "mdi:cloud-download-outline"}></ha-icon>
      </button>
      ${this._open ? this._renderBody() : ""}
      ${this._error ? html`<div class="error">${this._text("failed")}</div>` : ""}
    `;
  }

  static get styles() {
    return [sharedStyles, css`:host { display: block; }`];
  }
}

class MtswHistoryFetch extends MtswHistoryBase {
  static get properties() {
    return {
      hass: { type: Object },
      entryId: { type: String },
      channelIndex: { type: Number },
      channelName: { type: String },
      fillHours: { type: Number },
      _hours: { type: Number },
      _busy: { type: Boolean },
      _groups: { type: Array },
      _added: { type: Number },
      _error: { type: Boolean },
    };
  }

  constructor() {
    super();
    this._hours = null;
    this._busy = false;
    this._groups = null;
    this._added = null;
  }

  async _load() {
    this._busy = true;
    const result = await this._ws("history_fetch", { hours: this._hours || this.fillHours || 6 });
    const wanted = (this.channelName || "").toLowerCase();
    const mine = (g) => (g.channel_index === this.channelIndex || g.name.toLowerCase() === wanted ? 1 : 0);
    this._groups = result ? result.groups.sort((a, b) => mine(b) - mine(a) || b.count - a.count) : null;
    this._busy = false;
  }

  async _take(group) {
    this._busy = true;
    const result = await this._ws("history_add", { group: group.group, channel_index: this.channelIndex });
    if (result) {
      this._added = result.added;
      this._changed();
    }
    this._busy = false;
  }

  _renderBody() {
    if (this._busy) {
      return html`<p>…</p>`;
    }
    if (this._added !== null) {
      return html`<p>${this._text("added", this._added)}</p>`;
    }
    if (!this._groups) {
      const hours = this._hours || this.fillHours || 6;
      return html`<p>${this._text("how_far")}</p>
        <div class="chips">
          ${FILL_HOURS.map(
            (h) => html`<button class=${h === hours ? "on" : ""} @click=${() => (this._hours = h)}>${hoursName(this.hass, h)}</button>`
          )}
        </div>`;
    }
    if (!this._groups.length) {
      return html`<p>${this._text("nothing")}</p>`;
    }
    return html`<p>${this._text("pick")}</p>
      ${this._groups.map(
        (g) => html`<button class="row" @click=${() => this._take(g)}>
          <span><b>${g.name} · ${this._text("count", g.count)}</b><small>${g.source}</small><small>${g.preview}</small></span>
        </button>`
      )}`;
  }

  render() {
    return html`<div class="backdrop" @click=${() => this._close()}>
      <div class="dialog" @click=${(e) => e.stopPropagation()}>
        <h3>${this._text("title")}</h3>
        ${this._renderBody()}
        ${this._error ? html`<div class="error">${this._text("failed")}</div>` : ""}
        <div class="actions">
          <button @click=${() => this._close()}>${this._text(this._added === null ? "cancel" : "close")}</button>
          ${this._groups || this._busy || this._added !== null
            ? ""
            : html`<button class="on" @click=${() => this._load()}>${this._text("fetch")}</button>`}
        </div>
      </div>
    </div>`;
  }

  static get styles() {
    return sharedStyles;
  }
}

class MtswHistoryHeard extends MtswHistoryBase {
  static get properties() {
    return {
      hass: { type: Object },
      entryId: { type: String },
      packetId: { type: Number },
      known: { type: Object },
      nameOf: { type: Object },
      _gateways: { type: Array },
      _error: { type: Boolean },
    };
  }

  connectedCallback() {
    super.connectedCallback();
    this._gateways = null;
    // zapamiętane pokazujemy od razu, bez ponownego pytania stron
    Promise.resolve().then(() => (this.known?.length ? (this._gateways = this.known) : this._load()));
  }

  async _load() {
    this._gateways = null;
    const result = await this._ws("history_heard", { packet_id: this.packetId });
    this._gateways = result ? result.gateways : [];
    if (result) {
      this._changed();
    }
  }

  render() {
    const found = this._gateways;
    return html`<div class="backdrop" @click=${() => this._close()}>
      <div class="dialog" @click=${(e) => e.stopPropagation()}>
        <h3>${this._text("check")}</h3>
        ${found === null
          ? html`<p>…</p>`
          : found.length
            ? html`<p>${this._text("received", found.length)}</p>
                <div class="chips">${found.map((num) => html`<button disabled style="opacity: 1">${this.nameOf(num)}</button>`)}</div>`
            : html`<p>${this._text("not_found")}</p>`}
        ${this._error ? html`<div class="error">${this._text("failed")}</div>` : ""}
        <div class="actions">
          <button ?disabled=${found === null} @click=${() => this._load()}>${this._text("again")}</button>
          <button @click=${() => this._close()}>${this._text("close")}</button>
        </div>
      </div>
    </div>`;
  }

  static get styles() {
    return sharedStyles;
  }
}

for (const [name, element] of [
  ["mtsw-history-settings", MtswHistorySettings],
  ["mtsw-history-fetch", MtswHistoryFetch],
  ["mtsw-history-heard", MtswHistoryHeard],
]) {
  if (!customElements.get(name)) {
    customElements.define(name, element);
  }
}

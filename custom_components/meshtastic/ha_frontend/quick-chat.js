/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Szybkie odpowiedzi nad polem pisania, jak w aplikacji MT_SW: dzwonek i szablony.
 * Szablon wysyła od razu albo dopisuje do wiadomości.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";

const STRINGS = {
  pl: { alert: "Alarm! Dzwonek!", edit: "Zmień szablony", title: "Szablony wiadomości", name: "Nazwa", message: "Treść", instant: "Wyślij natychmiast", append: "Dodaj do wiadomości", add: "Nowy szablon", save: "Zapisz", cancel: "Anuluj", remove: "Usuń", failed: "Nie udało się. Szczegóły w logu." },
  en: { alert: "Alert! Bell!", edit: "Edit templates", title: "Message templates", name: "Name", message: "Message", instant: "Send instantly", append: "Add to the message", add: "New template", save: "Save", cancel: "Cancel", remove: "Delete", failed: "That did not work. Details are in the log." },
};

class MtswQuickChat extends LitElement {
  static get properties() {
    return { hass: { type: Object }, entryId: { type: String }, _actions: { type: Array }, _edit: { type: Array }, _error: { type: Boolean } };
  }

  constructor() {
    super();
    this._actions = [];
    this._edit = null;
  }

  /* Panel bywa rysowany, zanim zna bramkę — pytamy dopiero z jej identyfikatorem. */
  updated(changed) {
    if (changed.has("entryId") && this.entryId) this._load("quick_get");
  }

  _text(key) {
    return STRINGS[((this.hass && this.hass.language) || "pl").startsWith("pl") ? "pl" : "en"][key];
  }

  async _load(type, data = {}) {
    if (!this.entryId) return false;
    this._error = false;
    try {
      const result = await this.hass.callWS({ type: `meshtastic/${type}`, entry_id: this.entryId, ...data });
      this._actions = result.actions;
      return true;
    } catch (err) {
      console.error("MT_SW: szablony wiadomości:", err);
      this._error = true;
      return false;
    }
  }

  _pick(message, instant) {
    this.dispatchEvent(new CustomEvent("pick", { detail: { message, instant } }));
  }

  _change(index, key, value) {
    this._edit = this._edit.map((a, i) => (i === index ? { ...a, [key]: value } : a));
  }

  async _save() {
    const actions = this._edit
      .map(({ name, message, instant }) => ({ name: name.trim(), message: message.trim(), instant }))
      .filter((a) => a.name && a.message);
    if (await this._load("quick_set", { actions })) {
      this._edit = null;
    }
  }

  _renderEditor() {
    return html`<div class="backdrop" @click=${() => (this._edit = null)}>
      <div class="dialog" @click=${(e) => e.stopPropagation()}>
        <h3>${this._text("title")}</h3>
        ${this._edit.map(
          (a, i) => html`<div class="edit">
            <input class="name" maxlength="20" placeholder=${this._text("name")} .value=${a.name} @input=${(e) => this._change(i, "name", e.target.value)} />
            <input maxlength="200" placeholder=${this._text("message")} .value=${a.message} @input=${(e) => this._change(i, "message", e.target.value)} />
            <button @click=${() => this._change(i, "instant", !a.instant)}>${this._text(a.instant ? "instant" : "append")}</button>
            <button title=${this._text("remove")} @click=${() => (this._edit = this._edit.filter((_, o) => o !== i))}>✕</button>
          </div>`
        )}
        <button @click=${() => (this._edit = [...this._edit, { name: "", message: "", instant: false }])}>${this._text("add")}</button>
        ${this._error ? html`<div class="error">${this._text("failed")}</div>` : ""}
        <div class="actions">
          <button @click=${() => (this._edit = null)}>${this._text("cancel")}</button>
          <button class="on" @click=${() => this._save()}>${this._text("save")}</button>
        </div>
      </div>
    </div>`;
  }

  render() {
    return html`<div class="row">
        <button @click=${() => this._pick(`🔔 ${this._text("alert")} \u0007`, false)}>🔔</button>
        ${this._actions.map((a) => html`<button title=${a.message} @click=${() => this._pick(a.message, a.instant)}>${a.name}</button>`)}
        ${this.hass?.user?.is_admin === false
          ? ""
          : html`<button title=${this._text("edit")} @click=${() => (this._edit = this._actions.map((a) => ({ ...a })))}>
              <ha-icon icon="mdi:pencil"></ha-icon>
            </button>`}
      </div>
      ${this._edit ? this._renderEditor() : ""}`;
  }

  static get styles() {
    return css`
      /* iPhone powiększa cały ekran po dotknięciu pola z literami mniejszymi niż 16px i sam nie wraca */
      @media (pointer: coarse) { input, textarea, select { font-size: 16px !important; } }
      :host { display: block; min-width: 0; }
      .row { display: flex; gap: 6px; overflow-x: auto; padding: 4px 12px; }
      button { font: inherit; font-size: 13px; white-space: nowrap; cursor: pointer; border: 1px solid var(--divider-color); border-radius: 16px; padding: 4px 12px; background: var(--secondary-background-color); color: var(--primary-text-color); }
      button.on { background: var(--primary-color); color: var(--text-primary-color); }
      ha-icon { --mdc-icon-size: 16px; }
      .backdrop { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); z-index: 200; display: flex; align-items: center; justify-content: center; }
      .dialog { background: var(--card-background-color); color: var(--primary-text-color); border-radius: 12px; width: 92%; max-width: 520px; max-height: 80vh; overflow-y: auto; padding: 20px; box-sizing: border-box; }
      h3 { margin: 0 0 12px; }
      .edit { display: flex; flex-wrap: wrap; gap: 6px; padding-bottom: 8px; margin-bottom: 8px; border-bottom: 1px solid var(--divider-color); }
      input { font: inherit; flex: 1; min-width: 140px; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); }
      input.name { flex: 0 0 90px; min-width: 90px; }
      .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
      .error { color: var(--error-color); font-size: 13px; }
    `;
  }
}

if (!customElements.get("mtsw-quick-chat")) {
  customElements.define("mtsw-quick-chat", MtswQuickChat);
}

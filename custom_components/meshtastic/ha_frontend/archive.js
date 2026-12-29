/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Archiwum wiadomości (pliki w folderze Home Assistanta) i eksport do pobrania.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { controlStyles } from "./styles.js";

const STRINGS = {
  pl: { title: "Archiwum wiadomości", intro: "Trzyma kopię wiadomości w folderze „{folder}” obok konfiguracji Home Assistanta, jako plik na każdą dobę. Pliki z dzisiaj i wczoraj są uzupełniane w wybranym odstępie. To zwykły, niezaszyfrowany tekst.", on: "Zapisuj wiadomości automatycznie", format: "Format plików", grouping: "Pliki", day: "Jeden plik na dobę", conversation: "Plik na rozmowę i dobę", interval: "Aktualizuj co", now: "Zapisz teraz", never: "Jeszcze nie zapisano", last: "Ostatni zapis: {when}, plików: {files}", bad: "Ostatni zapis się nie udał — szczegóły w logu", export: "Pobierz wszystkie wiadomości", failed: "Nie udało się. Szczegóły w logu." },
  en: { title: "Message archive", intro: "Keeps a copy of the messages in the \"{folder}\" folder next to the Home Assistant configuration, one file per day. Today's and yesterday's files are updated at the chosen interval. It is plain, unencrypted text.", on: "Save messages automatically", format: "File format", grouping: "Files", day: "One file per day", conversation: "A file per conversation and day", interval: "Update every", now: "Save now", never: "Not saved yet", last: "Last saved: {when}, files: {files}", bad: "The last save failed — details are in the log", export: "Download all messages", failed: "That did not work. Details are in the log." },
};
const FORMATS = ["txt", "csv", "md"];

class MtswArchiveSettings extends LitElement {
  static get properties() {
    return { hass: { type: Object }, entryId: { type: String }, _state: { type: Object }, _open: { type: Boolean }, _error: { type: Boolean } };
  }

  _text(key) {
    return STRINGS[((this.hass && this.hass.language) || "pl").startsWith("pl") ? "pl" : "en"][key];
  }

  async _ws(data = {}) {
    this._error = false;
    try {
      const result = await this.hass.callWS({ type: "meshtastic/archive", entry_id: this.entryId, ...data });
      this._state = result;
      return result;
    } catch (err) {
      console.error("MT_SW: archiwum wiadomości:", err);
      this._error = true;
      return null;
    }
  }

  async _export(format) {
    const result = await this._ws({ export: format });
    if (!result) return;
    const url = URL.createObjectURL(new Blob([(format === "csv" ? "\ufeff" : "") + result.content], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `mt_sw_wiadomosci.${format}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  _chips(options, chosen, name, pick) {
    return html`<div class="chips">${options.map((o) => html`<button class=${o === chosen ? "on" : ""} @click=${() => pick(o)}>${name(o)}</button>`)}</div>`;
  }

  _renderBody() {
    const s = this._state;
    if (!s) return "";
    return html`
      <p>${this._text("intro").replace("{folder}", s.folder)}</p>
      <div class="chips"><button class=${s.enabled ? "on" : ""} @click=${() => this._ws({ enabled: !s.enabled })}>${this._text("on")}</button></div>
      <h4>${this._text("format")}</h4>
      ${this._chips(FORMATS, s.format, (f) => `.${f}`, (f) => this._ws({ format: f }))}
      <h4>${this._text("grouping")}</h4>
      ${this._chips([false, true], s.per_conversation, (v) => this._text(v ? "conversation" : "day"), (v) => this._ws({ per_conversation: v }))}
      <h4>${this._text("interval")}</h4>
      ${this._chips([5, 15, 30, 60], s.interval, (m) => `${m} min`, (m) => this._ws({ interval: m }))}
      <p>${s.last_failed
        ? this._text("bad")
        : s.last_run
          ? this._text("last").replace("{when}", new Date(s.last_run).toLocaleString(this.hass.language)).replace("{files}", s.last_files)
          : this._text("never")}</p>
      <div class="chips"><button @click=${() => this._ws({ now: true })}>${this._text("now")}</button></div>
      <h4>${this._text("export")}</h4>
      ${this._chips(FORMATS, null, (f) => `.${f}`, (f) => this._export(f))}
    `;
  }

  render() {
    if (this.hass?.user?.is_admin === false) return "";
    return html`
      <button class="head" @click=${() => {
        this._open = !this._open;
        if (this._open) this._ws();
      }}>
        <b>${this._text("title")}</b><ha-icon icon=${this._open ? "mdi:chevron-up" : "mdi:archive-outline"}></ha-icon>
      </button>
      ${this._open ? this._renderBody() : ""}
      ${this._error ? html`<div class="error">${this._text("failed")}</div>` : ""}
    `;
  }

  static get styles() {
    return [css`
      :host { display: block; margin-top: 12px; background: var(--card-background-color); border-radius: 22px; padding: 6px 16px; }
      button { font: inherit; font-size: 14px; cursor: pointer; color: var(--primary-text-color); background: var(--secondary-background-color); border: 1px solid var(--divider-color); border-radius: 8px; padding: 8px 14px; }
      button.on { background: var(--primary-color); color: var(--text-primary-color); }
      .head { display: flex; justify-content: space-between; align-items: center; width: 100%; border: none; background: none; padding: 12px 0; }
      .chips { display: flex; flex-wrap: wrap; gap: 8px; }
      h4 { margin: 14px 0 8px; font-weight: 500; font-size: 14px; color: var(--secondary-text-color); }
      p { font-size: 13px; color: var(--secondary-text-color); line-height: 1.5; }
      .error { color: var(--error-color); font-size: 13px; }
    `, controlStyles];
  }
}

if (!customElements.get("mtsw-archive-settings")) {
  customElements.define("mtsw-archive-settings", MtswArchiveSettings);
}

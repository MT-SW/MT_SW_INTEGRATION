/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Klucze radia: kopia do pliku, przywracanie z pliku, nowy klucz prywatny i klucze
 * administratora. Zapis idzie zwykłą sekcją „security” — reszta ustawień zostaje.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { PL } from "./pl-settings.js";
import { controlStyles } from "./styles.js";

const KEY_RE = /^[A-Za-z0-9+/]{43}=$/; // 32 bajty w base64

class MeshSecurityKeys extends LitElement {
  static get properties() {
    return {
      wsCommand: { type: Object },
      publicKey: { type: String },
      privateKey: { type: String },
      adminKeys: { type: Array },
      _admin: { state: true },
      _busy: { state: true },
      _message: { state: true },
    };
  }

  constructor() {
    super();
    this.adminKeys = [];
    this._admin = null;
    this._busy = false;
    this._message = "";
  }

  async _write(values) {
    this._busy = true;
    this._message = "";
    const result = await this.wsCommand("meshtastic_ui/set_config", { section: "security", values });
    this._busy = false;
    this._message = result?.success ? PL("Saved. The radio will restart.") : PL("Could not save the setting.");
    if (result?.success) {
      this._admin = null;
      this.dispatchEvent(new CustomEvent("config-saved", { bubbles: true, composed: true }));
    }
  }

  _backup() {
    const data = JSON.stringify({ type: "mtsw-keys", public_key: this.publicKey, private_key: this.privateKey }, null, 2);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
    link.download = "mtsw-klucze.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    this._message = PL("Keys saved to a file. Anyone with this file can impersonate your radio — keep it safe.");
  }

  async _restore(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    let keys = null;
    try {
      keys = JSON.parse(await file.text());
    } catch (err) {
      console.error("MT_SW: nie udało się odczytać pliku kluczy", err);
    }
    if (!keys || !KEY_RE.test(keys.private_key || "") || !KEY_RE.test(keys.public_key || "")) {
      this._message = PL("This is not a key backup file.");
      return;
    }
    if (!window.confirm(PL("Restore the keys from the file to this radio? Use only a backup of the same radio."))) return;
    await this._write({ public_key: keys.public_key, private_key: keys.private_key });
  }

  async _regenerate() {
    if (!window.confirm(PL("Create a new private key? Other nodes will see this radio as changed. Make a backup first."))) return;
    const key = crypto.getRandomValues(new Uint8Array(32));
    key[0] &= 248;
    key[31] = (key[31] & 127) | 64;
    // pusty klucz publiczny — radio wylicza go z prywatnego
    await this._write({ private_key: btoa(String.fromCharCode(...key)), public_key: "" });
  }

  get _adminDraft() {
    return this._admin ?? [...(this.adminKeys || []), ""].slice(0, 3);
  }

  async _saveAdmin() {
    const keys = this._adminDraft.map((k) => k.trim()).filter(Boolean);
    if (keys.some((k) => !KEY_RE.test(k))) {
      this._message = PL("A key has 44 characters and ends with =.");
      return;
    }
    await this._write({ admin_key: keys });
  }

  render() {
    const admin = this._adminDraft;
    return html`
      <div class="row">
        <button ?disabled=${!this.privateKey} @click=${this._backup}>${PL("Back up keys")}</button>
        <label class="file">${PL("Restore keys")}<input type="file" accept=".json,application/json" @change=${this._restore} /></label>
        <button class="danger" ?disabled=${this._busy || !this.privateKey} @click=${this._regenerate}>${PL("New private key")}</button>
      </div>
      <div class="label">${PL("Admin Keys")}</div>
      ${admin.map(
        (key, i) => html`<input class="key" .value=${key} placeholder=${PL("Paste a public key")} spellcheck="false"
          @input=${(e) => {
            const next = [...this._adminDraft];
            next[i] = e.target.value;
            if (next[next.length - 1] && next.length < 3) next.push("");
            this._admin = next;
          }} />`,
      )}
      ${this._admin ? html`<button ?disabled=${this._busy} @click=${this._saveAdmin}>${PL("Save admin keys")}</button>` : ""}
      ${this._message ? html`<div class="message">${this._message}</div>` : ""}
    `;
  }

  static get styles() {
    return [css`
      /* iPhone powiększa cały ekran po dotknięciu pola z literami mniejszymi niż 16px i sam nie wraca */
      @media (pointer: coarse) { input, textarea, select { font-size: 16px !important; } }
      :host { display: block; }
      .row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
      button, .file {
        border: 1px solid var(--primary-color); border-radius: 22px; padding: 10px 18px; cursor: pointer;
        background: none; color: var(--primary-color); font: 600 14px inherit;
      }
      button:disabled { opacity: 0.4; cursor: default; }
      .danger { border-color: var(--error-color, #db4437); color: var(--error-color, #db4437); }
      .file input { display: none; }
      .label { font-size: 14px; font-weight: 600; margin-bottom: 6px; }
      .key {
        display: block; width: 100%; box-sizing: border-box; margin-bottom: 8px; padding: 14px 16px;
        border-radius: 18px; border: 1px solid var(--divider-color); background: var(--primary-background-color);
        color: var(--primary-text-color); font: 12px monospace;
      }
      .message { margin-top: 8px; font-size: 14px; }
    `, controlStyles];
  }
}
if (!customElements.get("mesh-security-keys")) {
  customElements.define("mesh-security-keys", MeshSecurityKeys);
}

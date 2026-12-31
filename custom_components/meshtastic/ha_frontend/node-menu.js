/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 * SPDX-License-Identifier: MIT
 */
/* Menu węzła po przytrzymaniu karty (prawy przycisk myszy na komputerze) — jak w aplikacji:
 * te same pozycje, kolejność i potwierdzenia. Pozycja: { icon, label, danger, disabled, until,
 * waitLabel, confirm: {title, text}, input: {title, value, hint}, run(value) }. `run` może zwrócić
 * krótki komunikat do pokazania. Kreska w liście: { divider: true }. */
import { LitElement, html, css } from "./vendor/lit/lit-element.js";

class MtswNodeMenu extends LitElement {
  static get properties() {
    return { hass: { type: Object }, _menu: { state: true }, _ask: { state: true }, _toast: { state: true }, _now: { state: true } };
  }

  constructor() {
    super();
    this._menu = null;
    this._ask = null;
    this._toast = "";
    this._now = Date.now();
    this._onKey = (e) => e.key === "Escape" && this.close();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.close();
    clearTimeout(this._toastTimer);
  }

  open(items, place) {
    this._menu = { items, ...place, opened: Date.now() };
    this._ask = null;
    this._now = Date.now();
    window.addEventListener("keydown", this._onKey);
    clearInterval(this._tick);
    if (items.some((i) => i.until > Date.now())) this._tick = setInterval(() => (this._now = Date.now()), 500);
  }

  close() {
    this._menu = null;
    this._ask = null;
    clearInterval(this._tick);
    window.removeEventListener("keydown", this._onKey);
  }

  updated() {
    // menu trzyma się w całości na ekranie, przy miejscu przytrzymania
    const box = this.renderRoot.querySelector(".menu");
    if (!box) return;
    const { x, y, top, bottom } = this._menu;
    box.style.maxHeight = `${bottom - top}px`;
    const { width, height } = box.getBoundingClientRect();
    box.style.left = `${Math.max(8, Math.min(x, window.innerWidth - width - 8))}px`;
    box.style.top = `${Math.max(top, Math.min(y, bottom - height))}px`;
  }

  _say(text) {
    if (!text) return;
    this._toast = text;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => (this._toast = ""), 4000);
  }

  async _run(item, value) {
    this.close();
    this._say(await item.run(value));
  }

  _pick(item) {
    if (item.confirm || item.input) {
      const ask = { item, value: item.input ? item.input.value : "" };
      this.close();
      this._ask = ask;
      window.addEventListener("keydown", this._onKey);
      return;
    }
    this._run(item);
  }

  /* Puszczenie palca po przytrzymaniu nie może od razu zamknąć menu. */
  _outside(e) {
    if (e.target === e.currentTarget && Date.now() - (this._menu?.opened || 0) > 400) this.close();
  }

  render() {
    const pl = ((this.hass && this.hass.language) || "pl").startsWith("pl");
    return html`
      ${this._menu
        ? html`<div class="back" @click=${(e) => this._outside(e)} @contextmenu=${(e) => { e.preventDefault(); this._outside(e); }}>
            <div class="menu" role="menu">
              ${this._menu.items.map((item) => {
                if (item.divider) return html`<hr />`;
                const wait = Math.ceil(((item.until || 0) - this._now) / 1000);
                return html`<button role="menuitem" class=${item.danger && !item.disabled ? "danger" : ""} ?disabled=${item.disabled || wait > 0} @click=${() => this._pick(item)}>
                  <ha-icon icon=${item.icon}></ha-icon><span>${wait > 0 ? item.waitLabel(wait) : item.label}</span>
                </button>`;
              })}
            </div>
          </div>`
        : ""}
      ${this._ask ? this._dialog(pl) : ""}
      ${this._toast ? html`<div class="toast" role="status">${this._toast}</div>` : ""}
    `;
  }

  _dialog(pl) {
    const { item } = this._ask;
    const info = item.input || item.confirm;
    const ok = () => this._run(item, this._ask.value);
    return html`<div class="back dim" @click=${(e) => e.target === e.currentTarget && this.close()}>
      <div class="dialog" role="dialog" aria-label=${info.title}>
        <h3>${info.title}</h3>
        ${item.input
          ? html`<input .value=${this._ask.value} maxlength=${item.input.max || 39} @input=${(e) => (this._ask.value = e.target.value)}
                @keydown=${(e) => e.key === "Enter" && ok()} />
              ${info.hint ? html`<p>${info.hint}</p>` : ""}`
          : html`<p>${info.text}</p>`}
        <div class="row">
          <button @click=${() => this.close()}>${pl ? "Anuluj" : "Cancel"}</button>
          <button @click=${ok}>OK</button>
        </div>
      </div>
    </div>`;
  }

  static get styles() {
    return css`
      /* iPhone powiększa cały ekran po dotknięciu pola z literami mniejszymi niż 16px i sam nie wraca */
      @media (pointer: coarse) { input, textarea, select { font-size: 16px !important; } }
      .back { position: fixed; inset: 0; z-index: 2000; }
      .back.dim { background: rgba(0, 0, 0, 0.55); display: flex; align-items: center; justify-content: center; padding: 16px; }
      .menu { position: fixed; display: flex; flex-direction: column; min-width: 240px; max-width: calc(100vw - 16px); box-sizing: border-box; overflow-y: auto; padding: 8px 0; border: 1px solid var(--divider-color); border-radius: 26px; background: var(--card-background-color); color: var(--primary-text-color); box-shadow: 0 4px 18px rgba(0, 0, 0, 0.45); user-select: none; -webkit-user-select: none; }
      .menu button { display: flex; align-items: center; gap: 18px; flex: none; min-height: 50px; padding: 0 20px; border: none; background: none; color: inherit; font: inherit; font-size: 16px; text-align: start; cursor: pointer; }
      .menu button:hover:not(:disabled) { background: color-mix(in srgb, var(--primary-text-color) 8%, transparent); }
      .menu button:disabled { opacity: 0.4; cursor: default; }
      .menu button.danger { color: var(--error-color, #db4437); }
      .menu hr { width: 100%; margin: 6px 0; border: none; border-top: 1px solid var(--divider-color); }
      .dialog { width: min(420px, 100%); box-sizing: border-box; padding: 20px; border-radius: 24px; background: var(--card-background-color); color: var(--primary-text-color); font-size: 14px; line-height: 1.4; }
      h3 { margin: 0 0 12px; font-size: 20px; }
      p { margin: 8px 0; color: var(--secondary-text-color); }
      input { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 1px solid var(--divider-color); border-radius: 12px; background: transparent; color: inherit; font: inherit; }
      .row { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
      .row button { border: none; background: none; color: var(--primary-color); font: inherit; font-weight: 600; padding: 10px 14px; cursor: pointer; }
      .toast { position: fixed; left: 50%; bottom: 88px; transform: translateX(-50%); z-index: 2001; max-width: 90vw; box-sizing: border-box; padding: 10px 16px; border-radius: 20px; background: var(--card-background-color); color: var(--primary-text-color); box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45); font-size: 13px; }
    `;
  }
}

if (!customElements.get("mtsw-node-menu")) customElements.define("mtsw-node-menu", MtswNodeMenu);

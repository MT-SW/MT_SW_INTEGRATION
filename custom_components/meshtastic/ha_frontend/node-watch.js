/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Strażnik węzła i dostępność węzła w szczegółach — jak w aplikacji.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { t, formatUptime } from "./i18n.js";
import { setLnaGain } from "./signal-quality.js";
import { nodePrefs, setNodePref } from "./display-prefs.js";

const CHOICES = [60, 120, 180, 360, 720, 1440, 2880, 4320, 7200, 10080, 20160, 43200];
const MAX_HOURS = 24 * 90;
/* [dni, godzin na słupek] */
const RANGES = [[1, 1], [3, 1], [7, 2], [14, 4], [30, 8]];

class MeshNodeWatch extends LitElement {
  static get properties() {
    return {
      hass: {},
      entryId: {},
      nodeId: {},
      lnaOnly: {},
      _state: { state: true },
      _days: { state: true },
      _hours: { state: true },
      _error: { state: true },
    };
  }

  constructor() {
    super();
    this._days = 1;
    this._hours = "";
  }

  updated(changed) {
    if ((changed.has("nodeId") || changed.has("entryId")) && this.hass && this.entryId && this.nodeId !== undefined) {
      this._state = null;
      this._call("watch_get");
    }
  }

  async _call(type, data = {}) {
    this._error = false;
    const node = this.nodeId;
    try {
      const state = await this.hass.callWS({
        type: `meshtastic/${type}`,
        entry_id: this.entryId,
        node_id: node,
        ...data,
      });
      if (node === this.nodeId) this._state = state;
      if (node === 0) setLnaGain(state.lna);
    } catch (err) {
      console.error("MT_SW: strażnik węzła", err);
      this._error = true;
    }
  }

  _choiceLabel(minutes) {
    return formatUptime(this.hass, minutes * 60);
  }

  _renderWatch() {
    const state = this._state;
    const admin = Boolean(this.hass.user && this.hass.user.is_admin);
    const custom = state.minutes && !CHOICES.includes(state.minutes);
    const quiet = state.quiet;
    const hourSelect = (key) => html`<label
      >${t(this.hass, `watch.quiet_${key}`)}
      <select
        ?disabled=${!admin}
        @change=${(e) => this._call("watch_set", { quiet: { ...quiet, [key]: Number(e.target.value) } })}
      >
        ${Array.from({ length: 24 }, (_, h) => html`<option value=${h} ?selected=${quiet[key] === h}>${h}:00</option>`)}
      </select></label
    >`;
    return html`
      <div class="title">${t(this.hass, "watch.title")}</div>
      <div class="hint">${t(this.hass, "watch.hint")}</div>
      ${state.silent_since
        ? html`<div class="alarm">
            🔕 ${t(this.hass, "watch.silent_for", {
              time: formatUptime(this.hass, Math.floor(Date.now() / 1000 - state.silent_since)),
            })}
          </div>`
        : ""}
      <select ?disabled=${!admin} @change=${(e) => this._call("watch_set", { minutes: Number(e.target.value) })}>
        <option value="0" ?selected=${!state.minutes}>${t(this.hass, "watch.off")}</option>
        ${CHOICES.map(
          (m) => html`<option value=${m} ?selected=${state.minutes === m}>${this._choiceLabel(m)}</option>`
        )}
        ${custom ? html`<option value=${state.minutes} selected>${this._choiceLabel(state.minutes)}</option>` : ""}
      </select>
      ${admin
        ? html`<div class="row">
              <input
                type="number"
                min="1"
                max=${MAX_HOURS}
                placeholder=${t(this.hass, "watch.custom")}
                .value=${this._hours}
                @input=${(e) => (this._hours = e.target.value)}
              />
              <button
                ?disabled=${!(Number(this._hours) >= 1 && Number(this._hours) <= MAX_HOURS)}
                @click=${() => this._call("watch_set", { minutes: Math.floor(Number(this._hours)) * 60 })}
              >
                ${t(this.hass, "watch.set")}
              </button>
              <button @click=${() => this._call("watch_set", { test: true })}>${t(this.hass, "watch.test")}</button>
            </div>
            <label class="row">
              <input
                type="checkbox"
                .checked=${state.count_relayed}
                @change=${(e) => this._call("watch_set", { count_relayed: e.target.checked })}
              />
              ${t(this.hass, "watch.relayed")}
            </label>
            <label class="row">
              <input
                type="checkbox"
                .checked=${Boolean(quiet)}
                @change=${(e) => this._call("watch_set", { quiet: e.target.checked ? { start: 22, end: 7 } : null })}
              />
              ${t(this.hass, "watch.quiet")}
            </label>
            ${quiet ? html`<div class="row">${hourSelect("start")} ${hourSelect("end")}</div>` : ""}`
        : ""}
    `;
  }

  _renderActivity() {
    const pl = (this.hass.language || "").startsWith("pl");
    const admin = Boolean(this.hass.user && this.hass.user.is_admin);
    const { activity, activity_away: away } = this._state;
    const set = (enabled, awayToo) => this._call("watch_set", { activity: enabled, activity_away: awayToo });
    return html`<div class="title">${pl ? "Powiadomienie o aktywności" : "Activity notification"}</div>
      <div class="hint">${pl ? "Powiadomienie w Home Assistancie, gdy węzeł stanie się aktywny. Wymaga statusu aktywności z MT_SW_FW." : "A Home Assistant notification when the node becomes active. Needs the activity status from MT_SW_FW."}</div>
      <label class="row"><input type="checkbox" ?disabled=${!admin} .checked=${Boolean(activity)} @change=${(e) => set(e.target.checked, Boolean(away))} />${pl ? "Powiadamiaj" : "Notify"}</label>
      ${activity ? html`<label class="row"><input type="checkbox" ?disabled=${!admin} .checked=${Boolean(away)} @change=${(e) => set(true, e.target.checked)} />${pl ? "Także gdy stanie się nieobecny" : "Also when it becomes away"}</label>` : ""}`;
  }

  _renderLna() {
    const own = Boolean(this.lnaOnly);
    return html`
      <div class="title">${t(this.hass, own ? "lna.title" : "lna.node_title")}</div>
      <div class="hint">${t(this.hass, own ? "lna.hint" : "lna.node_hint")}</div>
      <input
        type="number"
        min="0"
        max="60"
        aria-label=${t(this.hass, "lna.db")}
        ?disabled=${!(this.hass.user && this.hass.user.is_admin)}
        .value=${String(this._state.lna)}
        @change=${(e) =>
          this._call("watch_set", { lna: Math.min(60, Math.max(0, Math.round(Number(e.target.value) || 0))) })}
      />
      ${t(this.hass, "lna.db")}
    `;
  }

  _renderPrefs() {
    const pl = (this.hass.language || "").startsWith("pl");
    const p = nodePrefs(this.nodeId);
    const toggle = (key, title, hint) => html`<label class="row"
        ><input
          type="checkbox"
          .checked=${Boolean(p[key])}
          @change=${(e) => {
            setNodePref(this.nodeId, key, e.target.checked);
            this.requestUpdate();
          }}
        />${title}</label
      >
      <div class="hint">${hint}</div>`;
    return html`<div class="title">${pl ? "Wskazania tego węzła" : "Readings of this node"}</div>
      ${toggle("current", pl ? "Odwróć znak prądu" : "Invert current sign",
        pl ? "Włącz, jeśli czujnik prądu jest podłączony odwrotnie i ładowanie pokazuje się na minusie."
          : "Turn on if the current sensor is wired backwards and charging shows as negative.")}
      ${toggle("battery", pl ? "Odwróć wskazanie zasilania / baterii" : "Swap power / battery indication",
        pl ? "Włącz, jeśli węzeł pokazuje zasilanie, gdy pracuje na baterii, a procent, gdy się ładuje. Procent jest szacowany z napięcia."
          : "Turn on if the node shows power while on battery, and a percentage while charging. The percentage is estimated from voltage.")}`;
  }

  _renderAvailability() {
    const [days, step] = RANGES.find(([d]) => d === this._days);
    const count = (days * 24) / step;
    const bars = new Array(count).fill(0);
    const end = Math.floor(Date.now() / 3600000);
    for (const [hour, packets] of Object.entries(this._state.hours)) {
      const age = end - Number(hour);
      if (age >= 0 && age < days * 24) bars[count - 1 - Math.floor(age / step)] += packets;
    }
    const max = Math.max(...bars);
    const heard = bars.filter((v) => v > 0).length;
    let silence = 0;
    let longest = 0;
    for (const v of bars) {
      silence = v ? 0 : silence + 1;
      longest = Math.max(longest, silence);
    }
    return html`
      <div class="title">${t(this.hass, "availability.title")}</div>
      <div class="hint">${t(this.hass, "availability.hint")}</div>
      <div class="row">
        ${RANGES.map(
          ([d]) => html`<button class=${d === this._days ? "on" : ""} @click=${() => (this._days = d)}>
            ${d === 1 ? "24 h" : t(this.hass, "availability.days", { n: d })}
          </button>`
        )}
      </div>
      ${max
        ? html`<div class="bars">
              ${bars.map((v) => html`<span style="height:${v ? Math.max(8, (v / max) * 100) : 0}%"></span>`)}
            </div>
            <div class="row between">
              <span class="hint">−${days === 1 ? "24 h" : t(this.hass, "availability.days", { n: days })}</span>
              <span class="hint">${t(this.hass, "availability.now")}</span>
            </div>
            <div>
              ${t(this.hass, "availability.summary", { heard, all: count, percent: Math.round((heard * 100) / count) })}
            </div>
            <div>${t(this.hass, "availability.longest", { time: formatUptime(this.hass, longest * step * 3600) || "0" })}</div>`
        : html`<div class="hint">${t(this.hass, "availability.empty")}</div>`}
    `;
  }

  render() {
    if (!this.hass) return html``;
    if (this.lnaOnly) return this._state ? this._renderLna() : html``;
    const admin = Boolean(this.hass.user && this.hass.user.is_admin);
    return html`
      ${this._error ? html`<div class="alarm">${t(this.hass, "watch.error")}</div>` : ""}
      ${this._state
        ? html`<div class="wcard">
              <div class="title">${t(this.hass, "note.title")}</div>
              <textarea
                rows="2"
                maxlength="1000"
                placeholder=${t(this.hass, "note.hint")}
                ?readonly=${!admin}
                .value=${this._state.note}
                @change=${(e) => this._call("watch_set", { note: e.target.value })}
              ></textarea>
            </div>
            <div class="wcard">${this._renderWatch()}</div>
            <div class="wcard">${this._renderActivity()}</div>
            <div class="wcard">${this._renderAvailability()}</div>
            <div class="wcard">${this._renderLna()}</div>
            <div class="wcard">${this._renderPrefs()}</div>`
        : ""}
    `;
  }

  static get styles() {
    return css`
      /* iPhone powiększa cały ekran po dotknięciu pola z literami mniejszymi niż 16px i sam nie wraca */
      @media (pointer: coarse) { input, textarea, select { font-size: 16px !important; } }
      :host {
        display: block;
      }
      .title {
        font-weight: 500;
        margin: 16px 0 4px;
      }
      .hint {
        color: var(--secondary-text-color);
        font-size: 0.85em;
        margin-bottom: 4px;
      }
      .alarm {
        color: var(--error-color);
        margin: 4px 0;
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin: 8px 0;
      }
      .between {
        justify-content: space-between;
        margin: 2px 0;
      }
      textarea {
        width: 100%;
        box-sizing: border-box;
      }
      textarea,
      select,
      input[type="number"],
      button {
        background: var(--card-background-color);
        color: var(--primary-text-color);
        border: 1px solid var(--divider-color);
        border-radius: 8px;
        padding: 8px 10px;
        font: inherit;
      }
      input[type="number"] {
        width: 11em;
        max-width: 100%;
      }
      button {
        cursor: pointer;
      }
      button.on {
        border-color: var(--primary-color);
        color: var(--primary-color);
      }
      button:disabled {
        opacity: 0.5;
      }
      .bars {
        display: flex;
        align-items: flex-end;
        gap: 1px;
        height: 60px;
        border-bottom: 1px solid var(--divider-color);
      }
      .bars span {
        flex: 1;
        min-width: 0;
        background: var(--primary-color);
      }
      .wcard { background: var(--card-background-color); border-radius: 22px; padding: 12px 4px; margin-bottom: 12px; }
      .wcard:empty { display: none; }
      .wcard .title { border-top: none; margin-top: 0; color: var(--primary-color); font-size: 18px; font-weight: 600; text-transform: none; letter-spacing: normal; }
      .wcard textarea { border-radius: 18px; padding: 12px; }
    `;
  }
}

if (!customElements.get("mesh-node-watch")) {
  customElements.define("mesh-node-watch", MeshNodeWatch);
}

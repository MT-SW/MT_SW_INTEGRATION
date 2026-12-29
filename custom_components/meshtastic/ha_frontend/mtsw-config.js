/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Ustawienia funkcji MT_SW własnego radia (MT_SW_FIRMWARE v3), czytane i
 * zapisywane przez OnDemand: status aktywności i statystyki lokalne.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { t } from "./i18n.js";
import "./components.js";
import { MIN_DEVICE_METRICS_SECS } from "./intervals.js";
import { controlStyles } from "./styles.js";

class MeshMtswConfig extends LitElement {
  static get properties() {
    return {
      hass: { attribute: false },
      wsCommand: { attribute: false },
      kind: { type: String },
      _state: { state: true },
      _draft: { state: true },
      _busy: { state: true },
      _error: { state: true },
    };
  }

  static get styles() {
    return [css`
      :host { display: block; margin-top: 16px; }
      .locked { opacity: 0.5; }
      .note { color: var(--secondary-text-color); font-size: 13px; }
      .error { color: var(--error-color); font-size: 13px; }
      button {
        margin-top: 8px; padding: 8px 16px; border: none; border-radius: 8px; cursor: pointer;
        background: var(--primary-color); color: var(--text-primary-color);
      }
      button[disabled] { opacity: 0.5; cursor: default; }
    `, controlStyles];
  }

  connectedCallback() {
    super.connectedCallback();
    if (this._state === undefined) this._load();
  }

  async _call(values) {
    this._busy = true;
    this._error = "";
    const result = await this.wsCommand("meshtastic_ui/mtsw_config", {
      kind: this.kind,
      ...(values ? { values } : {}),
    });
    this._busy = false;
    if (result && result.ok) return result;
    if (result) this._error = t(this.hass, values ? "mtsw.save_failed" : "mtsw.read_failed");
    return result;
  }

  async _load() {
    const result = await this._call();
    // pola widać zawsze; brak wyniku albo zdalne radio = wyszarzone z wyjaśnieniem, jak w aplikacji
    this._state = !result || result.error === "local-only" ? { ok: true, supported: false } : result;
    this._draft = result && result.config ? { ...result.config } : null;
  }

  async _save(values) {
    if (this._busy) return;
    const result = await this._call(values);
    if (result && result.ok && result.config) this._draft = { ...result.config };
  }

  render() {
    const tr = (key) => t(this.hass, key);
    let body;
    if (this._state === undefined) {
      body = html`${this._renderForm(tr, true)}<div class="note">${tr("mtsw.reading")}</div>`;
    } else if (this._state.ok && this._state.supported === false) {
      // okienko widać zawsze, ale bez v3 nic w nim nie można zmienić
      body = html`<div class="note">${tr(this.kind === "local_stats" ? "local_stats.needs_v3" : "presence.needs_fw")}</div>${this._renderForm(tr, true)}`;
    } else if (!this._draft) {
      body = html`${this._renderForm(tr, true)}<button ?disabled=${this._busy} @click=${() => this._load()}>${tr("mtsw.retry")}</button>`;
    } else {
      body = this._renderForm(tr);
    }
    return html`${body}${this._error ? html`<div class="error">${this._error}</div>` : ""}`;
  }

  _renderLocalStats(tr, locked) {
    const draft = this._draft || {};
    const all = (change) => {
      const next = { ...draft, ...change };
      this._draft = next;
      // radio zapisuje obie pary naraz
      this._save({
        local_stats_enabled: next.localStatsEnabled === true,
        local_stats_interval_secs: next.localStatsIntervalSecs || 0,
        local_stats_extended_enabled: next.localStatsExtendedEnabled === true,
        local_stats_extended_interval_secs: next.localStatsExtendedIntervalSecs || 0,
      });
    };
    const pair = (enabledKey, intervalKey, label, description, intervalLabel) => html`
      <mesh-toggle .label=${tr(label)} .description=${tr(description)} .checked=${draft[enabledKey] === true} .disabled=${locked}
        @change=${(e) => all({ [enabledKey]: e.detail.checked })}></mesh-toggle>
      <mesh-interval-select .disabled=${locked} kind="broadcast_short" .minSecs=${MIN_DEVICE_METRICS_SECS} .label=${tr(intervalLabel)}
        .language=${(this.hass.language || "").startsWith("pl") ? "pl" : "en"} .value=${draft[intervalKey] || 0}
        @change=${(e) => all({ [intervalKey]: e.detail.value })}></mesh-interval-select>
    `;
    return html`
      <h4>${tr("local_stats.title")}</h4>
      ${pair("localStatsEnabled", "localStatsIntervalSecs", "local_stats.basic", "local_stats.basic_desc", "local_stats.basic_interval")}
      ${pair("localStatsExtendedEnabled", "localStatsExtendedIntervalSecs", "local_stats.extended", "local_stats.extended_desc", "local_stats.extended_interval")}
    `;
  }

  _renderForm(tr, locked = false) {
    if (locked) return html`<div class="locked">${this._renderFields(tr, true)}</div>`;
    return this._renderFields(tr, false);
  }

  _renderFields(tr, locked) {
    if (this.kind === "local_stats") return this._renderLocalStats(tr, locked);
    return html`<mesh-toggle
      .label=${tr("presence.title")}
      .description=${tr("presence.device_summary")}
      .checked=${this._draft?.enabled === true}
      .disabled=${locked || this._busy}
      @change=${(e) => this._save({ enabled: e.detail.checked })}
    ></mesh-toggle>`;
  }
}

if (!customElements.get("mesh-mtsw-config")) {
  customElements.define("mesh-mtsw-config", MeshMtswConfig);
}

/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Sekcja "Historia zasobów" w oknie szczegółów węzła.
 *
 * Element pobiera dane sam, na żądanie: nodes.js podaje mu węzeł i rodzaj
 * widoku, a przy każdym nowym `request` (także ponownym kliknięciu tego samego
 * przycisku) dane są odświeżane. Liczenie procentów i wykresów siedzi w
 * stats-history.js.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { t } from "./i18n.js";
import "./chart.js";
import {
  RESOURCE_IDS,
  buildResourceCharts,
  buildResourceRows,
  formatKb,
  formatNumber,
  latestResources,
} from "./stats-history.js";


class MeshNodeStats extends LitElement {
  static get properties() {
    return {
      hass: { attribute: false },
      entryId: { type: String },
      nodeId: { type: Number },
      /* { mode: "resources" } — nowy obiekt = nowe pobranie */
      request: { type: Object },
      /* same bieżące wartości, bez wykresów — te rysuje widok metryk */
      summaryOnly: { type: Boolean },
      _data: { type: Object },
    };
  }

  constructor() {
    super();
    this.request = null;
    this._data = null;
    this._seq = 0;
  }

  updated(changed) {
    if (
      this.request &&
      this.entryId &&
      (changed.has("request") || changed.has("nodeId") || changed.has("entryId"))
    ) {
      this._load();
    }
  }

  async _history(kind) {
    try {
      const result = await this.hass.callWS({
        type: "meshtastic/node_history",
        entry_id: this.entryId,
        node_id: this.nodeId,
        kind,
      });
      return (result && result.points) || [];
    } catch (err) {
      console.error("MT_SW: nie udało się pobrać historii", kind, err);
      return [];
    }
  }

  async _load() {
    const seq = (this._seq += 1);
    const mode = this.request.mode;
    const [stats, extended] = await Promise.all([
      this._history("local_stats"),
      this._history("local_stats_extended"),
    ]);
    const data = { mode, stats, extended };
    // odpowiedź po późniejszym kliknięciu wygrywa z tą, która przyszła wolniej
    if (seq === this._seq) {
      this._data = data;
    }
  }

  _absoluteTime(ts) {
    return new Date(ts).toLocaleString(this.hass.language);
  }

  _row(labelKey, value) {
    return html`
      <div class="detail-row">
        <span class="detail-label">${t(this.hass, labelKey)}</span>
        <span class="detail-value">${value}</span>
      </div>
    `;
  }

  _renderResources(data) {
    const title = html`<div class="detail-section">${t(this.hass, "nodes.action.resource_history")}</div>`;
    const rows = buildResourceRows(data);
    if (!rows.length) {
      return html`${title}<div class="route-note">${t(this.hass, "nodes.resources.empty")}</div>`;
    }

    const lang = this.hass.language;
    const latest = latestResources(rows);
    const summary = RESOURCE_IDS.map((res) => {
      const item = latest[res.id];
      if (!item) {
        return "";
      }
      const value =
        res.id === "cpu"
          ? `${formatNumber(item.value, lang, 0)}%`
          : `${formatKb(item.used, lang)} / ${formatKb(item.total, lang)} (${formatNumber(item.pct, lang, 1)}%)`;
      return this._row(res.labelKey, value);
    });
    const charts = this.summaryOnly ? [] : buildResourceCharts(rows, (key) => t(this.hass, key));

    return html`
      ${title} ${this._row("nodes.resources.sampled", this._absoluteTime(rows[rows.length - 1].ts))}
      ${summary}
      ${charts.length
        ? charts.map(
            (chart) => html`
              <div class="chart-wrap">
                <mesh-line-chart
                  .points=${chart.points}
                  .language=${lang}
                  .unit=${chart.unit}
                  .height=${140}
                  .fit=${true}
                  .emptyLabel=${t(this.hass, "nodes.history.empty")}
                  .series=${chart.series}
                ></mesh-line-chart>
              </div>
            `
          )
        : this.summaryOnly
          ? ""
          : html`<div class="route-note">${t(this.hass, "nodes.resources.need_more")}</div>`}
    `;
  }

  render() {
    if (!this.hass || !this.request || !this._data) {
      return html``;
    }
    return this._renderResources(this._data);
  }

  static get styles() {
    return css`
      :host {
        display: block;
      }

      .detail-section {
        padding: 12px 16px 4px;
        margin-top: 8px;
        border-top: 1px solid var(--divider-color);
        font-size: 12px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--secondary-text-color);
      }

      .route-note {
        padding: 0 16px 8px;
        font-size: 12px;
        color: var(--secondary-text-color);
      }

      .detail-row {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        padding: 6px 16px;
      }

      .detail-label {
        color: var(--secondary-text-color);
        font-size: 13px;
      }

      .detail-value {
        font-size: 14px;
        font-variant-numeric: tabular-nums;
        text-align: end;
      }

      .chart-wrap {
        background: var(--card-background-color);
        border-radius: 8px;
        padding: 8px;
        margin-bottom: 12px;
      }
    `;
  }
}

if (!customElements.get("mesh-node-stats")) {
  customElements.define("mesh-node-stats", MeshNodeStats);
}
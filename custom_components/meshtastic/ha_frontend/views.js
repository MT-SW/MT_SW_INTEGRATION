/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Zakładka Radio — status bramki, uruchamianie klienta WWW i tabela kanałów.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { layoutStyles, emptyStateStyles, badgeStyles, channelStyles } from "./styles.js";
import { t, formatUptime } from "./i18n.js";
import "./chart.js";

class MeshRadioTab extends LitElement {
  static get properties() {
    return {
      hass: { type: Object },
      gateways: { type: Array },
      channels: { type: Object },
      channelsError: { type: Object },
      timeseries: { type: Object },
    };
  }

  constructor() {
    super();
    this.gateways = [];
    this.channels = {};
    this.channelsError = {};
    this.timeseries = {};
  }

  _value(raw, suffix) {
    if (raw === null || raw === undefined) {
      return t(this.hass, "common.unknown");
    }
    return suffix ? `${raw}${suffix}` : String(raw);
  }

  /* "412 / 1024 kB" albo null, gdy bramka nie zgłasza tych liczb. */
  _formatBytes(value, total) {
    if (value === null || value === undefined) {
      return null;
    }
    const kb = (n) => Math.round(n / 1024);
    return total ? `${kb(value)} / ${kb(total)} kB` : `${kb(value)} kB`;
  }

  /* Okrągłe wskaźniki najważniejszych odczytów naszego radia. */
  _renderGauges(gateway) {
    const gauges = [
      ["radio.battery", gateway.battery_level, "#3ddc84"],
      ["radio.channel_utilization", gateway.channel_utilization, "#f7b500"],
      ["radio.air_util_tx", gateway.air_util_tx, "#4fc3f7"],
      ["radio.cpu_usage", gateway.cpu_usage, "#b388ff"],
    ].filter(([, value]) => typeof value === "number");
    if (!gauges.length) return "";
    return html`<div class="gauges">
      ${gauges.map(
        ([key, value, color]) => html`<div class="gauge">
          <div class="ring" style="--c:${color};--v:${Math.max(0, Math.min(100, value))}">
            <span>${Math.round(Math.min(100, value) * 10) / 10}%</span>
          </div>
          <span>${t(this.hass, key)}</span>
        </div>`
      )}
    </div>`;
  }

  /* Kolor plakietki z numeru węzła (!abcd1234), jak w aplikacji. */
  _chipStyle(hex) {
    const num = parseInt(String(hex || "").replace("!", ""), 16) >>> 0;
    const [r, g, b] = [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5;
    return `background:rgb(${r},${g},${b});color:${light ? "#000" : "#fff"}`;
  }

  /* Słupki pakietów — widać proporcje zamiast samych liczb. */
  _renderBars(gateway) {
    const rows = [
      "packets_tx",
      "packets_rx",
      "packets_rx_bad",
      "packets_tx_relay",
      "packets_tx_dropped",
      "packets_rx_dupe",
      "packets_tx_relay_canceled",
    ];
    const max = Math.max(1, ...rows.map((key) => Number(gateway[key]) || 0));
    const colors = ["#81c784", "#9575cd", "#e57373", "#4fc3f7", "#ff8a65", "#f7b500", "#90a4ae"];
    return html`<div class="bars">
      ${rows.map(
        (key, i) => html`<div class="bar-row">
          <span>${t(this.hass, `radio.${key}`)}</span>
          <div class="bar"><i style="width:${((Number(gateway[key]) || 0) / max) * 100}%;background:${colors[i]}"></i></div>
          <b>${this._value(gateway[key])}</b>
        </div>`
      )}
    </div>`;
  }

  /* Pasek zajętości pamięci. */
  _renderUsage(labelKey, used, total) {
    if (typeof used !== "number" || !total) return "";
    const percent = Math.round(Math.max(0, Math.min(100, (used / total) * 100)));
    return html`<div class="usage">
      <span>${t(this.hass, labelKey)}: ${percent}%</span>
      <div class="bar"><i style="width:${percent}%"></i></div>
    </div>`;
  }

  _renderStat(labelKey, raw, suffix) {
    return html`
      <div class="stat">
        <span class="stat-label">${t(this.hass, labelKey)}</span>
        <span class="stat-value">${this._value(raw, suffix)}</span>
      </div>
    `;
  }

  /* Wyrzutnia klienta WWW.
   *
   * Adres trasy to /meshtastic/web/gateway_<id wpisu>. Lista pochodzi z WS, a nie
   * z encji bramek, więc przycisk działa także przy wyłączonym zbieraniu danych.
   */
  /* Osobny kafel: cały prowadzi do klienta webowego. */
  _renderWebClient(gateway) {
    // Panel działa też bez klienta webowego — wtedy nie ma dokąd prowadzić.
    if (!gateway.web_client) {
      return html``;
    }
    const body = html`<img alt="" src="/meshtastic/web/icon.svg" />
      <div>
        <b>${t(this.hass, "radio.web_client")}</b>
        <small>${t(this.hass, gateway.connected ? "radio.web_client.open" : "radio.web_client.unavailable")}</small>
      </div>
      <ha-icon icon="mdi:open-in-new"></ha-icon>`;
    return gateway.connected
      ? html`<a class="card web-tile" href="/meshtastic/web/gateway_${gateway.entry_id}" target="_blank" rel="noopener"
          >${body}</a
        >`
      : html`<div class="card web-tile off">${body}</div>`;
  }

  /* Rola kanału przychodzi z radia jako nazwa enuma (PRIMARY, SECONDARY). */
  _roleLabel(role) {
    const key = `channel.role.${role}`;
    const label = t(this.hass, key);
    return label === key ? role : label;
  }

  _renderChannels(gateway) {
    const channels = this.channels[gateway.entry_id];
    const error = this.channelsError[gateway.entry_id];

    if (error) {
      return html`<div class="empty-state">${t(this.hass, "radio.channels.error")}</div>`;
    }
    if (channels === undefined) {
      return html`<div class="empty-state">${t(this.hass, "common.loading")}</div>`;
    }
    const usable = channels.filter((c) => c.role && c.role !== "DISABLED");
    if (!usable.length) {
      return html`<div class="empty-state">${t(this.hass, "radio.channels.empty")}</div>`;
    }

    return html`
      <div class="channel-tiles">
        ${usable.map(
          (channel) => html`<div class="channel-tile">
            <span class="num">${channel.index}</span>
            <div>
              <b>${channel.display_name || channel.name || t(this.hass, "radio.channels.unnamed")}</b>
              <small>${this._roleLabel(channel.role)}</small>
              <small
                ><ha-icon icon=${channel.has_psk ? "mdi:lock" : "mdi:lock-open-variant"}></ha-icon>${channel.has_psk
                  ? t(this.hass, "radio.channels.encrypted")
                  : t(this.hass, "radio.channels.open")}
                ${channel.uplink_enabled ? html`<ha-icon icon="mdi:cloud-upload"></ha-icon>${t(this.hass, "radio.channels.uplink")}` : ""}
                ${channel.downlink_enabled ? html`<ha-icon icon="mdi:cloud-download"></ha-icon>${t(this.hass, "radio.channels.downlink")}` : ""}</small
              >
            </div>
          </div>`
        )}
      </div>
    `;
  }

  _renderCharts(gateway) {
    const points = (this.timeseries || {})[gateway.entry_id] || [];
    const empty = t(this.hass, "radio.chart.empty");

    return html`
      <section class="box">
      <div class="section-title">${t(this.hass, "radio.chart.airtime")}</div>
      <div class="chart-wrap">
        <mesh-line-chart
          .points=${points}
          .language=${this.hass.language}
          unit=" %"
          .emptyLabel=${empty}
          .series=${[
            { key: "channel_utilization", label: t(this.hass, "radio.chart.chutil"), color: "#F5C839" },
            { key: "air_util_tx", label: t(this.hass, "radio.chart.airutil"), color: "#4FC3F7" },
          ]}
        ></mesh-line-chart>
      </div>
      </section>

      <section class="box">
      <div class="section-title">${t(this.hass, "radio.chart.packets")}</div>
      <div class="chart-wrap">
        <mesh-line-chart
          derivative
          rate
          unit=" /min"
          .points=${points}
          .language=${this.hass.language}
          .emptyLabel=${empty}
          .series=${[
            { key: "packets_tx", label: t(this.hass, "radio.chart.tx"), color: "#81C784" },
            { key: "packets_rx", label: t(this.hass, "radio.chart.rx"), color: "#9575CD" },
            { key: "packets_rx_bad", label: t(this.hass, "radio.chart.rx_bad"), color: "#E57373" },
          ]}
        ></mesh-line-chart>
      </div>
      </section>
    `;
  }

  _renderGateway(gateway) {
    const title = gateway.long_name || gateway.title || gateway.node_hex || "";
    return html`
      <div class="card">
        <div class="card-header hero" style="--node:#${String(gateway.node_hex || "").slice(-6) || "f7d464"}">
          <span class="gateway-title">
            ${gateway.short_name
              ? html`<span class="chip" style=${this._chipStyle(gateway.node_hex)}>${gateway.short_name}</span>`
              : ""}
            ${title}
          </span>
          ${gateway.available ? "" : html`<span class="badge badge-error">${t(this.hass, "radio.status.unavailable")}</span>`}
        </div>

        ${gateway.stats_saved_at
          ? html`<div class="stale-note">
              ${t(this.hass, "radio.stats_saved_at", {
                time: new Date(gateway.stats_saved_at).toLocaleString(this.hass.language),
              })}
            </div>`
          : ""}

        <div class="boxes">
          <section class="box">
        <div class="section-title">${t(this.hass, "radio.section.device")}</div>
        ${this._renderGauges(gateway)}
        <div class="stat-grid">
          ${this._renderStat("radio.hw_model", gateway.hw_model)}
          ${this._renderStat("radio.role", gateway.role)}
          ${this._renderStat("radio.firmware", gateway.firmware_version)}
          ${this._renderStat("radio.node_id", gateway.node_hex)}
          <div class="stat">
            <span class="stat-label">${t(this.hass, "radio.uptime")}</span>
            <span class="stat-value">${formatUptime(this.hass, gateway.uptime_seconds)}</span>
          </div>
        </div>
          </section>
          <section class="box">
        <div class="section-title">${t(this.hass, "radio.section.power")}</div>
        <div class="stat-grid">
          ${this._renderStat("radio.battery", gateway.battery_level, " %")}
          ${this._renderStat("radio.voltage", gateway.voltage, " V")}
          ${this._renderStat("radio.channel_utilization", gateway.channel_utilization, " %")}
          ${this._renderStat("radio.air_util_tx", gateway.air_util_tx, " %")}
          ${this._renderStat("radio.noise_floor", gateway.noise_floor, " dB")}
        </div>
          </section>
          <section class="box">
        <div class="section-title">${t(this.hass, "radio.section.packets")}</div>
        ${this._renderBars(gateway)}
                    </section>
          <section class="box">
        <div class="section-title">${t(this.hass, "radio.section.resources")}</div>
        <div class="stat-grid">
          ${this._renderStat("radio.cpu_usage", gateway.cpu_usage, " %")}
          ${this._renderUsage("radio.heap", gateway.heap_total && gateway.heap_total - gateway.heap_free, gateway.heap_total)}
          ${this._renderUsage("radio.flash", gateway.flash_used, gateway.flash_total)}
          ${this._renderStat("radio.heap", this._formatBytes(gateway.heap_free, gateway.heap_total))}
          ${this._renderStat("radio.flash", this._formatBytes(gateway.flash_used, gateway.flash_total))}
          ${this._renderStat("radio.psram", this._formatBytes(gateway.psram_free, gateway.psram_total))}
        </div>
          </section>
          <section class="box">
        <div class="section-title">${t(this.hass, "radio.section.mesh")}</div>
        <div class="stat-grid big">
          ${this._renderStat("radio.nodes_online", gateway.nodes_online)}
          ${this._renderStat("radio.nodes_total", gateway.nodes_total)}
          ${this._renderStat("radio.tracked_nodes", gateway.tracked_nodes)}
        </div>
          </section>
          ${this._renderCharts(gateway)}
          <section class="box">
            <div class="section-title">${t(this.hass, "radio.section.channels")}</div>
            ${this._renderChannels(gateway)}
          </section>
        </div>
      </div>
      ${this._renderWebClient(gateway)}
    `;
  }

  render() {
    if (!this.hass) {
      return html``;
    }
    if (!this.gateways || !this.gateways.length) {
      return html`<div class="tab-content">
        <div class="empty-state">${t(this.hass, "radio.no_gateways")}</div>
      </div>`;
    }
    return html`
      <div class="tab-content">
        ${this.gateways.map((gateway) => this._renderGateway(gateway))}
      </div>
    `;
  }

  static get styles() {
    return [
      layoutStyles,
      emptyStateStyles,
      badgeStyles,
      channelStyles,
      css`
        .tab-content {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          padding: 16px;
        }

        .gateway-title {
          display: flex;
          align-items: baseline;
          gap: 8px;
        }

        .muted {
          color: var(--secondary-text-color);
          font-weight: 400;
          font-size: 14px;
        }

        .stale-note {
          padding: 10px 16px 8px;
          font-size: 12px;
          color: var(--secondary-text-color);
        }

        .section-title {
          padding: 12px 16px 4px;
          font-size: 12px;
          font-weight: 500;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--secondary-text-color);
          border-top: 1px solid var(--divider-color);
        }

        .gauges { display: flex; flex-wrap: wrap; justify-content: space-around; gap: 12px; padding: 12px; }
        .gauge { display: flex; flex-direction: column; align-items: center; gap: 6px; font-size: 12px; color: var(--secondary-text-color); text-align: center; max-width: 110px; }
        .ring { width: 124px; height: 124px; border-radius: 50%; display: grid; place-items: center; background: conic-gradient(var(--c, var(--primary-color)) calc(var(--v) * 1%), var(--card-background-color) 0); }
        .ring span { width: 98px; height: 98px; border-radius: 50%; display: grid; place-items: center; background: var(--secondary-background-color); color: var(--c, var(--primary-text-color)); font-size: 24px; font-weight: 700; }
        .gauge { font-size: 13px; }
        .card-header.hero { border-radius: 16px; margin: 8px 12px 14px; padding: 22px 20px; font-size: 26px; background: linear-gradient(120deg, color-mix(in srgb, var(--node) 55%, transparent), color-mix(in srgb, var(--primary-color) 18%, transparent)); border: 1px solid var(--node); }
        .card-header.hero .chip { font-size: 22px; padding-block: 8px; display: inline-block; box-sizing: border-box; width: 4em; padding-inline: 1px; text-align: center; overflow: hidden; background: var(--card-background-color) !important; color: var(--primary-text-color) !important; }
        .box { border-top: 3px solid var(--primary-color); }
        .stat-grid.big .stat { align-items: center; }
        .stat-grid.big .stat-value { font-size: 34px; color: var(--primary-color); }
        .bar, .bar i { height: 14px; border-radius: 7px; }
        .chart-wrap { background: var(--secondary-background-color); border-radius: 16px; margin: 0 12px 12px; padding: 8px; }
        .boxes { columns: 2 360px; column-gap: 12px; padding: 0 12px 4px; }
        .boxes > .box { display: inline-block; width: 100%; box-sizing: border-box; break-inside: avoid; margin-bottom: 12px; }
        .box .chart-wrap { margin: 0; padding: 4px 8px 12px; background: none; }
        .box .section-title { border-top: none; color: var(--primary-color); }
        .box .channel-tiles { grid-template-columns: 1fr; }
        .box { background: var(--secondary-background-color); border-radius: 16px; padding-top: 10px; min-width: 0; }
        .box .stat { background: var(--card-background-color); border-radius: 12px; padding: 8px 10px; }
        .box .stat-value { font-size: 16px; font-weight: 600; }
        .box .stat-grid { grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; }
        .chip { border-radius: 10px; padding: 3px 10px; margin-inline-end: 8px; font-weight: 600; }
        .bars { display: flex; flex-direction: column; gap: 8px; padding: 6px 16px 14px; font-size: 12px; }
        .bar-row { display: grid; grid-template-columns: 1.2fr 2fr auto; gap: 10px; align-items: center; }
        .bar { height: 10px; border-radius: 5px; background: var(--card-background-color); overflow: hidden; }
        .bar i { display: block; height: 100%; border-radius: 5px; background: var(--primary-color); }
        .usage { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--secondary-text-color); }
        .web-tile { display: flex; align-items: center; gap: 16px; padding: 18px 20px; text-decoration: none; color: var(--primary-text-color); border: 1px solid var(--primary-color); }
        .web-tile img { width: 48px; height: 48px; }
        .web-tile div { flex: 1; display: flex; flex-direction: column; gap: 2px; font-size: 17px; }
        .web-tile small { font-size: 13px; color: var(--primary-color); }
        .web-tile ha-icon { color: var(--primary-color); }
        .web-tile.off { opacity: 0.5; }
        .channel-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr)); gap: 10px; padding: 0 12px 14px; }
        .channel-tile { display: flex; gap: 12px; align-items: center; background: var(--secondary-background-color); border-radius: 16px; padding: 12px; }
        .channel-tile .num { width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; background: var(--primary-color); color: var(--text-primary-color); font-weight: 700; flex: none; }
        .channel-tile div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
        .channel-tile small { font-size: 12px; color: var(--secondary-text-color); }
        .channel-tile ha-icon { --mdc-icon-size: 14px; margin: 0 3px; }
        .stat-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
          gap: 8px 16px;
          padding: 4px 16px 12px;
        }

        .stat {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .stat-label {
          font-size: 12px;
          color: var(--secondary-text-color);
        }

        .stat-value {
          font-size: 16px;
          font-variant-numeric: tabular-nums;
        }

        .channel-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 14px;
        }

        .channel-table th,
        .channel-table td {
          text-align: left;
          padding: 6px 16px;
          border-top: 1px solid var(--divider-color);
        }

        .channel-table th {
          font-size: 12px;
          font-weight: 500;
          text-transform: uppercase;
          color: var(--secondary-text-color);
        }

        .channel-table td.num,
        .channel-table th.num {
          text-align: right;
          font-variant-numeric: tabular-nums;
        }

        .web-client-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
          gap: 8px;
          padding: 12px 16px 16px;
        }

        .web-client-item {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .web-client-item img {
          width: 32px;
          height: 32px;
        }

        .web-client-name {
          flex: 1;
          font-size: 14px;
        }

        a {
          text-decoration: none;
        }
      `,
    ];
  }
}

if (!customElements.get("mtsw-radio-tab")) {
  customElements.define("mtsw-radio-tab", MeshRadioTab);
}

/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Okno szczegółów wiadomości w zakładce Wiadomości.
 *
 * Wysłana: status, przekaźniki, które usłyszały wiadomość (z SNR i RSSI każdego)
 * oraz — dla wiadomości prywatnej — potwierdzenie od adresata z drogą, którą
 * wróciło. Odebrana: czy dotarła bezpośrednio, czy przez ile skoków i przez jaki
 * przekaźnik, oraz poziom sygnału (SNR i RSSI) — także po skokach, wtedy jako
 * sygnał do ostatniego przekaźnika.
 *
 * Firmware podaje przekaźnik tylko jako ostatni bajt numeru węzła
 * (relay_node), więc nazwę dobieramy z bazy węzłów. Przekaźnik, którego
 * retransmisję słyszymy bezpośrednio, musi być naszym sąsiadem, dlatego
 * węzeł dobieramy jak w aplikacji (hops.js).
 */

import { relayMatches, relayNodes } from "./hops.js";
import { pickRelay } from "./relay-pick.js";
import { openNode } from "./open-node.js";
import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { outgoingStatus, combineStatuses } from "./message-status.js";
import { t, resolveLanguage } from "./i18n.js";
import { signalValue } from "./signal-quality.js";
import { historyText } from "./history.js";

class MeshMessageInfo extends LitElement {
  static get properties() {
    return {
      hass: { attribute: false },
      message: { attribute: false },
      nodes: { attribute: false },
      entryId: { attribute: false },
      canCheck: { attribute: false }, // „Uzupełnij z sieci” włączone dla tej wiadomości
      known: { attribute: false }, // zapamiętane bramki z wcześniejszego sprawdzenia
      _checking: { state: true },
      _found: { state: true },
      _failed: { state: true },
    };
  }

  async _check() {
    this._checking = true;
    this._failed = false;
    try {
      const result = await this.hass.callWS({
        type: "meshtastic/history_heard",
        entry_id: this.entryId,
        packet_id: this.message.id,
      });
      this._found = result.gateways;
      this.dispatchEvent(new CustomEvent("mtsw-history-changed"));
    } catch (error) {
      console.error("history_heard", error);
      this._failed = true;
    }
    this._checking = false;
  }

  /* Bramki samymi krótkimi nazwami. */
  _gatewayName(nodeId) {
    const node = (this.nodes || []).find((n) => n.node_id === nodeId);
    return node?.short_name || (nodeId >>> 0).toString(16).padStart(8, "0").slice(-4);
  }

  /* Chmurka przy X sprawdza (albo sprawdza jeszcze raz); zapamiętany wynik widać
     w oknie od razu po otwarciu. */
  _onCloud() {
    if (this.canCheck) this._check();
  }

  _renderCloud() {
    const saved = this._found ?? this.known;
    if (!saved && !this.canCheck) return "";
    return html`<button class="cloud" title=${historyText(this.hass, "check")} ?disabled=${this._checking} @click=${() => this._onCloud()}>
      <ha-icon icon=${saved ? "mdi:cloud-check-outline" : "mdi:cloud-search-outline"}></ha-icon>
    </button>`;
  }

  /* Plakietka węzła w jego kolorze, jak w aplikacji. */
  _chip(num, label, matches = []) {
    const value = Number(num) >>> 0;
    const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5;
    const style = `background:rgb(${r},${g},${b});color:${light ? "#000" : "#fff"}`;
    // węzła spoza listy nie ma dokąd otworzyć
    if (!(this.nodes || []).some((n) => n.node_id === value)) {
      return html`<span class="nchip" style=${style}>${label}</span>`;
    }
    return html`<button class="nchip" style=${style} @click=${(e) => {
      if (matches.length < 2) return openNode(e, value);
      e.stopPropagation();
      pickRelay(matches, this.hass, (picked) => openNode({ stopPropagation() {}, currentTarget: this }, picked.node_id));
    }}>${label}</button>`;
  }

  /* Przekaźnik znamy tylko po ostatnim bajcie numeru; węzeł dobieramy jak w aplikacji. */
  _relayChip(relay) {
    const matches = relayMatches(this.nodes, null, relay.relay_node);
    const [node] = matches;
    // przekaźnika, którego nie ma na liście, nie pokazujemy (jak w aplikacji)
    if (!node) return "";
    return html`<div class="relay">
      ${this._chip(node.node_id, node.short_name || node.node_hex.slice(-4), matches)}
      <small>${this._signal(relay)}</small>
    </div>`;
  }

  _renderGateways() {
    const found = this._found ?? this.known;
    if (!found && !this._checking && !this._failed) return "";
    return html`
      <div class="detail-section">${historyText(this.hass, "check")}</div>
      ${this._checking
        ? html`<div class="note">…</div>`
        : !found
          ? ""
          : found.length
            ? html`<div class="note">${historyText(this.hass, "received", found.length)}</div>
                <div class="gateways">${found.map((num) => this._chip(num, this._gatewayName(num)))}</div>`
            : html`<div class="note">${historyText(this.hass, "not_found")}</div>`}
      ${this._failed ? html`<div class="note failed">${historyText(this.hass, "failed")}</div>` : ""}
    `;
  }

  _close() {
    this.dispatchEvent(new CustomEvent("close"));
  }

  _nodeName(nodeId) {
    if (nodeId === null || nodeId === undefined) {
      return t(this.hass, "common.unknown");
    }
    const node = (this.nodes || []).find((n) => n.node_id === nodeId);
    if (node) {
      return node.long_name || node.short_name || node.node_hex;
    }
    return `!${(nodeId >>> 0).toString(16).padStart(8, "0")}`;
  }

  _relayName(byte) {
    if (!byte) {
      return t(this.hass, "messages.info.relay_unknown");
    }
    const [node] = relayNodes(this.nodes, null, byte);
    return node ? node.long_name || node.short_name || node.node_hex : t(this.hass, "messages.info.relay_unknown");
  }

  _hops(count) {
    const polish = resolveLanguage(this.hass) === "pl";
    const few = polish && count % 10 >= 2 && count % 10 <= 4 && !(count % 100 >= 12 && count % 100 <= 14);
    const form = count === 1 ? "one" : few ? "few" : "many";
    return t(this.hass, `messages.info.hops.${form}`, { n: count });
  }

  _time(ts) {
    return new Date(ts).toLocaleString(this.hass.language);
  }

  _row(label, value) {
    return html`
      <div class="detail-row">
        <span class="detail-label">${label}</span>
        <span class="detail-value">${value}</span>
      </div>
    `;
  }

  _signal(info) {
    const parts = [];
    if (typeof info.rx_snr === "number") {
      parts.push(signalValue(this.hass, "snr", info.rx_snr, `SNR ${info.rx_snr.toFixed(1)} dB`));
    }
    if (typeof info.rx_rssi === "number" && info.rx_rssi !== 0) {
      parts.push(signalValue(this.hass, "rssi", info.rx_rssi, `RSSI ${info.rx_rssi} dBm`));
    }
    return parts.length ? parts.map((p, i) => (i ? html` · ${p}` : p)) : t(this.hass, "common.unknown");
  }

  /* Trasa (bezpośrednio albo liczba skoków i przekaźnik, przez który doleciało)
     oraz poziom sygnału. Po skokach SNR i RSSI opisują ostatni odcinek — do
     przekaźnika — więc dostają osobną etykietę. */
  _routeRows(info) {
    const hops = info.hops_away;
    const relayed = typeof hops === "number" && hops > 0;
    return html`
      ${hops === 0
        ? this._row(t(this.hass, "messages.info.route"), t(this.hass, "messages.info.direct"))
        : ""}
      ${relayed
        ? html`
            ${this._row(t(this.hass, "messages.info.route"), this._hops(hops))}
            ${this._row(
              t(this.hass, "messages.info.via"),
              info.relay_node ? this._relayName(info.relay_node) : t(this.hass, "messages.info.relay_unknown")
            )}
          `
        : ""}
      ${this._row(
        t(this.hass, relayed ? "messages.info.signal_relay" : "messages.info.signal"),
        this._signal(info)
      )}
    `;
  }

  _statusText(message) {
    const parts = message.split ? message.split.parts : [message];
    const status = combineStatuses(parts.map((part) => outgoingStatus(this.hass, part)));
    return status.detail ? `${status.text} — ${status.detail}` : status.text;
  }

  _renderOut(message) {
    const relays = message.relays || [];
    const isDm = message.to_node !== null && message.to_node !== undefined;
    return html`
      <div class="status-line">${this._statusText(message)}</div>
      ${this._row(t(this.hass, "messages.info.sent_at"), this._time(message.ts))}
      ${isDm ? this._row(t(this.hass, "messages.info.to"), this._nodeName(message.to_node)) : ""}

      <div class="detail-section">${t(this.hass, "messages.info.relays")}</div>
      ${relays.length
        ? html`
            ${this._row(t(this.hass, "messages.info.relays_count"), relays.length)}
            <div class="gateways">${relays.map((relay) => this._relayChip(relay))}</div>
          `
        : html`<div class="note">${t(this.hass, "messages.info.relays_none")}</div>`}

      ${message.ack === "ACK" && message.ack_info
        ? html`
            <div class="detail-section">${t(this.hass, "messages.info.ack_from")}</div>
            ${this._row(t(this.hass, "messages.info.from"), this._nodeName(message.ack_info.from))}
            ${this._routeRows(message.ack_info)}
          `
        : ""}
    `;
  }

  _renderIn(message) {
    return html`
      ${this._row(t(this.hass, "messages.info.from"), message.from_name || this._nodeName(message.from))}
      ${this._row(t(this.hass, "messages.info.received_at"), this._time(message.ts))}
      ${this._routeRows(message)}
      ${typeof message.xeddsa_signed === "boolean"
        ? this._row(
            t(this.hass, "messages.info.signature"),
            message.xeddsa_signed ? t(this.hass, "common.yes") : t(this.hass, "common.no")
          )
        : ""}
    `;
  }

  render() {
    if (!this.hass || !this.message) {
      return html``;
    }
    return html`
      <div class="scrim" @click=${() => this._close()}>
        <div class="dialog" @click=${(e) => e.stopPropagation()}>
          <div class="dialog-header">
            <span>${t(this.hass, "messages.info.title")}</span>
            <span class="head-buttons">
              ${this._renderCloud()}
              <button class="close" @click=${() => this._close()}>✕</button>
            </span>
          </div>
          <div class="dialog-body">
            ${this.message.direction === "out" ? this._renderOut(this.message) : this._renderIn(this.message)}
            ${this._renderGateways()}
          </div>
        </div>
      </div>
    `;
  }

  static get styles() {
    return css`
      .scrim {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.45);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 10;
        padding: 16px;
      }

      .dialog {
        width: min(560px, 100%);
        max-height: 85vh;
        display: flex;
        flex-direction: column;
        background: var(--card-background-color);
        color: var(--primary-text-color);
        border-radius: 12px;
        border: 1px solid var(--divider-color);
        overflow: hidden;
      }

      .dialog-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 14px 16px;
        font-size: 16px;
        font-weight: 500;
        border-bottom: 1px solid var(--divider-color);
      }

      .close {
        background: none;
        border: none;
        font-size: 16px;
        cursor: pointer;
        color: var(--secondary-text-color);
      }

      .dialog-body {
        overflow-y: auto;
        padding: 8px 0;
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

      .head-buttons {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .cloud {
        background: none;
        border: none;
        cursor: pointer;
        color: var(--primary-text-color);
      }

      .failed {
        color: var(--error-color);
      }

      .note {
        padding: 0 16px 8px;
        font-size: 12px;
        color: var(--secondary-text-color);
      }
      .dialog { border-radius: 28px; box-shadow: 0 10px 40px rgba(0, 0, 0, 0.5); }
      .dialog-header { border-bottom: none; font-size: 22px; font-weight: 700; padding: 20px 22px 8px; }
      .detail-section { text-align: center; text-transform: none; letter-spacing: normal; font-size: 15px; font-weight: 600; color: var(--primary-text-color); border-top: none; }
      .status-line { text-align: center; font-size: 16px; padding: 6px 18px 10px; }
      .note { text-align: center; }
      .gateways { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; padding: 10px 16px; }
      .nchip { display: inline-block; flex: none; box-sizing: border-box; width: 4em; padding-inline: 1px; text-align: center; overflow: hidden; white-space: nowrap; border-radius: 14px; padding-block: 9px; font-weight: 700; background: var(--secondary-background-color); box-shadow: 0 2px 10px rgba(0, 0, 0, 0.4); }
      button.nchip { cursor: pointer; font-family: inherit; font-size: inherit; border: none; color: inherit; }
      .gateways .nchip { border: 1px solid rgba(255, 255, 255, 0.35); }
      .relay { display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 12px; }
    `;
  }
}

if (!customElements.get("mesh-message-info")) {
  customElements.define("mesh-message-info", MeshMessageInfo);
}

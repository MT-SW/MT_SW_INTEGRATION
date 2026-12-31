/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Czyszczenie bazy węzłów radia w Ustawieniach → Pamięć, jak w aplikacji na
 * Androida: wybieramy, jak długo węzeł ma być nieaktywny (czas od ostatniego
 * odezwania się) i jakiego rodzaju węzły usunąć (wszystkie, nieznane albo
 * znane), widzimy, ile ich zostanie usuniętych, i dopiero potwierdzamy.
 * Do tego automatyczne czyszczenie: co N dni serwer usuwa węzły nieaktywne
 * dłużej niż M dni.
 *
 * Lista węzłów zawsze powstaje po stronie serwera z aktualnej bazy radia —
 * panel podaje tylko warunki, a usuwanie trwa w tle i odpytujemy je o postęp.
 * Ulubione i ignorowane węzły oraz własna bramka nigdy nie są usuwane. Węzły śledzone
 * w Home Assistancie są usuwane i znikają też ze śledzenia (bez osieroconych encji).
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { PL } from "./pl-settings.js";
import { settingsStyles, controlStyles } from "./styles.js";
import "./components.js";

const POLL_MS = 2000;
const PREVIEW_DEBOUNCE_MS = 300;
const LIST_ROWS = 20;
const FEEDBACK_MS = 8000;

class MeshNodeDbCleanup extends LitElement {
  static get properties() {
    return {
      wsCommand: { type: Object },
      _inactive: { type: Number, state: true },
      _kind: { type: String, state: true },
      _preview: { type: Object, state: true },
      _previewLoading: { type: Boolean, state: true },
      _job: { type: Object, state: true },
      _auto: { type: Object, state: true },
      _confirmOpen: { type: Boolean, state: true },
      _error: { type: String, state: true },
      _feedback: { type: String, state: true },
    };
  }

  constructor() {
    super();
    this._inactive = 30;
    this._days = 30;
    this._kind = "all";
    this._preview = null;
    this._previewLoading = false;
    this._job = null;
    this._auto = { enabled: false, inactivity_days: 30, interval_days: 7, last_run: null, last_removed: 0 };
    this._confirmOpen = false;
    this._error = "";
    this._feedback = "";
    this._pollTimer = null;
    this._previewTimer = null;
    this._feedbackTimer = null;
    this._previewSeq = 0;
  }

  connectedCallback() {
    super.connectedCallback();
    this._loadStatus();
    this._refreshPreview();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._stopPolling();
    clearTimeout(this._previewTimer);
    clearTimeout(this._feedbackTimer);
  }

  /* ── dane ─────────────────────────────────────────────────── */

  _errorText(code) {
    if (code === "busy") {
      return PL("Cleaning is already in progress.");
    }
    if (code === "no_criteria") {
      return PL("Pick how long a node has been inactive or which kind of nodes to remove.");
    }
    if (code === "nodes_failed" || !code) {
      return PL("Could not reach the radio.");
    }
    console.error("MT_SW: czyszczenie bazy węzłów", code);
    return PL("Could not reach the radio.");
  }

  _say(text) {
    this._feedback = text;
    clearTimeout(this._feedbackTimer);
    this._feedbackTimer = setTimeout(() => {
      this._feedback = "";
    }, FEEDBACK_MS);
  }

  async _loadStatus() {
    const res = await this.wsCommand("meshtastic_ui/nodedb_status");
    if (!res || !res.ok) {
      return;
    }
    this._job = res.job;
    this._auto = res.auto;
    if (res.job && res.job.state === "running") {
      this._startPolling();
    }
  }

  _hasCriteria() {
    return this._inactive > 0 || this._kind !== "all";
  }

  _scheduleSelectionChange() {
    this._preview = null;
    this._error = "";
    clearTimeout(this._previewTimer);
    this._previewTimer = setTimeout(() => this._refreshPreview(), PREVIEW_DEBOUNCE_MS);
  }

  async _refreshPreview() {
    if (!this._hasCriteria()) {
      this._preview = null;
      this._previewLoading = false;
      return;
    }
    const seq = ++this._previewSeq;
    this._previewLoading = true;
    const res = await this.wsCommand("meshtastic_ui/nodedb_preview", { inactive_days: this._inactive, kind: this._kind });
    if (seq !== this._previewSeq) {
      return; // w międzyczasie zmieniono wybór — ta odpowiedź jest nieaktualna
    }
    this._previewLoading = false;
    if (res && res.ok) {
      this._preview = res;
      this._error = "";
    } else {
      this._preview = null;
      this._error = this._errorText(res && (res.code === "busy" || res.code === "no_criteria" ? res.code : res.error));
    }
  }

  async _startClean() {
    this._confirmOpen = false;
    this._error = "";
    const res = await this.wsCommand("meshtastic_ui/nodedb_clean", { inactive_days: this._inactive, kind: this._kind });
    if (!res || !res.ok) {
      this._error = this._errorText(res && (res.code === "busy" || res.code === "no_criteria" ? res.code : res.error));
      return;
    }
    if (!res.started) {
      this._say(PL("No nodes match these choices."));
      return;
    }
    this._job = { state: "running", source: "manual", total: res.total, processed: 0, removed: 0, failed: 0 };
    this._startPolling();
  }

  _startPolling() {
    if (this._pollTimer) {
      return;
    }
    this._pollTimer = setInterval(() => this._poll(), POLL_MS);
  }

  _stopPolling() {
    clearInterval(this._pollTimer);
    this._pollTimer = null;
  }

  async _poll() {
    const res = await this.wsCommand("meshtastic_ui/nodedb_status");
    if (!res || !res.ok) {
      return;
    }
    const wasManual = this._job && this._job.source === "manual";
    this._job = res.job;
    this._auto = res.auto;
    if (res.job.state !== "running") {
      this._stopPolling();
      if (wasManual || res.job.source === "manual") {
        this._say(
          PL("Cleaning finished: removed {removed}, failed {failed}.")
            .replace("{removed}", String(res.job.removed))
            .replace("{failed}", String(res.job.failed))
        );
      }
      this._refreshPreview();
      this.dispatchEvent(new CustomEvent("nodedb-cleaned", { bubbles: true, composed: true }));
    }
  }

  async _saveAuto(patch) {
    const next = {
      enabled: this._auto.enabled,
      inactivity_days: this._auto.inactivity_days,
      interval_days: this._auto.interval_days,
      ...patch,
    };
    const res = await this.wsCommand("meshtastic_ui/nodedb_auto_set", next);
    if (res && res.ok) {
      this._auto = res.auto;
      this._error = "";
    } else {
      this._error = this._errorText(res && (res.code === "busy" || res.code === "no_criteria" ? res.code : res.error));
    }
  }

  /* ── widok ────────────────────────────────────────────────── */

  _nodeName(node) {
    const name = node.long_name || node.node_hex || `#${node.node_id}`;
    return node.short_name ? `${name} (${node.short_name})` : name;
  }

  _lastHeard(node) {
    return node.last_heard ? new Date(node.last_heard * 1000).toLocaleDateString() : PL("never heard");
  }

  _tx(pl, en) {
    return (document.querySelector("home-assistant")?.hass?.language || "pl").startsWith("pl") ? pl : en;
  }

  _select({ kind, inactive }) {
    if (kind !== undefined) this._kind = kind;
    if (inactive !== undefined) {
      this._inactive = inactive;
      if (inactive > 0) this._days = inactive;
    }
    /* Jak w aplikacji: „tylko nieznane” może zejść do 0 dni, reszta od 7. */
    if (this._kind !== "unknown" && this._kind !== "mismatch" && this._inactive < 7) this._inactive = Math.max(7, this._days);
    this._scheduleSelectionChange();
  }

  _renderSlider(label, value, min, max, save) {
    const top = Math.max(max, value);
    return html`<label class="slider">
      <span>${label.replace("{n}", String(value))}</span>
      <input type="range" min=${min} max=${top} step="1" .value=${String(value)}
        @input=${(e) => { e.target.previousElementSibling.textContent = label.replace("{n}", e.target.value); }}
        @change=${(e) => save(Number(e.target.value))} />
    </label>`;
  }

  /* Plakietka jak w aplikacji; pełna nazwa i ostatnie słyszenie po najechaniu. */
  _renderChip(node) {
    const value = node.node_id >>> 0;
    const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5;
    const short = node.short_name || value.toString(16).padStart(8, "0").slice(-4);
    const title = `${this._nodeName(node)} · ${node.known ? "" : `${PL("unknown")} · `}${this._lastHeard(node)}`;
    return html`<span class="node-chip" title=${title} style=${`background:rgb(${r},${g},${b});color:${light ? "#000" : "#fff"}`}>${short}</span>`;
  }

  _renderPreview() {
    if (!this._hasCriteria()) {
      return html`<div class="note">${PL("Pick how long a node has been inactive or which kind of nodes to remove.")}</div>`;
    }
    if (this._previewLoading && !this._preview) {
      return html`<div class="note">${PL("Checking…")}</div>`;
    }
    const preview = this._preview;
    if (!preview) {
      return "";
    }
    const skippedNote = this._skippedNote(preview.skipped);
    if (preview.count === 0) {
      return html`<div class="note">${PL("No nodes match these choices.")}</div>
        ${skippedNote}`;
    }
    const shown = preview.nodes.slice(0, LIST_ROWS);
    const hidden = preview.count - shown.length;
    return html`
      <div class="queued">${PL("Queued for deletion")}: <b>${preview.count}</b></div>
      <div class="node-chips">
        ${shown.map((node) => this._renderChip(node))}
      </div>
      ${hidden > 0 ? html`<div class="note">${PL("and {n} more").replace("{n}", String(hidden))}</div>` : ""}
      ${skippedNote}
    `;
  }

  /* Węzły pasujące do warunków, ale chronione — wyjaśnia, czemu starych węzłów z listy nie ma w podglądzie. */
  _skippedNote(skipped) {
    const parts = [];
    if (skipped && skipped.favorite) {
      parts.push(`${PL("favorite")}: ${skipped.favorite}`);
    }
    if (skipped && skipped.ignored) {
      parts.push(`${PL("ignored")}: ${skipped.ignored}`);
    }
    if (skipped && skipped.tracked) {
      parts.push(`${PL("tracked in Home Assistant")}: ${skipped.tracked}`);
    }
    if (!parts.length) {
      return "";
    }
    return html`<div class="note">${PL("Skipped (protected, never removed)")}: ${parts.join(", ")}</div>`;
  }

  _renderProgress() {
    const job = this._job;
    if (!job || job.state !== "running") {
      return "";
    }
    return html`
      <div class="progress">
        <div>
          ${job.source === "auto" ? `${PL("Automatic cleaning")}: ` : ""}${PL("Removing")}: ${job.processed} / ${job.total}
          ${job.failed ? html` · <span class="bad">${PL("Failed: {n}").replace("{n}", String(job.failed))}</span>` : ""}
        </div>
        <progress max=${job.total || 1} value=${job.processed}></progress>
      </div>
    `;
  }

  _renderAuto() {
    const auto = this._auto;
    return html`
      <div class="section">
        <h4>${PL("Automatic cleaning")}</h4>
        <p class="note">${PL("Automatically remove nodes after a period of inactivity.")}</p>
        <mesh-toggle
          .label=${PL("Enable automatic cleaning")}
          .description=${PL("The first check happens after the chosen interval.")}
          .checked=${Boolean(auto.enabled)}
          @change=${(e) => this._saveAuto({ enabled: e.detail.checked })}
        ></mesh-toggle>
        ${auto.enabled
          ? html`
              ${this._renderSlider(
                this._tx("Usuwaj węzły nieaktywne dłużej niż {n} dni", "Remove nodes inactive for more than {n} days"),
                auto.inactivity_days, 1, 90, (days) => this._saveAuto({ inactivity_days: days }))}
              ${this._renderSlider(
                this._tx("Sprawdzaj co {n} dni", "Check every {n} days"),
                auto.interval_days, 1, 30, (days) => this._saveAuto({ interval_days: days }))}
            `
          : ""}
        ${auto.last_run
          ? html`<div class="note">
              ${PL("Last check")}: ${new Date(auto.last_run * 1000).toLocaleString()} · ${PL("Removed: {n}").replace("{n}", String(auto.last_removed || 0))}
            </div>`
          : ""}
      </div>
    `;
  }

  render() {
    const running = Boolean(this._job && this._job.state === "running");
    const count = this._preview ? this._preview.count : 0;
    return html`
      ${this._renderAuto()}

      <div class="section">
        <p class="note">
          ${PL("Warning: this removes nodes from the radio's node database and from the panel. Nodes tracked in Home Assistant are also removed from tracking (their entities disappear). Favorite and ignored nodes and your own gateway are skipped.")}
        </p>
        <mesh-toggle
          .label=${this._tx("Tylko węzły z niezgodnym kluczem", "Only nodes with a mismatched key")}
          .checked=${this._kind === "mismatch"}
          @change=${(e) => this._select({ kind: e.detail.checked ? "mismatch" : "all", inactive: e.detail.checked ? 0 : this._days })}
        ></mesh-toggle>
        ${this._kind === "mismatch"
          ? ""
          : html`
              ${this._kind === "unknown" && this._inactive === 0
                ? ""
                : this._renderSlider(
                    this._tx("Wyczyść węzły, które są starsze niż {n} dni", "Clean nodes last seen more than {n} days ago"),
                    this._days,
                    this._kind === "unknown" ? 0 : 7,
                    365,
                    (days) => this._select({ inactive: days })
                  )}
              <mesh-toggle
                .label=${this._tx("Wyczyść tylko nieznane węzły", "Clean only unknown nodes")}
                .checked=${this._kind === "unknown"}
                @change=${(e) => this._select({ kind: e.detail.checked ? "unknown" : "all", inactive: this._days })}
              ></mesh-toggle>
              ${this._kind === "unknown"
                ? html`<mesh-toggle
                    .label=${this._tx("Ignoruj datę: wszystkie nieznane węzły bez klucza", "Ignore date: all unknown nodes without a key")}
                    .checked=${this._inactive === 0}
                    @change=${(e) => this._select({ inactive: e.detail.checked ? 0 : this._days })}
                  ></mesh-toggle>`
                : ""}
              <mesh-toggle
                .label=${this._tx("Wyczyść tylko znane węzły", "Clean only known nodes")}
                .checked=${this._kind === "known"}
                @change=${(e) => this._select({ kind: e.detail.checked ? "known" : "all", inactive: this._days })}
              ></mesh-toggle>
            `}

        ${this._renderPreview()} ${this._renderProgress()}
        ${this._error ? html`<div class="error">${this._error}</div>` : ""}
        ${this._feedback ? html`<div class="feedback">${this._feedback}</div>` : ""}

        <div class="buttons">
          <button
            class="btn primary wide"
            ?disabled=${running || this._previewLoading || count === 0}
            @click=${() => { this._confirmOpen = true; }}
          >
            ${PL("Clean now")}
          </button>
        </div>
      </div>

      <mesh-confirm-dialog
        .open=${this._confirmOpen}
        .title=${PL("Clean Node Database")}
        .message=${PL("You are about to remove nodes from the database: {n}. This cannot be undone.").replace("{n}", String(count))}
        .confirmLabel=${PL("Clean now")}
        .danger=${true}
        @confirm=${() => this._startClean()}
        @cancel=${() => { this._confirmOpen = false; }}
      ></mesh-confirm-dialog>
    `;
  }

  static get styles() {
    return [
      settingsStyles,
      css`
      /* iPhone powiększa cały ekran po dotknięciu pola z literami mniejszymi niż 16px i sam nie wraca */
      @media (pointer: coarse) { input, textarea, select { font-size: 16px !important; } }
        :host { display: block; }

        .section {
          margin-bottom: 12px;
          padding: 14px;
          border: 1px solid var(--divider-color);
          border-radius: 18px;
        }

        h4 { margin: 0 0 6px; font-size: 15px; }

        .note {
          font-size: 12px;
          color: var(--secondary-text-color);
          line-height: 1.5;
          margin: 6px 0;
        }

        .queued { margin: 10px 0 4px; font-size: 14px; }

        .node-list {
          list-style: none;
          margin: 4px 0 8px;
          padding: 0;
          max-height: 220px;
          overflow: auto;
          border: 1px solid var(--divider-color);
          border-radius: 8px;
        }

        .node-list li {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          padding: 6px 10px;
          font-size: 13px;
          border-top: 1px solid var(--divider-color);
        }

        .node-list li:first-child { border-top: none; }
        .node-meta { color: var(--secondary-text-color); white-space: nowrap; }

        .progress { margin: 10px 0; font-size: 13px; }
        .progress progress { width: 100%; height: 8px; margin-top: 4px; }
        .bad { color: var(--error-color, #db4437); }

        .error {
          margin: 8px 0;
          padding: 8px 12px;
          border-radius: 8px;
          font-size: 13px;
          color: #f44336;
          background: rgba(244, 67, 54, 0.1);
          border: 1px solid rgba(244, 67, 54, 0.3);
        }

        .feedback {
          margin: 8px 0;
          padding: 8px 12px;
          border-radius: 8px;
          font-size: 13px;
          color: #4caf50;
          background: rgba(76, 175, 80, 0.1);
          border: 1px solid rgba(76, 175, 80, 0.3);
        }

        .buttons { display: flex; gap: 8px; margin-top: 10px; }
        .buttons .wide { flex: 1; justify-content: center; }
        .node-chips { display: flex; flex-wrap: wrap; gap: 8px; max-height: 40vh; overflow: auto; margin: 8px 0; }
        .node-chip { box-sizing: border-box; width: 4em; padding-inline: 1px; text-align: center; overflow: hidden; white-space: nowrap; padding-block: 4px; border-radius: 8px; font-size: 13px; font-weight: 600; }
        .slider { display: flex; flex-direction: column; gap: 6px; margin: 8px 0 12px; font-size: 14px; }
        .slider input { width: 100%; accent-color: var(--primary-color); }

        .btn {
          padding: 6px 14px;
          border: 1px solid var(--divider-color);
          border-radius: 6px;
          background: var(--card-background-color);
          color: var(--primary-text-color);
          font-family: inherit;
          font-size: 13px;
          cursor: pointer;
        }

        .btn.danger { color: var(--error-color, #db4437); border-color: var(--error-color, #db4437); }
        .btn[disabled] { opacity: 0.5; cursor: default; }
      `,
      controlStyles,
    ];
  }
}

if (!customElements.get("mesh-nodedb-cleanup")) {
  customElements.define("mesh-nodedb-cleanup", MeshNodeDbCleanup);
}

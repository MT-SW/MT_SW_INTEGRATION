/*
 * SPDX-FileCopyrightText: 2026 Daring Designs
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 */

import "./mtsw-config.js";
import {
  LitElement,
  html,
  css,
} from "./vendor/lit/lit-element.js";
import "./components.js";
import "./intervals.js";
import { PL } from "./pl-settings.js";
import {
  REGIONS,
  MODEM_PRESETS,
  APPROX_PRECISION_BITS,
  PRECISE_BITS,
  precisionLabel,
} from "./lora-options.js";
import {
  settingsStyles,
  formStyles,
  saveBarStyles,
} from "./styles.js";

/* ── Enum maps ── */

const SERIAL_BAUD_RATES = [
  { value: "BAUD_DEFAULT", label: PL("Default") },
  { value: "BAUD_110", label: PL("110") },
  { value: "BAUD_300", label: PL("300") },
  { value: "BAUD_600", label: PL("600") },
  { value: "BAUD_1200", label: PL("1200") },
  { value: "BAUD_2400", label: PL("2400") },
  { value: "BAUD_4800", label: PL("4800") },
  { value: "BAUD_9600", label: PL("9600") },
  { value: "BAUD_19200", label: PL("19200") },
  { value: "BAUD_38400", label: PL("38400") },
  { value: "BAUD_57600", label: PL("57600") },
  { value: "BAUD_115200", label: PL("115200") },
  { value: "BAUD_230400", label: PL("230400") },
  { value: "BAUD_460800", label: PL("460800") },
  { value: "BAUD_576000", label: PL("576000") },
  { value: "BAUD_921600", label: PL("921600") },
];

const SERIAL_MODES = [
  { value: "DEFAULT", label: PL("Default") },
  { value: "SIMPLE", label: PL("Simple") },
  { value: "PROTO", label: PL("Protobuf") },
  { value: "TEXTMSG", label: PL("Text Message") },
  { value: "NMEA", label: PL("NMEA") },
  { value: "CALTOPO", label: PL("CalTopo") },
  { value: "WS85", label: "WS85" },
  { value: "VE_DIRECT", label: "VE.Direct" },
  { value: "MS_CONFIG", label: "MS config" },
  { value: "LOG", label: "Log" },
  { value: "LOGTEXT", label: "Log text" },
  { value: "MODBUS", label: "Modbus" },
];

/* Zdarzenia wejścia z protobufu (CannedMessageConfig.InputEventChar). Wcześniej
   były tu wartości spoza tej listy („UP_DOWN_SELECT”, „ROTARY”) i radio
   odrzucało cały zapis sekcji gotowych wiadomości. */
const CANNED_MSG_INPUT_EVENTS = [
  { value: "NONE", label: PL("None") },
  { value: "UP", label: PL("Up") },
  { value: "DOWN", label: PL("Down") },
  { value: "LEFT", label: PL("Left") },
  { value: "RIGHT", label: PL("Right") },
  { value: "SELECT", label: PL("Select") },
  { value: "BACK", label: PL("Back") },
  { value: "CANCEL", label: PL("Cancel") },
];

/* Rodzaj wyzwalania czujnika (DetectionSensorConfig.TriggerType). */
const DETECTION_TRIGGER_TYPES = [
  { value: "LOGIC_LOW", label: PL("Low level") },
  { value: "LOGIC_HIGH", label: PL("High level") },
  { value: "FALLING_EDGE", label: PL("Falling edge") },
  { value: "RISING_EDGE", label: PL("Rising edge") },
  { value: "EITHER_EDGE_ACTIVE_LOW", label: PL("Either edge (active low)") },
  { value: "EITHER_EDGE_ACTIVE_HIGH", label: PL("Either edge (active high)") },
];

const CODEC2_RATES = [
  { value: "CODEC2_DEFAULT", label: PL("Default") },
  { value: "CODEC2_3200", label: PL("3200 bps") },
  { value: "CODEC2_2400", label: PL("2400 bps") },
  { value: "CODEC2_1600", label: PL("1600 bps") },
  { value: "CODEC2_1400", label: PL("1400 bps") },
  { value: "CODEC2_1300", label: PL("1300 bps") },
  { value: "CODEC2_1200", label: PL("1200 bps") },
  { value: "CODEC2_700B", label: PL("700B bps") },
  { value: "CODEC2_700", label: PL("700 bps") },
];

/* ── Base class for module config panels ── */

class ModuleConfigPanel extends LitElement {
  static get properties() {
    return {
      config: { type: Object },
      wsCommand: { type: Object },
    };
  }

  constructor() {
    super();
    this._draft = {};
    this._dirty = false;
    this._saving = false;
  }

  static get styles() {
    return [
      settingsStyles,
      formStyles,
      saveBarStyles,
      css`
        :host { display: block; }
        .info-banner {
          background: var(--secondary-background-color);
          border-left: 3px solid var(--info-color, #2196f3);
          padding: 10px 12px;
          border-radius: 4px;
          font-size: 12px;
          line-height: 1.5;
          margin-bottom: 12px;
          color: var(--primary-text-color);
        }
        .info-banner code {
          background: var(--code-editor-background-color, rgba(0,0,0,0.15));
          padding: 1px 5px;
          border-radius: 3px;
          font-size: 11px;
          font-family: var(--code-font-family, monospace);
        }
        .quick-presets {
          margin-top: 8px;
          display: flex;
          gap: 6px;
          flex-wrap: wrap;
        }
        .quick-preset {
          padding: 3px 10px;
          border-radius: 12px;
          border: 1px solid var(--divider-color);
          background: var(--card-background-color);
          color: var(--primary-text-color);
          font-size: 11px;
          font-weight: 600;
          cursor: pointer;
        }
        .quick-preset:hover {
          background: var(--primary-color);
          color: var(--text-primary-color);
          border-color: var(--primary-color);
        }
      `,
    ];
  }

  /** Subclasses override — the config section name for set_config */
  get _section() { return ""; }

  /** Path in module_config to read from */
  get _configPath() { return this._section; }

  updated(changedProps) {
    if (changedProps.has("config") && this.config && !this._dirty) {
      this._resetDraft();
    }
  }

  _resetDraft() {
    const src = this.config?.module_config?.[this._configPath] || {};
    this._draft = { ...src };
    this._dirty = false;
    this.requestUpdate();
  }

  _updateField(field, value) {
    this._draft = { ...this._draft, [field]: value };
    this._dirty = true;
    this.requestUpdate();
  }

  async _save() {
    this._saving = true;
    this.requestUpdate();

    const result = await this.wsCommand("meshtastic_ui/set_config", {
      section: this._section,
      values: this._draft,
    });

    this._saving = false;
    if (result?.success) {
      this._dirty = false;
      this.dispatchEvent(new CustomEvent("config-saved", { bubbles: true, composed: true }));
    }
    this.requestUpdate();
  }

  /** Helper: section title */
  _sectionTitle(text) {
    return html`<div style="font-size: 12px; font-weight: 600; text-transform: uppercase; color: var(--secondary-text-color); letter-spacing: 0.5px; margin-bottom: 12px;">${text}</div>`;
  }
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-mqtt>
   ══════════════════════════════════════════════════════════ */

/* Dokładność pozycji w raporcie mapy: liczba bitów współrzędnych, które
   węzeł zostawia (im mniej, tym większy kwadrat niepewności). Wartości jak
   w wyborze dokładności kanału w aplikacji. 0 = domyślna firmware (14 bitów). */
function mapReportPrecisions() {
  return [
    { value: "0", label: PL("Default") },
    ...APPROX_PRECISION_BITS.map((bits) => ({ value: String(bits), label: precisionLabel(bits) })),
    { value: String(PRECISE_BITS), label: precisionLabel(PRECISE_BITS) },
  ];
}

class MeshSettingsMqtt extends ModuleConfigPanel {
  get _section() { return "mqtt"; }

  /* Ustawienia raportu mapy siedzą w zagnieżdżonym obiekcie map_report_settings. */
  _updateMapReport(field, value) {
    this._updateField("map_report_settings", { ...(this._draft.map_report_settings || {}), [field]: value });
  }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("MQTT Configuration")}</h3>
          <p>${PL("Configure MQTT broker connection, encryption, and map reporting.")}</p>
        </div>
        <div class="settings-panel-body">
          <mesh-toggle
            .label=${PL("MQTT Enabled")}
            .description=${PL("Enable MQTT gateway")}
            .checked=${d.enabled === true}
            @change=${(e) => this._updateField("enabled", e.detail.checked)}
          ></mesh-toggle>

          ${d.enabled ? html`
            <div class="settings-section">
              ${this._sectionTitle(PL("Broker"))}
              <div class="form-grid">
                <mesh-text-input .label=${PL("Address")} .description=${PL("MQTT server address")}
                  .value=${d.address || ""} placeholder="mqtt.meshtastic.org"
                  @change=${(e) => this._updateField("address", e.detail.value)}></mesh-text-input>
                <mesh-number-input .label=${PL("Port")} .value=${d.port ?? 1883} .min=${1} .max=${65535}
                  @change=${(e) => this._updateField("port", e.detail.value)}></mesh-number-input>
                <mesh-text-input .label=${PL("Username")}
              .description=${PL("MQTT username")} .value=${d.username || ""}
                  @change=${(e) => this._updateField("username", e.detail.value)}></mesh-text-input>
                <mesh-text-input .label=${PL("Password")}
              .description=${PL("MQTT password")} type="password" .value=${d.password || ""}
                  @change=${(e) => this._updateField("password", e.detail.value)}></mesh-text-input>
                <mesh-text-input .label=${PL("Root Topic")} .description=${PL("MQTT root topic")}
                  .value=${d.root || ""} placeholder="msh"
                  @change=${(e) => this._updateField("root", e.detail.value)}></mesh-text-input>
              </div>
            </div>

            <div class="settings-section">
              ${this._sectionTitle(PL("Options"))}
              <mesh-toggle .label=${PL("Encryption Enabled")} .description=${PL("Send encrypted packets to MQTT. When off, the broker and anyone who can publish to it are trusted like channel members.")}
                .checked=${d.encryption_enabled === true}
                @change=${(e) => this._updateField("encryption_enabled", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("JSON Output Enabled")} .description=${PL("Send and receive plain JSON copies of packets over MQTT.")}
                .checked=${d.json_enabled === true}
                @change=${(e) => this._updateField("json_enabled", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("TLS Enabled")} .description=${PL("When this app relays MQTT it always connects to mqtt.meshtastic.org over TLS. This setting applies when the radio reaches the broker over its own Wi-Fi or Ethernet.")}
                .checked=${d.tls_enabled === true}
                @change=${(e) => this._updateField("tls_enabled", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("MQTT Client Proxy")} .description=${PL("Utilizes the network connection on your phone to connect to MQTT.")}
                .checked=${d.proxy_to_client_enabled === true}
                @change=${(e) => this._updateField("proxy_to_client_enabled", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("Map Reporting")} .description=${PL("Your node will periodically send an unencrypted map report packet to the configured MQTT server, this includes id, short and long name, approximate location, hardware model, role, firmware version, LoRa region, modem preset and primary channel name.")}
                .checked=${d.map_reporting_enabled === true}
                @change=${(e) => this._updateField("map_reporting_enabled", e.detail.checked)}></mesh-toggle>
            </div>

            ${d.map_reporting_enabled ? html`
              <div class="settings-section">
                ${this._sectionTitle(PL("Map Reporting"))}
                <div class="info-banner">
                  ${PL("Your node will periodically send an unencrypted map report packet to the configured MQTT server. It includes the node id, long and short name, approximate location, hardware model, role, firmware version, LoRa region, modem preset and primary channel name.")}
                </div>
                <div class="form-grid">
                  <mesh-interval-select kind="broadcast_medium" .minSecs=${0}
                    .label=${PL("Map Reporting Interval (secs)")}
                    .description=${PL("How often the node reports to the map (0 = firmware default, 3600 s)")}
                    .value=${d.map_report_settings?.publish_interval_secs ?? 0}
                    @change=${(e) => this._updateMapReport("publish_interval_secs", e.detail.value)}
                  ></mesh-interval-select>
                  <mesh-select
                    .label=${PL("Map Report Precision")}
                    .description=${PL("How precisely the location is reported to the map. Fewer bits means a larger uncertainty area.")}
                    .value=${String(d.map_report_settings?.position_precision ?? 0)}
                    .options=${mapReportPrecisions()}
                    @change=${(e) => this._updateMapReport("position_precision", Number(e.detail.value))}
                  ></mesh-select>
                </div>
                <mesh-toggle
                  .label=${PL("Location Reporting Consent")}
                  .description=${PL("I consent to sending this node's location unencrypted over MQTT (used for the live map, device tracking and related telemetry).")}
                  .checked=${d.map_report_settings?.should_report_location === true}
                  @change=${(e) => this._updateMapReport("should_report_location", e.detail.checked)}
                ></mesh-toggle>
              </div>
            ` : ""}
          ` : ""}
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-mqtt")) {
  customElements.define("mesh-settings-mqtt", MeshSettingsMqtt);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-serial>
   ══════════════════════════════════════════════════════════ */

class MeshSettingsSerial extends ModuleConfigPanel {
  get _section() { return "serial"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Serial Module")}</h3>
          <p>${PL("Configure the serial interface module for external device communication.")}</p>
        </div>
        <div class="settings-panel-body">
          <mesh-toggle .label=${PL("Serial Enabled")} .description=${PL("Enable serial module")}
            .checked=${d.enabled === true}
            @change=${(e) => this._updateField("enabled", e.detail.checked)}></mesh-toggle>

          ${d.enabled ? html`
            <div class="settings-section">
              <div class="form-grid">
                <mesh-select .label=${PL("Baud")}
              .description=${PL("Serial baud rate")} .value=${String(d.baud || "BAUD_DEFAULT")}
                  .options=${SERIAL_BAUD_RATES}
                  @change=${(e) => this._updateField("baud", e.detail.value)}></mesh-select>
                <mesh-select .label=${PL("Mode")} .description=${PL("Serial module operation mode")}
                  .value=${String(d.mode || "DEFAULT")}
                  .options=${SERIAL_MODES}
                  @change=${(e) => this._updateField("mode", e.detail.value)}></mesh-select>
                <mesh-number-input .label=${PL("Receive data (rxd) GPIO pin")}
              .description=${PL("RX pin number")} .value=${d.rxd ?? 0} .min=${0} .max=${48}
                  @change=${(e) => this._updateField("rxd", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("Transmit data (txd) GPIO pin")}
              .description=${PL("TX pin number")} .value=${d.txd ?? 0} .min=${0} .max=${48}
                  @change=${(e) => this._updateField("txd", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("Timeout")} .description=${PL("How long to wait before treating received serial data as a complete packet. 0 uses 250 ms.")}
                  .value=${d.timeout ?? 0} .min=${0}
                  @change=${(e) => this._updateField("timeout", e.detail.value)}></mesh-number-input>
              </div>
              <mesh-toggle .label=${PL("Echo")} .description=${PL("If set, any packets you send will be echoed back over the serial port.")}
                .checked=${d.echo === true}
                @change=${(e) => this._updateField("echo", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("Override Console Serial Port")}
                .description=${PL("Use the console serial port for the Serial module. Only works in output modes such as NMEA and CalTopo.")}
                .checked=${d.override_console_serial_port === true}
                @change=${(e) => this._updateField("override_console_serial_port", e.detail.checked)}></mesh-toggle>
            </div>
          ` : ""}
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-serial")) {
  customElements.define("mesh-settings-serial", MeshSettingsSerial);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-ext-notification>
   ══════════════════════════════════════════════════════════ */

class MeshSettingsExtNotification extends ModuleConfigPanel {
  get _section() { return "external_notification"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("External Notification")}</h3>
          <p>${PL("Configure buzzer, vibration motor, and LED notifications.")}</p>
        </div>
        <div class="settings-panel-body">
          <mesh-toggle .label=${PL("External Notification Enabled")} .description=${PL("Enable external notifications")}
            .checked=${d.enabled === true}
            @change=${(e) => this._updateField("enabled", e.detail.checked)}></mesh-toggle>

                      <div class="settings-section">
              ${this._sectionTitle(PL("Output"))}
              <div class="form-grid">
                <mesh-number-input .label=${PL("Output pin GPIO")} .description=${PL("GPIO pin driven on notification. Defaults to the board's EXT_NOTIFY_OUT pin.")}
                  .value=${d.output ?? 0} .min=${0} .max=${48}
                  @change=${(e) => this._updateField("output", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("Output pin vibra GPIO")} .description=${PL("Vibration motor output pin")}
                  .value=${d.output_vibra ?? 0} .min=${0} .max=${48}
                  @change=${(e) => this._updateField("output_vibra", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("Output pin buzzer GPIO")} .description=${PL("Buzzer output pin")}
                  .value=${d.output_buzzer ?? 0} .min=${0} .max=${48}
                  @change=${(e) => this._updateField("output_buzzer", e.detail.value)}></mesh-number-input>
                <mesh-interval-select kind="nag_timeout" .minSecs=${0} .label=${PL("Nag Timeout")} .description=${PL("How long the notification lasts.")}
                  .value=${d.nag_timeout ?? 0}
                  @change=${(e) => this._updateField("nag_timeout", e.detail.value)}></mesh-interval-select>
                <mesh-number-input .label=${PL("GPIO Output Duration")} .description=${PL("In GPIO mode, how long to keep the output on.")}
                  .value=${d.output_ms ?? 0} .min=${0}
                  @change=${(e) => this._updateField("output_ms", e.detail.value)}></mesh-number-input>
              </div>
            </div>

            <div class="settings-section">
              ${this._sectionTitle(PL("Triggers"))}
              <mesh-toggle .label=${PL("Alert when receiving a message")} .description=${PL("Alert on incoming message")}
                .checked=${d.alert_message === true}
                @change=${(e) => this._updateField("alert_message", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("Alert GPIO buzzer when receiving a message")} .description=${PL("Buzz on incoming message")}
                .checked=${d.alert_message_buzzer === true}
                @change=${(e) => this._updateField("alert_message_buzzer", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("Vibra Motor Alert")} .description=${PL("Alert GPIO vibra motor when receiving a message")}
                .checked=${d.alert_message_vibra === true}
                @change=${(e) => this._updateField("alert_message_vibra", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("Alert when receiving a bell")} .description=${PL("Alert on bell character")}
                .checked=${d.alert_bell === true}
                @change=${(e) => this._updateField("alert_bell", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("Alert GPIO buzzer when receiving a bell")}
              .description=${PL("Buzz on bell character")}
                .checked=${d.alert_bell_buzzer === true}
                @change=${(e) => this._updateField("alert_bell_buzzer", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("Alert GPIO vibra motor when receiving a bell")}
              .description=${PL("Vibrate on bell character")}
                .checked=${d.alert_bell_vibra === true}
                @change=${(e) => this._updateField("alert_bell_vibra", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("Use PWM Buzzer")} .description=${PL("Use a PWM output (like the RAK Buzzer) for tunes instead of an on/off output. This will ignore the output, output duration and active settings and use the device config buzzer GPIO option instead.")}
                .checked=${d.use_pwm === true}
                @change=${(e) => this._updateField("use_pwm", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("Active")} .description=${PL("If enabled, the 'output' Pin will be pulled active high, disabled means active low.")}
                .checked=${d.active === true}
                @change=${(e) => this._updateField("active", e.detail.checked)}></mesh-toggle>
            </div>
        </div>
          <mesh-toggle .label=${PL("Use I2S As Buzzer")} .description=${PL("Enables devices with native I2S audio output to use the RTTTL over speaker like a buzzer. T-Watch S3 and T-Deck for example have this capability.")}
              .checked=${d.use_i2s_as_buzzer === true}
              @change=${(e) => this._updateField("use_i2s_as_buzzer", e.detail.checked)}></mesh-toggle>
          <div class="settings-section">
            ${this._sectionTitle(PL("Ringtone"))}
            <mesh-text-input .label=${PL("Ringtone")} .description=${PL("Melody in RTTTL format, up to 230 characters")}
              .value=${d.ringtone || ""} .maxlength=${230}
              @change=${(e) => this._updateField("ringtone", e.detail.value)}></mesh-text-input>
            <button class="gen-btn" ?disabled=${this._dirty}
              @click=${() => this.wsCommand("meshtastic_ui/play_ringtone", {})}>${PL("Play on node")}</button>
          </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-ext-notification")) {
  customElements.define("mesh-settings-ext-notification", MeshSettingsExtNotification);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-store-forward>
   ══════════════════════════════════════════════════════════ */

class MeshSettingsStoreForward extends ModuleConfigPanel {
  get _section() { return "store_forward"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Store & Forward")}</h3>
          <p>${PL("Store messages and forward them to nodes that come online later.")}</p>
        </div>
        <div class="settings-panel-body">
          <mesh-toggle .label=${PL("Store and Forward Enabled")} .description=${PL("Enables the store and forward module.")}
            .checked=${d.enabled === true}
            @change=${(e) => this._updateField("enabled", e.detail.checked)}></mesh-toggle>

          ${d.enabled ? html`
            <div class="settings-section">
              <div class="form-grid">
                <mesh-number-input .label=${PL("Number of records")} .description=${PL("Maximum number of messages to store. 0 uses three quarters of free PSRAM.")}
                  .value=${d.records ?? 0} .min=${0}
                  @change=${(e) => this._updateField("records", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("History Return Max")}
                  .description=${PL("Maximum number of stored messages returned per request. 0 uses 25.")}
                  .value=${d.history_return_max ?? 0} .min=${0}
                  @change=${(e) => this._updateField("history_return_max", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("History Return Window")}
                  .description=${PL("How far back, in minutes, stored messages are returned. 0 uses 240.")}
                  .value=${d.history_return_window ?? 0} .min=${0}
                  @change=${(e) => this._updateField("history_return_window", e.detail.value)}></mesh-number-input>
              </div>
              <mesh-toggle .label=${PL("Send Heartbeat")} .description=${PL("Send a heartbeat to advertise the server's presence.")}
                .checked=${d.heartbeat === true}
                @change=${(e) => this._updateField("heartbeat", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("Server")} .description=${PL("Enable this device as a Store and Forward server. Requires an ESP32 device with PSRAM.")}
                .checked=${d.is_server === true}
                @change=${(e) => this._updateField("is_server", e.detail.checked)}></mesh-toggle>
            </div>
          ` : ""}
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-store-forward")) {
  customElements.define("mesh-settings-store-forward", MeshSettingsStoreForward);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-range-test>
   ══════════════════════════════════════════════════════════ */

class MeshSettingsRangeTest extends ModuleConfigPanel {
  get _section() { return "range_test"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Range Test")}</h3>
          <p>${PL("Send periodic test messages to measure range and link quality.")}</p>
        </div>
        <div class="settings-panel-body">
          <mesh-toggle .label=${PL("Range Test Enabled")} .description=${PL("Enable range test module")}
            .checked=${d.enabled === true}
            @change=${(e) => this._updateField("enabled", e.detail.checked)}></mesh-toggle>

          ${d.enabled ? html`
            <div class="settings-section">
              <div class="form-grid">
                <mesh-interval-select kind="range_test_sender" .minSecs=${0} .label=${PL("Sender Interval")}
                  .description=${PL("This device will send out range test messages on the selected interval. 0 disables sending.")}
                  .value=${d.sender ?? 0}
                  @change=${(e) => this._updateField("sender", e.detail.value)}></mesh-interval-select>
              </div>
              <mesh-toggle .label=${PL("Save")} .description=${PL("Saves a CSV with the range test message details, currently only available on ESP32 devices with a web server.")}
                .checked=${d.save === true}
                @change=${(e) => this._updateField("save", e.detail.checked)}></mesh-toggle>
            </div>
          ` : ""}
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-range-test")) {
  customElements.define("mesh-settings-range-test", MeshSettingsRangeTest);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-telemetry>
   ══════════════════════════════════════════════════════════ */

class MeshSettingsTelemetry extends ModuleConfigPanel {
  static get properties() {
    return { ...super.properties, hass: { attribute: false } };
  }

  get _section() { return "telemetry"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Telemetry")}</h3>
          <p>${PL("Configure device metrics, environment, air quality, and power telemetry intervals.")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="settings-section">
            ${this._sectionTitle(PL("Device Metrics"))}
            <mesh-toggle .label=${PL("Broadcast Device Metrics")} .description=${PL("Enable broadcasting device metrics to the mesh network. When disabled, metrics are only sent to connected clients.")}
              .checked=${d.device_telemetry_enabled === true}
              @change=${(e) => this._updateField("device_telemetry_enabled", e.detail.checked)}></mesh-toggle>
            <div class="form-grid">
              <mesh-interval-select kind="broadcast_short" .minSecs=${7200} .label=${PL("Device Metrics Interval")}
                .description=${PL("How often device metrics are sent over the mesh.")}
                .value=${d.device_update_interval ?? 0}
                @change=${(e) => this._updateField("device_update_interval", e.detail.value)}></mesh-interval-select>
            </div>
          </div>

          <div class="settings-section">
            ${this._sectionTitle(PL("Environment"))}
            <mesh-toggle .label=${PL("Environment Metrics Enabled")}
              .description=${PL("Collect environment measurements")}
              .checked=${d.environment_measurement_enabled === true}
              @change=${(e) => this._updateField("environment_measurement_enabled", e.detail.checked)}></mesh-toggle>
                          <div class="form-grid" style="margin-top: 8px;">
                <mesh-interval-select kind="broadcast_short" .minSecs=${21600} .label=${PL("Environment Metrics Interval")}
              .description=${PL("How often environment metrics are sent over the mesh.")}
                  .value=${d.environment_update_interval ?? 0}
                  @change=${(e) => this._updateField("environment_update_interval", e.detail.value)}></mesh-interval-select>
                <mesh-toggle .label=${PL("Display Fahrenheit")}
              .description=${PL("Display environment in Fahrenheit")}
              .checked=${d.environment_display_fahrenheit === true}
              @change=${(e) => this._updateField("environment_display_fahrenheit", e.detail.checked)}></mesh-toggle>
                <mesh-toggle .label=${PL("Show environment on device screen")}
              .description=${PL("Display environment measurements on device")}
              .checked=${d.environment_screen_enabled === true}
              @change=${(e) => this._updateField("environment_screen_enabled", e.detail.checked)}></mesh-toggle>
              </div>
          </div>

          <div class="settings-section">
            ${this._sectionTitle(PL("Air Quality"))}
            <mesh-toggle .label=${PL("Air Quality Metrics Enabled")}
              .description=${PL("Collect air quality metrics")}
              .checked=${d.air_quality_enabled === true}
              @change=${(e) => this._updateField("air_quality_enabled", e.detail.checked)}></mesh-toggle>
                          <div class="form-grid" style="margin-top: 8px;">
                <mesh-interval-select kind="broadcast_short" .minSecs=${21600} .label=${PL("Air Quality Metrics Interval")}
              .description=${PL("How often air quality metrics are sent over the mesh.")}
                  .value=${d.air_quality_interval ?? 0}
                  @change=${(e) => this._updateField("air_quality_interval", e.detail.value)}></mesh-interval-select>
                <mesh-toggle .label=${PL("Show air quality on device screen")}
              .description=${PL("Display air quality measurements on device")}
              .checked=${d.air_quality_screen_enabled === true}
              @change=${(e) => this._updateField("air_quality_screen_enabled", e.detail.checked)}></mesh-toggle>
              </div>
          </div>

          <div class="settings-section">
            ${this._sectionTitle(PL("Power Metrics"))}
            <mesh-toggle .label=${PL("Power Measurement Enabled")}
              .description=${PL("Collect power metrics")}
              .checked=${d.power_measurement_enabled === true}
              @change=${(e) => this._updateField("power_measurement_enabled", e.detail.checked)}></mesh-toggle>
                          <div class="form-grid" style="margin-top: 8px;">
                <mesh-interval-select kind="broadcast_short" .minSecs=${21600} .label=${PL("Power Metrics Interval")}
              .description=${PL("How often power metrics are sent over the mesh.")}
                  .value=${d.power_update_interval ?? 0}
                  @change=${(e) => this._updateField("power_update_interval", e.detail.value)}></mesh-interval-select>
                <mesh-toggle .label=${PL("Power Screen")}
              .description=${PL("Display power metrics on device")}
              .checked=${d.power_screen_enabled === true}
              @change=${(e) => this._updateField("power_screen_enabled", e.detail.checked)}></mesh-toggle>
              </div>
          </div>

          <mesh-mtsw-config kind="local_stats" .hass=${this.hass} .wsCommand=${this.wsCommand}></mesh-mtsw-config>
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-telemetry")) {
  customElements.define("mesh-settings-telemetry", MeshSettingsTelemetry);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-canned-message>
   ══════════════════════════════════════════════════════════ */

class MeshSettingsCannedMessage extends ModuleConfigPanel {
  get _section() { return "canned_message"; }

  static get styles() {
    return [
      settingsStyles,
      formStyles,
      saveBarStyles,
      css`
        :host { display: block; }
        textarea {
          width: 100%;
          min-height: 120px;
          padding: 10px 12px;
          border: 1px solid var(--divider-color);
          border-radius: 8px;
          background: var(--primary-background-color);
          color: var(--primary-text-color);
          font-size: 14px;
          font-family: monospace;
          outline: none;
          resize: vertical;
          box-sizing: border-box;
        }
        textarea:focus { border-color: var(--primary-color); }
      `,
    ];
  }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Canned Messages")}</h3>
          <p>${PL("Pre-defined messages that can be sent quickly using hardware input.")}</p>
        </div>
        <div class="settings-panel-body">
          <mesh-toggle .label=${PL("Canned message enabled")} .description=${PL("Enable Canned Message module")}
            .checked=${d.enabled === true}
            @change=${(e) => this._updateField("enabled", e.detail.checked)}></mesh-toggle>

          ${d.enabled ? html`
            <div class="settings-section">
              ${this._sectionTitle(PL("Messages"))}
              <div style="margin-bottom: 4px; font-size: 12px; color: var(--secondary-text-color);">
                One message per line. Use | to separate messages. Available on device input.
              </div>
              <textarea
                .value=${d.messages || ""}
                @input=${(e) => this._updateField("messages", e.target.value)}
                placeholder="Hello|On my way|Be right there"
              ></textarea>
            </div>

            <div class="settings-section">
              ${this._sectionTitle(PL("Input Source"))}
              <div class="form-grid">
                <mesh-select .label=${PL("Clockwise Rotary Event")}
              .description=${PL("Input event for clockwise rotation")}
                  .value=${String(d.inputbroker_event_cw || "NONE")}
                  .options=${CANNED_MSG_INPUT_EVENTS}
                  @change=${(e) => this._updateField("inputbroker_event_cw", e.detail.value)}></mesh-select>
                <mesh-number-input .label=${PL("Pin A")} .description=${PL("GPIO pin for rotary encoder A port.")}
                  .value=${d.inputbroker_pin_a ?? 0} .min=${0} .max=${48}
                  @change=${(e) => this._updateField("inputbroker_pin_a", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("Pin B")} .description=${PL("GPIO pin for rotary encoder B port.")}
                  .value=${d.inputbroker_pin_b ?? 0} .min=${0} .max=${48}
                  @change=${(e) => this._updateField("inputbroker_pin_b", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("Press Pin")} .description=${PL("GPIO pin for the encoder press button.")}
                  .value=${d.inputbroker_pin_press ?? 0} .min=${0} .max=${48}
                  @change=${(e) => this._updateField("inputbroker_pin_press", e.detail.value)}></mesh-number-input>
              </div>
              <mesh-toggle .label=${PL("Rotary Encoder")}
              .description=${PL("Enable rotary encoder")}
                .checked=${d.rotary1_enabled === true}
                @change=${(e) => this._updateField("rotary1_enabled", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("Up/Down/Select Input")}
              .description=${PL("Enable up/down/select input")}
                .checked=${d.updown1_enabled === true}
                @change=${(e) => this._updateField("updown1_enabled", e.detail.checked)}></mesh-toggle>
            </div>

            <div class="settings-section">
              <div class="form-grid">
                <mesh-number-input .label=${PL("Send Bell")} .description=${PL("Send bell character with messages")}
                  .value=${d.send_bell ?? 0} .min=${0} .max=${7}
                  @change=${(e) => this._updateField("send_bell", e.detail.value)}></mesh-number-input>
              </div>
              <mesh-toggle .label=${PL("Allow input source")} .description=${PL("Allow message input from hardware")}
                .checked=${d.allow_input_source === true}
                @change=${(e) => this._updateField("allow_input_source", e.detail.checked)}></mesh-toggle>
            </div>
          ` : ""}
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-canned-message")) {
  customElements.define("mesh-settings-canned-message", MeshSettingsCannedMessage);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-audio>
   ══════════════════════════════════════════════════════════ */

class MeshSettingsAudio extends ModuleConfigPanel {
  get _section() { return "audio"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Audio / Codec2")}</h3>
          <p>${PL("Configure audio codec settings for voice communication over mesh.")}</p>
        </div>
        <div class="settings-panel-body">
          <mesh-toggle .label=${PL("Codec2 Enabled")} .description=${PL("Enable Codec2 audio encoding/decoding for voice communication over the mesh.")}
            .checked=${d.codec2_enabled === true}
            @change=${(e) => this._updateField("codec2_enabled", e.detail.checked)}></mesh-toggle>

          ${d.codec2_enabled ? html`
            <div class="settings-section">
              <div class="form-grid">
                <mesh-select .label=${PL("Bitrate")} .description=${PL("The Codec2 bitrate to use. The sample rate is always 8 kHz. Lower bitrates use less bandwidth but reduce audio quality.")}
                  .value=${String(d.bitrate || "CODEC2_DEFAULT")}
                  .options=${CODEC2_RATES}
                  @change=${(e) => this._updateField("bitrate", e.detail.value)}></mesh-select>
                <mesh-number-input .label=${PL("PTT Pin")} .description=${PL("Push-to-talk GPIO pin number. 0 uses GPIO 39.")}
                  .value=${d.ptt_pin ?? 0} .min=${0} .max=${48}
                  @change=${(e) => this._updateField("ptt_pin", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("I2S Word Select Pin")}
                  .value=${d.i2s_ws ?? 0} .min=${0} .max=${48}
                  @change=${(e) => this._updateField("i2s_ws", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("I2S Data In Pin")}
                  .value=${d.i2s_sd ?? 0} .min=${0} .max=${48}
                  @change=${(e) => this._updateField("i2s_sd", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("I2S Data Out Pin")}
                  .value=${d.i2s_din ?? 0} .min=${0} .max=${48}
                  @change=${(e) => this._updateField("i2s_din", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("I2S Clock Pin")}
                  .value=${d.i2s_sck ?? 0} .min=${0} .max=${48}
                  @change=${(e) => this._updateField("i2s_sck", e.detail.value)}></mesh-number-input>
              </div>
            </div>
          ` : ""}
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-audio")) {
  customElements.define("mesh-settings-audio", MeshSettingsAudio);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-neighbor-info>
   ══════════════════════════════════════════════════════════ */

class MeshSettingsNeighborInfo extends ModuleConfigPanel {
  get _section() { return "neighbor_info"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Neighbor Info")}</h3>
          <p>${PL("Broadcast information about direct neighbors for mesh topology mapping.")}</p>
        </div>
        <div class="settings-panel-body">
          <mesh-toggle .label=${PL("Neighbor Info Enabled")} .description=${PL("Enable neighbor info broadcasting. Periodically sends information about directly-heard neighbors to help visualize mesh topology.")}
            .checked=${d.enabled === true}
            @change=${(e) => this._updateField("enabled", e.detail.checked)}></mesh-toggle>
          <mesh-toggle .label=${PL("Transmit over LoRa")} .description=${PL("Whether to transmit neighbor info over LoRa in addition to MQTT and the connected app. Not available on channels with default key and name.")}
              .checked=${d.transmit_over_lora === true}
              @change=${(e) => this._updateField("transmit_over_lora", e.detail.checked)}></mesh-toggle>

                      <div class="settings-section">
              <div class="form-grid">
                <mesh-interval-select kind="neighbor_info" .minSecs=${21600} .label=${PL("Update Interval")}
                  .description=${PL("How often to broadcast neighbor info. Minimum 4 hours.")}
                  .value=${d.update_interval ?? 0}
                  @change=${(e) => this._updateField("update_interval", e.detail.value)}></mesh-interval-select>
              </div>
            </div>
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-neighbor-info")) {
  customElements.define("mesh-settings-neighbor-info", MeshSettingsNeighborInfo);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-ambient-lighting>
   ══════════════════════════════════════════════════════════ */

class MeshSettingsAmbientLighting extends ModuleConfigPanel {
  get _section() { return "ambient_lighting"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Ambient Lighting")}</h3>
          <p>${PL("Configure onboard LED color and brightness.")}</p>
        </div>
        <div class="settings-panel-body">
          <mesh-toggle .label=${PL("LED State")} .description=${PL("The state of the LED (on/off)")}
            .checked=${d.led_state === true}
            @change=${(e) => this._updateField("led_state", e.detail.checked)}></mesh-toggle>

          ${d.led_state ? html`
            <div class="settings-section">
              <div class="form-grid">
                <mesh-number-input .label=${PL("Red")} .description=${PL("The red level of the ambient lighting LED.")}
                  .value=${d.red ?? 0} .min=${0} .max=${255}
                  @change=${(e) => this._updateField("red", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("Green")} .description=${PL("The green level of the ambient lighting LED.")}
                  .value=${d.green ?? 0} .min=${0} .max=${255}
                  @change=${(e) => this._updateField("green", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("Blue")} .description=${PL("The blue level of the ambient lighting LED.")}
                  .value=${d.blue ?? 0} .min=${0} .max=${255}
                  @change=${(e) => this._updateField("blue", e.detail.value)}></mesh-number-input>
                <mesh-number-input .label=${PL("Current")} .description=${PL("Drive current for the LED output.")}
                  .value=${d.current ?? 0} .min=${0} .max=${31}
                  @change=${(e) => this._updateField("current", e.detail.value)}></mesh-number-input>
              </div>
            </div>
          ` : ""}
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-ambient-lighting")) {
  customElements.define("mesh-settings-ambient-lighting", MeshSettingsAmbientLighting);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-detection-sensor>
   ══════════════════════════════════════════════════════════ */

class MeshSettingsDetectionSensor extends ModuleConfigPanel {
  get _section() { return "detection_sensor"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Detection Sensor")}</h3>
          <p>${PL("Configure a GPIO-based detection sensor that sends alerts on the mesh.")}</p>
        </div>
        <div class="settings-panel-body">
          <mesh-toggle .label=${PL("Detection Sensor Enabled")} .description=${PL("Enables the detection sensor module, it needs to be enabled on both the node with the sensor, and any nodes that you want to receive detection sensor text messages or view the detection sensor log and chart.")}
            .checked=${d.enabled === true}
            @change=${(e) => this._updateField("enabled", e.detail.checked)}></mesh-toggle>

          ${d.enabled ? html`
            <div class="settings-section">
              <div class="form-grid">
                <mesh-number-input .label=${PL("GPIO Pin to monitor")} .description=${PL("GPIO pin watched for state changes. 0 disables the module.")}
                  .value=${d.monitor_pin ?? 0} .min=${0} .max=${48}
                  @change=${(e) => this._updateField("monitor_pin", e.detail.value)}></mesh-number-input>
                <mesh-interval-select kind="detection_minimum" .minSecs=${0} .label=${PL("Minimum time between detection broadcasts")}
                  .description=${PL("Minimum time between detection broadcasts.")}
                  .value=${d.minimum_broadcast_secs ?? 0}
                  @change=${(e) => this._updateField("minimum_broadcast_secs", e.detail.value)}></mesh-interval-select>
                <mesh-interval-select kind="detection_state" .minSecs=${0} .label=${PL("State Broadcast Interval")}
                  .description=${PL("How often to send the detection sensor state to the mesh, whether or not anything was detected. 0 sends only on detection.")}
                  .value=${d.state_broadcast_secs ?? 0}
                  @change=${(e) => this._updateField("state_broadcast_secs", e.detail.value)}></mesh-interval-select>
                <mesh-text-input .label=${PL("Name")}
                  .description=${PL("Sensor name for mesh messages")}
                  .value=${d.name || ""}
                  @change=${(e) => this._updateField("name", String(e.detail.value || "").slice(0, 20))}></mesh-text-input>
                <mesh-select .label=${PL("Trigger Type")}
                  .description=${PL("Type of trigger event")}
                  .value=${String(d.detection_trigger_type || "LOGIC_LOW")}
                  .options=${DETECTION_TRIGGER_TYPES}
                  @change=${(e) => this._updateField("detection_trigger_type", e.detail.value)}></mesh-select>
              </div>
              <mesh-toggle .label=${PL("Send Bell")} .description=${PL("Send ASCII bell with alert message. Useful for triggering external notification on bell.")}
                .checked=${d.send_bell === true}
                @change=${(e) => this._updateField("send_bell", e.detail.checked)}></mesh-toggle>
              <mesh-toggle .label=${PL("Use Internal Pull-up")} .description=${PL("Enable the internal pull-up resistor on the monitor pin.")}
                .checked=${d.use_pullup === true}
                @change=${(e) => this._updateField("use_pullup", e.detail.checked)}></mesh-toggle>
            </div>
          ` : ""}
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-detection-sensor")) {
  customElements.define("mesh-settings-detection-sensor", MeshSettingsDetectionSensor);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-paxcounter>
   ══════════════════════════════════════════════════════════ */

class MeshSettingsPaxcounter extends ModuleConfigPanel {
  get _section() { return "paxcounter"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Paxcounter")}</h3>
          <p>${PL("Count nearby WiFi and BLE devices and broadcast counts on the mesh.")}</p>
        </div>
        <div class="settings-panel-body">
          <mesh-toggle .label=${PL("PAX Counter Enabled")} .description=${PL("When enabled, the PAX Counter module counts nearby WiFi and Bluetooth devices. Both WiFi and Bluetooth must be disabled for PAX counter to work.")}
            .checked=${d.enabled === true}
            @change=${(e) => this._updateField("enabled", e.detail.checked)}></mesh-toggle>

          ${d.enabled ? html`
            <div class="settings-section">
              <div class="form-grid">
                <mesh-interval-select kind="pax_counter" .minSecs=${0} .label=${PL("Update Interval")}
                  .description=${PL("How often to send the device counts to the mesh.")}
                  .value=${d.paxcounter_update_interval ?? 0}
                  @change=${(e) => this._updateField("paxcounter_update_interval", e.detail.value)}></mesh-interval-select>
              </div>
              <mesh-toggle .label=${PL("WiFi Threshold")}
                .description=${PL("RSSI threshold for counting WiFi devices.")}
                .checked=${d.wifi_threshold !== 0}
                @change=${(e) => this._updateField("wifi_threshold", e.detail.checked ? -80 : 0)}></mesh-toggle>
              <mesh-toggle .label=${PL("BLE Threshold")}
                .description=${PL("RSSI threshold for counting BLE devices.")}
                .checked=${d.ble_threshold !== 0}
                @change=${(e) => this._updateField("ble_threshold", e.detail.checked ? -80 : 0)}></mesh-toggle>
            </div>
          ` : ""}
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-paxcounter")) {
  customElements.define("mesh-settings-paxcounter", MeshSettingsPaxcounter);
}

/* ══════════════════════════════════════════════════════════
   Zarządzanie ruchem, Meshbeacon i Wiadomość statusu — moduły z nowszego
   firmware Meshtastic. Starsze radia ich nie zgłaszają, więc panel pokazuje
   je tylko wtedy, gdy radio je zwróci.
   ══════════════════════════════════════════════════════════ */

/* Region "brak" na początku: pusty region znaczy, że nic nie oferujemy. Reszta to pełna lista z LoRa. */
const MESH_BEACON_REGIONS = REGIONS.map((region) => (region.value === "UNSET" ? { value: "UNSET", label: PL("None") } : region));
const MAX_BEACON_TARGETS = 8;
const FLAG_LISTEN_ENABLED = 1;
const FLAG_BROADCAST_ENABLED = 2;

class MeshSettingsTrafficManagement extends ModuleConfigPanel {
  get _section() { return "traffic_management"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Traffic Management")}</h3>
          <p>${PL("Limits mesh traffic: minimum interval between positions, direct NodeInfo replies, rate limiting and dropping of unknown packets.")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="settings-section">
            <div class="form-grid">
              <mesh-number-input
                .label=${PL("Minimum Position Interval")}
              .description=${PL("Positions from the same node arriving sooner than this are dropped.")}
                .value=${d.position_min_interval_secs ?? 0}
                .min=${0}
                @change=${(e) => this._updateField("position_min_interval_secs", e.detail.value)}
              ></mesh-number-input>
              <mesh-number-input
                .label=${PL("Direct NodeInfo Max Hops")}
              .description=${PL("Answer NodeInfo requests from cache for requestors within this many hops. Capped at 3 on routers; other roles answer direct neighbors only.")}
                .value=${d.nodeinfo_direct_response_max_hops ?? 0}
                .min=${0}
                @change=${(e) => this._updateField("nodeinfo_direct_response_max_hops", e.detail.value)}
              ></mesh-number-input>
              <mesh-number-input
                .label=${PL("Rate Limit Window")}
              .description=${PL("The time window packets are counted over.")}
                .value=${d.rate_limit_window_secs ?? 0}
                .min=${0}
                @change=${(e) => this._updateField("rate_limit_window_secs", e.detail.value)}
              ></mesh-number-input>
              <mesh-number-input
                .label=${PL("Rate Limit Max Packets")}
              .description=${PL("The most packets one node may send per window.")}
                .value=${d.rate_limit_max_packets ?? 0}
                .min=${0}
                @change=${(e) => this._updateField("rate_limit_max_packets", e.detail.value)}
              ></mesh-number-input>
              <mesh-number-input
                .label=${PL("Unknown Packet Threshold")}
              .description=${PL("Undecryptable packets one node may send in 5 minutes before it is dropped.")}
                .value=${d.unknown_packet_threshold ?? 0}
                .min=${0}
                @change=${(e) => this._updateField("unknown_packet_threshold", e.detail.value)}
              ></mesh-number-input>
            </div>
          </div>
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-traffic-management")) {
  customElements.define("mesh-settings-traffic-management", MeshSettingsTrafficManagement);
}

class MeshSettingsMeshBeacon extends ModuleConfigPanel {
  get _section() { return "mesh_beacon"; }

  constructor() {
    super();
    this._showKey = false;
  }

  /* flags to maska bitów (nasłuch, nadawanie, tryb zgodności) — zmieniamy tylko własny bit. */
  _flag(mask) {
    return (Number(this._draft.flags) & mask) !== 0;
  }

  _setFlag(mask, on) {
    const flags = Number(this._draft.flags) || 0;
    this._updateField("flags", on ? (flags | mask) : (flags & ~mask));
  }

  /* Oferowany kanał (nazwa i klucz) siedzi w zagnieżdżonym obiekcie broadcast_offer_channel. */
  _updateOffer(field, value) {
    this._updateField("broadcast_offer_channel", { ...(this._draft.broadcast_offer_channel || {}), [field]: value });
  }

  _targets() {
    return this._draft.broadcast_targets || [];
  }

  _updateTarget(index, field, value) {
    this._updateField(
      "broadcast_targets",
      this._targets().map((target, i) => (i === index ? { ...target, [field]: value } : target))
    );
  }

  _addTarget() {
    if (this._targets().length >= MAX_BEACON_TARGETS) {
      return;
    }
    this._updateField("broadcast_targets", [
      ...this._targets(),
      { preset: "LONG_FAST", region: this._draft.broadcast_offer_region || "UNSET", channel_index: 0 },
    ]);
  }

  _removeTarget(index) {
    this._updateField("broadcast_targets", this._targets().filter((_, i) => i !== index));
  }

  _renderTarget(target, index) {
    return html`
      <div class="beacon-target">
        <div class="beacon-target-head">
          <span>${PL("Target {n}").replace("{n}", String(index + 1))}</span>
          <button class="gen-btn" @click=${() => this._removeTarget(index)}>${PL("Remove target")}</button>
        </div>
        <div class="form-grid">
          <mesh-select
            .label=${PL("Modem Preset")}
            .value=${String(target.preset || "LONG_FAST")}
            .options=${MODEM_PRESETS}
            @change=${(e) => this._updateTarget(index, "preset", e.detail.value)}
          ></mesh-select>
          <mesh-select
            .label=${PL("Region")}
            .value=${String(target.region || "UNSET")}
            .options=${MESH_BEACON_REGIONS}
            @change=${(e) => this._updateTarget(index, "region", e.detail.value)}
          ></mesh-select>
          <mesh-number-input
            .label=${PL("Channel index")}
            .value=${target.channel_index ?? 0}
            .min=${0}
            .max=${7}
            @change=${(e) => this._updateTarget(index, "channel_index", e.detail.value)}
          ></mesh-number-input>
        </div>
      </div>
    `;
  }

  render() {
    const d = this._draft;
    const offer = d.broadcast_offer_channel || {};
    const targets = this._targets();
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Mesh Beacon")}</h3>
          <p>${PL("Periodically announces this mesh to nearby nodes.")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="settings-section">
            <mesh-toggle
              .label=${PL("Broadcast a beacon")}
              .description=${PL("Periodically announces this mesh to nearby nodes.")}
              .checked=${this._flag(FLAG_BROADCAST_ENABLED)}
              @change=${(e) => this._setFlag(FLAG_BROADCAST_ENABLED, e.detail.checked)}
            ></mesh-toggle>
            <mesh-toggle
              .label=${PL("Listen for beacons")}
              .description=${PL("Capture invitations advertised by nearby meshes")}
              .checked=${this._flag(FLAG_LISTEN_ENABLED)}
              @change=${(e) => this._setFlag(FLAG_LISTEN_ENABLED, e.detail.checked)}
            ></mesh-toggle>
          </div>

          <div class="settings-section">
            <div class="form-grid">
              <mesh-text-input
                .label=${PL("Message")}
              .description=${PL("Message for beacon broadcasts, up to 60 bytes.")}
                .value=${d.broadcast_message || ""}
                .maxlength=${64}
                @change=${(e) => this._updateField("broadcast_message", e.detail.value)}
              ></mesh-text-input>
              <mesh-interval-select kind="mesh_beacon" .minSecs=${3600}
                .label=${PL("Interval")}
              .description=${PL("How often a beacon is broadcast. Minimum 1 hour.")}
                .value=${d.broadcast_interval_secs ?? 0}
                @change=${(e) => this._updateField("broadcast_interval_secs", e.detail.value)}
              ></mesh-interval-select>
              <mesh-select
                .label=${PL("Offered Region")}
                .value=${String(d.broadcast_offer_region || "UNSET")}
                .options=${MESH_BEACON_REGIONS}
                @change=${(e) => this._updateField("broadcast_offer_region", e.detail.value)}
              ></mesh-select>
              <mesh-select
                .label=${PL("Offered Preset")}
                .value=${String(d.broadcast_offer_preset || "LONG_FAST")}
                .options=${MODEM_PRESETS}
                @change=${(e) => this._updateField("broadcast_offer_preset", e.detail.value)}
              ></mesh-select>
            </div>
          </div>

          <div class="settings-section">
            <div class="section-title">${PL("Offered channel")}</div>
            <div class="form-grid">
              <mesh-text-input
                .label=${PL("Offered channel name")}
                .value=${offer.name || ""}
                .maxlength=${11}
                @change=${(e) => this._updateOffer("name", e.detail.value)}
              ></mesh-text-input>
              <div class="key-row">
                <mesh-text-input
                  type=${this._showKey ? "text" : "password"}
                  .label=${PL("Offered channel key (base64)")}
                  .value=${offer.psk || ""}
                  placeholder=${PL("Base64 encoded key")}
                  @change=${(e) => this._updateOffer("psk", e.detail.value)}
                ></mesh-text-input>
                <button class="gen-btn" @click=${() => { this._showKey = !this._showKey; this.requestUpdate(); }}>
                  ${this._showKey ? PL("Hide") : PL("Show")}
                </button>
              </div>
            </div>
          </div>

          <div class="settings-section">
            <div class="section-title">${PL("Broadcast targets")}</div>
            ${targets.map((target, index) => this._renderTarget(target, index))}
            <button
              class="gen-btn"
              ?disabled=${targets.length >= MAX_BEACON_TARGETS}
              @click=${() => this._addTarget()}
            >
              ${PL("Add target")}
            </button>
          </div>
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }

  static get styles() {
    return [
      ...(Array.isArray(super.styles) ? super.styles : [super.styles]),
      css`
        .section-title {
          font-size: 16px;
          font-weight: 600;
          color: var(--primary-color);
          margin-bottom: 12px;
        }
        .key-row { display: flex; gap: 8px; align-items: flex-end; }
        .key-row mesh-text-input { flex: 1; }
        .beacon-target {
          padding: 12px;
          margin-bottom: 10px;
          border: 1px solid var(--divider-color);
          border-radius: 10px;
        }
        .beacon-target-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 13px;
          font-weight: 600;
          margin-bottom: 8px;
        }
        .gen-btn {
          padding: 8px 14px;
          border: 1px solid var(--divider-color);
          border-radius: 8px;
          background: var(--secondary-background-color);
          color: var(--primary-text-color);
          cursor: pointer;
          font-size: 13px;
          white-space: nowrap;
        }
        .gen-btn:hover { border-color: var(--primary-color); }
        .gen-btn[disabled] { opacity: 0.5; cursor: default; }
      `,
    ];
  }
}
if (!customElements.get("mesh-settings-mesh-beacon")) {
  customElements.define("mesh-settings-mesh-beacon", MeshSettingsMeshBeacon);
}

/* Panel Sniffera mieszka w sniffer-panel.js — steruje snifferem przez OnDemand,
   a nie przez konfigurację modułu (upstreamowe protobufy nie mają nodemodadmin). */

/* ══════════════════════════════════════════════════════════
   <mesh-settings-remote-hardware>  —  zdalny sprzęt (GPIO)
   ══════════════════════════════════════════════════════════ */

/* Firmware przyjmuje do 4 pinów na liście dostępnych. */
const MAX_REMOTE_HARDWARE_PINS = 4;

const REMOTE_HARDWARE_PIN_TYPES = [
  { value: "UNKNOWN", label: PL("Unknown") },
  { value: "DIGITAL_READ", label: PL("Digital read") },
  { value: "DIGITAL_WRITE", label: PL("Digital write") },
];

class MeshSettingsRemoteHardware extends ModuleConfigPanel {
  get _section() { return "remote_hardware"; }

  _pins() {
    return this._draft.available_pins || [];
  }

  _updatePin(index, field, value) {
    this._updateField(
      "available_pins",
      this._pins().map((pin, i) => (i === index ? { ...pin, [field]: value } : pin))
    );
  }

  _addPin() {
    if (this._pins().length >= MAX_REMOTE_HARDWARE_PINS) {
      return;
    }
    this._updateField("available_pins", [
      ...this._pins(),
      { gpio_pin: 0, name: "", type: "DIGITAL_READ" },
    ]);
  }

  _removePin(index) {
    this._updateField("available_pins", this._pins().filter((_, i) => i !== index));
  }

  _renderPin(pin, index) {
    return html`
      <div class="pin-row">
        <div class="pin-row-head">
          <span>${PL("Pin {n}").replace("{n}", String(index + 1))}</span>
          <button class="gen-btn" @click=${() => this._removePin(index)}>${PL("Remove pin")}</button>
        </div>
        <div class="form-grid">
          <mesh-number-input
            .label=${PL("GPIO pin")}
            .value=${pin.gpio_pin ?? 0}
            .min=${0}
            @change=${(e) => this._updatePin(index, "gpio_pin", e.detail.value)}
          ></mesh-number-input>
          <mesh-text-input
            .label=${PL("Pin name")}
            .value=${pin.name || ""}
            .maxlength=${14}
            @change=${(e) => this._updatePin(index, "name", e.detail.value)}
          ></mesh-text-input>
          <mesh-select
            .label=${PL("Pin type")}
            .value=${String(pin.type || "UNKNOWN")}
            .options=${REMOTE_HARDWARE_PIN_TYPES}
            @change=${(e) => this._updatePin(index, "type", e.detail.value)}
          ></mesh-select>
        </div>
      </div>
    `;
  }

  render() {
    const d = this._draft;
    const pins = this._pins();
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Remote Hardware")}</h3>
          <p>${PL("Lets other nodes read and switch this node's GPIO pins over the mesh.")}</p>
        </div>
        <div class="settings-panel-body">
          <mesh-toggle
            .label=${PL("Remote Hardware enabled")}
            .description=${PL("Enable Remote Hardware module")}
            .checked=${d.enabled === true}
            @change=${(e) => this._updateField("enabled", e.detail.checked)}
          ></mesh-toggle>

          ${d.enabled ? html`
            <div class="settings-section">
              <mesh-toggle
                .label=${PL("Allow undefined pin access")}
                .description=${PL("Allow access to pins that are not on the available pins list")}
                .checked=${d.allow_undefined_pin_access === true}
                @change=${(e) => this._updateField("allow_undefined_pin_access", e.detail.checked)}
              ></mesh-toggle>
            </div>

            <div class="settings-section">
              <div class="section-title">${PL("Available pins")}</div>
              ${pins.map((pin, index) => this._renderPin(pin, index))}
              <button
                class="gen-btn"
                ?disabled=${pins.length >= MAX_REMOTE_HARDWARE_PINS}
                @click=${() => this._addPin()}
              >
                ${PL("Add pin")}
              </button>
            </div>
          ` : ""}
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }

  static get styles() {
    return [
      ...(Array.isArray(super.styles) ? super.styles : [super.styles]),
      css`
        .section-title {
          font-size: 16px;
          font-weight: 600;
          color: var(--primary-color);
          margin-bottom: 12px;
        }
        .pin-row {
          padding: 12px;
          margin-bottom: 10px;
          border: 1px solid var(--divider-color);
          border-radius: 10px;
        }
        .pin-row-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 13px;
          font-weight: 600;
          margin-bottom: 8px;
        }
        .gen-btn {
          padding: 8px 14px;
          border: 1px solid var(--divider-color);
          border-radius: 8px;
          background: var(--secondary-background-color);
          color: var(--primary-text-color);
          cursor: pointer;
          font-size: 13px;
          white-space: nowrap;
        }
        .gen-btn:hover { border-color: var(--primary-color); }
        .gen-btn[disabled] { opacity: 0.5; cursor: default; }
      `,
    ];
  }
}
if (!customElements.get("mesh-settings-remote-hardware")) {
  customElements.define("mesh-settings-remote-hardware", MeshSettingsRemoteHardware);
}

class MeshSettingsStatusMessage extends ModuleConfigPanel {
  get _section() { return "statusmessage"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("Status Message")}</h3>
          <p>${PL("A status message broadcast to the mesh. Other nodes see it in their node list.")}</p>
        </div>
        <div class="settings-panel-body">
          <div class="settings-section">
            <mesh-text-input
              .label=${PL("Status Message")}
              .description=${PL("A public status message that is broadcast to the mesh on change and every 12 hours.")}
              .value=${d.node_status || ""}
              .maxlength=${40}
              @change=${(e) => this._updateField("node_status", e.detail.value)}
            ></mesh-text-input>
          </div>
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-status-message")) {
  customElements.define("mesh-settings-status-message", MeshSettingsStatusMessage);
}

/* ══════════════════════════════════════════════════════════
   <mesh-settings-tak>
   ══════════════════════════════════════════════════════════ */

class MeshSettingsTak extends ModuleConfigPanel {
  get _section() { return "tak"; }

  render() {
    const d = this._draft;
    return html`
      <div class="settings-panel">
        <div class="settings-panel-header">
          <h3>${PL("TAK (ATAK)")}</h3>
          <p>${PL("Team colour and member role shown in ATAK.")}</p>
        </div>
        <div class="settings-panel-body">
          <mesh-select .label=${PL("Team")}
              .description=${PL("TAK team color")} .value=${d.team || "Unspecifed_Color"}
            .options=${[{ value: "Unspecifed_Color", label: PL("Default") }, { value: "White", label: PL("White") }, { value: "Yellow", label: PL("Yellow") }, { value: "Orange", label: PL("Orange") }, { value: "Magenta", label: PL("Magenta") }, { value: "Red", label: PL("Red") }, { value: "Maroon", label: PL("Maroon") }, { value: "Purple", label: PL("Purple") }, { value: "Dark_Blue", label: PL("Dark blue") }, { value: "Blue", label: PL("Blue") }, { value: "Cyan", label: PL("Cyan") }, { value: "Teal", label: PL("Teal") }, { value: "Green", label: PL("Green") }, { value: "Dark_Green", label: PL("Dark green") }, { value: "Brown", label: PL("Brown") }]}
            @change=${(e) => this._updateField("team", e.detail.value)}></mesh-select>
          <mesh-select .label=${PL("Role")}
              .description=${PL("TAK member role")} .value=${d.role || "Unspecifed"}
            .options=${[{ value: "Unspecifed", label: PL("Default") }, { value: "TeamMember", label: PL("Team member") }, { value: "TeamLead", label: PL("Team lead") }, { value: "HQ", label: PL("HQ") }, { value: "Sniper", label: PL("Sniper") }, { value: "Medic", label: PL("Medic") }, { value: "ForwardObserver", label: PL("Forward observer") }, { value: "RTO", label: PL("RTO") }, { value: "K9", label: PL("K9") }]}
            @change=${(e) => this._updateField("role", e.detail.value)}></mesh-select>
        </div>
        <mesh-save-bar .dirty=${this._dirty} .saving=${this._saving}
          @save=${this._save} @discard=${this._resetDraft}></mesh-save-bar>
      </div>
    `;
  }
}
if (!customElements.get("mesh-settings-tak")) {
  customElements.define("mesh-settings-tak", MeshSettingsTak);
}

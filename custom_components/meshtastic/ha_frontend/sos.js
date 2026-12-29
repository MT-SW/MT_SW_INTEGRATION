/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * SOS w panelu, jak w aplikacji MT_SW: czerwony przycisk (przytrzymanie), powtarzanie,
 * ustawienia i alarm po odebraniu SOS. Zasady wysyłania i odbioru są w sos.py.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";

const STRINGS = {
  pl: {
    title: "SOS", warning: "SOS w panelu nie zastępuje numeru alarmowego 112. Wiadomość dojdzie tylko, gdy ktoś jest w zasięgu sieci i ma włączone radio.",
    to: "Wyślę do", nobody: "Nie wybrano żadnego adresata. Wybierz go w ustawieniach niżej.", channel: "kanał",
    hold: "Przytrzymaj {s} s, aby wysłać SOS", holding: "Trzymaj…", stop: "Przerwij powtarzanie", stopNote: "Wysłanych wiadomości nie da się cofnąć.",
    sending: "Wysyłanie SOS… próba {a}", of: " z {t}", delivered: "Potwierdzone.", answered: "Ktoś odpowiedział.", unconfirmed: "Wysłane, bez potwierdzenia.", refused: "Nie udało się wysłać. Sprawdź połączenie z radiem. Dzwoń pod 112!",
    noPosition: "Wiadomość poszła bez pozycji (radio jej nie zna).",
    answers: "Odpowiedzi", a_seen: "widzi SOS", a_coming: "jedzie do Ciebie", a_calling_help: "wzywa pomoc",
    settings: "Ustawienia SOS", channels: "Kanały", nodes: "Węzły (wiadomość prywatna)", add: "Dodaj węzeł…", message: "Własna treść (puste = „SOS! Potrzebuję pomocy.”)",
    position: "Dołącz pozycję radia podłączonego do HA", repeat: "Powtarzaj co (minuty, 0 = raz)", count: "Ile razy (0 = bez limitu)", stopDelivered: "Przestań po potwierdzeniu dostarczenia", stopAnswer: "Przestań, gdy ktoś odpowie", holdSetting: "Czas przytrzymania (sekundy)",
    receive: "Alarm po odebraniu SOS", sound: "Dźwięk alarmu", onlyChosen: "Alarm tylko od wybranych węzłów", chosen: "Wybrane węzły", confirm: "Po potwierdzeniu wyślij nadawcy „SOS odebrany”",
    test: "Sprawdź alarm (nic nie wysyła)", history: "Odebrane SOS", clear: "Wyczyść listę", quiet: "(bez alarmu)",
    alarm: "Odebrano SOS", testName: "Próba alarmu", seen: "Potwierdzam", coming: "Jadę do Ciebie", help: "Wzywam pomoc", map: "Pokaż na mapie", enableSound: "Włącz dźwięk",
    close: "Zamknij", failed: "Nie udało się. Szczegóły w logu.", replyFailed: "Alarm zamknięty, ale odpowiedź do nadawcy nie wyszła.",
  },
  en: {
    title: "SOS", warning: "SOS in this panel does not replace the emergency number 112. A message arrives only if someone is within reach of the network with a radio switched on.",
    to: "It will go to", nobody: "No recipient is chosen. Choose one in the settings below.", channel: "channel",
    hold: "Hold {s} s to send SOS", holding: "Keep holding…", stop: "Stop repeating", stopNote: "Messages already sent cannot be taken back.",
    sending: "Sending SOS… attempt {a}", of: " of {t}", delivered: "Confirmed.", answered: "Someone answered.", unconfirmed: "Sent, not confirmed.", refused: "Could not send. Check the radio connection. Call 112!",
    noPosition: "The message went without a position (the radio does not know it).",
    answers: "Answers", a_seen: "has seen the SOS", a_coming: "is coming to you", a_calling_help: "is calling for help",
    settings: "SOS settings", channels: "Channels", nodes: "Nodes (direct message)", add: "Add a node…", message: "Own text (empty = “SOS! I need help.”)",
    position: "Include the position of the radio connected to HA", repeat: "Repeat every (minutes, 0 = once)", count: "How many times (0 = no limit)", stopDelivered: "Stop once delivery is confirmed", stopAnswer: "Stop when someone answers", holdSetting: "Hold time (seconds)",
    receive: "Alarm on a received SOS", sound: "Alarm sound", onlyChosen: "Alarm only for chosen nodes", chosen: "Chosen nodes", confirm: "On confirming, tell the sender the SOS was seen",
    test: "Test the alarm (sends nothing)", history: "Received SOS", clear: "Clear the list", quiet: "(no alarm)",
    alarm: "SOS received", testName: "Alarm test", seen: "Confirm", coming: "I am coming", help: "Calling for help", map: "Show on map", enableSound: "Turn sound on",
    close: "Close", failed: "That did not work. Details are in the log.", replyFailed: "The alarm is closed, but the answer to the sender was not sent.",
  },
};

/* Przeglądarka pozwala na dźwięk dopiero po dotknięciu strony, więc kontekst budzimy przy pierwszym. */
let audio = null;
function wakeAudio() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return;
  audio = audio || new Context();
  if (audio.state !== "running") audio.resume().catch((err) => console.warn("MT_SW: dźwięk SOS:", err));
}
window.addEventListener("pointerdown", wakeAudio, { capture: true, passive: true });

function beep() {
  if (navigator.vibrate) navigator.vibrate([400, 150, 400]);
  if (!audio || audio.state !== "running") return;
  [880, 660, 880].forEach((frequency, index) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const start = audio.currentTime + index * 0.3;
    oscillator.type = "square";
    oscillator.frequency.value = frequency;
    gain.gain.value = 0.3;
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.25);
  });
}

class MtswSos extends LitElement {
  static get properties() {
    return {
      hass: { type: Object },
      gateways: { type: Array },
      entryId: { type: String },
      channels: { type: Array },
      nodes: { type: Array },
      _data: { type: Object },
      _open: { type: Boolean },
      _holding: { type: Boolean },
      _test: { type: Boolean },
      _error: { type: String },
    };
  }

  constructor() {
    super();
    this._data = {};
    this._subscriptions = new Map();
  }

  connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._subscriptions.forEach((subscription) => subscription.then((unsubscribe) => unsubscribe && unsubscribe()));
    this._subscriptions.clear();
    this._release();
    this._ring(false);
  }

  _text(key) {
    return STRINGS[((this.hass && this.hass.language) || "pl").startsWith("pl") ? "pl" : "en"][key];
  }

  /* SOS może usłyszeć dowolna bramka, więc słuchamy wszystkich, nie tylko wybranej. */
  _subscribe(entryId) {
    const subscription = this.hass.connection
      .subscribeMessage(
        (event) => {
          if (event && event.kind === "sos") this._data = { ...this._data, [entryId]: event.message };
        },
        { type: "meshtastic/subscribe_messages", entry_id: entryId }
      )
      .catch((err) => {
        console.warn("MT_SW: subskrypcja SOS nie powiodła się", err);
        this._subscriptions.delete(entryId);
        return null;
      });
    this._subscriptions.set(entryId, subscription);
    this._call({ action: "get" }, entryId);
  }

  updated() {
    if (this.hass) {
      (this.gateways || []).forEach((g) => {
        if (!this._subscriptions.has(g.entry_id)) this._subscribe(g.entry_id);
      });
    }
    this.renderRoot.querySelectorAll("dialog").forEach((dialog) => {
      if (!dialog.open) dialog.showModal();
    });
    const alert = this._alert();
    // alarm zasłania przycisk, więc trwające przytrzymanie nie może po cichu wysłać SOS
    if (alert) this._release();
    this._ring(Boolean(alert && (alert.test || this._data[alert.entryId].config.sound)));
  }

  _ring(on) {
    if (on && !this._ringTimer) {
      wakeAudio();
      beep();
      this._ringTimer = setInterval(() => {
        beep();
        this.requestUpdate();
      }, 1500);
    } else if (!on && this._ringTimer) {
      clearInterval(this._ringTimer);
      this._ringTimer = null;
      if (navigator.vibrate) navigator.vibrate(0);
    }
  }

  async _call(data, entryId = this.entryId) {
    this._error = "";
    try {
      const result = await this.hass.callWS({ type: "meshtastic/sos", entry_id: entryId, ...data });
      this._data = { ...this._data, [entryId]: result };
      return result;
    } catch (err) {
      console.error("MT_SW: SOS:", err);
      if (data.action !== "get") this._error = "failed";
      return null;
    }
  }

  _set(config) {
    this._call({ action: "set", config });
  }

  _alert() {
    if (this._test) return { test: true, name: this._text("testName"), text: "SOS" };
    const found = Object.entries(this._data).find(([, value]) => value && value.alert);
    return found ? { ...found[1].alert, entryId: found[0] } : null;
  }

  async _answer(alert, reply) {
    if (alert.test) {
      this._test = false;
      return;
    }
    const result = await this._call({ action: "ack", reply }, alert.entryId);
    if (result && !result.sent) {
      this._error = "replyFailed";
      this._open = true;
    }
  }

  /* Otwarcie okna SOS, także z Funkcji MT_SW. */
  openPanel() {
    this._error = "";
    this._open = true;
    this._call({ action: "get" });
  }

  _press(seconds) {
    if (this._holding) return;
    this._holding = true;
    this._holdTimer = setTimeout(() => {
      this._holding = false;
      this._call({ action: "start" });
    }, seconds * 1000);
  }

  _release() {
    clearTimeout(this._holdTimer);
    this._holding = false;
  }

  _nodeName(num) {
    const node = (this.nodes || []).find((n) => n.node_id === num);
    return (node && (node.long_name || node.short_name)) || `!${num.toString(16).padStart(8, "0")}`;
  }

  _channelName(index) {
    const channel = (this.channels || []).find((c) => c.index === index);
    return (channel && channel.display_name) || `${this._text("channel")} ${index}`;
  }

  _check(key, config) {
    return html`<label class="row"><input type="checkbox" .checked=${config[key]} @change=${(e) => this._set({ [key]: e.target.checked })} />${this._text(key === "include_position" ? "position" : { stop_when_delivered: "stopDelivered", stop_on_answer: "stopAnswer", receive_alarm: "receive", sound: "sound", only_chosen: "onlyChosen", confirm_to_sender: "confirm" }[key])}</label>`;
  }

  _number(key, label, config, min, max) {
    return html`<label class="field">${this._text(label)}
      <input type="number" min=${min} max=${max} .value=${String(config[key])} @change=${(e) => {
        const value = Math.min(max, Math.max(min, Math.round(Number(e.target.value) || 0)));
        e.target.value = String(value);
        this._set({ [key]: value });
      }} />
    </label>`;
  }

  _nodePicker(key, config) {
    const chosen = config[key];
    return html`<div class="chips">
      ${chosen.map((num) => html`<button class="chip" @click=${() => this._set({ [key]: chosen.filter((n) => n !== num) })}>${this._nodeName(num)} ✕</button>`)}
      <select @change=${(e) => {
        const num = Number(e.target.value);
        e.target.value = "";
        if (num) this._set({ [key]: [...chosen, num] });
      }}>
        <option value="">${this._text("add")}</option>
        ${(this.nodes || []).filter((n) => !chosen.includes(n.node_id)).map((n) => html`<option value=${n.node_id}>${this._nodeName(n.node_id)}</option>`)}
      </select>
    </div>`;
  }

  _renderState(state) {
    if (state.running) {
      const attempt = this._text("sending").replace("{a}", state.attempt) + (state.total > 1 ? this._text("of").replace("{t}", state.total) : "");
      return html`<div class="state">${attempt}</div>`;
    }
    if (state.refused) return html`<div class="state error">${this._text("refused")}</div>`;
    if (!state.attempt) return "";
    return html`<div class="state">${this._text(state.answered ? "answered" : state.delivered ? "delivered" : "unconfirmed")}</div>`;
  }

  _renderPanel(data) {
    const config = data.config;
    const state = data.state;
    const targets = [...config.channels.map((i) => this._channelName(i)), ...config.nodes.map((n) => this._nodeName(n))];
    const usable = (this.channels || []).filter((c) => c.role !== "DISABLED");
    return html`<dialog @close=${() => {
      this._open = false;
      this._release();
    }}>
      <h3>${this._text("title")}</h3>
      <div class="warning">${this._text("warning")}</div>
      <div>${targets.length ? `${this._text("to")}: ${targets.join(", ")}` : this._text("nobody")}</div>
      ${state.running
        ? html`<button class="big" @click=${() => this._call({ action: "cancel" })}>${this._text("stop")}</button>
            <div class="note">${this._text("stopNote")}</div>`
        : html`<button class="big ${this._holding ? "holding" : ""}" style="--hold:${config.hold_seconds}s" ?disabled=${!targets.length}
            @pointerdown=${(e) => e.button === 0 && this._press(config.hold_seconds)}
            @pointerup=${() => this._release()}
            @pointerleave=${() => this._release()}
            @pointercancel=${() => this._release()}
            @contextmenu=${(e) => e.preventDefault()}
          ><span>${this._holding ? this._text("holding") : this._text("hold").replace("{s}", config.hold_seconds)}</span></button>`}
      ${this._renderState(state)}
      ${state.attempt && config.include_position && !state.with_position ? html`<div class="note">${this._text("noPosition")}</div>` : ""}
      ${this._error ? html`<div class="state error">${this._text(this._error)}</div>` : ""}
      ${data.answers.length
        ? html`<h4>${this._text("answers")}</h4>${data.answers.map((a) => html`<div>${new Date(a.ts).toLocaleTimeString()} ${a.name} — ${this._text(`a_${a.answer}`)}</div>`)}`
        : ""}
      <details>
        <summary>${this._text("settings")}</summary>
        <h4>${this._text("channels")}</h4>
        ${usable.map((c) => html`<label class="row"><input type="checkbox" .checked=${config.channels.includes(c.index)} @change=${(e) =>
          this._set({ channels: e.target.checked ? [...config.channels, c.index].sort() : config.channels.filter((i) => i !== c.index) })} />${this._channelName(c.index)}</label>`)}
        <h4>${this._text("nodes")}</h4>
        ${this._nodePicker("nodes", config)}
        <label class="field">${this._text("message")}<input maxlength="150" .value=${config.message} @change=${(e) => this._set({ message: e.target.value })} /></label>
        ${this._check("include_position", config)}
        ${this._number("repeat_minutes", "repeat", config, 0, 1440)}
        ${this._number("repeat_count", "count", config, 0, 100)}
        ${this._check("stop_when_delivered", config)}
        ${this._check("stop_on_answer", config)}
        ${this._number("hold_seconds", "holdSetting", config, 2, 10)}
        <hr />
        ${this._check("receive_alarm", config)}
        ${this._check("sound", config)}
        ${this._check("only_chosen", config)}
        ${config.only_chosen ? html`<h4>${this._text("chosen")}</h4>${this._nodePicker("alarm_nodes", config)}` : ""}
        ${this._check("confirm_to_sender", config)}
        <button @click=${() => {
          this._open = false;
          this._test = true;
        }}>${this._text("test")}</button>
      </details>
      ${data.history.length
        ? html`<details>
            <summary>${this._text("history")} (${data.history.length})</summary>
            ${data.history.map((h) => html`<div class="entry">${new Date(h.ts).toLocaleString()} — <b>${h.name}</b> ${h.alarm ? "" : this._text("quiet")}<br />${h.text}</div>`)}
            <button @click=${() => this._call({ action: "clear_history" })}>${this._text("clear")}</button>
          </details>`
        : ""}
      <button @click=${(e) => e.target.closest("dialog").close()}>${this._text("close")}</button>
    </dialog>`;
  }

  _renderAlarm(alert) {
    const map = alert.latitude != null ? `https://www.openstreetmap.org/?mlat=${alert.latitude}&mlon=${alert.longitude}#map=15/${alert.latitude}/${alert.longitude}` : null;
    return html`<dialog class="alarm" @cancel=${(e) => e.preventDefault()}>
      <h2>${this._text("alarm")}</h2>
      <div class="from">${alert.name}</div>
      <div class="text">${alert.text}</div>
      ${map ? html`<a href=${map} target="_blank" rel="noopener noreferrer">${this._text("map")}</a>` : ""}
      ${!audio || audio.state !== "running" ? html`<button @click=${() => wakeAudio()}>${this._text("enableSound")}</button>` : ""}
      <button class="primary" @click=${() => this._answer(alert, "seen")}>${this._text("seen")}</button>
      <button @click=${() => this._answer(alert, "coming")}>${this._text("coming")}</button>
      <button @click=${() => this._answer(alert, "calling_help")}>${this._text("help")}</button>
      <div class="note">${this._text("warning")}</div>
    </dialog>`;
  }

  render() {
    if (!this.hass) return html``;
    const data = this._data[this.entryId];
    const alert = this._alert();
    const running = Object.values(this._data).some((value) => value && value.state.running);
    return html`
      <button class="trigger ${running ? "running" : ""}" @click=${() => this.openPanel()}>SOS</button>
      ${alert ? this._renderAlarm(alert) : ""}
      ${this._open && !alert && data ? this._renderPanel(data) : ""}
    `;
  }

  static get styles() {
    return css`
      button, input, select { font: inherit; }
      button { min-height: 40px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); cursor: pointer; }
      .trigger { min-height: 34px; margin: 0 4px; border: none; font-weight: bold; background: var(--error-color); color: var(--text-primary-color, #fff); }
      .running { animation: blink 1s infinite; }
      @keyframes blink { 50% { opacity: 0.4; } }
      dialog { box-sizing: border-box; width: min(460px, calc(100vw - 24px)); max-height: calc(100vh - 48px); overflow: auto; padding: 16px; border: none; border-radius: 12px; background: var(--card-background-color); color: var(--primary-text-color); font-size: 14px; line-height: 1.5; text-align: left; white-space: normal; }
      dialog::backdrop { background: rgba(0, 0, 0, 0.6); }
      dialog > * { margin: 0 0 10px; }
      .warning { border-left: 4px solid var(--error-color); padding-left: 8px; }
      .big { display: block; width: 100%; min-height: 72px; font-size: 18px; font-weight: bold; border: none; color: var(--text-primary-color, #fff); background: var(--error-color); touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; position: relative; overflow: hidden; }
      .big:disabled { opacity: 0.4; cursor: default; }
      .big.holding::before { content: ""; position: absolute; inset: 0; background: rgba(0, 0, 0, 0.35); transform-origin: left; animation: fill var(--hold) linear; }
      .big span { position: relative; }
      @keyframes fill { from { transform: scaleX(0); } }
      .state { font-weight: bold; }
      .error { color: var(--error-color); }
      .note { color: var(--secondary-text-color); font-size: 12px; }
      summary { cursor: pointer; padding: 6px 0; font-weight: bold; }
      .row { display: flex; align-items: center; gap: 8px; min-height: 32px; }
      .field { display: flex; flex-direction: column; margin: 6px 0; }
      .field input, select { min-height: 36px; max-width: 100%; box-sizing: border-box; background: var(--card-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 6px; padding: 4px 8px; }
      .chips { display: flex; flex-wrap: wrap; gap: 6px; }
      .entry { border-bottom: 1px solid var(--divider-color); padding: 4px 0; overflow-wrap: anywhere; }
      .alarm { border: 6px solid var(--error-color); text-align: center; }
      .alarm h2 { color: var(--error-color); animation: blink 1s infinite; }
      .alarm button { display: block; width: 100%; }
      .alarm a { display: block; color: var(--primary-color); }
      .from { font-size: 20px; font-weight: bold; }
      .text { overflow-wrap: anywhere; }
      .primary { background: var(--error-color); color: var(--text-primary-color, #fff); border: none; font-weight: bold; }
    `;
  }
}

if (!customElements.get("mtsw-sos")) {
  customElements.define("mtsw-sos", MtswSos);
}

/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * SOS w panelu, jak w aplikacji MT_SW: czerwony przycisk (przytrzymanie), powtarzanie,
 * ustawienia i alarm po odebraniu SOS. Zasady wysyłania i odbioru są w sos.py.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { controlStyles } from "./styles.js";

const STRINGS = {
  pl: {
    intro: "Wysyła wiadomość alarmową z pozycją radia na wybrane kanały i jako wiadomość bezpośrednią do wybranych węzłów, i sprawdza, czy została dostarczona. Przycisk trzeba przytrzymać przez ustawiony czas, żeby nie dało się go nacisnąć przypadkiem. Przycisk SOS jest na górnym pasku.",
    noTargets: "Nic jeszcze nie wybrano. Wybierz kanał albo osobę, żeby móc wysłać alarm.",
    sChannels: "Kanały", channelsNote: "Możesz nie wybierać żadnego kanału: alarm pójdzie wtedy tylko do wybranych osób jako wiadomości bezpośrednie.",
    sNodes: "Węzły (wiadomość bezpośrednia)", nodesNote: "Każdy wybrany węzeł dostaje alarm jako osobną wiadomość bezpośrednią — także taki, który jest oznaczony jako niemonitorowany albo nie przyjmuje wiadomości. Bez wyjątków.",
    nodesNone: "Nie wybrano żadnego węzła.", nodesPick: "Dodaj lub usuń węzły", nodesSearch: "Szukaj węzła", nodesEmpty: "Brak węzłów do wyboru.", done: "Gotowe",
    nodesMissing: "Tych wybranych węzłów nie ma już na liście węzłów: {n}. Alarm i tak do nich zostanie wysłany.", removeMissing: "Usuń je z wyboru",
    sMessage: "Wiadomość", messageLabel: "Treść (puste = domyślna)",
    sRepeat: "Powtarzanie", once: "Raz", every: "Co {n} min", sends: "Liczba wysłań", unlimited: "Bez limitu",
    unlimitedNote: "Bez limitu SOS jest wysyłany co wybraną liczbę minut, dopóki wysłanie nie zostanie potwierdzone (gdy zatrzymanie po potwierdzeniu jest wyłączone, dopóki nie dotkniesz „Przerwij powtarzanie”).",
    sReceive: "Odbiór SOS", receiveNote: "SOS wysłany z aplikacji MT_SW lub z panelu (ma ukryty znacznik, więc zwykły tekst ze słowem SOS się nie liczy) włącza w otwartym panelu alarm na cały ekran, dopóki go nie potwierdzisz.",
    onlyChosenNote: "Gdy włączysz, tylko SOS od węzłów z listy poniżej włącza pełny alarm. SOS od innych zapisuje się w historii.", alarmNodes: "Węzły, od których włącza się pełny alarm",
    sHistory: "Historia odebranych SOS", historyNote: "Ostatnie 50 odebranych SOS (próby alarmu się nie zapisują). Pozycja to ostatnia znana pozycja nadawcy.", historyEmpty: "Nie odebrano jeszcze żadnego SOS.", historyClear: "Wyczyść historię",
    sHold: "Przytrzymanie przycisku", seconds: "{n} s", tap: "Dotyk", tapSend: "Dotknij, aby wysłać",
    targetsNote: "Dla każdego wybranego kanału lub węzła możesz ustawić inną treść (puste = treść powyżej).", messageFor: "Treść dla: {n}",
    notifyAnswer: "Powiadom mnie, gdy ktoś odpowie na SOS",
    gate: "Alarm dopiero po drugim SOS", gateNote: "Dodatkowa opcja, domyślnie wyłączona. Gdy włączysz, pierwszy SOS od węzła przychodzi tylko jako zwykła wiadomość, a pełny alarm włącza się, gdy ten sam węzeł wyśle kolejny w wybranym czasie. Głównym zabezpieczeniem przed przypadkowym SOS nadal jest czas przytrzymania przycisku.", minutes: "{n} min",
    styleTitle: "Sygnał alarmu dla węzłów z listy", styleNote: "Przy każdym węźle z listy wybierz sygnał: syrena (głośny alarm i wibracja), dzwonek (łagodniejszy dźwięk i wibracja) albo cichy (tylko okno na ekranie, bez dźwięku i wibracji). Inne węzły dają syrenę.", siren: "Syrena", bell: "Dzwonek", silent: "Cichy", trySignal: "Albo sprawdź jeden z sygnałów:",
    quietSwitch: "Ciche godziny", quietNote: "W ciche godziny pełny alarm włącza się tylko po SOS od węzłów z listy wyjątków poniżej (przy pustej liście od nikogo). Inne SOS przychodzą jako zwykła wiadomość i zapisują się w historii. Godziny liczy zegar Home Assistanta.", quietFrom: "Od", quietTo: "Do", quietNodes: "Wyjątki w ciche godziny",
    keepTitle: "Usuwaj stare wpisy automatycznie", keepNever: "Nigdy", keepDays: "Po {n} dniach", historyExport: "Zapisz historię do pliku",
    sBar: "Przycisk SOS na górnym pasku", barNote: "Czerwony przycisk SOS na górnym pasku otwiera okno SOS. Wybierz karty, na których ma być widoczny.", barShow: "Pokazuj przycisk SOS na górnym pasku",
    bar_radio: "Radio", bar_messages: "Wiadomości", bar_nodes: "Węzły", bar_health: "Zdrowie sieci", bar_map: "Mapa", bar_settings: "Ustawienia",
    bigHold: "Przytrzymaj, aby wysłać",
    title: "SOS", warning: "SOS w panelu nie zastępuje numeru alarmowego 112. Wiadomość dojdzie tylko, gdy ktoś jest w zasięgu sieci i ma włączone radio.",
    to: "Wyślę do", nobody: "Nie wybrano żadnego adresata. Wybierz go w ustawieniach SOS.", channel: "kanał",
    hold: "Przytrzymaj {s} s, aby wysłać SOS", holding: "Trzymaj…", stop: "Przerwij powtarzanie", stopNote: "Wysłanych wiadomości nie da się cofnąć.",
    sending: "Wysyłanie SOS… próba {a}", of: " z {t}", delivered: "Potwierdzone.", answered: "Ktoś odpowiedział.", unconfirmed: "Wysłane, bez potwierdzenia.", refused: "Nie udało się wysłać. Sprawdź połączenie z radiem. Dzwoń pod 112!",
    noPosition: "Wiadomość poszła bez pozycji (radio jej nie zna).",
    answers: "Odpowiedzi", a_seen: "widzi SOS", a_coming: "jedzie do Ciebie", a_calling_help: "wzywa pomoc",
    settings: "Ustawienia SOS", channels: "Kanały", nodes: "Węzły (wiadomość prywatna)", add: "Dodaj węzeł…", message: "Własna treść (puste = „SOS! Potrzebuję pomocy.”)",
    position: "Dołącz pozycję radia podłączonego do HA", repeat: "Powtarzaj co (minuty, 0 = raz)", count: "Ile razy (0 = bez limitu)", stopDelivered: "Przestań po potwierdzeniu dostarczenia", stopAnswer: "Przestań, gdy ktoś odpowie", holdSetting: "Czas przytrzymania (sekundy)",
    receive: "Alarm po odebraniu SOS", sound: "Dźwięk alarmu", onlyChosen: "Alarm tylko od wybranych węzłów", chosen: "Wybrane węzły", confirm: "Po potwierdzeniu wyślij nadawcy „SOS odebrany”",
    test: "Sprawdź alarm (nic nie wysyła)", history: "Odebrane SOS", clear: "Wyczyść listę", quiet: "Alarm wyciszony przez ustawienia",
    alarm: "Odebrano SOS", testName: "Próba alarmu", seen: "Potwierdzam", coming: "Jadę do Ciebie", help: "Wzywam pomoc", map: "Pokaż na mapie", enableSound: "Włącz dźwięk",
    close: "Zamknij", failed: "Nie udało się. Szczegóły w logu.", replyFailed: "Alarm zamknięty, ale odpowiedź do nadawcy nie wyszła.",
  },
  en: {
    intro: "Sends an emergency message with the radio's position to the chosen channels and as a direct message to the chosen nodes, and watches whether it was delivered. The button has to be held for the set time so it cannot be pressed by accident. The SOS button is in the top bar.",
    noTargets: "Nothing is chosen yet. Choose a channel or a person to be able to send the alarm.",
    sChannels: "Channels", channelsNote: "You can leave every channel unchosen: the alarm then goes only to the chosen people as direct messages.",
    sNodes: "Nodes (direct message)", nodesNote: "Every chosen node gets the alarm as a separate direct message — also one that is marked as not monitored or does not take messages. No exceptions.",
    nodesNone: "No node chosen.", nodesPick: "Add or remove nodes", nodesSearch: "Search for a node", nodesEmpty: "No nodes to choose from.", done: "Done",
    nodesMissing: "These chosen nodes are no longer on the node list: {n}. The alarm is sent to them anyway.", removeMissing: "Remove them from the choice",
    sMessage: "Message", messageLabel: "Text (empty = default)",
    sRepeat: "Repeating", once: "Once", every: "Every {n} min", sends: "Number of sends", unlimited: "No limit",
    unlimitedNote: "With no limit the SOS is sent every chosen number of minutes until a send is confirmed (when stopping after a confirmation is off, until you tap “Stop repeating”).",
    sReceive: "Receiving an SOS", receiveNote: "An SOS sent by the MT_SW app or the panel (it carries a hidden mark, so an ordinary text with the word SOS does not count) raises a full-screen alarm in the open panel until you confirm it.",
    onlyChosenNote: "When on, only an SOS from the nodes in the list below sets off the full alarm. An SOS from others is saved in the history.", alarmNodes: "Nodes whose SOS sets off the full alarm",
    sHistory: "History of received SOS", historyNote: "The last 50 received SOS (alarm tests are not saved). The position is the last known position of the sender.", historyEmpty: "No SOS has been received yet.", historyClear: "Clear the history",
    sHold: "Holding the button", seconds: "{n} s", tap: "Tap", tapSend: "Tap to send",
    targetsNote: "You can set a different text for each chosen channel or node below (empty = the text above).", messageFor: "Text for: {n}",
    notifyAnswer: "Notify me when someone answers the SOS",
    gate: "Alarm only after a second SOS", gateNote: "Extra option, off by default. When on, the first SOS from a node only arrives as an ordinary message; the full alarm goes off when the same node sends another one within the chosen time. The main safeguard against an accidental SOS is still the hold time of the button.", minutes: "{n} min",
    styleTitle: "Alarm sound for the nodes in the list", styleNote: "For each node in the list choose the sound: siren (loud alarm and vibration), bell (a gentler sound and vibration) or silent (only the window on the screen, no sound or vibration). Other nodes give the siren.", siren: "Siren", bell: "Bell", silent: "Silent", trySignal: "Or try one signal:",
    quietSwitch: "Quiet hours", quietNote: "In the quiet hours the full alarm goes off only for an SOS from the nodes in the exceptions list below (with an empty list, from nobody). Other SOS arrive as an ordinary message and are saved in the history. The hours follow the Home Assistant clock.", quietFrom: "From", quietTo: "To", quietNodes: "Exceptions in the quiet hours",
    keepTitle: "Remove old entries by themselves", keepNever: "Never", keepDays: "After {n} days", historyExport: "Save the history to a file",
    sBar: "SOS button in the top bar", barNote: "The red SOS button in the top bar opens the SOS window. Choose the tabs where it is shown.", barShow: "Show the SOS button in the top bar",
    bar_radio: "Radio", bar_messages: "Messages", bar_nodes: "Nodes", bar_health: "Network health", bar_map: "Map", bar_settings: "Settings",
    bigHold: "Hold to send",
    title: "SOS", warning: "SOS in this panel does not replace the emergency number 112. A message arrives only if someone is within reach of the network with a radio switched on.",
    to: "It will go to", nobody: "No recipient is chosen. Choose one in the SOS settings.", channel: "channel",
    hold: "Hold {s} s to send SOS", holding: "Keep holding…", stop: "Stop repeating", stopNote: "Messages already sent cannot be taken back.",
    sending: "Sending SOS… attempt {a}", of: " of {t}", delivered: "Confirmed.", answered: "Someone answered.", unconfirmed: "Sent, not confirmed.", refused: "Could not send. Check the radio connection. Call 112!",
    noPosition: "The message went without a position (the radio does not know it).",
    answers: "Answers", a_seen: "has seen the SOS", a_coming: "is coming to you", a_calling_help: "is calling for help",
    settings: "SOS settings", channels: "Channels", nodes: "Nodes (direct message)", add: "Add a node…", message: "Own text (empty = “SOS! I need help.”)",
    position: "Include the position of the radio connected to HA", repeat: "Repeat every (minutes, 0 = once)", count: "How many times (0 = no limit)", stopDelivered: "Stop once delivery is confirmed", stopAnswer: "Stop when someone answers", holdSetting: "Hold time (seconds)",
    receive: "Alarm on a received SOS", sound: "Alarm sound", onlyChosen: "Alarm only for chosen nodes", chosen: "Chosen nodes", confirm: "On confirming, tell the sender the SOS was seen",
    test: "Test the alarm (sends nothing)", history: "Received SOS", clear: "Clear the list", quiet: "Alarm kept quiet by a setting",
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

const BAR_TABS = ["radio", "messages", "nodes", "health", "map", "settings"];

/* Syrena jest głośna i szorstka, dzwonek to łagodny dwudźwięk; „cichy” nie woła tej funkcji. */
function beep(style = "siren") {
  const bell = style === "bell";
  if (navigator.vibrate) navigator.vibrate(bell ? [200] : [400, 150, 400]);
  if (!audio || audio.state !== "running") return;
  (bell ? [1047, 784] : [880, 660, 880]).forEach((frequency, index) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const start = audio.currentTime + index * 0.3;
    oscillator.type = bell ? "sine" : "square";
    oscillator.frequency.value = frequency;
    gain.gain.value = bell ? 0.15 : 0.3;
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.25);
  });
}

function nodeName(nodes, num) {
  const node = (nodes || []).find((n) => n.node_id === num);
  return (node && (node.long_name || node.short_name)) || `!${num.toString(16).padStart(8, "0")}`;
}

/* Plakietka węzła jak na liście węzłów: krótka nazwa na kolorze wyliczonym z numeru. */
function nodeBadge(nodes, num) {
  const node = (nodes || []).find((n) => n.node_id === num);
  const value = num >>> 0;
  const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5;
  const short = (node && node.short_name) || value.toString(16).padStart(8, "0").slice(-4);
  return html`<span class="badge" style=${`background:rgb(${r},${g},${b});color:${light ? "#000" : "#fff"}`}>${short}</span>`;
}

function channelName(channels, index, word) {
  const channel = (channels || []).find((c) => c.index === index);
  return (channel && channel.display_name) || `${word} ${index}`;
}

class MtswSos extends LitElement {
  static get properties() {
    return {
      hass: { type: Object },
      gateways: { type: Array },
      entryId: { type: String },
      channels: { type: Array },
      nodes: { type: Array },
      tab: { type: String },
      _data: { type: Object },
      _open: { type: Boolean },
      _holding: { type: Boolean },
      _test: { type: String },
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
    this._ring(null);
  }

  _text(key) {
    return STRINGS[((this.hass && this.hass.language) || "pl").startsWith("pl") ? "pl" : "en"][key];
  }

  /* SOS może usłyszeć dowolna bramka, więc słuchamy wszystkich, nie tylko wybranej. */
  _subscribe(entryId) {
    const subscription = this.hass.connection
      .subscribeMessage(
        (event) => {
          if (!event || event.kind !== "sos") return;
          // ktoś wzywa pomoc w odpowiedzi na nasze SOS: jeden dzwonek, jak w aplikacji
          const before = this._data[entryId];
          const latest = event.message.answers[0];
          if (before && latest && latest.answer === "calling_help" && event.message.config.notify_on_answer && latest.ts !== (before.answers[0] || {}).ts) beep("bell");
          this._data = { ...this._data, [entryId]: event.message };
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
    let style = null;
    if (alert && alert.test) style = alert.style;
    else if (alert && this._data[alert.entryId].config.sound) style = alert.style || "siren";
    this._ring(style === "silent" ? null : style);
  }

  _ring(style) {
    if ((style || null) === (this._ringStyle || null)) return;
    clearInterval(this._ringTimer);
    this._ringStyle = style || null;
    if (!style) {
      if (navigator.vibrate) navigator.vibrate(0);
      return;
    }
    wakeAudio();
    beep(style);
    this._ringTimer = setInterval(
      () => {
        beep(style);
        this.requestUpdate();
      },
      style === "bell" ? 2500 : 1500
    );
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
    if (this._test) return { test: true, style: this._test, name: this._text("testName"), text: "SOS" };
    const found = Object.entries(this._data).find(([, value]) => value && value.alert);
    return found ? { ...found[1].alert, entryId: found[0] } : null;
  }

  async _answer(alert, reply) {
    if (alert.test) {
      this._test = null;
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
    return nodeName(this.nodes, num);
  }

  _channelName(index) {
    return channelName(this.channels, index, this._text("channel"));
  }

  /* Duży przycisk w ustawieniach: wysyła i otwiera okno z postępem. Przy widocznym alarmie nic nie wysyła. */
  startNow() {
    if (this._alert()) return;
    this._error = "";
    this._open = true;
    this._call({ action: "start" });
  }

  /* Próba alarmu z ekranu ustawień: nic nie wysyła. */
  testAlarm(style) {
    this._open = false;
    this._test = style || "siren";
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
        : !config.hold_seconds
        ? html`<button class="big" ?disabled=${!targets.length} @click=${() => this._call({ action: "start" })}>${this._text("tapSend")}</button>`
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
      <button @click=${(e) => {
        e.target.closest("dialog").close();
        this.dispatchEvent(new CustomEvent("mtsw-goto", { detail: { where: "sos-settings" }, bubbles: true, composed: true }));
      }}>${this._text("settings")}</button>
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
    const tabs = (data && data.config.bar_tabs) || BAR_TABS;
    // podczas wysyłania przycisk zostaje, żeby dało się przerwać
    const shown = running || !this.tab || tabs.includes(this.tab);
    return html`
      ${shown ? html`<button class="trigger ${running ? "running" : ""}" @click=${() => this.openPanel()}>SOS</button>` : ""}
      ${alert ? this._renderAlarm(alert) : ""}
      ${this._open && !alert && data ? this._renderPanel(data) : ""}
    `;
  }

  static get styles() {
    return css`
      /* iPhone powiększa cały ekran po dotknięciu pola z literami mniejszymi niż 16px i sam nie wraca */
      @media (pointer: coarse) { input, textarea, select { font-size: 16px !important; } }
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

/* Ustawienia SOS w Funkcjach MT_SW — kolejność sekcji jak na ekranie SOS w aplikacji. */
class MtswSosSettings extends LitElement {
  static get properties() {
    return {
      hass: { type: Object },
      entryId: { type: String },
      _data: { state: true },
      _channels: { state: true },
      _nodes: { state: true },
      _picking: { state: true },
      _holding: { state: true },
      _query: { state: true },
      _error: { state: true },
    };
  }

  _text(key, n) {
    const text = STRINGS[((this.hass && this.hass.language) || "pl").startsWith("pl") ? "pl" : "en"][key];
    return n === undefined ? text : text.replace("{n}", n);
  }

  updated() {
    if (this.hass && this.entryId && this._loaded !== this.entryId) {
      this._loaded = this.entryId;
      this._load();
    }
  }

  async _load() {
    this._call({ action: "get" });
    for (const [type, key] of [["channels", "_channels"], ["nodes", "_nodes"]]) {
      try {
        const result = await this.hass.callWS({ type: `meshtastic/${type}`, entry_id: this.entryId });
        this[key] = result[type] || [];
      } catch (err) {
        console.warn(`MT_SW: SOS, odczyt (${type}):`, err);
        this[key] = [];
      }
    }
  }

  async _call(data) {
    this._error = false;
    try {
      this._data = await this.hass.callWS({ type: "meshtastic/sos", entry_id: this.entryId, ...data });
    } catch (err) {
      console.error("MT_SW: ustawienia SOS:", err);
      this._error = true;
    }
  }

  _set(config) {
    this._data = { ...this._data, config: { ...this._data.config, ...config } };
    this._call({ action: "set", config });
  }

  _chip(label, on, run) {
    return html`<button class="chip ${on ? "on" : ""}" aria-pressed=${on ? "true" : "false"} @click=${run}>${label}</button>`;
  }

  /* Zapisana wartość spoza listy z aplikacji zostaje widoczna i zaznaczona. */
  _choices(list, value) {
    return [...new Set([...list, value])].sort((a, b) => a - b);
  }

  _switch(label, key) {
    return html`<label class="switch"><span>${label}</span><input type="checkbox" role="switch" .checked=${this._data.config[key]} @change=${(e) => this._set({ [key]: e.target.checked })} /></label>`;
  }

  _section(title, body) {
    return html`<h4>${title}</h4><div class="card">${body}</div>`;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._release();
  }

  _start() {
    this.dispatchEvent(new CustomEvent("mtsw-goto", { detail: { where: "sos-start" }, bubbles: true, composed: true }));
  }

  _press(seconds) {
    if (this._holding) return;
    this._holding = true;
    this._holdTimer = setTimeout(() => {
      this._holding = false;
      this._start();
    }, seconds * 1000);
  }

  _release() {
    clearTimeout(this._holdTimer);
    this._holding = false;
  }

  /* Duży czerwony przycisk jak na ekranie SOS w aplikacji. */
  _renderBig(config) {
    const seconds = config.hold_seconds;
    return html`<div class="bigwrap">
      <button class="sosbig ${this._holding ? "holding" : ""}" style="--hold:${seconds}s" ?disabled=${!config.channels.length && !config.nodes.length}
        @click=${() => !seconds && this._start()}
        @pointerdown=${(e) => seconds && e.button === 0 && this._press(seconds)}
        @pointerup=${() => this._release()}
        @pointerleave=${() => this._release()}
        @pointercancel=${() => this._release()}
        @contextmenu=${(e) => e.preventDefault()}>
        <svg aria-hidden="true"><rect pathLength="100"></rect></svg>
        <b>SOS</b><span>${this._text(seconds ? "bigHold" : "tapSend")}</span>
      </button>
    </div>`;
  }

  _tryAlarm(style) {
    this.dispatchEvent(new CustomEvent("mtsw-goto", { detail: { where: `sos-test:${style}` }, bubbles: true, composed: true }));
  }

  /* Historia do pliku CSV, te same kolumny co w aplikacji. */
  _exportHistory() {
    const safe = (value) => (/^[=+\-@]/.test(value) ? `'${value}` : value);
    const quote = (value) => `"${String(value).replace(/"/g, '""')}"`;
    const rows = this._data.history.map((h) =>
      [
        new Date(h.ts).toISOString(),
        safe(h.name || ""),
        `!${(h.node >>> 0).toString(16).padStart(8, "0")}`,
        safe(h.text || ""),
        h.latitude ?? "",
        h.longitude ?? "",
        h.alarm ? "yes" : "no",
      ].map(quote).join(",")
    );
    const csv = `\uFEFFtime_utc,sender,sender_node,text,latitude,longitude,alarm\n${rows.join("\n")}\n`;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = "sos_history.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  _targetFields(channels) {
    const config = this._data.config;
    const targets = [
      ...config.channels.map((i) => [`c${i}`, channelName(channels, i, this._text("channel"))]),
      ...config.nodes.map((n) => [`n${n}`, nodeName(this._nodes || [], n)]),
    ];
    if (!targets.length) return "";
    return html`<p>${this._text("targetsNote")}</p>
      ${targets.map(([key, name]) => html`<label class="stack">${this._text("messageFor", name)}<input class="field" type="text" maxlength="150" .value=${config.target_messages[key] || ""}
        @change=${(e) => this._set({ target_messages: { ...this._data.config.target_messages, [key]: e.target.value } })} /></label>`)}`;
  }

  _alarmStyles() {
    const config = this._data.config;
    if (!config.alarm_nodes.length) return "";
    return html`<p class="label">${this._text("styleTitle")}</p>
      <p>${this._text("styleNote")}</p>
      ${config.alarm_nodes.map((num) => html`<p class="label">${nodeBadge(this._nodes || [], num)} ${nodeName(this._nodes || [], num)}</p>
        <div class="chips">${["siren", "bell", "silent"].map((style) =>
          this._chip(this._text(style), (config.alarm_styles[num] || "siren") === style, () =>
            this._set({ alarm_styles: { ...this._data.config.alarm_styles, [num]: style } })))}</div>`)}`;
  }

  _timeSelect(label, key) {
    const value = this._data.config[key];
    const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const options = this._choices(Array.from({ length: 48 }, (_, i) => i * 30), value);
    return html`<label class="switch"><span>${label}</span>
      <select @change=${(e) => this._set({ [key]: Number(e.target.value) })}>
        ${options.map((m) => html`<option value=${m} ?selected=${m === value}>${clock(m)}</option>`)}
      </select></label>`;
  }

  _nodeChooser(key) {
    const chosen = this._data.config[key];
    const nodes = this._nodes || [];
    const known = new Set(nodes.map((n) => n.node_id));
    const missing = nodes.length ? chosen.filter((n) => !known.has(n)) : [];
    const query = (this._query || "").trim().toLowerCase();
    return html`
      ${chosen.length
        ? html`<div class="chips">${chosen.map((num) => this._chip(html`${nodeBadge(nodes, num)} ${nodeName(nodes, num)}  ✕`, false, () => this._set({ [key]: chosen.filter((n) => n !== num) })))}</div>`
        : html`<p>${this._text("nodesNone")}</p>`}
      ${missing.length
        ? html`<p class="error">${this._text("nodesMissing", missing.map((n) => nodeName([], n)).join(", "))}</p>
            <button class="plain" @click=${() => this._set({ [key]: chosen.filter((n) => !missing.includes(n)) })}>${this._text("removeMissing")}</button>`
        : ""}
      <div class="buttons"><button class="action" @click=${() => { this._picking = this._picking === key ? null : key; this._query = ""; }}>${this._text(this._picking === key ? "done" : "nodesPick")}</button></div>
      ${this._picking === key
        ? html`<input class="field" type="search" placeholder=${this._text("nodesSearch")} .value=${this._query || ""} @input=${(e) => (this._query = e.target.value)} />
            <div class="picker">
              ${nodes.length ? "" : html`<p>${this._text("nodesEmpty")}</p>`}
              ${nodes
                .filter((n) => !query || `${nodeName(nodes, n.node_id)} ${n.short_name || ""}`.toLowerCase().includes(query))
                .map((n) => html`<label class="row"><input type="checkbox" .checked=${chosen.includes(n.node_id)} @change=${(e) =>
                  this._set({ [key]: e.target.checked ? [...chosen, n.node_id] : chosen.filter((x) => x !== n.node_id) })} />${nodeBadge(nodes, n.node_id)}<span>${nodeName(nodes, n.node_id)}</span></label>`)}
            </div>`
        : ""}
    `;
  }

  render() {
    if (!this._data) return this._error ? html`<p class="error">${this._text("failed")}</p>` : html``;
    const config = this._data.config;
    const channels = (this._channels || []).filter((c) => c.role !== "DISABLED");
    const indexes = channels.length ? channels.map((c) => c.index) : [0];
    return html`
      <p>${this._text("intro")}</p>
      <p>${this._text("warning")}</p>
      ${this._renderBig(config)}
      ${!config.channels.length && !config.nodes.length ? html`<p class="error center">${this._text("noTargets")}</p>` : ""}
      ${this._error ? html`<p class="error">${this._text("failed")}</p>` : ""}
      ${this._section(this._text("sChannels"), html`
        <p>${this._text("channelsNote")}</p>
        <div class="chips">${indexes.map((index) => this._chip(channelName(channels, index, this._text("channel")), config.channels.includes(index), () =>
          this._set({ channels: config.channels.includes(index) ? config.channels.filter((i) => i !== index) : [...config.channels, index].sort() })))}</div>`)}
      ${this._section(this._text("sNodes"), html`<p>${this._text("nodesNote")}</p>${this._nodeChooser("nodes")}`)}
      ${this._section(this._text("sMessage"), html`
        <label class="stack">${this._text("messageLabel")}<textarea class="field" rows="2" maxlength="150" .value=${config.message} @change=${(e) => this._set({ message: e.target.value })}></textarea></label>
        ${this._targetFields(channels)}
        ${this._switch(this._text("position"), "include_position")}`)}
      ${this._section(this._text("sRepeat"), html`
        <div class="chips">${this._choices([0, 1, 2, 5, 10, 15, 30], config.repeat_minutes).map((m) =>
          this._chip(m === 0 ? this._text("once") : this._text("every", m), config.repeat_minutes === m, () => this._set({ repeat_minutes: m })))}</div>
        ${config.repeat_minutes > 0
          ? html`<p class="label">${this._text("sends")}</p>
              <div class="chips">
                ${this._choices([2, 3, 5, 10, 20, 50], config.repeat_count).filter((n) => n > 0).map((n) => this._chip(`${n}`, config.repeat_count === n, () => this._set({ repeat_count: n })))}
                ${this._chip(this._text("unlimited"), config.repeat_count === 0, () => this._set({ repeat_count: 0 }))}
              </div>
              ${config.repeat_count === 0 ? html`<p>${this._text("unlimitedNote")}</p>` : ""}
              ${this._switch(this._text("stopDelivered"), "stop_when_delivered")}
              ${this._switch(this._text("stopAnswer"), "stop_on_answer")}
              ${this._switch(this._text("notifyAnswer"), "notify_on_answer")}`
          : ""}`)}
      ${this._section(this._text("sReceive"), html`
        <p>${this._text("receiveNote")}</p>
        ${this._switch(this._text("receive"), "receive_alarm")}
        ${this._switch(this._text("sound"), "sound")}
        ${this._switch(this._text("confirm"), "confirm_to_sender")}
        ${this._switch(this._text("onlyChosen"), "only_chosen")}
        <p>${this._text("onlyChosenNote")}</p>
        ${this._switch(this._text("gate"), "repeat_gate")}
        <p>${this._text("gateNote")}</p>
        ${config.repeat_gate
          ? html`<div class="chips">${this._choices([2, 5, 10, 15, 30], config.repeat_gate_minutes).map((m) =>
              this._chip(this._text("minutes", m), config.repeat_gate_minutes === m, () => this._set({ repeat_gate_minutes: m })))}</div>`
          : ""}
        <p class="label">${this._text("alarmNodes")}</p>
        ${this._nodeChooser("alarm_nodes")}
        ${this._alarmStyles()}
        ${this._switch(this._text("quietSwitch"), "quiet_enabled")}
        <p>${this._text("quietNote")}</p>
        ${config.quiet_enabled
          ? html`${this._timeSelect(this._text("quietFrom"), "quiet_from")}${this._timeSelect(this._text("quietTo"), "quiet_to")}
              <p class="label">${this._text("quietNodes")}</p>
              ${this._nodeChooser("quiet_exceptions")}`
          : ""}
        <button class="primary" @click=${() => this._tryAlarm("siren")}>${this._text("test")}</button>
        <p>${this._text("trySignal")}</p>
        <div class="chips">${["siren", "bell", "silent"].map((style) => this._chip(this._text(style), false, () => this._tryAlarm(style)))}</div>`)}
      ${this._section(this._text("sHistory"), html`
        <p>${this._text("historyNote")}</p>
        <p class="label">${this._text("keepTitle")}</p>
        <div class="chips">${this._choices([0, 7, 30, 90, 365], config.keep_days).map((d) =>
          this._chip(d === 0 ? this._text("keepNever") : this._text("keepDays", d), config.keep_days === d, () => this._set({ keep_days: d })))}</div>
        ${this._data.history.length
          ? html`${this._data.history.map((h) => html`<div class="entry">${new Date(h.ts).toLocaleString(this.hass.language)} — <b>${h.name}</b> ${h.alarm ? "" : this._text("quiet")}<br />${h.text}
                ${h.latitude != null ? html`<br /><a href=${`https://www.openstreetmap.org/?mlat=${h.latitude}&mlon=${h.longitude}#map=15/${h.latitude}/${h.longitude}`} target="_blank" rel="noopener noreferrer">${this._text("map")}</a>` : ""}</div>`)}
              <button class="plain" @click=${() => this._exportHistory()}>${this._text("historyExport")}</button>
              <button class="plain" @click=${() => this._call({ action: "clear_history" })}>${this._text("historyClear")}</button>`
          : html`<p>${this._text("historyEmpty")}</p>`}`)}
      ${this._section(this._text("sHold"), html`
        <div class="chips">${this._choices([0, 1, 2, 3, 5], config.hold_seconds).map((n) =>
          this._chip(n === 0 ? this._text("tap") : this._text("seconds", n), config.hold_seconds === n, () => this._set({ hold_seconds: n })))}</div>`)}
      ${this._section(this._text("sBar"), html`
        <p>${this._text("barNote")}</p>
        <label class="switch"><span>${this._text("barShow")}</span><input type="checkbox" role="switch" .checked=${config.bar_tabs.length > 0}
          @change=${(e) => this._set({ bar_tabs: e.target.checked ? [...BAR_TABS] : [] })} /></label>
        ${config.bar_tabs.length
          ? html`<div class="chips">${BAR_TABS.map((tab) => this._chip(this._text(`bar_${tab}`), config.bar_tabs.includes(tab), () => {
              // ostatniej karty nie da się tu odznaczyć; całość wyłącza przełącznik wyżej
              const next = config.bar_tabs.includes(tab) ? config.bar_tabs.filter((x) => x !== tab) : [...config.bar_tabs, tab];
              if (next.length) this._set({ bar_tabs: next });
            }))}</div>`
          : ""}`)}
    `;
  }

  static get styles() {
    return [css`
      /* iPhone powiększa cały ekran po dotknięciu pola z literami mniejszymi niż 16px i sam nie wraca */
      @media (pointer: coarse) { input, textarea, select { font-size: 16px !important; } }
      :host { display: block; color: var(--primary-text-color); font-size: 14px; line-height: 1.5; }
      h4 { margin: 20px 16px 8px; font-weight: 600; font-size: 15px; color: var(--primary-color); }
      .card { background: var(--card-background-color); border-radius: 22px; padding: 8px 16px 14px; }
      p { margin: 8px 0; color: var(--secondary-text-color); font-size: 13px; }
      p.label { color: var(--primary-text-color); font-size: 14px; font-weight: 600; }
      p.error, .error { color: var(--error-color); }
      .chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }
      button, input, textarea { font: inherit; color: var(--primary-text-color); }
      button { min-height: 36px; padding: 6px 14px; border-radius: 18px; border: 1px solid var(--divider-color); background: var(--card-background-color); cursor: pointer; }
      button.on, button.primary { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color: var(--primary-color); }
      button.primary, button.plain { display: block; margin: 10px 0 0; }
      .switch { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: 44px; }
      .switch input { flex: none; width: 20px; height: 20px; accent-color: var(--primary-color); }
      .stack { display: flex; flex-direction: column; gap: 4px; }
      .field { box-sizing: border-box; width: 100%; padding: 8px 10px; border-radius: 12px; border: 1px solid var(--divider-color); background: var(--card-background-color); }
      .picker { max-height: 260px; overflow-y: auto; }
      .row { display: flex; align-items: center; gap: 10px; min-height: 36px; }
      .entry { border-bottom: 1px solid var(--divider-color); padding: 6px 0; overflow-wrap: anywhere; }
      a { color: var(--primary-color); }
      .badge { display: inline-block; flex: none; box-sizing: border-box; width: 4em; padding-inline: 1px; text-align: center; overflow: hidden; border-radius: 8px; padding-block: 2px; font-weight: 600; font-size: 13px; white-space: nowrap; }
      .buttons { display: flex; justify-content: flex-end; margin-top: 8px; }
      button.action { min-height: 40px; padding: 8px 24px; border: none; border-radius: 20px; font-weight: 500; background: var(--primary-color); color: var(--text-primary-color, #fff); }
      .center { text-align: center; }
      .bigwrap { display: flex; justify-content: center; margin: 16px 0 8px; }
      .bigwrap button.sosbig { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 240px; min-height: 130px !important; padding: 16px 24px; border: none; border-radius: 24px; background: linear-gradient(#d32f2f, #9a1f1f); color: #fff; box-shadow: 0 3px 8px rgba(0, 0, 0, 0.35); touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
      .bigwrap button.sosbig:disabled { background: #888; cursor: default; }
      .sosbig b { font-size: 45px; line-height: 1.1; }
      .sosbig span { font-size: 13px; }
      .sosbig svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
      .sosbig rect { x: 3.5px; y: 3.5px; width: calc(100% - 7px); height: calc(100% - 7px); rx: 21px; fill: none; stroke: #f5c839; stroke-width: 7px; }
      .sosbig.holding rect { stroke: #fff; stroke-dasharray: 100; animation: trace var(--hold) linear forwards; }
      @keyframes trace { from { stroke-dashoffset: 100; } to { stroke-dashoffset: 0; } }
    `, controlStyles];
  }
}

if (!customElements.get("mtsw-sos-settings")) {
  customElements.define("mtsw-sos-settings", MtswSosSettings);
}

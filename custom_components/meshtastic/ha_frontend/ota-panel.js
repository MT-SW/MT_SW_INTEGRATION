/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Ustawienia → Zaawansowane: aktualizacja firmware radia z ESP32 przez Wi-Fi albo Bluetooth
 * (jak w aplikacji) oraz czasowe odłączenie integracji od radia, np. żeby zrobić OTA inną aplikacją.
 */

import { share } from "./shared-prefs.js";
import "./components.js";
import { deviceImageUrl, deviceImageFailed, deviceByTarget, deviceArchitecture, deviceModels, hasDeviceModel, addReleaseFiles } from "./device-images.js";
import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { controlStyles } from "./styles.js";
import { pickVersion } from "./release-boards.js";

const TEXT = {
  pl: {
    title: "Firmware (OTA)",
    intro: "Aktualizacja firmware radia podłączonego do Home Assistanta oraz czasowe odłączenie integracji od radia.",
    no_gateway: "Brak połączonej bramki.",
    pause_title: "Odłączenie od radia",
    pause_help:
      "Na wybrany czas integracja zamyka połączenie z radiem i go nie wznawia — radio jest wtedy wolne dla innej aplikacji (np. do aktualizacji OTA telefonem). Po upływie czasu integracja łączy się sama.",
    pause_active: "Integracja jest odłączona. Wróci za {s}.",
    pause_idle: "Integracja jest połączona z radiem.",
    pause_down: "Brak połączenia z radiem.",
    minutes: "{n} min",
    resume: "Połącz teraz",
    ota_title: "Aktualizacja firmware",
    ota_help:
      "Działa dla radia z ESP32 (np. Heltec V3, T-Beam, T-Deck…). Potrzebny jest zwykły plik firmware-…-wersja.bin dokładnie dla Twojej płytki (nie „factory”). Przy Wi-Fi radio musi mieć zapisane dane sieci Wi-Fi, przy Bluetooth musi być w zasięgu Bluetooth serwera Home Assistanta. Dla radia nRF52 (RAK4631, T-Echo…) wybierz „nRF52 (DFU)” i wyślij paczkę DFU (plik …-ota.zip) — wszystko idzie przez Bluetooth, radio musi być w zasięgu Bluetooth serwera Home Assistanta, a w polu poniżej podaj jego adres BLE.",
    files: "Pliki firmware na serwerze",
    no_files: "Brak plików. Wyślij plik albo pobierz go z adresu.",
    upload: "Wyślij plik (.bin lub .zip)",
    fetch: "Pobierz z adresu (https://…)",
    fetch_btn: "Pobierz",
    delete: "Usuń",
    mode: "Sposób",
    mode_wifi: "Wi-Fi",
    mode_ble: "Bluetooth",
    mode_dfu: "nRF52 (DFU)",
    address_wifi: "Adres IP radia w trybie OTA (puste = wykryj automatycznie)",
    address_ble: "Adres BLE radia (AA:BB:CC:DD:EE:FF)",
    start: "Rozpocznij aktualizację",
    confirm:
      "Zaczynam aktualizację firmware z pliku {f}.\n\nPlik musi być dokładnie dla tej płytki. Podczas aktualizacji radio jest niedostępne kilka minut, a integracja się od niego odłącza. Nie wyłączaj radia ani serwera.\n\nKontynuować?",
    running: "Trwa aktualizacja",
    done: "Zakończono",
    failed: "Błąd",
    op_failed: "Nie udało się. Szczegóły są w logu.",
    state_idle: "",
    uploading_file: "Wysyłam plik na serwer…",
    saved: "Zapisano plik {f}.",
    busy: "Pracuję…",
    select_file: "Wybierz plik.",
  },
  en: {
    title: "Firmware (OTA)",
    intro: "Update the firmware of the radio connected to Home Assistant, and temporarily disconnect the integration from the radio.",
    no_gateway: "No connected gateway.",
    pause_title: "Disconnect from the radio",
    pause_help:
      "For the chosen time the integration closes its connection to the radio and does not reopen it — the radio is then free for another app (e.g. an OTA update from your phone). When the time is up the integration reconnects by itself.",
    pause_active: "The integration is disconnected. It will be back in {s}.",
    pause_idle: "The integration is connected to the radio.",
    pause_down: "No connection to the radio.",
    minutes: "{n} min",
    resume: "Reconnect now",
    ota_title: "Firmware update",
    ota_help:
      "Works for ESP32 radios (e.g. Heltec V3, T-Beam, T-Deck…). You need the plain firmware-…-version.bin for exactly your board (not “factory”). For Wi-Fi the radio must have its Wi-Fi network saved; for Bluetooth it must be within the Bluetooth range of the Home Assistant server. For nRF52 radios (RAK4631, T-Echo…) choose “nRF52 (DFU)” and upload the DFU package (…-ota.zip) — everything goes over Bluetooth, the radio must be within Bluetooth range of the Home Assistant server, and you enter its BLE address below.",
    files: "Firmware files on the server",
    no_files: "No files. Upload one or fetch it from a URL.",
    upload: "Upload a file (.bin or .zip)",
    fetch: "Fetch from URL (https://…)",
    fetch_btn: "Fetch",
    delete: "Delete",
    mode: "Method",
    mode_wifi: "Wi-Fi",
    mode_ble: "Bluetooth",
    mode_dfu: "nRF52 (DFU)",
    address_wifi: "Radio IP address in OTA mode (empty = detect automatically)",
    address_ble: "Radio BLE address (AA:BB:CC:DD:EE:FF)",
    start: "Start the update",
    confirm:
      "Starting a firmware update from file {f}.\n\nThe file must be exactly for this board. During the update the radio is unavailable for a few minutes and the integration disconnects from it. Do not power off the radio or the server.\n\nContinue?",
    running: "Update in progress",
    done: "Finished",
    failed: "Error",
    op_failed: "It did not work. Details are in the log.",
    state_idle: "",
    uploading_file: "Uploading the file to the server…",
    saved: "Saved file {f}.",
    busy: "Working…",
    select_file: "Select a file.",
  },
};

/* Sam numer z trzech liczb, bez dopisków; nazwa bez numeru zostaje, jaka jest. */
const shortVersion = (v) => (String(v || "").match(/\d+\.\d+\.\d+/) || [String(v || "").replace("firmware-", "")])[0];

class MeshSettingsOta extends LitElement {
  static get properties() {
    return {
      hass: { attribute: false },
      wsCommand: { type: Object },
      _status: { type: Object, state: true },
      _file: { type: String, state: true },
      _mode: { type: String, state: true },
      _address: { type: String, state: true },
      _url: { type: String, state: true },
      _cat: { type: Object, state: true },
      _channel: { state: true },
      _other: { state: true },
      _advanced: { state: true },
      _wipe: { state: true },
      _ownFile: { state: true },
      _autoBackup: { state: true },
      _autoRestore: { state: true },
      _backupTs: { state: true },
      _usbReleases: { state: true },
      _usbVersion: { state: true },
      _usbFile: { state: true },
      _busy: { type: String, state: true },
      _error: { type: String, state: true },
      _notice: { type: String, state: true },
    };
  }

  constructor() {
    super();
    this._status = null;
    this._file = "";
    this._mode = "wifi";
    this._address = "";
    this._url = "";
    this._cat = { source: "ours", versions: null, version: "", files: [], model: "", file: "" };
    this._channel = "stable";
    this._other = false;
    this._advanced = false;
    this._wipe = false;
    this._ownFile = false;
    this._autoBackup = localStorage.getItem("mtsw-ota-backup") !== "0";
    this._autoRestore = localStorage.getItem("mtsw-ota-restore") === "1";
    this._backupTs = null;
    this._busy = "";
    this._error = "";
    this._notice = "";
    this._timer = null;
  }

  connectedCallback() {
    super.connectedCallback();
    this._refresh().then(() => {
      this._catalog({});
      this._backup("info");
    });
    this._schedule();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearTimeout(this._timer);
    this._timer = null;
  }

  _schedule() {
    clearTimeout(this._timer);
    // po zamknięciu zakładki trwające odświeżenie nie może uruchomić zegara od nowa
    if (!this.isConnected) {
      return;
    }
    const running = this._status?.job?.running || this._status?.radio_usb === "running";
    const paused = this._status?.link?.paused;
    this._timer = setTimeout(async () => {
      await this._refresh();
      this._schedule();
    }, running ? 1500 : paused ? 5000 : 10000);
  }

  _tr(key, vars = {}) {
    const lang = String(this.hass?.language || "pl").toLowerCase().startsWith("pl") ? "pl" : "en";
    let text = TEXT[lang][key] ?? TEXT.pl[key] ?? key;
    for (const [name, value] of Object.entries(vars)) {
      text = text.replace(`{${name}}`, value);
    }
    return text;
  }

  /* Polecenia idą przez most ustawień (jak reszta zakładek); błąd wraca jako { ok: false, error }. */
  async _ws(type, extra = {}) {
    const result = await this.wsCommand(`meshtastic_ui/${type}`, extra);
    if (!result || result.ok === false) {
      throw new Error((result && result.error) || "Brak odpowiedzi");
    }
    return result;
  }

  async _refresh() {
    if (!this.hass || !this.wsCommand) {
      return;
    }
    try {
      this._status = await this._ws("ota_status");
      if (this._status.radio_usb) this._loadUsbReleases();
      if (!this._file && this._status.files?.length) {
        this._file = this._status.files[0].name;
      }
      if (this._status.connection_type === "bluetooth" && this._mode === "wifi" && !this._touchedMode) {
        this._mode = "ble";
      }
    } catch (err) {
      console.warn("MT_SW: stan OTA", err);
    }
  }

  async _act(label, fn) {
    if (this._busy) {
      return;
    }
    this._busy = label;
    this._error = "";
    this._notice = "";
    try {
      await fn();
    } catch (err) {
      console.error("MT_SW: aktualizacja radia", err);
      this._error = this._tr("op_failed");
    } finally {
      this._busy = "";
      await this._refresh();
      this._schedule();
    }
  }

  _pause(minutes) {
    return this._act("pause", () => this._ws("link_pause", { minutes }));
  }

  _resume() {
    return this._act("resume", () => this._ws("link_resume"));
  }

  _tx(pl, en) {
    return ((this.hass && this.hass.language) || "pl").startsWith("pl") ? pl : en;
  }

  /* Lista wydań: źródło → wersja → plik dla modelu; pobranie z kontrolą sumy po stronie HA. */
  async _catalog(patch) {
    // stary plik nie może zostać wybrany, gdy nowa lista jest pusta albo się nie pobierze
    this._cat = { ...this._cat, ...patch, files: [], file: "" };
    if ("source" in patch) this._cat.versions = null;
    this._loadUsbReleases();
    // zmiana w trakcie pobierania: trwające pobieranie powtórzy się z nowym wyborem
    if (this._busy === "catalog") {
      this._catalogAgain = true;
      return;
    }
    await this._act("catalog", async () => {
      do {
        this._catalogAgain = false;
        await this._loadCatalog();
      } while (this._catalogAgain);
    });
  }

  async _loadCatalog() {
    const { source } = this._cat;
    if (!this._cat.versions) {
      const res = await this._ws("ota_catalog", { source });
      if (this._catalogAgain) return;
      this._cat = { ...this._cat, versions: res.versions, version: "" };
      addReleaseFiles(res.versions.flatMap((v) => v.files || []), this._status?.device?.pio_env);
    }
    // wersji wycofanej nie ma już na liście, więc zastępuje ją najnowsza
    const version = pickVersion(this._versions, this._cat.version);
    this._cat = { ...this._cat, version, files: [], file: "" };
    if (!version) return;
    const res = await this._ws("ota_catalog", { source, version });
    if (this._catalogAgain) return;
    addReleaseFiles(res.files.map((f) => f.name), this._status?.device?.pio_env);
    const own = this._norm(this._status?.device?.pio_env);
    const wanted = this._picksModel ? this._cat.model || (this._other ? "" : own) : own;
    const match = res.files.find((f) => this._norm(this._model(f.name)) === wanted);
    this._cat = { ...this._cat, files: res.files, file: match?.name || "" };
  }

  get _versions() {
    // nasze wydania mają jeden kanał (jak w aplikacji)
    const all = this._cat.versions || [];
    return this._cat.source === "ours" ? all : all.filter((v) => v.alpha === (this._channel === "alpha"));
  }

  /* Jak w aplikacji: model wybiera się przy naszym oprogramowaniu i przy innym urządzeniu; oryginalne idzie
     na model podłączonego radia. */
  get _picksModel() {
    return this._other || this._cat.source === "ours";
  }

  _model(file) {
    return file.replace(/^(MT_SW_)?firmware-/i, "").replace(/-\d+\.\d+\.\d+.*$|\.(bin|zip)$/i, "");
  }

  _norm(value) {
    return String(value || "").toLowerCase().replace(/_/g, "-");
  }

  _setChannel(channel) {
    this._channel = channel;
    this._error = "";
    // każdy kanał dostaje świeżą listę i swoją najnowszą wersję, także starszą niż w drugim
    if (channel !== "local") this._catalog({ versions: null, version: "" });
  }

  async _backup(action) {
    if (!this.wsCommand) return;
    if (action === "restore" && !window.confirm(this._tx(
      "Wgrać zapisane nazwy, ustawienia, kanały i klucze do podłączonego urządzenia? Może się ono uruchomić ponownie.",
      "Load the saved names, settings, channels and keys into the connected device? It may restart."))) return;
    try {
      const result = await this._ws("device_backup", { action });
      this._backupTs = result.last;
      if (action !== "info") this._notice = action === "save" ? this._tx("Kopia zapisana.", "Backup saved.") : this._tx("Ustawienia przywrócone.", "Settings restored.");
    } catch (err) {
      console.error("MT_SW: kopia ustawień", err);
      if (action !== "info") this._error = this._tr("op_failed");
    }
  }

  _remember(key, field, value) {
    this[field] = value;
    localStorage.setItem(key, value ? "1" : "0");
    share(key);
  }

  _fetchUrl() {
    return this._act("fetch", async () => {
      const result = await this._ws("ota_fetch", { url: this._url.trim() });
      this._file = result.name;
      this._url = "";
      this._notice = this._tr("saved", { f: result.name });
    });
  }

  _delete(name) {
    return this._act("delete", async () => {
      await this._ws("ota_delete", { file: name });
      if (this._file === name) {
        this._file = "";
      }
    });
  }

  async _onFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    await this._act("upload", async () => {
      this._notice = this._tr("uploading_file");
      const response = await this.hass.fetchWithAuth(
        `/api/meshtastic/ota_upload?name=${encodeURIComponent(file.name)}`,
        { method: "POST", body: await file.arrayBuffer(), headers: { "Content-Type": "application/octet-stream" } }
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.message || `HTTP ${response.status}`);
      }
      this._file = body.name;
      this._notice = this._tr("saved", { f: body.name });
    });
  }

  /* Radio na USB (dodatek MT_SW_Radio_USB): programy na Linuksa zamiast plików dla płytek. */
  async _loadUsbReleases() {
    if (this._usbReleases) return;
    this._usbReleases = [];
    try {
      this._usbReleases = (await this._ws("radio_usb_releases")).releases;
    } catch (err) {
      console.error("MT_SW: lista wersji radia USB", err);
    }
  }

  /* Podłączone radio na USB (dodatek MT_SW_Radio_USB) korzysta z tych samych pól co płytki. */
  get _usb() {
    return this._usbConnected || (this._picksModel && this._usbOffered && this._cat.model === "usb-radio");
  }

  /* Przy naszym oprogramowaniu radio na USB jest na liście dopiero, gdy któreś wydanie ma dla niego plik. */
  get _usbOffered() {
    return this._channel === "local" || this._cat.source !== "ours" || (this._usbReleases || []).some((r) => r.id === "ours");
  }

  get _usbConnected() {
    return Boolean(this._status?.radio_usb) && !this._other;
  }

  /* Wersje dla radia na USB przy obecnym źródle i kanale: [identyfikator, opis]. */
  get _usbList() {
    const releases = this._usbReleases || [];
    const pick = (id) => releases.filter((r) => r.id === id).map((r) => [r.id, r.version]);
    if (this._cat.source === "ours") return pick("ours");
    if (this._channel === "alpha") return pick("alpha");
    return [...pick("beta"), ["stable", `2.7.26 (${this._tx("wbudowana, zalecana", "built in, recommended")})`]];
  }

  get _usbChoice() {
    const list = this._usbList;
    return list.some(([id]) => id === this._usbVersion) ? this._usbVersion : list[0]?.[0] || "";
  }

  async _startUsb() {
    const local = this._channel === "local";
    const version = local ? "file" : this._usbChoice;
    const file = this._usbFile;
    if (local ? !file : !version) {
      this._error = this._tr("select_file");
      return;
    }
    const name = local ? file.name : this._usbList.find(([id]) => id === version)[1];
    if (!window.confirm(this._tx(
      `Uruchomić radio ponownie z wersją: ${name}? Przez kilka minut będzie niedostępne.`,
      `Restart the radio with: ${name}? It will be unavailable for a few minutes.`))) return;
    if (this._autoBackup) await this._backup("save");
    await this._act("start", async () => {
      const extra = { version };
      if (local) {
        this._notice = this._tr("uploading_file");
        const form = new FormData();
        form.append("file", file);
        const response = await this.hass.fetchWithAuth("/api/file_upload", { method: "POST", body: form });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        extra.file_id = (await response.json()).file_id;
      }
      await this._ws("radio_usb_firmware", extra);
      this._notice = "";
    });
  }

  /* Jedno ostrzeżenie dla własnego pliku, dla płytek i radia na USB; wydania z listy idą bez niego. */
  _renderOwnFile() {
    const usb = this._usb;
    return html`
      ${this._switch(usb ? this._tx("Własny plik", "Own file") : this._tx("Własny plik (bez sprawdzania nazwy)", "Own file (no name check)"),
        usb ? this._tx("Wgraj własny program radia. Używaj tylko programu zbudowanego dla tego komputera.",
            "Load your own radio program. Use only a program built for this computer.")
          : this._tx("Wgraj własny plik bez sprawdzania jego nazwy względem modelu urządzenia. Używaj tylko firmware zbudowanego dla tego urządzenia.",
            "Load your own file without checking its name against the device model. Use only firmware built for this device."),
        this._ownFile, (v) => (this._ownFile = v))}
      ${this._ownFile ? this._card(this._tx("Ryzyko: plik niesprawdzony", "Risk: unverified file"), html`<p>${usb
        ? this._tx("Wgrywanie własnego pliku jest ryzykowne i odbywa się na Twoją odpowiedzialność. Zły program może sprawić, że radio przestanie działać, dopóki nie wrócisz do innej wersji.",
          "Loading your own file is risky and at your own responsibility. A wrong program can stop the radio from working until you go back to another version.")
        : this._tx("Wgrywanie własnego pliku jest ryzykowne i odbywa się na Twoją odpowiedzialność. Firmware dla innej płytki może sprawić, że urządzenie przestanie się uruchamiać, a naprawa będzie wymagać kabla.",
          "Loading your own file is risky and at your own responsibility. Firmware built for another board can stop the device from booting; repairing it may need a cable.")}</p>`, "danger") : ""}
    `;
  }

  _renderUsbState() {
    const state = this._status?.radio_usb;
    if (state === "running") return html`<div class="job">${this._tx("Uruchamiam radio z wybraną wersją…", "Starting the radio with the chosen version…")}<progress></progress></div>`;
    if (state === "done") return html`<div class="job ok">${this._tx("Radio działa na wybranej wersji.", "The radio runs the chosen version.")}</div>`;
    if (state === "error") return html`<div class="job err">${this._tx("Radio nie ruszyło. Szczegóły są w logu dodatku.", "The radio did not start. See the app log.")}</div>`;
    return "";
  }

  _start() {
    if (this._usb) return this._startUsb();
    const local = this._channel === "local";
    const file = local ? this._file : this._cat.file;
    if (!file) {
      this._error = this._tr("select_file");
      return undefined;
    }
    const own = this._norm(this._status?.device?.pio_env);
    if (local && !this._other && !this._ownFile && own && !this._norm(file).includes(own)) {
      this._error = this._tx("Nazwa pliku nie pasuje do modelu urządzenia. Włącz „Własny plik”, jeśli na pewno jest właściwy.",
        "The file name does not match the device model. Turn on “Own file” if you are sure it is right.");
      return undefined;
    }
    const zip = file.toLowerCase().endsWith(".zip");
    if (zip) this._mode = "dfu";
    const wipe = this._wipe && !this._other;
    const question = wipe
      ? this._tx("Urządzenie zostanie również skasowane — wszystkie ustawienia, kanały i klucze zostaną utracone. Skasować i zaktualizować?",
        "The device will also be erased — all settings, channels and keys will be lost. Erase and update?")
      : this._tr("confirm", { f: file });
    if (!window.confirm(question)) return undefined;
    return this._act("start", async () => {
      if (!local) {
        const { source, version } = this._cat;
        this._file = (await this._ws("ota_catalog", { source, version, file })).name;
      }
      await this._ws("ota_start", {
        file: this._file,
        mode: this._mode,
        address: this._address.trim(),
        other: this._other,
        backup: this._autoBackup && !this._other,
        wipe,
        restore: wipe && this._autoRestore,
      });
    });
  }

  _remaining(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return m ? `${m} min ${s} s` : `${s} s`;
  }

  _renderPause() {
    const link = this._status?.link;
    const busy = Boolean(this._busy);
    let state = this._tr("pause_idle");
    if (link?.paused) {
      state = this._tr("pause_active", { s: this._remaining(link.remaining) });
    } else if (link && !link.up) {
      state = this._tr("pause_down");
    }
    return html`
      <div class="card">
        <h4>${this._tr("pause_title")}</h4>
        <p class="help">${this._tr("pause_help")}</p>
        <p class="state">${state}</p>
        <div class="row">
          ${[5, 10, 15, 30].map(
            (n) => html`<button ?disabled=${busy || this._status?.job?.running} @click=${() => this._pause(n)}>
              ${this._tr("minutes", { n })}
            </button>`
          )}
          ${link?.paused
            ? html`<button class="primary" ?disabled=${busy} @click=${() => this._resume()}>${this._tr("resume")}</button>`
            : ""}
        </div>
      </div>
    `;
  }

  _renderJob() {
    const job = this._status?.job;
    if (!job || job.state === "idle") {
      return "";
    }
    const title = job.running ? this._tr("running") : job.state === "done" ? this._tr("done") : this._tr("failed");
    return html`
      <div class="job ${job.state === "error" ? "err" : job.state === "done" ? "ok" : ""}">
        <strong>${title}</strong>${job.file ? html` — ${job.file}` : ""}${job.address ? html` (${job.address})` : ""}
        <div>${job.message}</div>
        ${job.running || job.state === "done"
          ? html`<progress max="1" .value=${job.progress}></progress>`
          : ""}
      </div>
    `;
  }

  _segments(items, value, pick, off = []) {
    return html`<div class="segments">
      ${items.map(([id, label]) => html`<button class=${id === value ? "on" : ""} ?disabled=${off.includes(id)} @click=${() => pick(id)}>${id === value ? "✓ " : ""}${label}</button>`)}
    </div>`;
  }

  _switch(label, description, checked, change) {
    return html`<mesh-toggle .label=${label} .description=${description} .checked=${checked}
      @change=${(e) => change(e.detail.checked)}></mesh-toggle>`;
  }

  _card(title, body, kind = "") {
    return html`<div class="card ${kind}">${title ? html`<h4>${title}</h4>` : ""}${body}</div>`;
  }

  /* Prosty zapis opisu wydania: nagłówki, punkty, odnośniki; reszta jako zwykłe akapity. */
  _notes(text) {
    const inline = (line) => line.replace(/\*\*|`|<[^>]+>/g, "").split(/(https:\/\/[^\s)]+)/).map((part, i) =>
      i % 2 ? html`<a href=${part} target="_blank" rel="noopener noreferrer">${part}</a>` : part);
    return text.split(/\r?\n/).filter((l) => l.trim() && !/^\s*(---|<!--)/.test(l)).map((line) => {
      if (/^#{1,6}\s/.test(line)) return html`<h5>${inline(line.replace(/^#+\s*/, ""))}</h5>`;
      if (/^\s*[-*•]\s/.test(line)) return html`<p class="bullet">${inline(line.replace(/^\s*[-*•]\s*/, ""))}</p>`;
      return html`<p>${inline(line.replace(/^>\s*/, ""))}</p>`;
    });
  }

  _header() {
    const device = this._status?.device || {};
    // wydania mają nazwy typu „v2”, więc numer bierzemy z nazwy pliku dla modelu
    const tag = this._cat.version.replace("firmware-", "");
    const version = (this._cat.file.match(/\d+\.\d+\.\d+/) || tag.match(/\d+\.\d+\.\d+/) || [""])[0];
    const number = (v) => (String(v).match(/(\d+)\.(\d+)\.(\d+)/) || []).slice(1).map(Number);
    // jak w aplikacji: po ręcznym wyborze modelu góra ekranu pokazuje wybrane urządzenie
    const picked = this._channel === "local" || !this._picksModel ? "" : this._cat.model;
    const manual = Boolean(picked) && this._norm(picked) !== this._norm(device.pio_env);
    const target = manual ? picked : device.pio_env;
    const shown = target ? deviceByTarget(target) : null;
    const running = device.firmware ? shortVersion(device.firmware) : "";
    // nasze wydanie nazywamy jak na liście, np. „v2(2.8.2)”; porównujemy po trzech liczbach
    const label = this._cat.source === "ours" ? this._versions.find((v) => v.name === this._cat.version)?.label || this._cat.version : version;
    let state = "";
    if (this._channel === "local") state = this._tx("Źródło: Plik lokalny", "Source: Local file");
    else if (!this._usb && version && running) {
      const [mine, theirs] = [number(running), number(version)];
      const diff = mine.map((n, i) => (theirs[i] || 0) - n).find((d) => d) || 0;
      state = diff < 0
        ? this._tx(`Wersja ${label} jest starsza niż to oprogramowanie`, `Version ${label} is older than this firmware`)
        : version === running ? this._tx("Masz tę wersję", "You have this version")
          : this._tx(`Dostępna wersja ${label}`, `Version ${label} available`);
    }
    return html`<div class="card head">
      ${this._renderDevicePicture(manual || this._other ? "" : device.model, shown)}
      <div class="name">${this._usb ? this._tx("Radio na USB", "USB radio") : shown?.name || device.model || "—"}</div>
      <div>${this._tx("Wersja oprogramowania", "Firmware version")} ${running || "—"}</div>
      <div class="gold">${state}</div>
      <button class="link" @click=${() => { this._advanced = !this._advanced; }}>
        ${this._tx("Zaawansowane", "Advanced")} ${this._advanced ? "▴" : "▾"}
      </button>
    </div>`;
  }

  /* Jak w aplikacji na ekranie aktualizacji: sama większa płytka, bez kółka i powiększania. */
  _renderDevicePicture(model, shown) {
    // jak w aplikacji: cel kompilacji rozróżnia płytki o wspólnym modelu; zwykły widok bez „-duzy”
    const src = !shown?.known && hasDeviceModel(model) ? deviceImageUrl(model) : shown?.image;
    return src
      ? html`<img class="device-picture" src=${src} alt=${shown?.name || model} @error=${deviceImageFailed} />`
      : html`<ha-icon icon="mdi:chip"></ha-icon>`;
  }

  _renderAdvanced(busy) {
    const files = this._status?.files || [];
    if (this._usb) return this._renderPause();
    return html`
      ${this._renderPause()}
      ${this._card(this._tr("mode"), html`
        ${this._segments([["wifi", "Wi-Fi"], ["ble", "Bluetooth"], ["dfu", "nRF52 DFU"]], this._mode, (m) => { this._mode = m; this._touchedMode = true; })}
        <input class="field" placeholder=${this._mode === "wifi" ? this._tr("address_wifi") : this._tr("address_ble")}
          .value=${this._address} @input=${(e) => (this._address = e.target.value)} />
      `)}
      ${this._card(this._tr("files"), html`
        ${files.length
          ? files.map((f) => html`<div class="file">
              <span>${f.name} <small>(${Math.round(f.size / 1024)} kB)</small></span>
              <button ?disabled=${busy} @click=${() => this._delete(f.name)}>${this._tr("delete")}</button>
            </div>`)
          : html`<p class="help">${this._tr("no_files")}</p>`}
        <div class="row">
          <input class="field grow" placeholder=${this._tr("fetch")} .value=${this._url} @input=${(e) => (this._url = e.target.value)} />
          <button ?disabled=${busy || !this._url.trim()} @click=${() => this._fetchUrl()}>${this._tr("fetch_btn")}</button>
        </div>
      `)}
    `;
  }

  _renderOta() {
    const usb = this._usb;
    const busy = Boolean(this._busy) || Boolean(this._status?.job?.running) || this._status?.radio_usb === "running";
    const files = this._status?.files || [];
    const local = this._channel === "local";
    const c = this._cat;
    const own = this._norm(this._status?.device?.pio_env);
    const groups = local || !this._picksModel ? [] : deviceModels(this._other ? "" : deviceArchitecture(own));
    const current = c.model || (this._other ? "" : own);
    const notes = this._versions.find((v) => v.name === c.version)?.notes;
    const tcp = this._status?.connection_type === "tcp";
    return html`
      ${this._header()}
      ${this._advanced ? this._renderAdvanced(busy) : ""}
      ${this._segments([["stable", this._tx("Stabilna", "Stable")], ["alpha", "Alpha"], ["local", this._tx("Plik lokalny", "Local file")]], c.source === "ours" && !local ? "stable" : this._channel,
        (v) => this._setChannel(v), c.source === "ours" ? ["alpha"] : [])}
      ${this._segments([["original", this._tx("Oryginalne", "Original")], ["ours", this._tx("Nasze MT_SW", "Our MT_SW")]], local ? "" : c.source, (source) => {
        if (local || source === "ours") this._channel = "stable";
        this._catalog({ source, version: "" });
      })}
      ${this._segments([[false, this._tx("Podłączone urządzenie", "Connected device")], [true, this._tx("Inne urządzenie", "Other device")]], this._other, (v) => {
        this._other = v;
        this._address = "";
        this._catalog({ model: "" });
      })}
      ${this._other && !usb
        ? this._card(this._tx("Inne urządzenie", "Other device"), html`
            <p class="help">${this._tx("Urządzenie musi już czekać w trybie aktualizacji. Wybierz sposób i podaj jego adres.",
              "The device must already be waiting in update mode. Choose the way and give its address.")}</p>
            ${this._segments([["wifi", "Wi-Fi"], ["ble", "Bluetooth"], ["dfu", "nRF52 DFU"]], this._mode, (m) => { this._mode = m; this._touchedMode = true; })}
            <input class="field" placeholder=${this._mode === "wifi" ? this._tr("address_wifi") : this._tr("address_ble")}
              .value=${this._address} @input=${(e) => (this._address = e.target.value)} />`)
        : ""}
      ${this._card("", html`<p>${this._tx("MT_SW_FIRMWARE zainstalujesz tutaj: wybierz wersję z listy albo pobierz plik z naszego repozytorium z linku poniżej i wgraj go jako plik lokalny.",
        "Install MT_SW_FIRMWARE here: pick a version from the list, or download a file from our repository and load it as a local file.")}</p>
        <a href="https://github.com/MT-SW/MT_SW_FIRMWARE/releases" target="_blank" rel="noopener noreferrer">github.com/MT-SW/MT_SW_FIRMWARE/releases</a>`)}
      ${usb && !this._usbConnected ? this._card("", html`<p class="help">${this._tx(
          "Nie masz teraz wybranego radia na USB, więc można tylko przejrzeć wersje. Dodaj je w Ustawienia → Urządzenia i usługi → Dodaj integrację → Radio na USB.",
          "No USB radio is selected now, so you can only browse the versions. Add it in Settings → Devices & services → Add integration → USB radio.")}</p>`) : ""}
      ${usb
        ? local
          ? html`<p class="help">${this._tx("Program na Linuksa: paczka .deb albo program meshtasticd. Plik .bin na płytki tu nie zadziała.",
              "A Linux program: a .deb package or the meshtasticd program. A .bin file for boards will not work here.")}</p>
              ${this._renderOwnFile()}
              ${this._usbFile ? this._card("", html`<p>${this._usbFile.name}</p>`) : ""}`
          : html`<div class="row two">
              <label class="select">${this._tx("Model urządzenia", "Device model")}
                <select ?disabled=${busy || this._usbConnected} @change=${(e) => {
                  const model = e.target.value;
                  const file = c.files.find((f) => this._norm(this._model(f.name)) === model)?.name || "";
                  this._cat = { ...c, model, file };
                }}>
                  <option value="usb-radio" selected>${this._tx("Radio na USB", "USB radio")}</option>
                  ${this._usbConnected ? "" : groups.map(([brand, list]) => html`<optgroup label=${brand}>
                    ${list.map((m) => html`<option value=${m.target}>${m.name}</option>`)}
                  </optgroup>`)}
                </select>
              </label>
              <label class="select">${this._tx("Wersja firmware", "Firmware version")}
                <select ?disabled=${busy} @change=${(e) => (this._usbVersion = e.target.value)}>
                  ${this._usbList.length ? "" : html`<option>—</option>`}
                  ${this._usbList.map(([id, label]) => html`<option value=${id} ?selected=${id === this._usbChoice}>${label}</option>`)}
                </select>
              </label>
            </div>
            ${this._usbList.length ? "" : html`<p class="help">${this._tx("W tym źródle nie ma jeszcze pliku dla radia na USB.", "This source has no file for the USB radio yet.")}</p>`}`
        : local
        ? html`
            ${this._card(this._tx("ESP32: najpierw wgraj pełny plik (-full.bin)", "ESP32: flash the full file (-full.bin) first"), html`<p class="help">${this._tx(
              "Aktualizacja przez Wi-Fi działa na ESP32 dopiero po jednorazowym wgraniu pełnego pliku (-full.bin) przez stronę internetową (flasher). UWAGA: ten plik kasuje wszystkie ustawienia, więc najpierw zrób kopię. Jeśli oryginalne oprogramowanie było wgrane przez flasher z wymazaniem, masz to już załatwione.",
              "Wi-Fi updates on ESP32 work only after flashing the full file (-full.bin) once through a web flasher. It erases all settings, so make a backup first. If you flashed the original firmware with the web flasher using erase, you are already set.")}</p>`)}
            ${this._renderOwnFile()}
            ${files.map((f) => html`<label class="file card">
              <input type="radio" name="fw" .checked=${this._file === f.name} @change=${() => (this._file = f.name)} />
              <span>${f.name}</span>
            </label>`)}
          `
        : html`<div class="row two">
            ${this._picksModel ? html`<label class="select">${this._tx("Model urządzenia", "Device model")}
              <select ?disabled=${busy} @change=${(e) => {
                const model = e.target.value;
                const file = c.files.find((f) => this._norm(this._model(f.name)) === model)?.name || "";
                this._cat = { ...c, model, file };
                if (model === "usb-radio") this._loadUsbReleases();
              }}>
                <option value="" ?selected=${!current}>${this._tx("Wybierz model", "Pick a model")}</option>
                ${this._usbOffered ? html`<option value="usb-radio" ?selected=${current === "usb-radio"}>${this._tx("Radio na USB", "USB radio")}</option>` : ""}
                ${groups.map(([brand, list]) => html`<optgroup label=${brand}>
                  ${list.map((m) => html`<option value=${m.target} ?selected=${m.target === current}>${m.name}</option>`)}
                </optgroup>`)}
              </select>
            </label>` : ""}
            <label class="select">${this._tx("Wersja firmware", "Firmware version")}
              <select ?disabled=${busy} @change=${(e) => this._catalog({ version: e.target.value })}>
                ${this._versions.length ? "" : html`<option>${this._busy ? this._tx("Wczytywanie…", "Loading…") : "—"}</option>`}
                ${this._versions.map((v) => html`<option value=${v.name} ?selected=${v.name === c.version}>${c.source === "ours" ? v.label || v.name : shortVersion(v.name)}</option>`)}
              </select>
            </label>
          </div>
          ${current || !this._picksModel ? (c.files.length && !c.file && !busy
            ? html`<p class="help">${this._tx("W tej wersji nie ma pliku dla tego urządzenia.", "This version has no file for this device.")}</p>` : "") : ""}`}
      ${this._other ? "" : html`
        ${usb ? "" : tcp
          ? this._card("", html`<p class="help">${this._tx("Kasowanie podczas aktualizacji jest niedostępne przy połączeniu przez sieć — usunęłoby Wi-Fi w radiu.",
              "Erasing during the update is not available over the network — it would remove Wi-Fi from the radio.")}</p>`)
          : this._switch(this._tx("Wykasuj urządzenie podczas aktualizacji", "Erase the device during the update"),
              this._tx("Przywraca ustawienia fabryczne po aktualizacji. Wszystkie ustawienia zostaną usunięte.", "Restores factory settings after the update. All settings are removed."),
              this._wipe, (v) => (this._wipe = v))}
        ${this._card(this._tx("Kopia ustawień urządzenia", "Device settings backup"), html`
          ${this._switch(this._tx("Kopia ustawień przed aktualizacją", "Back up settings before updating"), "", this._autoBackup, (v) => this._remember("mtsw-ota-backup", "_autoBackup", v))}
          ${usb ? "" : this._switch(this._tx("Przywracaj samo po wyczyszczeniu", "Restore automatically after erasing"), "", this._autoRestore, (v) => this._remember("mtsw-ota-restore", "_autoRestore", v))}
          <p>${this._backupTs
            ? `${this._tx("Ostatnia kopia", "Last backup")}: ${new Date(this._backupTs * 1000).toLocaleString()}`
            : this._tx("Nie ma jeszcze kopii tego urządzenia", "No backup of this device yet")}</p>
          <div class="row two">
            <button class="primary" ?disabled=${busy} @click=${() => this._backup("save")}>${this._tx("Zapisz teraz", "Save now")}</button>
            <button ?disabled=${busy || !this._backupTs} @click=${() => this._backup("restore")}>${this._tx("Przywróć ustawienia", "Restore settings")}</button>
          </div>
          <button class="link" @click=${() => this._backupSettings().catch((err) => console.error("MT_SW: plik kopii", err))}>
            ${this._tx("Pobierz ustawienia do pliku", "Download settings to a file")}
          </button>
        `)}
      `}
      ${this._card(this._tx("Przed aktualizacją upewnij się, że:", "Before updating, make sure that:"), html`
        <p class="check">${this._tx("urządzenie jest naładowane albo podłączone do zasilania", "the device is charged or powered")}</p>
        <p class="check">${this._tx("Home Assistant i urządzenie są w tej samej sieci (albo w zasięgu Bluetooth)", "Home Assistant and the device are on the same network (or in Bluetooth range)")}</p>
        <p class="check">${this._tx("Home Assistant będzie włączony do końca aktualizacji", "Home Assistant stays on until the update ends")}</p>
        <p class="help">${this._tx("Urządzenie uruchomi się ponownie kilka razy i połączy się samo po zakończeniu.", "The device restarts a few times and reconnects by itself.")}</p>
      `)}
      ${local
        ? html`<label class="big">${this._tx("Wybierz plik lokalny", "Choose a local file")}
            <input type="file" accept=${usb ? ".deb,application/octet-stream,*" : ".bin,.zip"} ?disabled=${busy} @change=${(e) => {
              if (!usb) return this._onFile(e);
              this._usbFile = e.target.files?.[0] || null;
              e.target.value = "";
              return undefined;
            }} /></label>`
        : ""}
      <button class="big" ?disabled=${busy || (usb && !this._usbConnected) || !(usb ? (local ? this._usbFile && this._ownFile : this._usbChoice) : local ? this._file : c.file)} @click=${() => this._start()}>${this._tx("Aktualizuj", "Update")}</button>
      ${usb ? this._renderUsbState() : this._renderJob()}
      ${!usb && !local && notes ? this._card(this._tx("Informacje o wersji", "Release notes"), html`<div class="notes">${this._notes(notes)}</div>`) : ""}
    `;
  }

  render() {
    return html`
      <div class="wrap">
        <h3>${this._tx("Aktualizacja oprogramowania", "Firmware update")}</h3>
        ${this._busy ? html`<div class="msg">${this._tr("busy")}</div>` : ""}
        ${this._notice ? html`<div class="msg ok">${this._notice}</div>` : ""}
        ${this._error ? html`<div class="msg err">${this._error}</div>` : ""}
        ${this._renderOta()}
      </div>
    `;
  }

  static get styles() {
    return [css`
      :host { display: block; }
      .wrap { max-width: 640px; margin: 0 auto; padding: 8px 12px 24px; }
      h3 { text-align: center; }
      h4 { margin: 0 0 10px; font-size: 16px; }
      h5 { margin: 14px 0 6px; font-size: 17px; }
      p { margin: 6px 0; }
      a { color: var(--primary-color); word-break: break-all; }
      .card {
        display: block; border: 1px solid var(--divider-color); border-radius: 22px; padding: 16px; margin-bottom: 12px;
        background: var(--card-background-color); box-shadow: 0 3px 10px rgba(0, 0, 0, 0.3);
      }
      .card.danger { background: rgba(219, 68, 55, 0.18); border-color: var(--error-color, #db4437); }
      mesh-toggle { margin-bottom: 12px; }
      .head { text-align: center; }
      .head ha-icon { --mdc-icon-size: 48px; color: var(--secondary-text-color); }
      .head .device-picture { display: block; margin: 0 auto 12px; width: 96px; height: 96px; object-fit: contain; }
      .name { font-size: 22px; font-weight: 600; margin: 8px 0 2px; }
      .gold { color: var(--primary-color); font-weight: 600; margin-top: 4px; }
      .help { font-size: 13px; color: var(--secondary-text-color); }
      .state { font-weight: 600; }
      .check::before { content: "✓ "; color: var(--primary-color); font-weight: 700; }
      .segments { display: flex; margin-bottom: 12px; }
      .segments button { flex: 1; border-radius: 0; border-color: var(--divider-color); color: var(--primary-text-color); }
      .segments button:first-child { border-radius: 24px 0 0 24px; }
      .segments button:last-child { border-radius: 0 24px 24px 0; }
      .segments button.on { border-color: var(--primary-color); color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 14%, transparent); }
      button, .big {
        border: 1px solid var(--primary-color); border-radius: 24px; padding: 11px 14px; background: none;
        color: var(--primary-color); font: 600 14px inherit; cursor: pointer;
      }
      button.primary, .big { background: color-mix(in srgb, var(--primary-color) 14%, transparent); }
      button.link { border: 0; color: var(--primary-text-color); display: block; margin: 8px auto 0; }
      button:disabled { opacity: 0.45; cursor: default; }
      .big { display: block; width: 100%; box-sizing: border-box; padding: 24px; margin-bottom: 12px; text-align: center; }
      .big input { display: none; }
      .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 8px 0; }
      .two > * { flex: 1 1 140px; min-width: 0; }
      .grow { flex: 1 1 200px; }
      .field, .select {
        box-sizing: border-box; border: 1px solid var(--divider-color); border-radius: 22px; padding: 10px 16px;
        background: none; color: var(--primary-text-color); font: inherit;
      }
      .field { width: 100%; }
      .select { display: block; font-size: 12px; color: var(--secondary-text-color); }
      .select select { display: block; width: 100%; border: 0; background: var(--card-background-color); color: var(--primary-text-color); font: inherit; font-size: 15px; }
      .file { display: flex; gap: 10px; align-items: center; }
      .file span { flex: 1; min-width: 0; word-break: break-all; }
      .notes { overflow-wrap: anywhere; }
      .bullet { padding-left: 14px; text-indent: -12px; }
      .bullet::before { content: "• "; }
      .msg { padding: 10px 14px; border-radius: 14px; margin-bottom: 10px; background: var(--secondary-background-color); }
      .msg.ok { color: var(--success-color, #4caf50); }
      .msg.err { color: var(--error-color, #f44336); }
      .job { margin-bottom: 12px; padding: 14px; border: 1px solid var(--divider-color); border-radius: 18px; }
      .job.err { border-color: var(--error-color, #f44336); }
      .job.ok { border-color: var(--success-color, #4caf50); }
      progress { width: 100%; margin-top: 6px; }
    `, controlStyles];
  }
}

if (!customElements.get("mesh-settings-ota")) {
  customElements.define("mesh-settings-ota", MeshSettingsOta);
}

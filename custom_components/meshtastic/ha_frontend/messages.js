/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Zakładka Wiadomości — lista rozmów, wątek i pole nadawania.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { layoutStyles, emptyStateStyles } from "./styles.js";
import { t, formatRelative, formatHops } from "./i18n.js";
import { relayLabel } from "./hops.js";
import { signalValue } from "./signal-quality.js";
import { splitLinks, imageUrls, canEmbed } from "./link-preview.js";
import { preparePhoto } from "./photo.js";
import "./components.js";
import "./image-viewer.js";
import "./message-info.js";
import { PICKER_EMOJI, quickEmoji, rememberEmoji, firstGrapheme, splitReactions } from "./message-tools.js";
import { outgoingStatus, combineStatuses } from "./message-status.js";
import { reassemble, byteLength, splitPartCount, COMPOSER_MAX_BYTES } from "./message-split.js";

/* Co ile odświeżamy widok, żeby wiadomość bez potwierdzenia sama zmieniła się w „limit czasu” (5 min). */
const TICK_MS = 30 * 1000;

class MeshMessagesTab extends LitElement {
  static get properties() {
    return {
      hass: { type: Object },
      entryId: { type: String },
      selectKey: { type: String },
      messages: { type: Array },
      nodes: { type: Array },
      channels: { type: Array },
      _selected: { type: String },
      _draft: { type: String },
      _sending: { type: Boolean },
      _error: { type: String },
      _deleting: { type: Boolean },
      _info: { type: Object },
      _autoImages: { type: Boolean },
      _shownImages: { type: Object },
      _failedImages: { type: Object },
      _pendingPhoto: { type: Object },
      _uploading: { type: Boolean },
      _viewerSrc: { type: String },
      _bar: { type: String },
      _emojiFor: { type: Object },
    };
  }

  constructor() {
    super();
    this.messages = [];
    this.nodes = [];
    this.channels = [];
    this._selected = null;
    this._draft = "";
    this._sending = false;
    this._error = null;
    this._deleting = false;
    this._info = null;
    // Podgląd obrazków z linków (pełna rozdzielczość): domyślnie włączony, bo panel stoi na urządzeniu
    // na stałe podłączonym do sieci. Ustawienie jest w Ustawieniach → Inne → Czat i wspólne dla
    // wszystkich przeglądarek (serwer).
    this._autoImages = true;
    this._pendingPhoto = null; // zdjęcie wybrane, a jeszcze niewysłane (czeka na potwierdzenie)
    this._uploading = false;
    this._viewerSrc = null; // adres zdjęcia otwartego na pełnym ekranie
    this._bar = null; // klucz wiadomości z otwartym paskiem reakcji
    this._emojiFor = null; // wiadomość, dla której otwarte jest okno wyboru emoji
    this._shownImages = new Set(); // obrazki załadowane ręcznie, gdy automatyka jest wyłączona
    this._failedImages = new Set();
    this._settingsRequested = false;
  }

  connectedCallback() {
    super.connectedCallback();
    // Ustawienie zmienia się w Ustawieniach → Inne → Czat, więc czytamy je przy każdym otwarciu zakładki.
    this._settingsRequested = false;
    this._loadUiSettings();
    this._tick = setInterval(() => this.requestUpdate(), TICK_MS);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearInterval(this._tick);
    this._tick = null;
  }

  async _loadUiSettings() {
    if (this._settingsRequested || !this.hass) {
      return;
    }
    this._settingsRequested = true;
    try {
      const result = await this.hass.callWS({ type: "meshtastic/ui_settings" });
      this._autoImages = result.settings.auto_load_images !== false;
    } catch (err) {
      // bez ustawień zostaje wartość domyślna
    }
  }

  _showImage(url) {
    this._shownImages = new Set([...this._shownImages, url]);
  }

  _imageFailed(url) {
    this._failedImages = new Set([...this._failedImages, url]);
  }

  _pageProtocol() {
    return globalThis.location ? globalThis.location.protocol : "https:";
  }

  /* Tekst wiadomości z klikalnymi linkami (nowa karta, bez przekazywania źródła). */
  _renderText(text) {
    return html`${splitLinks(text).map((part) =>
      part.type === "link"
        ? html`<a class="msg-link" href=${part.value} target="_blank" rel="noopener noreferrer" @click=${(e) => e.stopPropagation()}>${part.value}</a>`
        : part.value
    )}`;
  }

  /* Podglądy obrazków z linków. Wyłączona automatyka nie ładuje nic bez kliknięcia —
     obrazek pochodzi od obcego serwera, więc jego pobranie zdradza mu adres tej przeglądarki. */
  _renderImages(text) {
    return imageUrls(text)
      .filter((url) => canEmbed(url, this._pageProtocol()))
      .map((url) => {
        if (this._failedImages.has(url)) {
          return html`<div class="image-note">${t(this.hass, "messages.image_failed")}</div>`;
        }
        if (!this._autoImages && !this._shownImages.has(url)) {
          return html`<button class="image-load" @click=${(e) => { e.stopPropagation(); this._showImage(url); }}>
            <ha-icon icon="mdi:image-outline"></ha-icon> ${t(this.hass, "messages.image_load")}
          </button>`;
        }
        return html`<button class="image-preview" @click=${(e) => { e.stopPropagation(); this._viewerSrc = url; }}>
          <img src=${url} loading="lazy" decoding="async" referrerpolicy="no-referrer" alt=${t(this.hass, "messages.image_alt")} @error=${() => this._imageFailed(url)} />
        </button>`;
      });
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

  /* Klucz rozmowy: "ch:<index>" dla kanału, "dm:<node_id>" dla rozmowy prywatnej. */
  _conversationKey(message) {
    if (message.to_channel !== null && message.to_channel !== undefined) {
      return `ch:${message.to_channel}`;
    }
    const peer = message.direction === "out" ? message.to_node : message.from;
    return peer === null || peer === undefined ? null : `dm:${peer}`;
  }

  _conversations() {
    const map = new Map();

    for (const channel of this.channels || []) {
      if (!channel.role || channel.role === "DISABLED") {
        continue;
      }
      map.set(`ch:${channel.index}`, {
        key: `ch:${channel.index}`,
        kind: "channel",
        channelIndex: channel.index,
        name: channel.display_name || channel.name || `${t(this.hass, "messages.channel")} ${channel.index}`,
        messages: [],
      });
    }

    for (const message of this.messages || []) {
      const key = this._conversationKey(message);
      if (key === null) {
        continue;
      }
      if (!map.has(key)) {
        const isChannel = key.startsWith("ch:");
        const id = Number(key.slice(3));
        map.set(key, {
          key,
          kind: isChannel ? "channel" : "dm",
          channelIndex: isChannel ? id : null,
          nodeId: isChannel ? null : id,
          name: isChannel ? `${t(this.hass, "messages.channel")} ${id}` : this._nodeName(id),
          messages: [],
        });
      }
      map.get(key).messages.push(message);
    }

    if (this._selected && this._selected.startsWith("dm:") && !map.has(this._selected)) {
      const peer = Number(this._selected.slice(3));
      map.set(this._selected, {
        key: this._selected,
        kind: "dm",
        channelIndex: null,
        nodeId: peer,
        name: this._nodeName(peer),
        messages: [],
      });
    }

    const list = [...map.values()];
    for (const conversation of list) {
      // Długie wiadomości przyszły jako części „[xx i/n] …” — składamy je w jedną, jak w aplikacji.
      const split = splitReactions(conversation.messages);
      conversation.reactions = split.reactions;
      conversation.messages = reassemble(split.messages, (m) => this._conversationKey(m));
      const last = conversation.messages[conversation.messages.length - 1];
      conversation.lastTs = last ? last.ts : 0;
      conversation.preview = last ? last.text : "";
    }
    list.sort((a, b) => b.lastTs - a.lastTs);
    return list;
  }

  _activeConversation(conversations) {
    if (!conversations.length) {
      return null;
    }
    return conversations.find((c) => c.key === this._selected) || conversations[0];
  }

  _messageKey(message) {
    return `${message.ts}:${message.id}`;
  }

  async _react(conversation, message, emoji) {
    this._bar = null;
    this._emojiFor = null;
    if (!emoji || !message.id) {
      return;
    }
    rememberEmoji(emoji);
    await this._sendText(conversation, emoji, { reply_id: message.id, emoji: true });
  }

  /* Reakcje na wiadomość (także na którąkolwiek z jej części), zebrane po emoji. */
  _reactionsOf(conversation, message) {
    const parts = message.split ? message.split.parts : [message];
    const groups = new Map();
    for (const part of parts) {
      for (const reaction of conversation.reactions.get(part.id) || []) {
        const emoji = reaction.text;
        const who = reaction.direction === "out" ? "me" : reaction.from;
        const group = groups.get(emoji) || new Map();
        group.set(who, reaction);
        groups.set(emoji, group);
      }
    }
    return [...groups.entries()];
  }

  _renderReactions(conversation, message) {
    const groups = this._reactionsOf(conversation, message);
    if (!groups.length) {
      return "";
    }
    return html`<div class="reactions">
      ${groups.map(([emoji, byWho]) => {
        const list = [...byWho.values()];
        const mine = byWho.get("me");
        const state = mine ? outgoingStatus(this.hass, mine).kind : "";
        const names = list
          .map((r) => (r.direction === "out" ? t(this.hass, "messages.you") : r.from_name || this._nodeName(r.from)))
          .join(", ");
        return html`<button class="reaction ${state}" title=${names} @click=${() => this._react(conversation, message, emoji)}>
          ${emoji}${list.length > 1 ? html` <span>${list.length}</span>` : ""}
        </button>`;
      })}
      <button class="reaction add" title=${t(this.hass, "messages.react")} @click=${() => (this._emojiFor = message)}>
        <ha-icon icon="mdi:emoticon-plus-outline"></ha-icon>
      </button>
    </div>`;
  }

  /* Pasek nad dymkiem, kolejność jak w aplikacji: menu, dodaj emoji, ostatnio używane. */
  _renderQuickBar(conversation, message) {
    return html`<div class="quick-bar">
      <button title=${t(this.hass, "messages.more")} @click=${() => this._openMenu(message)}>
        <ha-icon icon="mdi:dots-vertical"></ha-icon>
      </button>
      ${message.id
        ? html`<button title=${t(this.hass, "messages.react")} @click=${() => { this._bar = null; this._emojiFor = message; }}>
              <ha-icon icon="mdi:emoticon-plus-outline"></ha-icon>
            </button>
            ${quickEmoji().map((emoji) => html`<button @click=${() => this._react(conversation, message, emoji)}>${emoji}</button>`)}`
        : ""}
    </div>`;
  }

  _openMenu(message) {
    this._bar = null;
    this._info = { id: message.id, ts: message.ts };
  }

  _renderEmojiPicker(conversation) {
    if (!this._emojiFor) {
      return "";
    }
    const target = this._emojiFor;
    return html`<mesh-sheet .heading=${t(this.hass, "messages.react")} @close=${() => (this._emojiFor = null)}>
      <div class="emoji-grid">
        ${PICKER_EMOJI.map((emoji) => html`<button @click=${() => this._react(conversation, target, emoji)}>${emoji}</button>`)}
      </div>
      <div class="emoji-own">
        <input type="text" placeholder=${t(this.hass, "messages.emoji_own")}
          @keydown=${(e) => { if (e.key === "Enter") { this._react(conversation, target, firstGrapheme(e.target.value)); } }} />
        <ha-button @click=${(e) => this._react(conversation, target, firstGrapheme(e.target.parentElement.querySelector("input").value))}>
          ${t(this.hass, "messages.send")}
        </ha-button>
      </div>
    </mesh-sheet>`;
  }

  /* Wyślij gotowy tekst do rozmowy; true, gdy poszedł. Błąd trafia do this._error. */
  async _sendText(conversation, text, extra = {}) {
    if (!text || this._sending || !conversation) {
      return false;
    }
    this._sending = true;
    this._error = null;

    const payload = { type: "meshtastic/send_message", entry_id: this.entryId, text, ...extra };
    if (conversation.kind === "channel") {
      payload.channel_index = conversation.channelIndex;
    } else {
      payload.node_id = conversation.nodeId;
    }

    try {
      const result = await this.hass.callWS(payload);
      // sent=false: radio nie przyjęło wiadomości w czasie — tekst zostaje w polu.
      if (result && result.sent === false) {
        this._error = t(this.hass, "messages.send_failed");
        return false;
      }
      return true;
    } catch (err) {
      console.error("MT_SW: wysyłka nie powiodła się", err);
      this._error =
        err && err.code === "queue_full"
          ? t(this.hass, "messages.queue_full")
          : t(this.hass, "messages.send_failed");
      return false;
    } finally {
      this._sending = false;
    }
  }

  async _send(conversation) {
    if (await this._sendText(conversation, (this._draft || "").trim())) {
      this._draft = "";
    }
  }

  /* ── zdjęcia: wybór -> potwierdzenie -> upload -> link jako wiadomość (jak w aplikacji) ── */

  _pickPhoto() {
    const input = this.renderRoot && this.renderRoot.querySelector("#photo-input");
    if (input) {
      input.click();
    }
  }

  async _onPhotoChosen(event) {
    const input = event.target;
    const file = input.files && input.files[0];
    input.value = ""; // ten sam plik da się wybrać ponownie
    if (!file) {
      return;
    }
    if (!file.type.startsWith("image/")) {
      this._error = t(this.hass, "messages.photo_not_image");
      return;
    }
    this._error = null;
    try {
      this._pendingPhoto = await preparePhoto(file);
    } catch (err) {
      this._error = t(this.hass, "messages.photo_too_large");
    }
  }

  /* Zdjęcie leci przez Home Assistanta na publiczny hosting (przeglądarka nie ma tam dostępu),
     a do rozmowy trafia sam link — od razu, jak w aplikacji. Wpisany tekst zostaje nietknięty. */
  async _uploadPhoto(conversation) {
    const photo = this._pendingPhoto;
    this._pendingPhoto = null;
    if (!photo || !conversation) {
      return;
    }
    this._uploading = true;
    this._error = null;
    try {
      const body = new FormData();
      body.append("file", photo, "photo"); // neutralna nazwa: nie ujawniamy nazwy pliku z urządzenia
      const response = await this.hass.fetchWithAuth("/api/meshtastic/upload_image", { method: "POST", body });
      let data = {};
      try {
        data = await response.json();
      } catch (err) {
        // odpowiedź bez JSON-a (np. błąd serwera pośredniego) — pokażemy ogólny komunikat
      }
      if (!response.ok || !data.url) {
        throw new Error(data.message || t(this.hass, "messages.photo_failed"));
      }
      await this._sendText(conversation, data.url);
    } catch (err) {
      console.error("MT_SW: wysyłanie zdjęcia nie powiodło się", err);
      this._error = t(this.hass, "messages.photo_failed");
    } finally {
      this._uploading = false;
    }
  }

  async _deleteMessage(message) {
    if (this._deleting) {
      return;
    }
    this._deleting = true;
    try {
      await this.hass.callWS({
        type: "meshtastic/delete_message",
        entry_id: this.entryId,
        ts: message.ts,
        message_id: message.id ?? null,
      });
    } catch (err) {
      console.error("MT_SW: nie udało się usunąć wiadomości", err);
      this._error = t(this.hass, "messages.delete_failed");
    } finally {
      this._deleting = false;
    }
  }

  async _deleteConversation(conversation) {
    const question = t(this.hass, "messages.delete_conversation_confirm", { name: conversation.name });
    // eslint-disable-next-line no-alert
    if (!window.confirm(question) || this._deleting) {
      return;
    }
    this._deleting = true;
    try {
      await this.hass.callWS({
        type: "meshtastic/delete_conversation",
        entry_id: this.entryId,
        key: conversation.key,
      });
      if (this._selected === conversation.key) {
        this._selected = null;
      }
    } catch (err) {
      console.error("MT_SW: nie udało się usunąć rozmowy", err);
      this._error = t(this.hass, "messages.delete_failed");
    } finally {
      this._deleting = false;
    }
  }

  _onKeyDown(event, conversation) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      this._send(conversation);
    }
  }

  /* Stan wiadomości wychodzącej; dla złożonej z części — najgorszy ze wszystkich części. */
  _statusOf(message) {
    const parts = message.split ? message.split.parts : [message];
    return combineStatuses(parts.map((part) => outgoingStatus(this.hass, part)));
  }

  _renderAck(message) {
    if (message.direction !== "out") {
      return html``;
    }
    const status = this._statusOf(message);
    const title = status.detail ? `${status.text} — ${status.detail}` : status.text;
    return html`<span class="ack ${status.kind}" title=${title}>${status.icon}</span>`;
  }

  /* Podpis pod długą wiadomością, gdy nie wszystkie części są już u nas. */
  _renderSplitNote(message) {
    const split = message.split;
    if (!split || split.complete) {
      return "";
    }
    const vars = { have: split.have, total: split.total, missing: split.total - split.have };
    let key = message.direction === "out" ? "msgstatus.split_sending" : "msgstatus.split_receiving";
    if (split.giveUp) {
      key = "msgstatus.split_incomplete";
    }
    return html`<div class="split-note">${t(this.hass, key, vars)}</div>`;
  }

  _renderMessage(conversation, message) {
    const key = this._messageKey(message);
    const meta = [];
    // Dymek jest krótki: przy połączeniu bezpośrednim pokazuje sygnał (SNR i RSSI), a po
    // skokach — liczbę skoków i przekaźnik, przez który wiadomość doleciała. SNR i RSSI po
    // skokach opisują tylko ostatni odcinek, więc zostawiamy je dla okna szczegółów.
    const hops = message.hops_away;
    if (hops === 0) {
      if (typeof message.rx_snr === "number") {
        meta.push(signalValue(this.hass, "snr", message.rx_snr, `SNR ${message.rx_snr.toFixed(1)} dB`));
      }
      if (typeof message.rx_rssi === "number" && message.rx_rssi !== 0) {
        meta.push(signalValue(this.hass, "rssi", message.rx_rssi, `RSSI ${message.rx_rssi} dBm`));
      }
      meta.push(t(this.hass, "hops.direct"));
    } else if (typeof hops === "number") {
      const via = message.relay_node
        ? ` ${t(this.hass, "nodes.via")} (${relayLabel(this.nodes, { node_id: message.from }, message.relay_node)})`
        : "";
      meta.push(`${formatHops(this.hass, hops)}${via}`);
    }

    return html`
      <div class="bubble-row ${message.direction}" data-key=${key}>
        ${this._bar === key ? this._renderQuickBar(conversation, message) : ""}
        <div
          class="bubble"
          style="cursor: pointer"
          @click=${() => (this._bar = this._bar === key ? null : key)}
        >
          ${message.direction === "in"
            ? html`<div class="sender">${message.from_name || this._nodeName(message.from)}</div>`
            : ""}
          <button
            class="bubble-delete"
            title=${t(this.hass, "messages.delete")}
            ?disabled=${this._deleting}
            @click=${(e) => {
              e.stopPropagation();
              this._deleteMessage(message);
            }}
          >
            <ha-icon icon="mdi:trash-can-outline"></ha-icon>
          </button>
          <div class="text">${this._renderText(message.text)}</div>
          ${this._renderSplitNote(message)}
          ${this._renderImages(message.text)}
          <div class="meta">
            <span title=${new Date(message.ts).toLocaleString(this.hass.language)}>
              ${formatRelative(this.hass, message.ts)}
            </span>
            ${meta.length ? html`<span class="dot">·</span><span>${meta.map((m, i) => (i ? html` · ${m}` : m))}</span>` : ""}
            ${message.replayed
              ? html`<span class="dot">·</span><span>${t(this.hass, "messages.replayed")}</span>`
              : ""}
            ${message.xeddsa_signed
              ? html`<ha-icon class="signed-icon" icon="mdi:shield-check" title=${t(this.hass, "messages.signed")}></ha-icon>`
              : ""}
            ${this._renderAck(message)}
          </div>
        </div>
        ${this._renderReactions(conversation, message)}
      </div>
    `;
  }

  updated(changed) {
    if (changed.has("hass")) {
      this._loadUiSettings();
    }
    // Przejście z listy węzłów: rozmowa może jeszcze nie istnieć w historii,
    // więc tworzymy ją pusto przy pierwszym wyborze.
    if (changed.has("selectKey") && this.selectKey) {
      this._selected = this.selectKey;
    }
    if (changed.has("messages") || changed.has("_selected") || changed.has("selectKey")) {
      const thread = this.renderRoot && this.renderRoot.querySelector(".thread");
      if (thread) {
        thread.scrollTop = thread.scrollHeight;
      }
    }
  }

  _renderConversationItem(conversation, active) {
    return html`
      <button
        class="conversation ${active && conversation.key === active.key ? "active" : ""}"
        @click=${() => {
          this._selected = conversation.key;
          this._error = null;
          this._bar = null;
        }}
      >
        <span class="conversation-name">
          ${conversation.kind === "channel" ? "#" : ""}${conversation.name}
        </span>
        <span
          class="conversation-delete"
          title=${t(this.hass, "messages.delete_conversation")}
          @click=${(e) => {
            e.stopPropagation();
            this._deleteConversation(conversation);
          }}
        >
          <ha-icon icon="mdi:trash-can-outline"></ha-icon>
        </span>
      </button>
    `;
  }

  render() {
    if (!this.hass) {
      return html``;
    }

    const conversations = this._conversations();
    const active = this._activeConversation(conversations);

    if (!conversations.length) {
      return html`<div class="tab-content">
        <div class="empty-state">${t(this.hass, "messages.empty")}</div>
      </div>`;
    }

    const remaining = COMPOSER_MAX_BYTES - byteLength(this._draft);
    const parts = splitPartCount(this._draft || "");
    // Miniatury obrazków z linków w pisanej wiadomości — widać, co odbiorcy zobaczą pod tekstem.
    const draftImages = this._autoImages
      ? imageUrls(this._draft || "").filter((url) => canEmbed(url, this._pageProtocol()))
      : [];

    return html`
      <div class="split">
        <aside class="sidebar">
          ${conversations.filter((c) => c.kind === "channel").length ? html`
            <div class="sidebar-header">${t(this.hass, "messages.channels_header")}</div>
            ${conversations.filter((c) => c.kind === "channel").map((c) => this._renderConversationItem(c, active))}
          ` : ""}
          ${conversations.filter((c) => c.kind === "dm").length ? html`
            <div class="sidebar-header">${t(this.hass, "messages.dms_header")}</div>
            ${conversations.filter((c) => c.kind === "dm").map((c) => this._renderConversationItem(c, active))}
          ` : ""}
        </aside>

        <section class="pane">
          <div class="thread">
            ${active && active.messages.length
              ? active.messages.map((message) => this._renderMessage(active, message))
              : html`<div class="empty-state">${t(this.hass, "messages.no_messages")}</div>`}
          </div>

          ${draftImages.length
            ? html`<div class="draft-images">
                ${draftImages.map((url) => html`<img src=${url} referrerpolicy="no-referrer" alt=${t(this.hass, "messages.image_alt")} @error=${(e) => { e.target.style.display = "none"; }} />`)}
              </div>`
            : ""}
          <div class="composer">
            <button
              class="add-photo"
              title=${t(this.hass, "messages.photo_add")}
              ?disabled=${this._sending || this._uploading || !active}
              @click=${() => this._pickPhoto()}
            >
              <ha-icon icon="mdi:plus"></ha-icon>
            </button>
            <input id="photo-input" type="file" accept="image/*" hidden @change=${(e) => this._onPhotoChosen(e)} />
            <textarea
              rows="2"
              .value=${this._draft}
              placeholder=${t(this.hass, "messages.placeholder")}
              ?disabled=${this._sending}
              @input=${(e) => {
                let value = e.target.value;
                // Limit liczymy w bajtach UTF-8 (polskie litery i emoji zajmują więcej niż 1 bajt).
                while (byteLength(value) > COMPOSER_MAX_BYTES) {
                  value = Array.from(value).slice(0, -1).join("");
                }
                if (value !== e.target.value) {
                  e.target.value = value;
                }
                this._draft = value;
              }}
              @keydown=${(e) => this._onKeyDown(e, active)}
            ></textarea>
            <div class="composer-side">
              <span class="counter ${remaining < 20 ? "low" : ""}">${remaining}</span>
              ${parts > 1 ? html`<span class="split-hint">${t(this.hass, "msgstatus.split_hint", { n: parts })}</span>` : ""}
              <ha-button
                unelevated
                ?disabled=${this._sending || !(this._draft || "").trim()}
                @click=${() => this._send(active)}
              >
                ${this._sending ? t(this.hass, "messages.sending") : t(this.hass, "messages.send")}
              </ha-button>
            </div>
          </div>
          ${this._uploading ? html`<div class="uploading">${t(this.hass, "messages.photo_uploading")}</div>` : ""}
          ${this._error ? html`<div class="error">${this._error}</div>` : ""}
        </section>
      </div>
      <mesh-confirm-dialog
        .open=${this._pendingPhoto !== null}
        .title=${t(this.hass, "messages.photo_confirm_title")}
        .message=${t(this.hass, "messages.photo_confirm_text")}
        .confirmLabel=${t(this.hass, "messages.photo_confirm_send")}
        @confirm=${() => this._uploadPhoto(active)}
        @cancel=${() => { this._pendingPhoto = null; }}
      ></mesh-confirm-dialog>
      <mesh-image-viewer .src=${this._viewerSrc || ""} @close=${() => { this._viewerSrc = null; }}></mesh-image-viewer>
      ${this._renderEmojiPicker(active)}
      ${this._info
        ? html`<mesh-message-info
            .hass=${this.hass}
            .nodes=${this.nodes}
            .message=${conversations.flatMap((c) => c.messages).find((m) => m.ts === this._info.ts && m.id === this._info.id)}
            @close=${() => (this._info = null)}
          ></mesh-message-info>`
        : ""}
    `;
  }

  static get styles() {
    return [
      layoutStyles,
      emptyStateStyles,
      css`
        .tab-content {
          padding: 16px;
        }

        .split {
          display: grid;
          grid-template-columns: minmax(200px, 280px) 1fr;
          height: var(--mtsw-tab-height, calc(100vh - 105px));
          border-top: 1px solid var(--divider-color);
        }

        /* Poniżej tej szerokości lista rozmów przestaje być pionową kolumną
           obok wątku (nie mieści się) — zamienia się w poziomy pasek pigułek
           u góry, jak zakładki, a wątek zajmuje resztę ekranu pod spodem. */
        @media (max-width: 700px) {
          .split {
            grid-template-columns: 1fr;
            grid-template-rows: auto 1fr;
          }

          .sidebar {
            display: flex;
            flex-direction: row;
            overflow-x: auto;
            overflow-y: hidden;
            border-right: none;
            border-bottom: 1px solid var(--divider-color);
            -webkit-overflow-scrolling: touch;
          }

          .sidebar-header {
            display: none;
          }

          .conversation {
            flex: 0 0 auto;
            width: auto;
            max-width: 160px;
            margin: 6px 4px;
          }

          .conversation-name {
            max-width: 120px;
          }
        }

        .sidebar-header {
          font-size: 11px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          color: var(--secondary-text-color);
          padding: 12px 16px 6px;
        }

        .sidebar {
          overflow-y: auto;
          border-right: 1px solid var(--divider-color);
          background: var(--card-background-color);
        }

        .conversation {
          position: relative;
          display: flex;
          align-items: center;
          gap: 6px;
          width: calc(100% - 16px);
          margin: 2px 8px;
          padding: 10px 12px;
          border: none;
          border-radius: 8px;
          background: none;
          font-family: inherit;
          text-align: start;
          cursor: pointer;
          color: var(--primary-text-color);
        }

        .conversation:hover {
          background: var(--secondary-background-color);
        }

        .conversation.active {
          background: var(--primary-color);
          color: var(--text-primary-color, #fff);
        }

        .conversation-name {
          flex: 1;
          min-width: 0;
          font-weight: 500;
          font-size: 14px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .conversation-delete {
          flex-shrink: 0;
          opacity: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          padding: 2px;
          border-radius: 4px;
          color: inherit;
        }

        .conversation:hover .conversation-delete {
          opacity: 0.6;
        }

        .conversation-delete:hover {
          opacity: 1;
        }

        @media (hover: none) {
          .conversation-delete {
            opacity: 0.5;
          }
        }

        .pane {
          display: flex;
          flex-direction: column;
          min-height: 0;
        }

        .thread {
          flex: 1;
          overflow-y: auto;
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .bubble-row {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 2px;
          flex-shrink: 0;
        }

        .bubble-row.out {
          align-items: flex-end;
        }

        .quick-bar {
          display: flex;
          flex-wrap: wrap;
          gap: 4px;
          max-width: 100%;
          padding: 4px;
          border-radius: 24px;
          border: 1px solid var(--divider-color);
          background: var(--card-background-color);
        }

        .quick-bar button,
        .emoji-grid button {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 40px;
          height: 40px;
          padding: 0;
          border: none;
          border-radius: 50%;
          background: var(--secondary-background-color);
          color: var(--primary-text-color);
          font-size: 20px;
          cursor: pointer;
        }

        .reactions {
          display: flex;
          flex-wrap: wrap;
          gap: 4px;
          max-width: min(560px, 80%);
        }

        .reaction {
          display: inline-flex;
          align-items: center;
          gap: 2px;
          min-width: 32px;
          min-height: 28px;
          justify-content: center;
          padding: 0 8px;
          border-radius: 14px;
          border: 1px solid var(--divider-color);
          background: var(--card-background-color);
          color: var(--primary-text-color);
          font-size: 13px;
          cursor: pointer;
        }

        .reaction.pending { opacity: 0.5; }
        .reaction.error { border-color: var(--error-color, #db4437); }
        .reaction.add ha-icon { --mdc-icon-size: 16px; }

        .emoji-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
          justify-items: center;
          gap: 4px;
          padding: 4px 12px;
        }

        .emoji-own {
          display: flex;
          gap: 8px;
          padding: 8px 16px;
        }

        .emoji-own input {
          flex: 1;
          min-width: 0;
          padding: 8px 10px;
          border-radius: 8px;
          border: 1px solid var(--divider-color);
          background: var(--primary-background-color);
          color: var(--primary-text-color);
          font-size: 16px;
        }

        .bubble {
          position: relative;
          max-width: min(560px, 80%);
          padding: 8px 12px;
          border-radius: 12px;
          background: var(--card-background-color);
          border: 1px solid var(--divider-color);
        }

        .bubble-row.out .bubble {
          background: var(--primary-color);
          color: var(--text-primary-color, #fff);
          border-color: transparent;
        }

        .bubble-delete {
          position: absolute;
          top: 4px;
          inset-inline-end: 4px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: none;
          background: rgba(0, 0, 0, 0.15);
          border-radius: 50%;
          color: inherit;
          cursor: pointer;
          width: 22px;
          height: 22px;
          padding: 0;
          opacity: 0;
        }

        .bubble-delete ha-icon {
          --mdc-icon-size: 14px;
        }

        .bubble:hover .bubble-delete {
          opacity: 0.6;
        }

        .bubble-delete:hover {
          opacity: 1;
        }

        .meta {
          display: flex;
          align-items: center;
          gap: 4px;
          margin-top: 4px;
          font-size: 11px;
          opacity: 0.7;
        }

        .sender {
          font-size: 12px;
          font-weight: 500;
          color: var(--secondary-text-color);
          margin-bottom: 2px;
        }

        .text {
          font-size: 14px;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        .msg-link { color: inherit; text-decoration: underline; }

        button.image-preview {
          display: block;
          margin-top: 6px;
          padding: 0;
          border: none;
          background: none;
          cursor: zoom-in;
        }

        .add-photo {
          align-self: flex-end;
          border: none;
          background: transparent;
          color: var(--secondary-text-color);
          cursor: pointer;
          padding: 4px;
        }
        .add-photo:hover:not([disabled]) { color: var(--primary-color); }
        .add-photo[disabled] { opacity: 0.4; cursor: default; }

        .uploading {
          padding: 4px 16px;
          font-size: 13px;
          color: var(--secondary-text-color);
        }
        .image-preview img {
          display: block;
          max-width: 100%;
          max-height: 240px;
          border-radius: 8px;
        }

        .image-load {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          margin-top: 6px;
          padding: 4px 10px;
          border: 1px solid var(--divider-color);
          border-radius: 14px;
          background: transparent;
          color: inherit;
          font-size: 12px;
          cursor: pointer;
        }

        .image-note { margin-top: 6px; font-size: 12px; opacity: 0.7; }

        .draft-images { display: flex; gap: 8px; padding: 6px 12px 0; }
        .draft-images img { max-height: 64px; max-width: 96px; border-radius: 6px; }

        .meta {
          display: flex;
          align-items: center;
          gap: 4px;
          margin-top: 4px;
          font-size: 11px;
          opacity: 0.7;
        }

        .ack {
          margin-inline-start: 4px;
          font-weight: 700;
        }

        .ack.ok {
          color: var(--success-color, #4caf50);
        }

        .ack.sent {
          color: var(--secondary-text-color);
        }

        .ack.error,
        .ack.nak {
          color: var(--error-color, #db4437);
        }

        .signed-icon {
          --mdc-icon-size: 14px;
          color: var(--secondary-text-color);
          vertical-align: middle;
          margin-inline-start: 4px;
        }

        .composer {
          display: flex;
          gap: 8px;
          padding: 12px 16px;
          border-top: 1px solid var(--divider-color);
          background: var(--card-background-color);
        }

        textarea {
          flex: 1;
          resize: none;
          padding: 8px 10px;
          border-radius: 8px;
          border: 1px solid var(--divider-color);
          background: var(--primary-background-color);
          color: var(--primary-text-color);
          font-family: inherit;
          font-size: 14px;
        }

        .composer-side {
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          justify-content: space-between;
          gap: 4px;
        }

        .split-note,
        .split-hint {
          font-size: 11px;
          color: var(--secondary-text-color);
          font-style: italic;
        }

        .counter {
          font-size: 11px;
          color: var(--secondary-text-color);
          font-variant-numeric: tabular-nums;
        }

        .counter.low {
          color: var(--warning-color, #ffa600);
        }

        .error {
          padding: 8px 16px;
          color: var(--error-color, #db4437);
          font-size: 13px;
        }
      `,
    ];
  }
}

if (!customElements.get("mesh-messages-tab")) {
  customElements.define("mesh-messages-tab", MeshMessagesTab);
}

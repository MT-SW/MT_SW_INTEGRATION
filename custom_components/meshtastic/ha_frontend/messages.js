/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Zakładka Wiadomości — lista rozmów, wątek i pole nadawania.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { layoutStyles, emptyStateStyles } from "./styles.js";
import { t, formatHops } from "./i18n.js";
import { relayNodes } from "./hops.js";
import { signalValue } from "./signal-quality.js";
import { splitLinks, imageUrls, canEmbed } from "./link-preview.js";
import { preparePhoto } from "./photo.js";
import "./components.js";
import "./image-viewer.js";
import "./message-info.js";
import { historyText } from "./history.js";
import "./quick-chat.js";
import { formatted, plainText, toggleWrap, mentionAt, mentionCandidates, encodeMentions, swipeStart } from "./chat-format.js";
import { askPresenceOnOpen } from "./presence.js";
import { PICKER_EMOJI, quickEmoji, rememberEmoji, firstGrapheme, splitReactions, copyText, MUTE_OPTIONS, isMuted } from "./message-tools.js";
import { outgoingStatus, combineStatuses } from "./message-status.js";
import { reassemble, byteLength, splitPartCount, COMPOSER_MAX_BYTES } from "./message-split.js";
import { conversationKey, isUnread, unreadCounts, unreadBadge, unreadBadgeStyles } from "./unread.js";

/* Króliczek skoków jak w aplikacji: Material Symbols „cruelty_free” (Google, Apache-2.0). */
const HOP_ICON =
  "M380,880Q305,880 252.5,827.5Q200,775 200,700Q200,665 217,635.5Q234,606 280,560Q286,554 291.5,547.5Q297,541 306,530Q255,452 227.5,366.5Q200,281 200,200Q200,142 221,111Q242,80 280,80Q337,80 382,135Q427,190 450,236Q459,256 466.5,276.5Q474,297 480,319Q486,297 493.5,276.5Q501,256 511,236Q533,190 578,135Q623,80 680,80Q718,80 739,111Q760,142 760,200Q760,281 732.5,366.5Q705,452 654,530Q663,541 668.5,547.5Q674,554 680,560Q726,606 743,635.5Q760,665 760,700Q760,775 707.5,827.5Q655,880 580,880Q535,880 507.5,870Q480,860 480,860Q480,860 452.5,870Q425,880 380,880ZM380,800Q403,800 426,794.5Q449,789 469,778Q458,773 449,761Q440,749 440,740Q440,732 451.5,726Q463,720 480,720Q497,720 508.5,726Q520,732 520,740Q520,749 511,761Q502,773 491,778Q511,789 534,794.5Q557,800 580,800Q622,800 651,771Q680,742 680,700Q680,682 670,665Q660,648 640,631Q626,619 617,610Q608,601 588,576Q559,541 540,530.5Q521,520 480,520Q439,520 419.5,530.5Q400,541 372,576Q352,601 343,610Q334,619 320,631Q300,648 290,665Q280,682 280,700Q280,742 309,771Q338,800 380,800ZM420,670Q412,670 406,661Q400,652 400,640Q400,628 406,619Q412,610 420,610Q428,610 434,619Q440,628 440,640Q440,652 434,661Q428,670 420,670ZM540,670Q532,670 526,661Q520,652 520,640Q520,628 526,619Q532,610 540,610Q548,610 554,619Q560,628 560,640Q560,652 554,661Q548,670 540,670ZM363,471Q374,463 388,457Q402,451 419,446Q417,398 404.5,350.5Q392,303 373,264Q354,224 331,196.5Q308,169 285,161Q283,167 281.5,176.5Q280,186 280,200Q280,268 301.5,338Q323,408 363,471ZM597,471Q637,408 658.5,338Q680,268 680,200Q680,186 678.5,176.5Q677,167 675,161Q652,169 629,196.5Q606,224 587,264Q569,303 556.5,350.5Q544,398 541,446Q556,450 570,456.5Q584,463 597,471Z";

/* Co ile odświeżamy widok, żeby wiadomość bez potwierdzenia sama zmieniła się w „limit czasu” (5 min). */
const TICK_MS = 30 * 1000;

/* Jak w aplikacji: wiadomości stają się przeczytane pół sekundy po tym, jak widok stanie,
   a linia „nowe wiadomości” zostaje jeszcze chwilę. */
const READ_DELAY_MS = 500;
const DIVIDER_LINGER_MS = 2500;
/* Licznik znaków widać dopiero tyle bajtów przed końcem. */
const COUNTER_VISIBLE_WITHIN_BYTES = 20;
/* Wiadomości tej samej osoby w tym czasie mają jeden nagłówek. */
const GROUPING_WINDOW_MS = 10 * 60 * 1000;
/* Od tylu nowych przycisk „na dół” pokazuje, od kogo i ile. */
const NOTICE_FROM = 10;

class MeshMessagesTab extends LitElement {
  static get properties() {
    return {
      hass: { type: Object },
      entryId: { type: String },
      selectKey: { type: String },
      messages: { type: Array },
      nodes: { type: Array },
      channels: { type: Array },
      unread: { type: Object }, // { read: {rozmowa: czas}, since } z serwera
      _away: { state: true }, // wątek przewinięty wyżej niż koniec
      _focused: { state: true },
      _cursor: { state: true },
      _link: { state: true }, // { start, end, url } — wstawianie linku
      _picked: { state: true }, // zaznaczone wiadomości (klucze)
      _confirmPicked: { state: true },
      _hold: { state: true }, // { key, ts } — nowsze czekają, bo czytasz starsze
      _selected: { type: String },
      _open: { type: Boolean }, // telefon: false = lista czatów, true = rozmowa
      _folded: { state: true },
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
      _menuFor: { type: Object },
      _replyTo: { type: Object },
      _forward: { type: Object },
      _mutes: { type: Object },
      _muteFor: { type: Object },
      _search: { type: Object },
      _history: { type: Object },
      outboxEvent: { type: Object },
      _outbox: { type: Object },
      _later: { type: Object },
      _quick: { type: Boolean },
      _menuOpen: { type: Boolean },
      _recent: { type: Boolean },
      _notes: { type: Object },
      _noteFor: { type: Object },
      _fetchOpen: { type: Object },
    };
  }

  constructor() {
    super();
    this.messages = [];
    this.nodes = [];
    this.channels = [];
    this._selected = null;
    this._open = false;
    this._folded = {};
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
    this._menuFor = null; // wiadomość, dla której otwarte jest menu
    this._replyTo = null; // { key: rozmowa, message } — odpowiedź z cytatem
    this._forward = null; // wiadomość do przekazania (wybór rozmowy)
    this._mutes = {}; // klucz -> koniec wyciszenia w ms (0 = zawsze)
    this._muteFor = null; // { key, name } — co wyciszamy
    this._mutesEntry = null;
    this._search = null; // { key: rozmowa, query, index: numer trafienia od najstarszego albo null }
    this._quick = localStorage.getItem("mtsw-quick-chat") === "1"; // domyślnie schowane, jak w aplikacji
    this._notes = {}; // numer kanału -> notatka
    this._noteFor = null; // { index, text }
    this._history = null; // „Uzupełnij z sieci”: źródła, luka, znalezione bramki
    this._historyEntry = null;
    this._fetchOpen = null; // { channelIndex, name }
    this._shownImages = new Set(); // obrazki załadowane ręcznie, gdy automatyka jest wyłączona
    this._failedImages = new Set();
    this._settingsRequested = false;
    this.unread = null;
    this._picked = new Set(); // zaznaczone wiadomości
    this._confirmPicked = false;
    this._hold = null;
    this._releasing = false;
    this._mentioned = new Map(); // nazwa w polu pisania -> !numer
    this._activeKey = null; // rozmowa narysowana w wątku
    this._shown = null; // rozmowa, którą właśnie widać (po jej otwarciu)
    this._divider = null; // { conversation, key } — nad którą wiadomością stoi linia nowych
    this._dividerTimer = null;
    this._readTimer = null;
    this._stick = true; // wątek stoi na dole
    this._away = false;
    this._focused = false;
    this._cursor = 0;
    this._link = null;
    this._onVisibility = () => this._scheduleRead();
  }

  connectedCallback() {
    super.connectedCallback();
    // Ustawienie zmienia się w Ustawieniach → Inne → Czat, więc czytamy je przy każdym otwarciu zakładki.
    this._settingsRequested = false;
    this._loadUiSettings();
    this._mutesEntry = null;
    this._loadMutes();
    this._historyEntry = null;
    this._loadHistory();
    this._outboxEntry = null;
    this._loadOutbox();
    this._tick = setInterval(() => this.requestUpdate(), TICK_MS);
    document.addEventListener("visibilitychange", this._onVisibility);
    this._shown = null;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearInterval(this._tick);
    this._tick = null;
    document.removeEventListener("visibilitychange", this._onVisibility);
    clearTimeout(this._readTimer);
    clearTimeout(this._dividerTimer);
    this._dividerTimer = null;
    this._resize?.disconnect();
    this._resize = null;
    this._resizeOf = null;
  }

  /* Czy wiadomość (albo któraś z jej części) jest nowa. */
  _isNew(message) {
    return (message.split ? message.split.parts : [message]).some((part) => isUnread(part, this.unread));
  }

  /* Linia „nowe wiadomości poniżej” stoi nad pierwszą nieprzeczytaną; po przeczytaniu znika z opóźnieniem. */
  _dividerFor(conversation) {
    if (!conversation) return null;
    if (this._divider && this._divider.conversation !== conversation.key) this._dropDivider();
    const first = conversation.messages.find((m) => this._isNew(m));
    if (first) {
      clearTimeout(this._dividerTimer);
      this._dividerTimer = null;
      if (!this._divider) this._divider = { conversation: conversation.key, key: this._messageKey(first) };
    } else if (this._divider && !this._dividerTimer) {
      this._dividerTimer = setTimeout(() => {
        this._dropDivider();
        this.requestUpdate();
      }, DIVIDER_LINGER_MS);
    }
    return this._divider?.key || null;
  }

  _dropDivider() {
    clearTimeout(this._dividerTimer);
    this._dividerTimer = null;
    this._divider = null;
  }

  _scheduleRead() {
    clearTimeout(this._readTimer);
    this._readTimer = setTimeout(() => this._markRead(), READ_DELAY_MS);
  }

  /* Jak w aplikacji: przeczytane do najnowszej nieprzeczytanej, którą widać — dopiero gdy widok
     doszedł do pierwszej nieprzeczytanej. Schowana karta przeglądarki albo lista czatów na
     telefonie niczego nie oznaczają. */
  async _markRead() {
    const thread = this.renderRoot?.querySelector(".thread");
    const key = this._activeKey;
    if (!thread || !key || !thread.clientHeight || document.visibilityState !== "visible") return;
    const conversation = this._conversations().find((c) => c.key === key);
    if (!conversation) return;
    const bottom = thread.getBoundingClientRect().bottom;
    let ts = 0;
    for (const message of conversation.messages) {
      if (!this._isNew(message)) continue;
      const row = thread.querySelector(`[data-key="${this._messageKey(message)}"]`);
      if (!row || row.getBoundingClientRect().top >= bottom - 8) break;
      const parts = message.split ? message.split.parts : [message];
      ts = Math.max(ts, ...parts.map((part) => part.ts));
    }
    if (!ts) return;
    try {
      await this.hass.callWS({ type: "meshtastic/set_read", entry_id: this.entryId, key, ts });
    } catch (err) {
      console.warn("MT_SW: nie udało się oznaczyć jako przeczytane", err);
    }
  }

  _onThreadScroll(event) {
    const thread = event.currentTarget;
    this._stick = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 60;
    this._away = !this._stick;
    this._holdOrRelease();
    this._scheduleRead();
  }

  /* Jak w aplikacji: przy czytaniu starszych nowe czekają; po powrocie na koniec wsuwają się po kolei. */
  _holdOrRelease() {
    if (!this._stick) {
      if (this._hold || this._search) return;
      const conversation = this._conversations().find((c) => c.key === this._activeKey);
      const last = conversation?.messages[conversation.messages.length - 1];
      if (last) this._hold = { key: conversation.key, ts: last.ts };
    } else if (this._hold && !this._releasing) {
      this._release();
    }
  }

  _held(conversation) {
    if (!conversation || this._hold?.key !== conversation.key || this._search) return [];
    return conversation.messages.filter((m) => m.direction === "in" && m.ts > this._hold.ts);
  }

  async _release() {
    this._releasing = true;
    try {
      for (;;) {
        const hold = this._hold;
        const conversation = this._conversations().find((c) => c.key === hold?.key);
        const held = this._held(conversation);
        if (!held.length) {
          this._hold = null;
          return;
        }
        // przy długiej kolejce starsze pokazują się od razu, po kolei tylko ostatnie 30
        const next = held[Math.max(0, held.length - 30)];
        const step = Math.min(550, Math.max(150, 6000 / held.length));
        this._hold = { key: hold.key, ts: next.ts };
        await this.updateComplete;
        const thread = this.renderRoot.querySelector(".thread");
        if (!thread) return;
        thread.scrollTop = thread.scrollHeight;
        await new Promise((done) => setTimeout(done, step));
        // palec na liście przerywa wsuwanie
        if (thread.scrollHeight - thread.scrollTop - thread.clientHeight >= 60) return;
      }
    } finally {
      this._releasing = false;
    }
  }

  async _resume() {
    await this.updateComplete;
    const thread = this.renderRoot.querySelector(".thread");
    if (thread) thread.scrollTop = thread.scrollHeight;
    this._stick = true;
    this._away = false;
    if (!this._releasing) this._release();
  }

  _scrollDown() {
    const thread = this.renderRoot.querySelector(".thread");
    thread?.scrollTo({ top: thread.scrollHeight, behavior: "smooth" });
  }

  /* Okrągły przycisk „na dół”, jak w aplikacji: od 10 nowych z nazwą ostatniego nadawcy i liczbą. */
  _renderScrollDown(conversation) {
    if (!this._away || !conversation?.messages.length) return "";
    const waiting = this._held(conversation).length;
    if (waiting >= NOTICE_FROM) {
      return html`<button class="pending-pill" @click=${() => this._resume()}>
        <ha-icon icon="mdi:arrow-down"></ha-icon>${t(this.hass, "messages.pending", { n: waiting })}
      </button>`;
    }
    const count = this._counts?.get(conversation.key) || 0;
    const newest = count >= NOTICE_FROM ? [...conversation.messages].reverse().find((m) => this._isNew(m)) : null;
    const who = newest ? newest.from_name || this._nodeName(newest.from) : "";
    return html`<button class="scroll-down ${who ? "extended" : ""}" title=${t(this.hass, "messages.scroll_down")} @click=${() => { this._hold = null; this.updateComplete.then(() => this._scrollDown()); }}>
      <ha-icon icon="mdi:arrow-down"></ha-icon>${who ? html`<span>${who} +${count - 1}</span>` : ""}
    </button>`;
  }

  /* Tekst z pola w postaci, w jakiej idzie do radia. */
  _outgoing(text = this._draft) {
    return encodeMentions(text || "", this._mentioned);
  }

  _mentionName(num) {
    const node = (this.nodes || []).find((n) => n.node_id === num);
    return node?.long_name || node?.short_name || "";
  }

  _input() {
    return this.renderRoot.querySelector(".input-box textarea");
  }

  /* Wstawia zmieniony tekst do pola, pilnując limitu, i zostawia kursor tam, gdzie trzeba. */
  async _setDraft(value, start, end = start) {
    if (byteLength(this._outgoing(value)) > COMPOSER_MAX_BYTES) return;
    this._draft = value;
    await this.updateComplete;
    const input = this._input();
    if (!input) return;
    input.focus();
    input.setSelectionRange(start, end);
    this._cursor = end;
    this._growInput();
  }

  _format(mark) {
    const input = this._input();
    if (!input) return;
    const next = toggleWrap(this._draft, input.selectionStart, input.selectionEnd, mark);
    this._setDraft(next.value, next.start, next.end);
  }

  _insertLink() {
    const { start, end, url } = this._link;
    this._link = null;
    if (!/^https?:\/\/\S+$/.test(url.trim())) return;
    const label = this._draft.slice(start, end) || url.trim();
    const text = `[${label}](${url.trim()})`;
    this._setDraft(this._draft.slice(0, start) + text + this._draft.slice(end), start + text.length);
  }

  _pickMention(mention, candidate) {
    let name = candidate.name;
    if (this._mentioned.has(name) && this._mentioned.get(name) !== candidate.id) name = `${name} (${candidate.short})`;
    this._mentioned.set(name, candidate.id);
    const text = `@${name} `;
    this._setDraft(this._draft.slice(0, mention.start) + text + this._draft.slice(this._cursor), mention.start + text.length);
  }

  /* Podpowiedzi po „@” nad polem pisania. */
  _renderMentions() {
    const mention = this._focused ? mentionAt(this._draft || "", this._cursor) : null;
    const found = mention ? mentionCandidates(this.nodes, mention.query) : [];
    if (!found.length) return "";
    return html`<div class="mentions">
      ${found.map((c) => html`<button @pointerdown=${(e) => e.preventDefault()} @click=${() => this._pickMention(mention, c)}>
        <b>${c.short}</b><span>${c.name}</span>
      </button>`)}
    </div>`;
  }

  _renderFormatBar() {
    if (this._link) {
      return html`<div class="link-row">
        <input type="url" placeholder=${t(this.hass, "messages.link_hint")} .value=${this._link.url}
          @input=${(e) => (this._link = { ...this._link, url: e.target.value })}
          @keydown=${(e) => { if (e.key === "Enter") this._insertLink(); }} />
        <button class="schedule-chip" @click=${() => this._insertLink()}>${t(this.hass, "messages.insert")}</button>
        <button class="schedule-chip" @click=${() => (this._link = null)}>✕</button>
      </div>`;
    }
    if (!this._focused || !this._draft) return "";
    const button = (icon, key, action) => html`<button title=${t(this.hass, `messages.${key}`)} @pointerdown=${(e) => e.preventDefault()} @click=${action}>
      <ha-icon icon=${icon}></ha-icon>
    </button>`;
    return html`<div class="format-bar">
      ${button("mdi:format-bold", "format_bold", () => this._format("**"))}
      ${button("mdi:format-italic", "format_italic", () => this._format("*"))}
      ${button("mdi:format-strikethrough", "format_strike", () => this._format("~~"))}
      ${button("mdi:code-tags", "format_code", () => this._format("`"))}
      ${button("mdi:link", "format_link", () => {
        const input = this._input();
        this._link = { start: input.selectionStart, end: input.selectionEnd, url: "" };
      })}
    </div>`;
  }

  _sameGroup(older, newer) {
    return Boolean(older) && older.direction === newer.direction
      && (newer.direction === "out" || older.from === newer.from)
      && Math.abs(newer.ts - older.ts) <= GROUPING_WINDOW_MS
      && new Date(older.ts).toDateString() === new Date(newer.ts).toDateString();
  }

  /* „Dziś”, „Wczoraj” albo data nad pierwszą wiadomością dnia. */
  _renderDate(older, message) {
    const day = new Date(message.ts);
    if (older && new Date(older.ts).toDateString() === day.toDateString()) return "";
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const label = day.toDateString() === new Date().toDateString() ? t(this.hass, "messages.today")
      : day.toDateString() === yesterday.toDateString() ? t(this.hass, "messages.yesterday")
        : day.toLocaleDateString(this.hass.language);
    return html`<div class="date-separator"><span>${label}</span></div>`;
  }

  /* Nagłówek grupy: znacznik węzła, nazwa i godzina; własne po prawej, w odwrotnej kolejności. */
  _renderSender(conversation, message) {
    const own = message.direction === "out";
    const name = own ? this._mentionName(message.from) || t(this.hass, "messages.you") : message.from_name || this._nodeName(message.from);
    const when = new Date(message.ts).toLocaleTimeString(this.hass.language, { hour: "2-digit", minute: "2-digit" });
    return html`<div class="sender">
      ${this._renderChip(message.from)}
      <span class="sender-name">${name}</span>
      <span class="when" title=${new Date(message.ts).toLocaleString(this.hass.language)}>${when}</span>
      ${!own && conversation.kind === "channel" && isMuted(this._mutes, this._senderMuteKey(conversation, message))
        ? html`<ha-icon class="muted-icon" icon="mdi:volume-off" title=${t(this.hass, "messages.muted")}></ha-icon>`
        : ""}
    </div>`;
  }

  /* Klawiatura telefonu i rosnące pole zmniejszają wątek — kto czytał na dole, zostaje na dole. */
  _watchThread(thread) {
    if (this._resizeOf === thread || !window.ResizeObserver) return;
    this._resize?.disconnect();
    this._resize = new ResizeObserver(() => {
      if (this._stick && thread.clientHeight) thread.scrollTop = thread.scrollHeight;
    });
    this._resize.observe(thread);
    this._resizeOf = thread;
  }

  /* Pole rośnie razem z tekstem do trzech linii, jak w aplikacji. */
  _growInput() {
    const input = this.renderRoot?.querySelector(".input-box textarea");
    if (!input || !input.clientWidth) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 80)}px`;
    const thread = this.renderRoot.querySelector(".thread");
    if (thread && this._stick) thread.scrollTop = thread.scrollHeight;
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

  /* Tekst wiadomości z klikalnymi linkami (nowa karta, bez przekazywania źródła);
     przy szukaniu trafienia są zaznaczone. */
  _renderText(text, query = "") {
    const plain = (piece) => splitLinks(piece).map((part) =>
      part.type === "link"
        ? html`<a class="msg-link" href=${part.value} target="_blank" rel="noopener noreferrer" @click=${(e) => e.stopPropagation()}>${this._highlight(part.value, query)}</a>`
        : this._highlight(part.value, query)
    );
    return html`${formatted(text, plain, (num) => this._mentionName(num))}`;
  }

  _highlight(text, query) {
    if (!query) {
      return text;
    }
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // split z grupą: nieparzyste elementy to trafienia
    return text.split(new RegExp(`(${escaped})`, "giu")).map((piece, i) => (i % 2 ? html`<mark>${piece}</mark>` : piece));
  }

  _searchFor(conversation) {
    return conversation && this._search && this._search.key === conversation.key ? this._search : null;
  }

  _matches(conversation) {
    const query = this._searchFor(conversation)?.query.trim().toLocaleLowerCase();
    return query ? conversation.messages.filter((m) => m.text.toLocaleLowerCase().includes(query)) : [];
  }

  _toggleSearch(conversation) {
    if (this._searchFor(conversation)) {
      this._search = null;
      return;
    }
    this._search = { key: conversation.key, query: "", index: null };
    this.updateComplete.then(() => this.renderRoot.querySelector(".search-bar input")?.focus());
  }

  /* step: -1 starsze, +1 nowsze. Pierwsze zatwierdzenie idzie do najnowszego trafienia (jak w aplikacji). */
  _searchStep(conversation, step) {
    const matches = this._matches(conversation);
    if (!matches.length) {
      return;
    }
    const current = this._search.index;
    const index = current === null ? matches.length - 1 : (current + step + matches.length) % matches.length;
    this._search = { ...this._search, index };
    this._scrollTo(matches[index]);
  }

  _renderSearchBar(conversation) {
    const search = this._searchFor(conversation);
    if (!search) {
      return "";
    }
    const total = this._matches(conversation).length;
    const current = search.index === null || !total ? 0 : total - Math.min(search.index, total - 1);
    return html`<div class="search-bar">
      <input
        type="search"
        .value=${search.query}
        placeholder=${t(this.hass, "messages.search")}
        @input=${(e) => (this._search = { ...search, query: e.target.value, index: null })}
        @keydown=${(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            this._searchStep(conversation, e.shiftKey ? 1 : -1);
          } else if (e.key === "Escape") {
            this._search = null;
          }
        }}
      />
      <span class="search-count">${search.query.trim() ? (total ? `${current}/${total}` : t(this.hass, "messages.search_none")) : ""}</span>
      <button title=${t(this.hass, "messages.search_older")} ?disabled=${!total} @click=${() => this._searchStep(conversation, -1)}>
        <ha-icon icon="mdi:chevron-up"></ha-icon>
      </button>
      <button title=${t(this.hass, "messages.search_newer")} ?disabled=${!total} @click=${() => this._searchStep(conversation, 1)}>
        <ha-icon icon="mdi:chevron-down"></ha-icon>
      </button>
      <button title=${t(this.hass, "messages.search_close")} @click=${() => (this._search = null)}>✕</button>
    </div>`;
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

  /* Plakietka z krótką nazwą w kolorze węzła — tym samym co na liście węzłów i w aplikacji. */
  _bubbleStyle(message) {
    const own = (this.nodes || []).find((n) => n.is_gateway)?.node_id;
    const num = Number(message.direction === "out" ? own : message.from) >>> 0;
    if (!num) return "";
    const [r, g, b] = [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    const node = `rgb(${r},${g},${b})`;
    return `background:linear-gradient(180deg, color-mix(in srgb, ${node} 22%, var(--card-background-color)), color-mix(in srgb, ${node} 6%, var(--card-background-color)));color:var(--primary-text-color);border:1px solid color-mix(in srgb, ${node} 70%, transparent)`;
  }

  _renderChip(nodeId) {
    const num = Number(nodeId) >>> 0;
    if (!num) return "";
    const [r, g, b] = [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5;
    const node = (this.nodes || []).find((n) => n.node_id === num);
    return html`<span class="chip" style="background:rgb(${r},${g},${b});color:${light ? "#000" : "#fff"}"
      >${node?.short_name || num.toString(16).padStart(8, "0").slice(-4)}</span
    >`;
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

  _canCheckHeard(conversation, message) {
    return Boolean(
      conversation.kind === "channel" && message.id && this._hasSources()
        && this._history.sources.some((s) => ["meshview", "lorastats", "mqtt"].includes(s.type))
    );
  }

  /* Klucz rozmowy: "ch:<index>" dla kanału, "dm:<node_id>" dla rozmowy prywatnej. */
  _conversationKey(message) {
    return conversationKey(message);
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
      // wiadomości z internetu przychodzą po czasie, w którym były wysłane
      conversation.messages.sort((a, b) => a.ts - b.ts);
      const split = splitReactions(conversation.messages);
      conversation.reactions = split.reactions;
      conversation.messages = reassemble(split.messages, (m) => this._conversationKey(m));
      const last = conversation.messages[conversation.messages.length - 1];
      conversation.lastTs = last ? last.ts : 0;
      conversation.preview = last ? last.text : "";
    }
    // kanały w kolejności z radia (0, 1, 2…), rozmowy prywatne od najnowszej
    list.sort((a, b) =>
      a.kind !== b.kind ? (a.kind === "channel" ? -1 : 1)
        : a.kind === "channel" ? a.channelIndex - b.channelIndex
          : b.lastTs - a.lastTs
    );
    return list;
  }

  _activeConversation(conversations) {
    if (!conversations.length) {
      return null;
    }
    // bez wyboru otwieramy rozmowę z najnowszą wiadomością, choć lista idzie po numerach kanałów
    return conversations.find((c) => c.key === this._selected)
      || conversations.reduce((best, c) => (c.lastTs > best.lastTs ? c : best), conversations[0]);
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
    this._menuFor = message;
  }

  _renderMenu(conversation) {
    const message = this._menuFor;
    if (!message) {
      return "";
    }
    const retry = message.direction === "out" && this._statusOf(message).retryable;
    const items = [
      message.id ? { id: "reply", icon: "mdi:reply", label: t(this.hass, "messages.reply") } : null,
      { id: "copy", icon: "mdi:content-copy", label: t(this.hass, "messages.copy") },
      retry ? { id: "retry", icon: "mdi:refresh", label: t(this.hass, "messages.retry") } : null,
      { id: "forward", icon: "mdi:share", label: t(this.hass, "messages.forward") },
      conversation.kind === "channel" && message.direction === "in"
        ? { id: "mute", icon: "mdi:account-voice-off", label: t(this.hass, "messages.mute_sender") }
        : null,
      { id: "info", icon: "mdi:information-outline", label: t(this.hass, "messages.details") },
      { id: "select", icon: "mdi:checkbox-marked-circle-outline", label: t(this.hass, "messages.select") },
      { id: "delete", icon: "mdi:trash-can-outline", label: t(this.hass, "messages.delete") },
    ].filter(Boolean);
    return html`<mesh-sheet
      .heading=${t(this.hass, "messages.menu_title")}
      .items=${items}
      @close=${() => (this._menuFor = null)}
      @pick=${(e) => this._menuAction(e.detail, conversation, message)}
    ></mesh-sheet>`;
  }

  async _menuAction(action, conversation, message) {
    this._menuFor = null;
    if (action === "reply") {
      this._replyTo = { key: conversation.key, message };
      await this.updateComplete;
      this.renderRoot.querySelector("textarea")?.focus();
    } else if (action === "copy") {
      // bez „await” przed kopiowaniem: iPhone pozwala kopiować tylko prosto z kliknięcia
      const ok = await copyText(message.text);
      this._toast(t(this.hass, ok ? "messages.copied" : "messages.copy_failed"));
    } else if (action === "retry") {
      await this._retry(conversation, message);
    } else if (action === "mute") {
      this._muteFor = { key: this._senderMuteKey(conversation, message), name: this._senderName(message) };
    } else if (action === "forward") {
      this._forward = message;
    } else if (action === "info") {
      this._info = { id: message.id, ts: message.ts };
    } else if (action === "delete") {
      await this._deleteMessage(conversation, message);
    } else if (action === "select") {
      this._bar = null;
      this._togglePicked(this._messageKey(message));
    }
  }

  _togglePicked(key) {
    const next = new Set(this._picked);
    if (!next.delete(key)) next.add(key);
    this._picked = next;
  }

  _pickedMessages(conversation) {
    return (conversation?.messages || []).filter((m) => this._picked.has(this._messageKey(m)));
  }

  /* Pasek zaznaczania zamiast nagłówka, jak w aplikacji: cofnij, liczba, kopiuj, usuń, wszystkie. */
  _renderSelectionBar(conversation) {
    const button = (icon, key, action) => html`<button title=${t(this.hass, `messages.${key}`)} @click=${action}>
      <ha-icon icon=${icon}></ha-icon>
    </button>`;
    return html`<div class="pane-header selection">
      ${button("mdi:arrow-left", "select_clear", () => (this._picked = new Set()))}
      <span class="pane-title">${this._picked.size}</span>
      ${button("mdi:content-copy", "copy", async () => {
        const text = this._pickedMessages(conversation).map((m) => m.text).join("\n");
        const ok = await copyText(text);
        this._toast(t(this.hass, ok ? "messages.copied" : "messages.copy_failed"));
        this._picked = new Set();
      })}
      ${button("mdi:trash-can-outline", "delete", () => (this._confirmPicked = true))}
      ${button("mdi:select-all", "select_all", () => {
        const all = conversation.messages.map((m) => this._messageKey(m));
        this._picked = new Set(this._picked.size === all.length ? [] : all);
      })}
    </div>`;
  }

  async _deletePicked(conversation) {
    this._confirmPicked = false;
    const messages = this._pickedMessages(conversation);
    this._picked = new Set();
    for (const message of messages) {
      await this._deleteMessage(conversation, message);
    }
  }

  _toast(message) {
    this.dispatchEvent(new CustomEvent("hass-notification", { detail: { message }, bubbles: true, composed: true }));
  }

  /* Ponowienie jak w aplikacji: nowa wysyłka, a nieudany wpis znika z historii. */
  async _retry(conversation, message) {
    const extra = message.reply_id ? { reply_id: message.reply_id } : {};
    console.debug("MT_SW: ponowienie wiadomości");
    if (await this._sendText(conversation, message.text, extra)) {
      await this._deleteMessage(conversation, message);
    }
  }

  async _forwardTo(key, conversations) {
    const message = this._forward;
    this._forward = null;
    const target = conversations.find((c) => c.key === key);
    if (!message || !target) {
      return;
    }
    this._selected = target.key;
    console.debug("MT_SW: przekazanie wiadomości");
    await this._sendText(target, message.text);
  }

  _renderForward(conversations) {
    if (!this._forward) {
      return "";
    }
    const items = conversations.map((c) => ({
      id: c.key,
      icon: c.kind === "channel" ? "mdi:pound" : "mdi:account",
      label: c.name,
    }));
    return html`<mesh-sheet
      .heading=${t(this.hass, "messages.forward_to")}
      .items=${items}
      @close=${() => (this._forward = null)}
      @pick=${(e) => this._forwardTo(e.detail, conversations)}
    ></mesh-sheet>`;
  }

  _findById(conversation, id) {
    return conversation.messages.find((m) => (m.split ? m.split.parts : [m]).some((part) => part.id === id));
  }

  _senderName(message) {
    return message.direction === "out" ? t(this.hass, "messages.you") : message.from_name || this._nodeName(message.from);
  }

  _renderQuote(conversation, message) {
    if (!message.reply_id || message.emoji) {
      return "";
    }
    const quoted = this._findById(conversation, message.reply_id);
    return html`<button class="quote" @click=${(e) => { e.stopPropagation(); if (quoted) { this._scrollTo(quoted); } }}>
      ${quoted
        ? html`<b>${this._senderName(quoted)}</b><span>${plainText(quoted.text, (n) => this._mentionName(n))}</span>`
        : html`<span>${t(this.hass, "messages.quote_missing")}</span>`}
    </button>`;
  }

  /* Przewija sam wątek (scrollIntoView potrafi przesunąć całą stronę Home Assistanta). */
  _scrollTo(message) {
    const thread = this.renderRoot.querySelector(".thread");
    const row = thread?.querySelector(`[data-key="${this._messageKey(message)}"]`);
    if (row) {
      thread.scrollTop += row.getBoundingClientRect().top - thread.getBoundingClientRect().top - thread.clientHeight / 3;
    }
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
    // własna wiadomość ma być widoczna także po przewinięciu w górę
    this._forceBottom = true;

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

  _replyFor(conversation) {
    return conversation && this._replyTo && this._replyTo.key === conversation.key ? this._replyTo.message : null;
  }

  async _send(conversation) {
    const reply = this._replyFor(conversation);
    if (await this._sendText(conversation, this._outgoing().trim(), reply ? { reply_id: reply.id } : {})) {
      this._clearDraft(conversation.key);
      this._replyTo = null;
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

  /* Usuwa wiadomość razem z wszystkimi jej częściami i reakcjami na nią. */
  async _deleteMessage(conversation, message) {
    if (this._deleting) {
      return;
    }
    this._deleting = true;
    const parts = message.split ? message.split.parts : [message];
    const reactions = parts.flatMap((part) => conversation.reactions.get(part.id) || []);
    try {
      for (const item of [...parts, ...reactions]) {
        await this.hass.callWS({
          type: "meshtastic/delete_message",
          entry_id: this.entryId,
          ts: item.ts,
          message_id: item.id ?? null,
        });
      }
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
    // klawiatura ekranowa: Enter to nowa linia, wysyła przycisk (jak w aplikacji)
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !matchMedia("(pointer: coarse)").matches) {
      event.preventDefault();
      this._send(conversation);
    }
  }

  /* Stan wiadomości wychodzącej; dla złożonej z części — najgorszy ze wszystkich części. */
  _statusOf(message) {
    const parts = message.split ? message.split.parts : [message];
    return combineStatuses(parts.map((part) => outgoingStatus(this.hass, part)));
  }

  /* Linijka pod odebraną wiadomością jak w aplikacji: podpis, kłódka, droga (internet, MQTT), potem przy
     połączeniu bezpośrednim SNR i RSSI, a po skokach ich liczba, kreski i przekaźnik. */
  _renderDiagnostics(conversation, message) {
    const hops = message.hops_away;
    let way;
    if (message.internet) {
      way = html`<ha-icon icon="mdi:cloud-download-outline"></ha-icon><span>${t(this.hass, "messages.internet")}</span>`;
    } else {
      const mqtt = message.via_mqtt ? html`<ha-icon icon="mdi:cloud-outline" title="MQTT"></ha-icon>` : "";
      if (hops === 0 && !message.via_mqtt) {
        way = html`
          ${typeof message.rx_snr === "number"
            ? signalValue(this.hass, "snr", message.rx_snr, `SNR: ${message.rx_snr.toFixed(2)} dB`)
            : ""}
          ${typeof message.rx_rssi === "number" && message.rx_rssi !== 0
            ? signalValue(this.hass, "rssi", message.rx_rssi, `RSSI: ${message.rx_rssi} dBm`)
            : ""}`;
      } else {
        const known = typeof hops === "number";
        const [relay] = message.relay_node && hops !== 0 && !message.via_mqtt
          ? relayNodes(this.nodes, { node_id: message.from }, message.relay_node)
          : [];
        way = html`${mqtt}
          <span class="hops" title=${known ? formatHops(this.hass, hops) : ""}>
            <ha-svg-icon .path=${HOP_ICON} .viewBox=${"0 0 960 960"}></ha-svg-icon>${known ? hops : "?"}
            ${known && hops > 0
              ? html`<span class="hop-bars">${[0, 1, 2, 3, 4, 5, 6].map(
                  (i) => html`<i class=${i + 1 === Math.min(hops, 7) ? `lit bar${i}` : ""}></i>`
                )}</span>`
              : ""}
            ${relay ? html`<span>${t(this.hass, "nodes.via")}</span>${this._renderChip(relay.node_id)}` : ""}
          </span>`;
      }
    }
    return html`
      ${message.xeddsa_signed
        ? html`<ha-icon class="signed-icon" icon="mdi:shield-check" title=${t(this.hass, "messages.signed")}></ha-icon>`
        : ""}
      ${this._channelKeyOnly(conversation, message)
        ? html`<button
            class="key-only"
            title=${t(this.hass, "keyonly.title")}
            @click=${(e) => { e.stopPropagation(); this._toast(t(this.hass, "keyonly.info")); }}
          ><ha-icon icon="mdi:lock-open-variant"></ha-icon></button>`
        : ""}
      ${way}
      ${message.replayed ? html`<span>${t(this.hass, "messages.replayed")}</span>` : ""}
    `;
  }

  /* Pod własną wiadomością jak w aplikacji: ikona i opis stanu w jego kolorze. */
  _renderAck(message) {
    const status = this._statusOf(message);
    const dm = message.to_node !== null && message.to_node !== undefined;
    const icon = {
      pending: "mdi:cloud-sync-outline",
      sent: "mdi:cloud-check-outline",
      ok: "mdi:check-circle-outline",
      error: "mdi:alert-circle-outline",
    }[status.kind];
    let color = status.kind;
    if (message.ack_forged && status.kind !== "error" && status.kind !== "ok") color = "warn";
    else if (message.want_ack === false && !message.ack) color = "plain";
    else if (status.kind === "sent") color = dm ? "network" : "ok";
    const title = status.detail ? `${status.text} — ${status.detail}` : status.text;
    return html`<span class="status ${color}" title=${title}><ha-icon icon=${icon}></ha-icon><span>${status.text}</span></span>`;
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

  _renderMessage(conversation, message, grouped = false) {
    const key = this._messageKey(message);
    return html`
      <div class="bubble-row ${message.direction} ${grouped ? "grouped" : ""} ${this._picked.size ? (this._picked.has(key) ? "picked" : "unpicked") : ""}" data-key=${key}>
        ${this._bar === key ? this._renderQuickBar(conversation, message) : ""}
        ${grouped ? "" : this._renderSender(conversation, message)}
        <div class="swipe-wrap">
        <ha-icon class="swipe-icon" icon="mdi:reply"></ha-icon>
        <div
          class="bubble"
          style="cursor: pointer;touch-action: pan-y;${this._bubbleStyle(message)}"
          @pointerdown=${(e) => {
            if (message.id && !this._picked.size) swipeStart(e, () => this._menuAction("reply", conversation, message));
          }}
          @click=${(e) => {
            if (this._picked.size) {
              e.preventDefault();
              this._togglePicked(key);
            } else {
              this._bar = this._bar === key ? null : key;
            }
          }}
        >
          ${this._renderQuote(conversation, message)}
          <div class="text">${this._renderText(message.text, this._searchFor(conversation)?.query.trim())}</div>
          ${this._renderSplitNote(message)}
          ${this._renderImages(message.text)}
          <div
            class="meta"
            title=${t(this.hass, "messages.show_details")}
            @click=${(e) => {
              // dotknięcie linijki pod tekstem od razu otwiera szczegóły (bez paska reakcji);
              // przy zaznaczaniu zaznacza dymek
              if (this._picked.size) return;
              e.stopPropagation();
              this._bar = null;
              this._info = { id: message.id, ts: message.ts };
            }}
          >
            ${message.direction === "out" && !message.internet ? this._renderAck(message) : this._renderDiagnostics(conversation, message)}
          </div>
        </div>
        </div>
        ${this._renderReactions(conversation, message)}
      </div>
    `;
  }

  async _loadHistory(again = false) {
    if (!this.hass || !this.entryId || (!again && this._historyEntry === this.entryId)) {
      return;
    }
    this._historyEntry = this.entryId;
    try {
      this._history = await this.hass.callWS({ type: "meshtastic/history_get", entry_id: this.entryId });
    } catch (err) {
      console.warn("MT_SW: nie wczytano źródeł uzupełniania", err);
    }
  }

  async _dismissGap() {
    try {
      this._history = await this.hass.callWS({ type: "meshtastic/history_set", entry_id: this.entryId, dismiss_gap: true });
    } catch (err) {
      console.error("MT_SW: nie zamknięto paska uzupełniania", err);
    }
  }

  /* Źródła dodaje i czyta tylko administrator. */
  _hasSources() {
    return Boolean(this.hass?.user?.is_admin !== false && this._history?.sources.length);
  }

  _openFetch(conversation) {
    this._fetchOpen = { channelIndex: conversation.channelIndex, name: conversation.name };
  }

  _renderGap(conversation) {
    if (conversation?.kind !== "channel" || !this._hasSources() || !this._history.gap_since) {
      return "";
    }
    return html`<div class="gap-bar">
      <span>${historyText(this.hass, "title")}?</span>
      <button @click=${() => this._openFetch(conversation)}>${historyText(this.hass, "fetch")}</button>
      <button title=${historyText(this.hass, "close")} @click=${() => this._dismissGap()}>✕</button>
    </div>`;
  }

  async _loadOutbox() {
    if (!this.hass || !this.entryId || this._outboxEntry === this.entryId || this.hass.user?.is_admin === false) {
      return;
    }
    this._outboxEntry = this.entryId;
    try {
      this._outbox = await this.hass.callWS({ type: "meshtastic/outbox_get", entry_id: this.entryId });
    } catch (err) {
      console.warn("MT_SW: nie wczytano wiadomości zaplanowanych", err);
    }
  }

  async _setOutbox(data) {
    try {
      this._outbox = await this.hass.callWS({ type: "meshtastic/outbox_set", entry_id: this.entryId, ...data });
      return true;
    } catch (err) {
      console.error("MT_SW: nie zapisano kolejki wiadomości", err);
      this._error = t(this.hass, "later.failed");
      return false;
    }
  }

  _targetOf(conversation) {
    return conversation.kind === "channel" ? { channel_index: conversation.channelIndex } : { node_id: conversation.nodeId };
  }

  _openLater(conversation) {
    const next = new Date(Date.now() + 3600 * 1000);
    next.setMinutes(0, 0, 0);
    this._later = { conversation, day: next.getDate() === new Date().getDate() ? 0 : 1, time: `${String(next.getHours()).padStart(2, "0")}:00` };
  }

  _laterTime() {
    const [hours, minutes] = (this._later.time || "").split(":").map(Number);
    const at = new Date();
    at.setDate(at.getDate() + this._later.day);
    at.setHours(hours, minutes, 0, 0);
    return Number.isNaN(at.getTime()) ? 0 : Math.floor(at.getTime() / 1000);
  }

  async _schedule(sendAt) {
    const text = this._outgoing().trim();
    const conversation = this._later.conversation;
    this._later = null;
    if (text && (await this._setOutbox({ add: { text, send_at: sendAt, ...this._targetOf(conversation) } }))) {
      this._clearDraft(conversation.key);
    }
  }

  _renderLater() {
    if (!this._later) {
      return "";
    }
    const chosen = this._laterTime();
    const dm = this._later.conversation.kind === "dm";
    const days = [0, 1, 2, 3, 4, 5, 6];
    return html`<div class="later-backdrop" @click=${() => (this._later = null)}>
      <div class="later-dialog" @click=${(e) => e.stopPropagation()}>
        <h3>${t(this.hass, "later.title")}</h3>
        <div class="later-row">
          ${days.map((day) => {
            const date = new Date();
            date.setDate(date.getDate() + day);
            return html`<button class=${day === this._later.day ? "on" : ""} @click=${() => (this._later = { ...this._later, day })}>
              ${date.toLocaleDateString(this.hass.language, { day: "numeric", month: "numeric" })}
            </button>`;
          })}
        </div>
        <input type="time" .value=${this._later.time} @input=${(e) => (this._later = { ...this._later, time: e.target.value })} />
        <p>${t(this.hass, "later.info")}</p>
        <div class="later-row end">
          <button @click=${() => (this._later = null)}>${t(this.hass, "messages.reply_cancel")}</button>
          ${dm ? html`<button @click=${() => this._schedule(0)}>${t(this.hass, "later.available")}</button>` : ""}
          <button class="on" ?disabled=${chosen * 1000 <= Date.now()} @click=${() => this._schedule(this._laterTime())}>${t(this.hass, "later.schedule")}</button>
        </div>
      </div>
    </div>`;
  }

  /* Czekające wiadomości: dymki pod najnowszą, z terminem i krzyżykiem. */
  _renderWaiting(conversation) {
    const items = (this._outbox?.waiting || []).filter((item) =>
      conversation?.kind === "channel" ? item.channel_index === conversation.channelIndex : item.node_id === conversation?.nodeId
    );
    return items.map(
      (item) => html`<div class="bubble-row out">
        <div class="bubble waiting">
          <div class="text">${item.text}</div>
          <div class="meta">
            <ha-icon icon="mdi:clock-outline"></ha-icon>
            <span>${t(this.hass, "later.status")} · ${item.send_at
              ? new Date(item.send_at * 1000).toLocaleString(this.hass.language, { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })
              : t(this.hass, "later.available")}</span>
            <button title=${t(this.hass, "messages.reply_cancel")} @click=${() => this._setOutbox({ cancel: item.id })}>✕</button>
          </div>
        </div>
      </div>`
    );
  }

  async _quickPick(conversation, { message, instant }) {
    if (instant) {
      if (!this._sending) {
        await this._sendText(conversation, message);
      }
      return;
    }
    const next = this._draft ? `${this._draft} ${message}` : message;
    if (byteLength(next) <= COMPOSER_MAX_BYTES) {
      this._draft = next;
    }
  }

  /* Odebrane z ostatnich 24 godzin ze wszystkich rozmów, najnowsze na górze. */
  _renderRecent(conversations) {
    if (!this._recent) {
      return "";
    }
    const since = Date.now() - 24 * 3600 * 1000;
    const items = conversations
      .flatMap((c) => c.messages.filter((m) => m.direction === "in" && m.ts >= since).map((m) => ({ c, m })))
      .sort((a, b) => b.m.ts - a.m.ts)
      .slice(0, 200)
      .map(({ c, m }) => ({
        id: `${c.key}#${this._messageKey(m)}`,
        icon: c.kind === "channel" ? "mdi:pound" : "mdi:account",
        label: `${new Date(m.ts).toLocaleTimeString(this.hass.language, { hour: "2-digit", minute: "2-digit" })} ${this._senderName(m)}: ${m.text}`,
      }));
    return html`<mesh-sheet
      .heading=${t(this.hass, items.length ? "recent.title" : "recent.empty")}
      .items=${items}
      @close=${() => (this._recent = false)}
      @pick=${async (e) => {
        this._recent = false;
        const [key, messageKey] = e.detail.split("#");
        this._selected = key;
        await this.updateComplete;
        const [ts, id] = messageKey.split(":");
        this._scrollTo({ ts: Number(ts), id: Number(id) });
      }}
    ></mesh-sheet>`;
  }

  async _saveNote() {
    const { index, text } = this._noteFor;
    this._noteFor = null;
    try {
      const result = await this.hass.callWS({ type: "meshtastic/set_channel_note", entry_id: this.entryId, channel_index: index, note: text });
      this._notes = { ...result.notes };
    } catch (err) {
      console.error("MT_SW: nie zapisano notatki kanału", err);
      this._error = t(this.hass, "later.failed");
    }
  }

  _renderNote() {
    if (!this._noteFor) {
      return "";
    }
    return html`<div class="later-backdrop" @click=${() => (this._noteFor = null)}>
      <div class="later-dialog" @click=${(e) => e.stopPropagation()}>
        <h3>${t(this.hass, "note.channel_title")}</h3>
        <textarea rows="3" maxlength="200" style="width: 100%; box-sizing: border-box; font: inherit"
          .value=${this._noteFor.text} @input=${(e) => (this._noteFor = { ...this._noteFor, text: e.target.value })}></textarea>
        <p>${t(this.hass, "note.info")}</p>
        <div class="later-row end">
          <button @click=${() => (this._noteFor = null)}>${t(this.hass, "messages.reply_cancel")}</button>
          <button class="on" @click=${() => this._saveNote()}>${t(this.hass, "note.save")}</button>
        </div>
      </div>
    </div>`;
  }

  /* Rozmowa prywatna z kimś, kto ma klucz publiczny, a odpowiedź przyszła tylko kluczem kanału. */
  _channelKeyOnly(conversation, message) {
    return (
      conversation.kind === "dm" &&
      message.direction === "in" &&
      message.pki === false &&
      (this.nodes || []).some((n) => n.node_id === conversation.nodeId && n.has_public_key)
    );
  }

  async _loadMutes() {
    if (!this.hass || !this.entryId || this._mutesEntry === this.entryId) {
      return;
    }
    this._mutesEntry = this.entryId;
    try {
      const result = await this.hass.callWS({ type: "meshtastic/mutes", entry_id: this.entryId });
      this._mutes = result.mutes || {};
      this._notes = result.notes || {};
    } catch (err) {
      console.warn("MT_SW: nie udało się pobrać wyciszeń", err);
      this._mutesEntry = null;
    }
  }

  async _setMute(key, duration) {
    this._muteFor = null;
    try {
      const result = await this.hass.callWS({ type: "meshtastic/set_mute", entry_id: this.entryId, key, duration });
      this._mutes = result.mutes || {};
    } catch (err) {
      console.error("MT_SW: nie udało się zmienić wyciszenia", err);
      this._error = t(this.hass, "messages.mute_failed");
    }
  }

  _muteStatus(key) {
    if (!isMuted(this._mutes, key)) {
      return t(this.hass, "messages.mute_off");
    }
    const until = this._mutes[key];
    return until === 0
      ? t(this.hass, "messages.mute_on_always")
      : t(this.hass, "messages.mute_on_until", { time: new Date(until).toLocaleString(this.hass.language) });
  }

  _renderMute() {
    const target = this._muteFor;
    if (!target) {
      return "";
    }
    const items = [
      isMuted(this._mutes, target.key) ? { id: "off", icon: "mdi:volume-high", label: t(this.hass, "messages.unmute") } : null,
      ...MUTE_OPTIONS.map(([id]) => ({ id, icon: "mdi:volume-off", label: t(this.hass, `messages.mute_${id}`) })),
    ].filter(Boolean);
    return html`<mesh-sheet
      .heading=${t(this.hass, "messages.mute_title", { name: target.name })}
      .items=${items}
      @close=${() => (this._muteFor = null)}
      @pick=${(e) => this._setMute(target.key, e.detail === "off" ? 0 : MUTE_OPTIONS.find(([id]) => id === e.detail)[1])}
    >
      <div class="sheet-note">
        ${this._muteStatus(target.key)}
        ${target.radioMuted ? html`<br />${t(this.hass, "messages.mute_radio")}` : ""}
      </div>
    </mesh-sheet>`;
  }

  _senderMuteKey(conversation, message) {
    return `${conversation.key}|${message.from}`;
  }

  /* Akcje rozmowy (dawny pasek nad wątkiem) — menu pod trzema kropkami, z opisami. */
  _renderConversationMenu(conversation) {
    if (!this._menuOpen || !conversation) {
      return "";
    }
    const muted = isMuted(this._mutes, conversation.key);
    const channel = conversation.kind === "channel";
    const items = [
      { id: "search", icon: "mdi:magnify", label: t(this.hass, "messages.search") },
      {
        id: "mute",
        icon: muted ? "mdi:volume-off" : "mdi:volume-high",
        label: t(this.hass, muted ? "messages.muted" : "messages.mute"),
      },
      channel && this._hasSources()
        ? { id: "fetch", icon: "mdi:cloud-download-outline", label: historyText(this.hass, "title") }
        : null,
      channel && this.hass.user?.is_admin !== false
        ? { id: "note", icon: "mdi:note-text-outline", label: t(this.hass, "note.channel_title") }
        : null,
      {
        id: "quick",
        icon: this._quick ? "mdi:lightning-bolt" : "mdi:lightning-bolt-outline",
        label: t(this.hass, this._quick ? "quick.hide" : "quick.show"),
      },
      this._outbox
        ? {
            id: "retry",
            icon: "mdi:autorenew",
            label: t(this.hass, this._outbox.auto_retry ? "later.retry_on" : "later.retry_off"),
          }
        : null,
      { id: "recent", icon: "mdi:history", label: t(this.hass, "recent.title") },
      { id: "delete", icon: "mdi:trash-can-outline", label: t(this.hass, "messages.delete_conversation") },
    ].filter(Boolean);
    return html`<mesh-sheet
      .heading=${`${channel ? "#" : ""}${conversation.name}`}
      .items=${items}
      @close=${() => (this._menuOpen = false)}
      @pick=${(e) => this._onMenuPick(conversation, e.detail)}
    ></mesh-sheet>`;
  }

  _onMenuPick(conversation, id) {
    this._menuOpen = false;
    if (id === "search") {
      this._open = true;
      this._toggleSearch(conversation);
    } else if (id === "mute") {
      const channel = (this.channels || []).find((c) => c.index === conversation.channelIndex);
      this._muteFor = { key: conversation.key, name: conversation.name, radioMuted: Boolean(channel?.is_muted) };
    } else if (id === "fetch") {
      this._openFetch(conversation);
    } else if (id === "note") {
      this._noteFor = { index: conversation.channelIndex, text: this._notes[conversation.channelIndex] || "" };
    } else if (id === "quick") {
      this._quick = !this._quick;
      localStorage.setItem("mtsw-quick-chat", this._quick ? "1" : "0");
    } else if (id === "retry") {
      const on = !this._outbox.auto_retry;
      this._setOutbox({ auto_retry: on });
      this._toast(t(this.hass, on ? "later.retry_on" : "later.retry_off"));
    } else if (id === "recent") {
      this._recent = true;
    } else if (id === "delete") {
      this._deleteConversation(conversation);
    }
  }

  willUpdate(changed) {
    if (changed.has("entryId")) {
      this._drafts = new Map();
    }
    // Niewysłany tekst zostaje przy swojej rozmowie i nie przechodzi do następnej.
    if (changed.has("_selected")) {
      const drafts = this._drafts || (this._drafts = new Map());
      const previous = changed.get("_selected");
      if (previous) {
        drafts.set(previous, this._draft);
        this._draft = drafts.get(this._selected) || "";
      }
    }
    // Czy przed odświeżeniem widok stał na dole — tylko wtedy nowe wiadomości go przewijają.
    const thread = this.renderRoot && this.renderRoot.querySelector(".thread");
    this._atBottom = !thread || thread.scrollHeight - thread.scrollTop - thread.clientHeight < 60;
  }

  /* Po wysłaniu czyścimy pole tej rozmowy, z której poszedł tekst — także gdy otwarta jest już inna. */
  _clearDraft(key) {
    // _activeKey: rozmowa otwarta sama (bez kliknięcia) nie ma ustawionego _selected.
    if (this._selected === key || this._activeKey === key) {
      this._draft = "";
    } else if (this._drafts) {
      this._drafts.delete(key);
    }
  }

  updated(changed) {
    if (changed.has("outboxEvent") && this.outboxEvent) {
      this._outbox = this.outboxEvent;
    }
    if (changed.has("_selected") && this._selected && this._selected.startsWith("dm:")) {
      askPresenceOnOpen(this.hass, this.entryId, Number(this._selected.slice(3)));
    }
    if (changed.has("hass")) {
      this._loadUiSettings();
    }
    if (changed.has("hass") || changed.has("entryId")) {
      this._loadHistory();
      this._loadOutbox();
      this._loadMutes();
    }
    // Przejście z listy węzłów: rozmowa może jeszcze nie istnieć w historii,
    // więc tworzymy ją pusto przy pierwszym wyborze.
    if (changed.has("selectKey") && this.selectKey) {
      this._selected = this.selectKey;
      this._open = true;
    }
    this._growInput();
    const thread = this.renderRoot && this.renderRoot.querySelector(".thread");
    if (!thread) {
      this._shown = null;
      return;
    }
    this._watchThread(thread);
    // Lista czatów na telefonie chowa wątek — po wejściu liczy się to jako nowe otwarcie.
    if (!thread.clientHeight) {
      this._shown = null;
      this._dropDivider();
      return;
    }
    const opened = this._shown !== this._activeKey;
    if (opened) {
      this._hold = null;
      this._picked = new Set();
    } else if (this._forceBottom) {
      this._hold = null;
    }
    // w trakcie przeglądania trafień nowe wiadomości nie zrzucają widoku na dół
    const searching = this._search && this._search.index !== null && !opened;
    if (opened && thread.querySelector("[data-key]")) {
      this._shown = this._activeKey;
      // jak w aplikacji: rozmowa otwiera się na pierwszej nowej wiadomości, a bez nowych na końcu
      const line = thread.querySelector(".new-divider");
      if (line) {
        thread.scrollTop += line.getBoundingClientRect().top - thread.getBoundingClientRect().top;
      } else {
        thread.scrollTop = thread.scrollHeight;
      }
      this._stick = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 60;
      this._away = !this._stick;
      this._forceBottom = false;
    } else if (!searching && (changed.has("messages") || this._forceBottom) && (this._atBottom || this._forceBottom)) {
      thread.scrollTop = thread.scrollHeight;
      this._forceBottom = false;
    }
    this._stick = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 60;
    this._away = !this._stick;
    this._scheduleRead();
  }

  _pickConversation(conversation) {
    this._selected = conversation.key;
    this._error = null;
    this._bar = null;
  }

  /* Plakietka jak na liście czatów w aplikacji: numer kanału albo krótka nazwa węzła. */
  _renderBadge(conversation) {
    if (conversation.kind !== "channel") return this._renderChip(conversation.key.slice(3));
    return html`<span class="chip index ${conversation.channelIndex ? "other" : ""}">${conversation.channelIndex}</span>`;
  }

  /* Kłódka kanału: zamknięta przy własnym kluczu, otwarta bez klucza albo z kluczem domyślnym. */
  _renderLock(conversation) {
    if (conversation.kind !== "channel") return "";
    const channel = (this.channels || []).find((c) => c.index === conversation.channelIndex);
    if (!channel || (channel.has_psk && !channel.psk)) return "";
    const own = String(channel.psk || "").length > 4;
    return html`<ha-icon class="lock ${own ? "own" : "open"}" icon=${own ? "mdi:lock" : "mdi:lock-open-alert"}></ha-icon>`;
  }

  _shortTime(ts) {
    if (!ts) return "";
    const date = new Date(ts);
    const today = date.toDateString() === new Date().toDateString();
    return today
      ? date.toLocaleTimeString(this.hass.language, { hour: "2-digit", minute: "2-digit" })
      : date.toLocaleDateString(this.hass.language);
  }

  _renderConversationItem(conversation, active) {
    const last = conversation.messages[conversation.messages.length - 1];
    const sender =
      last && conversation.kind === "channel" && last.direction === "in"
        ? (this.nodes || []).find((node) => node.node_id === last.from)?.short_name || last.from_name || ""
        : "";
    const draft = ((this._selected === conversation.key ? this._draft : this._drafts?.get(conversation.key)) || "").trim();
    return html`
      <button
        class="conversation ${active && conversation.key === active.key ? "active" : ""}"
        @click=${() => {
          this._pickConversation(conversation);
          this._open = true;
        }}
      >
        <span class="conversation-top">
          ${this._renderBadge(conversation)} ${this._renderLock(conversation)}
          <span class="conversation-name" style=${this._nameColor(conversation)}>${conversation.name}</span>
          <span class="conversation-time">${this._shortTime(last?.ts)}</span>
          <span
            class="conversation-menu"
            title=${t(this.hass, "messages.conversation_menu")}
            @click=${(e) => {
              e.stopPropagation();
              this._pickConversation(conversation);
              this._menuOpen = true;
            }}
          >
            <ha-icon icon="mdi:dots-vertical"></ha-icon>
          </span>
        </span>
        <span class="conversation-bottom">
          <span class="conversation-last ${draft ? "draft" : ""}">${draft
            ? t(this.hass, "messages.draft", { text: draft })
            : last ? `${sender ? `${sender}: ` : ""}${plainText(last.text, (n) => this._mentionName(n))}` : ""}</span>
          ${isMuted(this._mutes, conversation.key)
            ? html`<ha-icon class="muted-icon" icon="mdi:volume-off" title=${t(this.hass, "messages.muted")}></ha-icon>`
            : ""}
          ${unreadBadge(this._counts?.get(conversation.key))}
        </span>
      </button>
    `;
  }

  /* Kolory nazw jak w aplikacji: główny kanał w kolorze motywu, pozostałe na czerwono, węzeł w swoim kolorze. */
  _nameColor(conversation) {
    if (conversation.kind === "channel") {
      return conversation.channelIndex === 0 ? "color: var(--primary-color)" : "color: var(--error-color, #db4437)";
    }
    const num = Number(conversation.key.slice(3)) >>> 0;
    // jaśniej niż znacznik, żeby ciemne kolory były czytelne
    return `color: color-mix(in srgb, rgb(${(num >> 16) & 255},${(num >> 8) & 255},${num & 255}) 60%, var(--primary-text-color))`;
  }

  _renderSection(kind, title, conversations, active) {
    const list = conversations.filter((c) => c.kind === kind);
    if (!list.length) return "";
    const folded = this._folded[kind];
    return html`
      <button class="sidebar-header" @click=${() => (this._folded = { ...this._folded, [kind]: !folded })}>
        <span>${title} (${list.length})</span>
        <ha-icon icon=${folded ? "mdi:chevron-down" : "mdi:chevron-up"}></ha-icon>
      </button>
      ${folded ? "" : list.map((c) => this._renderConversationItem(c, active))}
    `;
  }

  /* Pasek nad rozmową: powrót (telefon), nazwa i ikony. */
  _renderPaneHeader(conversation) {
    if (!conversation) return "";
    const pl = (this.hass.language || "pl").startsWith("pl");
    const muted = isMuted(this._mutes, conversation.key);
    return html`<div class="pane-header">
      <button class="pane-back" title=${pl ? "Czaty" : "Chats"} @click=${() => { this._open = false; this._bar = null; }}>
        <ha-icon icon="mdi:arrow-left"></ha-icon>
      </button>
      ${this._renderBadge(conversation)} ${this._renderLock(conversation)}
      <span class="pane-title">${conversation.name}</span>
      <button title=${t(this.hass, "messages.search")} @click=${() => this._toggleSearch(conversation)}>
        <ha-icon icon="mdi:magnify"></ha-icon>
      </button>
      <button title=${t(this.hass, muted ? "messages.muted" : "messages.mute")} @click=${() => this._onMenuPick(conversation, "mute")}>
        <ha-icon icon=${muted ? "mdi:volume-off" : "mdi:volume-high"}></ha-icon>
      </button>
      <button title=${t(this.hass, "messages.conversation_menu")} @click=${() => { this._selected = conversation.key; this._menuOpen = true; }}>
        <ha-icon icon="mdi:dots-vertical"></ha-icon>
      </button>
    </div>`;
  }

  render() {
    if (!this.hass) {
      return html``;
    }

    const conversations = this._conversations();
    const active = this._activeConversation(conversations);
    this._activeKey = active?.key || null;
    const divider = this._dividerFor(active);
    const held = new Set(this._held(active));
    const shown = active ? active.messages.filter((m) => !held.has(m)) : [];
    const counts = unreadCounts(this.messages, this.unread);
    this._counts = counts;

    if (!conversations.length) {
      return html`<div class="tab-content">
        <div class="empty-state">${t(this.hass, "messages.empty")}</div>
      </div>`;
    }

    const remaining = COMPOSER_MAX_BYTES - byteLength(this._outgoing());
    const parts = splitPartCount(this._outgoing());
    // Miniatury obrazków z linków w pisanej wiadomości — widać, co odbiorcy zobaczą pod tekstem.
    const draftImages = this._autoImages
      ? imageUrls(this._draft || "").filter((url) => canEmbed(url, this._pageProtocol()))
      : [];

    return html`
      <div class="split ${this._open ? "open" : ""}">
        <aside class="sidebar">
          ${this._renderSection("channel", (this.hass.language || "pl").startsWith("pl") ? "Kanały" : "Channels", conversations, active)}
          ${this._renderSection("dm", (this.hass.language || "pl").startsWith("pl") ? "Wiadomości bezpośrednie" : "Direct messages", conversations, active)}
        </aside>

        <section class="pane">
          ${this._picked.size ? this._renderSelectionBar(active) : this._renderPaneHeader(active)}
          ${this._renderSearchBar(active)}
          ${this._renderGap(active)}
          ${active?.kind === "channel" && this._notes[active.channelIndex]
            ? html`<div class="gap-bar"><ha-icon icon="mdi:note-text-outline"></ha-icon><span>${this._notes[active.channelIndex]}</span></div>`
            : ""}
          <div class="thread-wrap">
          <div class="thread" @scroll=${(e) => this._onThreadScroll(e)}>
            ${active && shown.length
              ? shown.map((message, index) => [
                  this._renderDate(shown[index - 1], message),
                  this._messageKey(message) === divider
                    ? html`<div class="new-divider"><span>${t(this.hass, "messages.new_below")}</span></div>`
                    : "",
                  this._renderMessage(active, message, this._messageKey(message) !== divider && this._sameGroup(shown[index - 1], message)),
                ])
              : html`<div class="empty-state">${t(this.hass, "messages.no_messages")}</div>`}
            ${this._renderWaiting(active)}
          </div>
          ${this._renderScrollDown(active)}
          </div>

          ${draftImages.length
            ? html`<div class="draft-images">
                ${draftImages.map((url) => html`<img src=${url} referrerpolicy="no-referrer" alt=${t(this.hass, "messages.image_alt")} @error=${(e) => { e.target.style.display = "none"; }} />`)}
              </div>`
            : ""}
          ${this._replyFor(active)
            ? html`<div class="reply-bar">
                <ha-icon icon="mdi:reply"></ha-icon>
                <div>
                  <b>${this._senderName(this._replyFor(active))}</b>
                  <span>${plainText(this._replyFor(active).text, (n) => this._mentionName(n))}</span>
                </div>
                <button title=${t(this.hass, "messages.reply_cancel")} @click=${() => (this._replyTo = null)}>✕</button>
              </div>`
            : ""}
          ${this._quick
            ? html`<mtsw-quick-chat
                .hass=${this.hass}
                .entryId=${this.entryId}
                @pick=${(e) => this._quickPick(active, e.detail)}
              ></mtsw-quick-chat>`
            : ""}
          <div class="composer">
            ${this._renderMentions()}
            ${(this._outbox && (this._draft || "").trim()) || parts > 1 || (this._focused && this._draft) || this._link
              ? html`<div class="composer-row">
                  ${this._outbox && (this._draft || "").trim()
                    ? html`<button class="schedule-chip" @click=${() => this._openLater(active)}>
                        <ha-icon icon="mdi:clock-outline"></ha-icon>${t(this.hass, "messages.schedule")}
                      </button>`
                    : ""}
                  <span class="split-hint">${parts > 1 ? t(this.hass, "msgstatus.split_hint", { n: parts }) : ""}</span>
                  ${this._renderFormatBar()}
                </div>`
              : ""}
            <div class="input-box ${remaining <= 0 ? "full" : ""}">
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
                rows="1"
                .value=${this._draft}
                placeholder=${t(this.hass, "messages.placeholder")}
                ?disabled=${this._sending}
                @input=${(e) => {
                  let value = e.target.value;
                  // Limit liczymy w bajtach UTF-8 (polskie litery i emoji zajmują więcej niż 1 bajt).
                  while (byteLength(this._outgoing(value)) > COMPOSER_MAX_BYTES) {
                    value = Array.from(value).slice(0, -1).join("");
                  }
                  if (value !== e.target.value) {
                    e.target.value = value;
                  }
                  this._draft = value;
                  // Pisanie przypina rozmowę: nowa wiadomość gdzie indziej nie może jej przełączyć.
                  if (!this._selected) this._selected = active.key;
                  this._cursor = e.target.selectionStart;
                }}
                @focus=${(e) => { this._focused = true; this._cursor = e.target.selectionStart; }}
                @blur=${() => (this._focused = false)}
                @keyup=${(e) => (this._cursor = e.target.selectionStart)}
                @click=${(e) => (this._cursor = e.target.selectionStart)}
                @keydown=${(e) => this._onKeyDown(e, active)}
              ></textarea>
              ${remaining <= COUNTER_VISIBLE_WITHIN_BYTES
                ? html`<span class="counter">${COMPOSER_MAX_BYTES - remaining}/${COMPOSER_MAX_BYTES}</span>`
                : ""}
              <button
                class="send"
                title=${t(this.hass, this._sending ? "messages.sending" : "messages.send")}
                ?disabled=${this._sending || !(this._draft || "").trim()}
                @click=${() => this._send(active)}
              >
                <ha-icon icon="mdi:send"></ha-icon>
              </button>
            </div>
          </div>
          ${this._uploading ? html`<div class="uploading">${t(this.hass, "messages.photo_uploading")}</div>` : ""}
          ${this._error ? html`<div class="error">${this._error}</div>` : ""}
        </section>
      </div>
      <mesh-confirm-dialog
        .open=${this._confirmPicked}
        .title=${this._picked.size === 1 ? t(this.hass, "messages.delete_one") : t(this.hass, "messages.delete_many", { n: this._picked.size })}
        .message=${""}
        .confirmLabel=${t(this.hass, "messages.delete_picked")}
        .danger=${true}
        @confirm=${() => this._deletePicked(active)}
        @cancel=${() => { this._confirmPicked = false; }}
      ></mesh-confirm-dialog>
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
      ${this._renderMenu(active)}
      ${this._renderForward(conversations)}
      ${this._renderMute()}
      ${this._renderLater()}
      ${this._renderRecent(conversations)}
      ${this._renderNote()}
      ${this._fetchOpen
        ? html`<mtsw-history-fetch
            .hass=${this.hass}
            .entryId=${this.entryId}
            .channelIndex=${this._fetchOpen.channelIndex}
            .channelName=${this._fetchOpen.name}
            .fillHours=${this._history?.fill_hours}
            @mtsw-history-changed=${() => this._loadHistory(true)}
            @close=${() => (this._fetchOpen = null)}
          ></mtsw-history-fetch>`
        : ""}
      ${this._renderConversationMenu(active)}
      ${this._info
        ? html`<mesh-message-info
            .hass=${this.hass}
            .nodes=${this.nodes}
            .message=${conversations.flatMap((c) => c.messages).find((m) => m.ts === this._info.ts && m.id === this._info.id)}
            .entryId=${this.entryId}
            .canCheck=${conversations.some((c) => c.messages.some((m) => m.ts === this._info.ts && m.id === this._info.id && this._canCheckHeard(c, m)))}
            .known=${this._history?.heard?.[this._info.id]}
            @mtsw-history-changed=${() => this._loadHistory(true)}
            @close=${() => (this._info = null)}
          ></mesh-message-info>`
        : ""}
    `;
  }

  static get styles() {
    return [
      unreadBadgeStyles,
      layoutStyles,
      emptyStateStyles,
      css`
        .later-backdrop { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); z-index: 200; display: flex; align-items: center; justify-content: center; }
        .later-dialog { background: var(--card-background-color); color: var(--primary-text-color); border-radius: 12px; width: 92%; max-width: 420px; padding: 20px; box-sizing: border-box; max-height: 85vh; overflow-y: auto; }
        .later-dialog h3 { margin: 0 0 12px; }
        .later-dialog p { font-size: 12px; color: var(--secondary-text-color); }
        .later-row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
        .later-row.end { justify-content: flex-end; margin: 0; }
        .later-dialog button, .later-dialog input { font: inherit; border: 1px solid var(--divider-color); border-radius: 8px; padding: 8px 12px; background: var(--secondary-background-color); color: var(--primary-text-color); cursor: pointer; }
        .later-dialog button.on { background: var(--primary-color); color: var(--text-primary-color); }
        .later-dialog button:disabled { opacity: 0.5; }
        .bubble.waiting { opacity: 0.7; border: 1px dashed var(--divider-color); }
        .bubble.waiting .meta button { font: inherit; background: none; border: none; cursor: pointer; color: inherit; padding: 0 6px; }
        .key-only { background: none; border: none; padding: 0 2px; cursor: pointer; }
        .key-only ha-icon { color: var(--error-color); --mdc-icon-size: 14px; }
        .gap-bar { display: flex; gap: 8px; align-items: center; justify-content: space-between; padding: 6px 12px; font-size: 13px; background: var(--secondary-background-color); }
        .gap-bar span { flex: 1; }
        .gap-bar button { font: inherit; cursor: pointer; background: none; border: 1px solid var(--divider-color); border-radius: 8px; padding: 4px 10px; color: var(--primary-text-color); }

        .tab-content {
          padding: 16px;
        }

        .split {
          display: grid;
          grid-template-columns: minmax(220px, 340px) 1fr;
          height: var(--mtsw-tab-height, calc(100vh - 105px));
          border-top: 1px solid var(--divider-color);
        }

        .sidebar-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          width: 100%;
          border: none;
          background: none;
          font: inherit;
          font-size: 14px;
          font-weight: 600;
          color: var(--primary-color);
          padding: 12px 16px 6px;
          cursor: pointer;
        }

        .sidebar {
          overflow-y: auto;
          border-right: 1px solid var(--divider-color);
          background: var(--primary-background-color);
        }

        .conversation {
          display: flex;
          flex-direction: column;
          gap: 8px;
          width: calc(100% - 16px);
          margin: 4px 8px 8px;
          padding: 12px;
          border: 1px solid var(--divider-color);
          border-radius: 20px;
          background: var(--card-background-color);
          box-shadow: 0 3px 10px rgba(0, 0, 0, 0.3);
          font-family: inherit;
          text-align: start;
          cursor: pointer;
          color: var(--primary-text-color);
        }

        .conversation:hover { filter: brightness(1.08); }
        .conversation.active { border-color: var(--primary-color); }
        .conversation-top { display: flex; align-items: center; gap: 8px; min-width: 0; }
        .conversation-top .chip, .pane-header .chip { font-size: 13px; padding: 5px 12px; border-radius: 12px; box-sizing: border-box; width: 4em; padding-inline: 1px; text-align: center; overflow: hidden; }
        .chip.index { background: var(--primary-color); color: var(--text-primary-color, #000); }
        .lock { --mdc-icon-size: 20px; flex: none; }
        .lock.own { color: var(--primary-color); }
        .lock.open { color: #b03cff; }
        .conversation-name { flex: 1; min-width: 0; font-weight: 600; font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .conversation-time { flex: none; font-size: 12px; color: var(--secondary-text-color); }
        .conversation-menu { flex-shrink: 0; display: inline-flex; padding: 2px; opacity: 0.7; }
        .conversation-last { font-size: 14px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }

        .pane-header { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-bottom: 1px solid var(--divider-color); background: var(--card-background-color); }
        .pane-header button { width: 40px; height: 40px; flex: none; display: grid; place-items: center; border: none; border-radius: 50%; background: none; color: var(--primary-text-color); cursor: pointer; }
        .pane-title { flex: 1; min-width: 0; font-size: 18px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .pane-header .pane-back { display: none; }

        /* Telefon jak aplikacja: najpierw lista czatów, po dotknięciu sama rozmowa. */
        @media (max-width: 700px) {
          .split { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
          .sidebar { border-right: none; }
          .split .pane, .split.open .sidebar { display: none; }
          .split.open .pane { display: flex; }
          .conversation.active { border-color: var(--divider-color); }
          .pane-header .pane-back { display: grid; }
          .pane-header { gap: 4px; padding: 6px 4px; }
          .pane-header button { width: 36px; height: 36px; }
          .pane-header .chip { display: none; }
        }

        .pane {
          display: flex;
          flex-direction: column;
          min-height: 0;
        }

        .search-bar {
          display: flex;
          align-items: center;
          gap: 4px;
          padding: 4px 8px;
          border-bottom: 1px solid var(--divider-color);
          background: var(--card-background-color);
        }

        .search-bar input {
          flex: 1;
          min-width: 0;
          padding: 8px 10px;
          border-radius: 8px;
          border: 1px solid var(--divider-color);
          background: var(--primary-background-color);
          color: var(--primary-text-color);
          font-size: 16px;
        }

        .search-bar button {
          width: 36px;
          height: 36px;
          flex-shrink: 0;
          border: none;
          background: none;
          color: var(--secondary-text-color);
          cursor: pointer;
        }

        .search-bar button[disabled] { opacity: 0.4; cursor: default; }

        .search-count {
          font-size: 12px;
          color: var(--secondary-text-color);
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
        }

        mark {
          background: #ffd54f;
          color: #000;
          border-radius: 2px;
        }

        .muted-icon {
          --mdc-icon-size: 14px;
          flex-shrink: 0;
          opacity: 0.7;
          vertical-align: middle;
        }

        .sheet-note {
          padding: 4px 16px 8px;
          font-size: 12px;
          color: var(--secondary-text-color);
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

        .quote {
          display: flex;
          flex-direction: column;
          width: 100%;
          margin-bottom: 4px;
          padding: 4px 8px;
          border: none;
          border-inline-start: 3px solid currentColor;
          border-radius: 6px;
          background: rgba(127, 127, 127, 0.18);
          color: inherit;
          font: inherit;
          font-size: 12px;
          text-align: start;
          cursor: pointer;
        }

        .quote span,
        .reply-bar span {
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
          overflow-wrap: anywhere;
        }

        .reply-bar {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 6px 16px;
          border-top: 1px solid var(--divider-color);
          background: var(--card-background-color);
          font-size: 12px;
        }

        .reply-bar > div {
          flex: 1;
          min-width: 0;
        }

        .reply-bar button {
          width: 36px;
          height: 36px;
          border: none;
          background: none;
          color: var(--secondary-text-color);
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
          background: var(--card-background-color);
          border: 1px solid var(--divider-color);
        }

        .bubble-row.out .bubble {
          background: var(--primary-color);
          color: var(--text-primary-color, #fff);
          border-color: transparent;
        }

        .meta {
          display: flex;
          align-items: center;
          gap: 4px;
          margin-top: 4px;
          font-size: 11px;
          opacity: 0.7;
        }

        .bubble-row .sender { display: flex; align-items: center; gap: 8px; margin: 6px 0 4px; color: var(--secondary-text-color); font-size: 13px; }
        .bubble-row .sender .chip { font-size: 14px; padding: 5px 4px; border-radius: 12px; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35); }
        .bubble-row .sender .when { font-size: 12px; }
        .bubble-row .bubble { border-radius: 22px; padding: 10px 16px; box-shadow: 0 3px 12px rgba(0, 0, 0, 0.35); }
        .bubble-row .bubble .meta { opacity: 1; font-size: 11px; color: var(--secondary-text-color); flex-wrap: wrap; gap: 4px 6px; }
        .meta ha-icon, .meta ha-svg-icon { --mdc-icon-size: 14px; flex: none; }
        .meta .signed-icon { color: var(--primary-color); }
        .meta .hops { display: inline-flex; align-items: center; gap: 6px; }
        .meta .chip { margin: 0; }
        .hop-bars { display: inline-flex; align-items: center; gap: 2px; }
        .hop-bars i { width: 4px; height: 10px; border-radius: 1px; background: currentColor; opacity: 0.3; }
        .hop-bars i.lit { width: 5px; height: 14px; opacity: 1; }
        .hop-bars i.bar0 { background: #e8a33e; }
        .hop-bars i.bar1 { background: #f49637; }
        .hop-bars i.bar2 { background: #ff8800; }
        .hop-bars i.bar3 { background: #f06d29; }
        .hop-bars i.bar4 { background: #e05252; }
        .hop-bars i.bar5 { background: #c847a8; }
        .hop-bars i.bar6 { background: #b03cff; }
        .status { display: inline-flex; align-items: center; gap: 3px; }
        .status.ok { color: var(--primary-color); }
        .status.pending { color: #3d5afe; }
        .status.network { color: #f4212e; }
        .status.error { color: #b03cff; }
        .status.warn { color: #e8a33e; }

        .chip {
          flex: none;
          display: inline-block;
          border-radius: 8px;
          box-sizing: border-box;
          width: 4em;
          padding: 1px;
          text-align: center;
          overflow: hidden;
          margin-inline-end: 4px;
          font-size: 12px;
          font-weight: 600;
          white-space: nowrap;
        }

        .bubble[style*="background:rgb"] .sender { color: inherit; }
        .bubble .chip { border: 1px solid rgba(255, 255, 255, 0.5); }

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

        .signed-icon {
          --mdc-icon-size: 14px;
          color: var(--secondary-text-color);
          vertical-align: middle;
          margin-inline-start: 4px;
        }

        .composer {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 4px 8px 8px;
          background: var(--primary-background-color);
        }

        .composer-row {
          display: flex;
          align-items: center;
          gap: 8px;
          min-height: 44px;
        }

        .composer-row .split-hint {
          flex: 1;
          text-align: center;
        }

        .schedule-chip {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 12px;
          border-radius: 16px;
          border: 1px solid var(--divider-color);
          background: none;
          color: var(--primary-text-color);
          font: inherit;
          font-size: 13px;
          cursor: pointer;
          --mdc-icon-size: 18px;
        }

        .input-box {
          display: flex;
          align-items: flex-end;
          gap: 2px;
          padding: 4px;
          border-radius: 20px;
          border: 1px solid var(--divider-color);
          background: var(--secondary-background-color);
        }

        .input-box:focus-within {
          border-color: var(--primary-color);
        }

        .input-box.full {
          border-color: var(--error-color, #db4437);
        }

        .input-box button {
          flex: none;
          width: 40px;
          height: 40px;
          display: grid;
          place-items: center;
          border: none;
          border-radius: 50%;
          background: none;
          color: var(--primary-text-color);
          cursor: pointer;
        }

        .input-box button.send {
          color: var(--primary-color);
        }

        .input-box button:disabled {
          color: var(--secondary-text-color);
          opacity: 0.6;
          cursor: default;
        }

        /* 16 px, żeby iPhone nie powiększał strony po dotknięciu pola */
        .input-box textarea {
          flex: 1;
          min-width: 0;
          box-sizing: border-box;
          height: 40px;
          max-height: 80px;
          resize: none;
          border: none;
          outline: none;
          background: none;
          color: var(--primary-text-color);
          font-family: inherit;
          font-size: 16px;
          line-height: 20px;
          padding: 10px 4px;
        }

        .counter {
          align-self: center;
          font-size: 12px;
          color: var(--secondary-text-color);
          font-variant-numeric: tabular-nums;
        }

        .input-box.full .counter {
          color: var(--error-color, #db4437);
        }

        .thread-wrap {
          position: relative;
          flex: 1;
          min-height: 0;
          display: flex;
          flex-direction: column;
        }

        .thread-wrap .thread { min-height: 0; }

        .swipe-wrap { position: relative; align-self: stretch; display: flex; flex-direction: column; align-items: inherit; }
        .swipe-wrap > .bubble { position: relative; -webkit-user-select: text; }
        .swipe-icon { position: absolute; inset-inline-start: 8px; top: calc(50% - 10px); --mdc-icon-size: 20px; opacity: 0; color: var(--secondary-text-color); }
        .bubble-row.out .swipe-icon { inset-inline-start: auto; inset-inline-end: 8px; }
        .bubble-row.picked .bubble { outline: 2px solid var(--primary-color); }
        .bubble-row.unpicked { opacity: 0.55; }

        .pending-pill {
          position: absolute;
          left: 50%;
          transform: translateX(-50%);
          bottom: 8px;
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 8px 16px;
          border-radius: 20px;
          border: 1px solid var(--primary-color);
          background: var(--card-background-color);
          color: var(--primary-color);
          font: inherit;
          font-weight: 600;
          white-space: nowrap;
          cursor: pointer;
        }

        .scroll-down {
          position: absolute;
          inset-inline-end: 16px;
          bottom: 16px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          width: 56px;
          height: 56px;
          border: 1px solid var(--primary-color);
          border-radius: 16px;
          background: var(--card-background-color);
          color: var(--primary-color);
          box-shadow: 0 3px 8px rgba(0, 0, 0, 0.35);
          font: inherit;
          font-weight: 600;
          cursor: pointer;
        }

        .scroll-down.extended { width: auto; max-width: calc(100% - 32px); padding: 0 16px; }
        .scroll-down.extended span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

        .date-separator {
          align-self: center;
          flex-shrink: 0;
          margin: 4px 0;
          padding: 4px 12px;
          border-radius: 16px;
          background: var(--secondary-background-color);
          color: var(--secondary-text-color);
          font-size: 12px;
          font-weight: 500;
        }

        .bubble-row.grouped { margin-top: -6px; }
        .bubble-row .sender { display: flex; align-items: center; gap: 6px; max-width: 100%; }
        .bubble-row.out .sender { flex-direction: row-reverse; }
        .sender-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .meta .dot:first-child { display: none; }
        .meta:empty { display: none; }
        .mention { font-weight: 700; }
        .text code { font-family: monospace; background: rgba(127, 127, 127, 0.2); border-radius: 4px; padding: 0 3px; }

        .conversation-bottom { display: flex; align-items: flex-end; gap: 6px; min-width: 0; }
        .conversation-bottom .conversation-last { flex: 1; min-width: 0; text-align: start; }
        .conversation-last.draft { color: var(--primary-color); }
        .chip.index.other { background: var(--error-color, #db4437); color: #fff; }

        .format-bar, .link-row { display: flex; align-items: center; gap: 4px; }
        .link-row { flex: 1; }
        .format-bar button {
          width: 34px;
          height: 30px;
          display: grid;
          place-items: center;
          border: none;
          border-radius: 15px;
          background: var(--secondary-background-color);
          color: var(--primary-text-color);
          cursor: pointer;
          --mdc-icon-size: 18px;
        }
        .link-row input {
          flex: 1;
          min-width: 0;
          padding: 8px 10px;
          border-radius: 20px;
          border: 1px solid var(--divider-color);
          background: var(--secondary-background-color);
          color: var(--primary-text-color);
          font-size: 16px;
        }

        .mentions { display: flex; flex-direction: column; max-height: 200px; overflow-y: auto; border-radius: 12px; background: var(--card-background-color); border: 1px solid var(--divider-color); }
        .mentions button { display: flex; gap: 10px; padding: 8px 12px; border: none; background: none; color: var(--primary-text-color); font: inherit; text-align: start; cursor: pointer; }

        .new-divider {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-shrink: 0;
          padding: 8px 0;
          color: var(--primary-color);
          font-size: 12px;
          font-weight: 500;
        }

        .new-divider::before,
        .new-divider::after {
          content: "";
          flex: 1;
          border-top: 1px solid var(--divider-color);
        }

        .split-note,
        .split-hint {
          font-size: 11px;
          color: var(--secondary-text-color);
          font-style: italic;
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

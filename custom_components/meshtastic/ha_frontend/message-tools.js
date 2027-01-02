/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Narzędzia wiadomości: reakcje emoji (jak w aplikacji MT_SW) i wspólne okno wyboru.
 */

import { share } from "./shared-prefs.js";
import { LitElement, html, css } from "./vendor/lit/lit-element.js";

/* Domyślny pasek reakcji — ten sam co w aplikacji. */
const DEFAULT_EMOJI = ["👍", "👎", "😂", "🔥", "❤️", "😮"];
const RECENT_KEY = "mtsw_recent_emoji";
export const QUICK_EMOJI_COUNT = 6;

export const PICKER_EMOJI = [
  "👍", "👎", "👌", "👏", "🙏", "💪", "🤝", "👋", "✌️", "🤞", "👀", "🫡",
  "😀", "😂", "🤣", "😊", "🙂", "😉", "😍", "😘", "😎", "🤔", "🤨", "😐",
  "🙄", "😴", "😮", "😱", "😢", "😭", "😡", "🤯", "🥶", "🥵", "🤮", "🤡",
  "❤️", "🧡", "💛", "💚", "💙", "💜", "💔", "💯", "🔥", "✨", "⭐", "🎉",
  "✅", "❌", "❓", "❗", "⚠️", "🆘", "📡", "📻", "📍", "🗺️", "🔋", "🔌",
  "☀️", "🌧️", "⛈️", "❄️", "🌡️", "🌙", "🚗", "🚶", "🏔️", "🏕️", "🍺", "☕",
];

/* Ostatnio używane (najnowsze pierwsze), uzupełnione domyślnymi. */
export function quickEmoji() {
  let recent = [];
  try {
    const stored = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    recent = Array.isArray(stored) ? stored.filter((e) => typeof e === "string") : [];
  } catch (err) {
    // brak dostępu do pamięci przeglądarki — zostają domyślne
  }
  return [...new Set([...recent, ...DEFAULT_EMOJI])].slice(0, QUICK_EMOJI_COUNT);
}

export function rememberEmoji(emoji) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([emoji, ...quickEmoji().filter((e) => e !== emoji)].slice(0, QUICK_EMOJI_COUNT)));
    share(RECENT_KEY);
  } catch (err) {
    // brak dostępu do pamięci przeglądarki
  }
}

/* Pierwszy znak (z całym złożonym emoji) wpisany ręcznie w oknie wyboru. */
export function firstGrapheme(text) {
  const value = (text || "").trim();
  if (!value) {
    return "";
  }
  if (globalThis.Intl && Intl.Segmenter) {
    return [...new Intl.Segmenter().segment(value)][0].segment;
  }
  return Array.from(value)[0];
}

/**
 * Oddziel reakcje od wiadomości. Reakcja to wiadomość ze znacznikiem `emoji` i `reply_id`
 * wskazującym wiadomość z tej rozmowy; reakcja bez celu zostaje zwykłym dymkiem.
 * Wynik: { messages, reactions: Map(id wiadomości -> [reakcje]) }.
 */
export function splitReactions(messages) {
  const ids = new Set(messages.filter((m) => !m.emoji && m.id).map((m) => m.id));
  const rest = [];
  const reactions = new Map();
  for (const message of messages) {
    if (message.emoji && ids.has(message.reply_id)) {
      reactions.set(message.reply_id, [...(reactions.get(message.reply_id) || []), message]);
    } else {
      rest.push(message);
    }
  }
  return { messages: rest, reactions };
}

/* Okno z listą pozycji ({id, icon, label}) albo dowolną zawartością w slocie. */
class MeshSheet extends LitElement {
  static get properties() {
    return { heading: { type: String }, items: { attribute: false } };
  }

  _emit(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }

  render() {
    return html`
      <div class="scrim" @click=${() => this._emit("close")}>
        <div class="dialog" @click=${(e) => e.stopPropagation()}>
          <div class="dialog-header">
            <span>${this.heading}</span>
            <button class="close" @click=${() => this._emit("close")}>✕</button>
          </div>
          <div class="dialog-body">
            <slot></slot>
            ${(this.items || []).map(
              (item) => html`<button class="item" @click=${() => this._emit("pick", item.id)}>
                ${item.icon ? html`<ha-icon icon=${item.icon}></ha-icon>` : ""}<span>${item.label}</span>
              </button>`
            )}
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
        width: min(420px, 100%);
        max-height: 80vh;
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
      .item {
        display: flex;
        align-items: center;
        gap: 14px;
        width: 100%;
        min-height: 44px;
        padding: 8px 16px;
        border: none;
        background: none;
        font: inherit;
        font-size: 14px;
        text-align: start;
        color: inherit;
        cursor: pointer;
      }
      .item:hover {
        background: var(--secondary-background-color);
      }
      .item ha-icon {
        color: var(--secondary-text-color);
      }
    `;
  }
}

if (!customElements.get("mesh-sheet")) {
  customElements.define("mesh-sheet", MeshSheet);
}

/* Kopiowanie działa też bez HTTPS i na iPhonie: gdy przeglądarka nie daje schowka,
   zaznaczamy tekst w ukrytym polu i kopiujemy go poleceniem „copy” (musi być w obsłudze kliknięcia). */
export async function copyText(text) {
  if (globalThis.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      // próbujemy starszym sposobem
    }
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
  document.body.appendChild(area);
  area.focus({ preventScroll: true });
  area.select();
  area.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch (err) {
    ok = false;
  }
  area.remove();
  return ok;
}

const HOUR = 60 * 60 * 1000;
/* Czasy wyciszenia jak w aplikacji; null = zawsze, 0 = wyłącz wyciszenie. */
export const MUTE_OPTIONS = [
  ["1h", HOUR],
  ["24h", 24 * HOUR],
  ["2d", 48 * HOUR],
  ["1w", 7 * 24 * HOUR],
  ["2w", 14 * 24 * HOUR],
  ["1m", 30 * 24 * HOUR],
  ["always", null],
];

/* Wpis serwera: koniec wyciszenia w ms, 0 = zawsze. */
export function isMuted(mutes, key, now = Date.now()) {
  const until = (mutes || {})[key];
  return until !== undefined && (until === 0 || until > now);
}

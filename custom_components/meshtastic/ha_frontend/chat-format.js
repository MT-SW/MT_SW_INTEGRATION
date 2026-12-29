/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Formatowanie w wiadomościach i oznaczanie przez „@”, w tym samym zapisie co w aplikacji:
 * **pogrubienie**, *kursywa*, ~~przekreślenie~~, `kod`, [opis](adres) i @!numer węzła.
 */

import { html } from "./vendor/lit/lit-element.js";

const TOKEN = /`([^`]+)`|\*\*([^*]+)\*\*|(?<!\*)\*([^*]+)\*(?!\*)|~~([^~]+)~~|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|@!([0-9a-fA-F]{8})(?![0-9a-fA-F])/;

/* `plain` rysuje zwykły tekst (linki i trafienia szukania), `name` daje nazwę oznaczonego węzła. */
export function formatted(text, plain, name) {
  const value = String(text ?? "");
  const found = TOKEN.exec(value);
  if (!found) return value ? plain(value) : "";
  const [whole, code, bold, italic, strike, label, url, node] = found;
  const inner = (part) => formatted(part, plain, name);
  let piece;
  if (code !== undefined) piece = html`<code>${code}</code>`;
  else if (bold !== undefined) piece = html`<b>${inner(bold)}</b>`;
  else if (italic !== undefined) piece = html`<i>${inner(italic)}</i>`;
  else if (strike !== undefined) piece = html`<s>${inner(strike)}</s>`;
  else if (url !== undefined) {
    piece = html`<a class="msg-link" href=${url} target="_blank" rel="noopener noreferrer" @click=${(e) => e.stopPropagation()}>${label}</a>`;
  } else {
    const shown = name(parseInt(node, 16));
    piece = shown ? html`<span class="mention">@${shown}</span>` : whole;
  }
  return [inner(value.slice(0, found.index)), piece, inner(value.slice(found.index + whole.length))];
}

/* Sam tekst bez znaczników — do list i cytatów. */
export function plainText(text, name) {
  return String(text ?? "").replace(/@!([0-9a-fA-F]{8})(?![0-9a-fA-F])/g, (whole, node) => {
    const shown = name(parseInt(node, 16));
    return shown ? `@${shown}` : whole;
  });
}

/* Otacza zaznaczenie znacznikiem (drugi raz go zdejmuje); bez zaznaczenia wstawia pustą parę. */
export function toggleWrap(value, start, end, mark) {
  const selected = value.slice(start, end);
  if (start !== end && value.slice(start - mark.length, start) === mark && value.slice(end, end + mark.length) === mark) {
    return {
      value: value.slice(0, start - mark.length) + selected + value.slice(end + mark.length),
      start: start - mark.length,
      end: end - mark.length,
    };
  }
  return {
    value: value.slice(0, start) + mark + selected + mark + value.slice(end),
    start: start + mark.length,
    end: end + mark.length,
  };
}

/* Zaczęte „@nazwa” tuż przed kursorem: { start, query } albo null. */
export function mentionAt(value, cursor) {
  const match = /(^|\s)@([^\s@]*)$/.exec(value.slice(0, cursor));
  return match ? { start: cursor - match[2].length - 1, query: match[2] } : null;
}

export function mentionCandidates(nodes, query, limit = 5) {
  const wanted = query.toLowerCase();
  const found = [];
  for (const node of nodes || []) {
    const id = `!${(node.node_id >>> 0).toString(16).padStart(8, "0")}`;
    if ([node.long_name, node.short_name, id].some((part) => String(part || "").toLowerCase().includes(wanted))) {
      found.push({ id, name: node.long_name || node.short_name || id, short: node.short_name || id.slice(-4) });
      if (found.length === limit) break;
    }
  }
  return found;
}

/* W polu pisania stoi „@Nazwa”; do radia idzie @!numer, jak w aplikacji. `names`: nazwa -> !numer. */
export function encodeMentions(text, names) {
  let result = String(text ?? "");
  for (const [name, id] of [...names].sort((a, b) => b[0].length - a[0].length)) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    result = result.replace(new RegExp(`@${escaped}(?![\\p{L}\\p{N}_])`, "gu"), () => `@${id}`);
  }
  return result;
}

/* Przesunięcie dymka w prawo palcem = odpowiedź (jak w aplikacji: próg 64 px, z zapasem do 96). */
const SWIPE_THRESHOLD = 64;

export function swipeStart(event, onReply) {
  const bubble = event.currentTarget;
  if (event.pointerType === "mouse" || !event.isPrimary) return;
  const x = event.clientX;
  const y = event.clientY;
  let offset = 0;
  let active = false;
  const icon = bubble.parentElement.querySelector(".swipe-icon");
  const move = (e) => {
    const dx = e.clientX - x;
    if (!active) {
      if (Math.abs(e.clientY - y) > 10) return end();
      if (dx < 10) return;
      active = true;
      bubble.setPointerCapture?.(e.pointerId);
    }
    const next = Math.max(0, Math.min(dx, SWIPE_THRESHOLD * 1.5));
    if (next >= SWIPE_THRESHOLD && offset < SWIPE_THRESHOLD) navigator.vibrate?.(20);
    offset = next;
    bubble.style.transform = `translateX(${offset}px)`;
    if (icon) icon.style.opacity = String(Math.min(offset / SWIPE_THRESHOLD, 1));
  };
  const end = (e) => {
    bubble.removeEventListener("pointermove", move);
    bubble.removeEventListener("pointerup", end);
    bubble.removeEventListener("pointercancel", end);
    bubble.style.transform = "";
    if (icon) icon.style.opacity = "0";
    if (active) {
      // kliknięcie po przesunięciu nie otwiera paska reakcji
      const stop = (c) => c.stopImmediatePropagation();
      bubble.addEventListener("click", stop, { capture: true, once: true });
      setTimeout(() => bubble.removeEventListener("click", stop, { capture: true }), 100);
      if (e?.type === "pointerup" && offset >= SWIPE_THRESHOLD) onReply();
    }
  };
  bubble.addEventListener("pointermove", move);
  bubble.addEventListener("pointerup", end);
  bubble.addEventListener("pointercancel", end);
}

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

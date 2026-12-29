/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Nieprzeczytane wiadomości: które są nowe, ile ich jest i kółko z liczbą, jak w aplikacji.
 * Stan „przeczytane do” trzyma serwer, więc jest wspólny dla wszystkich przeglądarek.
 */

import { html, css } from "./vendor/lit/lit-element.js";

export function conversationKey(message) {
  if (message.to_channel !== null && message.to_channel !== undefined) {
    return `ch:${message.to_channel}`;
  }
  const peer = message.direction === "out" ? message.to_node : message.from;
  return peer === null || peer === undefined ? null : `dm:${peer}`;
}

/* Jak w aplikacji: liczą się tylko odebrane teksty (bez reakcji i bez pobranych z internetu).
   Wyciszone rozmowy też mają licznik. */
export function isUnread(message, state) {
  if (!state || message.direction !== "in" || message.emoji || message.internet) return false;
  const key = conversationKey(message);
  return key !== null && message.ts > Math.max(state.read?.[key] || 0, state.since || 0);
}

export function unreadCounts(messages, state) {
  const counts = new Map();
  for (const message of messages || []) {
    if (!isUnread(message, state)) continue;
    const key = conversationKey(message);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

export function unreadBadge(count) {
  if (!count) return "";
  const text = count > 99 ? "99+" : String(count);
  return html`<span class="unread-badge ${text.length > 2 ? "long" : ""}">${text}</span>`;
}

export const unreadBadgeStyles = css`
  .unread-badge {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 16px;
    height: 16px;
    box-sizing: border-box;
    border-radius: 50%;
    border: 1px solid var(--error-color, #db4437);
    background: var(--card-background-color);
    box-shadow: 0 0 5px color-mix(in srgb, var(--error-color, #db4437) 50%, transparent);
    color: color-mix(in srgb, var(--error-color, #db4437) 75%, var(--primary-text-color));
    font-size: 9px;
    font-weight: 700;
    line-height: 1;
  }
  .unread-badge.long {
    font-size: 7px;
  }
`;

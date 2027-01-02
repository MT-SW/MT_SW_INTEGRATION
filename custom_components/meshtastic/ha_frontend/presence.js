/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Status aktywności węzłów (czy ktoś jest przy węźle) — zasady jak w aplikacji:
 * „aktywny” trzyma się pół godziny od ostatniego znaku życia, „nieaktywny” do nowej
 * informacji. Węzeł, który nie udostępnia statusu, nie ma żadnej ikony.
 */

import { share } from "./shared-prefs.js";
import { t } from "./i18n.js";

const EXPIRY_MS = 30 * 60 * 1000;
const ASK_EVERY_MS = 10 * 60 * 1000;
const ASK_KEY = "mtsw_presence_ask";
const askedAt = new Map();

/* "online" | "offline" | null (nic nie wiadomo). */
export function presenceState(node, now = Date.now()) {
  const presence = node && node.presence;
  if (!presence) return null;
  if (presence.state !== "online") return presence.state === "offline" ? "offline" : null;
  const lastSign = Math.max(presence.at || 0, (node.last_heard || 0) * 1000);
  return now - lastSign <= EXPIRY_MS ? "online" : null;
}

export function presenceText(hass, node) {
  const state = presenceState(node);
  if (!state) return "";
  const minutes = Math.floor(Math.max(0, Date.now() - node.presence.since) / 60000);
  const key = state === "online" ? "presence.active" : "presence.inactive";
  if (minutes <= 0) return t(hass, key);
  return minutes < 60
    ? t(hass, `${key}_min`, { n: minutes })
    : t(hass, `${key}_hours`, { n: Math.floor(minutes / 60) });
}

/* Pytanie o status przy otwarciu rozmowy lub węzła — domyślnie wyłączone. */
export function autoAskEnabled() {
  try {
    return window.localStorage.getItem(ASK_KEY) === "1";
  } catch (_err) {
    return false;
  }
}

export function setAutoAsk(enabled) {
  try {
    window.localStorage.setItem(ASK_KEY, enabled ? "1" : "0");
    share(ASK_KEY);
  } catch (_err) {
    // prywatne okno bez pamięci przeglądarki: zostaje wyłączone
  }
}

export async function askPresenceOnOpen(hass, entryId, nodeId) {
  if (!autoAskEnabled() || !hass || !entryId || !nodeId) return;
  const key = `${entryId}:${nodeId}`;
  if (Date.now() - (askedAt.get(key) || 0) < ASK_EVERY_MS) return;
  askedAt.set(key, Date.now());
  try {
    await hass.callWS({ type: "meshtastic/ondemand", entry_id: entryId, node_id: nodeId, query: "presence" });
  } catch (err) {
    console.debug("MT_SW: status aktywności bez odpowiedzi", err && err.message);
  }
}

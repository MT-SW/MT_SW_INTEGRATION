/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Ustawienia wyglądu panelu wspólne dla wszystkich urządzeń: zapisane w Home Assistancie, a w przeglądarce
 * tylko ich kopia. Na urządzeniu zostaje to, co go dotyczy: wybrane radio i przeczytane „Nowości”.
 */

/* Klucze z pamięci przeglądarki, które mają być wszędzie takie same. */
const KEYS = [
  "mtsw-display-prefs", "mtsw-chart-series", "mtsw-chart-layout", "mtsw-traffic-unit", "mtsw_recent_emoji",
  "mtsw-quick-chat", "mtsw_presence_ask", "mtsw-ota-backup", "mtsw-ota-restore", "mtsw-hillshade",
  "mtsw.map.overlays", "mtsw.map.layers", "mtsw.antennas", "mtsw-view",
];
const FIRST = "mtsw-prefs-synced";
const VIEW = "mtsw-view";

let hass = null;

const isMap = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function read(key) {
  const raw = localStorage.getItem(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch (err) {
    return raw;
  }
}

const text = (value) => (typeof value === "string" ? value : JSON.stringify(value));

/* Wysyła zmianę; `part` to tylko zmienione wpisy słownika, żeby nie nadpisać cudzych. */
export function share(key, part) {
  try {
    const value = part ?? read(key);
    if (!hass || value === null) return;
    hass.callWS({ type: "meshtastic/panel_prefs_set", key, value })
      .catch((err) => console.warn("MT_SW: nie udało się zapisać ustawienia w Home Assistancie", key, err));
  } catch (err) {
    console.warn("MT_SW: nie udało się zapisać ustawienia w Home Assistancie", key, err);
  }
}

/* Pobiera ustawienia z Home Assistanta. Za pierwszym razem dokłada tam to, co miała tylko ta przeglądarka. */
export async function syncPrefs(h) {
  hass = h;
  try {
    const remote = (await hass.callWS({ type: "meshtastic/panel_prefs" })).prefs || {};
    const first = !localStorage.getItem(FIRST);
    for (const key of KEYS) {
      const local = read(key);
      const saved = remote[key];
      if (saved === undefined) {
        if (local !== null) share(key);
        continue;
      }
      let value = saved;
      if (isMap(saved)) {
        const own = isMap(local) ? local : {};
        value = { ...own, ...saved };
        const missing = Object.fromEntries(Object.entries(own).filter(([k]) => !(k in saved)));
        if (first && Object.keys(missing).length) share(key, missing);
      } else if (first && Array.isArray(saved) && Array.isArray(local)) {
        const known = new Set(saved.map((v) => JSON.stringify(v)));
        value = [...saved, ...local.filter((v) => !known.has(JSON.stringify(v)))];
        if (value.length > saved.length) share(key, value);
      }
      localStorage.setItem(key, text(value));
    }
    localStorage.setItem(FIRST, "1");
    window.dispatchEvent(new CustomEvent("mtsw-shared-prefs"));
  } catch (err) {
    console.warn("MT_SW: nie udało się pobrać ustawień z Home Assistanta", err);
  }
}

/* Filtry i sortowanie widoku: przywracane przy otwarciu, zapisywane po zmianie (zbiory jako listy). */
const snapshot = (el, fields) =>
  JSON.stringify(Object.fromEntries(fields.map((f) => [f, el[f] instanceof Set ? [...el[f]] : el[f]])));

export function restoreView(el, name, fields) {
  try {
    const saved = read(VIEW)?.[name] || {};
    for (const f of fields) {
      if (saved[f] !== undefined) el[f] = el[f] instanceof Set ? new Set(saved[f]) : saved[f];
    }
  } catch (err) {
    console.warn("MT_SW: nie udało się przywrócić widoku", name, err);
  }
  el._viewSaved = snapshot(el, fields);
}

export function saveView(el, name, fields) {
  const now = snapshot(el, fields);
  if (now === el._viewSaved) return;
  el._viewSaved = now;
  const part = { [name]: JSON.parse(now) };
  try {
    localStorage.setItem(VIEW, JSON.stringify({ ...(read(VIEW) || {}), ...part }));
  } catch (err) {
    console.warn("MT_SW: nie udało się zapamiętać widoku", name, err);
  }
  share(VIEW, part);
}

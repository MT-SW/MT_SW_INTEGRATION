/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Ustawienia wyświetlania dla węzła, jak w aplikacji: odwrócony znak prądu (czujnik podłączony
 * odwrotnie) i zamiana wskazania zasilanie/bateria. Zapamiętane tylko w tej przeglądarce; zmienia
 * się wyłącznie to, co widać.
 */

import { share } from "./shared-prefs.js";

const KEY = "mtsw-display-prefs";
const STEPS = [4.19, 4.05, 3.99, 3.89, 3.8, 3.72, 3.63, 3.55, 3.45, 3.3, 3.1];

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch (err) {
    return {};
  }
}
let prefs = load();
// po pobraniu z Home Assistanta widok od razu pokazuje wspólne ustawienia
window.addEventListener("mtsw-shared-prefs", () => {
  prefs = load();
  window.dispatchEvent(new CustomEvent("mtsw-display-prefs"));
});

export function nodePrefs(nodeId) {
  return prefs[nodeId] || {};
}

export function setNodePref(nodeId, key, value) {
  prefs = { ...prefs, [nodeId]: { ...nodePrefs(nodeId), [key]: Boolean(value) } };
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
    share(KEY, { [nodeId]: prefs[nodeId] });
  } catch (err) {
    console.warn("MT_SW: nie udało się zapisać ustawienia wyświetlania", err);
  }
  window.dispatchEvent(new CustomEvent("mtsw-display-prefs"));
}

/* Własne napisy węzła (nazwy kanałów zasilania); pusty napis usuwa. */
export function setNodeText(nodeId, key, value) {
  prefs = { ...prefs, [nodeId]: { ...nodePrefs(nodeId), [key]: String(value).trim() } };
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
    share(KEY, { [nodeId]: prefs[nodeId] });
  } catch (err) {
    console.warn("MT_SW: nie udało się zapisać nazwy", err);
  }
}

/* Przybliżony stan jednego ogniwa z napięcia (1–100), jak w aplikacji. */
function percentFromVoltage(volts) {
  if (!(volts > 0)) return null;
  if (volts >= STEPS[0]) return 100;
  if (volts <= STEPS[STEPS.length - 1]) return 1;
  const i = STEPS.findIndex((high, k) => volts <= high && volts > STEPS[k + 1]);
  const percent = 100 - (i + 1) * 10 + Math.floor(((volts - STEPS[i + 1]) / (STEPS[i] - STEPS[i + 1])) * 10);
  return Math.max(1, Math.min(100, percent));
}

export function swapBattery(level, voltage) {
  if (typeof level !== "number" || level < 0) return level;
  return level > 100 ? percentFromVoltage(voltage) : 101;
}

const flip = (v) => (typeof v === "number" && v !== 0 ? -v : v);

export function applyNode(node) {
  const p = nodePrefs(node.node_id);
  if (!p.current && !p.battery) return node;
  const out = { ...node };
  if (p.current) {
    out.current = flip(node.current);
    if (node.power_channels) out.power_channels = node.power_channels.map((c) => ({ ...c, current: flip(c.current) }));
  }
  if (p.battery) out.battery_level = swapBattery(node.battery_level, node.voltage);
  return out;
}

/* Punkty historii (wykresy): każde pole z „current” w nazwie to prąd. */
export function applyPoints(nodeId, points) {
  const p = nodePrefs(nodeId);
  if (!p.current && !p.battery) return points;
  return points.map((point) => {
    const out = { ...point };
    for (const [key, value] of Object.entries(point)) {
      if (p.current && /current/i.test(key)) out[key] = flip(value);
      if (p.battery && (key === "batteryLevel" || key === "battery_level")) out[key] = swapBattery(value, point.voltage);
    }
    return out;
  });
}

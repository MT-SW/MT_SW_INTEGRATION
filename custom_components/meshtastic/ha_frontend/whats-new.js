/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Okno „Nowości”: pokazuje się raz po aktualizacji panelu.
 */

const KEY = "mtsw.whatsnew.seen";

/* Przy następnym wydaniu zmień ID i listę. */
const ID = "2026-12-panel";
const ITEMS = {
  pl: [
    "SOS w panelu — wysyłanie i alarm po odebraniu.",
    "Wiadomości: reakcje, odpowiedzi, wyciszanie i wyszukiwanie.",
    "Mapa: punkty, własne warstwy (KML, KMZ, GeoJSON), filtry, trasa węzła z pomiarem zasięgu i GPX.",
    "Panorama terenu: obracanie i przybliżanie, budynki i lasy.",
    "Planer: najlepsze miejsce na węzeł i porównanie wyników. Kalkulator: „Moje anteny”.",
    "Zapis i wczytanie konfiguracji radia oraz zapisu sniffera.",
  ],
  en: [
    "SOS in the panel — sending and an alarm on reception.",
    "Messages: reactions, replies, muting and search.",
    "Map: waypoints, your layers (KML, KMZ, GeoJSON), filters, node track with range test and GPX.",
    "Terrain panorama: turn and zoom, buildings and forests.",
    "Planner: best place for a node and result comparison. Calculator: “My antennas”.",
    "Save and load the radio configuration, load a sniffer capture.",
  ],
};

export function showWhatsNew(root, language) {
  try {
    if (localStorage.getItem(KEY) === ID) return;
    localStorage.setItem(KEY, ID);
  } catch (e) {
    return;
  }
  const lang = (language || "pl").startsWith("pl") ? "pl" : "en";
  const dialog = document.createElement("dialog");
  dialog.style.cssText =
    "max-width:min(520px,92vw);max-height:80vh;overflow:auto;border:1px solid var(--divider-color);border-radius:12px;padding:16px 20px;background:var(--card-background-color);color:var(--primary-text-color)";
  const title = document.createElement("h3");
  title.textContent = lang === "pl" ? "Nowości" : "What's new";
  const list = document.createElement("ul");
  for (const text of ITEMS[lang]) list.appendChild(document.createElement("li")).textContent = text;
  const close = document.createElement("button");
  close.textContent = lang === "pl" ? "Zamknij" : "Close";
  close.style.cssText = "padding:6px 18px;border-radius:16px;border:0;cursor:pointer;background:var(--primary-color);color:var(--text-primary-color,#fff)";
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  dialog.append(title, list, close);
  root.appendChild(dialog);
  dialog.showModal();
}

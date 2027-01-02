/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Płytki i wersje odczytane z samych wydań firmware, żeby nowe pokazywały się bez aktualizacji integracji.
 * Bez importów — sprawdzane testami.
 */

const BOARD_FILE = /^(?:MT_SW_)?firmware-(.+)-\d+\.\d+\.\d+\.[0-9a-f]+(-ota\.zip|\.uf2|\.factory\.bin|\.bin)$/;
const VARIANT_NAMES = { inkhud: "InkHUD", tft: "TFT", oled: "OLED", eink: "E-Ink" };

const key = (target) => String(target || "").toLowerCase().replace(/_/g, "-");
const plain = (text) => String(text || "").toLowerCase().replace(/[-_\s]/g, "");
const family = (architecture) => String(architecture || "").slice(0, 5);

/* Płytka -> rodzina układu, po rodzajach plików w wydaniu. */
export function boardsFromFiles(names) {
  const kinds = new Map();
  for (const name of names || []) {
    const match = String(name).match(BOARD_FILE);
    if (!match) continue;
    if (!kinds.has(match[1])) kinds.set(match[1], new Set());
    kinds.get(match[1]).add(match[2]);
  }
  return new Map([...kinds].map(([target, found]) => [
    target,
    found.has("-ota.zip") ? "nrf52840" : found.has(".uf2") && !found.has(".bin") ? "rp2040" : "esp32",
  ]));
}

/*
 * Płytki z plików, których nie ma na liście sprzętu: { klucz: [nazwa, obrazek, architektura] }.
 * known — lista sprzętu w tym samym układzie; modelOf(wpis) — nazwa modelu radia; drawingOf(cel) — rysunek o tej
 * nazwie albo pusty; connected — architektura podłączonego urządzenia.
 */
export function addedBoards(boards, known, { aliases = {}, modelOf = () => "", drawingOf = () => "", connected = "" } = {}) {
  const added = {};
  for (const [target, chip] of boards) {
    const id = key(target);
    if (Object.hasOwn(known, id)) continue;
    const sameFamily = Object.entries(known).filter(([, entry]) => family(entry[2]) === family(chip));
    const wanted = plain(target);
    const same = sameFamily.find(([name, entry]) => [name, modelOf(entry), entry[0]].some((v) => v && plain(v) === wanted));
    if (same) {
      added[id] = same[1];
      continue;
    }
    const architecture = family(connected) === family(chip) ? connected : chip;
    if (Object.hasOwn(aliases, id)) {
      added[id] = [aliases[id][0], aliases[id][1], architecture];
      continue;
    }
    const base = sameFamily.filter(([name]) => id.startsWith(`${name}-`)).sort(([a], [b]) => b.length - a.length)[0];
    if (base) {
      const [name, [display, image, arch]] = base;
      const variant = id.slice(name.length + 1).split("-").map((part) => VARIANT_NAMES[part] || part).join(" ");
      added[id] = [`${display} (${variant})`, image, arch];
    } else {
      added[id] = [target, drawingOf(target), architecture];
    }
  }
  return added;
}

/* Wybrana wersja: ta, którą ktoś już wskazał, a bez tego pierwsza z listy, czyli najnowsza. */
export function pickVersion(list, current) {
  return list.some((v) => v.name === current) ? current : list[0]?.name || "";
}

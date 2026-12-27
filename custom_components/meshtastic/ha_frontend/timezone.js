/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Zapis strefy czasowej w formie, którą rozumie radio (POSIX), z nazwy strefy
 * Home Assistanta — np. Europe/Warsaw → CET-1CEST,M3.5.0,M10.5.0/3.
 */

const NAMES = { 0: ["GMT", "BST"], 60: ["CET", "CEST"], 120: ["EET", "EEST"] };

export function posixTimeZone(zone, year = new Date().getFullYear()) {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
  });
  // różnica czasu lokalnego względem UTC w minutach
  const offset = (ms) => {
    const p = Object.fromEntries(format.formatToParts(ms).map((x) => [x.type, Number(x.value)]));
    return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms) / 60000);
  };
  const changes = [];
  for (let ms = Date.UTC(year, 0, 1); ms < Date.UTC(year + 1, 0, 1); ms += 3600000) {
    const before = offset(ms);
    const after = offset(ms + 3600000);
    if (before !== after) changes.push({ at: ms + 3600000, before, after });
  }
  const hhmm = (minutes) => {
    const a = Math.abs(minutes);
    return `${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, "0")}` : ""}`;
  };
  const january = offset(Date.UTC(year, 0, 15));
  const july = offset(Date.UTC(year, 6, 15));
  const standard = Math.min(january, july);
  const europe = zone.startsWith("Europe/") && NAMES[standard];
  const name = (minutes, i) => (europe ? europe[i] : `<${minutes < 0 ? "-" : "+"}${hhmm(minutes).padStart(2, "0")}>`);
  // w POSIX znak jest odwrotny: CET to -1
  const posix = (minutes) => `${minutes > 0 ? "-" : ""}${hhmm(minutes)}`;
  let out = `${name(standard, 0)}${posix(standard)}`;
  if (changes.length !== 2) return out;
  const summer = Math.max(january, july);
  out += name(summer, 1);
  if (summer - standard !== 60) out += posix(summer);
  const rule = (change) => {
    // chwila zmiany liczona zegarem sprzed zmiany
    const d = new Date(change.at + change.before * 60000);
    const last = new Date(Date.UTC(year, d.getUTCMonth() + 1, 0)).getUTCDate();
    const week = d.getUTCDate() + 7 > last ? 5 : Math.ceil(d.getUTCDate() / 7);
    const hour = d.getUTCHours();
    return `M${d.getUTCMonth() + 1}.${week}.${d.getUTCDay()}${hour === 2 ? "" : `/${hour}`}`;
  };
  const start = changes.find((c) => c.after > c.before);
  const end = changes.find((c) => c.after < c.before);
  return `${out},${rule(start)},${rule(end)}`;
}

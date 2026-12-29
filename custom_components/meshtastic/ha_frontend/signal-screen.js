/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Ekran "Jakość sygnału" w szczegółach węzła, jak w aplikacji (SignalMetrics.kt): jeden wykres
 * (poziom szumu, RSSI, SNR, WiFi i Bluetooth) i jedna lista wpisów — pakiety słyszane bezpośrednio,
 * statystyki lokalne węzła i raporty WiFi.
 */

import { html, css } from "./vendor/lit/lit-element.js";
import { getSignalPreset, rssiQuality, signalQuality, signalColor, signalBadge } from "./signal-quality.js";

/* Kolory serii jak GraphColors w aplikacji. */
const GOLD = "#FFD700";
const RED = "#E91E63";
const BLUE = "#2196F3";
const GREEN = "#4CAF50";
const ORANGE = "#FF8800";
const PURPLE = "#9C27B0";

/* Progi poziomu szumu z aplikacji; -90 dBm to linia odniesienia dużego ruchu. */
const QUIET_FLOOR = -100;
const BUSY_FLOOR = -90;
const NOISY_FLOOR = -80;
const DBM_RANGE = [-120, 0];

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
/* 0 = radio nie podało odczytu */
const dbm = (v) => (isNum(v) && v !== 0 ? v : null);

const SERIES = [
  { id: "noise", source: "stats", field: "noiseFloor", unit: " dBm", color: GOLD, pl: "Poziom szumu", en: "Noise floor" },
  { id: "rssi", source: "signal", field: "rssi", unit: " dBm", color: BLUE, pl: "RSSI", en: "RSSI" },
  { id: "wifi", source: "extended", field: "wifiRssi", unit: " dBm", color: ORANGE, pl: "WiFi RSSI", en: "WiFi RSSI" },
  { id: "ble", source: "extended", field: "bleRssi", unit: " dBm", color: PURPLE, pl: "Bluetooth RSSI", en: "Bluetooth RSSI" },
  { id: "snr", source: "signal", field: "snr", unit: " dB", color: GREEN, pl: "SNR", en: "SNR" },
];

/* Osobne wykresy każdej wielkości; minPoints 1 dla listy i pliku CSV. */
export function buildSignalCharts(hist, pl, minPoints = 2) {
  return SERIES.map((def) => {
    const points = (hist[def.source] || [])
      .filter((p) => p && p.ts && (def.id === "snr" ? isNum(p.snr) : dbm(p[def.field]) !== null))
      .map((p) => ({ ts: p.ts, [def.id]: p[def.field] }));
    const series = [{ key: def.id, label: pl ? def.pl : def.en, color: def.color, unit: def.unit }];
    return { id: def.id, unit: def.unit, points, series };
  }).filter((c) => c.points.length >= minPoints);
}

/* Linia odniesienia -90 dBm: od pierwszego do ostatniego odczytu szumu, jak w aplikacji. */
function withBusyFloor(chart, pl) {
  const noise = chart.points.filter((p) => isNum(p.noise));
  if (noise.length < 2) return chart;
  const points = chart.points.slice();
  for (const end of [noise[0], noise[noise.length - 1]]) {
    const at = points.indexOf(end);
    points[at] = { ...end, busy: BUSY_FLOOR };
  }
  const label = pl ? "Duży ruch (-90 dBm)" : "Busy (-90 dBm)";
  return { ...chart, points, series: [...chart.series, { key: "busy", label, color: RED, unit: " dBm", dashed: true }] };
}

/* Widok wykresów: pojedynczo albo wszystko na jednym (dBm po lewej, SNR po prawej). */
export function signalViews(charts, single, pl) {
  if (single || !charts.length) return charts.map((c) => (c.id === "noise" ? withBusyFloor(c, pl) : c));
  const byTime = new Map();
  for (const chart of charts) {
    for (const point of chart.points) byTime.set(point.ts, { ...byTime.get(point.ts), ...point });
  }
  const series = charts.flatMap((c) =>
    c.series.map((s) => (c.id === "snr" ? { ...s, axis: "right" } : { ...s, range: DBM_RANGE }))
  );
  const merged = { id: "signal", unit: "", points: [...byTime.values()].sort((a, b) => a.ts - b.ts), series };
  return [withBusyFloor(merged, pl)];
}

const wifiSample = (p) => dbm(p.wifiRssi) !== null || p.wifiDrops > 0 || p.wifiDropReason > 0 || dbm(p.bleRssi) !== null;

/* Jedna lista trzech rodzajów wpisów, najnowsze na górze. */
export function signalEntries(hist) {
  const of = (type, points, keep) => (points || []).filter((p) => p && p.ts && keep(p)).map((p) => ({ type, ts: p.ts, p }));
  return [
    ...of("packet", hist.signal, (p) => isNum(p.snr) || dbm(p.rssi) !== null),
    ...of("stats", hist.stats, () => true),
    ...of("wifi", hist.extended, wifiSample),
  ].sort((a, b) => b.ts - a.ts);
}

function noiseColor(value) {
  if (value < QUIET_FLOOR) return signalColor("good");
  if (value < BUSY_FLOOR) return signalColor("fair");
  if (value < NOISY_FLOOR) return signalColor("bad");
  return signalColor("none");
}

function duration(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return [d ? `${d} d` : "", h ? `${h} h` : "", `${m} min`].filter(Boolean).join(" ");
}

function dropReason(code, pl) {
  const names = {
    200: ["utracono punkt dostępowy", "access point lost"],
    201: ["nie znaleziono sieci", "network not found"],
    15: ["nie dokończono logowania", "sign-in not completed"],
    204: ["nie dokończono logowania", "sign-in not completed"],
    2: ["wygasło uwierzytelnienie", "authentication expired"],
    8: ["rozłączone przez samo urządzenie", "disconnected by the device"],
  };
  return names[code] ? `${names[code][pl ? 0 : 1]} (${code})` : `${pl ? "kod" : "code"} ${code}`;
}

const dot = (color) => html`<i style="background:${color}"></i>`;

function packetBody(hass, p) {
  const rssi = dbm(p.rssi);
  return html`<div class="line">
    ${rssi === null ? "" : html`<span>${dot(BLUE)}<span style="color:${signalColor(rssiQuality(rssi))}">${rssi} dBm</span></span>`}
    ${isNum(p.snr) ? html`<span>${dot(GREEN)}<span style="color:${signalColor(signalQuality(p.snr))}">${p.snr.toLocaleString(hass.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} dB</span></span>` : ""}
    <span class="end">${signalBadge(hass, signalQuality(p.snr, rssi, getSignalPreset()))}</span>
  </div>`;
}

/* Wszystkie liczniki w każdym wpisie, także zera; "—" = wpis sprzed zbierania tej wartości. */
const COUNTERS = [
  ["numPacketsRx", "Odebrane", "Received"],
  ["numPacketsTx", "Wysłane", "Sent"],
  ["numPacketsRxBad", "Błędne", "Bad"],
  ["numRxDupe", "Duplikaty", "Duplicates"],
  ["numTxRelay", "Przekazane", "Relayed"],
  ["numTxRelayCanceled", "Anulowane przekazania", "Relay canceled"],
  ["numTxDropped", "Odrzucone", "Dropped"],
];

function statsBody(p, pl, lang) {
  const text = (v, unit = "") => (isNum(v) ? `${v.toLocaleString(lang, { maximumFractionDigits: 1 })}${unit}` : "—");
  const share = (field) =>
    field !== "numPacketsRx" && isNum(p[field]) && p.numPacketsRx > 0 ? ` (${text((p[field] * 100) / p.numPacketsRx, "%")})` : "";
  const item = (label, value) => html`<span>${label}: <b>${value}</b></span>`;
  return html`<div class="grid">
    ${COUNTERS.map(([field, namePl, nameEn]) => item(pl ? namePl : nameEn, `${text(p[field])}${share(field)}`))}
    ${item(pl ? "Węzły online" : "Nodes online", text(p.numOnlineNodes))}
    ${item(pl ? "Węzły łącznie" : "Nodes total", text(p.numTotalNodes))}
    ${item(pl ? "Czas pracy" : "Uptime", isNum(p.uptimeSeconds) ? duration(p.uptimeSeconds) : "—")}
    ${item(pl ? "Zajętość kanału" : "Channel utilization", text(p.channelUtilization, "%"))}
    ${item(pl ? "Czas nadawania" : "Air time", text(p.airUtilTx, "%"))}
  </div>`;
}

function wifiBody(p, pl) {
  const hasWifi = dbm(p.wifiRssi) !== null || p.wifiDrops > 0 || p.wifiDropReason > 0;
  return html`${hasWifi
      ? html`<div class="line"><span>${dot(ORANGE)}WiFi RSSI</span></div>
          <div class="line">${pl ? "Zerwania WiFi" : "WiFi drops"}: ${p.wifiDrops ?? 0}</div>
          ${p.wifiDropReason > 0
            ? html`<div class="line muted">${pl ? "Powód ostatniego zerwania WiFi" : "Last WiFi drop reason"}: ${dropReason(p.wifiDropReason, pl)}</div>`
            : ""}`
      : ""}
    ${dbm(p.bleRssi) !== null ? html`<div class="line"><span>${dot(PURPLE)}Bluetooth RSSI: ${p.bleRssi} dBm</span></div>` : ""}`;
}

/* Prawy górny róg karty: poziom szumu albo siła WiFi. */
function headline(entry, pl) {
  const p = entry.p;
  if (entry.type === "stats") {
    const noise = dbm(p.noiseFloor);
    return noise === null
      ? html`<span class="muted">${pl ? "Poziom szumu: Brak odczytu" : "Noise floor: no reading"}</span>`
      : html`<strong style="color:${noiseColor(noise)}">${pl ? "Szum" : "Noise"} ${noise} dBm</strong>`;
  }
  if (entry.type !== "wifi") return "";
  const wifi = dbm(p.wifiRssi);
  if (wifi !== null) {
    const color = wifi >= -70 ? signalColor("good") : wifi >= -85 ? "inherit" : signalColor("fair");
    return html`<strong style="color:${color}">${wifi} dBm</strong>`;
  }
  if (p.wifiDrops > 0 || p.wifiDropReason > 0) {
    return html`<strong style="color:${signalColor("fair")}">${pl ? "WiFi rozłączone" : "WiFi disconnected"}</strong>`;
  }
  return html`<strong>${dbm(p.bleRssi)} dBm</strong>`;
}

export function renderSignalList(hass, entries, selected, onSelect) {
  const lang = hass.language;
  const pl = (lang || "pl").startsWith("pl");
  if (!entries.length) return html`<p class="hint">${pl ? "Statystyki niedostępne" : "No statistics available"}</p>`;
  const note = entries.some((e) => e.type === "stats")
    ? html`<p class="hint">${pl ? "Liczniki od ostatniego restartu węzła. W nawiasie: udział w odebranych." : "Counters since the node's last restart. In brackets: share of received."}</p>`
    : "";
  const cards = entries.slice(0, 500).map(
    (entry) => html`<div class="rec signal ${entry.ts === selected ? "on" : ""}" @click=${() => onSelect(entry.ts)}>
      <div class="line"><b>${new Date(entry.ts).toLocaleString(lang)}</b><span class="end">${headline(entry, pl)}</span></div>
      ${entry.type === "packet" ? packetBody(hass, entry.p) : entry.type === "stats" ? statsBody(entry.p, pl, lang) : wifiBody(entry.p, pl)}
    </div>`
  );
  return html`${note}${cards}`;
}

/* Plik z zapisanymi wartościami jednego rodzaju wpisów (statystyki albo WiFi). */
export function signalCsvRows(entries, type) {
  const fields = type === "stats"
    ? ["numPacketsTx", "numPacketsRx", "numPacketsRxBad", "numRxDupe", "numTxRelay", "numTxRelayCanceled", "numTxDropped",
        "noiseFloor", "numOnlineNodes", "numTotalNodes", "uptimeSeconds", "channelUtilization", "airUtilTx"]
    : ["wifiRssi", "wifiDrops", "wifiDropReason", "bleRssi"];
  return [["time", ...fields], ...entries.filter((e) => e.type === type).map((e) => [new Date(e.ts).toISOString(), ...fields.map((f) => e.p[f] ?? "")])];
}

export const signalListStyles = css`
  .rec.signal { display: flex; flex-direction: column; gap: 4px; }
  .rec.signal .line { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; margin: 0; }
  .rec.signal .end { margin-inline-start: auto; }
  .rec.signal .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 2px 12px; }
  .rec.signal .muted { color: var(--secondary-text-color); }
  .rec.signal i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-inline-end: 6px; }
  .signal-buttons { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }
  .signal-buttons button { flex: 1 1 140px; }
`;

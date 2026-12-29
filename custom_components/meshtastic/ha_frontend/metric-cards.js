/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Karty wpisów w historii metryk, jak w aplikacji: urządzenie (DeviceMetrics.kt), środowisko
 * (EnvironmentMetrics.kt), zasilanie (PowerMetrics.kt), jakość powietrza (AirQualityMetrics.kt)
 * i PAX (PaxMetrics.kt). Kolory kropek jak GraphColors w aplikacji.
 */

import { html, css } from "./vendor/lit/lit-element.js";

const BLUE = "#2196F3";
const RED = "#E91E63";
const GREEN = "#4CAF50";
const PURPLE = "#9C27B0";
const PINK = "#FF66CC";
const ORANGE = "#FF8800";
const GOLD = "#FFD700";
const CYAN = "#00BCD4";
const STEEL = "#4B77BE";

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const num = (v) => (typeof v === "string" && v !== "" ? Number(v) : v);

/* Progi i nazwy pasm jak w aplikacji (PmAqiSeverity, GasIndex, Co2Severity). */
const BAND = ["#4CAF50", "#FFC107", "#FF9800", "#F44336", "#B71C1C", "#7B1FA2"];
const AQI_BANDS = [
  [50, "Dobra", "Good"], [100, "Umiarkowana", "Moderate"], [150, "Niezdrowa dla grup wrażliwych", "Unhealthy for sensitive groups"],
  [200, "Niezdrowa", "Unhealthy"], [300, "Bardzo niezdrowa", "Very unhealthy"], [Infinity, "Niebezpieczna", "Hazardous"],
];
const GAS_NAMES = [["Normalny", "Normal"], ["Umiarkowany", "Moderate"], ["Wysoki", "High"], ["Bardzo wysoki", "Very high"]];
const GAS_MAX = { voc: [100, 250, 400], nox: [20, 150, 300] };
const PM_FAULTS = [
  [4, "Błąd wentylatora", "Fan error"], [6, "Błąd RH&T", "RH&T error"], [7, "Błąd czujnika gazu", "Gas sensor error"],
  [9, "Błąd CO₂", "CO₂ error"], [10, "Błąd HCHO", "HCHO error"], [11, "Błąd PM", "PM error"], [12, "Błąd CO₂", "CO₂ error"],
  [21, "Ostrzeżenie o prędkości wentylatora", "Fan speed warning"],
];

export function aqiText(value, pl) {
  const i = AQI_BANDS.findIndex(([max]) => value <= max);
  return { text: `${value} (${AQI_BANDS[i][pl ? 1 : 2]})`, color: BAND[i === 5 ? 5 : i] };
}

export function gasText(kind, raw, pl) {
  const value = Math.round(raw);
  const found = GAS_MAX[kind].findIndex((max) => value <= max);
  const i = found < 0 ? 3 : found;
  return { text: `${value} (${GAS_NAMES[i][pl ? 0 : 1]})`, color: BAND[i] };
}

export function co2Color(ppm) {
  if (ppm <= 0) return "";
  return BAND[[1000, 2000, 5000, 40000].filter((max) => ppm >= max).length];
}

export function pmStatus(flags, pl) {
  if (!flags) return [];
  const out = new Map();
  let rest = flags;
  for (const [bit, namePl, nameEn] of PM_FAULTS) {
    if (flags & (1 << bit)) out.set(pl ? namePl : nameEn, bit !== 21);
    rest &= ~(1 << bit);
  }
  if (rest) out.set(`${pl ? "Nieznane flagi" : "Unknown flags"} 0x${(rest >>> 0).toString(16)}`, false);
  return [...out];
}

export function duration(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const parts = [[Math.floor(s / 86400), "d"], [Math.floor((s % 86400) / 3600), "h"], [Math.floor((s % 3600) / 60), "min"]]
    .filter(([n]) => n).map(([n, u]) => `${n} ${u}`);
  return parts.join(" ") || `${s} s`;
}

/** points: surowe punkty historii; ctx: {lang, pl, selected, select, channelName} */
export function renderMetricCards(kind, points, ctx) {
  const { pl, lang } = ctx;
  const n = (v, digits = 0) => Number(v).toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const has = (v) => isNum(num(v));
  const dot = (color) => html`<i style="background:${color}"></i>`;
  const item = (color, text, style = "") => html`<span>${color ? dot(color) : ""}<span style=${style}>${text}</span></span>`;
  const line = (items) => {
    const shown = items.filter(Boolean);
    return shown.length ? html`<div class="line">${shown}</div>` : "";
  };
  const card = (p, head, body) => html`<div class="rec metric ${p.ts === ctx.selected ? "on" : ""}" @click=${() => ctx.select(p.ts)}>
    <div class="line"><b>${new Date(p.ts).toLocaleString(lang)}</b><span class="end">${head}</span></div>${body}
  </div>`;

  const device = (p) => {
    const level = num(p.batteryLevel);
    const volt = num(p.voltage);
    const head = html`${isNum(level) ? dot(GREEN) : ""}${isNum(volt) ? dot(GOLD) : ""}
      <ha-icon icon=${!isNum(level) ? "mdi:battery-unknown" : level > 100 ? "mdi:power-plug" : "mdi:battery"}></ha-icon>
      ${!isNum(level) ? "" : level > 100 ? (pl ? "Zasil." : "PWD") : `${n(level)}%`} ${isNum(volt) && volt > 0 ? `${n(volt, 2)} V` : ""}`;
    return card(p, head, line([
      has(p.channelUtilization) && item(PURPLE, `ChUtil: ${n(p.channelUtilization, 1)}%`),
      has(p.airUtilTx) && item(CYAN, `AirUtil: ${n(p.airUtilTx, 1)}%`),
      html`<span class="end">${pl ? "Czas pracy" : "Uptime"}: ${duration(p.uptimeSeconds)}</span>`,
    ]));
  };

  const environment = (p) => {
    const speed = (v) => `${n(num(v) * 3.6, 0)} km/h`;
    const t = (label, v, digits, unit, color) => has(v) && item(color, `${label} ${n(v, digits)}${unit}`);
    const channels = (list, labelPl, labelEn, unit, digits) => (list || []).map((v, i) =>
      has(v) ? line([item(RED, `${pl ? labelPl : labelEn} ${i + 1}: ${n(v, digits)}${unit}`)]) : "");
    return card(p, has(p.temperature) ? html`${dot(RED)}${pl ? "Temp.°" : "Temp.°"}: ${n(p.temperature, 1)}°C` : "", html`
      ${line([
        t(pl ? "Wilg." : "Hum.", p.relativeHumidity, 0, "%", BLUE),
        num(p.barometricPressure) > 0 && item(GREEN, `${n(p.barometricPressure, 1)} hPa`),
      ])}
      ${line([
        t(pl ? "Wilg. gleby" : "Soil moisture", p.soilMoisture, 0, "%", PURPLE),
        has(p.soilTemperature) && item(PINK, `${pl ? "Temp. gleby" : "Soil temp."}: ${n(p.soilTemperature, 1)}°C`),
      ])}
      ${line([
        t("IAQ", p.iaq, 0, "", GOLD),
        t(pl ? "Rezystancja gazu" : "Gas resistance", p.gasResistance, 2, " MΩ", CYAN),
      ])}
      ${line([t(pl ? "Jasność" : "Lux", p.lux, 0, " lx", GOLD), t("UV Lux", p.uvLux, 0, " UVlx", ORANGE)])}
      ${line([t(pl ? "Nap." : "Voltage", p.voltage, 2, " V"), t(pl ? "Prąd" : "Current", p.current, 1, " mA")])}
      ${line([t(pl ? "Promieniowanie" : "Radiation", p.radiation, 1, " µR/h", ORANGE)])}
      ${line([has(p.windSpeed) && item(STEEL, `${pl ? "Prędkość wiatru" : "Wind speed"} ${speed(p.windSpeed)}${
        has(p.windDirection) ? ` (${pl ? "Kier. wiatru" : "Wind dir."} ${n(p.windDirection)}°)` : ""}`)])}
      ${line([
        has(p.windGust) && item("", `${pl ? "Poryw wiatru" : "Gust"} ${speed(p.windGust)}`),
        has(p.windLull) && item("", `${pl ? "Cisza wiatru" : "Lull"} ${speed(p.windLull)}`),
      ])}
      ${line([t(pl ? "Deszcz (1h)" : "Rain (1h)", p.rainfall1h, 1, " mm"), t(pl ? "Deszcz (24h)" : "Rain (24h)", p.rainfall24h, 1, " mm")])}
      ${line([
        has(p.lightningStrikeCount1h) && item("", `${pl ? "Wyładowania (1h)" : "Lightning (1h)"}: ${p.lightningStrikeCount1h}`),
        has(p.lightningDistanceKm) && item("", `${pl ? "Odległość do burzy" : "Storm distance"}: ${n(p.lightningDistanceKm)} km`),
      ])}
      ${channels(p.oneWireTemperature, "Temp. 1-Wire", "1-Wire temp.", "°C", 1)}
      ${channels([0, 1, 2, 3, 4, 5, 6, 7].map((i) => p[`adcVoltageCh${i}`]), "Napięcie ADC", "ADC voltage", " V", 2)}
    `);
  };

  const power = (p) => {
    const columns = [1, 2, 3, 4, 5, 6, 7, 8]
      .filter((c) => has(p[`ch${c}Voltage`]) || has(p[`ch${c}Current`]))
      .map((c) => html`<div class="channel"><b>${ctx.channelName(c)}</b>
        ${has(p[`ch${c}Voltage`]) ? item(GOLD, `${n(p[`ch${c}Voltage`], 2)} V`) : ""}
        ${has(p[`ch${c}Current`]) ? item(STEEL, `${n(p[`ch${c}Current`], 1)} mA`) : ""}</div>`);
    return columns.length ? card(p, "", html`<div class="channels">${columns}</div>`) : "";
  };

  const air = (p) => {
    const rows = [];
    const banded = (label, band) => rows.push(html`<div style="color:${band.color}">${label}: ${band.text}</div>`);
    const plain = (text, color = "") => rows.push(html`<div style=${color ? `color:${color}` : ""}>${text}</div>`);
    const aqi = ctx.aqi?.get(p.ts);
    if (isNum(aqi)) banded("AQI", aqiText(aqi, pl));
    if (has(p.pmVocIdx)) banded(pl ? "Indeks VOC" : "VOC index", gasText("voc", p.pmVocIdx, pl));
    if (has(p.pmNoxIdx)) banded(pl ? "Indeks NOx" : "NOx index", gasText("nox", p.pmNoxIdx, pl));
    if (has(p.co2)) plain(`CO₂: ${p.co2} ppm`, co2Color(num(p.co2)));
    [["pm25Standard", "PM2.5"], ["pm10Standard", "PM1.0"], ["pm100Standard", "PM10"]].forEach(([field, label]) => {
      if (has(p[field])) plain(`${label}: ${p[field]} µg/m³`);
    });
    if (has(p.co2Temperature)) plain(`${pl ? "Temp. CO₂" : "CO₂ temp."}: ${n(p.co2Temperature, 1)}°C`);
    if (has(p.co2Humidity)) plain(`${pl ? "Wilg. CO₂" : "CO₂ humidity"}: ${n(p.co2Humidity)}%`);
    pmStatus(num(p.pmStatusFlags), pl).forEach(([text, fault]) =>
      plain(`${pl ? "Stan czujnika" : "Sensor status"}: ${text}`, fault ? "var(--error-color, #db4437)" : ""));
    return rows.length ? card(p, "", html`<div>${rows}</div>`) : "";
  };

  const pax = (p) => {
    const ble = num(p.ble) || 0;
    const wifi = num(p.wifi) || 0;
    return card(p, "", line([
      item("#9E9E9E", `PAX: ${ble + wifi}`), item(PURPLE, `B:${ble}`), item(ORANGE, `W:${wifi}`),
      has(p.uptime) && html`<span class="end">${pl ? "Czas pracy" : "Uptime"}: ${duration(p.uptime)}</span>`,
    ]));
  };

  const render = { device, environment, power, air, pax }[kind];
  return points.slice().sort((a, b) => b.ts - a.ts).slice(0, 500).map(render);
}

export const metricCardStyles = css`
  .rec.metric { display: flex; flex-direction: column; gap: 4px; }
  .rec.metric .line { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; margin: 0; }
  .rec.metric .end { margin-inline-start: auto; }
  .rec.metric i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-inline-end: 6px; }
  .rec.metric ha-icon { --mdc-icon-size: 16px; }
  .rec.metric .channels { display: grid; grid-template-columns: repeat(auto-fill, minmax(90px, 1fr)); gap: 4px 12px; }
  .rec.metric .channel { display: flex; flex-direction: column; }
`;

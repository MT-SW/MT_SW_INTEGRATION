/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 * SPDX-License-Identifier: MIT
 */
/* Podsumowanie sieci: te same liczby i progi co ekran „Podsumowanie” w aplikacji. */
import { html, css } from "./vendor/lit/lit-element.js";
import { presenceState } from "./presence.js";
import { signalLevel } from "./signal-quality.js";

const DAY = 86400;
const C = { good: "var(--primary-color)", ok: "#f4212e", bad: "#b03cff", critical: "var(--primary-text-color)", unknown: "#4ea1ff" };

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const sum = (list) => list.reduce((a, b) => a + b, 0);
const step = (v, good, medium, bad) => (v >= good ? "good" : v >= medium ? "ok" : v >= bad ? "bad" : "critical");
const etherColor = (v) => C[v < 15 ? "good" : v < 25 ? "ok" : v < 40 ? "bad" : "critical"];
const noiseColor = (v) => C[v < -100 ? "good" : v < -90 ? "ok" : v < -80 ? "bad" : "critical"];

export function renderSummary(hass, nodes, messages, period = "") {
  const pl = ((hass && hass.language) || "pl").startsWith("pl");
  const L = (a, b) => (pl ? a : b);
  const now = Date.now() / 1000;
  const name = (n) => n.long_name || n.short_name || n.node_hex || String(n.node_id);
  const names = new Map(nodes.map((n) => [n.node_id, name(n)]));
  const have = (key) => nodes.filter((n) => isNum(n[key]));
  const top = (list, value, asc) => [...list].sort((a, b) => (asc ? value(a) - value(b) : value(b) - value(a))).slice(0, 3);

  const online = nodes.filter((n) => n.last_heard && now - n.last_heard < 7200).length;
  const battery = have("battery_level");
  const realBattery = battery.filter((n) => n.battery_level <= 100);
  const avgBattery = avg(realBattery.map((n) => n.battery_level));
  const snrNodes = have("snr");
  const isWeak = (n) => ["bad", "critical"].includes(signalLevel(n.snr));
  const util = have("channel_utilization").map((n) => n.channel_utilization);
  const air = have("air_util_tx").map((n) => n.air_util_tx);
  const noise = avg(have("noise_floor").map((n) => n.noise_floor));
  const day = messages.filter((m) => now - m.ts / 1000 < DAY);
  const week = messages.filter((m) => now - m.ts / 1000 < 7 * DAY);

  const attention = [
    ...battery.filter((n) => n.battery_level < 20).map((n) => `${name(n)}: ${L("bateria", "battery")} ${n.battery_level}%`),
    ...snrNodes.filter(isWeak).map((n) => `${name(n)}: ${L("słaby sygnał", "weak signal")} ${n.snr.toFixed(1)} dB`),
    ...have("channel_utilization").filter((n) => n.channel_utilization >= 25).map((n) => `${name(n)}: ${L("wysokie zajęcie kanału", "high channel use")} ${n.channel_utilization.toFixed(1)}%`),
  ];

  const card = (title, icon, body) => html`<section class="sc"><h4><ha-icon icon=${icon}></ha-icon>${title}</h4>${body}</section>`;
  const tile = (icon, value, label, color) => html`<div class="st" style="color:${color}"><ha-icon icon=${icon}></ha-icon><b>${value}</b><span>${label}</span></div>`;
  const big = (value, label) => html`<div class="bn"><b>${value}</b><span>${label}</span></div>`;
  const track = (fraction, color) => html`<span class="tr"><i style="width:${Math.max(0, Math.min(1, fraction)) * 100}%;background:${color}"></i></span>`;
  const bars = (rows, color = C.good) => {
    const max = Math.max(1, ...rows.map((r) => r[1]));
    return rows.map(([label, value, text], i) => html`<div class="bl2"><div><span>${i + 1}. ${label}</span><b style="color:${color}">${text}</b></div>${track(value / max, color)}</div>`);
  };
  const donut = (segments, center) => {
    const total = sum(segments.map((s) => s[1]));
    let offset = 0;
    const stops = segments.map(([color, n]) => {
      const from = offset;
      offset += total ? (n / total) * 100 : 0;
      return `${color} ${from}% ${offset}%`;
    });
    const fill = total ? `conic-gradient(${stops.join(",")})` : "var(--divider-color)";
    return html`<div class="donut" style="background:${fill}"><span>${center}</span></div>`;
  };
  const distribution = (rated) => {
    const words = { good: L("dobrze", "good"), ok: L("średnio", "fair"), bad: L("źle", "bad"), critical: L("bardzo źle", "very bad"), unknown: L("brak danych", "no data") };
    const counts = Object.keys(words).map((k) => [k, k === "unknown" ? nodes.length - rated.length : rated.filter((r) => r === k).length]);
    return html`<div class="dist">${counts.map(([k, n]) => (n ? html`<i style="flex:${n};background:${C[k]}"></i>` : ""))}</div>
      <div class="dl">${counts.map(([k, n]) => (k === "unknown" && !n ? "" : html`<span><i style="background:${C[k]}"></i>${n} ${words[k]}</span>`))}</div>`;
  };

  const active = nodes.filter((n) => presenceState(n) === "online").length;
  const away = nodes.filter((n) => presenceState(n) === "offline").length;
  const rx = sum(have("packets_rx").map((n) => n.packets_rx));
  const tx = sum(have("packets_tx").map((n) => n.packets_tx));
  const dupe = sum(have("packets_rx_dupe").map((n) => n.packets_rx_dupe));
  const bad = sum(have("packets_rx_bad").map((n) => n.packets_rx_bad));
  const relay = top(have("packets_tx_relay").filter((n) => n.packets_tx_relay > 0), (n) => n.packets_tx_relay)[0];
  const reporting = nodes.filter((n) => n.neighbors && n.neighbors.length);
  const perDay = [6, 5, 4, 3, 2, 1, 0].map((ago) => week.filter((m) => Math.floor((now - m.ts / 1000) / DAY) === ago).length);
  const maxDay = Math.max(1, ...perDay);
  const channels = [...new Set(week.filter((m) => m.to_channel !== null && m.to_channel !== undefined).map((m) => m.to_channel))].sort();
  const senders = (list) => {
    const count = new Map();
    list.filter((m) => m.direction !== "out" && m.from).forEach((m) => count.set(m.from, (count.get(m.from) || 0) + 1));
    return top([...count], (e) => e[1]).map(([id, n]) => [names.get(id) || String(id), n, n]);
  };
  const duration = (s) => (s < 3600 ? `${Math.round(s / 60)} min` : s < 2 * DAY ? `${Math.round(s / 3600)} h` : `${Math.round(s / DAY)} d`);
  const ranking = (title, icon, rows, color) => (rows.length ? card(title, icon, bars(rows, color)) : "");

  return html`<div class="sum">
    <section class="sc hero">
      ${donut([[C.good, online], ["var(--secondary-text-color)", nodes.length - online]], `${online}/${nodes.length}`)}
      <div><h3>${L("Sieć w liczbach", "Network in numbers")}</h3><p>${L(`Online: ${online} z ${nodes.length} węzłów`, `Online: ${online} of ${nodes.length} nodes`)}</p></div>
    </section>
    ${attention.length ? card(L("Wymaga uwagi", "Needs attention"), "mdi:alert-outline", html`<div class="scroll">${attention.map((a) => html`<p class="att">${a}</p>`)}</div>`) : ""}
    ${period}
    <div class="tiles4">
      ${tile("mdi:battery-outline", avgBattery === null ? "—" : `${Math.round(avgBattery)}%`, L("Średnia bateria", "Average battery"), avgBattery === null ? C.good : C[step(avgBattery, 50, 20, 5)])}
      ${tile("mdi:signal", util.length ? `${avg(util).toFixed(1)}%` : "—", L("Zajęcie kanału", "Channel use"), util.length ? etherColor(avg(util)) : C.good)}
      ${tile("mdi:signal-cellular-3", noise === null ? "—" : `${Math.round(noise)} dB`, L("Szum (średnio)", "Noise (average)"), noise === null ? C.good : noiseColor(noise))}
      ${tile("mdi:message-outline", day.length, L("Wiadomości dziś", "Messages today"), C.good)}
    </div>
    ${active + away ? card(L("Aktywność", "Activity"), "mdi:account-outline", html`<div class="row2">${big(active, L("aktywnych", "active"))}${big(away, L("nieobecnych", "away"))}</div>`) : ""}
    ${card(L("Zasilanie", "Power"), "mdi:battery-outline", html`${distribution(battery.map((n) => step(n.battery_level, 50, 20, 5)))}
      <p>${L("Słaba bateria", "Low battery")}: ${battery.filter((n) => n.battery_level < 20).length}, ${L("zasilanie zewnętrzne", "external power")}: ${battery.filter((n) => n.battery_level > 100).length}</p>`)}
    ${card(L("Sygnał", "Signal"), "mdi:signal-cellular-3", html`${distribution(snrNodes.map((n) => signalLevel(n.snr)))}
      ${snrNodes.length ? html`<p>${L("Najlepszy sygnał", "Best signal")}</p>${bars(top(snrNodes, (n) => n.snr).map((n) => [name(n), Math.max(0, n.snr + 30), `${n.snr.toFixed(1)} dB`]))}` : ""}
      <p>${L("Węzły ze słabym sygnałem", "Nodes with weak signal")}: ${snrNodes.filter(isWeak).length}</p>`)}
    ${card(L("Eter", "Airtime"), "mdi:signal", util.length || air.length
      ? html`${[[L("Średnie zajęcie kanału", "Average channel use"), avg(util)], [L("Największe zajęcie kanału", "Highest channel use"), util.length ? Math.max(...util) : null], [L("Średni czas nadawania", "Average air time"), avg(air)]]
          .filter(([, v]) => v !== null)
          .map(([label, v]) => html`<div class="bl2"><div><span>${label}</span><b style="color:${etherColor(v)}">${v.toFixed(1)}%</b></div>${track(v / 100, etherColor(v))}</div>`)}`
      : html`<p>${L("Brak danych", "No data")}</p>`)}
    ${card(L("Ruch", "Traffic"), "mdi:swap-vertical", html`<div class="row2">
        ${donut([[C.good, Math.max(0, rx - dupe - bad)], [C.ok, dupe], [C.bad, bad]], rx)}
        <div class="dl col"><span><i style="background:${C.good}"></i>${Math.max(0, rx - dupe - bad)} ${L("poprawne", "good")}</span><span><i style="background:${C.ok}"></i>${dupe} ${L("duplikaty", "duplicates")}</span><span><i style="background:${C.bad}"></i>${bad} ${L("uszkodzone", "corrupted")}</span><span>${L("Wysłane", "Sent")}: ${tx}</span></div>
      </div>${relay ? html`<p>${L("Najwięcej przekazał", "Relayed the most")}: ${name(relay)} (${relay.packets_tx_relay})</p>` : ""}`)}
    ${card(L("Sąsiedzi", "Neighbors"), "mdi:account-group", html`<div class="row2">${big(reporting.length, L("węzłów z raportem", "nodes reporting"))}${big(reporting.length ? avg(reporting.map((n) => n.neighbors.length)).toFixed(1) : "—", L("średnio sąsiadów", "average neighbors"))}</div>`)}
    ${card(L("Wiadomości", "Messages"), "mdi:message-outline", html`<div class="row2">${big(week.length, L("w tygodniu", "this week"))}${big(day.length, L("dziś", "today"))}</div>
      <div class="cols">${perDay.map((v, i) => html`<div><span>${v}</span><i style="height:${Math.max(2, (v / maxDay) * 70)}px"></i><span>${i === 6 ? L("dziś", "today") : `-${6 - i}d`}</span></div>`)}</div>
      ${channels.length ? html`<p>${L("Według kanałów (tydzień)", "By channel (week)")}</p>${bars(channels.map((c) => { const n = week.filter((m) => m.to_channel === c).length; return [`${L("Kanał", "Channel")} ${c}`, n, n]; }), C.ok)}` : ""}`)}
    ${ranking(L("Najaktywniejsi (tydzień)", "Most active (week)"), "mdi:message-outline", senders(week))}
    ${ranking(L("Najaktywniejsi (dziś)", "Most active (today)"), "mdi:message-outline", senders(day))}
    ${ranking(L("Najdłużej działające węzły", "Longest running nodes"), "mdi:speedometer", top(have("uptime_seconds"), (n) => n.uptime_seconds).map((n) => [name(n), n.uptime_seconds, duration(n.uptime_seconds)]))}
    ${ranking(L("Najdłużej milczą", "Silent the longest"), "mdi:sleep", top(nodes.filter((n) => n.last_heard), (n) => n.last_heard, true).map((n) => [name(n), now - n.last_heard, duration(now - n.last_heard)]), C.bad)}
  </div>`;
}

export const summaryStyles = css`
  .sum { display: flex; flex-direction: column; gap: 14px; }
  .sc { background: var(--card-background-color); border-radius: 24px; padding: 16px; }
  .sc h4 { display: flex; align-items: center; gap: 10px; margin: 0 0 10px; font-size: 16px; font-weight: 700; }
  .sc h4 ha-icon { color: var(--primary-color); }
  .sc h3 { margin: 0 0 4px; font-size: 20px; }
  .sc p { margin: 6px 0; font-size: 13px; color: var(--secondary-text-color); }
  .hero, .row2 { display: flex; align-items: center; gap: 20px; flex-wrap: wrap; }
  .donut { width: 108px; height: 108px; flex: none; border-radius: 50%; display: grid; place-items: center; }
  .donut span { width: 84px; height: 84px; border-radius: 50%; display: grid; place-items: center; background: var(--card-background-color); font-size: 20px; font-weight: 700; }
  .scroll { max-height: 180px; overflow-y: auto; }
  .att { color: var(--primary-text-color) !important; }
  .tiles4 { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; }
  .st { background: var(--card-background-color); border-radius: 18px; padding: 14px; display: flex; flex-direction: column; gap: 4px; }
  .st b { font-size: 24px; }
  .st span, .bn span { font-size: 12px; color: var(--secondary-text-color); }
  .bn { display: flex; flex-direction: column; }
  .bn b { font-size: 28px; }
  .dist { display: flex; height: 14px; border-radius: 7px; overflow: hidden; background: var(--divider-color); }
  .dl { display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: 8px; font-size: 12px; }
  .dl.col { flex-direction: column; margin: 0; }
  .dl span { display: inline-flex; align-items: center; gap: 5px; }
  .dl i { width: 10px; height: 10px; border-radius: 50%; }
  .bl2 { margin: 6px 0; font-size: 14px; }
  .bl2 div { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 3px; }
  .bl2 div span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tr { display: block; height: 8px; border-radius: 4px; background: var(--divider-color); overflow: hidden; }
  .tr i { display: block; height: 100%; }
  .cols { display: flex; align-items: flex-end; gap: 6px; margin-top: 8px; font-size: 11px; }
  .cols div { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 3px; }
  .cols i { width: 100%; border-radius: 6px 6px 0 0; background: var(--primary-color); }
`;

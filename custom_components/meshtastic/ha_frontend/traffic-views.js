/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 * SPDX-License-Identifier: MIT
 */
/* Karty „Ruch w sieci” i „Urządzenia w okresie”, jak w aplikacji. Obliczenia są w traffic.js. */
import { share } from "./shared-prefs.js";
import { LitElement, html, css } from "./vendor/lit/lit-element.js";
import { presenceStats, toReadings, trafficStats } from "./traffic.js";

const UNIT_KEY = "mtsw-traffic-unit";
export const UNIT_EVENT = "mtsw-traffic-unit";
/* na minutę, na godzinę, na dobę */
const UNITS = [
  { minutes: 1, pl: "Na minutę", en: "Per minute", sufPl: "/min", sufEn: "/min" },
  { minutes: 60, pl: "Na godzinę", en: "Per hour", sufPl: "/godz.", sufEn: "/h" },
  { minutes: 1440, pl: "Na dobę", en: "Per day", sufPl: "/dobę", sufEn: "/day" },
];

export function trafficUnit() {
  let index = 1;
  try {
    const saved = localStorage.getItem(UNIT_KEY);
    if (saved !== null) index = Number(saved);
  } catch (err) {
    console.warn("MT_SW: jednostka ruchu", err);
  }
  return { index: UNITS[index] ? index : 1, ...(UNITS[index] || UNITS[1]) };
}

function setUnit(index) {
  try {
    localStorage.setItem(UNIT_KEY, String(index));
    share(UNIT_KEY);
  } catch (err) {
    console.warn("MT_SW: jednostka ruchu", err);
  }
  window.dispatchEvent(new CustomEvent(UNIT_EVENT));
}

const H = 3600000;
const PERIODS = [
  ["24 godz.", "24 h", 24 * H],
  ["2 dni", "2 days", 48 * H],
  ["7 dni", "7 days", 168 * H],
  ["2 tygodnie", "2 weeks", 336 * H],
  ["30 dni", "30 days", 720 * H],
  ["Wszystko", "All", null],
];

const PARTS = [["Noc (0–6)", "Night (0–6)"], ["Rano (6–12)", "Morning (6–12)"], ["Po południu (12–18)", "Afternoon (12–18)"], ["Wieczór (18–24)", "Evening (18–24)"]];
const WEEKDAYS = [["pon.", "Mon"], ["wt.", "Tue"], ["śr.", "Wed"], ["czw.", "Thu"], ["pt.", "Fri"], ["sob.", "Sat"], ["niedz.", "Sun"]];

const isPl = (hass) => ((hass && hass.language) || "pl").startsWith("pl");
const locale = (pl) => (pl ? "pl-PL" : "en-GB");
/* małe liczby z ułamkiem, żeby nie były zerami */
const number = (v, pl) => v.toLocaleString(locale(pl), { maximumFractionDigits: v >= 10 || v === 0 ? 0 : v >= 1 ? 1 : 2 });
const count = (v, pl) => v.toLocaleString(locale(pl), { maximumFractionDigits: v >= 10 ? 0 : 1 });
const rate = (perMinute, pl) => {
  const u = trafficUnit();
  return `${number(perMinute * u.minutes, pl)}${pl ? u.sufPl : u.sufEn}`;
};
const hours = (v, pl) => `${count(v, pl)} ${pl ? "godz." : "h"}`;
const date = (ms, pl) => new Date(ms).toLocaleDateString(locale(pl));
const clock = (ms, pl) => new Date(ms).toLocaleTimeString(locale(pl), { hour: "2-digit", minute: "2-digit" });

const cardStyles = css`
  :host { display: block; min-width: 0; }
  section { background: var(--card-background-color); border-radius: 24px; padding: 16px; margin-bottom: 14px; }
  h4 { display: flex; align-items: center; gap: 10px; margin: 0 0 10px; font-size: 16px; font-weight: 700; }
  h4 > ha-icon { color: var(--primary-color); }
  h4 span { flex: 1; }
  h5 { margin: 14px 0 6px; font-size: 13px; }
  p { margin: 6px 0; font-size: 14px; }
  .note, .figs small, .axis { font-size: 12px; color: var(--secondary-text-color); }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
  .chips button { appearance: none; border: 1px solid var(--divider-color); background: none; color: var(--primary-text-color); border-radius: 16px; padding: 4px 12px; font: inherit; font-size: 13px; cursor: pointer; }
  .chips button.on { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color); }
  .figs { display: flex; flex-wrap: wrap; gap: 12px 24px; margin: 8px 0; }
  .figs div { display: flex; flex-direction: column; }
  .figs b { font-size: 22px; font-variant-numeric: tabular-nums; }
  .bl { margin: 6px 0; font-size: 14px; }
  .bl div { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 3px; }
  .tr { display: block; height: 8px; border-radius: 4px; background: var(--divider-color); overflow: hidden; }
  .tr i { display: block; height: 100%; background: var(--primary-color); }
  .hbars { display: flex; align-items: flex-end; gap: 2px; height: 90px; }
  .hbars i { flex: 1; align-self: flex-end; border-radius: 3px 3px 0 0; background: var(--primary-color); opacity: 0.55; cursor: pointer; min-width: 0; }
  .hbars i.on { opacity: 1; }
  .hshown { color: var(--primary-color); font-weight: 700; }
  .axis { display: flex; justify-content: space-between; }
  .habit { margin: 6px 0; font-size: 14px; }
  .info { border: none; background: none; color: var(--primary-color); cursor: pointer; padding: 0; }
  .back { position: fixed; inset: 0; z-index: 2000; background: rgba(0, 0, 0, 0.55); display: flex; align-items: center; justify-content: center; padding: 16px; }
  .box { width: min(520px, 100%); max-height: 100%; overflow-y: auto; box-sizing: border-box; padding: 16px 20px 20px; border-radius: 24px; background: var(--card-background-color); color: var(--primary-text-color); font-weight: 400; font-size: 14px; line-height: 1.4; }
  .box .head { display: flex; justify-content: space-between; align-items: center; }
  .box .head button { border: none; background: none; color: inherit; cursor: pointer; }
`;

const trafficInfo = (pl) =>
  pl
    ? [
        "Tempo to liczba pakietów, które urządzenie usłyszało w ciągu minuty, godziny albo doby. Liczniki rosną od uruchomienia urządzenia, więc panel bierze różnicę dwóch odczytów. Nasze urządzenie podaje je mniej więcej co 15 minut, a inne najczęściej co 2 godziny, więc ich tempo to średnia z tego czasu, a ostatnia godzina jest szacunkiem (≈).",
        "Nawet 2–3 odczyty na dobę dają prawdziwą średnią. Po restarcie urządzenia licznik jest dzielony przez czas, jaki od niego działa; ginie tylko to, co przyszło tuż przed restartem. Przerwy dłuższe niż około doby zostają puste, nie są liczone jako zero.",
        "Tendencje według godzin, pór dnia i dni tygodnia to średnie z odczytów zapisanych w panelu (tak długo, jak ustawiono „Trzymaj statystyki”). Wszystkie liczby są przybliżone.",
      ]
    : [
        "The rate is the number of packets the device heard per minute, hour or day. Counters grow from the start of the device, so the panel takes the difference of two readings. Our device reports them about every 15 minutes and others usually every 2 hours, so their rate is an average over that time and the last hour is an estimate (≈).",
        "Even 2–3 readings a day give a true average. After a restart the counter is divided by the time the device has been running; only what came just before the restart is lost. Gaps longer than about a day stay empty, they are not counted as zero.",
        "Tendencies by hour, part of day and weekday are averages of the readings kept in the panel (as long as set in “Keep statistics”). All numbers are approximate.",
      ];

const presenceInfo = (pl) =>
  pl
    ? [
        "Liczone z pakietów, które nasze urządzenie przekazało do Home Assistanta. Liczą się tylko godziny, w których cokolwiek było słychać, więc brak połączenia nie oznacza, że wszyscy zniknęli. Nasze urządzenie się nie liczy. Historia zbiera się od chwili, gdy panel zaczął ją zapisywać. Wszystko jest przybliżone, z dokładnością do godziny.",
        "Stali bywalcy są słyszani w większość dni (co najmniej 7 na 10; przy kilku dniach danych: co najmniej w połowie godzin). Tylko na chwilę: najwyżej w 1 dzień na 4. Pozostałe: co jakiś czas.",
        "Nowe: słyszane w tym okresie i nigdy wcześniej w zapisanej historii. Zniknęły: słyszane w poprzednim takim okresie, a w tym nie. Przy „Wszystko” nie ma z czym porównać.",
      ]
    : [
        "Counted from the packets our device passed to Home Assistant. Only hours in which anything was heard count, so a lost connection does not look like everybody left. Our own device is not counted. The history starts when the panel began to record it. Everything is approximate, to the hour.",
        "Regulars are heard on most days (at least 7 in 10; with only a few days of data: at least half of the hours). Brief visitors: at most 1 day in 4. The rest: now and then.",
        "New: heard in this period and never before in the kept history. Gone: heard in the previous period of the same length, but not in this one. With “All” there is nothing to compare with.",
      ];

class MtswCard extends LitElement {
  _title(icon, title, info) {
    const pl = isPl(this.hass);
    return html`<h4><ha-icon icon=${icon}></ha-icon><span>${title}</span>
        ${info ? html`<button class="info" aria-label=${pl ? "Informacja" : "Info"} title=${pl ? "Informacja" : "Info"} @click=${() => (this._info = true)}><ha-icon icon="mdi:information-outline"></ha-icon></button>` : ""}
      </h4>
      ${info && this._info
        ? html`<div class="back" @click=${(e) => e.target === e.currentTarget && (this._info = false)}>
            <div class="box" role="dialog" aria-label=${title}>
              <div class="head"><b>${title}</b><button aria-label=${pl ? "Zamknij" : "Close"} @click=${() => (this._info = false)}><ha-icon icon="mdi:close"></ha-icon></button></div>
              ${info(pl).map((text) => html`<p>${text}</p>`)}
            </div>
          </div>`
        : ""}`;
  }

  _figure(label, value) {
    return html`<div><b>${value}</b><small>${label}</small></div>`;
  }

  _bars(names, values, format) {
    const max = Math.max(0, ...values.map((v) => v || 0)) || 1;
    return values.map((v, i) =>
      v === null ? "" : html`<div class="bl"><div><span>${names[i]}</span><b>${format(v)}</b></div><span class="tr"><i style="width:${(v / max) * 100}%"></i></span></div>`
    );
  }

  /* Słupek na każdą godzinę doby; dotknięcie pokazuje liczbę. */
  _hourBars(values, format) {
    const max = Math.max(0, ...values.map((v) => v || 0)) || 1;
    const busiest = values.reduce((best, v, i) => ((v ?? -1) > (values[best] ?? -1) ? i : best), 0);
    const shown = this._hour ?? busiest;
    return html`<p class="hshown">${shown}:00 — ${values[shown] === null ? "—" : format(values[shown])}</p>
      <div class="hbars">${values.map(
        (v, i) => html`<i class=${i === shown ? "on" : ""} style="height:${v === null ? 0 : Math.max(2, (v / max) * 100)}%" @click=${() => (this._hour = i)}></i>`
      )}</div>
      <div class="axis"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>`;
  }
}

/* Jedna karta ruchu: kind = totals (tempo i liczby), counters (liczniki od uruchomienia), tendencies. */
class MtswTrafficCard extends MtswCard {
  static get properties() {
    return { hass: { type: Object }, stats: { attribute: false }, kind: { type: String }, _info: { state: true }, _hour: { state: true } };
  }

  static get styles() {
    return cardStyles;
  }

  connectedCallback() {
    super.connectedCallback();
    this._onUnit = () => this.requestUpdate();
    window.addEventListener(UNIT_EVENT, this._onUnit);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener(UNIT_EVENT, this._onUnit);
  }

  render() {
    const s = this.stats;
    if (!s) return html``;
    const pl = isPl(this.hass);
    if (this.kind === "counters") return this._counters(s, pl);
    if (this.kind === "tendencies") {
      return html`<section>${this._title("mdi:chart-timeline-variant", pl ? "Tendencje ruchu" : "Traffic tendencies", trafficInfo)}${this._tendencies(s.tendencies, pl)}</section>`;
    }
    return html`<section>${this._title("mdi:swap-vertical", pl ? "Odebrane pakiety" : "Received packets", trafficInfo)}${this._totals(s, pl)}</section>`;
  }

  _totals(s, pl) {
    const unit = trafficUnit();
    const span = s.latestSpan === null ? "" : s.latestSpan < H ? `${Math.round(s.latestSpan / 60000)} min` : hours(s.latestSpan / H, pl);
    const n = (v) => v ?? "—";
    return html`<div class="chips">${UNITS.map(
        (u, i) => html`<button class=${i === unit.index ? "on" : ""} @click=${() => setUnit(i)}>${pl ? u.pl : u.en}</button>`
      )}</div>
      <div class="figs">
        ${this._figure(pl ? "Teraz" : "Now", s.latestPerMinute === null ? "—" : rate(s.latestPerMinute, pl))}
        ${this._figure(pl ? "Średnio" : "Average", s.averagePerMinute === null ? "—" : rate(s.averagePerMinute, pl))}
        ${this._figure(pl ? "Ostatnia godzina" : "Last hour", s.lastHour === null ? "—" : `${s.lastHourEstimated ? "≈ " : ""}${s.lastHour}`)}
        ${this._figure(pl ? "Dzisiaj" : "Today", n(s.today))}
        ${this._figure(pl ? "Ostatnie 24 godziny" : "Last 24 hours", n(s.lastDay))}
        ${this._figure(pl ? "W wybranym zakresie" : "In the chosen range", n(s.inRange))}
      </div>
      ${s.latestEnd !== null
        ? html`<p class="note">${pl ? `„Teraz” to średnia z ${span}, do ${clock(s.latestEnd, pl)}.` : `“Now” is the average of ${span}, up to ${clock(s.latestEnd, pl)}.`}</p>`
        : ""}
      ${s.lastHourEstimated ? html`<p class="note">${pl ? "Ostatnia godzina (≈) to szacunek z tej średniej." : "The last hour (≈) is an estimate from this average."}</p>` : ""}
      ${s.hasLongIntervals
        ? html`<p class="note">${pl ? "Przy rzadkich odczytach wykres pokazuje równą linię: to średnia z całego czasu między nimi." : "With rare readings the chart shows a flat line: the average of the whole time between them."}</p>`
        : ""}
      ${s.averagePerMinute === null && s.counters ? html`<p class="note">${pl ? "Za rzadkie odczyty, żeby policzyć tempo." : "Readings are too rare to work out a rate."}</p>` : ""}
      ${s.firstReading !== null ? html`<p class="note">${pl ? "Odczyty od" : "Readings since"} ${date(s.firstReading, pl)}</p>` : ""}
      <p class="note">${pl ? "Liczby są przybliżone." : "The numbers are approximate."}</p>`;
  }

  _counters(s, pl) {
    const c = s.counters;
    if (!c) return html``;
    return html`<section>${this._title("mdi:counter", pl ? "Liczniki od uruchomienia urządzenia" : "Counters since the device started")}
      <div class="figs">
        ${this._figure(pl ? "Odebrane" : "Received", c.rx)}
        ${this._figure(pl ? "Nadane" : "Sent", c.tx)}
        ${this._figure(pl ? "Duplikaty" : "Duplicates", c.dupe)}
        ${this._figure(pl ? "Przekazane" : "Relayed", c.relay)}
        ${this._figure(pl ? "Uszkodzone" : "Corrupted", c.bad)}
      </div></section>`;
  }

  _tendencies(t, pl) {
    const note = (text) => html`<p class="note">${text}</p>`;
    if (!t.byPartOfDay.length) return note(pl ? "Tendencje pokażą się po odczytach z co najmniej dwóch dni." : "Tendencies appear after readings from at least two days.");
    const col = pl ? 0 : 1;
    const parts = PARTS.map((p) => p[col]);
    const known = t.byPartOfDay.map((v, i) => [v, i]).filter(([v]) => v !== null);
    const sentences = [];
    if (known.length > 1) {
      const busiest = known.reduce((a, b) => (b[0] > a[0] ? b : a))[1];
      const quietest = known.reduce((a, b) => (b[0] < a[0] ? b : a))[1];
      sentences.push(`${pl ? "Najwięcej ruchu" : "Most traffic"}: ${parts[busiest]}`, `${pl ? "Najmniej ruchu" : "Least traffic"}: ${parts[quietest]}`);
    }
    const w = t.weekendChange;
    if (w !== null) {
      if (Math.abs(w) < 10) sentences.push(pl ? "W weekend ruch podobny jak w tygodniu" : "Weekend traffic is about the same as on weekdays");
      else if (w > 0) sentences.push(pl ? `W weekend ruch większy o ${w}%` : `Weekend traffic is ${w}% higher`);
      else sentences.push(pl ? `W weekend ruch mniejszy o ${-w}%` : `Weekend traffic is ${-w}% lower`);
    }
    const r = t.trendChange;
    if (r !== null) {
      if (Math.abs(r) < 10) sentences.push(pl ? "Ostatnio ruch bez większych zmian" : "Traffic has not changed much lately");
      else if (r > 0) sentences.push(pl ? `Ostatnio ruch rośnie o ${r}%` : `Traffic has grown by ${r}% lately`);
      else sentences.push(pl ? `Ostatnio ruch maleje o ${-r}%` : `Traffic has dropped by ${-r}% lately`);
    }
    const tooRare = pl ? "Odczyty są za rzadkie, by dzielić je na pory dnia i dni tygodnia." : "Readings are too rare to split into parts of the day and weekdays.";
    const format = (v) => rate(v, pl);
    return html`${sentences.map((x) => html`<p>${x}</p>`)}
      ${!known.length
        ? note(tooRare)
        : html`<h5>${pl ? "Według pory dnia" : "By part of day"}</h5>${this._bars(parts, t.byPartOfDay, format)}
            <h5>${pl ? "Według dnia tygodnia" : "By weekday"}</h5>
            ${!t.byWeekday.length
              ? note(pl ? "Dni tygodnia pokażą się po tygodniu odczytów." : "Weekdays appear after a week of readings.")
              : t.byWeekday.every((v) => v === null)
                ? note(tooRare)
                : this._bars(WEEKDAYS.map((d) => d[col]), t.byWeekday, format)}
            <h5>${pl ? "Według godziny" : "By hour"}</h5>${this._hourBars(t.byHour, format)}
            ${note(pl ? "Średnie z dostępnych odczytów, w przybliżeniu." : "Averages of the available readings, approximate.")}`}`;
  }
}

class MtswPresenceCard extends MtswCard {
  static get properties() {
    return { hass: { type: Object }, stats: { attribute: false }, names: { attribute: false }, _info: { state: true }, _hour: { state: true } };
  }

  static get styles() {
    return cardStyles;
  }

  render() {
    const pl = isPl(this.hass);
    return html`<section>${this._title("mdi:account-group", pl ? "Urządzenia w okresie" : "Devices in the period", presenceInfo)}${this._body(this.stats, pl)}</section>`;
  }

  _habits(title, list, s, pl) {
    if (!list.length) return "";
    const col = pl ? 0 : 1;
    return html`<h5>${title}</h5>${list.map((h) => {
      const line = [
        s.byDays
          ? pl ? `${h.daysHeard} z ${s.listenedDays} dni` : `${h.daysHeard} of ${s.listenedDays} days`
          : pl ? `${h.hoursHeard} z ${s.listenedHours} godzin` : `${h.hoursHeard} of ${s.listenedHours} hours`,
        `${pl ? "zwykle" : "usually"}: ${PARTS[h.usualPart][col]}`,
        h.stayHours === null ? null : `${pl ? "jest ok." : "stays about"} ${hours(h.stayHours, pl)}`,
        h.awayHours === null ? null : `${pl ? "znika na ok." : "away about"} ${hours(h.awayHours, pl)}`,
      ].filter(Boolean);
      return html`<div class="habit">${(this.names && this.names.get(h.num)) || `!${h.num.toString(16).padStart(8, "0")}`}<div class="note">${line.join(" · ")}</div></div>`;
    })}`;
  }

  _body(s, pl) {
    const note = (text) => html`<p class="note">${text}</p>`;
    if (!s) return note("…");
    const tooLittle = pl ? "Za mało danych z tego okresu." : "Not enough data from this period.";
    if (!s.listenedHours) return note(tooLittle);
    const n = (v) => v ?? "—";
    const figures = html`${note(pl ? `Nasłuch: ${s.listenedHours} godz., od ${date(s.firstHour, pl)}` : `Listening: ${s.listenedHours} h, since ${date(s.firstHour, pl)}`)}
      <div class="figs">
        ${this._figure(pl ? "Słyszane urządzenia" : "Devices heard", s.heard)}
        ${this._figure(pl ? "Nowe" : "New", n(s.arrived))}
        ${this._figure(pl ? "Zniknęły" : "Gone", n(s.gone))}
        ${this._figure(pl ? "Średnio dziennie" : "Average per day", s.averagePerDay === null ? "—" : count(s.averagePerDay, pl))}
      </div>
      ${s.arrived === null ? note(pl ? "Za krótka historia, żeby wskazać nowe i te, które zniknęły." : "The history is too short to tell which are new or gone.") : ""}`;
    if (!s.enough) return html`${figures}${note(tooLittle)}`;
    return html`${figures}
      <div class="figs">
        ${this._figure(pl ? "Stali bywalcy" : "Regulars", s.regularCount)}
        ${this._figure(pl ? "Co jakiś czas" : "Now and then", s.occasionalCount)}
        ${this._figure(pl ? "Tylko na chwilę" : "Brief visitors", s.visitorCount)}
      </div>
      ${s.stayHours === null ? "" : html`<p>${pl ? "Zwykle są przez ok." : "They usually stay about"} ${hours(s.stayHours, pl)}</p>`}
      ${s.awayHours === null ? "" : html`<p>${pl ? "Zwykle znikają na ok." : "They are usually away about"} ${hours(s.awayHours, pl)}</p>`}
      ${s.busiestDay ? html`<p>${pl ? "Najwięcej urządzeń" : "Most devices"}: ${date(new Date(`${s.busiestDay}T12:00:00`).getTime(), pl)} (${s.busiestDayCount})</p>` : ""}
      ${this._habits(pl ? "Stali bywalcy" : "Regulars", s.regulars, s, pl)}
      ${this._habits(pl ? "Tylko na chwilę" : "Brief visitors", s.visitors, s, pl)}
      ${s.byWeekday.length
        ? html`<h5>${pl ? "Urządzenia według dnia tygodnia" : "Devices by weekday"}</h5>${this._bars(WEEKDAYS.map((d) => d[pl ? 0 : 1]), s.byWeekday, (v) => count(v, pl))}`
        : ""}
      <h5>${pl ? "Urządzenia według godziny" : "Devices by hour"}</h5>${this._hourBars(s.byHour, (v) => count(v, pl))}
      ${note(pl ? "Średnie z dostępnych odczytów, w przybliżeniu." : "Averages of the available readings, approximate.")}`;
  }
}

/* Część „Podsumowania sieci”: wybór okresu, ruch słyszany przez nasze urządzenie i urządzenia w okresie. */
class MtswTrafficSummary extends LitElement {
  static get properties() {
    return { hass: { type: Object }, entryId: { type: String }, nodes: { attribute: false }, _data: { state: true }, _period: { state: true }, _failed: { state: true } };
  }

  constructor() {
    super();
    this.nodes = [];
    this._period = 4;
    this._data = null;
    this._failed = false;
  }

  static get styles() {
    return [cardStyles, css`
      .period { margin-bottom: 14px; }
      .period .chips { margin: 6px 0; }
    `];
  }

  connectedCallback() {
    super.connectedCallback();
    this._timer = setInterval(() => this._load(), 60000);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearInterval(this._timer);
  }

  updated(changed) {
    if (changed.has("entryId")) {
      this._data = null;
      this._load();
    }
  }

  async _load() {
    const entryId = this.entryId;
    if (!entryId || !this.hass) return;
    try {
      const r = await this.hass.callWS({ type: "meshtastic/traffic", entry_id: entryId });
      // w międzyczasie można było przełączyć urządzenie
      if (entryId !== this.entryId) return;
      this._data = { own: r.own, hours: r.hours || [], readings: toReadings(r.points) };
      this._failed = false;
    } catch (err) {
      console.error("MT_SW: ruch w sieci", err);
      this._failed = true;
    }
  }

  render() {
    const pl = isPl(this.hass);
    const now = Date.now();
    const ms = PERIODS[this._period][2];
    const since = ms === null ? 0 : now - ms;
    const d = this._data;
    const names = new Map((this.nodes || []).map((n) => [n.node_id, n.long_name || n.short_name]).filter((n) => n[1]));
    return html`
      <div class="period">
        <b>${pl ? "Okres" : "Period"}</b>
        <div class="chips">${PERIODS.map(
          ([plName, enName], i) => html`<button class=${i === this._period ? "on" : ""} @click=${() => (this._period = i)}>${pl ? plName : enName}</button>`
        )}</div>
        <span class="note">${pl ? "Okres dotyczy ruchu i urządzeń poniżej; reszta kart pokazuje stan obecny." : "The period applies to the traffic and devices below; the other cards show the current state."}</span>
      </div>
      ${this._failed ? html`<p class="note">${pl ? "Nie udało się wczytać historii ruchu." : "Could not load the traffic history."}</p>` : ""}
      ${d
        ? html`${this._traffic(d, now, since)}
            <mtsw-presence-card .hass=${this.hass} .names=${names} .stats=${presenceStats(d.hours, d.own, since, now)}></mtsw-presence-card>`
        : this._failed ? "" : html`<p class="note">…</p>`}
    `;
  }

  _traffic(d, now, since) {
    const stats = trafficStats(d.readings, now, since);
    return html`<mtsw-traffic-card kind="totals" .hass=${this.hass} .stats=${stats}></mtsw-traffic-card>
      <mtsw-traffic-card kind="tendencies" .hass=${this.hass} .stats=${stats}></mtsw-traffic-card>`;
  }
}

if (!customElements.get("mtsw-traffic-card")) customElements.define("mtsw-traffic-card", MtswTrafficCard);
if (!customElements.get("mtsw-presence-card")) customElements.define("mtsw-presence-card", MtswPresenceCard);
if (!customElements.get("mtsw-traffic-summary")) customElements.define("mtsw-traffic-summary", MtswTrafficSummary);

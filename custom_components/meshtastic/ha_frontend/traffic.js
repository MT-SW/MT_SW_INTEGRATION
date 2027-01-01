/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 * SPDX-License-Identifier: MIT
 */
/*
 * Ruch w sieci i urządzenia w okresie: same obliczenia (bez rysowania), te same zasady co w aplikacji.
 * Radio podaje liczniki od swojego uruchomienia, więc tempo to różnica dwóch odczytów podzielona przez czas.
 * Wszystkie czasy w milisekundach, tempo w pakietach na minutę.
 */

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/* Dłuższa cisza to dziura w danych: nic się na nią nie rozkłada. */
const MAX_GAP = 26 * HOUR;
/* Starszy odcinek nie jest już „teraz”. */
const LATEST_MAX_AGE = 5 * HOUR + 15 * MIN;
/* Dłuższe odcinki są tylko średnią: za grube, żeby przypisać je do godziny, pory dnia albo dnia. */
const MAX_FOR_HOURS = 150 * MIN;
const MAX_FOR_PARTS = 6 * HOUR;
const MAX_FOR_DAYS = 13 * HOUR;
const RESTART_LEEWAY = 5 * MIN;
const LAST_HOUR_MIN_COVERED = 45 * MIN;
const MIN_INTERVAL = 30000;
const MIN_BUCKET = 15 * MIN;

const COUNTERS = ["rx", "tx", "dupe", "relay", "bad"];

/* Punkty historii local_stats z panelu → odczyty liczników, od najstarszego. */
export function toReadings(points) {
  return (points || [])
    .filter((p) => p && p.ts && typeof p.numPacketsRx === "number")
    .map((p) => ({
      time: p.ts,
      uptime: p.uptimeSeconds > 0 ? p.uptimeSeconds : null,
      rx: p.numPacketsRx,
      tx: p.numPacketsTx || 0,
      dupe: p.numRxDupe || 0,
      relay: p.numTxRelay || 0,
      bad: p.numPacketsRxBad || 0,
    }))
    .sort((a, b) => a.time - b.time);
}

/* Po restarcie liczniki to to, co przyszło od uruchomienia; bez czasu pracy nie wiadomo, od kiedy. */
function sinceRestart(last, next) {
  if (next.uptime === null) return null;
  const running = next.uptime * 1000;
  const start = Math.max(next.time - running, last.time);
  const fits = running <= next.time - last.time + RESTART_LEEWAY;
  if (!fits || running > MAX_GAP || next.time - start < MIN_INTERVAL) return null;
  return { start, end: next.time, ...Object.fromEntries(COUNTERS.map((k) => [k, next[k]])) };
}

export function trafficIntervals(readings) {
  const out = [];
  let last = null;
  for (const next of [...readings].sort((a, b) => a.time - b.time)) {
    if (!last) {
      last = next;
      continue;
    }
    const elapsed = next.time - last.time;
    const before = last.uptime;
    const after = next.uptime;
    const restarted =
      next.rx < last.rx ||
      next.tx < last.tx ||
      (after !== null && before !== null && after < before) ||
      (after !== null && after * 1000 < elapsed - RESTART_LEEWAY);
    // czas pracy radia, żeby spóźnione odczyty nie wyglądały jak tłok
    const duration = before !== null && after !== null ? (after - before) * 1000 : elapsed;
    if (!restarted && duration < MIN_INTERVAL) continue;
    const previous = last;
    last = next;
    if (restarted) {
      const interval = sinceRestart(previous, next);
      if (interval) out.push(interval);
    } else if (elapsed <= MAX_GAP && duration <= MAX_GAP) {
      out.push({ start: next.time - duration, end: next.time, ...Object.fromEntries(COUNTERS.map((k) => [k, Math.max(0, next[k] - previous[k])])) });
    }
  }
  return out;
}

const length = (i) => i.end - i.start;
const total = (list, f) => list.reduce((sum, x) => sum + f(x), 0);

/* Odebrane pakiety między dwiema chwilami (odcinek wystający liczony proporcjonalnie); null = nic nie zmierzono. */
export function receivedBetween(intervals, from, to) {
  let sum = 0;
  let any = false;
  for (const i of intervals) {
    const overlap = Math.min(i.end, to) - Math.max(i.start, from);
    if (overlap <= 0 || length(i) <= 0) continue;
    sum += (i.rx * overlap) / length(i);
    any = true;
  }
  return any ? Math.round(sum) : null;
}

function averagePerMinute(intervals) {
  const millis = total(intervals, length);
  return millis > 0 ? (total(intervals, (i) => i.rx) * MIN) / millis : null;
}

/*
 * Punkty wykresu tempa (na minutę): na krótkim zakresie każdy odcinek, powyżej 2 dni średnie godzinowe.
 * Odcinek dłuższy niż godzina daje punkt na każdą godzinę, więc pustka na wykresie to prawdziwa przerwa.
 */
export function ratePoints(intervals, keys = COUNTERS) {
  if (!intervals.length) return [];
  const hourly = intervals[intervals.length - 1].end - intervals[0].start > 2 * DAY;
  const pieces = intervals.flatMap((i) => {
    const count = Math.max(1, Math.ceil(length(i) / HOUR));
    const part = length(i) / count;
    const packets = Object.fromEntries(keys.map((k) => [k, i[k] / count]));
    return Array.from({ length: count }, (_, n) => ({ end: i.start + part * (n + 1), part, packets }));
  });
  const groups = new Map();
  pieces.forEach((p, n) => {
    const key = hourly ? Math.floor(p.end / HOUR) : n;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  });
  return [...groups.values()].map((group) => {
    const millis = Math.max(1, total(group, (p) => p.part));
    return { ts: group[group.length - 1].end, ...Object.fromEntries(keys.map((k) => [k, (total(group, (p) => p.packets[k]) * MIN) / millis])) };
  });
}

const bucket = () => ({
  packets: 0,
  millis: 0,
  add(part, duration) {
    this.packets += part;
    this.millis += duration;
  },
  rate() {
    return this.millis < MIN_BUCKET ? null : (this.packets * MIN) / this.millis;
  },
});

const percentChange = (now, before) => (now === null || before === null || before <= 0 ? null : Math.round(((now - before) / before) * 100));
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/* 0 = poniedziałek */
const weekday = (d) => (d.getDay() + 6) % 7;

export function trafficTendencies(intervals) {
  const empty = { byHour: [], byPartOfDay: [], byWeekday: [], weekendChange: null, trendChange: null };
  if (!intervals.length) return empty;
  const hours = Array.from({ length: 24 }, bucket);
  const parts = Array.from({ length: 4 }, bucket);
  const weekdays = Array.from({ length: 7 }, bucket);
  const [weekend, workdays, older, newer] = [bucket(), bucket(), bucket(), bucket()];
  const days = new Set();
  const middle = (Math.min(...intervals.map((i) => i.start)) + Math.max(...intervals.map((i) => i.end))) / 2;
  for (const i of intervals) {
    let from = i.start;
    // cięcie na pełnych godzinach: każda godzina dostaje tylko swoją część
    while (from < i.end) {
      const local = new Date(from);
      const into = local.getMinutes() * MIN + local.getSeconds() * 1000 + local.getMilliseconds();
      const to = Math.min(i.end, from + HOUR - into);
      const duration = to - from;
      const packets = (i.rx * duration) / length(i);
      const day = weekday(local);
      if (length(i) <= MAX_FOR_HOURS) hours[local.getHours()].add(packets, duration);
      if (length(i) <= MAX_FOR_PARTS) parts[Math.floor(local.getHours() / 6)].add(packets, duration);
      if (length(i) <= MAX_FOR_DAYS) {
        weekdays[day].add(packets, duration);
        (day >= 5 ? weekend : workdays).add(packets, duration);
      }
      (from < middle ? older : newer).add(packets, duration);
      days.add(dayKey(local));
      from = to;
    }
  }
  const enoughDays = days.size >= 2;
  const enoughWeek = days.size >= 7;
  return {
    byHour: enoughDays ? hours.map((b) => b.rate()) : [],
    byPartOfDay: enoughDays ? parts.map((b) => b.rate()) : [],
    byWeekday: enoughWeek ? weekdays.map((b) => b.rate()) : [],
    weekendChange: enoughWeek ? percentChange(weekend.rate(), workdays.rate()) : null,
    trendChange: enoughDays ? percentChange(newer.rate(), older.rate()) : null,
  };
}

/* Wszystko, co pokazują karty ruchu; „w zakresie”, średnia i tendencje liczą to, co kończy się po `since`. */
export function trafficStats(readings, now, since = 0) {
  const all = trafficIntervals(readings);
  const inRange = all.filter((i) => i.end >= since);
  const last = all[all.length - 1];
  const latest = last && now - last.end <= LATEST_MAX_AGE ? last : null;
  const latestRate = latest ? averagePerMinute([latest]) : null;
  const hourAgo = now - HOUR;
  const covered = total(
    all.filter((i) => length(i) <= MAX_FOR_HOURS),
    (i) => Math.max(0, Math.min(i.end, now) - Math.max(i.start, hourAgo))
  );
  const estimated = covered < LAST_HOUR_MIN_COVERED;
  const lastHour = estimated && latestRate !== null ? Math.round(latestRate * 60) : receivedBetween(all, hourAgo, now);
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  return {
    latestPerMinute: latestRate,
    latestSpan: latest ? length(latest) : null,
    latestEnd: latest ? latest.end : null,
    lastHourEstimated: estimated && lastHour !== null,
    hasLongIntervals: inRange.some((i) => length(i) > MAX_FOR_HOURS),
    averagePerMinute: averagePerMinute(inRange),
    lastHour,
    today: receivedBetween(all, midnight, now),
    lastDay: receivedBetween(all, now - DAY, now),
    // tylko część odcinka mieszcząca się w okresie: zaczęty wcześniej policzyłby więcej, niż okres obejmuje
    inRange: receivedBetween(inRange, since, Infinity),
    firstReading: inRange.length ? Math.max(inRange[0].start, since) : null,
    counters: readings.length ? readings[readings.length - 1] : null,
    tendencies: trafficTendencies(inRange),
  };
}

/* ── Urządzenia w okresie ─────────────────────────────────────────── */

const mean = (list) => (list.length ? total(list, (x) => x) / list.length : null);

/* Długości ciągów obecności i nieobecności w godzinach; dziura w nasłuchu przerywa oba. */
function runsOf(listened, heard) {
  const stays = [];
  const aways = [];
  let stay = 0;
  let away = 0;
  let seen = false;
  let previous = null;
  for (const hour of listened) {
    if (previous !== null && hour !== previous + 1) {
      if (stay > 0) stays.push(stay);
      stay = 0;
      away = 0;
      seen = false;
    }
    previous = hour;
    if (heard.has(hour)) {
      if (seen && away > 0) aways.push(away);
      away = 0;
      stay += 1;
      seen = true;
    } else {
      if (stay > 0) stays.push(stay);
      stay = 0;
      away += 1;
    }
  }
  if (stay > 0) stays.push(stay);
  return { stays, aways };
}

/*
 * `rows`: [[numer godziny od 1970, [numery urządzeń]]] — każda godzina, w której cokolwiek było słychać.
 * `own` to nasze urządzenie (nie liczy się), `since` = 0 oznacza całą historię.
 */
export function presenceStats(rows, own, since, now) {
  const allListened = [...new Set(rows.map((r) => r[0]))].sort((a, b) => a - b);
  // od pierwszej pełnej godziny: trwająca w chwili początku okresu dałaby w „24 godzinach” 25 godzin
  const periodHour = Math.ceil(since / HOUR);
  const periodDays = since > 0 ? Math.floor((now - since) / DAY) : null;
  const dropPartialDay = periodDays !== null && periodDays >= 5;
  const times = new Map(allListened.filter((h) => h >= periodHour).map((h) => [h, new Date(h * HOUR)]));
  // okres zahacza o jeden dzień kalendarzowy więcej, niż trwa: najstarszy, niepełny odpada („7 dni” to nie 8)
  if (dropPartialDay) {
    const kept = new Set([...new Set([...times.values()].map(dayKey))].slice(-periodDays));
    times.forEach((date, h) => kept.has(dayKey(date)) || times.delete(h));
  }
  const listened = [...times.keys()];
  if (!listened.length) return { listenedHours: 0 };
  // od kiedy naprawdę liczymy: początek okresu albo później, gdy odpadł niepełny dzień
  const sinceHour = dropPartialDay ? listened[0] : periodHour;
  const dayOfHour = new Map(listened.map((h) => [h, dayKey(times.get(h))]));
  const listenedDays = [...new Set(dayOfHour.values())];
  const byDays = listenedDays.length >= 5;

  const inPeriod = new Map();
  const everBefore = new Set();
  const justBefore = new Set();
  const previousStart = periodHour - (Math.floor(now / HOUR) - periodHour);
  for (const [hour, nums] of rows) {
    for (const num of nums) {
      if (!num || num === own) continue;
      if (hour >= sinceHour) {
        if (!inPeriod.has(num)) inPeriod.set(num, new Set());
        inPeriod.get(num).add(hour);
      } else {
        everBefore.add(num);
        if (hour >= previousStart) justBefore.add(num);
      }
    }
  }

  const habits = [...inPeriod].map(([num, heard]) => {
    const runs = runsOf(listened, heard);
    const parts = [0, 0, 0, 0];
    heard.forEach((h) => (parts[Math.floor(times.get(h).getHours() / 6)] += 1));
    return {
      num,
      daysHeard: new Set([...heard].map((h) => dayOfHour.get(h))).size,
      hoursHeard: heard.size,
      usualPart: parts.indexOf(Math.max(...parts)),
      stayHours: mean(runs.stays),
      awayHours: mean(runs.aways),
    };
  });

  const share = (h) => (byDays ? h.daysHeard / listenedDays.length : h.hoursHeard / listened.length);
  const judged = listened.length >= 6;
  const regulars = judged ? habits.filter((h) => share(h) >= (byDays ? 0.7 : 0.5)) : [];
  const visitors = judged ? habits.filter((h) => share(h) <= 0.25) : [];
  // „nowe” i „zniknęły” wymagają nasłuchu sprzed okresu; „wszystko” go nie ma
  const hasEarlier = since > 0 && allListened.filter((h) => h < sinceHour).length >= 6;

  const perDay = new Map(listenedDays.map((d) => [d, new Set()]));
  const perHour = new Map();
  inPeriod.forEach((heard, num) =>
    heard.forEach((h) => {
      perDay.get(dayOfHour.get(h))?.add(num);
      perHour.set(h, (perHour.get(h) || 0) + 1);
    })
  );
  const counts = listenedDays.map((d) => [d, perDay.get(d).size]);
  const busiest = counts.reduce((best, x) => (x[1] > best[1] ? x : best), counts[0]);
  const weekdayOfDay = new Map(listened.map((h) => [dayOfHour.get(h), weekday(times.get(h))]));
  const top = (list) => [...list].sort((a, b) => b.hoursHeard - a.hoursHeard).slice(0, 5);
  const known = (key) => habits.map((h) => h[key]).filter((v) => v !== null);

  return {
    listenedHours: listened.length,
    listenedDays: listenedDays.length,
    byDays,
    enough: judged,
    firstHour: listened[0] * HOUR,
    heard: habits.length,
    arrived: hasEarlier ? habits.filter((h) => !everBefore.has(h.num)).length : null,
    gone: hasEarlier ? [...justBefore].filter((n) => !inPeriod.has(n)).length : null,
    regularCount: regulars.length,
    occasionalCount: judged ? habits.length - regulars.length - visitors.length : 0,
    visitorCount: visitors.length,
    regulars: top(regulars),
    visitors: top(visitors),
    averagePerDay: mean(counts.map((c) => c[1])),
    busiestDay: busiest[1] > 0 ? busiest[0] : null,
    busiestDayCount: busiest[1],
    stayHours: mean(known("stayHours")),
    awayHours: mean(known("awayHours")),
    byHour: Array.from({ length: 24 }, (_, of) => mean(listened.filter((h) => times.get(h).getHours() === of).map((h) => perHour.get(h) || 0))),
    byWeekday: listenedDays.length < 7 ? [] : Array.from({ length: 7 }, (_, d) => mean(counts.filter(([day]) => weekdayOfDay.get(day) === d).map((c) => c[1]))),
  };
}

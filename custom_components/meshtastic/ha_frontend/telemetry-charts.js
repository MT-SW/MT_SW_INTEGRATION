/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Definicje wykresów historii telemetrii węzła.
 *
 * Każdy parametr fizyczny dostaje własny wykres z własną skalą (temperatura,
 * wilgotność i ciśnienie na jednej osi byłyby nieczytelne). Napięcie i prąd
 * zbieramy ze wszystkich pakietów, które je niosą: pakiet środowiskowy
 * (czujnik), pakiet urządzenia (napięcie baterii) i pakiet mocy (kanały 1-3) —
 * ten sam węzeł potrafi wysyłać je różnymi drogami, więc każde źródło jest
 * osobną linią na wspólnym wykresie tej samej wielkości.
 *
 * Moduł jest czystą funkcją, bez zależności od Lita ani DOM.
 */

/* source: klucz z historii przekazanej do buildTelemetryCharts
   (device | environment | power | signal | stats) */
const PALETTE = ["#4FC3F7", "#F5C839", "#FF8A65", "#9575CD", "#81C784", "#F06292", "#FFB74D", "#4DB6AC"];

/* Wykres z jedną lub kilkoma liniami z jednego źródła; names = [polska, angielska],
   scale przelicza wartość z radia na jednostkę wykresu. */
const chart = (id, unit, source, fields) => ({
  id,
  unit,
  series: fields.map(([field, names, scale], i) => ({ source, field, names, scale, color: PALETTE[i % PALETTE.length] })),
});

/* Pozostałe odczyty: czujniki środowiskowe, jakość powietrza, metryki hosta i licznik PAX. */
const MORE_CHARTS = [
  chart("wind", " km/h", "environment", [
    ["windSpeed", ["Wiatr", "Wind"], 3.6],
    ["windGust", ["Poryw", "Gust"], 3.6],
    ["windLull", ["Cisza", "Lull"], 3.6],
  ]),
  chart("wind_direction", "°", "environment", [["windDirection", ["Kierunek wiatru", "Wind direction"]]]),
  chart("rain", " mm", "environment", [
    ["rainfall1h", ["Deszcz 1 h", "Rain 1 h"]],
    ["rainfall24h", ["Deszcz 24 h", "Rain 24 h"]],
  ]),
  chart("light", " lx", "environment", [
    ["lux", ["Światło", "Light"]],
    ["whiteLux", ["Światło białe", "White light"]],
    ["irLux", ["IR", "IR"]],
  ]),
  chart("uv", "", "environment", [["uvLux", ["UV", "UV"]]]),
  chart("radiation", " µR/h", "environment", [["radiation", ["Promieniowanie", "Radiation"]]]),
  chart("distance", " mm", "environment", [["distance", ["Dystans", "Range"]]]),
  chart("weight", " kg", "environment", [["weight", ["Waga", "Weight"]]]),
  chart("soil_temperature", " °C", "environment", [["soilTemperature", ["Gleba", "Soil"]]]),
  chart("soil_moisture", " %", "environment", [["soilMoisture", ["Wilg. gleby", "Soil humidity"]]]),
  chart("iaq", "", "environment", [["iaq", ["IAQ", "IAQ"]]]),
  chart("gas", " MΩ", "environment", [["gasResistance", ["Opór gazu", "Gas resistance"]]]),
  chart(
    "one_wire",
    " °C",
    "environment",
    [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`oneWireTemperature.${i}`, [`Temp. ${i + 1}`, `Temp. ${i + 1}`]])
  ),
  chart("voc_nox", "", "air", [
    ["pmVocIdx", ["Indeks VOC", "VOC index"]],
    ["pmNoxIdx", ["Indeks NOx", "NOx index"]],
  ]),
  chart("co2", " ppm", "air", [["co2", ["CO2", "CO2"]]]),
  chart("pm", " µg/m³", "air", [
    ["pm10Standard", ["PM1.0", "PM1.0"]],
    ["pm25Standard", ["PM2.5", "PM2.5"]],
    ["pm100Standard", ["PM10", "PM10"]],
    ["pm10Environmental", ["PM1.0 środow.", "PM1.0 env."]],
    ["pm25Environmental", ["PM2.5 środow.", "PM2.5 env."]],
    ["pm100Environmental", ["PM10 środow.", "PM10 env."]],
  ]),
  chart(
    "particles",
    "",
    "air",
    [["03", "0.3"], ["05", "0.5"], ["10", "1.0"], ["25", "2.5"], ["50", "5.0"], ["100", "10"]].map(([key, size]) => [
      `particles${key}um`,
      [`Cząstki ${size} µm`, `Particles ${size} µm`],
    ])
  ),
  chart("host_memory", " MB", "host", [["freememBytes", ["Wolna pamięć", "Free memory"], 1 / 1048576]]),
  chart(
    "host_disk",
    " GB",
    "host",
    [1, 2, 3].map((i) => [`diskfree${i}Bytes`, [`Wolny dysk ${i}`, `Free disk ${i}`], 1 / 1073741824])
  ),
  // firmware podaje obciążenie pomnożone przez 100
  chart("host_load", "", "host", [1, 5, 15].map((m) => [`load${m}`, [`Obciążenie ${m} min`, `Load ${m} min`], 0.01])),
  chart("pax", "", "pax", [
    ["total", ["PAX razem", "PAX total"]],
    ["ble", ["PAX BLE", "PAX BLE"]],
    ["wifi", ["PAX WiFi", "PAX WiFi"]],
  ]),
];

const CHARTS = [
  {
    id: "temperature",
    unit: " °C",
    series: [
      { source: "environment", field: "temperature", labelKey: "nodes.history.temperature", color: "#F5C839" },
    ],
  },
  {
    id: "humidity",
    unit: " %",
    series: [
      { source: "environment", field: "relativeHumidity", labelKey: "nodes.history.humidity", color: "#4FC3F7" },
    ],
  },
  {
    id: "pressure",
    unit: " hPa",
    series: [
      { source: "environment", field: "barometricPressure", labelKey: "nodes.history.pressure", color: "#FF8A65" },
    ],
  },
  {
    id: "voltage",
    unit: " V",
    series: [
      { source: "environment", field: "voltage", labelKey: "nodes.history.voltage_sensor", color: "#81C784" },
      { source: "device", field: "voltage", labelKey: "nodes.history.voltage_device", color: "#F06292" },
      { source: "power", field: "ch1Voltage", label: "CH1", color: "#4FC3F7" },
      { source: "power", field: "ch2Voltage", label: "CH2", color: "#FFD54F" },
      { source: "power", field: "ch3Voltage", label: "CH3", color: "#9575CD" },
      ...[4, 5, 6, 7, 8].map((i) => ({ source: "power", field: `ch${i}Voltage`, label: `CH${i}`, color: PALETTE[i - 4] })),
    ],
  },
  {
    id: "current",
    unit: " mA",
    series: [
      { source: "environment", field: "current", labelKey: "nodes.history.current_sensor", color: "#FFB74D" },
      { source: "power", field: "ch1Current", label: "CH1", color: "#4FC3F7" },
      { source: "power", field: "ch2Current", label: "CH2", color: "#FFD54F" },
      { source: "power", field: "ch3Current", label: "CH3", color: "#9575CD" },
      ...[4, 5, 6, 7, 8].map((i) => ({ source: "power", field: `ch${i}Current`, label: `CH${i}`, color: PALETTE[i - 4] })),
    ],
  },
  {
    id: "battery",
    unit: " %",
    series: [{ source: "device", field: "batteryLevel", labelKey: "nodes.history.battery", color: "#9575CD" }],
  },
  {
    id: "airtime",
    unit: " %",
    series: [
      { source: "device", field: "channelUtilization", labelKey: "nodes.history.chutil", color: "#F5C839" },
      { source: "device", field: "airUtilTx", labelKey: "nodes.history.airutil", color: "#4FC3F7" },
    ],
  },
  /* Jakość sygnału — trzy osobne wykresy, bo mają różne skale i nałożone na siebie
     byłyby nieczytelne. SNR i RSSI pochodzą z każdego pakietu słyszanego
     bezpośrednio od węzła (source "signal"; po skokach oba opisywałyby tylko
     łącze z przekaźnikiem, więc ich nie zbieramy). Poziom szumu pochodzi
     z pakietów statystyk lokalnych węzła (source "stats"). */
  {
    id: "snr",
    unit: " dB",
    series: [{ source: "signal", field: "snr", labelKey: "nodes.history.snr", color: "#4FC3F7" }],
  },
  {
    id: "rssi",
    unit: " dBm",
    series: [{ source: "signal", field: "rssi", labelKey: "nodes.history.rssi", color: "#F5C839" }],
  },
  {
    id: "noise",
    unit: " dBm",
    series: [{ source: "stats", field: "noiseFloor", labelKey: "nodes.history.noise_floor", color: "#FF8A65" }],
  },
];

CHARTS.push(...MORE_CHARTS);

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

/* Wartość pola: liczby 64-bitowe przychodzą jako napisy, a "nazwa.2" to element listy. */
function fieldValue(point, field, scale = 1) {
  const [name, index] = field.split(".");
  let value = index === undefined ? point[name] : point[name]?.[Number(index)];
  if (typeof value === "string" && value !== "") value = Number(value);
  return isNumber(value) ? value * scale : null;
}

/* Punkty jednego źródła zrzutowane na klucze tego wykresu; punkt bez żadnej
   z potrzebnych wartości jest pomijany. Pola z tego samego pakietu zostają
   w jednym punkcie. */
function project(points, mapping) {
  const rows = [];
  for (const point of points || []) {
    if (!point || !isNumber(point.ts)) {
      continue;
    }
    const row = { ts: point.ts };
    let any = false;
    for (const { field, scale, key } of mapping) {
      const value = fieldValue(point, field, scale);
      if (value !== null) {
        row[key] = value;
        any = true;
      }
    }
    if (any) {
      rows.push(row);
    }
  }
  return rows;
}

/**
 * @param {{device?: Array, environment?: Array, power?: Array, signal?: Array, stats?: Array, air?: Array, host?: Array, pax?: Array}} hist
 *   historia z magazynu; wykres pojawia się tylko dla przekazanych źródeł
 * @param {(key: string) => string} tr tłumaczenie klucza i18n
 * @param {{pl?: boolean, minPoints?: number}} [options] minPoints: ile odczytów wystarczy, żeby pokazać serię
 * @returns {Array<{id: string, unit: string, points: Array, series: Array}>}
 */
export function buildTelemetryCharts(hist, tr, { pl = true, minPoints = 2 } = {}) {
  const charts = [];
  for (const def of CHARTS) {
    const bySource = {};
    for (const s of def.series) {
      (bySource[s.source] = bySource[s.source] || []).push({ field: s.field, scale: s.scale, key: `${s.source}.${s.field}` });
    }

    let points = [];
    for (const [source, mapping] of Object.entries(bySource)) {
      points = points.concat(project(hist && hist[source], mapping));
    }
    points.sort((a, b) => a.ts - b.ts);

    // Rysowalna jest tylko linia z co najmniej dwoma punktami; lista odczytów przyjmie i jeden.
    const series = def.series
      .map((s) => ({
        key: `${s.source}.${s.field}`,
        label: s.names ? s.names[pl ? 0 : 1] : s.labelKey ? tr(s.labelKey) : s.label,
        color: s.color,
        count: points.filter((p) => isNumber(p[`${s.source}.${s.field}`])).length,
      }))
      .filter((s) => s.count >= minPoints)
      .map(({ count, ...rest }) => rest);

    if (series.length) {
      charts.push({ id: def.id, unit: def.unit, points, series });
    }
  }
  return charts;
}

/* Kilka serii na jednym wykresie, układ jak w aplikacji. Każdy widok to lista wykresów: z których
   wykresów jednej wielkości się składa, które idą na prawą oś i które serie są na starcie ukryte.
   Wykres, którego żadna grupa nie obejmuje, zostaje osobno. */
const EXTRA_OFF = ["environment.windGust", "environment.windLull", "environment.windDirection", "environment.rainfall1h",
  "environment.rainfall24h", "environment.whiteLux", "environment.irLux", "environment.distance", "environment.weight",
  "environment.gasResistance"];
const AIR_ON = ["air.aqi", "air.pmVocIdx", "air.pmNoxIdx", "air.co2"];

const GROUPS = {
  device: [{ id: "device", parts: ["battery", "airtime", "voltage"], right: ["voltage"], ranges: { battery: [0, 100], airtime: [0, 100] } }],
  environment: [
    {
      id: "weather",
      parts: ["pressure", "temperature", "humidity", "iaq", "light", "uv", "wind", "wind_direction", "radiation",
        "soil_temperature", "soil_moisture", "one_wire", "distance", "weight", "rain", "gas"],
      right: "all-but-pressure",
      off: (key) => EXTRA_OFF.includes(key),
    },
    { id: "env_power", parts: ["current", "voltage"], right: ["voltage"] },
  ],
  power: [{ id: "channel", parts: ["current", "voltage"], right: ["voltage"] }],
  signal: [{ id: "signal", parts: ["noise", "rssi", "snr"], right: ["snr"] }],
  air: [
    {
      id: "air",
      parts: ["aqi", "voc_nox", "co2", "pm", "particles"],
      right: ["co2"],
      // jak w aplikacji: indeksy i CO2, a PM2.5 tylko wtedy, gdy nie ma AQI
      off: (key, keys) => !(AIR_ON.includes(key) || (key === "air.pm25Standard" && !keys.includes("air.aqi"))),
    },
  ],
  resources: [
    { id: "host", parts: ["host_load", "host_memory"], right: ["host_memory"] },
    { id: "usage", parts: ["cpu", "heap", "flash", "psram"], right: [], ranges: { cpu: [0, 100], heap: [0, 100], flash: [0, 100], psram: [0, 100] } },
  ],
};

/* Punkty kilku wykresów na wspólnej osi czasu. */
function mergePoints(list) {
  const byTime = new Map();
  for (const points of list) {
    for (const point of points) byTime.set(point.ts, { ...byTime.get(point.ts), ...point });
  }
  return [...byTime.values()].sort((a, b) => a.ts - b.ts);
}

/**
 * @param {string} view nazwa widoku w szczegółach węzła
 * @param {Array} charts wykresy jednej wielkości (z buildTelemetryCharts i buildResourceCharts)
 */
export function combineCharts(view, charts) {
  const used = new Set();
  const out = [];
  for (const group of GROUPS[view] || []) {
    const parts = group.parts.map((id) => charts.find((c) => c.id === id)).filter(Boolean);
    if (!parts.length) continue;
    parts.forEach((c) => used.add(c));
    const series = parts.flatMap((c) =>
      c.series.map((s) => ({
        ...s,
        unit: c.unit,
        axis: group.right === "all-but-pressure" ? (c.id === "pressure" ? "left" : "right") : group.right.includes(c.id) ? "right" : "left",
        range: group.ranges?.[c.id],
        window: c.id === "pressure" ? [950, 1050] : undefined,
      }))
    );
    const keys = series.map((s) => s.key);
    // wykresy jednej wielkości mają własne kolory, razem mogłyby się powtórzyć
    const free = [...PALETTE, "#FFD54F"];
    const taken = new Set();
    for (const s of series) {
      s.off = Boolean(group.off?.(s.key, keys));
      if (taken.has(s.color)) s.color = free.find((color) => !taken.has(color)) || s.color;
      taken.add(s.color);
    }
    out.push({ id: group.id, unit: "", points: mergePoints(parts.map((c) => c.points)), series });
  }
  return [...out, ...charts.filter((c) => !used.has(c))];
}

/* AQI z PM2.5 metodą NowCast (EPA): średnie godzinowe z 12 godzin, świeższe ważą więcej. Liczone
   dla każdego odczytu z tego, co było przed nim; wymaga danych w 2 z 3 ostatnich godzin. */
const AQI_STEPS = [[0, 9, 0, 50], [9.1, 35.4, 51, 100], [35.5, 55.4, 101, 150], [55.5, 125.4, 151, 200], [125.5, 225.4, 201, 300], [225.5, 325.4, 301, 500]];

function pm25ToAqi(value) {
  const c = Math.max(0, value);
  const [cLow, cHigh, low, high] = [...AQI_STEPS].reverse().find((step) => c >= step[0]);
  return c > cHigh ? high : Math.round(((high - low) / (cHigh - cLow)) * (c - cLow) + low);
}

function hourOf(ts) {
  const d = new Date(ts);
  d.setMinutes(0, 0, 0);
  return d.getTime();
}

export function aqiChart(points) {
  const readings = (points || [])
    .map((p) => ({ ts: p.ts, pm: fieldValue(p, "pm25Standard") }))
    .filter((r) => isNumber(r.ts) && r.pm !== null)
    .sort((a, b) => a.ts - b.ts);
  const out = [];
  let start = 0;
  readings.forEach((reading, index) => {
    const now = hourOf(reading.ts);
    while (readings[start].ts < now - 11 * 3600e3) start += 1;
    const hours = new Map();
    for (let i = start; i <= index; i += 1) {
      const ago = Math.round((now - hourOf(readings[i].ts)) / 3600e3);
      const sum = hours.get(ago) || [0, 0];
      hours.set(ago, [sum[0] + readings[i].pm, sum[1] + 1]);
    }
    if ([0, 1, 2].filter((h) => hours.has(h)).length < 2) return;
    const means = [...hours].map(([ago, [sum, count]]) => [ago, sum / count]);
    const max = Math.max(...means.map(([, v]) => v));
    const min = Math.min(...means.map(([, v]) => v));
    const factor = max <= 0 ? 1 : Math.max(0.5, 1 - (max - min) / max);
    let total = 0;
    let weights = 0;
    for (const [ago, value] of means) {
      total += factor ** ago * value;
      weights += factor ** ago;
    }
    out.push({ ts: reading.ts, "air.aqi": pm25ToAqi(total / weights) });
  });
  return out.length ? { id: "aqi", unit: "", points: out, series: [{ key: "air.aqi", label: "AQI", color: "#9575CD" }] } : null;
}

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

/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Planer: najlepsze miejsce na węzeł (siatka jak w BestSite.kt aplikacji MT_SW) oraz zapis
 * i porównanie wyników łącza. Liczone w przeglądarce, na samym terenie.
 */

import { computeCoverageSync } from "./coverage.js";
import { destination, distanceM, bearingDeg } from "./geodesy.js";
import { normalizePlannerInput, DEFAULT_K, DEFAULT_N0 } from "./defaults.js";
import { feederLossOf } from "./planner.js";

const GRID_HALF = 3;
const RADIALS = 16;
const RINGS = 12;
const STEPS = 100;
const SAVED = "mtsw.planner.results";

/* Dalsze pierścienie to większy obszar, więc każda osiągnięta próbka waży swoją odległość. */
function reachedShare(result) {
  const all = result.ringsM.reduce((s, v) => s + v, 0) * result.radials;
  if (!(all > 0)) return 0;
  let reached = 0;
  for (const radial of result.marginDb) {
    for (let i = 0; i < radial.length; i++) if (radial[i] >= 0) reached += result.ringsM[i];
  }
  return reached / all;
}

export async function findBestSite(state, elevation, radiusKm, onProgress) {
  const inp = normalizePlannerInput(state);
  const end = state.coverageSide === "B" ? inp.b : inp.a;
  const center = { lat: end.lat, lon: end.lon };
  const rangeKm = inp.coverageMaxRangeKm;
  const ground = await elevation.prepareArea(center, rangeKm + radiusKm, {});
  const spacing = (radiusKm * 1000) / GRID_HALF;
  const offsets = [];
  for (let x = -GRID_HALF; x <= GRID_HALF; x++) {
    for (let y = -GRID_HALF; y <= GRID_HALF; y++) {
      if (Math.hypot(x, y) <= GRID_HALF + 0.001) offsets.push([x * spacing, y * spacing]);
    }
  }
  const all = [];
  for (const [east, north] of offsets) {
    const point = destination(destination(center, 90, east), 0, north);
    const result = computeCoverageSync(
      {
        center: point,
        groundAltM: ground(point.lat, point.lon),
        antennaHeightM: end.antennaHeightM,
        txPowerDbm: end.txPowerDbm,
        antennaGainDbi: end.antennaGainDbi,
        feederLossDb: feederLossOf(end, inp.frequencyMHz),
        rxAntennaHeightM: inp.coverageRxHeightM,
        rxGainDbi: inp.coverageRxGainDbi,
        frequencyMHz: inp.frequencyMHz,
        bandwidthKhz: inp.bandwidthKhz,
        spreadingFactor: inp.spreadingFactor,
        noiseFigureDb: inp.noiseFigureDb,
        kFactor: typeof inp.kFactor === "number" ? inp.kFactor : DEFAULT_K,
        surfaceRefractivity: typeof inp.surfaceRefractivity === "number" ? inp.surfaceRefractivity : DEFAULT_N0,
        extraLossDb: inp.extraLossDb,
        maxRangeKm: rangeKm,
        radials: RADIALS,
        rangeSteps: RINGS,
        stepM: (rangeKm * 1000) / STEPS,
      },
      ground
    );
    all.push({ ...point, distanceM: distanceM(center, point), bearing: bearingDeg(center, point), share: reachedShare(result) });
    onProgress(all.length / offsets.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  const here = all.reduce((a, b) => (b.distanceM < a.distanceM ? b : a)).share;
  return all
    .map((c) => ({ ...c, gain: c.share - here }))
    .sort((a, b) => b.share - a.share || a.distanceM - b.distanceM)
    .slice(0, 3);
}

export function savedResults() {
  try {
    return JSON.parse(localStorage.getItem(SAVED)) || [];
  } catch (e) {
    return [];
  }
}

export function storeResults(list) {
  localStorage.setItem(SAVED, JSON.stringify(list.slice(-20)));
}

/* Skrót bieżącego wyniku łącza do tabeli porównania. */
export function summarise(state, name) {
  const link = state.link;
  return {
    name,
    km: link.distanceM / 1000,
    loss: link.totalPathLossDb,
    ab: link.aToB.marginDb,
    ba: link.bToA.marginDb,
    los: link.lineOfSightClear,
  };
}

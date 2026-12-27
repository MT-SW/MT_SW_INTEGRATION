/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Wczytywanie plików GeoJSON, KML i KMZ na mapę. Wszystko dzieje się w przeglądarce.
 */

const num = (s) => Number(String(s).trim());

function coords(el) {
  const node = el.getElementsByTagName("coordinates")[0];
  return (node ? node.textContent : "")
    .trim()
    .split(/\s+/)
    .map((t) => t.split(",").slice(0, 2).map(num))
    .filter((p) => p.length === 2 && p.every(Number.isFinite));
}

export function kmlToGeoJson(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("kml");
  const features = [];
  for (const mark of doc.getElementsByTagName("Placemark")) {
    const child = (tag) => {
      const el = mark.getElementsByTagName(tag)[0];
      return el ? el.textContent.trim() : "";
    };
    const properties = { name: child("name"), description: child("description") };
    const add = (geometry) => features.push({ type: "Feature", properties, geometry });
    for (const el of mark.getElementsByTagName("Point")) {
      const c = coords(el);
      if (c.length) add({ type: "Point", coordinates: c[0] });
    }
    for (const el of mark.getElementsByTagName("LineString")) add({ type: "LineString", coordinates: coords(el) });
    for (const el of mark.getElementsByTagName("Polygon")) {
      const rings = [...el.getElementsByTagName("LinearRing")].map(coords).filter((r) => r.length > 2);
      if (rings.length) add({ type: "Polygon", coordinates: rings });
    }
  }
  return { type: "FeatureCollection", features };
}

/* Pierwszy plik .kml z archiwum KMZ (zwykły ZIP): katalog centralny + deflate z przeglądarki. */
async function kmlFromKmz(buffer) {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("kmz");
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLen));
    if (name.toLowerCase().endsWith(".kml")) {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = new Blob([new Uint8Array(buffer, start, size)]);
      if (method === 0) return data.text();
      return new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    }
    at += 46 + nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  throw new Error("kmz");
}

export async function fileToGeoJson(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".kmz")) return kmlToGeoJson(await kmlFromKmz(await file.arrayBuffer()));
  const text = await file.text();
  if (name.endsWith(".kml")) return kmlToGeoJson(text);
  const data = JSON.parse(text);
  if (!data || !/^(Feature|FeatureCollection|GeometryCollection|Point|LineString|Polygon|Multi)/.test(data.type)) {
    throw new Error("geojson");
  }
  return data;
}

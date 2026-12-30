import fs from 'node:fs';
import path from 'node:path';

export type CanonicalPoint = { id: string; kind: 'station' | 'poi'; key: string; name: string; index: number; coordinates: number[] };
export type CanonicalPoints = Record<string, CanonicalPoint>;

export const haversine = (a: number[], b: number[]) => {
  const r = 6371008.8, p1 = a[1] * Math.PI / 180, p2 = b[1] * Math.PI / 180;
  const dp = p2 - p1, dl = (b[0] - a[0]) * Math.PI / 180;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(Math.min(1, h)));
};

/** Derive each shared point from the original main-map station/POI and the nearest 100K GPX track point. */
export function buildCanonicalPoints(root: string, ids: string[], track: number[][]): CanonicalPoints {
  const read = (p: string) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
  const stations = read('content/stations.json');
  const pois = read('sources/curated/pois.geojson');
  const out: CanonicalPoints = {};
  for (const id of [...new Set(ids)]) {
    let kind: 'station' | 'poi', key: string, name: string, p: number[];
    if (id.startsWith('station:')) {
      kind = 'station'; key = id.slice(8);
      const s = stations.stations[key];
      if (!s) throw new Error('[canonical] unknown station ' + id);
      name = s.name; p = s.lonlat;
    } else if (id.startsWith('poi:')) {
      kind = 'poi'; key = id.slice(4);
      const f = pois.features.find((f: any) => f.geometry.type === 'Point' && f.properties.name === key);
      if (!f) throw new Error('[canonical] unknown POI ' + id);
      name = key; p = f.geometry.coordinates;
    } else throw new Error('[canonical] invalid reference ' + id);
    let index = -1, best = Infinity;
    track.forEach((q, i) => { const d = haversine(p, q); if (d < best) { best = d; index = i; } });
    if (index < 0) throw new Error('[canonical] empty 100K track');
    out[id] = { id, kind, key, name, index, coordinates: [...track[index]] };
  }
  return out;
}

export function readCanonicalPoints(root: string): CanonicalPoints {
  return JSON.parse(fs.readFileSync(path.join(root, 'content/canonical-points.json'), 'utf8'));
}

export const googleMapsUrl = (c: number[]) => 'https://www.google.com/maps/search/?api=1&query=' + c[1].toFixed(6) + ',' + c[0].toFixed(6);

/** Use the shared points in map-specific copies; leave unrelated maps and simulation data unchanged. */
export function applyCanonicalPoints(root: string, stations: any, pois: any, labels?: any): CanonicalPoints {
  const points = readCanonicalPoints(root);
  for (const p of Object.values(points)) {
    if (p.kind === 'station') stations.stations[p.key].lonlat = [...p.coordinates];
    else {
      const f = pois.features.find((f: any) => f.properties.name === p.key);
      if (!f) throw new Error('[canonical] missing POI ' + p.key);
      f.geometry.coordinates = [...p.coordinates];
      if (labels) for (const l of labels.features ?? labels) if (l.properties.title === p.key) l.properties.target = [...p.coordinates];
    }
  }
  return points;
}

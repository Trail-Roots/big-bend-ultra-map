// Volunteer sweep segments: sources/curated/segments.json (vertex references into sources/gpx) -> content/segments.geojson
import fs from 'node:fs';
import path from 'node:path';
import { buildCanonicalPoints, haversine as hav } from './lib/canonical-points';
import { addSegmentClosedTimes } from '../site/lib/sweep-closures';
const ROOT = path.resolve(import.meta.dir, '..');
const rd = (p: string) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const tracks: Record<string, number[][]> = {};
for (const k of ['100K', '55K', '35K', '20K', '10K']) {
  const t = fs.readFileSync(path.join(ROOT, 'sources/gpx', k + '.gpx'), 'utf8');
  tracks[k] = [...t.matchAll(/<trkpt[^>]*lat="([-\d.]+)"[^>]*lon="([-\d.]+)"/g)].map((m) => [+m[2], +m[1]]);
}
const len = (c: number[][]) => c.slice(1).reduce((s, q, i) => s + hav(c[i], q), 0) / 1609.344;
const def = rd('sources/curated/segments.json');
const isRef = (v: any) => v && !Array.isArray(v) && typeof v.canonical === 'string';
const ids: string[] = [
  ...def.segments.flatMap((s: any) => s.vertices.filter(isRef).map((v: any) => v.canonical)),
  ...def.breaks.filter((b: any) => b.canonical).map((b: any) => b.canonical),
  ...def.pois.map((p: any) => p.canonical)
];
const canonical = buildCanonicalPoints(ROOT, ids, tracks['100K']);
fs.writeFileSync(path.join(ROOT, 'content/canonical-points.json'), JSON.stringify(canonical, null, 2) + '\n');
const point = (id: string) => { const p = canonical[id]; if (!p) throw new Error('[segments] unknown canonical point ' + id); return p; };
const resolve = (v: any): number[] => {
  if (isRef(v)) return [...point(v.canonical).coordinates];
  if (typeof v[0] === 'string') { const q = tracks[v[0]]?.[v[1]]; if (!q) throw new Error('[segments] bad GPX reference ' + JSON.stringify(v)); return q; }
  return v;
};


const cutoffMinutes = (() => {
  const set = new Set<number>();
  const parse = (t: string) => { const m = String(t).match(/^(\d{1,2}):(\d{2}) (AM|PM)$/); if (!m) return null; return ((+m[1]) % 12 + (m[3] === 'PM' ? 12 : 0)) * 60 + +m[2]; };
  for (const visits of Object.values(rd('content/cutoffs.json')) as any[]) {
    if (!Array.isArray(visits)) continue;
    for (const q of visits) { const t = parse(q.cutoff); if (t !== null) set.add(t); }
  }
  return set;
})();
const exactCutoff = (sweep: string) => {
  const m = sweep.match(/^(\d{1,2}):(\d{2}) (AM|PM)$/);
  if (!m) return sweep;
  let t = ((+m[1]) % 12 + (m[3] === 'PM' ? 12 : 0)) * 60 + +m[2];
  if (cutoffMinutes.has(t) || !cutoffMinutes.has(t - 1)) return sweep;
  t -= 1;
  const h24 = Math.floor(t / 60) % 24, mi = t % 60;
  return `${h24 % 12 || 12}:${String(mi).padStart(2, '0')} ${h24 < 12 ? 'AM' : 'PM'}`;
};

// Per-segment sweep-release overrides, keyed by segment name. Cutoffs themselves stay unchanged.
const sweepReleaseOverrides: Record<string, { cutoff: { course: string; station: string; visit: number }; openingStation: string }> = def.sweepReleaseOverrides ?? {};
for (const name of Object.keys(sweepReleaseOverrides)) {
  if (!def.segments.some((s: any) => s.name === name)) throw new Error('[segments] sweep-release override for unknown segment ' + name);
}
const cutoffFor = (ref: any, code: string): string => {
  const visit = ref && (rd('content/cutoffs.json')[ref.course] ?? []).filter((q: any) => q.station === ref.station)[ref.visit - 1];
  if (!visit || !/^\d{1,2}:\d{2} (AM|PM)$/.test(visit.cutoff)) throw new Error('[segments] unresolved sweep cutoff for ' + code);
  return visit.cutoff;
};

const features = def.segments.map((s: any) => {
  const coordinates = s.vertices.map(resolve);
  const runs = s.runs.map((r: any) => ({ cls: r.cls, miles: +len(coordinates.slice(r.from, r.to + 1)).toFixed(3), coordinates: coordinates.slice(r.from, r.to + 1) }));
  const { vertices, runs: _r, ...props } = s;
  if (isRef(vertices[0])) props.fromPoint = vertices[0].canonical;
  if (isRef(vertices.at(-1))) props.toPoint = vertices.at(-1).canonical;
  if (s.miles === null) props.miles = +len(coordinates).toFixed(2);
  // A sweep may reference a station cutoff, resolved from the current course cutoff data.
  if (s.sweep && typeof s.sweep === 'object') {
    props.sweep = cutoffFor(s.sweep.cutoff, s.code);
  }
  // Sweep eligibility is the cutoff itself. Older stored times are that cutoff plus one minute;
  // if a stored time is exactly one minute after a published cutoff, use the cutoff.
  if (typeof props.sweep === 'string') props.sweep = exactCutoff(props.sweep);
  const override = sweepReleaseOverrides[s.name];
  if (override) {
    props.sweep = cutoffFor(override.cutoff, s.code);
    props.openingStation = override.openingStation;
  }
  return { type: 'Feature', properties: { ...props, runs }, geometry: { type: 'LineString', coordinates } };
});
addSegmentClosedTimes(ROOT, features, sweepReleaseOverrides);
const breaks = def.breaks.map((b: any) => ({ ...b, coordinates: b.canonical ? [...point(b.canonical).coordinates] : resolve([b.course, b.index]) }));
const pois = def.pois.map((p: any) => ({ name: point(p.canonical).name, canonical: p.canonical, coordinates: [...point(p.canonical).coordinates] }));
const total = +(Math.round(features.reduce((sum: number, f: any) => sum + f.properties.miles, 0) * 100) / 100).toFixed(2);
const out = { type: 'FeatureCollection', properties: { total_unique_miles: total, segment_count: features.length, pois, breaks }, features };
fs.writeFileSync(path.join(ROOT, 'content/segments.geojson'), JSON.stringify(out));
console.log('segments', features.length, 'total', total, 'mi');

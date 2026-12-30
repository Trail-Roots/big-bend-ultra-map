// Volunteer sweep segments: sources/curated/segments.json (vertex references into sources/gpx) -> content/segments.geojson
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dir, '..');
const rd = (p: string) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const tracks: Record<string, number[][]> = {};
for (const k of ['100K', '55K', '35K', '20K', '10K']) {
  const t = fs.readFileSync(path.join(ROOT, 'sources/gpx', k + '.gpx'), 'utf8');
  tracks[k] = [...t.matchAll(/<trkpt[^>]*lat="([-\d.]+)"[^>]*lon="([-\d.]+)"/g)].map((m) => [+m[2], +m[1]]);
}
const hav = (a: number[], b: number[]) => { const r = 6371008.8, p1 = a[1] * Math.PI / 180, p2 = b[1] * Math.PI / 180, dp = p2 - p1, dl = (b[0] - a[0]) * Math.PI / 180; const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2; return 2 * r * Math.asin(Math.sqrt(h)); };
const len = (c: number[][]) => c.slice(1).reduce((s, q, i) => s + hav(c[i], q), 0) / 1609.344;
const def = rd('sources/curated/segments.json');
const resolve = (v: any): number[] => {
  if (typeof v[0] === 'string') { const q = tracks[v[0]]?.[v[1]]; if (!q) throw new Error('[segments] bad GPX reference ' + JSON.stringify(v)); return q; }
  return v;
};
const features = def.segments.map((s: any) => {
  const coordinates = s.vertices.map(resolve);
  const runs = s.runs.map((r: any) => ({ cls: r.cls, miles: +len(coordinates.slice(r.from, r.to + 1)).toFixed(3), coordinates: coordinates.slice(r.from, r.to + 1) }));
  const { vertices, runs: _r, ...props } = s;
  // A sweep may reference a station cutoff, resolved from the current course cutoff data.
  if (s.sweep && typeof s.sweep === 'object') {
    const ref = s.sweep.cutoff;
    const visit = ref && (rd('content/cutoffs.json')[ref.course] ?? []).filter((q: any) => q.station === ref.station)[ref.visit - 1];
    if (!visit || !/^\d{1,2}:\d{2} (AM|PM)$/.test(visit.cutoff)) throw new Error('[segments] unresolved sweep cutoff for ' + s.code);
    props.sweep = visit.cutoff;
  }
  return { type: 'Feature', properties: { ...props, runs }, geometry: { type: 'LineString', coordinates } };
});
const breaks = def.breaks.map((b: any) => ({ ...b, coordinates: resolve([b.course, b.index]) }));
const out = { type: 'FeatureCollection', properties: { total_unique_miles: def.total_unique_miles, segment_count: features.length, pois: def.pois, breaks }, features };
fs.writeFileSync(path.join(ROOT, 'content/segments.geojson'), JSON.stringify(out));
console.log('segments', features.length, 'total', def.total_unique_miles, 'mi');

// Course traversals and cutoff-derived closure times for volunteer sweep segments.
import fs from 'node:fs';
import path from 'node:path';
import { viewProjection, SHEET } from './util';
import { orderedTraversal } from './ordered-traversal';

export type P = [number, number];
export type SegLine = { a: P; b: P; code: string };
const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const distance = (p: P, a: P, b: P) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
function nearest(lines: SegLine[]) {
  const size = 24, grid = new Map<string, SegLine[]>();
  for (const l of lines) {
    for (let x = Math.floor(Math.min(l.a[0], l.b[0]) / size); x <= Math.floor(Math.max(l.a[0], l.b[0]) / size); x++)
      for (let y = Math.floor(Math.min(l.a[1], l.b[1]) / size); y <= Math.floor(Math.max(l.a[1], l.b[1]) / size); y++) {
        const k = x + ',' + y; let arr = grid.get(k); if (!arr) grid.set(k, arr = []); arr.push(l);
      }
  }
  return (p: P, tolerance: number): SegLine | null => {
    const gx = Math.floor(p[0] / size), gy = Math.floor(p[1] / size), n = Math.ceil(tolerance / size);
    let best: SegLine | null = null, bd = tolerance;
    const seen = new Set<SegLine>();
    for (let x = gx - n; x <= gx + n; x++) for (let y = gy - n; y <= gy + n; y++)
      for (const l of grid.get(x + ',' + y) ?? []) {
        if (seen.has(l)) continue; seen.add(l);
        const d = distance(p, l.a, l.b);
        if (d <= bd) { bd = d; best = l; }
      }
    return best;
  };

}

export function sweepCourseTraversals(c: any, V: any, fc: any) {
  const courses: Record<string, Record<string, number[][]>> = {};
  const returnCourses: Record<string, Record<string, number[][]>> = {};

  // Map each course used by the runner simulation to the sweep segments it traverses.
  // Multiple passes (out-and-back) remain separate intervals.
  for (const k of c.courses.order as string[]) {
    const f = c.courseGeo[k].features[0], mi: number[] = f.properties.mi;
    const pts: P[] = f.geometry.coordinates.map(V.p);
    const own: Record<string, number[][]> = courses[k] = {};
    // Sample between vertices as well so long interpolation intervals are represented.
    let active = '', start = 0, last = 0;
    const lines: SegLine[] = [];
    for (const sf of fc.features) {
      const ss: P[] = sf.geometry.coordinates.map(V.p);
      for (let i = 1; i < ss.length; i++) lines.push({ a: ss[i - 1], b: ss[i], code: sf.properties.code });
    }
    const find = nearest(lines);
    const samples: { m: number; code: string }[] = [];
    for (let i = 1; i < pts.length; i++) {
      const len = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const n = Math.max(1, Math.ceil(len / 6));
      for (let j = 0; j < n; j++) {
        const t = (j + .5) / n;
        samples.push({ m: mi[i - 1] + (mi[i] - mi[i - 1]) * j / n, code: find(lerp(pts[i - 1], pts[i], t), 16)?.code ?? '' });
      }
    }
    samples.push({ m: mi[mi.length - 1], code: '' });
    for (const s of samples) {
      if (s.code !== active) {
        if (active) (own[active] ??= []).push([+start.toFixed(3), +s.m.toFixed(3)]);
        active = s.code; start = s.m;
      }
      last = s.m;
    }
    void last;
    // Remove tiny junction crossings and join small gaps caused by differing GPS traces.
    for (const code of Object.keys(own)) {
      const joined: number[][] = [];
      for (const r of own[code]) {
        const prev = joined[joined.length - 1];
        if (prev && r[0] - prev[1] <= .12) prev[1] = r[1];
        else joined.push([...r]);
      }
      own[code] = joined.filter(r => r[1] - r[0] >= .1);
      if (!own[code].length) delete own[code];
    }
    for (const sf of fc.features) {
      if (sf.properties.traversal !== 'forward-from-start') continue;
      // Closures must also wait for runners returning along the same physical segment.
      (returnCourses[k] ??= {})[sf.properties.code] = [...(own[sf.properties.code] ?? [])];
      const matched = orderedTraversal(f.geometry.coordinates, mi, sf.geometry.coordinates);
      if (matched.length) own[sf.properties.code] = matched;
      else delete own[sf.properties.code];
    }
  }
  return { courses, returnCourses };
}

/** Closed = the latest, across all courses and passes, of the next cutoff after traversing the segment.
 *  An explicit sweep-release override closes the segment at its release time. */
export function addSegmentClosedTimes(root: string, features: any[], overrides: Record<string, any>) {
  const rd = (p: string) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
  const layout = rd('content/layout.json'), courses = rd('content/courses.json'), cutoffs = rd('content/cutoffs.json');
  const fig = layout.views.main.fig;
  const V = viewProjection(layout.views.main, fig[2] * SHEET.w, fig[3] * SHEET.h);
  const courseGeo = Object.fromEntries((courses.order as string[]).map(k => [k, rd('content/courses/' + k + '.geojson')]));
  const traversal = sweepCourseTraversals({ courses, courseGeo }, V, { features });
  const clock = (t: string): number | null => {
    const m = String(t).match(/^(\d{1,2}):(\d{2}) (AM|PM)$/);
    if (!m) return null;
    const n = ((+m[1]) % 12 + (m[3] === 'PM' ? 12 : 0)) * 60 + +m[2];
    return n < 5 * 60 ? n + 1440 : n;
  };
  for (const f of features) {
    const p = f.properties;
    if (overrides[p.name]) { p.closed = p.sweep; continue; }
    let latest: { time: number; text: string } | null = null;
    for (const k of courses.order as string[]) {
      const passes = [
        ...(traversal.courses[k]?.[p.code] ?? []),
        ...(traversal.returnCourses[k]?.[p.code] ?? [])
      ];
      for (const [from, to] of passes) {
        // Use the interior of the pass: matching can extend slightly past a station at either endpoint.
        const middle = (from + to) / 2;
        const next = (cutoffs[k] as any[]).find((q, i) => i > 0 && q.mile >= middle && clock(q.cutoff) !== null);
        if (!next) throw new Error('[segments] no following cutoff for ' + p.code + ' on ' + k);
        const time = clock(next.cutoff)!;
        if (!latest || time > latest.time) latest = { time, text: next.cutoff };
      }
    }
    if (!latest) throw new Error('[segments] no course traversal for ' + p.code);
    p.closed = latest.text;
  }
}

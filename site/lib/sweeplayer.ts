
import fs from 'node:fs';
import path from 'node:path';
import { esc, f1, poiDot } from './util';
import { cutMin } from './timeline';
import { segmentLabel } from './labels';

type P = [number, number];
type SegLine = { a: P; b: P; code: string };
const readSegments = (): any => {
  const file = path.join(import.meta.dir, '..', '..', 'content', 'segments.geojson');
  if (!fs.existsSync(file)) throw new Error('[sweep] content/segments.geojson missing: run bun scripts/segments.ts');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
};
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

/** Preferred offsets retain the approved side of each segment; collision placement uses the shared label template. */
const BADGE_POS: Record<string, { t: number; dx: number; dy: number }> = {
  '1A': { t: .48, dx: 1, dy: -1 }, '3A': { t: .62, dx: 1, dy: -1 },
  '2B': { t: .5, dx: -1, dy: 1 }, '4A': { t: .32, dx: 1, dy: -1 },
  '4B': { t: .5, dx: 1, dy: -1 }, '4C': { t: .5, dx: -1, dy: 0 },
  '5A': { t: .52, dx: 1, dy: 1 }, '5B': { t: .45, dx: 1, dy: -1 },
  '5C': { t: .52, dx: 1, dy: -1 }, '5D': { t: .78, dx: 1, dy: 0 },
  '5F': { t: .5, dx: -1, dy: 0 }, '5E': { t: .45, dx: 1, dy: -1 },
  '4D': { t: .66, dx: -1, dy: 1 }, '2A': { t: .62, dx: -1, dy: -1 },
  '2C': { t: .42, dx: 1, dy: 1 },
};
function pointAtFrac(pts: P[], frac: number): P {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const target = cum[cum.length - 1] * frac;
  for (let i = 1; i < cum.length; i++) if (cum[i] >= target)
    return lerp(pts[i - 1], pts[i], (target - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]));
  return pts[pts.length - 1];
}

/** Split the already-rendered main-map route into the sweep segments without changing its geometry or path patterns. */
function flowRoutes(c: any, V: any, fc: any, access: string) {
  const lines: SegLine[] = [];
  for (const f of fc.features) {
    const pts: P[] = f.geometry.coordinates.map(V.p);
    for (let i = 1; i < pts.length; i++) lines.push({ a: pts[i - 1], b: pts[i], code: f.properties.code });
  }
  const find = nearest(lines);
  const byCode = new Map<string, any>(fc.features.map((f: any) => [f.properties.code, f.properties]));
  let result = '';
  for (const m of access.matchAll(/<path\b([^>]*?)\/?>/g)) {
    const tag = m[0], attrs = m[1];
    const dm = tag.match(/\sd="([^"]*)"/);
    if (!dm) { result += tag; continue; }
    const groups = new Map<string, string>();
    const append = (code: string, s: string) => groups.set(code, (groups.get(code) ?? '') + s);
    for (const sub of dm[1].match(/M[^M]+/g) ?? []) {
      const nums = (sub.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
      const pts: P[] = [];
      for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
      let current: string | null = null;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const n = Math.max(1, Math.ceil(len / 8));
        for (let j = 0; j < n; j++) {
          const p = lerp(a, b, j / n), q = lerp(a, b, (j + 1) / n);
          const code = find(lerp(p, q, .5), 14)?.code ?? '';
          const pc = f1(p[0]) + ',' + f1(p[1]), qc = f1(q[0]) + ',' + f1(q[1]);
          if (code !== current) { append(code, 'M' + pc + 'L' + qc); current = code; }
          else append(code, 'L' + qc);
        }
      }
    }
    // Unmatched portions retain the original appearance.
    for (const [code, d] of groups) {
      let el = tag.replace(dm[0], () => ' d="' + d + '"');
      if (!code) { result += el; continue; }
      const p = byCode.get(code), at = cutMin(p.sweep);
      if (at === null) throw new Error('[sweep] invalid sweep time for ' + code);
      el = el.replace(/\sstroke="[^"]*"/, () => ' stroke="' + p.color + '"');
      el = el.replace('<path ', () => '<path style="--sweep-thin:' + (+((Number(tag.match(/\sstroke-width="([^"]*)"/)?.[1]) || 3) * .4).toFixed(2)) + 'px" ');
      result += '<g class="sweeproute" data-sweep-seg="' + esc(code) + '" data-sweep-at="' + at + '">' + el + '</g>';
    }
  }
  return result;
}

export function sweepLayer(c: any, V: any, access: string): string {
  const fc = readSegments();
  const P = (q: number[]) => V.p(q) as P;
  let badges = '', dots = '', mask = '';
  const courses: Record<string, Record<string, number[][]>> = {};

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
  }

  // A segment opens with the last aid station before its first pass, following the primary course
  // (courses.order); segments used only by shorter races follow the first of those courses.
  const firstStart = Math.min(...(c.courses.order as string[]).map(k => cutMin(c.courses.courses[k].start) ?? Infinity));
  const openingFor = (code: string) => {
    for (const k of c.courses.order as string[]) {
      const first = courses[k]?.[code]?.[0]; if (!first) continue;
      const mid = (first[0] + first[1]) / 2;
      const stations = (c.cutoffs[k] ?? []).filter((q: any) => q.mile <= mid);
      const station = stations[stations.length - 1]?.station;
      if (!station) break;
      const data = c.stations.stations[station];
      if (station === 'S/F') return { station, at: Number.isFinite(firstStart) ? firstStart : null };
      const hours = String(data?.hours ?? '');
      const m = hours.match(/^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])(?:m)?\s*[-–—]/i);
      const at = m ? (Number(m[1]) % 12 + (m[3].toLowerCase() === 'p' ? 12 : 0)) * 60 + Number(m[2] ?? 0) : null;
      if (at === null) console.warn('[sweep] no opening time for station ' + station + ' (segment ' + code + ')');
      return { station, at };
    }
    console.warn('[sweep] no opening station for segment ' + code);
    return { station: '', at: null };
  };

  for (const f of fc.features) {
    const p = f.properties, at = cutMin(p.sweep);
    if (at === null) throw new Error('[sweep] invalid sweep time for ' + p.code);
    const cfg = BADGE_POS[p.code], pts = (f.geometry.coordinates as number[][]).map(P);
    const anchor = pointAtFrac(pts, cfg.t);
    const alternatives = [.15, .3, .45, .6, .75, .88].map(t => pointAtFrac(pts, t)).map(q => f1(q[0]) + ',' + f1(q[1])).join(' ');
    badges += segmentLabel(p, anchor, [cfg.dx, cfg.dy], at, openingFor(p.code)).replace('<g class="poilabel swbadge"', () => '<g data-anchors="' + alternatives + '" class="poilabel swbadge"');
    mask += '<path d="M' + pts.map(q => f1(q[0]) + ',' + f1(q[1])).join('L') + '" fill="none" stroke="#000" stroke-width="36" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  for (const b of fc.properties.breaks as { coordinates: number[] }[]) {
    const [x, y] = P(b.coordinates);
    const same = (q: number[]) => Math.abs(q[0] - b.coordinates[0]) < 1e-7 && Math.abs(q[1] - b.coordinates[1]) < 1e-7;
    const codes = (fc.features as any[]).filter(ft => {
      const cs = ft.geometry.coordinates as number[][];
      return same(cs[0]) || same(cs[cs.length - 1]);
    }).map(ft => ft.properties.code as string);
    const times = codes.map(code => cutMin(fc.features.find((f: any) => f.properties.code === code).properties.sweep)!);
    dots += '<g class="sweepbreak" data-ax="' + f1(x) + '" data-ay="' + f1(y) + '"' +
      (codes.length ? ' data-sweep-at="' + Math.max(...times) + '" data-sweep-breaks="' + esc(codes.join(',')) + '"' : '') + '>' +
      poiDot(x, y, .38) + '</g>';
  }
  // Masked road artwork is transparent beneath the replacement route, including between dashes.
  const far = 100000;
  const defs = '<defs><mask id="sweep-route-mask" maskUnits="userSpaceOnUse" x="' + -far + '" y="' + -far + '" width="' + 2 * far + '" height="' + 2 * far + '">' +
    '<rect x="' + -far + '" y="' + -far + '" width="' + 2 * far + '" height="' + 2 * far + '" fill="#fff"/>' + mask + '</mask></defs>';
  return defs + '<g class="sweeproutes" style="display:none">' + flowRoutes(c, V, fc, access) + '</g>' +
    '<metadata id="sweep-course-data">' + esc(JSON.stringify(courses)) + '</metadata>' +
    '<g class="sweeplayer" aria-label="Volunteer sweep segments" style="display:none;pointer-events:none">' + dots + badges + '</g>';
}

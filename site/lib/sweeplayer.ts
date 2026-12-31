
import fs from 'node:fs';
import path from 'node:path';
import { googleMapsUrl } from '../../scripts/lib/canonical-points';
import { viewProjection, esc, f1 } from './util';
import { cutMin } from './timeline';
import { orderedTraversal } from './ordered-traversal';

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

const BADGE_POS: Record<string, { t: number; dx: number; dy: number; leader?: boolean }> = {
  '1A': { t: 0.48, dx: 18,  dy: -6,  leader: true },
  '3A': { t: 0.62, dx: 36.5,  dy: -30.6,  leader: true },
  '2A': { t: 0.50, dx: -28, dy: -5,  leader: true },
  '7A': { t: 0.233418, dx: 34.7,  dy: -20.3,  leader: true },
  '4A': { t: 0.50, dx: 0,   dy: -23, leader: true },
  '4B': { t: 0.50, dx: -25, dy: 0,   leader: true },
  '6A': { t: 0.52, dx: 46.4,  dy: 37.3,  leader: true },
  '6B': { t: 0.45, dx: 27,  dy: 8,   leader: true },
  '5A': { t: 0.52, dx: 19,  dy: -5,  leader: true },
  '5B': { t: 0.78, dx: -23, dy: 0,   leader: true },
  '5D': { t: 0.50, dx: -20, dy: 0,   leader: true },
  '5C': { t: 0.45, dx: -23, dy: 0,   leader: true },
  '4C': { t: 0.58098, dx: -21, dy: 4,   leader: true },
  '3B': { t: 0.62, dx: -22, dy: -3,  leader: true },
  '2B': { t: 0.42, dx: 6,   dy: 23,  leader: true },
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
      result += '<g class="sweeproute" data-sweep-seg="' + esc(code) + '" data-sweep-at="' + at + '">' + el + '</g>';
    }
  }
  return result;
}

export function sweepLayer(c: any, V: any, access: string): string {
  const fc = readSegments();
  const P = (q: number[]) => V.p(q) as P;
  // badge offsets were tuned on the sweep page map; scale them to the main map's scale.
  // Recompute the sweep page view exactly as site/lib/sweeppage.ts does.
  const MAP_W = 342, MAP_H = 570;
  const lay = c.layout.views.main;
  const [x0, x1] = lay.x, [y0, y1] = lay.y;
  const dx = x1 - x0, dy = y1 - y0, aspect = MAP_W / MAP_H;
  let vx0 = x0, vx1 = x1;
  if (dx / dy < aspect) { const pad = (dy * aspect - dx) / 2; vx0 -= pad; vx1 += pad; }
  const Vs = viewProjection({ x: [vx0, vx1], y: [y0, y1] }, MAP_W, MAP_H);
  const k = V.ppm / Vs.ppm; // main-map units per sweep-page unit
  let leaders = '', badges = '', dots = '', mask = '';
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

  // All segments in a tier open together, when the station preceding that tier's target
  // on the actual 100K course opens. Tier 1 opens at the first race start.
  const course: any[] = [...(c.cutoffs['100K'] ?? [])].sort((a: any, b: any) => a.mile - b.mile);
  const firstStart = Math.min(...(c.courses.order as string[]).map(k => cutMin(c.courses.courses[k].start) ?? Infinity));
  const tierOpenings = new Map<number, { station: string; at: number | null }>();
  const tiers = new Set<number>((fc.features as any[]).map(f => Number(f.properties.code.match(/^(\d+)[A-Z]+$/)?.[1])).filter(Number.isInteger));
  for (const tier of tiers) {
    // Tier 6 opens when Righthand Shutup opens. Tier 5 opens when Paso al Solitario opens.
    // Tier 7 (Old Government Rd) keeps opening with Whit Roy, as tier 4 does.
    const target = course.findIndex(q => String(q.station) === String(tier === 6 ? 5 : tier === 7 ? 4 : tier));
    let station = '';
    if (tier === 1) station = course[0] ? String(course[0].station) : '';
    else if (tier === 2) {
      // Contrabando is visited on the 100K return. Tier 2 still opens with Waterhole (tier 1's target).
      const waterhole = course.find(q => String(q.station) === '1');
      station = waterhole ? String(waterhole.station) : '';
    } else if (tier === 5) {
      station = target >= 0 ? String(course[target].station) : '';
    } else {
      for (let i = target - 1; i >= 0; i--) {
        if (String(course[i].station) !== String(tier)) { station = String(course[i].station); break; }
      }
    }
    let at: number | null = null;
    if (station === 'S/F') at = Number.isFinite(firstStart) ? firstStart : null;
    else {
      const hours = String(c.stations.stations[station]?.hours ?? '');
      const m = hours.match(/^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])(?:m)?\s*[-–—]/i);
      at = m ? (Number(m[1]) % 12 + (m[3].toLowerCase() === 'p' ? 12 : 0)) * 60 + Number(m[2] ?? 0) : null;
    }
    if (at === null) console.warn('[sweep] no opening time for station ' + station + ' (tier ' + tier + ')');
    tierOpenings.set(tier, { station, at });
  }
  const openingFor = (code: string) => {
    const m = code.match(/^(\d+)[A-Z]+$/);
    const opening = m ? tierOpenings.get(Number(m[1])) : undefined;
    if (opening) return opening;
    console.warn('[sweep] no opening station for segment ' + code);
    return { station: '', at: null };
  };

  for (const f of fc.features) {
    const p = f.properties, at = cutMin(p.sweep);
    if (at === null) throw new Error('[sweep] invalid sweep time for ' + p.code);
    const cfg = BADGE_POS[p.code], starts = [0, leaders.length];
    const attrs = ' data-sweep-seg="' + esc(p.code) + '" data-sweep-at="' + at + '"';
    const pts = (f.geometry.coordinates as number[][]).map(P);
    const [ax, ay] = pointAtFrac(pts, cfg.t);
    const bx = ax + cfg.dx * k, by = ay + cfg.dy * k;
    const bw = 20 * k, bh = 12.5 * k;
    const br = Math.sqrt(2000 * 0.33) / 2;
    const cx = bx + bw / 2, cy = by - bh / 2;
    const closed = '<g class="sweep-closed" data-badge="closed"><circle cx="' + f1(cx) + '" cy="' + f1(cy) + '" r="' + f1(br) + '" fill="#b3261e" stroke="#fff" stroke-width="1.54"/>' +
      '<path d="M' + f1(cx - 5) + ',' + f1(cy - 5) + 'L' + f1(cx + 5) + ',' + f1(cy + 5) + 'M' + f1(cx + 5) + ',' + f1(cy - 5) + 'L' + f1(cx - 5) + ',' + f1(cy + 5) + '" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/></g>';
    const waiting = '<g class="sweep-waiting" data-badge="not-open"><circle cx="' + f1(cx) + '" cy="' + f1(cy) + '" r="' + f1(br) + '" fill="#fff" stroke="#334155" stroke-width="2"/>' +
      '<path d="M' + f1(cx) + ',' + f1(cy - 7) + 'V' + f1(cy) + 'L' + f1(cx + 5.5) + ',' + f1(cy + 3.5) + '" fill="none" stroke="#334155" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g>';
    const opening = openingFor(p.code);
    if (cfg.leader) {
      const len = Math.hypot(ax - bx, ay - by) || 1;
      const ux = (ax - bx) / len, uy = (ay - by) / len;
      const edge = Math.min(Math.abs(ux) > 1e-6 ? (bw / 2) / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-6 ? (bh / 2) / Math.abs(uy) : Infinity) + 0.8 * k;
      if (len > edge) leaders += '<line x1="' + f1(ax) + '" y1="' + f1(ay) + '" x2="' + f1(bx + ux * edge) + '" y2="' + f1(by + uy * edge) + '" stroke="#666666" stroke-width="' + f1(0.65 * k) + '" stroke-linecap="round"/>';
    }
    badges += '<g class="swbadge" data-state="open" data-ax="' + f1(ax) + '" data-ay="' + f1(ay) + '" data-seg="' + esc(p.code) + '"' + attrs + (opening.at !== null ? ' data-open-at="' + opening.at + '" data-open-station="' + esc(opening.station) + '"' : '') + '><rect x="' + f1(bx - bw / 2) + '" y="' + f1(by - bh / 2) + '" width="' + f1(bw) + '" height="' + f1(bh) + '" rx="' + f1(6.25 * k) + '" fill="' + p.color + '" stroke="#ffffff" stroke-width="' + f1(1.3 * k) + '"/>' +
      '<text x="' + f1(bx) + '" y="' + f1(by + 0.4 * k) + '" text-anchor="middle" dominant-baseline="central" font-size="' + f1(7.3 * k) + '" font-weight="700" fill="' + (p.labelInk || '#ffffff') + '">' + esc(p.code) + '</text>' + closed + waiting + '<title>' + esc(p.code + ' ' + p.name + ' · sweep ' + p.sweep) + '</title></g>';
    mask += '<path d="M' + pts.map(q => f1(q[0]) + ',' + f1(q[1])).join('L') + '" fill="none" stroke="#000" stroke-width="36" stroke-linecap="round" stroke-linejoin="round"/>';
    if (leaders.length > starts[1]) leaders = leaders.slice(0, starts[1]) + '<g class="sweep-leader" data-ax="' + f1(ax) + '" data-ay="' + f1(ay) + '"' + attrs + '>' + leaders.slice(starts[1]) + '</g>';
  }
  const stationMarkers = (c.stations.order as string[]).map(sk => {
    const s = c.stations.stations[sk], [sx, sy] = P(s.lonlat);
    const radius = sk === 'S/F' ? Math.sqrt(2900 * 1.8) / 2 : s.spectator ? Math.sqrt(2000 * 1.8) / 2 : Math.sqrt(2000) / 2;
    return { sx, sy, radius };
  });
  for (const b of fc.properties.breaks as { name: string; canonical?: string; coordinates: number[] }[]) {
    if (b.canonical) continue; // The existing station or POI marker represents this point.
    const [x, y] = P(b.coordinates);
    const same = (q: number[]) => Math.abs(q[0] - b.coordinates[0]) < 1e-7 && Math.abs(q[1] - b.coordinates[1]) < 1e-7;
    if (stationMarkers.some(s => Math.hypot(s.sx - x, s.sy - y) <= s.radius)) continue;
    if ((c.pois.features as any[]).some(f => f.geometry.type === 'Point' && same(f.geometry.coordinates))) continue;
    // A shared boundary dot fades only after every segment meeting there has been swept.
    const times = (fc.features as any[]).filter(ft => {
      const cs = ft.geometry.coordinates as number[][];
      return same(cs[0]) || same(cs[cs.length - 1]);
    }).map(ft => cutMin(ft.properties.sweep)!);
    const attrs = times.length ? ' data-sweep-at="' + Math.max(...times) + '"' : '';
    const url = esc(googleMapsUrl(b.coordinates));
    dots += '<g class="sweepbreak" data-ax="' + f1(x) + '" data-ay="' + f1(y) + '"><a class="sweep-junction" data-tip="' + esc(b.name) + '" href="' + url + '" target="_blank" rel="noopener" aria-label="' + esc(b.name + ' on Google Maps') + '"><title>' + esc(b.name) + '</title><circle ' + attrs + ' cx="' + f1(x) + '" cy="' + f1(y) + '" r="' + f1(2.6 * k) + '" fill="#222" stroke="#fff" stroke-width="' + f1(0.8 * k) + '"/></a></g>';
  }

  // Masked road artwork is transparent beneath the replacement route, including between dashes.
  const far = 100000;
  const defs = '<defs><mask id="sweep-route-mask" maskUnits="userSpaceOnUse" x="' + -far + '" y="' + -far + '" width="' + 2 * far + '" height="' + 2 * far + '">' +
    '<rect x="' + -far + '" y="' + -far + '" width="' + 2 * far + '" height="' + 2 * far + '" fill="#fff"/>' + mask + '</mask></defs>';
  const flow = flowRoutes(c, V, fc, access);
  // Runner view: the course keeps its own trail-type artwork. To fade closed (or not yet open) segments there without
  // splitting dashed paths, which would restart their dash patterns, each segment gets a copy of the whole access layer
  // masked to that segment, drawn over the original, which is masked to hide the same stretches while they are faded.
  const segPaths = new Map<string, string[]>();
  for (const m of flow.matchAll(/<g class="sweeproute" data-sweep-seg="([^"]+)"[^>]*>([\s\S]*?)<\/g>/g)) {
    const ds = [...m[2].matchAll(/\sd="([^"]*)"/g)].map(d => d[1]);
    segPaths.set(m[1], [...(segPaths.get(m[1]) ?? []), ...ds]);
  }
  const cover = 24; // wider than any route artwork (4x4 tread spans about 7)
  const strokePaths = (code: string, color: string) => (segPaths.get(code) ?? []).map(d => '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="' + cover + '" stroke-linecap="butt" stroke-linejoin="round"/>').join('');
  const maskBox = 'maskUnits="userSpaceOnUse" x="' + -far + '" y="' + -far + '" width="' + 2 * far + '" height="' + 2 * far + '"';
  let runnerDefs = '<mask id="runner-course-mask" ' + maskBox + '><rect x="' + -far + '" y="' + -far + '" width="' + 2 * far + '" height="' + 2 * far + '" fill="#fff"/>';
  let runnerFades = '';
  for (const f of fc.features as any[]) {
    const code = String(f.properties.code), id = esc(code);
    if (!segPaths.get(code)?.length) continue;
    runnerDefs += '<g class="runner-cut" data-sweep-seg="' + id + '" style="display:none">' + strokePaths(code, '#000') + '</g>';
    runnerDefs += '<mask id="runner-seg-' + id + '" ' + maskBox + '><rect x="' + -far + '" y="' + -far + '" width="' + 2 * far + '" height="' + 2 * far + '" fill="#000"/>' + strokePaths(code, '#fff') + '</mask>';
    runnerFades += '<g class="runner-fade" data-sweep-seg="' + id + '" mask="url(#runner-seg-' + id + ')" style="display:none" aria-hidden="true">' + access + '</g>';
  }
  runnerDefs += '</mask>';
  const runner = '<!--runner-fades--><defs>' + runnerDefs + '</defs><g class="runnerfades" pointer-events="none">' + runnerFades + '</g><!--/runner-fades-->';
  return defs + '<g class="sweeproutes" style="display:none">' + flow + '</g>' + runner +
    '<metadata id="sweep-course-data">' + esc(JSON.stringify(courses)) + '</metadata>' +
    '<metadata id="sweep-return-data">' + esc(JSON.stringify(returnCourses)) + '</metadata>' +
    '<g class="sweeplayer" aria-label="Volunteer sweep segments" style="display:none;pointer-events:none">' + leaders + dots + badges + '</g>';
}

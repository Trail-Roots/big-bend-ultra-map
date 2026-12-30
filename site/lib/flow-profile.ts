import fs from 'node:fs';
import path from 'node:path';
import { esc, f1, lineD } from './util';

type Pass = { code: string; a: number; b: number };
type Box = [number, number, number, number];

const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Sweep-segment intervals along the 100K and the 20K, exactly as the Flow map computes them
 *  (the sweep-course-data metadata written by site/lib/sweeplayer.ts into the main map). */
export function sweepCourseData(mainSvg: string): Record<string, Record<string, number[][]>> {
  const m = mainSvg.match(/<metadata id="sweep-course-data">([\s\S]*?)<\/metadata>/);
  if (!m) throw new Error('[flow profile] sweep-course-data missing from the main map');
  return JSON.parse(unesc(m[1]));
}

type LL = number[];
const KX = Math.cos(29.4 * Math.PI / 180);
/** Passes of the 100K through the sweep segments, coloured the way the Flow map colours its route:
 *  each stretch takes the segment nearest to it (so the return along Old Government Rd is 4A, which the
 *  forward-only runner-simulation intervals leave out). Junction blips under 0.1 mi join the pass before. */
function nearestPasses(fc: any, course: any): Pass[] {
  const co: LL[] = course.geometry.coordinates, mi: number[] = course.properties.mi, end = mi[mi.length - 1];
  const lines: { a: LL; b: LL; code: string }[] = [];
  for (const s of fc.features) { const cs: LL[] = s.geometry.coordinates; for (let i = 1; i < cs.length; i++) lines.push({ a: cs[i - 1], b: cs[i], code: s.properties.code }); }
  const near = (p: LL) => { let best = Infinity, bc = ""; for (const l of lines) { const dx = (l.b[0] - l.a[0]) * KX, dy = l.b[1] - l.a[1], q = dx * dx + dy * dy; let t = q ? (((p[0] - l.a[0]) * KX * dx + (p[1] - l.a[1]) * dy) / q) : 0; t = Math.max(0, Math.min(1, t)); const d = Math.hypot((p[0] - l.a[0]) * KX - t * dx, p[1] - l.a[1] - t * dy) * 111320; if (d < best) { best = d; bc = l.code; } } return best > 40 ? "" : bc; };
  const at = (m: number) => { let i = mi.findIndex(x => x >= m); if (i <= 0) return co[0]; const t = (m - mi[i - 1]) / ((mi[i] - mi[i - 1]) || 1); return [co[i - 1][0] + t * (co[i][0] - co[i - 1][0]), co[i - 1][1] + t * (co[i][1] - co[i - 1][1])]; };
  const runs: Pass[] = [];
  for (let m = 0; m < end; m += 0.01) { const code = near(at(m)), last = runs[runs.length - 1]; if (last && last.code === code) last.b = m + 0.01; else runs.push({ code, a: last ? last.b : 0, b: m + 0.01 }); }
  if (runs.length) runs[runs.length - 1].b = end;
  // absorb unmatched stretches and junction blips into the preceding (or following) pass
  const out: Pass[] = [];
  for (const r of runs) {
    const prev = out[out.length - 1];
    if (prev && (r.code === prev.code || !r.code || r.b - r.a < 0.1)) { prev.b = r.b; continue; }
    if (prev && !prev.code) { prev.code = r.code; prev.b = r.b; continue; }
    out.push({ ...r });
  }
  const merged: Pass[] = [];
  for (const r of out) { const prev = merged[merged.length - 1]; if (prev && prev.code === r.code) prev.b = r.b; else merged.push(r); }
  return merged.filter(r => r.code);
}

/** Flow view: the elevation profile showing only the 100K, coloured and labelled by sweep segment,
 *  plus an offset strip for the 20K's own segment (2B). Same frame, axes and scale as the normal chart. */
export function renderFlowProfile(c: any, mainSvg: string, profileSvg: string): { svg: string; data: any } {
  const L = c.layout, W = L.elev[2] * 36 * 72, H = L.elev[3] * 24 * 72, pr = c.profiles['100K'];
  const [x0, x1] = L.elev_xlim, [y0, y1] = L.elev_ylim;
  const X = (v: number) => (v - x0) / (x1 - x0) * W, Y = (v: number) => (1 - (v - y0) / (y1 - y0)) * H;
  const root = path.join(import.meta.dir, '../..');
  const fc = JSON.parse(fs.readFileSync(path.join(root, 'content', 'segments.geojson'), 'utf8'));
  const props = new Map<string, any>(fc.features.map((f: any) => [f.properties.code, f.properties]));
  const courses = sweepCourseData(mainSvg);
  const D100 = c.courses.courses['100K'].distance_mi;
  const passes = nearestPasses(fc, c.courseGeo['100K'].features[0]);
  void D100;

  const mi: number[] = pr.mi, ft: number[] = pr.ft;
  const ftAt = (m: number) => { if (m <= mi[0]) return ft[0]; if (m >= mi[mi.length - 1]) return ft[ft.length - 1]; let lo = 0, hi = mi.length - 1; while (hi - lo > 1) { const k = (lo + hi) >> 1; if (mi[k] <= m) lo = k; else hi = k; } return ft[lo] + (ft[hi] - ft[lo]) * (m - mi[lo]) / ((mi[hi] - mi[lo]) || 1); };
  const slice = (a: number, b: number) => { const P: number[][] = [[X(a), Y(ftAt(a))]]; for (let i = 0; i < mi.length; i++) if (mi[i] > a && mi[i] < b) P.push([X(mi[i]), Y(ft[i])]); P.push([X(b), Y(ftAt(b))]); return P; };

  // Obstacles for the segment labels: station badges, leaders, station dots, rincon circles, y-axis labels (from the rendered chart).
  const obstacles: Box[] = [];
  for (const m of profileSvg.matchAll(/<g class="marker"[^>]*transform="translate\(([-\d.]+) ([-\d.]+)\)"/g)) { const x = +m[1], y = +m[2]; obstacles.push([x - 12, y - 12, x + 12, y + 12]); }
  for (const m of profileSvg.matchAll(/<path class="leader" d="M([-\d.]+),([-\d.]+)V([-\d.]+)"/g)) { const x = +m[1], ya = +m[2], yb = +m[3]; obstacles.push([x - 2, Math.min(ya, yb), x + 2, Math.max(ya, yb)]); }
  for (const m of profileSvg.matchAll(/<circle cx="([-\d.]+)" cy="([-\d.]+)" r="(3|6\.3)"/g)) { const x = +m[1], y = +m[2], r = +m[3] + 1; obstacles.push([x - r, y - r, x + r, y + r]); }
  for (const m of profileSvg.matchAll(/<text class="yax" x="0" y="([-\d.]+)"/g)) obstacles.push([0, +m[1] - 18, 92, +m[1] + 5]);
  // the profile lines themselves (all races share the frame; keep labels off the drawn lines)
  const linePts: number[][] = [];
  for (const k of c.courses.order as string[]) { const p = c.profiles[k]; p.mi.forEach((m: number, i: number) => linePts.push([X(m), Y(p.ft[i])])); }

  const BW = 27, BH = 16;
  const hits = (b: Box, o: Box, pad = 0) => b[0] - pad < o[2] && b[2] + pad > o[0] && b[1] - pad < o[3] && b[3] + pad > o[1];
  const placed: Box[] = [];
  let labels = '';
  const labelBoxes: Record<string, Box[]> = {};
  const tryPlace = (cx: number, cyLine: number, w: number, h: number) => {
    const cands: [number, number][] = [];
    for (const gap of [7, 20, 33, 46, 59]) { cands.push([cx, cyLine - gap - h / 2]); cands.push([cx, cyLine + gap + h / 2]); }
    for (const [x, y] of cands) {
      const b: Box = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
      if (b[1] < 2 || b[3] > H - 3 || b[0] < 1 || b[2] > W - 1) continue;
      if (obstacles.some(o => hits(b, o, 2)) || placed.some(o => hits(b, o, 3))) continue;
      if (linePts.some(([px, py]) => px > b[0] - 2 && px < b[2] + 2 && py > b[1] - 3 && py < b[3] + 3)) continue;
      return { x, y, b };
    }
    return null;
  };
  const pill = (x: number, y: number, w: number, h: number, p: any, text: string, fs: number) =>
    '<g class="fseglab" data-seg="' + esc(p.code) + '"><rect x="' + f1(x - w / 2) + '" y="' + f1(y - h / 2) + '" width="' + f1(w) + '" height="' + f1(h) + '" rx="' + f1(h / 2) + '" fill="' + p.color + '" stroke="#ffffff" stroke-width="1.3"/>' +
    '<text x="' + f1(x) + '" y="' + f1(y + 0.5) + '" text-anchor="middle" dominant-baseline="central" font-size="' + fs + '" font-weight="700" fill="' + (p.labelInk || '#ffffff') + '">' + esc(text) + '</text></g>';

  let lines = '';
  const hard: string[] = [];
  for (const ps of passes) {
    const p = props.get(ps.code);
    if (!p) throw new Error('[flow profile] unknown segment ' + ps.code);
    lines += '<path class="fseg" data-seg="' + esc(ps.code) + '" data-a="' + ps.a.toFixed(3) + '" data-b="' + ps.b.toFixed(3) + '" d="' + lineD(slice(ps.a, ps.b)) + '" fill="none" stroke="' + p.color + '" stroke-width="4" stroke-linecap="butt" stroke-linejoin="round"/>';
  }
  // Labels: longest passes first so short ones take whatever space is left.
  const order = passes.map((ps, i) => i).sort((i, j) => (passes[j].b - passes[j].a) - (passes[i].b - passes[i].a));
  const labelOut: string[] = new Array(passes.length).fill('');
  for (const i of order) {
    const ps = passes[i], p = props.get(ps.code), mid = (ps.a + ps.b) / 2;
    const spot = tryPlace(X(mid), Y(ftAt(mid)), BW, BH);
    if (!spot) { hard.push(ps.code + ' (' + ps.a.toFixed(2) + '-' + ps.b.toFixed(2) + ')'); continue; }
    placed.push(spot.b);
    (labelBoxes[ps.code] ??= []).push(spot.b);
    const ly = spot.y < Y(ftAt(mid)) ? spot.b[3] : spot.b[1];
    const lead = Math.abs(spot.y - Y(ftAt(mid))) > BH / 2 + 9 ? '<line class="fseglead" x1="' + f1(spot.x) + '" y1="' + f1(ly) + '" x2="' + f1(X(mid)) + '" y2="' + f1(Y(ftAt(mid))) + '" stroke="#666666" stroke-width="0.9"/>' : '';
    labelOut[i] = lead + pill(spot.x, spot.y, BW, BH, p, ps.code, 11);
  }
  labels = labelOut.join('');

  // 20K offset strip: the 20K's own mileage along the shared mile axis, drawn as a thin band just above the mile axis.
  const d20: Record<string, number[][]> = courses['20K'] ?? {};
  const b2 = (d20['2B'] ?? [])[0];
  const D20 = c.profiles['20K'].mi[c.profiles['20K'].mi.length - 1];
  const p2b = props.get('2B');
  const sy = H - 9, sh = 5;
  let strip = '';
  let strip2b: { a: number; b: number; y0: number; y1: number } | null = null;
  if (b2 && p2b) {
    strip += '<g class="f20k" aria-label="20K offset"><path d="M' + f1(X(0)) + ',' + f1(sy) + 'H' + f1(X(D20)) + '" stroke="#b9c3cc" stroke-width="' + sh + '" stroke-linecap="butt"/>';
    strip += '<path class="fseg" data-seg="2B" data-a="' + b2[0] + '" data-b="' + b2[1] + '" d="M' + f1(X(b2[0])) + ',' + f1(sy) + 'H' + f1(X(b2[1])) + '" stroke="' + p2b.color + '" stroke-width="' + (sh + 3) + '"/>';
    strip += '<text class="f20klab" x="' + f1(X(D20) + 6) + '" y="' + f1(sy + 0.5) + '" dominant-baseline="central" font-size="12" font-weight="700" fill="#5b6b78">20K</text>';
    const mx = X((b2[0] + b2[1]) / 2);
    // 2B label sits just above its mark on the strip (stepping aside only if a station badge is there).
    let lx = mx; const ly = sy - 5 - BH / 2;
    const clear = (x: number, y: number) => { const bb: Box = [x - BW / 2, y - BH / 2, x + BW / 2, y + BH / 2]; return !obstacles.some(o => hits(bb, o, 1)) && !placed.some(o => hits(bb, o, 2)); };
    for (const dx of [0, -18, 18, -32, 32, -46, 46]) { if (clear(mx + dx, ly)) { lx = mx + dx; break; } }
    if (lx !== mx) strip += '<line class="fseglead" x1="' + f1(lx) + '" y1="' + f1(ly + BH / 2) + '" x2="' + f1(mx) + '" y2="' + f1(sy - 4) + '" stroke="#666666" stroke-width="0.9"/>';
    strip += pill(lx, ly, BW, BH, p2b, '2B', 11);
    strip += '</g>';
    strip2b = { a: b2[0], b: b2[1], y0: sy - 8, y1: sy + 8 };
  }

  const segs: Record<string, any> = {};
  for (const [code, p] of props) segs[code] = { name: p.name, miles: p.miles, sweep: p.sweep, color: p.color };
  const data = { passes: passes.map(p => [p.code, +p.a.toFixed(3), +p.b.toFixed(3)]), segs, b2: strip2b, hard };
  const svg = '<g class="flowprof" aria-label="100K elevation profile by sweep segment">' + lines + strip + labels + '</g>';
  return { svg, data };
}

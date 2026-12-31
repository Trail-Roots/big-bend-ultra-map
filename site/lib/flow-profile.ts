import fs from 'node:fs';
import path from 'node:path';
import { esc, f1, lineD } from './util';
import { hav } from '../../scripts/lib/geo';
import { segmentEndpoint } from './flow-segments';
import { readCanonicalPoints, googleMapsUrl } from '../../scripts/lib/canonical-points';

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
 *  plus the divergent portion for the 20K's own segment (2B). Same frame, axes and scale as the normal chart. */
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

  const courseAt = (course: any, m: number) => { const co: number[][] = course.geometry.coordinates, mm: number[] = course.properties.mi; let i = mm.findIndex(x => x >= m); if (i <= 0) return co[0]; const t = (m - mm[i - 1]) / ((mm[i] - mm[i - 1]) || 1); return [co[i - 1][0] + t * (co[i][0] - co[i - 1][0]), co[i - 1][1] + t * (co[i][1] - co[i - 1][1])]; };
  const distM = (p: number[], q: number[]) => Math.hypot((p[0] - q[0]) * KX, p[1] - q[1]) * 111320;
  const project = (co: number[][], mm: number[], p: number[]) => { let best = Infinity, bm = 0; for (let i = 1; i < co.length; i++) { const a = co[i - 1], b = co[i]; const dx = (b[0] - a[0]) * KX, dy = b[1] - a[1], l = dx * dx + dy * dy; let t = l ? (((p[0] - a[0]) * KX * dx + (p[1] - a[1]) * dy) / l) : 0; t = Math.max(0, Math.min(1, t)); const d = Math.hypot((p[0] - a[0]) * KX - t * dx, p[1] - a[1] - t * dy) * 111320; if (d < best) { best = d; bm = mm[i - 1] + t * (mm[i] - mm[i - 1]); } } return { d: best, m: bm }; };
  const nearestMile = (course: any, p: number[]) => project(course.geometry.coordinates, course.properties.mi, p).m;
  const c100 = c.courseGeo['100K'].features[0];
  const canon = JSON.parse(fs.readFileSync(path.join(root, 'content', 'canonical-points.json'), 'utf8'));
  const gmaps = (co: number[]) => 'https://www.google.com/maps/search/?api=1&query=' + co[1].toFixed(6) + ',' + co[0].toFixed(6);
  const breaks: any[] = fc.properties.breaks;
  const nearestBreak = (p: number[]) => { let best: any = null, bd = Infinity; for (const b of breaks) { const d = distM(p, b.coordinates); if (d < bd) { bd = d; best = b; } } return bd < 80 ? best : null; };

  // 20K divergence, read directly from the GPX tracks. Include the shared point on either side so the
  // whole departure and return are drawn. Plot on the shared axis from the split, using the 20K's own distance.
  type GP = { x: number; y: number; ft: number; m: number };
  const loadGpx = (k: string): GP[] => {
    const out: GP[] = [], t = fs.readFileSync(path.join(root, 'sources', 'gpx', k + '.gpx'), 'utf8');
    for (const m of t.matchAll(/<trkpt([^>]*)>([\s\S]*?)<\/trkpt>/g)) {
      const y = Number(m[1].match(/lat="([-\d.]+)"/)![1]), x = Number(m[1].match(/lon="([-\d.]+)"/)![1]);
      const e = m[2].match(/^\s*<ele>([-\d.]+)<\/ele>/);
      if (!e) throw new Error('[flow profile] missing elevation in ' + k + ' GPX');
      const prev = out[out.length - 1];
      out.push({ x, y, ft: Number(e[1]) * 3.281, m: prev ? prev.m + hav([prev.y, prev.x], [y, x]) / 1609.34 : 0 });
    }
    return out;
  };
  const g100 = loadGpx('100K'), g20 = loadGpx('20K');
  const a100 = g100.map(p => [p.x, p.y]), m100 = g100.map(p => p.m);
  const runs20: [number, number][] = [];
  for (let i = 0; i < g20.length; i++) {
    if (project(a100, m100, [g20[i].x, g20[i].y]).d <= 15) continue;
    let j = i, max = 0;
    while (j < g20.length) { const d = project(a100, m100, [g20[j].x, g20[j].y]).d; if (d <= 15) break; max = Math.max(max, d); j++; }
    // ignore negligible offsets at the shared start/finish; keep meaningful departures
    if (max > 40 || g20[j - 1].m - g20[i].m > 0.1) {
      let a = Math.max(0, i - 1), b = Math.min(g20.length - 1, j);
      while (a > 0 && project(a100, m100, [g20[a].x, g20[a].y]).d > 5) a--;
      while (b < g20.length - 1 && project(a100, m100, [g20[b].x, g20[b].y]).d > 5) b++;
      const last = runs20[runs20.length - 1];
      if (last && last[1] >= a) last[1] = b; else runs20.push([a, b]);
    }
    i = j;
  }
  const p2b = props.get('2B');
  const seg2b: number[][] = fc.features.find((f: any) => f.properties.code === '2B')?.geometry.coordinates ?? [];
  const idx2b = seg2b.map((_, i) => i);
  const precise = (P: number[][]) => 'M' + P.map(q => q[0].toFixed(3) + ',' + q[1].toFixed(3)).join('L');
  type Branch = { split: number; end: number; points: { index: number; m20: number; mile: number; ft: number; x: number; y: number }[]; parts: { code: string; from: number; to: number }[]; };
  const branches: Branch[] = runs20.map(([a, b]) => {
    const split = project(a100, m100, [g20[a].x, g20[a].y]).m;
    const points = g20.slice(a, b + 1).map((p, i) => { const mile = split + p.m - g20[a].m; return { index: a + i, m20: p.m, mile, ft: p.ft, x: X(mile), y: Y(p.ft) }; });
    const parts: Branch['parts'] = [];
    const on2b = (x: number, y: number) => !!p2b && seg2b.length > 1 && project(seg2b, idx2b, [x, y]).d <= 15;
    for (let i = a; i < b; i++) {
      const p = g20[i], q = g20[i + 1];
      const code = on2b(p.x, p.y) && on2b(q.x, q.y) && on2b((p.x + q.x) / 2, (p.y + q.y) / 2) ? '2B' : '';
      const last = parts[parts.length - 1];
      if (last && last.code === code) last.to = i + 1 - a; else parts.push({ code, from: i - a, to: i + 1 - a });
    }
    return { split, end: points[points.length - 1].mile, points, parts };
  });
  const partSvg = (br: Branch, map: (q: Branch['points'][number]) => number[], cls: string) => br.parts.map(part => {
    const P = br.points.slice(part.from, part.to + 1).map(map);
    return part.code
      ? '<path class="' + cls + '" data-seg="' + part.code + '" d="' + precise(P) + '" fill="none" stroke="' + props.get(part.code).color + '" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
      : '<path class="' + cls + ' f20k-other" d="' + precise(P) + '" fill="none" stroke="#777777" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>';
  }).join('');
  const strip = branches.length ? '<g class="f20k" aria-label="20K divergence elevation profile">' + branches.map(br => partSvg(br, q => [q.x, q.y], 'fseg f20kbranch')).join('') + '</g>' : '';
  const mainBranch = branches.find(br => br.parts.some(p => p.code === '2B')) ?? branches[0];
  const branchPts: number[][] = mainBranch ? mainBranch.points.map(q => [q.x, q.y]) : [];
  const split100 = mainBranch?.split ?? 0;

  // Segment transition junctions on the profile: one small clickable point per boundary (including stations and start/finish).
  const milesB: number[] = [0, ...passes.map(p => p.b)];
  let junctions = '';
  const jdata: any[] = [];
  const jpos: number[][] = [];
  const dot = (x: number, y: number, j: any) => { jpos.push([x, y]); return '<g class="fj" role="button" tabindex="0" data-j="' + jdata.length + '" href="' + esc(j.url) + '" target="_blank" rel="noopener" aria-label="' + esc(j.name + ' on Google Maps') + '"><circle class="fj-hit" cx="' + f1(x) + '" cy="' + f1(y) + '" r="9" fill="transparent"/><circle cx="' + f1(x) + '" cy="' + f1(y) + '" r="3.2" fill="#222" stroke="#fff" stroke-width="1.2"/></g>'; };
  milesB.forEach((m, i) => {
    const p = courseAt(c100, m);
    const b = m === 0 || i === milesB.length - 1 ? breaks.find(q => q.canonical === 'station:S/F') : nearestBreak(p);
    const co = b ? (b.canonical && canon[b.canonical] ? canon[b.canonical].coordinates : b.coordinates) : p;
    const name = m === 0 ? 'Start' : i === milesB.length - 1 ? 'Finish' : b ? b.name : 'Segment junction';
    const before = i === 0 ? '' : passes[i - 1].code, after = i === passes.length ? '' : passes[i].code;
    const j = { name, mile: +m.toFixed(3), url: gmaps(co), before, after, lon: co[0], lat: co[1] };
    junctions += dot(X(m), Y(ftAt(m)), j);
    jdata.push(j);
  });
  for (const br of branches) {
    [br.points[0], br.points[br.points.length - 1]].forEach((q, n) => {
      const gp = g20[q.index];
      let named = nearestBreak([gp.x, gp.y]);
      if (!named) {
        // Prefer the recorded endpoint of 2B (Dome Trail Jct lies on the 100K, slightly off the 20K departure).
        const p = props.get('2B');
        if (p && br.parts.some(part => part.code === '2B')) named = breaks.find(b => b.name === (n === 0 ? p.to : p.from)) ?? null;
      }
      const co = named ? (named.canonical && canon[named.canonical] ? canon[named.canonical].coordinates : named.coordinates) : [gp.x, gp.y];
      const code = (n === 0 ? br.parts[0]?.code : br.parts[br.parts.length - 1]?.code) || '20K';
      const j: any = { name: named?.name ?? 'Segment junction', mile: +q.mile.toFixed(3), url: gmaps(co), before: n === 0 ? '20K' : code, after: n === 0 ? code : '20K', lon: co[0], lat: co[1], branch: true };
      if (n === 1) j.mapMile = +nearestMile(c100, co).toFixed(3);
      junctions += dot(q.x, q.y, j);
      jdata.push(j);
    });
  }

  // Obstacles: visible 100K station badges and their leaders, station dots, junction dots and axis labels.
  const obstacles: Box[] = [];
  const keep100: [string, number][] = (c.profiles.callouts.evp as [number, number, string, string][]).filter(e => e[3] === '100K').map(e => [e[2], +e[0].toFixed(2)]);
  let pending: Box[] = [];
  const profileTokens = /<path class="leader" d="M([-\d.]+),([-\d.]+)V([-\d.]+)"[^>]*\/?>|<circle cx="([-\d.]+)" cy="([-\d.]+)" r="(3|6\.3)"[^>]*\/?>|<g class="pcall" data-st="([^"]*)" data-mi="([-\d.]+)">([\s\S]*?<\/g>)/g;
  for (const m of profileSvg.matchAll(profileTokens)) {
    if (m[1] !== undefined) { const x = +m[1], ya = +m[2], yb = +m[3]; pending.push([x - 1, Math.min(ya, yb), x + 1, Math.max(ya, yb)]); }
    else if (m[4] !== undefined) {
      const x = +m[4], y = +m[5], r = +m[6], b: Box = [x - r - (r > 3 ? 1.5 : 0.5), y - r - (r > 3 ? 1.5 : 0.5), x + r + (r > 3 ? 1.5 : 0.5), y + r + (r > 3 ? 1.5 : 0.5)];
      if (r === 3) pending.push(b); else obstacles.push(b);
    } else {
      const st = m[7], mm = +m[8], inner = m[9];
      const keep = keep100.some(([s, v]) => s === st && Math.abs(v - mm) < 0.2);
      const t = inner.match(/transform="translate\(([-\d.]+) ([-\d.]+)\)"/);
      if (keep) {
        obstacles.push(...pending);
        if (t) { const x = +t[1], y = +t[2], r = inner.includes('mk-ring') ? 12.5 : 9.5; obstacles.push([x - r, y - r, x + r, y + r]); }
      }
      pending = [];
    }
  }
  for (const [x, y] of jpos) obstacles.push([x - 4, y - 4, x + 4, y + 4]);
  for (const m of profileSvg.matchAll(/<text class="yax" x="0" y="([-\d.]+)"/g)) obstacles.push([0, +m[1] - 19, 92, +m[1] + 5]);

  const top = +(profileSvg.match(/data-trim="([-\d.]+)"/)?.[1] ?? 0);
  const BW = 27, BH = 16;
  const hits = (b: Box, o: Box, pad = 0) => b[0] - pad < o[2] && b[2] + pad > o[0] && b[1] - pad < o[3] && b[3] + pad > o[1];
  const visibleLines: number[][][] = [mi.map((m: number, i: number) => [X(m), Y(ft[i])]), ...branches.map(br => br.points.map(q => [q.x, q.y]))];

  // Exact intersection between a polyline edge and a rectangle (Liang\u2013Barsky).
  const cuts = (a: number[], b: number[], r: Box) => {
    let t0 = 0, t1 = 1; const dx = b[0] - a[0], dy = b[1] - a[1];
    const p = [-dx, dx, -dy, dy], q = [a[0] - r[0], r[2] - a[0], a[1] - r[1], r[3] - a[1]];
    for (let k = 0; k < 4; k++) {
      if (p[k] === 0) { if (q[k] < 0) return false; }
      else { const t = q[k] / p[k]; if (p[k] < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; } }
    }
    return t0 <= t1;
  };
  const lineHits = (b: Box, pad = 4) => {
    const r: Box = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
    return visibleLines.some(P => {
      for (let i = 1; i < P.length; i++) {
        const a = P[i - 1], z = P[i];
        if (Math.max(a[0], z[0]) < r[0] || Math.min(a[0], z[0]) > r[2] || Math.max(a[1], z[1]) < r[1] || Math.min(a[1], z[1]) > r[3]) continue;
        if (cuts(a, z, r)) return true;
      }
      return false;
    });
  };
  const clear = (b: Box, pad = 3) => b[0] >= 1 && b[2] <= W - 1 && b[1] >= top + 2 && b[3] <= H - 3 &&
    !obstacles.some(o => hits(b, o, pad)) && !lineHits(b);

  // Small inset for a divergence too short to read at the full-course scale. Same GPX points, enlarged scales.
  let inset = '';
  const insetBoxes: Box[] = [];
  const hoverBranches: { pts: number[][]; code: string }[] = [];
  for (const br of branches) for (const part of br.parts) if (part.code) hoverBranches.push({ pts: br.points.slice(part.from, part.to + 1).map(q => [q.x, q.y]), code: part.code });
  branches.forEach((br, bi) => {
    if (X(br.end) - X(br.split) >= 120) return;
    const iw = 310, ih = 174;
    let spot: Box | null = null;
    // Prefer the open area on the right, above the descending 100K; otherwise search the chart.
    outer: for (let y = top + 5; y + ih <= H - 5; y += 6) for (let x = W - iw - 5; x >= 5; x -= 6) {
      const b: Box = [x, y, x + iw, y + ih];
      if (clear(b, 8)) { spot = b; break outer; }
    }
    if (!spot) throw new Error('[flow profile] no clear spot for 20K inset');
    const [ix, iy] = spot as Box;
    obstacles.push(spot); insetBoxes.push(spot);
    const elevations = br.points.map(q => q.ft);
    const lo = Math.floor((Math.min(...elevations) - 5) / 10) * 10, hi = Math.ceil((Math.max(...elevations) + 5) / 10) * 10;
    const left = ix + 66, right = ix + iw - 14, upper = iy + 47, lower = iy + ih - 29;
    const IX = (m: number) => left + (m - br.split) / (br.end - br.split) * (right - left);
    const IY = (v: number) => lower - (v - lo) / (hi - lo || 1) * (lower - upper);
    const code = br.parts.find(p => p.code)?.code ?? '';
    const sj = jdata.filter(j => j.branch);
    const fromName = sj[bi * 2]?.name ?? '', toName = sj[bi * 2 + 1]?.name ?? '';
    let z = '<g class="f20k-inset" aria-label="Enlarged 20K divergence elevation profile"' + (code ? ' data-seg="' + code + '"' : '') + '>';
    z += '<rect x="' + f1(ix) + '" y="' + f1(iy) + '" width="' + iw + '" height="' + ih + '" rx="4" fill="#ffffff" stroke="#b8b8b8" stroke-width="1"/>';
    z += '<text x="' + f1(ix + 10) + '" y="' + f1(iy + 19) + '" font-size="14" font-weight="700" fill="#2a2a2a">20K detail' + (code ? ' \u00B7 ' + esc(code) : '') + ' \u00B7 ' + (br.end - br.split).toFixed(2) + ' mi</text>';
    z += '<text x="' + f1(ix + 10) + '" y="' + f1(iy + 35) + '" font-size="11.5" fill="#555555">' + esc(fromName + ' \u2192 ' + toName) + '</text>';
    for (let v = Math.ceil(lo / 50) * 50; v <= hi; v += 50) z += '<path d="M' + f1(left) + ',' + f1(IY(v)) + 'H' + f1(right) + '" stroke="#e0e0e0" stroke-width="1"/><text x="' + f1(left - 6) + '" y="' + f1(IY(v)) + '" text-anchor="end" dominant-baseline="central" font-size="11.5" fill="#666666">' + v.toLocaleString('en-US') + ' ft</text>';
    const pts = br.points.map(q => [IX(q.mile), IY(q.ft)]);
    z += '<path d="' + precise(pts) + 'L' + f1(right) + ',' + f1(lower) + 'L' + f1(left) + ',' + f1(lower) + 'Z" fill="#888888" fill-opacity="0.12"/>';
    z += '<path d="M' + f1(left) + ',' + f1(lower) + 'H' + f1(right) + 'M' + f1(left) + ',' + f1(upper) + 'V' + f1(lower) + '" fill="none" stroke="#888888" stroke-width="1"/>';
    z += partSvg(br, q => [IX(q.mile), IY(q.ft)], 'f20k-detail');
    for (const q of [pts[0], pts[pts.length - 1]]) z += '<circle cx="' + f1(q[0]) + '" cy="' + f1(q[1]) + '" r="3" fill="#222" stroke="#fff" stroke-width="1"/>';
    z += '<text x="' + f1(left) + '" y="' + f1(lower + 18) + '" text-anchor="start" font-size="11.5" fill="#666666">' + br.split.toFixed(2) + 'm</text>';
    z += '<text x="' + f1(right) + '" y="' + f1(lower + 18) + '" text-anchor="end" font-size="11.5" fill="#666666">' + br.end.toFixed(2) + 'm</text>';
    inset += z + '</g>';
  });

  const pill = (x: number, y: number, w: number, h: number, p: any, text: string, fs: number) =>
    '<g class="fseglab" data-seg="' + esc(p.code) + '"><rect x="' + f1(x - w / 2) + '" y="' + f1(y - h / 2) + '" width="' + f1(w) + '" height="' + f1(h) + '" rx="' + f1(h / 2) + '" fill="' + p.color + '" stroke="#ffffff" stroke-width="1.3"/>' +
    '<text x="' + f1(x) + '" y="' + f1(y + 0.5) + '" text-anchor="middle" dominant-baseline="central" font-size="' + fs + '" font-weight="700" fill="' + (p.labelInk || '#ffffff') + '">' + esc(text) + '</text></g>';

  // Same placement rule as the station badges in panels.ts: straight above (then below) the anchor,
  // stepping vertically until clear. Highest anchor first; retry with a blocked label moved to the front.
  type Lab = { code: string; text: string; x: number; y: number; w: number; h: number; p: any; tag?: boolean };
  type Placed = { l: Lab; y: number; b: Box; lead: Box | null };
  const labs: Lab[] = passes.map(ps => { const md = (ps.a + ps.b) / 2; return { code: ps.code, text: ps.code, x: f1(X(md)), y: Y(ftAt(md)), w: BW, h: BH, p: props.get(ps.code) }; });
  for (const br of branches) {
    const at = (m: number) => {
      const P = br.points;
      for (let i = 1; i < P.length; i++) if (m <= P[i].mile) { const a = P[i - 1], b = P[i], t = (m - a.mile) / ((b.mile - a.mile) || 1); return [a.x + t * (b.x - a.x), a.y + t * (b.y - a.y)]; }
      return [P[P.length - 1].x, P[P.length - 1].y];
    };
    for (const part of br.parts) if (part.code === '2B') {
      const q = at((br.points[part.from].mile + br.points[part.to].mile) / 2);
      labs.push({ code: '2B', text: '2B', x: f1(q[0]), y: q[1], w: BW, h: BH, p: p2b });
    }
    const e = br.points[br.points.length - 1];
    labs.push({ code: '', text: '20K', x: f1(e.x), y: e.y, w: 29, h: 16, p: null, tag: true });
  }
  const place = (order: number[]): Placed[] | number => {
    const res: Placed[] = [];
    for (let oi = 0; oi < order.length; oi++) {
      const l = labs[order[oi]];
      const tiers: number[] = [];
      for (let ty = l.y - l.h / 2 - 7; ty - l.h / 2 > top + 2; ty -= 2) tiers.push(ty);
      for (let ty = l.y + l.h / 2 + 7; ty + l.h / 2 < H - 3; ty += 2) tiers.push(ty);
      let found: Placed | null = null;
      for (const ty of tiers) {
        const x = l.x, y = f1(ty), b: Box = [x - l.w / 2, y - l.h / 2, x + l.w / 2, y + l.h / 2];
        if (!clear(b)) continue;
        if (res.some(p => hits(b, p.b, 4) || (p.lead && hits(b, p.lead, 2)))) continue;
        const edge = y < l.y ? b[3] + 1 : b[1] - 1;
        const lead: Box | null = Math.abs(y - l.y) > l.h / 2 + 9 ? [x - 0.5, Math.min(edge, l.y), x + 0.5, Math.max(edge, l.y)] : null;
        if (lead) {
          if (res.some(p => hits(lead, p.b, 2))) continue;
          // Avoid drawing through station badges, axis text and the inset; junction and station dots are on the profile line.
          if (obstacles.some(o => (o[2] - o[0] > 10) && hits(lead, o, 1))) continue;
        }
        found = { l, y, b, lead }; break;
      }
      if (!found) return oi;
      res.push(found);
    }
    return res;
  };
  const order = labs.map((_, i) => i).sort((a, b) => labs[a].y - labs[b].y || labs[a].x - labs[b].x);
  let result = place(order);
  for (let n = 0; typeof result === 'number' && n < 60; n++) { const [g] = order.splice(result, 1); order.unshift(g); result = place(order); }
  if (typeof result === 'number') throw new Error('[flow profile] no clear spot for segment label ' + labs[order[result]].text);
  const placedLabels: Placed[] = result;
  let labelLeaders = '', labelMarks = '';
  for (const l of labs) {
    const p = placedLabels.find(q => q.l === l)!;
    if (p.lead) labelLeaders += '<line class="fseglead" x1="' + f1(l.x) + '" y1="' + f1(p.lead[1]) + '" x2="' + f1(l.x) + '" y2="' + f1(p.lead[3]) + '" stroke="#666666" stroke-width="0.9"/>';
    if (l.tag) labelMarks += '<text class="f20klab" x="' + f1(l.x) + '" y="' + f1(p.y + 0.5) + '" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="700" fill="#5b6b78">20K</text>';
    else labelMarks += pill(l.x, p.y, l.w, l.h, l.p, l.text, 11);
  }
  const segs: Record<string, any> = {};
  const canonical = readCanonicalPoints(root);
  for (const f of fc.features) {
    const p = f.properties, a = segmentEndpoint(f, 'from', canonical), b = segmentEndpoint(f, 'to', canonical);
    segs[p.code] = { name: p.name, miles: p.miles, sweep: p.sweep, color: p.color, start: { url: googleMapsUrl(a), name: p.from }, end: { url: googleMapsUrl(b), name: p.to } };
  }
  let lines = '';

  for (const ps of passes) {
    const p = props.get(ps.code);
    if (!p) throw new Error('[flow profile] unknown segment ' + ps.code);
    lines += '<path class="fseg" data-seg="' + esc(ps.code) + '" data-a="' + ps.a.toFixed(3) + '" data-b="' + ps.b.toFixed(3) + '" d="' + lineD(slice(ps.a, ps.b)) + '" fill="none" stroke="' + p.color + '" stroke-width="4" stroke-linecap="butt" stroke-linejoin="round"/>';
  }
  const hard: string[] = [];
  const data = {
    passes: passes.map(p => [p.code, +p.a.toFixed(3), +p.b.toFixed(3)]), segs,
    b2: branchPts.length ? { pts: branchPts, split: +split100.toFixed(3) } : null,
    branches: branches.map(br => ({ split: br.split, end: br.end, points: br.points.map(q => [q.m20, q.mile, q.ft]) })),
    hoverBranches, insets: insetBoxes, junctions: jdata, st100: keep100, hard
  };
  const svg = '<g class="flowprof" aria-label="100K elevation profile by sweep segment">' + lines + strip + inset + labelLeaders + labelMarks + junctions + '</g>';
  return { svg, data };
}

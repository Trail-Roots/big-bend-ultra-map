import fs from 'node:fs';
import path from 'node:path';
import { viewProjection, esc, f1, dash, STYLE, tireTrack, doubleTrack } from './util';

// Volunteer sweep segments drawn on the main map (shown on the website when Flow is selected).
// Same colours, path patterns, code badges and segment-break dots as the PDF "Volunteer Sweep Segments" page.
const BADGE_POS: Record<string, { t: number; dx: number; dy: number; leader?: boolean }> = {
  '1A': { t: 0.48, dx: 18,  dy: -6,  leader: true },
  '3A': { t: 0.62, dx: 23,  dy: -3,  leader: true },
  '2B': { t: 0.50, dx: -28, dy: -5,  leader: true },
  '4A': { t: 0.32, dx: 23,  dy: -4,  leader: true },
  '4B': { t: 0.50, dx: 0,   dy: -23, leader: true },
  '4C': { t: 0.50, dx: -25, dy: 0,   leader: true },
  '5A': { t: 0.52, dx: 10,  dy: 14,  leader: true },
  '5B': { t: 0.45, dx: 27,  dy: 8,   leader: true },
  '5C': { t: 0.52, dx: 19,  dy: -5,  leader: true },
  '5D': { t: 0.78, dx: 25, dy: 0,   leader: true },
  '5F': { t: 0.50, dx: -20, dy: 0,   leader: true },
  '5E': { t: 0.45, dx: 25, dy: 0,   leader: true },
  '4D': { t: 0.66, dx: -21, dy: 4,   leader: true },
  '2A': { t: 0.62, dx: -22, dy: -3,  leader: true },
  '2C': { t: 0.42, dx: 6,   dy: 23,  leader: true },
};

function pointAtFrac(pts: [number, number][], frac: number): [number, number] {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const target = cum[cum.length - 1] * frac;
  for (let i = 1; i < cum.length; i++) {
    if (cum[i] >= target) {
      const r = (target - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * r, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * r];
    }
  }
  return pts[Math.floor(pts.length / 2)];
}

export function sweepLayer(c: any, V: any): string {
  const file = path.join(import.meta.dir, '..', '..', 'content', 'segments.geojson');
  if (!fs.existsSync(file)) throw new Error('[sweep] content/segments.geojson missing: run bun scripts/segments.ts');
  const fc = JSON.parse(fs.readFileSync(file, 'utf8'));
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
  const P = (q: number[]) => V.p(q) as [number, number];
  const dOf = (cs: number[][]) => 'M' + cs.map((q) => { const [x, y] = P(q); return f1(x) + ',' + f1(y); }).join('L');
  let casing = '', lines = '', leaders = '', badges = '', dots = '';
  const SC = 0.62 * k;
  for (const f of fc.features) {
    const p = f.properties;
    const dd = dOf(f.geometry.coordinates);
    casing += '<path d="' + dd + '" class="ln" stroke="#ffffff" stroke-width="' + f1(5.2 * k) + '" stroke-linecap="round" stroke-linejoin="round"/>';
    for (const run of p.runs as { cls: string; coordinates: number[][] }[]) {
      const rp = run.coordinates.map(P);
      if (rp.length < 2) continue;
      const rd = 'M' + rp.map((q) => f1(q[0]) + ',' + f1(q[1])).join('L');
      if (run.cls === '4x4') lines += tireTrack([rp], p.color, 8.5 * SC, 4.6 * SC);
      else if (run.cls === 'unpaved') lines += doubleTrack([rp], p.color, 6 * SC, 1.4 * SC, [7.3, 0.7]);
      else {
        const st = run.cls === 'foot' ? STYLE.on.foot : STYLE.on.foot_bike;
        lines += '<path d="' + rd + '" class="ln" stroke="' + p.color + '" stroke-width="' + (st.lw * SC).toFixed(2) + '" stroke-dasharray="' + dash(st.pat, st.lw * SC) + '" stroke-linecap="butt"/>';
      }
    }
    const cfg = BADGE_POS[p.code];
    const pts = (f.geometry.coordinates as number[][]).map(P);
    const [ax, ay] = pointAtFrac(pts, cfg.t);
    const bx = ax + cfg.dx * k, by = ay + cfg.dy * k;
    const bw = 20 * k, bh = 12.5 * k;
    if (cfg.leader) {
      const len = Math.hypot(ax - bx, ay - by) || 1;
      const ux = (ax - bx) / len, uy = (ay - by) / len;
      const edge = Math.min(Math.abs(ux) > 1e-6 ? (bw / 2) / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-6 ? (bh / 2) / Math.abs(uy) : Infinity) + 0.8 * k;
      if (len > edge) leaders += '<line x1="' + f1(ax) + '" y1="' + f1(ay) + '" x2="' + f1(bx + ux * edge) + '" y2="' + f1(by + uy * edge) + '" stroke="#666666" stroke-width="' + f1(0.65 * k) + '" stroke-linecap="round"/>';
    }
    badges += '<g class="swbadge" data-seg="' + esc(p.code) + '"><rect x="' + f1(bx - bw / 2) + '" y="' + f1(by - bh / 2) + '" width="' + f1(bw) + '" height="' + f1(bh) + '" rx="' + f1(6.25 * k) + '" fill="' + p.color + '" stroke="#ffffff" stroke-width="' + f1(1.3 * k) + '"/>' +
      '<text x="' + f1(bx) + '" y="' + f1(by + 0.4 * k) + '" text-anchor="middle" dominant-baseline="central" font-size="' + f1(7.3 * k) + '" font-weight="700" fill="' + (p.labelInk || '#ffffff') + '">' + esc(p.code) + '</text><title>' + esc(p.code + ' ' + p.name + ' · sweep ' + p.sweep) + '</title></g>';
  }
  for (const b of fc.properties.breaks as { coordinates: number[] }[]) {
    const [x, y] = P(b.coordinates);
    dots += '<circle cx="' + f1(x) + '" cy="' + f1(y) + '" r="' + f1(2.6 * k) + '" fill="#222" stroke="#fff" stroke-width="' + f1(0.8 * k) + '"/>';
  }
  return '<g class="sweeplayer" aria-label="Volunteer sweep segments" style="display:none">' + casing + lines + leaders + dots + badges + '</g>';
}

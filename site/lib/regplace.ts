// Greedy label placement for the regional map (PDF page + web zoomed-out view), in "display" units (PDF sheet units / web viewBox units at
// the maximum zoom-out). Every label box must clear: other labels, point markers, every drawn line (roads, routes, county lines, park
// boundary, river, runways, leaders) and the frame furniture, with padding. Required labels fall back to a leader line; optional ones drop.
export type Pt = [number, number];
export type Box = [number, number, number, number];
const segBox = (ax: number, ay: number, bx: number, by: number, b: Box) => {
  // Liang-Barsky clip of segment a-b against box b
  let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay;
  for (const [p, q] of [[-dx, ax - b[0]], [dx, b[2] - ax], [-dy, ay - b[1]], [dy, b[3] - ay]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
};
const segSeg = (a: Pt, b: Pt, c: Pt, d: Pt) => { const o = (p: Pt, q: Pt, r: Pt) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };
const grow = (b: Box, p: number): Box => [b[0] - p, b[1] - p, b[2] + p, b[3] + p];
const boxBox = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const boxCirc = (b: Box, x: number, y: number, r: number) => { const dx = Math.max(b[0] - x, 0, x - b[2]), dy = Math.max(b[1] - y, 0, y - b[3]); return dx * dx + dy * dy < r * r; };
export class Space {
  why = ''; wk = -1; segs: number[][] = []; grid = new Map<number, number[]>(); circ: [number, number, number][] = []; boxes: Box[] = [];
  constructor(public cell = 40) {}
  private key(i: number, j: number) { return i * 100003 + j; }
  line(p: Pt[]) { for (let i = 1; i < p.length; i++) this.seg(p[i - 1], p[i]); }
  seg(a: Pt, b: Pt) {
    const k = this.segs.push([a[0], a[1], b[0], b[1]]) - 1, c = this.cell;
    for (let i = Math.floor(Math.min(a[0], b[0]) / c); i <= Math.floor(Math.max(a[0], b[0]) / c); i++) for (let j = Math.floor(Math.min(a[1], b[1]) / c); j <= Math.floor(Math.max(a[1], b[1]) / c); j++) { const q = this.key(i, j); (this.grid.get(q) || this.grid.set(q, []).get(q)!).push(k); }
  }
  /** true if box b (grown by pad) touches anything */
  hit(b: Box, pad: number, lines = true) {
    const g = grow(b, pad);
    this.why = 'box'; for (const o of this.boxes) if (boxBox(g, o)) return true;
    for (const [x, y, r] of this.circ) if (boxCirc(g, x, y, r)) { this.why = 'mark'; return true; }
    if (lines) { const c = this.cell, seen = new Set<number>();
      for (let i = Math.floor(g[0] / c); i <= Math.floor(g[2] / c); i++) for (let j = Math.floor(g[1] / c); j <= Math.floor(g[3] / c); j++) for (const k of this.grid.get(this.key(i, j)) || []) { if (seen.has(k)) continue; seen.add(k); const s = this.segs[k]; if (segBox(s[0], s[1], s[2], s[3], g)) { this.why = 'line'; this.wk = k; return true; } } }
    return false;
  }
  /** leader a-b: must not cross label boxes or markers (other than the own marker at a) */
  /** number of drawn line segments the segment a-b crosses (skipping the first `skip` units next to a: the anchor's own road) */
  crossN(a: Pt, b: Pt, skip = 0) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = Math.min(0.9, skip / L), a2: Pt = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], c = this.cell, seen = new Set<number>(); let n = 0;
    for (let i = Math.floor(Math.min(a2[0], b[0]) / c); i <= Math.floor(Math.max(a2[0], b[0]) / c); i++) for (let j = Math.floor(Math.min(a2[1], b[1]) / c); j <= Math.floor(Math.max(a2[1], b[1]) / c); j++) for (const k of this.grid.get(this.key(i, j)) || []) { if (seen.has(k)) continue; seen.add(k); const q = this.segs[k]; if (segSeg(a2, b, [q[0], q[1]], [q[2], q[3]])) n++; }
    return n; }
  leaderOk(a: Pt, b: Pt, pad: number, own: number) {
    for (const o of this.boxes) if (segBox(a[0], a[1], b[0], b[1], grow(o, pad))) return false;
    for (let i = 0; i < this.circ.length; i++) { const [x, y, r] = this.circ[i]; if (i === own || Math.hypot(x - a[0], y - a[1]) < r + 120) continue; const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)); if (Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y) < r + pad) return false; }
    return true;
  }
}
export const pip = (p: Pt, r: Pt[]) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
export const crosses = (a: Pt, b: Pt, lines: Pt[][]) => lines.some((l) => l.some((q, i) => i > 0 && segSeg(a, b, l[i - 1], q)));
export type Lab = { id: string; w: number; h: number; req: boolean;
  kind: 'point' | 'line' | 'area'; at: Pt; r?: number; own?: number; path?: Pt[]; t?: number; R?: number; domain?: Pt[][]; inside?: Pt[][]; lead?: boolean; lmax?: number; side?: 1 | -1; always?: boolean; outside?: Pt[][]; pref?: 'n' | 'sw'; grp?: string; tight?: boolean; near?: boolean; relax?: boolean; far?: boolean; alpineStack?: { w: number; h: number; use: () => void }; zoomRange?: number };
export type Placed = { id: string; box: Box; a: 'start' | 'end' | 'middle'; lead?: [Pt, Pt]; forced?: boolean; tp?: Pt[]; side?: number; noBox?: boolean };
/** place labels in the given order; frame = allowed area; pad = clearance */
export function place(sp: Space, labs: Lab[], frame: Box, pad: number) {
  const out: Placed[] = [], inF = (b: Box) => b[0] >= frame[0] && b[1] >= frame[1] && b[2] <= frame[2] && b[3] <= frame[3];
  for (const L of labs) {
    if (L.grp && out.some((p) => (p as any).grp === L.grp)) continue; // an earlier alternative of this label already placed
    const { w, h } = L, mk = (cx: number, cy: number): Box => [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
    const st: Record<string, number> = {}, inMx = (b0: Box) => { const e = L.h * 0.4, b: Box = [b0[0] - e, b0[1] - e, b0[2] + e, b0[3] + e]; return !!L.outside && L.outside.some((r) => [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]], [(b[0] + b[2]) / 2, b[1]], [(b[0] + b[2]) / 2, b[3]], [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]].some((q) => pip(q as Pt, r))); }, ok = (b: Box) => { if (inMx(b)) { st.border = (st.border || 0) + 1; return false; } if (!inF(b)) { st.frame = (st.frame || 0) + 1; return false; } if (sp.hit(b, pad)) { st[sp.why] = (st[sp.why] || 0) + 1; return false; } return true; };
    let best: Placed | null = null;
    const lead = (x: number, y: number, r0: number, own: number, dmax = 40, onlyN = false) => {
      const r = r0 + pad * 1.5, f = Math.min(Math.max(h, 14), 28);
      const DS = [0.6, 1, 1.5, 2, 2.6, 3.3, 4, 5, 6, 7.5, 9, 11, 13, 16, 20, 24, 29, 34, 40, 47, 55, 63, 70].filter((q) => q <= dmax).map((q) => q * f), SD: [boolean, number][] = L.near ? DS.flatMap((d) => [[true, d], [false, d]] as [boolean, number][]) : [true, false].flatMap((t) => DS.map((d) => [t, d] as [boolean, number]));
      for (const [strict, d] of SD) for (let k = 0; k < 36; k++) {
        const th = (Math.ceil(k / 2) * 10 * (k % 2 ? 1 : -1)) * Math.PI / 180, ux = Math.cos(th), uy = Math.sin(th);
        for (const sgn of [1, -1]) { const vx = ux * sgn, vy = uy; if (L.side && vx * L.side < 0.2) continue; if (onlyN && vy > -0.3) continue; const he = Math.abs(vx) * w / 2 + Math.abs(vy) * h / 2;
          // try right/left then rotate: th sweeps around both sides
          for (const sh of [0, 0.25, -0.25, 0.45, -0.45]) { const cx = x + vx * (r + d + he) - vy * sh * w, cy = y + vy * (r + d + he) + vx * sh * h, b = mk(cx, cy), a: Placed['a'] = vx > 0.35 ? 'start' : vx < -0.35 ? 'end' : 'middle';
          const q: Pt = [Math.max(b[0], Math.min(b[2], x)), Math.max(b[1], Math.min(b[3], y))], dq = Math.hypot(q[0] - x, q[1] - y) || 1, qq: Pt = [q[0] - (q[0] - x) / dq * pad, q[1] - (q[1] - y) / dq * pad];
          if (ok(b) && sp.leaderOk([x + vx * r0, y + vy * r0], qq, pad * 0.5, own) && (!strict || sp.crossN([x, y], qq, r0 + pad) === 0)) return { id: L.id, box: b, a, lead: [[x, y], qq] as [Pt, Pt] }; } } }
      return null; };
    let zoomClear = (_b: Box) => true;
    if ((L.id === 'Alpine' || L.id === 'hospital') && (L.zoomRange || 1) > 1) {
      // Labels keep their screen size while the map grows within a zoom band.
      const [x, y] = L.at, max = L.zoomRange!, n = 8;
      zoomClear = (b: Box) => {
        for (let i = 1; i <= n; i++) {
          const z = 1 + (max - 1) * i / n;
          const q: Box = [x + (b[0] - x) / z, y + (b[1] - y) / z, x + (b[2] - x) / z, y + (b[3] - y) / z];
          if (sp.hit(q, pad / z)) return false;
        }
        return true;
      };
    }
    if (L.kind === 'point' && L.id === 'Alpine') {
      // Find the closest collision-free position for the town name itself.
      const [x, y] = L.at, min = (L.r || 0) + pad * 1.5, step = Math.max(2, pad / 2);
      const reach = pad * 18;
      const nearest = (w: number, h: number, stacked = false): { p: Placed | null; dist: number } => {
        let p: Placed | null = null, score = Infinity, bestDist = Infinity;
        for (let left = x - w - reach; left <= x + reach; left += step) for (let top = y - h - reach; top <= y + reach; top += step) {
          const b: Box = [left, top, left + w, top + h];
          const qx = Math.max(b[0], Math.min(b[2], x)), qy = Math.max(b[1], Math.min(b[3], y));
          const dist = Math.hypot(qx - x, qy - y);
          if (dist < min || dist > reach) continue;
          const cx = left + w / 2, cy = top + h / 2;
          // Prefer the right and above when distances are similar.
          const cost = dist + (cx < x ? pad * 0.6 : 0) + (cy > y ? pad * 0.6 : 0);
          if (cost >= score || !inF(b) || inMx(b) || sp.hit(b, pad) || !zoomClear(b)) continue;
          if (sp.crossN([x, y], [qx, qy], (L.r || 0) + pad) !== 0) continue;
          const a: Placed['a'] = left >= x ? 'start' : left + w <= x ? 'end' : 'middle';
          p = { id: L.id, box: b, a: stacked && left >= x ? 'start' : a };
          score = cost; bestDist = dist;
        }
        return { p, dist: bestDist };
      };
      best = nearest(w, h).p;
      const first = best;
      if (L.alpineStack) {
        const d = first ? Math.hypot(Math.max(first.box[0] - x, 0, x - first.box[2]), Math.max(first.box[1] - y, 0, y - first.box[3])) : Infinity;
        // On narrow views, put the icons above the name so the name itself can sit beside the town.
        if (d > pad * 5) {
          const alt = nearest(L.alpineStack.w, L.alpineStack.h, true);
          if (alt.p && alt.dist < d) {
            best = alt.p;
            L.w = L.alpineStack.w; L.h = L.alpineStack.h;
            L.alpineStack.use();
          }
        }
      }
    } else if (L.kind === 'point' && L.id === 'hospital' && out.some((p) => p.id === 'Alpine')) {
      const alpine = out.find((p) => p.id === 'Alpine')!, A = alpine.box, [x, y] = L.at;
      const gap = pad * 1.05;
      const candidates: Box[] = [];
      // Keep the hospital information visually attached to the Alpine name where possible.
      for (const align of [0, 0.5, 1]) {
        const ax = A[0] + (A[2] - A[0] - w) * align;
        candidates.push([ax, A[3] + gap, ax + w, A[3] + gap + h]);
        candidates.push([ax, A[1] - gap - h, ax + w, A[1] - gap]);
      }
      let direct = candidates.find((b) => ok(b) && zoomClear(b));
      if (!direct) {
        const step = Math.max(3, pad), reach = pad * 45;
        let score = Infinity;
        for (let left = x - w - reach; left <= x + reach; left += step) for (let top = y - h - reach; top <= y + reach; top += step) {
          const b: Box = [left, top, left + w, top + h];
          const qx = Math.max(b[0], Math.min(b[2], x)), qy = Math.max(b[1], Math.min(b[3], y));
          const dist = Math.hypot(qx - x, qy - y);
          if (dist < (L.r || 0) + pad || dist >= score) continue;
          if (!inF(b) || inMx(b) || sp.hit(b, pad) || !zoomClear(b)) continue;
          const leadEnd: Pt = [qx - (qx - x) / (dist || 1) * pad, qy - (qy - y) / (dist || 1) * pad];
          if (sp.crossN([x, y], leadEnd, (L.r || 0) + pad) !== 0 || !sp.leaderOk([x, y], leadEnd, pad * 0.5, L.own ?? -1)) continue;
          direct = b; score = dist;
        }
      }
      if (direct) {
        // If the hospital block touches the Alpine label, it needs no leader.
        const dx = Math.max(A[0] - direct[2], direct[0] - A[2], 0), dy = Math.max(A[1] - direct[3], direct[1] - A[3], 0);
        const qx = Math.max(direct[0], Math.min(direct[2], x)), qy = Math.max(direct[1], Math.min(direct[3], y)), dist = Math.hypot(qx - x, qy - y) || 1;
        best = { id: L.id, box: direct, a: 'start' };
        if (Math.hypot(dx, dy) > gap + 1 && dist > pad * 4) best.lead = [[x, y], [qx - (qx - x) / dist * pad, qy - (qy - y) / dist * pad]];
      }
    }
    const regularDone = !!best && (L.id === 'Alpine' || L.id === 'hospital');
    if (!regularDone && L.kind === 'point') {
      const [x, y] = L.at, r = (L.r || 0) + pad * 1.5;
      const C: [number, number, Placed['a']][] = [[x + r + w / 2, y, 'start'], [x - r - w / 2, y, 'end'], [x + r * 0.7 + w / 2, y - r * 0.7 - h / 2, 'start'], [x + r * 0.7 + w / 2, y + r * 0.7 + h / 2, 'start'], [x - r * 0.7 - w / 2, y - r * 0.7 - h / 2, 'end'], [x - r * 0.7 - w / 2, y + r * 0.7 + h / 2, 'end'], [x, y - r - h / 2, 'middle'], [x, y + r + h / 2, 'middle']]; if (L.pref === 'n') C.unshift(C.splice(6, 1)[0]); if (L.pref === 'sw') C.unshift(C.splice(5, 1)[0], C.splice(1, 1)[0]);
      if (!L.always) for (const [cx, cy, a] of C) { if (L.side && (a === 'middle' || (a === 'start') !== (L.side > 0))) continue; const b = mk(cx, cy); if (ok(b)) { best = { id: L.id, box: b, a }; break; } }
      if (!best && L.lead !== false) best = (L.pref === 'n' ? lead(x, y, L.r || 0, L.own ?? -1, (L.lmax ?? 12) * 1.5, true) : null) || lead(x, y, L.r || 0, L.own ?? -1, L.lmax ?? (L.lead ? 24 : 12)) || (L.lmax && L.near ? lead(x, y, L.r || 0, L.own ?? -1, L.lmax * 2) : null);
      // relax: the extra keep-out rings after the first (the Mexico ring) are a preference; if nothing fits, place with the border alone
      if (!best && L.relax && L.outside && L.outside.length > 1) { const keep = L.outside; L.outside = keep.slice(0, 1); best = lead(x, y, L.r || 0, L.own ?? -1, L.lmax ?? 12); L.outside = keep; if (best && process.env.RDEBUG) console.log('  relaxed', L.id); }
    } else if (L.kind === 'line') {
      const P = L.path!, seg = P.slice(1).map((q, i) => Math.hypot(q[0] - P[i][0], q[1] - P[i][1])), tot = seg.reduce((s, v) => s + v, 0);
      const at = (t: number): [Pt, Pt] => { let r = t * tot; for (let i = 0; i < seg.length; i++) { if (r <= seg[i]) { const u = r / (seg[i] || 1); return [[P[i][0] + (P[i + 1][0] - P[i][0]) * u, P[i][1] + (P[i + 1][1] - P[i][1]) * u], [(P[i + 1][0] - P[i][0]) / (seg[i] || 1), (P[i + 1][1] - P[i][1]) / (seg[i] || 1)]]; } r -= seg[i]; } return [P.at(-1)!, [1, 0]]; };
      const ts = (tot < w * 2 ? Array.from({ length: 61 }, (_, i) => -1 + i * 0.05) : Array.from({ length: 33 }, (_, i) => 0.04 + i * 0.0287)).sort((a, b) => Math.abs(a - (L.t ?? 0.5)) - Math.abs(b - (L.t ?? 0.5)));
      // text along the road: window of the label's length centred at t, smoothed, read left -> right; text sits beside the road (dy), never on it
      const win = (t: number) => { const n = Math.max(6, Math.ceil(w / (h * 0.5))), Q: Pt[] = []; for (let i = 0; i <= n; i++) { const u = t + (i / n - 0.5) * (w * 1.25) / tot; if (u < -3 || u > 4) return null; if (u < 0 || u > 1) { const e = u < 0 ? 0 : 1, [p0, tg] = at(e === 0 ? 0 : 0.9999); Q.push([p0[0] + tg[0] * (u - e) * tot, p0[1] + tg[1] * (u - e) * tot]); } else Q.push(at(u)[0]); }
        for (let k = 0; k < 10; k++) for (let i = 1; i < Q.length - 1; i++) Q[i] = [(Q[i - 1][0] + 2 * Q[i][0] + Q[i + 1][0]) / 4, (Q[i - 1][1] + 2 * Q[i][1] + Q[i + 1][1]) / 4];
        { const dx = Q.at(-1)![0] - Q[0][0], dy = Q.at(-1)![1] - Q[0][1]; if (Math.abs(dx) < Math.abs(dy) * 0.6 ? dy > 0 : dx < 0) Q.reverse(); } /* L->R; near-vertical: bottom -> top */ return Q; };
      const turn = (Q: Pt[]) => { let s = 0; for (let i = 1; i < Q.length - 1; i++) { const a1 = Math.atan2(Q[i][1] - Q[i - 1][1], Q[i][0] - Q[i - 1][0]), a2 = Math.atan2(Q[i + 1][1] - Q[i][1], Q[i + 1][0] - Q[i][0]); let d = Math.abs(a2 - a1); if (d > Math.PI) d = 2 * Math.PI - d; s += d; } return s; };
      search: for (const lim of [0.5, 0.9, 1.4, 2, 3]) for (const t of ts) { const Q = win(t); if (!Q || turn(Q) > lim) { st.turn = (st.turn || 0) + 1; continue; }
        for (const om of [1, 1.7, 2.6, 3.6, 5, ...(L.far ? [6.5, 8, 10, 12] : [])].filter((q) => !L.tight || q <= 2.6)) for (const sd of [-1, 1]) { if (om > 5 && sd > 0) continue; /* far offsets only above (north) */ // -1 = above (left of the L->R direction), 1 = below
          const off = (h * 0.5 + pad * 1.2) * om, O: Pt[] = Q.map((q, i) => { const a = Q[Math.max(0, i - 1)], b = Q[Math.min(Q.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], m = Math.hypot(dx, dy) || 1; return [q[0] - dy / m * off * sd, q[1] + dx / m * off * sd] as Pt; }); { /* drop folds (an offset curve reverses on tight inner bends), then re-smooth */ const gx = O.at(-1)![0] - O[0][0], gy = O.at(-1)![1] - O[0][1]; const K: Pt[] = [O[0]]; for (const q of O.slice(1)) { const p = K.at(-1)!; if ((q[0] - p[0]) * gx + (q[1] - p[1]) * gy > 0) K.push(q); } for (let it = 0; it < 3; it++) for (let i = 1; i < K.length - 1; i++) K[i] = [(K[i - 1][0] + K[i][0] * 2 + K[i + 1][0]) / 4, (K[i - 1][1] + K[i][1] * 2 + K[i + 1][1]) / 4]; O.length = 0; O.push(...K); } { const ol = O.reduce((q, p, i) => i ? q + Math.hypot(p[0] - O[i - 1][0], p[1] - O[i - 1][1]) : 0, 0); if (O.length < 2) continue; if (ol < w * 1.2) { /* folds removed: extend the ends along their tangents so the whole label fits (boxes below cover the extension) */ const ex = (a: Pt, b: Pt, d: number): Pt => { const m = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [a[0] + (a[0] - b[0]) / m * d, a[1] + (a[1] - b[1]) / m * d]; }, d = (w * 1.2 - ol) / 2, n = Math.max(1, Math.ceil(d / (h * 0.5))); const A = O[0], B = O[1], Y = O.at(-1)!, Z = O.at(-2)!; for (let i = 1; i <= n; i++) { O.unshift(ex(A, B, d * i / n)); O.push(ex(Y, Z, d * i / n)); } } }
          const bs = O.map((q) => [q[0] - h * 0.45, q[1] - h * 0.5, q[0] + h * 0.45, q[1] + h * 0.5] as Box);
          if (bs.every((b) => inF(b) && !inMx(b) && !sp.hit(b, pad * 0.8))) { const bb: Box = [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))]; for (const b of bs) sp.boxes.push(b); best = { id: L.id, box: bb, a: 'middle', tp: O, side: 0, noBox: true } /* the text runs on the offset curve itself (a big dy on a bend squeezes or spreads glyphs) */; break search; }
          else { const k = 'p:' + (bs.find((b) => !inF(b)) ? 'frame' : (bs.some((b) => sp.hit(b, pad * 0.5)), sp.why)); st[k] = (st[k] || 0) + 1; } } }
      if (0) for (const t of ts.filter((t) => t >= 0 && t <= 1)) { const [[px, py]] = at(t); best = lead(px, py, 0, -1, 9); if (best) break; } // (disabled: road labels never use leaders)
    } else {
      const [x, y] = L.at, R = (L.R ?? 4 * h) * 1.8, st = Math.max(4, h * 0.35), C: [number, number][] = [];
      for (let i = -R; i <= R; i += st) for (let j = -R; j <= R; j += st) if (i * i + j * j <= R * R) C.push([x + i, y + j]);
      C.sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y));
      for (const pass of [0, 1]) { if (best || (pass && !L.inside)) break; for (const [cx, cy] of C) { const b = mk(cx, cy); if (ok(b) && !(L.domain && crosses([x, y], [cx, cy], L.domain)) && !(L.inside && !L.inside.some((r) => [[cx, cy], [b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].every((q) => pip(q as Pt, r))))) { best = { id: L.id, box: b, a: 'middle' }; break; } } }
    }
    if (!best && process.env.RDEBUG) console.log('  fail', L.id, L.path ? JSON.stringify([L.path[0], L.path.at(-1), L.path.length].map((q: any) => Array.isArray(q) ? q.map(Math.round) : q)) : '', JSON.stringify(L.at), JSON.stringify(frame), JSON.stringify(st), Math.round(L.w), Math.round(L.h));
    if (!best) { if (!L.req) continue; const b = L.kind === 'point' ? mk(L.at[0] + (L.r || 0) + pad + w / 2, L.at[1]) : mk(L.at[0], L.at[1]); best = { id: L.id, box: b, a: L.kind === 'point' ? 'start' : 'middle', forced: true }; }
    if (!best.noBox) sp.boxes.push(best.box); if (best.lead) sp.seg(best.lead[0], best.lead[1]);
    if (L.grp) (best as any).grp = L.grp; out.push(best);
  }
  return out;
}

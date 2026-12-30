type LL = number[];
type XY = [number, number];
const R = 6371008.8, rad = Math.PI / 180;
const xy = (q: LL): XY => [q[0] * rad * R * Math.cos(29.4 * rad), q[1] * rad * R];
const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function prepare(coords: LL[], miles?: number[]) {
  const p = coords.map(xy), m = [0];
  for (let i = 1; i < p.length; i++) m.push(miles ? miles[i] * 1609.344 : m[i - 1] + dist(p[i - 1], p[i]));
  return { p, m };
}
type Line = ReturnType<typeof prepare>;
function at(l: Line, m: number): XY {
  if (m <= 0) return l.p[0];
  let lo = 1, hi = l.m.length - 1;
  if (m >= l.m[hi]) return l.p[hi];
  while (lo < hi) { const mid = (lo + hi) >> 1; if (l.m[mid] < m) lo = mid + 1; else hi = mid; }
  const a = l.p[lo - 1], b = l.p[lo], t = (m - l.m[lo - 1]) / ((l.m[lo] - l.m[lo - 1]) || 1);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
function project(q: XY, l: Line, from = 0, to = Infinity, progress = 0) {
  let best = { d: Infinity, m: 0, score: Infinity };
  for (let i = 1; i < l.p.length; i++) {
    if (l.m[i] < from || l.m[i - 1] > to) continue;
    const a = l.p[i - 1], b = l.p[i], dx = b[0] - a[0], dy = b[1] - a[1], ll = dx * dx + dy * dy;
    const length = l.m[i] - l.m[i - 1];
    if (!length) continue;
    const low = Math.max(0, (from - l.m[i - 1]) / length), high = Math.min(1, (to - l.m[i - 1]) / length);
    if (low > high) continue;
    const t = Math.max(low, Math.min(high, ll ? ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / ll : 0));
    const d = Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy);
    const m = l.m[i - 1] + t * length;
    const score = d + Math.abs(m - progress) * .02;
    if (score < best.score) best = { d, m, score };
  }
  return best;
}

/** Follow an ordered segment from its defined start, in its defined direction.
 * A later visit that approaches only part of the geometry, or travels alongside it, does not start a traversal. */
export function orderedTraversal(course: LL[], miles: number[], segment: LL[]): number[][] {
  if (course.length < 2 || segment.length < 2) return [];
  const c = prepare(course, miles), s = prepare(segment);
  const total = c.m.at(-1)!, length = s.m.at(-1)!;
  const step = 10;
  const samples: number[] = [];
  for (let m = 0; m < total; m += step) samples.push(m);
  samples.push(total);
  const result: number[][] = [];

  for (let i = 0; i < samples.length; i++) {
    const m = samples[i], p = at(c, m);
    const d = dist(p, s.p[0]);
    if (d > 35) continue;
    const prev = dist(at(c, Math.max(0, m - step)), s.p[0]), next = dist(at(c, Math.min(total, m + step)), s.p[0]);
    if ((i > 0 && prev < d) || (i < samples.length - 1 && next < d)) continue;

    // The course must leave the starting endpoint along the first part of this segment.
    const ahead = project(at(c, Math.min(total, m + 80)), s, 25, 160, 80);
    if (ahead.d > 25) continue;

    let progress = 0, first = m, last = m;
    let j = i + 1;
    for (; j < samples.length; j++) {
      const cm = samples[j], q = at(c, cm);
      const travelled = cm - last;
      const hit = project(q, s, Math.max(0, progress - 20), Math.min(length, progress + Math.max(100, travelled * 2)), progress + travelled);
      if (hit.d > 30) break;
      // Reversing along the segment ends this traversal.
      if (hit.m < progress - 15) break;
      if (hit.m >= progress) progress = hit.m;
      last = cm;
      if (progress >= length - 5 || dist(q, s.p.at(-1)!) <= 8) { j++; break; }
    }
    if (progress >= 160) {
      // Snap the far end when the course reaches the defined destination.
      if (dist(at(c, last), s.p.at(-1)!) < 30 && progress > length - 50) {
        let best = last, bd = Infinity;
        for (let z = Math.max(first, last - 30); z <= Math.min(total, last + 30); z += 2) {
          const dz = dist(at(c, z), s.p.at(-1)!);
          if (dz < bd) { bd = dz; best = z; }
        }
        last = best;
      }
      result.push([+(first / 1609.344).toFixed(3), +(last / 1609.344).toFixed(3)]);
      i = Math.max(i, j - 1);
    }
  }
  return result;
}

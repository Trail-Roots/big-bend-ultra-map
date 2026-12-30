
import { leaderLine } from './lib/util';

type B = { x0: number; y0: number; x1: number; y1: number };
const NS = 'http://www.w3.org/2000/svg';
const overlap = (a: B, b: B, pad = 3) =>
  Math.max(0, Math.min(a.x1, b.x1 + pad) - Math.max(a.x0, b.x0 - pad)) *
  Math.max(0, Math.min(a.y1, b.y1 + pad) - Math.max(a.y0, b.y0 - pad));

function swapRoutes(svg: SVGSVGElement) {
  const access = svg.querySelector<SVGGElement>('g.layer[data-layer="access"]');
  const store = svg.querySelector<SVGGElement>('g.sweeproutes');
  if (!access || !store) return;
  const a = [...access.childNodes], b = [...store.childNodes];
  access.replaceChildren(...b);
  store.replaceChildren(...a);
  access.classList.toggle('flow-routes');
}

/** Remove web-only Flow artwork from station-map copies, restoring the normal course. */
export function restoreStationMap(svg: SVGSVGElement) {
  if (svg.querySelector('g.layer[data-layer="access"].flow-routes')) swapRoutes(svg);
  svg.querySelectorAll('[mask="url(#sweep-route-mask)"]').forEach(e => e.removeAttribute('mask'));
  svg.querySelectorAll('g.sweeproutes, g.sweeplayer, #sweep-route-mask, #sweep-course-data').forEach(e => e.remove());
}

function maskRoads(svg: SVGSVGElement, on: boolean) {
  svg.querySelectorAll('g.layer[data-layer="roads"], g.layer[data-layer="courses"], g.layer[data-layer="region"] g.rg-lines').forEach(e => {
    if (on) { if (e.getAttribute('mask') !== 'url(#sweep-route-mask)') e.setAttribute('mask', 'url(#sweep-route-mask)'); }
    else e.removeAttribute('mask');
  });
}

/** Place segment labels around their anchors, avoiding the map's other labels and markers. */
export function placeSegmentLabels(svg: SVGSVGElement) {
  if (!svg.classList.contains('mainmap') || !document.documentElement.classList.contains('sweepview')) return;
  const layer = svg.querySelector<SVGGElement>('g.sweeplayer'), zv = svg.querySelector<SVGGElement>('g.zv');
  if (!layer || !zv || layer.style.display === 'none') return;
  const sm = svg.getScreenCTM(), zm = zv.getScreenCTM();
  if (!sm || !zm) return;
  const inv = sm.inverse(), local = zm.inverse();
  const point = (x: number, y: number, m: DOMMatrix) => new DOMPoint(x, y).matrixTransform(m);
  const rect = (e: Element): B => {
    const r = e.getBoundingClientRect();
    const p = point(r.left, r.top, inv), q = point(r.right, r.bottom, inv);
    return { x0: p.x, y0: p.y, x1: q.x, y1: q.y };
  };
  const visible = (e: Element) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
  };
  const obstacles: B[] = [];
  svg.querySelectorAll('g.zv text').forEach(t => {
    if (layer.contains(t) || !visible(t)) return;
    obstacles.push(rect(t));
  });
  svg.querySelectorAll('g.layer[data-layer="stations"] g.marker, g.layer[data-layer="pois"] use.marker').forEach(e => {
    if (visible(e)) obstacles.push(rect(e));
  });
  svg.querySelectorAll('g.legend, g.scalebar, g.north, image.maplogo').forEach(e => {
    if (visible(e)) obstacles.push(rect(e));
  });
  // The on-screen zoom controls sit over the map.
  svg.parentElement?.querySelectorAll('.zctl button').forEach(e => { if (visible(e)) obstacles.push(rect(e)); });

  // The clock badge can be hidden until scrubbing starts; reserve its space either way.
  svg.parentElement?.querySelectorAll<HTMLElement>('.daynight').forEach(e => {
    const display = e.style.display, content = e.textContent;
    if (display === 'none') { e.style.display = ''; if (!content) e.textContent = '☀ 12:00p · daylight · 65°F'; }
    if (visible(e)) obstacles.push(rect(e));
    e.style.display = display; if (display === 'none') e.textContent = content;
  });

  const vb = svg.viewBox.baseVal;
  const labels = [...layer.querySelectorAll<SVGGElement>('g.swbadge')];
  const fixedObstacles = obstacles.slice();
  let totalCollisions = 0;
  const run = (ordered: SVGGElement[]) => {
  obstacles.length = 0; obstacles.push(...fixedObstacles);
  totalCollisions = 0;
  for (const g of ordered) {
    const body = g.querySelector<SVGGElement>('g.swtext')!;
    const ax = +g.dataset.ax!, ay = +g.dataset.ay!;
    const base = zm; 
    const anchor = point(ax, ay, base);
    const A = point(anchor.x, anchor.y, inv);

    // Local label geometry, centred on its anchor.
    let localBox: B | null = null;
    body.querySelectorAll<SVGGraphicsElement>('text, .sweep-closed circle').forEach(e => {
      let q: B;
      if (e.tagName === 'circle') {
        const cx = +e.getAttribute('cx')!, cy = +e.getAttribute('cy')!, r = +e.getAttribute('r')! + 2;
        q = { x0: cx - r - ax, y0: cy - r - ay, x1: cx + r - ax, y1: cy + r - ay };
      } else {
        const b = e.getBBox();
        q = { x0: b.x - ax, y0: b.y - ay, x1: b.x + b.width - ax, y1: b.y + b.height - ay };
      }
      if (!localBox) localBox = q;
      else localBox = { x0: Math.min(localBox.x0, q.x0), y0: Math.min(localBox.y0, q.y0), x1: Math.max(localBox.x1, q.x1), y1: Math.max(localBox.y1, q.y1) };
    });
    if (!localBox) continue;
    const L: B = localBox, w = L.x1 - L.x0, h = L.y1 - L.y0;
    const [px, py] = (g.dataset.dir || '1,-1').split(',').map(Number);
    const preferred = Math.atan2(py, px);
    type Candidate = { dx: number; dy: number; box: B; end: [number, number] };
    const anchors: [number, number][] = [[ax, ay], ...(g.dataset.anchors || '').split(' ').filter(Boolean).map(q => q.split(',').map(Number) as [number, number])];
    let best: Candidate | null = null, bestScore = Infinity;
    for (let ai = 0; ai < anchors.length; ai++) {
      const [gx, gy] = anchors[ai];
      const G = point(point(gx, gy, zm).x, point(gx, gy, zm).y, inv);
      // Alternate anchors outside the viewport are less useful when zoomed in.
      if (ai > 0 && (G.x < 0 || G.y < 0 || G.x > vb.width || G.y > vb.height)) continue;
      for (const gap of [18, 32, 50, 72, 100, 135, 175, 220, 270]) {
        for (let i = 0; i < 16; i++) {
          const angle = preferred + i * Math.PI / 8;
          const ux = Math.cos(angle), uy = Math.sin(angle);
          const reach = Math.abs(ux) * w / 2 + Math.abs(uy) * h / 2 + gap;
          const cx = G.x + ux * reach, cy = G.y + uy * reach;
          const box = { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
          const area = w * h;
          const inside = Math.max(0, Math.min(box.x1, vb.x + vb.width - 6) - Math.max(box.x0, vb.x + 6)) *
            Math.max(0, Math.min(box.y1, vb.y + vb.height - 6) - Math.max(box.y0, vb.y + 6));
          let score = gap + Math.abs(Math.atan2(Math.sin(angle - preferred), Math.cos(angle - preferred))) * 9 + (ai ? 25 + Math.hypot(G.x - A.x, G.y - A.y) * .08 : 0);
          if (score >= bestScore) continue;
          if (G.x >= 0 && G.x <= vb.width && G.y >= 0 && G.y <= vb.height) score += (area - inside) / area * 10000;
          for (const o of obstacles) {
            const ov = overlap(box, o);
            if (ov > 0) score += 1000 + ov / area * 3000;
            if (score >= bestScore) break;
          }
          if (score < bestScore) {
            bestScore = score;
            best = { dx: box.x0 - L.x0 - A.x, dy: box.y0 - L.y0 - A.y, box, end: [ax + G.x - A.x, ay + G.y - A.y] };
          }
        }
        if (ai === 0 && bestScore < 110) break;
      }
      if (bestScore < 180) break;
    }
    if (!best) continue;
    for (const o of obstacles) { const ov = overlap(best.box, o, 0); if (ov > 0) totalCollisions += ov; }
    obstacles.push(best.box);
    body.setAttribute('transform', 'translate(' + best.dx.toFixed(1) + ' ' + best.dy.toFixed(1) + ')');

    // Leader from the nearest edge of the text to the segment anchor.
    const text: B = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    body.querySelectorAll<SVGTextElement>('text').forEach(t => {
      const b = t.getBBox();
      text.x0 = Math.min(text.x0, b.x + best!.dx); text.x1 = Math.max(text.x1, b.x + b.width + best!.dx);
      text.y0 = Math.min(text.y0, b.y + best!.dy); text.y1 = Math.max(text.y1, b.y + b.height + best!.dy);
    });
    const [ex, ey] = best.end;
    const x = Math.max(text.x0, Math.min(ex, text.x1)), y = Math.max(text.y0, Math.min(ey, text.y1));
    g.querySelector('path.leader')?.remove();
    const markup = leaderLine(x, y, ex, ey, 0, 0);
    if (markup) {
      const d = markup.match(/\sd="([^"]*)"/)?.[1];
      const p = document.createElementNS(NS, 'path');
      for (const m of markup.matchAll(/([\w-]+)="([^"]*)"/g)) p.setAttribute(m[1], m[2]);
      if (d) g.insertBefore(p, g.firstChild);
    }
    void local; void anchor;
  }
  };
  const snapshot = () => labels.map(g => ({
    transform: g.querySelector('g.swtext')!.getAttribute('transform'),
    leader: g.querySelector('path.leader')?.cloneNode(true) as Element | null
  }));
  run(labels);
  if (totalCollisions > 0) {
    let bestTotal = totalCollisions, bestSnapshot = snapshot();
    // Southern and central labels compete for the same space; try other placement orders.
    const orders = [[...labels].reverse(), [...labels].sort((a, b) => +b.dataset.ay! - +a.dataset.ay!), [...labels].sort((a, b) => +a.dataset.ay! - +b.dataset.ay!)];
    for (const order of orders) {
      run(order);
      if (totalCollisions < bestTotal) { bestTotal = totalCollisions; bestSnapshot = snapshot(); }
      if (!bestTotal) break;
    }
    labels.forEach((g, i) => {
      const v = bestSnapshot[i];
      if (v.transform !== null) g.querySelector('g.swtext')!.setAttribute('transform', v.transform);
      g.querySelector('path.leader')?.remove();
      if (v.leader) g.insertBefore(v.leader, g.firstChild);
    });
  }
}

export function applyFlowView(on: boolean) {
  document.querySelectorAll<SVGSVGElement>('svg.mainmap').forEach(svg => {
    const access = svg.querySelector('g.layer[data-layer="access"]');
    if (access && access.classList.contains('flow-routes') !== on) swapRoutes(svg);
    maskRoads(svg, on);
    svg.querySelectorAll<SVGGElement>('g.sweeplayer').forEach(g => { g.style.display = on ? '' : 'none'; });
    if (on) placeSegmentLabels(svg);
    if (!(svg as any).__flowBound) {
      (svg as any).__flowBound = true;
      svg.addEventListener('zoomchange', () => {
        const active = document.documentElement.classList.contains('sweepview') && !!svg.querySelector('g.layer[data-layer="access"].flow-routes');
        maskRoads(svg, active);
        if (active) placeSegmentLabels(svg);
      });
    }
  });
}

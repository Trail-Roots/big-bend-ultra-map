// Lay out only the generated PDF's Flow page: two tall charts on a portrait sheet.
export function fitPrintedFlow() {
  const page = document.querySelector<HTMLElement>('.sec-timeline .tlpage');
  const prof = page?.querySelector<SVGSVGElement>('.tl-flowprof svg.profile');
  const tl = page?.querySelector<SVGSVGElement>('#tl-body svg.timeline');
  if (!page || !prof || !tl) throw new Error('[pdf] Flow page charts missing');
  const NS = 'http://www.w3.org/2000/svg';
  type B = [number, number, number, number];
  const n = (e: Element, a: string) => Number(e.getAttribute(a) || 0);
  const set = (e: Element, a: string, v: number) => e.setAttribute(a, String(Math.round(v * 1000) / 1000));
  const visible = (e: Element) => {
    for (let c: Element | null = e; c && c !== page; c = c.parentElement) if (getComputedStyle(c).display === 'none') return false;
    return true;
  };
  const head = page.querySelector<HTMLElement>(':scope > .tl-head')!, note = page.querySelector<HTMLElement>(':scope > .tl-note')!;
  const wrap = prof.parentElement!;
  const pr = page.getBoundingClientRect();
  const used = Math.max(head.getBoundingClientRect().bottom, note.getBoundingClientRect().bottom) - pr.top;
  const gap = 12;
  const remaining = pr.height - used - 10 - gap - 1;
  const width = page.getBoundingClientRect().width;
  const pHeight = Math.min(Math.floor(remaining * 0.49), Math.round(width * 0.45)) /* wide, shallow proportions of the website profile */, tHeight = Math.floor(remaining - pHeight);
  wrap.style.margin = '10px 0 ' + gap + 'px';
  wrap.style.width = '100%';

  const mapPath = (d: string, X: (x: number) => number, Y: (y: number) => number, sy = 1) => {
    const tokens = d.match(/[A-Za-z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
    let out = '', i = 0, cmd = '';
    const counts: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, v: 1, h: 1 };
    while (i < tokens.length) {
      if (/[A-Za-z]/.test(tokens[i])) {
        cmd = tokens[i++];
        if (/[Zz]/.test(cmd)) { out += cmd; continue; }
      }
      const c = counts[cmd];
      if (!c) throw new Error('[pdf] unsupported Flow path command ' + cmd);
      const v = tokens.slice(i, i + c).map(Number); i += c;
      if (cmd === 'M' || cmd === 'L') out += cmd + +(X(v[0]).toFixed(2)) + ',' + +(Y(v[1]).toFixed(2));
      else if (cmd === 'H') out += 'H' + +(X(v[0]).toFixed(2));
      else if (cmd === 'V') out += 'V' + +(Y(v[0]).toFixed(2));
      else if (cmd === 'v') out += 'v' + +((v[0] * sy).toFixed(2));
      else if (cmd === 'h') out += 'h' + v[0];
      if (cmd === 'M') cmd = 'L';
    }
    return out;
  };

  // Elevation profile
  {
    const vb = prof.viewBox.baseVal, W = vb.width;
    const NH = W * pHeight / width;
    prof.style.height = pHeight + 'px';
    prof.style.width = '100%';
    prof.setAttribute('preserveAspectRatio', 'none');
    prof.setAttribute('viewBox', '0 0 ' + W + ' ' + NH);

    const body = prof.querySelector<SVGGElement>(':scope > g.pbody')!, fp = prof.querySelector<SVGGElement>(':scope > g.flowprof')!;
    const dist = [...body.querySelectorAll<SVGTextElement>(':scope > text.dist')];
    const ticks = [...body.children].filter(e => e.tagName === 'path' && /^M[-\d.]+,[-\d.]+v/.test(e.getAttribute('d') || ''));
    const axisY = ticks.length ? Number((ticks[0].getAttribute('d') || '').match(/^M[-\d.]+,([-\d.]+)/)![1]) : n(dist[0], 'y') - 10;

    type Lab = { el: SVGElement; rect: SVGRectElement | null; text: SVGTextElement; ax: number; ay: number; above: boolean };
    const linesBefore = [...fp.querySelectorAll<SVGPathElement>('path.fseg')];
    const parse = (d: string) => {
      const v = (d.match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || []).map(Number);
      const out: number[][] = [];
      for (let i = 0; i + 1 < v.length; i += 2) out.push([v[i], v[i + 1]]);
      return out;
    };
    const oldLeaders = [...fp.querySelectorAll<SVGLineElement>('line.fseglead')];
    const labs: Lab[] = [];
    const labelEls = [...fp.querySelectorAll<SVGElement>('.fseglab, text.f20klab')];
    for (const el of labelEls) {
      const rect = el.querySelector<SVGRectElement>('rect');
      const text = (rect ? el.querySelector('text')! : el) as SVGTextElement;
      const x = n(text, 'x'), cy = n(text, 'y') - .5;
      const leader = oldLeaders.find(l => Math.abs(n(l, 'x1') - x) < .15);
      let ay = NaN;
      if (leader) {
        const y1 = n(leader, 'y1'), y2 = n(leader, 'y2');
        ay = Math.abs(y1 - cy) > Math.abs(y2 - cy) ? y1 : y2;
      } else {
        const code = el.getAttribute('data-seg');
        const candidates = linesBefore.filter(p => code ? p.dataset.seg === code : p.classList.contains('f20kbranch'));
        let best = Infinity;
        for (const p of candidates) {
          const pts = parse(p.getAttribute('d') || '');
          for (let j = 1; j < pts.length; j++) {
            const a = pts[j - 1], b = pts[j];
            if (x < Math.min(a[0], b[0]) - .2 || x > Math.max(a[0], b[0]) + .2) continue;
            const t = b[0] === a[0] ? 0 : Math.max(0, Math.min(1, (x - a[0]) / (b[0] - a[0])));
            const y = a[1] + t * (b[1] - a[1]);
            if (Math.abs(y - cy) < best) { best = Math.abs(y - cy); ay = y; }
          }
        }
      }
      if (!Number.isFinite(ay)) throw new Error('[pdf] Flow label anchor missing: ' + text.textContent);
      labs.push({ el, rect, text, ax: x, ay, above: cy < ay });
    }

    // Use the horizontal space inside the existing axis margins while leaving room for enlarged elevation labels.
    const top = 4, bottom = NH - 42;
    const sourceTop = Number(prof.dataset.trim || 0);
    const ky = (bottom - top) / (axisY - sourceTop);
    const Y = (y: number) => top + (y - sourceTop) * ky;
    // Keep the left margin aligned with the elevation labels and extend the plotted course a little toward the right edge.
    const firstX = dist.length ? n(dist[0], 'x') : 0;
    const bodyXs = linesBefore.flatMap(p => { const ps = parse(p.getAttribute('d') || ''); return ps.length ? [ps[0][0], ps[ps.length - 1][0]] : []; });
    const lastX = Math.max(...bodyXs, firstX + 1);
    const newFirst = Math.max(firstX, 99), newLast = W - 22;
    const kx = (newLast - newFirst) / (lastX - firstX);
    const X = (x: number) => x <= 0 ? 0 : x >= W - .2 ? W : newFirst + (x - firstX) * kx;

    // Grid and axis span the full chart; curve coordinates use the same horizontal mapping as all ticks.
    for (const e of [...body.children]) {
      if (e.matches('.plegend,.plgbg,.ln.prof,.fp-other')) { e.remove(); continue; }
      if (e.matches('g.pcall')) continue;
      if (e.tagName === 'rect') {
        set(e, 'y', 0); set(e, 'height', bottom); set(e, 'width', W);
      } else if (e.tagName === 'path') {
        const d = e.getAttribute('d') || '';
        if (/^M0,/.test(d)) {
          e.setAttribute('d', mapPath(d, x => x, Y, ky));
        } else {
          e.setAttribute('d', mapPath(d, X, Y, /^M[-\d.]+,[-\d.]+v/.test(d) ? 1 : ky));
        }
      } else if (e.tagName === 'circle') {
        set(e, 'cx', X(n(e, 'cx'))); set(e, 'cy', Y(n(e, 'cy')));
      } else if (e.tagName === 'text') {
        if (e.classList.contains('yax')) {
          set(e, 'y', Y(n(e, 'y') + 6) - 7);
          set(e, 'font-size', 24);
        } else if (e.classList.contains('dist')) {
          set(e, 'x', X(n(e, 'x'))); set(e, 'y', bottom + 10); set(e, 'font-size', 24);
        }
      } else if (e.classList.contains('f20k')) {
        for (const p of e.querySelectorAll('path')) p.setAttribute('d', mapPath(p.getAttribute('d') || '', X, Y, ky));
      }
    }

    const obstacles: B[] = [];
    for (const g of body.querySelectorAll<SVGGElement>('g.pcall')) {
      const m = g.querySelector<SVGGElement>('g.marker')!;
      const tr = (m.getAttribute('transform') || '').match(/translate\(([-\d.]+)[ ,]+([-\d.]+)\)/);
      if (!tr) continue;
      const x = +tr[1], y = +tr[2];
      // Station leaders were mapped with the curve; enlarge each station marker uniformly around its own centre.
      const k = 1.3;
      m.setAttribute('transform', 'translate(' + X(x) + ' ' + Y(y) + ') scale(' + k + ')');
    }
    // Ends of station leaders must meet their enlarged markers.
    for (const g of body.querySelectorAll<SVGGElement>('g.pcall')) {
      const m = g.querySelector<SVGGElement>('g.marker')!;
      const tr = (m.getAttribute('transform') || '').match(/translate\(([-\d.]+) ([-\d.]+)\)/)!;
      const x = +tr[1], y = +tr[2];
      const r = m.querySelector('use[href="#mk-ring"]') ? 12.5 * 1.3 : 8.85 * 1.3;
      obstacles.push([x - r, y - r, x + r, y + r]);
    }

    for (const e of [...fp.children]) {
      if (e.matches('path.fseg')) e.setAttribute('d', mapPath(e.getAttribute('d') || '', X, Y, ky));
      else if (e.matches('g.f20k')) for (const p of e.querySelectorAll('path')) p.setAttribute('d', mapPath(p.getAttribute('d') || '', X, Y, ky));
      else if (e.matches('g.fj')) for (const c of e.querySelectorAll('circle')) { set(c, 'cx', X(n(c, 'cx'))); set(c, 'cy', Y(n(c, 'cy'))); }
    }

    for (const t of body.querySelectorAll<SVGTextElement>('text.yax,text.dist')) {
      const b = t.getBBox(); obstacles.push([b.x, b.y, b.x + b.width, b.y + b.height]);
    }
    for (const l of body.querySelectorAll<SVGPathElement>(':scope > path.leader')) {
      const b = l.getBBox(); obstacles.push([b.x - 1, b.y, b.x + b.width + 1, b.y + b.height]);
    }
    for (const c of fp.querySelectorAll<SVGCircleElement>('g.fj circle:not(.fj-hit)')) {
      const x = n(c, 'cx'), y = n(c, 'cy'); obstacles.push([x - 4, y - 4, x + 4, y + 4]);
    }
    oldLeaders.forEach(l => l.remove());
    const lines = linesBefore.map(p => parse(p.getAttribute('d') || ''));
    const hit = (a: B, b: B, pad = 0) => a[0] - pad < b[2] && a[2] + pad > b[0] && a[1] - pad < b[3] && a[3] + pad > b[1];
    const cuts = (a: number[], b: number[], r: B) => {
      let t0 = 0, t1 = 1; const dx = b[0] - a[0], dy = b[1] - a[1];
      const p = [-dx, dx, -dy, dy], q = [a[0] - r[0], r[2] - a[0], a[1] - r[1], r[3] - a[1]];
      for (let k = 0; k < 4; k++) {
        if (p[k] === 0) { if (q[k] < 0) return false; }
        else { const t = q[k] / p[k]; if (p[k] < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; } }
      }
      return t0 <= t1;
    };
    const lineHits = (b: B) => {
      const r: B = [b[0] - 5, b[1] - 5, b[2] + 5, b[3] + 5];
      return lines.some(P => P.some((z, i) => {
        if (!i) return false; const a = P[i - 1];
        if (Math.max(a[0], z[0]) < r[0] || Math.min(a[0], z[0]) > r[2] || Math.max(a[1], z[1]) < r[1] || Math.min(a[1], z[1]) > r[3]) return false;
        return cuts(a, z, r);
      }));
    };

    const k = 1.3;
    for (const l of labs) { l.ax = X(l.ax); l.ay = Y(l.ay); }
    type Placed = { l: Lab; x: number; y: number; b: B; lead: B | null };
    const place = (order: number[]): Placed[] | number => {
      const res: Placed[] = [];
      for (let oi = 0; oi < order.length; oi++) {
        const l = labs[order[oi]];
        const w = (l.rect ? n(l.rect, 'width') : 29) * k, h = (l.rect ? n(l.rect, 'height') : 16) * k;
        let found: Placed | null = null;
        // Prefer the original staggered placement directly above or below the segment.
        // In crowded stretches, try nearby horizontal offsets without overlapping other labels.
        const offsets = [0, -12, 12, -24, 24, -36, 36, -48, 48, -60, 60, -72, 72];
        for (const offset of offsets) {
          const x = Math.max(w / 2 + 2, Math.min(W - w / 2 - 2, l.ax + offset));
          const tiers: number[] = [];
          for (let y = l.ay - h / 2 - 9; y - h / 2 >= 2; y -= 2) tiers.push(y);
          for (let y = l.ay + h / 2 + 9; y + h / 2 <= bottom - 3; y += 2) tiers.push(y);
          for (const y of tiers) {
            const b: B = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
            if (obstacles.some(o => hit(b, o, 3)) || lineHits(b)) continue;
            if (res.some(p => hit(b, p.b, 5) || (p.lead && hit(b, p.lead, 2)))) continue;
            const edge = y < l.ay ? b[3] + 1 : b[1] - 1;
            const lead: B | null = (offset !== 0 || Math.abs(y - l.ay) > h / 2 + 11)
              ? [Math.min(l.ax, x) - .5, Math.min(edge, l.ay), Math.max(l.ax, x) + .5, Math.max(edge, l.ay)] : null;
            if (lead && (res.some(p => hit(lead, p.b, 2)) || obstacles.some(o => o[2] - o[0] > 12 && hit(lead, o, 1)))) continue;
            found = { l, x, y, b, lead }; break;
          }
          if (found) break;
        }
        if (!found) return oi;
        res.push(found);
      }
      return res;
    };
    const order = labs.map((_, i) => i).sort((a, b) => labs[a].ay - labs[b].ay || labs[a].ax - labs[b].ax);
    let result = place(order);
    for (let i = 0; typeof result === 'number' && i < 80; i++) { const [g] = order.splice(result, 1); order.unshift(g); result = place(order); }
    if (typeof result === 'number') throw new Error('[pdf] no clear spot for Flow label ' + labs[order[result]].text.textContent);
    const firstLabel = fp.querySelector('.fseglab,.f20klab');
    for (const p of result) {
      const l = p.l;
      set(l.text, 'x', p.x); set(l.text, 'y', p.y + .5); set(l.text, 'font-size', n(l.text, 'font-size') * k);
      if (l.rect) {
        set(l.rect, 'x', p.b[0]); set(l.rect, 'y', p.b[1]); set(l.rect, 'width', p.b[2] - p.b[0]); set(l.rect, 'height', p.b[3] - p.b[1]);
        set(l.rect, 'rx', (p.b[3] - p.b[1]) / 2);
      }
      if (p.lead) {
        const line = document.createElementNS(NS, 'line');
        line.setAttribute('class', 'fseglead');
        const edge = p.y < l.ay ? p.b[3] + 1 : p.b[1] - 1;
        set(line, 'x1', l.ax); set(line, 'x2', p.x); set(line, 'y1', l.ay); set(line, 'y2', edge);
        line.setAttribute('stroke', '#666666'); line.setAttribute('stroke-width', '0.9');
        fp.insertBefore(line, firstLabel);
      }
    }
    for (const e of [...prof.children]) if (e.matches('g.hov')) e.remove();
  }

  // Runner flow chart: remove unused footer and internal gaps, then distribute the height across its two parts.
  {
    const W = tl.viewBox.baseVal.width, oldH = tl.viewBox.baseVal.height;
    const NH = W * tHeight / width;
    tl.style.width = '100%'; tl.style.height = tHeight + 'px'; tl.style.maxHeight = 'none'; tl.style.margin = '0';
    tl.setAttribute('preserveAspectRatio', 'none');
    tl.setAttribute('viewBox', '0 0 ' + W + ' ' + NH);

    const sTop = n(tl, 'data-stop'), sBot = n(tl, 'data-sbot'), sr = n(tl, 'data-sr');
    const caps = [...tl.querySelectorAll<SVGTextElement>(':scope > text.tlcap')];
    const vTop = n(caps[1], 'y') - 8;
    const basePath = [...tl.children].find(e => e.tagName === 'path' && /^M[-\d.]+,[-\d.]+H/.test(e.getAttribute('d') || ''))!;
    const base = Number((basePath.getAttribute('d') || '').match(/^M[-\d.]+,([-\d.]+)/)![1]);
    const AX = 34;
    const newAX = 44, newS = 82;
    const newBase = NH - 64;
    const gapH = 42;
    const available = newBase - newS - gapH;
    const stationH = available * .59;
    const newSB = newS + stationH, newV = newSB + gapH;
    const anchors: number[][] = [
      [0, 0], [AX, newAX], [sTop, newS], [sBot, newSB], [vTop, newV],
      [vTop + 30, newV + 30], [base, newBase], [oldH, NH]
    ];
    const Y = (y: number) => {
      for (let i = 1; i < anchors.length; i++) {
        const a = anchors[i - 1], b = anchors[i];
        if (y <= b[0] || i === anchors.length - 1) return a[1] + (y - a[0]) * (b[1] - a[1]) / (b[0] - a[0]);
      }
      return y;
    };
    const rx = n(tl, 'data-rx') || W - 8;
    const sk = W / (rx + 2);
    const X = (x: number) => x <= 2 ? x : x * sk;

    for (const e of [...tl.children]) {
      if (e.matches('defs,.tlcursor,.tldata')) continue;
      if (e.tagName === 'rect') {
        set(e, 'height', NH);
        if (e.classList.contains('sky')) set(e, 'width', X(n(e, 'x') + n(e, 'width')) - n(e, 'x'));
      } else if (e.tagName === 'path') {
        e.setAttribute('d', mapPath(e.getAttribute('d') || '', X, Y));
      } else if (e.tagName === 'text') {
        if (e.classList.contains('tlcap')) {
          set(e, 'y', e === caps[0] ? newS - 10 : newV + 5);
          set(e, 'font-size', 20);
        } else {
          set(e, 'x', X(n(e, 'x'))); set(e, 'y', 30); set(e, 'font-size', n(e, 'font-size') * 1.3);
          if (e.hasAttribute('dx')) set(e, 'dx', n(e, 'dx') * 1.3);
        }
      } else if (e.matches('.temps')) {
        for (const t of e.querySelectorAll('text')) {
          set(t, 'x', X(n(t, 'x'))); set(t, 'y', newBase + 25); set(t, 'font-size', n(t, 'font-size') * 1.3);
        }
      } else if (e.matches('.sun')) {
        const t = e.querySelector<SVGTextElement>('text')!;
        const oldY = n(t, 'y'), oldX = n(t, 'x');
        const anchorEnd = t.getAttribute('text-anchor') === 'end';
        const sunX = anchorEnd ? oldX + 17 : oldX - 17;
        const k = 1.3;
        e.setAttribute('transform', 'translate(' + X(sunX) + ' ' + (NH - 8) + ') scale(' + k + ') translate(' + (-sunX) + ' ' + (-oldY) + ')');
      } else if (e.matches('.tlrow')) {
        for (const p of e.querySelectorAll('path')) p.setAttribute('d', mapPath(p.getAttribute('d') || '', X, Y));
      } else if (e.matches('.tlst')) {
        const idx = [...tl.querySelectorAll(':scope > .tlst')].indexOf(e);
        const oldRow = sTop + idx * sr, newRowH = stationH / tl.querySelectorAll(':scope > .tlst').length, newRow = newS + idx * newRowH;
        const RY = (y: number) => newRow + (y - oldRow) * newRowH / sr;
        for (const r of e.querySelectorAll<SVGRectElement>(':scope > rect.hc')) { set(r, 'x', X(n(r, 'x'))); set(r, 'width', n(r, 'width') * sk); set(r, 'y', RY(n(r, 'y'))); set(r, 'height', n(r, 'height') * newRowH / sr); }
        for (const c of e.querySelectorAll<SVGSVGElement>('svg.cutm')) { set(c, 'x', X(n(c, 'x'))); set(c, 'y', RY(n(c, 'y'))); set(c, 'height', n(c, 'height') * newRowH / sr); }
        const a = e.querySelector('a.stlink')!;
        const c = a.querySelector('circle')!;
        const x = n(c, 'cx'), y = n(c, 'cy');
        const k = Math.min(1.35, (newRowH - 4) / (2 * n(c, 'r')));
        const nx = Math.max(X(x), n(c, 'r') * k + 4);
        a.setAttribute('transform', 'translate(' + nx + ' ' + RY(y) + ') scale(' + k + ') translate(' + (-x) + ' ' + (-y) + ')');
      }
    }
  }

  // Keep every label inside its chart and report overlaps in the rendered layout.
  const overlaps: string[] = [], clipped: string[] = [];
  for (const svg of [prof, tl]) {
    const sr = svg.getBoundingClientRect();
    const labels = [...svg.querySelectorAll<SVGGraphicsElement>('text')].filter(t => visible(t) && !!t.textContent?.trim() && !t.closest('.tlcursor,.hov'));
    const boxes = labels.map(t => {
      const badge = t.closest('.fseglab')?.querySelector('rect');
      return { text: t.textContent!.trim(), r: (badge || t).getBoundingClientRect() };
    });
    boxes.forEach((a, i) => {
      if (a.r.left < sr.left - 1 || a.r.right > sr.right + 1 || a.r.top < sr.top - 1 || a.r.bottom > sr.bottom + 1) clipped.push(a.text);
      boxes.slice(i + 1).forEach(b => {
        const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (ox > 1 && oy > 1) overlaps.push(a.text + ' / ' + b.text);
      });
    });
  }
  return { overlaps, clipped, width, pHeight, tHeight, remaining };
}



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

export function applyFlowView(on: boolean) {
  document.querySelectorAll<SVGSVGElement>('svg.mainmap').forEach(svg => {
    const access = svg.querySelector('g.layer[data-layer="access"]');
    if (access && access.classList.contains('flow-routes') !== on) swapRoutes(svg);
    maskRoads(svg, on);
    svg.querySelectorAll<SVGGElement>('g.sweeplayer').forEach(g => { g.style.display = on ? '' : 'none'; });
    if (!(svg as any).__flowBound) {
      (svg as any).__flowBound = true;
      svg.addEventListener('zoomchange', () => {
        const active = document.documentElement.classList.contains('sweepview') && !!svg.querySelector('g.layer[data-layer="access"].flow-routes');
        maskRoads(svg, active);
      });
    }
  });
}

// Junction clicks must survive pointer capture by the map during zoomed panning.
{
  let press: { x: number; y: number; moved: boolean; link: SVGAElement | null; runner: boolean } | null = null;
  const runnerAt = (svg: SVGSVGElement, x: number, y: number) => {
    const layer = svg.querySelector<SVGGElement>('g.layer[data-layer="dots"]');
    if (!layer || getComputedStyle(layer).display === 'none') return false;
    for (const c of layer.querySelectorAll<SVGCircleElement>('circle')) {
      const r = c.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(c).display === 'none' || getComputedStyle(c).visibility === 'hidden') continue;
      let hidden = false;
      for (let e: Element | null = c; e && e !== svg; e = e.parentElement) {
        const st = getComputedStyle(e);
        if (st.display === 'none' || +st.opacity === 0) { hidden = true; break; }
      }
      if (hidden) continue;
      const dx = (x - (r.left + r.width / 2)) / (r.width / 2), dy = (y - (r.top + r.height / 2)) / (r.height / 2);
      if (dx * dx + dy * dy <= 1) return true;
    }
    return false;
  };
  const junctionAt = (target: EventTarget | null): SVGAElement | null =>
    target instanceof Element ? target.closest<SVGAElement>('svg.mainmap a.sweep-junction') : null;

  window.addEventListener('pointerdown', e => {
    if (!e.isPrimary) return;
    const link = junctionAt(e.target);
    const svg = link?.ownerSVGElement;
    press = { x: e.clientX, y: e.clientY, moved: false, link, runner: !!(svg && runnerAt(svg, e.clientX, e.clientY)) };
  }, true);
  window.addEventListener('pointermove', e => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5) press.moved = true;
  }, true);
  window.addEventListener('pointercancel', () => { if (press) press.moved = true; }, true);
  const activate = (e: MouseEvent) => {
    const direct = junctionAt(e.target);
    const captured = e.detail !== 0 && press?.link && e.target instanceof Element && e.target.matches('svg.mainmap, svg.mainmap g') ? press.link : null;
    const link = direct ?? captured;
    if (!link) return;
    if (e.type === 'auxclick' && e.button !== 1) return;
    e.stopPropagation();
    e.stopImmediatePropagation();
    if (e.detail !== 0 && (press?.moved || press?.runner || (press && press.link !== link))) {
      e.preventDefault();
      return;
    }
    if (!direct) {
      e.preventDefault();
      window.open(link.getAttribute('href')!, '_blank', 'noopener');
    }
  };
  window.addEventListener('click', activate, true);
  window.addEventListener('auxclick', activate, true);
}

// Use the site's custom tooltips; the build removes native title tooltips.
{
  let segmentTip: HTMLDivElement | null = null;
  const hideTip = () => { if (segmentTip) segmentTip.hidden = true; };
  const selector = '.flow-segments a.endpoint-pin, svg.mainmap a.sweep-junction';
  const showTip = (e: Event) => {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement | SVGElement>(selector) : null;
    if (!target) { hideTip(); return; }
    if (!segmentTip) {
      segmentTip = document.createElement('div');
      segmentTip.className = 'segment-tip';
      segmentTip.setAttribute('role', 'tooltip');
      document.body.appendChild(segmentTip);
    }
    segmentTip.textContent = target.getAttribute('data-tip') || '';
    segmentTip.hidden = false;
    const r = target.getBoundingClientRect(), w = segmentTip.offsetWidth, h = segmentTip.offsetHeight;
    segmentTip.style.left = Math.min(Math.max(6, r.left + r.width / 2 - w / 2), innerWidth - w - 6) + 'px';
    segmentTip.style.top = (r.top - h - 6 >= 6 ? r.top - h - 6 : r.bottom + 6) + 'px';
  };
  document.addEventListener('mouseover', showTip);
  document.addEventListener('focusin', showTip);
  document.addEventListener('focusout', hideTip);
  document.addEventListener('mouseout', e => {
    const target = e.target instanceof Element ? e.target.closest(selector) : null;
    if (target && !(e.relatedTarget instanceof Node && target.contains(e.relatedTarget))) hideTip();
  });
  document.addEventListener('pointerdown', hideTip);
  addEventListener('scroll', hideTip, true);
}

// Match each tier spacer to half the height of an adjacent segment row.
{
  const updateTierGaps = () => {
    document.querySelectorAll<HTMLElement>('#pb-prof .flow-segments .tier-gap').forEach(gap => {
      if (getComputedStyle(gap).display === 'none') return;
      let row = gap.nextElementSibling as HTMLElement | null;
      if (!row || row.classList.contains('tier-gap')) row = gap.previousElementSibling as HTMLElement | null;
      if (!row) return;
      const h = row.getBoundingClientRect().height;
      if (h > 0) {
        const cell = gap.querySelector<HTMLElement>('td');
        if (cell) { const value = (h / 2).toFixed(2) + 'px'; cell.style.height = value; gap.style.height = value; }
      }
    });
  };
  const schedule = () => requestAnimationFrame(updateTierGaps);
  new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', schedule);
  schedule();
}

// Flow elevation profile: draw the segment-coloured 100K line (and the 20K offset strip) inside the chart body,
// right above the grey fill and below the station markers, so the existing markers stay on top. The race filter
// replaces the body contents, so the pieces are re-inserted whenever that happens.
{
  const prof = document.querySelector<SVGSVGElement>('svg.profile');
  const body = prof?.querySelector<SVGGElement>('g.pbody');
  const fp = prof?.querySelector<SVGGElement>('g.flowprof');
  if (prof && body && fp) {
    let busy = false;
    const mount = () => {
      if (busy || body.querySelector(':scope > .fseg-copy')) return;
      busy = true;
      const fill = [...body.querySelectorAll<SVGPathElement>(':scope > path[data-course="100K"]')].find(p => !p.classList.contains('ln'));
      const pieces = [...fp.querySelectorAll<SVGElement>(':scope > path.fseg, :scope > g.f20k')].map(n => { const c = n.cloneNode(true) as SVGElement; c.classList.add('fseg-copy'); return c; });
      let anchor: Element | null = fill ?? null;
      for (const p of pieces) { if (anchor) anchor.after(p); else body.prepend(p); anchor = p; }
      busy = false;
    };
    new MutationObserver(mount).observe(body, { childList: true });
    mount();
  }
}

// Flow elevation profile: hide the station markers that belong only to other distances (only 100K markers stay).
{
  const prof = document.querySelector<SVGSVGElement>('svg.profile');
  const body = prof?.querySelector<SVGGElement>('g.pbody');
  const keep: [string, number][] = JSON.parse(document.getElementById('flowprofdata')?.textContent || '{}').st100 ?? [];
  if (prof && body && keep.length) {
    let busy = false;
    const mark = () => {
      if (busy) return;
      busy = true;
      let pending: Element[] = [];
      for (const node of [...body.children]) {
        if (node.matches('path.leader, circle[r="3"]')) { pending.push(node); continue; }
        if (node.matches('g.pcall')) {
          const st = (node as SVGGElement).dataset.st ?? '', mi = +((node as SVGGElement).dataset.mi ?? NaN);
          const other = !keep.some(([s, m]) => s === st && Math.abs(m - mi) < 0.2);
          node.classList.toggle('fp-other', other);
          for (const e of pending) e.classList.toggle('fp-other', other);
        }
        pending = [];
      }
      busy = false;
    };
    new MutationObserver(mark).observe(body, { childList: true });
    mark();
  }
}

// Flow elevation profile: click or tap a segment-transition point to locate it on the main map and offer its Google Maps link.
{
  const prof = document.querySelector<SVGSVGElement>('svg.profile');
  const FP = JSON.parse(document.getElementById('flowprofdata')?.textContent || 'null') as null | { junctions: { name: string; mile: number; url: string; before: string; after: string; mapMile?: number }[]; passes: [string, number, number][]; segs: Record<string, { name: string; miles: number; sweep: string; color: string; start: { url: string; name: string }; end: { url: string; name: string } }>; hoverBranches: { pts: number[][]; code: string }[]; b2: { split: number } | null };
  const main = document.querySelector<SVGSVGElement>('svg.mainmap');
  if (prof && FP && main) {
    const NS = 'http://www.w3.org/2000/svg';
    const tip = document.createElement('div');
    tip.className = 'fj-tip';
    tip.hidden = true;
    tip.setAttribute('role', 'dialog');
    document.body.appendChild(tip);
    let pin: SVGGElement | null = null;
    const flow = () => document.documentElement.classList.contains('sweepview') && matchMedia('screen').matches;
    const hide = () => { tip.hidden = true; if (pin) pin.style.display = 'none'; if (tip.dataset.pinned) { delete tip.dataset.pinned; prof!.dispatchEvent(new CustomEvent('flowpin', { detail: false })); } };
    const locate = (mile: number) => {
      const hd = JSON.parse(document.getElementById('hoverdata')?.textContent || '{}');
      const s: number[][] = hd.courses?.['100K']?.s ?? [];
      if (!s.length) return;
      let best = s[0];
      for (const q of s) if (Math.abs(q[0] - mile) < Math.abs(best[0] - mile)) best = q;
      if (!pin) {
        pin = document.createElementNS(NS, 'g') as SVGGElement;
        pin.setAttribute('class', 'fj-pin');
        pin.style.pointerEvents = 'none';
        const ring = document.createElementNS(NS, 'circle');
        ring.setAttribute('r', '16'); ring.setAttribute('fill', 'none'); ring.setAttribute('stroke', '#111'); ring.setAttribute('stroke-width', '3');
        const dot = document.createElementNS(NS, 'circle');
        dot.setAttribute('r', '6'); dot.setAttribute('fill', '#111'); dot.setAttribute('stroke', '#fff'); dot.setAttribute('stroke-width', '2');
        pin.append(ring, dot);
      }
      (main.querySelector('g.zv') ?? main).appendChild(pin);
      pin.setAttribute('transform', 'translate(' + best[2] + ' ' + best[3] + ')');
      pin.style.display = '';
      pin.classList.remove('fj-flash'); void (pin as unknown as HTMLElement).getBoundingClientRect(); pin.classList.add('fj-flash');
    };
    const PIN = '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M8 15s5-5.1 5-9A5 5 0 0 0 3 6c0 3.9 5 9 5 9Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="8" cy="6" r="1.5" fill="currentColor"/></svg>';
    let anchor: { x: number; y: number } | null = null;
    const positionSegment = () => {
      if (!anchor || tip.hidden) return;
      const ctm = prof.getScreenCTM(); if (!ctm) return;
      const p = new DOMPoint(anchor.x, anchor.y).matrixTransform(ctm);
      const w = tip.offsetWidth, h = tip.offsetHeight;
      tip.style.left = Math.min(Math.max(6, p.x - w / 2), innerWidth - w - 6) + 'px';
      tip.style.top = Math.min(innerHeight - h - 6, p.y - h - 12 >= 6 ? p.y - h - 12 : Math.max(6, p.y + 12)) + 'px';
    };
    const pinSegment = (e: PointerEvent) => {
      const ctm = prof.getScreenCTM(); if (!ctm) return;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      const hd = JSON.parse(document.getElementById('hoverdata')?.textContent || '{}');
      const pr = hd.profile; if (!pr) return;
      const mile = pr.x[0] + p.x / pr.W * (pr.x[1] - pr.x[0]);
      const target = actualAt(e);
      if (target?.closest('g.pcall, .plegend')) return;
      let code: string | null = null;
      const named = target?.closest<SVGElement>('g.flowprof .fseglab[data-seg], g.flowprof .f20k-inset[data-seg]');
      const direct = !!named && (named.classList.contains('fseglab') || named.classList.contains('f20k-inset'));
      if (direct) code = named!.getAttribute('data-seg');
      else {
        const hit = (FP.hoverBranches ?? []).find(br => br.pts.some(([bx, by], i, pts) => {
          if (!i) return false;
          const [ax, ay] = pts[i - 1], dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
          const t = l ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / l)) : 0;
          return Math.hypot(p.x - ax - t * dx, p.y - ay - t * dy) < 7;
        }));
        if (hit) code = hit.code;
        else if (target?.closest('.f20klab')) code = '2B';
        else if (mile >= 0) {
          const ps = FP.passes.find((q, i) => mile >= q[1] && (mile < q[2] || i === FP.passes.length - 1));
          if (ps && mile <= FP.passes[FP.passes.length - 1][2] + 0.01) code = ps[0];
        }
      }
      if (!code || !FP.segs[code]) return;
      const sg = FP.segs[code];
      let shownMile = mile;
      if (direct || (code === '2B' && target?.closest('.f20klab'))) {
        if (code === '2B') shownMile = FP.b2?.split ?? mile;
        else {
          const candidates = FP.passes.filter(q => q[0] === code);
          const ps = candidates.reduce((a, b) => Math.abs((b[1] + b[2]) / 2 - mile) < Math.abs((a[1] + a[2]) / 2 - mile) ? b : a);
          shownMile = (ps[1] + ps[2]) / 2;
        }
      }
      const course = hd.courses['100K'];
      let v: number[] | undefined;
      for (const q of (course?.s ?? []) as number[][]) if (!v || Math.abs(q[0] - shownMile) < Math.abs(v[0] - shownMile)) v = q;
      tip.innerHTML = '';
      const position = document.createElement('div');
      const value = document.createElement('b');
      value.textContent = (v ? v[0] : shownMile).toFixed(1) + ' mi';
      const next = (course?.stops as [number, string][] | undefined)?.find(([m]) => m > (v ? v[0] : shownMile) + 0.05);
      position.append(value, document.createTextNode(' ' + (next && v ? (next[0] - v[0]).toFixed(1) + ' mi to ' + next[1] : 'at the finish')));
      const title = document.createElement('div');
      title.className = 'fp-segment';
      const name = document.createElement('b'); name.textContent = code + ' ' + sg.name;
      name.style.color = sg.color;
      // Light segment colours (e.g. yellow) need darker text to remain readable on white.
      const rgb = [1, 3, 5].map(i => parseInt(sg.color.slice(i, i + 2), 16) / 255);
      if (rgb[0] * .299 + rgb[1] * .587 + rgb[2] * .114 > .58) name.style.color = '#222';
      title.append(name, document.createTextNode(' ' + sg.miles.toFixed(2) + ' mi · sweep ' + sg.sweep));
      const links = document.createElement('div'); links.className = 'fp-links';
      (['start', 'end'] as const).forEach(side => {
        const a = document.createElement('a');
        a.href = sg[side].url; a.target = '_blank'; a.rel = 'noopener';
        a.className = 'fj-link'; a.dataset.endpoint = code + ':' + (side === 'start' ? 'from' : 'to');
        a.setAttribute('aria-label', (side === 'start' ? 'Start: ' : 'End: ') + sg[side].name + ' (Google Maps)');
        a.innerHTML = PIN + ' ' + (side === 'start' ? 'Start' : 'End');
        links.append(a);
      });
      tip.append(position, title, links);
      tip.dataset.pinned = code;
      tip.hidden = false;
      anchor = { x: p.x, y: p.y };
      positionSegment();
      prof.dispatchEvent(new CustomEvent('flowpin', { detail: true }));
    };
    const open = (g: SVGGElement) => {
      const j = FP.junctions[+g.dataset.j!];
      anchor = null; if (tip.dataset.pinned) { delete tip.dataset.pinned; prof!.dispatchEvent(new CustomEvent('flowpin', { detail: false })); }
      if (!j) return;
      const codes = [j.before, j.after].filter(Boolean).join(' → ');
      tip.innerHTML = '';
      const title = document.createElement('div');
      title.className = 'fj-name';
      title.textContent = j.name + (codes ? ' · ' + codes : '');
      const link = document.createElement('a');
      link.href = j.url; link.target = '_blank'; link.rel = 'noopener';
      link.className = 'fj-link';
      link.innerHTML = '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M8 15s5-5.1 5-9A5 5 0 0 0 3 6c0 3.9 5 9 5 9Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="8" cy="6" r="1.5" fill="currentColor"/></svg> Google Maps';
      tip.append(title, link);
      tip.hidden = false;
      const r = g.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
      tip.style.left = Math.min(Math.max(6, r.left + r.width / 2 - w / 2), innerWidth - w - 6) + 'px';
      tip.style.top = (r.top - h - 8 >= 6 ? r.top - h - 8 : r.bottom + 8) + 'px';
      locate(j.mapMile ?? j.mile);
    };
    let press: { x: number; y: number; g: SVGGElement | null } | null = null;
    const fjOf = (t: EventTarget | null) => t instanceof Element ? t.closest<SVGGElement>('svg.profile g.fj') : null;
    // Mobile browsers may retarget a tap on a label to a nearby junction's hit area.
    // Prefer the visible label actually underneath the touch point.
    const labelAt = (e: PointerEvent): Element | null => {
      if (e.pointerType === 'mouse' || !fjOf(e.target)) return null;
      for (const l of prof!.querySelectorAll('g.flowprof .fseglab, g.flowprof .f20klab')) {
        const r = l.getBoundingClientRect();
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return l;
      }
      return null;
    };
    const actualAt = (e: PointerEvent): Element | null => {
      if (e.pointerType === 'mouse' || !flow()) return e.target instanceof Element ? e.target : null;
      const hits = document.elementsFromPoint(e.clientX, e.clientY);
      return hits.find(el => prof!.contains(el)) ?? null;
    };
    const eventJunction = (e: PointerEvent) => fjOf(actualAt(e));
    prof.addEventListener('pointerdown', e => { press = { x: e.clientX, y: e.clientY, g: eventJunction(e) }; if (press.g && flow()) e.stopPropagation(); }, true);
    prof.addEventListener('pointerup', e => {
      const g = eventJunction(e);
      if (!press || !flow()) return;
      const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6;
      if (g && press.g === g && !moved) { e.stopPropagation(); open(g); }
      else if (!g && !moved) { hide(); if (e.button === 0 || e.pointerType !== 'mouse') pinSegment(e); }
      press = null;
    }, true);
    // Prevent a mobile tap on the chart from activating a nearby station or junction
    // to which the browser retargeted the touch.
    let correctedTouch: { at: number } | null = null;
    prof.addEventListener('pointerup', e => {
      if (e.pointerType === 'mouse' || !flow()) { correctedTouch = null; return; }
      const original = e.target instanceof Element ? e.target : null;
      const actual = actualAt(e);
      const link = original?.closest('a[href]');
      correctedTouch = link && !link.contains(actual) ? { at: Date.now() } : null;
      if (!link && fjOf(original) && fjOf(actual) !== fjOf(original)) correctedTouch = { at: Date.now() };
    }, true);
    prof.addEventListener('click', e => {
      if (correctedTouch && Date.now() - correctedTouch.at < 1000 && flow()) { e.preventDefault(); e.stopPropagation(); }
      correctedTouch = null;
    }, true);
    prof.addEventListener('keydown', e => { const g = fjOf(e.target); if (g && flow() && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(g); } });
    document.addEventListener('pointerdown', e => { if (!tip.hidden && !(e.target instanceof Node && (tip.contains(e.target) || fjOf(e.target)))) hide(); }, true);
    addEventListener('scroll', () => { if (tip.hidden) return; if (tip.dataset.pinned) positionSegment(); else hide(); }, true);
    document.addEventListener('keydown', e => { if ((e.key === 'Escape' || e.key === 'Esc') && !tip.hidden) hide(); });
    prof.addEventListener('pointercancel', () => { press = null; }, true);
    addEventListener('resize', () => { if (!tip.hidden && tip.dataset.pinned) positionSegment(); });
    new MutationObserver(() => { if (!flow()) hide(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }
}


import { highlightSegment, clearSegmentHighlight, setJunctionHighlight, dismissStationHighlight } from './profile-highlight';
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
  svg.querySelectorAll('[mask="url(#sweep-route-mask)"], [mask="url(#runner-course-mask)"]').forEach(e => e.removeAttribute('mask'));
  svg.querySelectorAll('g.sweeproutes, g.sweeplayer, #sweep-route-mask, #sweep-course-data, #sweep-return-data, g.profile-highlight, g.runnerfades, #runner-course-mask, mask[id^="runner-seg-"], g.station-closed, g.station-waiting').forEach(e => e.remove());
  svg.querySelectorAll('[data-station-state]').forEach(e => e.removeAttribute('data-station-state'));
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
    document.querySelectorAll<HTMLElement>('#pb-cal .flow-segments .tier-gap').forEach(gap => {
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
  const FP = JSON.parse(document.getElementById('flowprofdata')?.textContent || 'null') as null | { junctions: { name: string; mile: number; url: string; before: string; after: string; mapMile?: number }[]; passes: [string, number, number][]; segs: Record<string, { name: string; miles: number; sweep: string; color: string; labelInk: string; trail: string; pathPattern: string; start: { url: string; name: string }; end: { url: string; name: string } }>; hoverBranches: { pts: number[][]; code: string }[]; b2: { split: number } | null };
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
    const hide = () => { clearSegmentHighlight(); tip.hidden = true; if (pin) pin.style.display = 'none'; if (tip.dataset.pinned) { delete tip.dataset.pinned; prof!.dispatchEvent(new CustomEvent('flowpin', { detail: false })); } };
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
    let lineCache: { code: string; branch: boolean; pts: number[][] }[] | null = null;
    const lines = () => {
      if (!lineCache) lineCache = [...prof.querySelectorAll<SVGPathElement>('g.flowprof path.fseg')].map(path => {
        const nums = (path.getAttribute('d')!.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || []).map(Number);
        const pts: number[][] = [];
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
        return { code: path.dataset.seg || '', branch: path.classList.contains('f20kbranch'), pts };
      });
      return lineCache;
    };
    type Hit = { code: string; mile: number; x: number; y: number; overlapping: string[] };
    const segmentAt = (e: PointerEvent): Hit | null => {
      const ctm = prof.getScreenCTM(); if (!ctm) return null;
      const bounds = prof.getBoundingClientRect();
      if (e.clientX < bounds.left || e.clientX > bounds.right || e.clientY < bounds.top || e.clientY > bounds.bottom) return null;
      const target = actualAt(e);
      if (!target || !prof.contains(target)) return null;
      if (target.closest('g.pcall, .plegend, g.fj')) return null;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      const pr = hdProfile;
      const vb = prof!.viewBox.baseVal;
      const top = Math.max(0, vb.y);
      if (p.x < 0 || p.x > pr.W || p.y < top || p.y > pr.H) return null;
      const mile = pr.x[0] + p.x / pr.W * (pr.x[1] - pr.x[0]);
      // Every height in the plot selects the segment at this horizontal mile position.
      // Leave a boundary for the following segment, except at the end of the course.
      const next = FP.passes.findIndex(q => mile >= q[1] && mile < q[2]);
      let code: string | null = null, best = Infinity;
      const overlapping = new Set<string>();
      for (const line of lines()) {
        const pts = line.pts;
        for (let i = 1; i < pts.length; i++) {
          const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
          if (p.x < Math.min(ax, bx) || p.x > Math.max(ax, bx)) continue;
          if (!line.branch && next >= 0 && line.code !== FP.passes[next][0]) {
            // At a shared boundary, prefer the segment that starts there.
            continue;
          }
          const y = bx === ax ? (Math.max(Math.min(p.y, Math.max(ay, by)), Math.min(ay, by))) : ay + (by - ay) * (p.x - ax) / (bx - ax);
          const d = Math.abs(p.y - y);
          if (FP.segs[line.code]) overlapping.add(line.code);
          if (d < best) { best = d; code = line.code; }
        }
      }
      if (!code) {
        // The rounded pass boundaries can differ by a fraction from the drawn coordinates.
        if (next >= 0) code = FP.passes[next][0];
        else {
          const last = FP.passes[FP.passes.length - 1];
          if (last && mile === last[2]) code = last[0];
        }
      }
      if (!code || !FP.segs[code]) return null;
      overlapping.delete(code);
      return { code, mile, x: p.x, y: p.y, overlapping: [...overlapping] };
    };
    // The Volunteer profile always draws the original 100K course, regardless of race filters.
    // Keep hover hit-testing on that same scale when a filter replaces the profile body.
    const hdProfile = JSON.parse(document.getElementById('hoverdata')?.textContent || '{}').profile;
    let renderedCode: string | null = null;
    const isSegmentTip = () => !!tip.querySelector('.fp-segment');
    const renderSegment = (hit: Hit) => {
      const code = hit.code, sg = FP.segs[code];
      if (renderedCode !== code || !isSegmentTip()) {
        tip.innerHTML = '';
        tip.classList.add('fp-tip');
        const title = document.createElement('div');
        title.className = 'fp-segment';
        const sourceBadge = [...document.querySelectorAll<HTMLElement>('.flow-segments .pill')].find(el => el.textContent === code);
        let badge = sourceBadge?.cloneNode(true) as HTMLElement | undefined;
        if (badge && sourceBadge) badge.style.lineHeight = getComputedStyle(sourceBadge).lineHeight;
        if (!badge) { badge = document.createElement('span'); badge.className = 'pill'; badge.style.background = sg.color; badge.style.color = sg.labelInk; badge.textContent = code; }
        const name = document.createElement('b'); name.textContent = sg.name;
        title.append(badge, name);
        const details = document.createElement('div');
        details.className = 'fp-details';
        const pathType = document.createElement('span');
        pathType.className = 'fp-path-type';
        pathType.style.whiteSpace = 'nowrap';
        pathType.innerHTML = sg.pathPattern;
        pathType.append(document.createTextNode(sg.trail));
        details.append(document.createTextNode(sg.miles.toFixed(2) + ' mi · '), pathType, document.createTextNode(' · Sweep ' + sg.sweep));
        const links = document.createElement('div'); links.className = 'fp-links';
        (['start', 'end'] as const).forEach(side => {
          const a = document.createElement('a');
          a.href = sg[side].url; a.target = '_blank'; a.rel = 'noopener';
          a.className = 'fj-link'; a.dataset.endpoint = code + ':' + (side === 'start' ? 'from' : 'to');
          a.setAttribute('aria-label', (side === 'start' ? 'Start: ' : 'End: ') + sg[side].name + ' (Google Maps)');
          a.innerHTML = PIN + ' ' + (side === 'start' ? 'Start' : 'End');
          links.append(a);
        });
        tip.append(title, details, links);
        renderedCode = code;
      }
      tip.hidden = false;
      highlightSegment(code, hit.overlapping);
      anchor = { x: hit.x, y: hit.y };
      positionSegment();
    };
    const pinSegment = (e: PointerEvent) => {
      const hit = segmentAt(e); if (!hit) { hide(); return; }
      const same = !tip.hidden && isSegmentTip() && renderedCode === hit.code && !!anchor &&
        Math.abs(anchor.x - hit.x) < .01 && Math.abs(anchor.y - hit.y) < .01;
      if (pin) pin.style.display = 'none';
      if (!same) renderSegment(hit);
      tip.dataset.pinned = hit.code;
      highlightSegment(hit.code, hit.overlapping);
      prof.dispatchEvent(new CustomEvent('flowpin', { detail: { mile: hit.mile } }));
    };
    prof.addEventListener('flowhit', e => { const d = (e as CustomEvent).detail; d.hit = segmentAt(d.ev); });
    prof.addEventListener('pointermove', e => {
      if (!flow() || tip.dataset.pinned) return;
      if (!tip.hidden && !isSegmentTip()) return; // leave an open junction tooltip alone
      if (e.pointerType !== 'mouse' && !e.buttons) return;
      const hit = segmentAt(e);
      if (hit) renderSegment(hit); else if (isSegmentTip()) hide();
    });
    prof.addEventListener('pointerleave', e => {
      if (e.pointerType === 'mouse' && !tip.dataset.pinned && isSegmentTip()) hide();
    });
    prof.addEventListener('pointercancel', () => { if (!tip.dataset.pinned && isSegmentTip()) hide(); });
    const open = (g: SVGGElement) => {
      tip.classList.remove('fp-tip'); renderedCode = null;
      const j = FP.junctions[+g.dataset.j!];
      anchor = null; if (tip.dataset.pinned) { delete tip.dataset.pinned; prof!.dispatchEvent(new CustomEvent('flowpin', { detail: false })); }
      if (!j) return;
      clearSegmentHighlight();
      setJunctionHighlight(g);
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
    const actualAt = (e: PointerEvent): Element | null => {
      if (e.pointerType === 'mouse' || !flow()) return e.target instanceof Element ? e.target : null;
      const hits = document.elementsFromPoint(e.clientX, e.clientY);
      return hits[0] && prof!.contains(hits[0]) ? hits[0] : null;
    };
    const eventJunction = (e: PointerEvent) => fjOf(actualAt(e));
    prof.addEventListener('pointerdown', e => { press = { x: e.clientX, y: e.clientY, g: eventJunction(e) }; if (press.g && flow()) e.stopPropagation(); }, true);
    prof.addEventListener('pointerup', e => {
      const g = eventJunction(e);
      if (!press || !flow()) return;
      const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6;
      if (g && press.g === g && !moved) { e.stopPropagation(); open(g); }
      else if (!g && !moved) { if (e.button === 0 || e.pointerType !== 'mouse') pinSegment(e); else hide(); }
      else if (!tip.dataset.pinned) hide();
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
    window.addEventListener('pointerdown', e => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t || !prof.contains(t)) {
        press = null;
        if (!t || !tip.contains(t)) hide();
        return;
      }
      if (!flow()) { hide(); return; }
      if (eventJunction(e)) {
        if (tip.dataset.pinned) hide();
        return;
      }
      const hit = segmentAt(e);
      if (!hit) { hide(); return; }
      if (tip.dataset.pinned === hit.code && anchor && Math.abs(anchor.x - hit.x) < .01 && Math.abs(anchor.y - hit.y) < .01) return;
      if (pin) pin.style.display = 'none';
      renderSegment(hit);
      if (tip.dataset.pinned) tip.dataset.pinned = hit.code;
    }, true);
    window.addEventListener('pointerup', e => {
      if (!(e.target instanceof Node && prof.contains(e.target))) press = null;
    }, true);
    addEventListener('scroll', () => { if (tip.hidden) return; if (anchor) positionSegment(); else { hide(); dismissStationHighlight(); } }, true);
    document.addEventListener('keydown', e => { if ((e.key === 'Escape' || e.key === 'Esc') && !tip.hidden) hide(); });
    prof.addEventListener('pointercancel', () => { press = null; }, true);
    addEventListener('resize', () => { if (!tip.hidden && anchor) positionSegment(); });
    addEventListener('message', e => { if (parent !== window && e.source === parent && e.data?.type === 'bbu-dismiss-profile-tip') { press = null; hide(); } });
    new MutationObserver(() => { if (!flow()) hide(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }
}

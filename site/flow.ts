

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

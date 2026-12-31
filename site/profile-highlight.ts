const NS = 'http://www.w3.org/2000/svg';
const prof = document.querySelector<SVGSVGElement>('#pb-prof svg.profile');
const main = document.querySelector<SVGSVGElement>('svg.mainmap');
const FP = JSON.parse(document.getElementById('flowprofdata')?.textContent || 'null') as null | {
  junctions: { name: string }[];
  segs: Record<string, { color: string }>;
};
type Active = { kind: 'segment' | 'station'; key: string; pinned: boolean; overlapping?: string[] };
let active: Active | null = null;
let layer: SVGGElement | null = null;
const flow = () => document.documentElement.classList.contains('sweepview') && matchMedia('screen').matches;

const stationNames: Record<string, string> = {
  'Start': 'S/F', 'Finish': 'S/F',
  'Waterhole Aid': '1', 'Contrabando Aid': '2', 'Whit Roy Aid': '3',
  'Righthand Shutup Aid': '4', 'Paso al Solitario Aid': '5',
};
const junctionStation = (g: Element): string | null => {
  const j = FP?.junctions[+(g.getAttribute('data-j') ?? -1)];
  return j ? stationNames[j.name] ?? null : null;
};

function clear() {
  layer?.remove();
  layer = null;
  active = null;
}

function add(parent: Element, tag: string, attrs: Record<string, string | number>) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  e.setAttribute('pointer-events', 'none');
  parent.appendChild(e);
  return e;
}

function makeLayer(before: Element, kind: Active['kind'], key: string): SVGGElement {
  const g = document.createElementNS(NS, 'g') as SVGGElement;
  g.setAttribute('class', 'profile-highlight');
  g.setAttribute('data-highlight-' + kind, key);
  g.setAttribute('aria-hidden', 'true');
  g.setAttribute('pointer-events', 'none');
  g.style.pointerEvents = 'none';
  before.before(g);
  layer = g;
  return g;
}

function relative(from: SVGGraphicsElement, to: SVGGraphicsElement): DOMMatrix | null {
  const a = from.getScreenCTM(), b = to.getScreenCTM();
  return a && b ? b.inverse().multiply(a) : null;
}
const matrixString = (m: DOMMatrix) => 'matrix(' + [m.a, m.b, m.c, m.d, m.e, m.f].join(' ') + ')';

function discardDetached() {
  if (active && (!layer || !layer.isConnected)) clear();
}

export function highlightSegment(code: string, overlapping: string[] = []) {
  if (!main || !flow()) return;
  discardDetached();
  const codes = [...new Set([code, ...overlapping])];
  const signature = codes.join(',');
  if (active?.kind === 'segment' && active.key === code && (layer?.getAttribute('data-highlight-segments') ?? code) === signature) return;
  clear();
  const access = main.querySelector<SVGGElement>('g.layer[data-layer="access"].flow-routes');
  if (!access) return;
  const groups = codes.map(c => {
    const paths = [...access.querySelectorAll<SVGGElement>('g.sweeproute')]
      .filter(g => g.getAttribute('data-sweep-seg') === c)
      .flatMap(g => [...g.querySelectorAll<SVGPathElement>('path')]);
    return { code: c, paths };
  }).filter(g => g.paths.length);
  if (!groups.length) return;
  active = { kind: 'segment', key: code, pinned: false, overlapping: [...overlapping] };
  const g = makeLayer(access, 'segment', code);
  if (codes.length > 1) g.setAttribute('data-highlight-segments', signature);
  for (const [extra, opacity] of [[18, .14], [10, .32]]) {
    for (const { code: c, paths } of groups) {
      const color = FP?.segs[c]?.color || paths[0].getAttribute('stroke') || '#2a2a2a';
      for (const p of paths) {
        const cs = getComputedStyle(p);
        const width = parseFloat(cs.strokeWidth) || parseFloat(p.getAttribute('stroke-width') || '6');
        const attrs: Record<string, string | number> = {
          d: p.getAttribute('d') || '', fill: 'none', stroke: color,
          'stroke-width': width + extra, opacity, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        };
        if (codes.length > 1) attrs['data-segment'] = c;
        const h = add(g, 'path', attrs);
        const m = relative(p, g);
        if (m && !m.isIdentity) h.setAttribute('transform', matrixString(m));
      }
    }
  }
}

export function clearSegmentHighlight() {
  if (active?.kind === 'segment') clear();
}

export function highlightStation(key: string | null, pinned = false) {
  if (!main || !key || !matchMedia('screen').matches) return;
  discardDetached();
  if (active?.kind === 'station' && active.key === key) {
    if (pinned) active.pinned = true;
    return;
  }
  const stations = main.querySelector<SVGGElement>('g.layer[data-layer="stations"]');
  const marker = stations && [...stations.querySelectorAll<SVGGElement>('g.stpick g.marker')]
    .find(m => m.getAttribute('data-station') === key);
  if (!stations || !marker) return;
  clear();
  active = { kind: 'station', key, pinned };
  const g = makeLayer(stations, 'station', key);
  const ring = document.createElementNS(NS, 'g') as SVGGElement;
  g.appendChild(ring);
  ring.setAttribute('pointer-events', 'none');
  const m = relative(marker, g);
  if (m) ring.setAttribute('transform', matrixString(m));
  let radius = 0;
  for (const u of marker.querySelectorAll<SVGUseElement>('use')) {
    const id = (u.getAttribute('href') || '').slice(1);
    if (id !== 'mk-ring' && id !== 'mk-dot') continue;
    const c = document.getElementById(id)?.querySelector('circle');
    if (!c) continue;
    const t = u.transform.baseVal.consolidate()?.matrix;
    const scale = t ? Math.hypot(t.a, t.b) : 1;
    const stroke = parseFloat(c.getAttribute('stroke-width') || '0');
    radius = Math.max(radius, (parseFloat(c.getAttribute('r') || '0') + stroke / 2) * scale);
  }
  if (!radius) radius = 24;
  // Same two-layer glow as the segment highlight, kept behind the existing marker.
  for (const [offset, width, opacity] of [[5, 12, .14], [3, 6, .32]]) {
    add(ring, 'circle', { cx: 0, cy: 0, r: radius + offset, fill: 'none', stroke: '#2a2a2a', 'stroke-width': width, opacity });
  }
}

export function highlightJunction(g: Element, pinned = true) {
  highlightStation(junctionStation(g), pinned);
}

if (prof && main) {
  let press: { key: string; x: number; y: number } | null = null;
  const stationAt = (e: PointerEvent | MouseEvent): string | null => {
    let t = e.target instanceof Element ? e.target : null;
    if ((e as PointerEvent).pointerType && (e as PointerEvent).pointerType !== 'mouse') {
      const hit = document.elementsFromPoint(e.clientX, e.clientY)[0];
      t = hit && prof!.contains(hit) ? hit : null;
    }
    if (!t || !prof!.contains(t)) return null;
    const badge = t.closest<SVGGElement>('g.pcall[data-st]');
    if (badge) return badge.dataset.st || null;
    if (flow()) {
      const j = t.closest<SVGGElement>('g.flowprof g.fj');
      if (j) return junctionStation(j);
    }
    return null;
  };
  const inProfile = (e: Event) => e.target instanceof Node && prof!.contains(e.target);
  const pinnedSegment = () => !!document.querySelector<HTMLElement>('.fj-tip')?.dataset.pinned;

  // Run after the existing tooltip handlers, without changing their events.
  const later = (fn: () => void) => queueMicrotask(fn);

  window.addEventListener('pointerdown', e => {
    if (!e.isPrimary) return;
    const key = inProfile(e) ? stationAt(e) : null;
    later(() => {
      press = key ? { key, x: e.clientX, y: e.clientY } : null;
      if (key) {
        const wasPinned = active?.kind === 'station' && active.key === key && active.pinned;
        highlightStation(key, wasPinned);
      } else if (active?.kind === 'station') {
        const t = e.target instanceof Element ? e.target : null;
        if (!t?.closest('.fj-tip')) clear();
      }
    });
  }, true);

  window.addEventListener('pointermove', e => {
    if (!inProfile(e)) return;
    if (e.pointerType !== 'mouse' && !e.buttons) return;
    const moved = press ? Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6 : false;
    const key = stationAt(e);
    later(() => {
      if (pinnedSegment()) return;
      if (active?.kind === 'station' && active.pinned) return;
      if (key && !(e.pointerType !== 'mouse' && press && moved)) {
        highlightStation(key);
      } else if (!key && active?.kind === 'station') {
        clear();
      }
    });
  }, true);

  window.addEventListener('pointerup', e => {
    if (!press) return;
    const start = press;
    const key = inProfile(e) ? stationAt(e) : null;
    press = null;
    later(() => {
      if (key === start.key && Math.hypot(e.clientX - start.x, e.clientY - start.y) <= 6 &&
          (e.button === 0 || e.pointerType !== 'mouse')) highlightStation(key, true);
      else if (active?.kind === 'station' && !active.pinned && e.pointerType !== 'mouse') clear();
    });
  }, true);

  prof.addEventListener('pointerleave', e => {
    if (e.pointerType !== 'mouse') return;
    later(() => { if (active?.kind === 'station' && !active.pinned) clear(); });
  });
  prof.addEventListener('pointercancel', () => {
    press = null;
    later(() => { if (active?.kind === 'station' && !active.pinned) clear(); });
  });
  prof.addEventListener('click', e => {
    if (e.detail !== 0) return;
    const key = stationAt(e);
    if (key) later(() => highlightStation(key, true));
  });

  let profileHovered = false;
  prof.addEventListener('pointerenter', e => { profileHovered = e.pointerType === 'mouse'; });
  prof.addEventListener('pointermove', e => { profileHovered = e.pointerType === 'mouse'; });
  prof.addEventListener('pointerleave', () => { profileHovered = false; });
  addEventListener('message', e => {
    if (parent === window || e.source !== parent || e.data?.type !== 'bbu-host-pointer-leave' || !profileHovered) return;
    profileHovered = false;
    if (flow()) prof!.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    else if (active?.kind === 'station' && !active.pinned) clear();
  });

  const dismiss = () => { press = null; if (active?.kind === 'station') clear(); };
  document.getElementById('stationbox')?.addEventListener('close', dismiss);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' || e.key === 'Esc') dismiss(); });
  addEventListener('message', e => {
    if (parent !== window && e.source === parent && e.data?.type === 'bbu-dismiss-profile-tip') dismiss();
  });
  let mode = document.documentElement.classList.contains('sweepview');
  new MutationObserver(() => {
    const next = document.documentElement.classList.contains('sweepview');
    if (next !== mode) { mode = next; press = null; clear(); }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  // Printing removes the highlight while the tooltip remains pinned and blocks hover updates.
  // Restore that pinned highlight once the screen map is back, keeping the two states in sync.
  let printRestore: Active | null = null;
  addEventListener('beforeprint', () => {
    const tip = document.querySelector<HTMLElement>('.fj-tip');
    const pinnedTip = !!tip && !tip.hidden && (!!tip.dataset.pinned || !!tip.querySelector('.fj-name'));
    if (active && (active.pinned || (active.kind === 'segment' && pinnedTip))) printRestore = { ...active };
    clear();
    press = null;
  });
  addEventListener('afterprint', () => {
    const saved = printRestore;
    printRestore = null;
    if (!saved) return;
    setTimeout(() => {
      if (active) return;
      const tip = document.querySelector<HTMLElement>('.fj-tip');
      if (saved.kind === 'segment') {
        if (tip && !tip.hidden && tip.dataset.pinned === saved.key) highlightSegment(saved.key, saved.overlapping ?? []);
      } else if (tip && !tip.hidden && tip.querySelector('.fj-name')) {
        highlightStation(saved.key, saved.pinned);
      } else if (saved.pinned && document.querySelector('#stationbox[open]')) {
        highlightStation(saved.key, true);
      }
    }, 0);
  });
}

export function setJunctionHighlight(g: Element) { highlightJunction(g, true); }
export function dismissStationHighlight() { if (active?.kind === 'station') clear(); }

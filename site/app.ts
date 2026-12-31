import './map-fit';
import { applyFlowView, restoreStationMap } from './flow';
import { initZoom, zoomOf, zoomToBox } from './zoom';
import { makeGlide, routeAt } from './glide';
import { icon } from './lib/icons';
import { placeTip } from './tip';
import { leaderLine } from './lib/util';
// race filter (checkboxes in the Map layers box): which races are shown
const raceOn = (k: string) => !document.documentElement.dataset['off' + k.replace(/\W/g, '')];
const allRaceKeys = () => [...new Set([...document.querySelectorAll<HTMLInputElement>('input[data-race]')].map((i) => i.dataset.race!))];
const selectedRaceKeys = () => { const all = allRaceKeys(), p = [...new Set([...document.querySelectorAll<HTMLInputElement>('input[data-race]')].filter((i) => i.checked).map((i) => i.dataset.race!))]; return p.length ? p : all; };
/** fit the overview map to the selected routes (all / none → default overview zoom) */
function fitMapToSelection() {
  const all = allRaceKeys(), on = selectedRaceKeys(), mm = document.querySelector<SVGSVGElement>('svg.mainmap');
  const sub = on.length > 0 && on.length < all.length, bb = [Infinity, Infinity, -Infinity, -Infinity];
  document.querySelectorAll<SVGGElement>('.mainmap g.raceroute').forEach((g) => {
    if (sub && on.includes(g.dataset.rc!)) { const b = g.dataset.bb!.split(',').map(Number); bb[0] = Math.min(bb[0], b[0]); bb[1] = Math.min(bb[1], b[1]); bb[2] = Math.max(bb[2], b[2]); bb[3] = Math.max(bb[3], b[3]); }
  });
  if (mm) zoomToBox(mm, sub && Number.isFinite(bb[0]) ? { x0: bb[0], y0: bb[1], x1: bb[2], y1: bb[3] } : null);
}
/** hide race cards, station cards, timing rows, drop-bag labels, and map station markers that don't apply to the shared race selection */
function syncRaceChrome() {
  const all = allRaceKeys(), on = all.filter((k) => raceOn(k)), sel = on.length ? on : all;
  const filtered = on.length > 0 && on.length < all.length;
  document.querySelectorAll<HTMLElement>('.racecard[data-course]').forEach((el) => { el.hidden = filtered && !sel.includes(el.dataset.course!); });
  document.querySelectorAll<HTMLElement>('.stcard-brief[data-races]').forEach((el) => {
    const rs = (el.dataset.races || '').trim().split(/\s+/).filter(Boolean);
    el.hidden = filtered && !rs.some((r) => sel.includes(r));
  });
  document.querySelectorAll<HTMLElement>('.st-cuts [data-race], .st-timing [data-race], .cutv[data-race]').forEach((el) => {
    el.hidden = filtered && !sel.includes(el.dataset.race!);
  });
  document.querySelectorAll<HTMLElement>('.am-bags[data-races]').forEach((el) => {
    const rs = (el.dataset.races || '').trim().split(/\s+/).filter(Boolean);
    const vis = filtered ? rs.filter((r) => sel.includes(r)) : rs;
    const yes = el.querySelector<HTMLElement>('.am-bag-yes'), no = el.querySelector<HTMLElement>('.am-bag-no'), races = el.querySelector<HTMLElement>('.am-bag-races');
    if (races) races.innerHTML = vis.map((k) => `<span data-race="${k}">${k}</span>`).join(', ');
    const show = vis.length > 0;
    if (yes) yes.hidden = !show; if (no) no.hidden = show;
    el.classList.toggle('am-y', show); el.classList.toggle('am-n', !show);
  });
  const bySt: Record<string, string[]> = {};
  document.querySelectorAll<HTMLElement>('.stcard-brief[data-races][data-station]').forEach((el) => { bySt[el.dataset.station!] = (el.dataset.races || '').trim().split(/\s+/).filter(Boolean); });
  document.querySelectorAll<SVGElement>('.mainmap .stpick[data-station], .mainmap .stlabel[data-station]').forEach((el) => {
    const rs = bySt[el.dataset.station!]; if (!rs) return;
    el.style.display = (!filtered || rs.some((r) => sel.includes(r))) ? '' : 'none';
  });
}
document.addEventListener('bbu-sync-race', syncRaceChrome);

type Row = { b: string; l?: string; c?: string };
/** tooltip text with a clear hierarchy: bold value / title, then a lighter label */
const rich = (txt: SVGTextElement, rows: Row[], lh: number, x = 0, fsz?: number, y0 = 0) => { const NS2 = 'http://www.w3.org/2000/svg'; txt.textContent = ''; txt.setAttribute('font-weight', '400');
  rows.forEach((r2, i) => { const a1 = document.createElementNS(NS2, 'tspan'); a1.setAttribute('x', String(x)); a1.setAttribute('y', String(y0 + i * lh)); a1.setAttribute('font-weight', '700'); a1.setAttribute('fill', r2.c ?? '#111'); if (fsz && i === 0) a1.setAttribute('font-size', String(fsz)); a1.textContent = r2.b; txt.appendChild(a1);
    if (r2.l) { const a2 = document.createElementNS(NS2, 'tspan'); a2.setAttribute('font-weight', '400'); a2.setAttribute('fill', '#666'); a2.textContent = ' ' + r2.l; txt.appendChild(a2); } }); };
// Layer toggles. No framework; the map is static inline SVG.
const show = (sel: string, on: boolean) => document.querySelectorAll<SVGGElement>(sel).forEach((g) => (g.style.display = on ? '' : 'none'));
document.querySelectorAll<HTMLInputElement>('input[data-layer]').forEach((cb) => cb.addEventListener('change', () => { show(`.mainmap g.layer[data-layer="${cb.dataset.layer}"]`, cb.checked); if (cb.dataset.layer === 'topo') show('svg.mini g.topo', cb.checked); }));

// ---- elevation-profile hover: marker on the main map + matching mini map, readout in the profile ----
type HD = { profile: { W: number; H: number; x: number[]; y: number[] }; courses: Record<string, { color: string; dist: number; s: number[][] }>; time: any };
const hdEl = document.getElementById('hoverdata');
const prof = document.querySelector<SVGSVGElement>('svg.profile');
// screen: trim the empty band above the elevation chart (build-time trim per race subset; the legend moves down with it); print keeps the full frame
let profT = +(prof?.dataset.trim || 0);
const profVB = () => { if (!prof?.dataset.h) return; const pr = matchMedia('print').matches, t = pr ? 0 : profT, W = prof.viewBox.baseVal.width, H = +prof.dataset.h;
  prof.setAttribute('viewBox', `0 ${t} ${W} ${H - t}`); prof.style.setProperty('--pt', t + 'px'); };
const setProfTrim = (t: number) => { profT = t; if (prof) prof.dataset.trim = String(t); profVB(); };
let profT0 = profT;
profVB(); matchMedia('print').addEventListener('change', profVB); addEventListener('beforeprint', () => { profT0 = profT; profT = 0; profVB(); }); addEventListener('afterprint', () => { profT = profT0; profVB(); });
if (hdEl && prof) {
  const HD: HD = JSON.parse(hdEl.textContent || '{}'), NS = 'http://www.w3.org/2000/svg';
  const el = (tag: string, attrs: Record<string, string | number>, parent: Element) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, String(attrs[k])); parent.appendChild(e); return e; };
  const main = document.querySelector<SVGSVGElement>('svg.mainmap')!;
  const mk = (svg: SVGSVGElement, r: number, sw: number) => { const g = el('g', { class: 'hov', style: 'display:none;pointer-events:none' }, svg.querySelector('g.zv') ?? svg); const c = el('circle', { r: r * 0.72, fill: '#111', stroke: '#fff', 'stroke-width': sw * 0.8 }, g); /* race-colour dot, white stroke */ return { g, c }; };
  // one marker per course on the main map, one on each course's own mini map
  const mains: Record<string, ReturnType<typeof mk>> = {}, minis: Record<string, ReturnType<typeof mk>> = {};
  for (const [k, c] of Object.entries(HD.courses)) { mains[k] = mk(main, 13, 5); mains[k].c.setAttribute('fill', c.color); }
  document.querySelectorAll<SVGSVGElement>('svg.mini').forEach((s) => { const k = s.dataset.mini!; minis[k] = mk(s, 12, 4.5); if (HD.courses[k]) minis[k].c.setAttribute('fill', HD.courses[k].color); });
  const pg = el('g', { class: 'hov', style: 'display:none;pointer-events:none' }, prof);
  const vline = el('line', { y1: 0, y2: HD.profile.H, stroke: '#111', 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }, pg);
  const dots: Record<string, Element> = {};
  for (const [k, c] of Object.entries(HD.courses)) dots[k] = el('circle', { r: 7, fill: '#fff', 'stroke-width': 3.5, stroke: c.color }, pg);
  const tipG = el('g', { class: 'tip' }, pg) as SVGGElement, box = el('rect', { fill: '#fff', 'fill-opacity': 0.94, stroke: '#bbb', 'stroke-width': 1, rx: 4 }, tipG);
  const lab = el('text', { 'font-size': 19, 'font-weight': 700 }, tipG), bibs = el('g', {}, tipG);
  const BW: number = (HD.courses as any)._bibw, BH: number = (HD.courses as any)._bibh; delete (HD.courses as any)._bibw; delete (HD.courses as any)._bibh;
  const { W, H } = HD.profile; let [x0, x1] = HD.profile.x, [y0, y1] = HD.profile.y;
  // race filter swaps the chart body (rescaled to the longest visible route): keep the hover's scale in step
  prof.addEventListener('profilescale', (e) => { const d = (e as CustomEvent).detail; [x0, x1] = d.x; [y0, y1] = d.y; });
  // Flow view shows only the 100K profile (coloured by sweep segment): its hover marks only the 100K.
  const flowProf = () => document.documentElement.classList.contains('sweepview') && matchMedia('screen').matches;
  // The Volunteer lines stay on the original 100K scale even when a race filter changes the chart body.
  const sx = () => flowProf() ? HD.profile.x : [x0, x1];
  const sy = () => flowProf() ? HD.profile.y : [y0, y1];
  const X = (m: number) => { const [a, b] = sx(); return ((m - a) / (b - a)) * W; };
  const Y = (ft: number) => { const [a, b] = sy(); return (1 - (ft - a) / (b - a)) * H; };
  const mileAt = (x: number) => { const [a, b] = sx(); return a + (x / W) * (b - a); };
  const profRaceOn = (k: string) => flowProf() ? k === '100K' : raceOn(k);
  const FP = JSON.parse(document.getElementById('flowprofdata')?.textContent || 'null') as null | { passes: [string, number, number][]; segs: Record<string, { name: string; miles: number; sweep: string; color: string }>; b2: null | { pts: number[][]; split: number }; hoverBranches?: { pts: number[][]; code: string }[]; junctions: any[] };
  const all = () => [...Object.values(mains), ...Object.values(minis)];
  const glide = makeGlide(HD.courses, mains, minis, zoomOf); void all;
  const hide = () => { pg.style.display = 'none'; glide.clear(); };
  const move = (ev: PointerEvent) => { { const L = [...prof.querySelectorAll('.plegend')].map((g) => g.getBoundingClientRect()).filter((r) => r.width); if (L.length && ev.clientX >= Math.min(...L.map((r) => r.left)) - 6 && ev.clientX <= Math.max(...L.map((r) => r.right)) + 6 && ev.clientY >= Math.min(...L.map((r) => r.top)) - 6 && ev.clientY <= Math.max(...L.map((r) => r.bottom)) + 6) { hide(); return; } } /* over the race toggles (incl. the gaps between them): no hover readout */
    const ctm = prof.getScreenCTM(); if (!ctm) return;
    const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm.inverse());
    // over a station marker: that station's cutoff time(s) and the overall pace they require, per visible race
    const pc0 = (ev.target as Element).closest?.('g.pcall') as SVGGElement | null;
    if (pc0) { const st = pc0.dataset.st!, mi = +pc0.dataset.mi!; const rows: Row[] = Object.entries(HD.courses).filter(([k]) => profRaceOn(k)).flatMap(([k, c]: [string, any]) => (c.cut as [number, number, string][]).filter(([m, , s2]) => s2 === st && Math.abs(m - mi) < 1.5).map(([m, mm]) => ({ b: `${k} cutoff ${fmt(HD.time.courses[k].start + mm)}`, l: `mi ${m.toFixed(1)} · ${pace(mm / m)}/mi`, c: c.color })));
      if (rows.length) { show(mileAt(p.x), p.y, rows); return; } }
    flowHoverSeg = null;
    if (flowProf() && ev.target instanceof Element) flowHoverSeg = ev.target.closest('g.flowprof .f20k-inset')?.getAttribute('data-seg') ?? null;
    show(flowHoverSeg && FP?.b2 ? FP.b2.split : mileAt(p.x), p.y); // x decides the mile; every visible race marks its position
  };
  // average pace from the start needed to make the next cutoff at or beyond this mile
  const pace = (mpm: number) => { const s = Math.round(mpm * 60); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const cutPace = (c: any, mile: number) => { const n = (c.cut as [number, number][]).find(([m]) => m >= mile - 1e-6 && m > 0); return n ? ` · cutoff pace ${pace(n[1] / n[0])}/mi` : ''; };
  // distance to the next aid station (or finish) along that course
  const nextStop = (c: any, mile: number) => { const n = (c.stops as [number, string][]).find(([m]) => m > mile + 0.05); return n ? `${(n[0] - mile).toFixed(1)} mi to ${n[1]}` : 'at the finish'; }; void cutPace;
  let flowPinned = false, flowHoverSeg: string | null = null;
  prof.addEventListener('flowpin', e => { const d = (e as CustomEvent).detail; const wasPinned = flowPinned; flowPinned = !!d; if (flowPinned && flowProf()) { if (typeof d === 'object' && Number.isFinite(d.mile)) show(d.mile, undefined); } else if (flowPinned) hide(); else if (wasPinned && flowProf()) { hide(); resume(); } });
  const show = (mile: number, py?: number, extra: Row[] = []) => {
    if (mile < 0) return hide();
    // every course that reaches this mile gets a marker; shorter courses show nothing
    const hits = Object.entries(HD.courses).filter(([k, c]) => mile <= c.dist && profRaceOn(k)).map(([k, c]) => ({ k, c, v: routeAt(c.s, mile) }));
    if (!hits.length) return hide();
    hits.sort((a, b) => b.c.dist - a.c.dist); // longest course first (100K on top)
    const px = X(mile); pg.style.display = ''; vline.setAttribute('x1', String(px)); vline.setAttribute('x2', String(px));
    for (const k in dots) (dots[k] as SVGElement).style.display = 'none';
    for (const { k, v } of hits) {
      const ft = v[1], d = dots[k] as SVGElement;
      d.style.display = ''; d.setAttribute('cx', String(X(mile))); d.setAttribute('cy', String(Y(ft)));
    }
    // ONE tracking point on the main map: the course whose line is nearest the pointer (else the longest course here)
    const pick = py == null ? hits[0] : hits.reduce((a, b) => (Math.abs(Y(b.v[1]) - py) < Math.abs(Y(a.v[1]) - py) ? b : a));
    for (const k in HD.courses) glide.set(k, hits.some((h) => h.k === k) ? mile : null); void pick; // every shown race marks its own position at this mile
    if (flowProf() && (flowPinned || !extra.length)) {
      // Reuse the Calendar profile's tracking line; Flow segments use the HTML tooltip.
      for (const k in dots) (dots[k] as SVGElement).style.display = 'none';
      tipG.setAttribute('display', 'none');
      return;
    }
    tipG.removeAttribute('display');
    // readout: one line per course, longest first: course · mile · cumulative gain from the start
    lab.textContent = '';
    // condensed: one line per course: bib · mile · gain so far · pace needed for the next cutoff
    const rows: (Row & { bib?: string })[] = [...hits.map(({ c, v }) => ({ bib: (c as any).bib, b: `${v[0].toFixed(1)} mi`, l: nextStop(c, v[0]) })), ...extra];
    if (flowProf() && FP && !extra.length) {
      let code: string | null = null;
      if (flowHoverSeg) code = flowHoverSeg;
      else if (FP.hoverBranches && py != null && FP.hoverBranches.some(br => br.pts.some(([bx, by], i, pts) => { if (!i) return false; const [ax, ay] = pts[i - 1]; const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy; let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); if (Math.hypot(px - ax - t * dx, py - ay - t * dy) < 7) { code = br.code; return true; } return false; }))) { /* 20K divergence */ }
      else { const ps = FP.passes.find((q, i) => mile >= q[1] && (mile < q[2] || i === FP.passes.length - 1)); code = ps ? ps[0] : null; }
      const sg = code ? FP.segs[code] : null;
      if (code && sg) rows.push({ b: code + ' ' + sg.name, l: sg.miles.toFixed(2) + ' mi · sweep ' + sg.sweep, c: sg.color });
    }
    const LH = 26, lx = flowProf() ? 0 : BW + 6; // Flow view: no race-distance badge, so no room reserved for it
    rich(lab as SVGTextElement, rows, LH, lx, undefined, 13);
    lab.setAttribute('text-anchor', 'start');
    bibs.innerHTML = flowProf() ? '' : rows.filter((r) => r.bib).map((r, i) => `<g transform="translate(0 ${13 + i * LH - 7 - BH / 2})">${r.bib}</g>`).join('');
    const bb = (lab as SVGTextElement).getBBox(); bb.width += bb.x; bb.x = 0;
    box.setAttribute('x', String(bb.x - 5)); box.setAttribute('y', String(Math.min(bb.y, 13 - 7 - BH / 2) - 4)); box.setAttribute('width', String(bb.width + 10)); box.setAttribute('height', String(Math.max(bb.height, rows.length * LH) + 6));
    placeTip(prof, tipG, px, py ?? 20);
  };
  prof.style.touchAction = 'pan-y'; /* vertical swipes still scroll the page (touch-action:none trapped them); horizontal drags still scrub */ prof.style.cursor = 'crosshair';
  // ---- race pages: each race's own elevation chart drives ONE tracking point on that race page's map; readout = distance, elevation,
  // gain so far and the pace needed for the next cutoff (as on the main chart) ----
  document.querySelectorAll<SVGSVGElement>('svg.cprofile').forEach((cp) => {
    const k = cp.dataset.course!, C = HD.courses[k] as any, rm = document.querySelector<SVGSVGElement>(`svg.racemap[data-race="${k}"]`); if (!C) return;
    const PL = +cp.dataset.pl!, CW = +cp.dataset.w!, CH = +cp.dataset.h!, PB = +cp.dataset.pb!, D = +cp.dataset.d!, lo = +cp.dataset.lo!, hi = +cp.dataset.hi!;
    const CX = (m: number) => PL + (m / D) * (CW - PL - 10), CY = (ft: number) => 10 + (1 - (ft - lo) / (hi - lo)) * (CH - PB - 10);
    const g = el('g', { class: 'hov', style: 'display:none;pointer-events:none' }, cp);
    const vl = el('line', { y1: 10, y2: CH - PB, stroke: '#111', 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }, g), dot = el('circle', { r: 7, fill: '#fff', 'stroke-width': 3.5, stroke: C.color }, g);
    const tg = el('g', { class: 'tip' }, g) as SVGGElement, bx = el('rect', { fill: '#fff', 'fill-opacity': 0.94, stroke: '#bbb', 'stroke-width': 1, rx: 4 }, tg), tx = el('text', { 'font-size': 17, 'font-weight': 700, fill: '#1a1a1a' }, tg);
    let mm: { g: SVGElement } | null = null;
    if (rm) { const f = +rm.dataset.f! || 1, vb = rm.viewBox.baseVal, R = vb.width / 90, mg = el('g', { class: 'hov', style: 'display:none;pointer-events:none' }, rm) as SVGElement;
      el('circle', { r: R * 1.35, fill: '#fff' }, mg); el('circle', { r: R, fill: 'none', stroke: C.color, 'stroke-width': R * 0.38 }, mg); el('circle', { r: R * 0.32, fill: '#111' }, mg); mm = { g: mg }; (mm as any).f = f; }
    const st = HD.time.courses[k].start as number;
    const hideC = () => { g.style.display = 'none'; if (mm) mm.g.style.display = 'none'; };
    const cmove = (ev: PointerEvent) => { const ctm = cp.getScreenCTM(); if (!ctm) return; const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm.inverse()), mile = ((p.x - PL) / (CW - PL - 10)) * D;
      if (mile < 0 || mile > D) return hideC();
      const v = routeAt(C.s, mile), x = CX(mile); g.style.display = ''; vl.setAttribute('x1', String(x)); vl.setAttribute('x2', String(x)); dot.setAttribute('cx', String(x)); dot.setAttribute('cy', String(CY(v[1])));
      const n = (C.cut as [number, number, string][]).find(([m]) => m >= mile - 1e-6 && m > 0);
      tx.setAttribute('text-anchor', 'start');
      const ns = (C.stops as [number, string][]).find(([m]) => m > mile + 0.05);
      // over a cutoff / finish-cutoff time pill (finish pills are pushed left of the finish, and pill edges sit > 14 units from the station): that pill's own cutoff
      const pill = (ev.target as Element).closest?.("g.cpcut") as SVGGElement | null, pillMi = pill ? +pill.dataset.mi! : NaN;
      const near = Number.isFinite(pillMi) ? (C.cut as [number, number, string][]).find(([m]) => Math.abs(m - pillMi) < 0.01) : (C.cut as [number, number, string][]).find(([m]) => Math.abs(CX(m) - x) < 14);
      rich(tx as SVGTextElement, near ? [{ b: `${HD.courses[k] && (C.stops as [number, string][]).find(([m]) => Math.abs(m - near[0]) < 0.01)?.[1]} · mi ${near[0].toFixed(1)}` }, { b: `Cutoff ${fmt(st + near[1])}`, l: `${pace(near[1] / near[0])}/mi from the start`, c: C.color }]
        : [{ b: `${v[0].toFixed(1)} mi`, l: ns ? `${(ns[0] - mile).toFixed(1)} mi to ${ns[1]}` : 'at the finish' }], 21); void n;
      const bb = (tx as SVGTextElement).getBBox(); bx.setAttribute('x', String(bb.x - 5)); bx.setAttribute('y', String(bb.y - 3)); bx.setAttribute('width', String(bb.width + 10)); bx.setAttribute('height', String(bb.height + 6));
      placeTip(cp, tg, x, p.y);
      if (mm) { const f = (mm as any).f; mm.g.style.display = ''; mm.g.setAttribute('transform', `translate(${v[7]} ${v[8]})`); void f; /* race-page map coords (its own projection) */ } };
    cp.style.touchAction = 'none'; cp.style.cursor = 'crosshair';
    cp.addEventListener('pointermove', cmove); cp.addEventListener('pointerdown', cmove);
    cp.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hideC(); });
    cp.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') setTimeout(hideC, 1500); });
  });
  // ---- race-day time: timeline cursor, median-runner markers, runner dots; auto-play sweeps the clock ----
  const TM = HD.time, tl = document.querySelector<SVGSVGElement>('svg.timeline');
  // 5-year average race-day temperature: per hour [minute, °F]
  const TD = JSON.parse(document.getElementById('tempdata')?.textContent || '{"s":[],"y":[]}'), TS: number[][] = TD.s;
  const tempAtJS = (m: number, j = 1) => { const i = TS.findIndex((p) => p[0] >= m); if (i < 1) return NaN; const [ma, va] = [TS[i - 1][0], TS[i - 1][j]], [mb, vb] = [TS[i][0], TS[i][j]]; return va + ((vb - va) * (m - ma)) / (mb - ma); };
  // elapsed fraction -> mile on a runner's fitness-class curve (flat steps = aid-station dwell)
  const effAt = (e: { mi: number[]; f: number[] }, f: number) => { if (f <= 0) return 0; if (f >= 1) return e.mi[e.mi.length - 1]; let lo = 0, hi = e.f.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (e.f[m] <= f) lo = m; else hi = m; } return e.mi[lo] + ((e.mi[hi] - e.mi[lo]) * (f - e.f[lo])) / (e.f[hi] - e.f[lo] || 1); };
  const ptAt = (k: string, mile: number) => routeAt(HD.courses[k].s, mile);
  const fmt = (m: number) => { m = ((Math.round(m) % 1440) + 1440) % 1440; const h = Math.floor(m / 60), mi = m % 60; return `${h % 12 || 12}:${String(mi).padStart(2, '0')}${h < 12 ? 'a' : 'p'}`; };
  // runner dots (one per simulated runner) on the main map
  const dotLayer = main.querySelector('g.layer[data-layer="dots"]');
  const dots2: { k: string; T: number; o: number; stop: number; c: SVGCircleElement; j: number; cv: any }[] = [];
  if (dotLayer) for (const [k, C] of Object.entries(TM.courses) as [string, any][]) C.T.forEach((T: number, i: number) => { const c = el('circle', { r: 3.4, fill: HD.courses[k].color, stroke: '#fff', 'stroke-width': 0.9, style: 'display:none;pointer-events:none' }, dotLayer) as SVGCircleElement; dots2.push({ k, T, o: C.off?.[i] ?? 0, stop: C.stop[i], c, j: (dots2.length * 2.399) % 6.283, cv: C.curves[C.fit[i]] }); });
  // leader = the course's eventual first finisher (fastest 2026 time), not whoever is in front right now: course-colour ring around their dot.
  // course record = a ghost runner at course-record pace: course-colour dot with a heavier dark ring. "You" = bib-lookup runner (black ring).
  const dupLead = new Set<number>(), leadRing: Record<string, SVGCircleElement> = {}, leadIdx: Record<string, number> = {}, recDot: Record<string, SVGGElement> = {};
  if (dotLayer) for (const [k, C] of Object.entries(TM.courses) as [string, any][]) {
    leadRing[k] = el('circle', { fill: 'none', stroke: HD.courses[k].color, style: 'display:none;pointer-events:none' }, dotLayer) as SVGCircleElement;
    let bi = -1; dots2.forEach((d, i) => { if (d.k === k && d.stop < 0 && (bi < 0 || d.T < dots2[bi].T)) bi = i; }); leadIdx[k] = bi;
    if (bi >= 0 && C.rec.year === 2026 && Math.abs(dots2[bi].T - C.rec.T) < 0.2) { dupLead.add(bi); leadIdx[k] = -1; } // same performance: course-record dot only
    const g = el('g', { style: 'display:none;pointer-events:none' + (dupLead.has(bi) ? '' : ';opacity:.22') /* course-record marker faded, unless the leader IS the course record (same runner) */ }, dotLayer) as SVGGElement; el('circle', { fill: 'none', stroke: '#111' }, g); el('circle', { fill: 'none', stroke: HD.courses[k].color }, g); el('circle', { fill: HD.courses[k].color, stroke: '#fff' }, g); recDot[k] = g;
  }
  // Segment states come directly from the clock and simulated runner positions.
  const sweepMap: Record<string, Record<string, number[][]>> = JSON.parse(main.querySelector('#sweep-course-data')?.textContent || '{}');
  // Every segment waits for every active runner's final pass, including runners who have not reached it yet.
  const rollingMap: Record<string, Record<string, number[][]>> = structuredClone(sweepMap);
  const returnMap: Record<string, Record<string, number[][]>> = JSON.parse(main.querySelector('#sweep-return-data')?.textContent || '{}');
  for (const [k, own] of Object.entries(returnMap)) for (const [code, intervals] of Object.entries(own)) {
    const target = ((rollingMap[k] ??= {})[code] ??= []);
    target.push(...intervals);
  }
  const sweepLabels = new Map<string, SVGElement>();
  main.querySelectorAll<SVGElement>('g.sweeplayer g.swbadge').forEach(e => sweepLabels.set(e.dataset.sweepSeg!, e));
  const sweepLeaders = new Map<string, SVGElement>();
  main.querySelectorAll<SVGElement>('g.sweeplayer g.sweep-leader').forEach(e => sweepLeaders.set(e.dataset.sweepSeg!, e));
  const sweepRoutes = new Map<string, SVGElement[]>();
  main.querySelectorAll<SVGElement>('g.sweeproute').forEach(e => {
    const code = e.dataset.sweepSeg!;
    if (!sweepRoutes.has(code)) sweepRoutes.set(code, []);
    sweepRoutes.get(code)!.push(e);
  });
  // Aid stations close at their final cutoff across all races, independently of the visible race filters.
  const stationClosures = new Map<string, number>();
  main.querySelectorAll<SVGGElement>('g.stpick[data-station]').forEach(g => {
    if (g.dataset.stationClose !== undefined) stationClosures.set(g.dataset.station!, +g.dataset.stationClose);
  });
  const closedTemplate = main.querySelector<SVGGElement>('g.sweeplayer g.swbadge > g.sweep-closed');
  // The "not yet open" clock is the segment clock itself (g.sweep-waiting), cloned like the closed X.
  const waitingTemplate = main.querySelector<SVGGElement>('g.sweeplayer g.swbadge > g.sweep-waiting');
  const stationOpenings = new Map<string, number>();
  main.querySelectorAll<SVGGElement>('g.stpick[data-station][data-station-open]').forEach(g => {
    stationOpenings.set(g.dataset.station!, +g.dataset.stationOpen!);
  });
  const stationLegs = new Map<string, Record<string, number[][]>>();
  main.querySelectorAll<SVGGElement>('g.stpick[data-station]').forEach(g => {
    if (g.dataset.stationLegs) stationLegs.set(g.dataset.station!, JSON.parse(g.dataset.stationLegs));
  });
  const setStationState = (g: SVGElement, state: '' | 'closed' | 'pending') => {
    if (state) { if (g.dataset.stationState !== state) g.dataset.stationState = state; }
    else if (g.dataset.stationState !== undefined) delete g.dataset.stationState;
  };
  // Same placement as the closed X: upper right of the station marker.
  const addStationBadge = (marker: SVGGraphicsElement, template: SVGGElement, cls: string) => {
    const badge = template.cloneNode(true) as SVGGElement;
    const circle = badge.querySelector('circle')!;
    const dot = marker.querySelector<SVGUseElement>('use[href="#mk-dot"]');
    const scale = +((dot?.getAttribute('transform') || '').match(/scale\(([-\d.]+)\)/)?.[1] ?? 1);
    const d = Math.sqrt(2000) / 2 * .95 * scale;
    const wrapper = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    wrapper.setAttribute('class', cls);
    wrapper.setAttribute('aria-hidden', 'true');
    const transform = 'translate(' + (d - +circle.getAttribute('cx')!) + ' ' + (-d - +circle.getAttribute('cy')!) + ')';
    wrapper.setAttribute('transform', transform);
    wrapper.appendChild(badge);
    for (const child of marker.children) child.classList.add('station-original');
    marker.appendChild(wrapper);
  };
  const updateStations = (t: number) => {
    // Like segments, stations wait for runners who were here or approaching when the final cutoff passed.
    const waitingStations = new Set<string>();
    if (t >= 0) for (const [st, at] of stationClosures) {
      if (t + 1e-6 < at) continue;
      const legs = stationLegs.get(st) ?? {};
      for (const d of dots2) {
        const own = legs[d.k];
        if (!own) continue;
        const C = TM.courses[d.k], f = (t - C.start - d.o) / d.T;
        if (f < 0 || f > 1) continue;
        const mile = effAt(d.cv, f);
        if (d.stop >= 0 && mile >= d.stop) continue;
        const atCutoff = (at - C.start - d.o) / d.T;
        if (atCutoff < 0 || atCutoff > 1) continue;
        const startMile = effAt(d.cv, atCutoff);
        if (d.stop >= 0 && startMile >= d.stop) continue;
        // The previous station belongs to that station; this leg includes dwelling at its destination.
        if (own.some(([from, to]) => startMile > from && startMile <= to && mile > from && mile <= to)) {
          waitingStations.add(st);
          break;
        }
      }
    }
    const closed = (st: string) => {
      const at = stationClosures.get(st);
      return t >= 0 && at !== undefined && t + 1e-6 >= at && !waitingStations.has(st);
    };
    // Open/closed station indicators are shown on the main map only, never on the elevation profile.
    const markers = [...main.querySelectorAll<SVGGraphicsElement>('g.stpick[data-station] g.marker')];
    for (const marker of markers) {
      const st = marker.getAttribute('data-station') ?? '';
      const isClosed = closed(st);
      const opens = stationOpenings.get(st);
      const isPending = !isClosed && t >= 0 && opens !== undefined && t + 1e-6 < opens;
      if (isClosed && closedTemplate && !marker.querySelector(':scope > .station-closed')) addStationBadge(marker, closedTemplate, 'station-closed');
      if (isPending && waitingTemplate && !marker.querySelector(':scope > .station-waiting')) addStationBadge(marker, waitingTemplate, 'station-waiting');
      setStationState(marker, isClosed ? 'closed' : isPending ? 'pending' : '');
    }
    main.querySelectorAll<SVGElement>('g.stlabel[data-station]').forEach(label => {
      setStationState(label, closed(label.dataset.station!) ? 'closed' : '');
    });
  };

  const updateSweeps = (t: number) => {
    const waiting = new Set<string>();
    const due = new Set<string>();
    if (t >= 0) for (const [code, label] of sweepLabels) if (t + 1e-6 >= +label.dataset.sweepAt!) due.add(code);
    if (due.size) for (const d of dots2) {
      const C = TM.courses[d.k], f = (t - C.start - d.o) / d.T;
      if (f > 1) continue;
      const mile = effAt(d.cv, f);
      if (d.stop >= 0 && mile >= d.stop) continue; // dropped at a cutoff
      const own = sweepMap[d.k]; if (!own) continue;
      for (const code of due) {
        if (waiting.has(code)) continue;
        if ((rollingMap[d.k]?.[code] ?? []).some(([from, to]) => mile < to && (d.stop < 0 || d.stop > from))) waiting.add(code);
      }
    }
    updateStations(t);
    for (const [code, label] of sweepLabels) {
      const open = label.dataset.openAt;
      const state = t < 0 ? 'open' : due.has(code) && !waiting.has(code) ? 'closed' : open !== undefined && t + 1e-6 < +open ? 'pending' : 'open';
      if (label.dataset.state !== state) {
        label.dataset.state = state;
      }
      const leader = sweepLeaders.get(code);
      if (leader && leader.dataset.state !== state) leader.dataset.state = state;
      for (const route of sweepRoutes.get(code) ?? []) {
        if (route.dataset.state !== state) {
          route.dataset.state = state;
          route.classList.toggle('swept', state === 'closed');
          route.classList.toggle('sweep-pending', state === 'pending');
        }
      }
      // Runner view: same states, same fade classes, on the masked copies of the course.
      for (const fade of runnerFades.get(code) ?? []) {
        if (fade.dataset.state !== state) {
          fade.dataset.state = state;
          fade.classList.toggle('swept', state === 'closed');
          fade.classList.toggle('sweep-pending', state === 'pending');
          fade.style.display = state === 'open' ? 'none' : '';
        }
      }
      for (const cut of runnerCuts.get(code) ?? []) {
        const hide = state !== 'open';
        const want = hide ? '' : 'none';
        if (cut.style.display !== want) cut.style.display = want;
      }
    }
    updateRunnerCourseMask(t);
  };
  const runnerFades = new Map<string, SVGGElement[]>(), runnerCuts = new Map<string, SVGGElement[]>();
  main.querySelectorAll<SVGGElement>('g.runner-fade[data-sweep-seg]').forEach(g => { const k = g.dataset.sweepSeg!; runnerFades.set(k, [...(runnerFades.get(k) ?? []), g]); });
  main.querySelectorAll<SVGGElement>('g.runner-cut[data-sweep-seg]').forEach(g => { const k = g.dataset.sweepSeg!; runnerCuts.set(k, [...(runnerCuts.get(k) ?? []), g]); });
  const runnerAccess = main.querySelector<SVGGElement>('g.layer[data-layer="access"]');
  const updateRunnerCourseMask = (t: number) => {
    if (!runnerAccess) return;
    const on = t >= 0 && !document.documentElement.classList.contains('sweepview') && matchMedia('screen').matches
      && [...runnerCuts.values()].some(gs => gs.some(g => g.style.display !== 'none'));
    if (on) { if (runnerAccess.getAttribute('mask') !== 'url(#runner-course-mask)') runnerAccess.setAttribute('mask', 'url(#runner-course-mask)'); }
    else if (runnerAccess.getAttribute('mask') === 'url(#runner-course-mask)') runnerAccess.removeAttribute('mask');
  };
  document.addEventListener('bbu-viewchange', () => updateSweeps(tShown));
  let tShown = -1, hovY = -1; // hovY: pointer y in the timeline (−1 = auto-play: time only)
  const pc = (mpm: number) => { const v = Math.round(mpm * 60); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };
  // next cutoff after t for course k (optionally at one station): [mile, minutes after start, station]
  const nextCut = (k: string, t: number, st?: string) => ((HD.courses[k] as any).cut as [number, number, string][]).find(([, m, s2]) => TM.courses[k].start + m >= t && (!st || s2 === st));
  const paceRows = (t: number): Row[] => {
    if (!tl || hovY < 0) return [];
    const sTop = +tl.dataset.stop!, sr = +tl.dataset.sr!, sBot = +tl.dataset.sbot!, order = Object.keys(TM.courses).filter((k) => raceOn(k));
    if (hovY >= sTop && hovY < sBot) { // busiest-times row: that station's next cutoff per course + required pace
      const st = (tl.dataset.stations || '').split(',')[Math.floor((hovY - sTop) / sr)]; if (!st) return [];
      // cutoffs whose mark (its full width) overlaps the hovered 15-min cell
      const gEl = tl.querySelector<SVGGElement>(`g.tlst[data-station="${CSS.escape(st)}"]`), cw = +(gEl?.dataset.cw || 0);
      const here: Row[] = (JSON.parse(gEl?.dataset.cuts || '[]') as [number, string][]).filter(([ct, k]) => raceOn(k) && Math.abs(ct - t) <= cw / 2 + 1).map(([ct, k]) => ({ b: `${gEl?.dataset.name ?? st} cutoff ${fmt(ct)}`, l: k, c: HD.courses[k].color }));
      if (here.length) return here; // only directly over a cutoff bar does the vertical position matter
    }
    return order.flatMap((k) => { const n = nextCut(k, t); if (!n || t < TM.courses[k].start) return [];
      return [{ b: k, c: HD.courses[k].color, l: `next cutoff ${fmt(TM.courses[k].start + n[1])} · ${pc(n[1] / n[0])}/mi needed` }]; });
  };
  // navy night and gold day during the race-day simulation; strengths are set in styles.css
  // day / night indicator on the big map during the race-day simulation: badge (sun / twilight / moon + clock) and a light night tint
  const sky = TM.sun as { dawn: number; sunrise: number; sunset: number; dusk: number };
  const tint = dotLayer ? el('rect', { class: 'map-daynight map-night', x: -200000, y: -200000, width: 400000, height: 400000, fill: '#1a3d95', 'fill-opacity': 0, style: 'pointer-events:none;--sky-weight:0' }, dotLayer) as SVGRectElement : null;
  const dayTint = dotLayer ? el('rect', { class: 'map-daynight map-day', x: -200000, y: -200000, width: 400000, height: 400000, fill: '#c18a2a', 'fill-opacity': 0, style: 'pointer-events:none;--sky-weight:0' }, dotLayer) as SVGRectElement : null;
  if (tint) dotLayer!.insertBefore(tint, dotLayer!.firstChild);
  if (dayTint) dotLayer!.insertBefore(dayTint, dotLayer!.firstChild);
  const setMapSky = (n: number | null) => { tint?.style.setProperty('--sky-weight', String(n ?? 0)); dayTint?.style.setProperty('--sky-weight', String(n === null ? 0 : 1 - n)); };
  const badge = document.createElement('div'); badge.className = 'daynight ui'; badge.style.display = 'none'; main.parentElement!.appendChild(badge);
  // darkness 0..1 blended through civil twilight (dawn -> sunrise, sunset -> dusk), smoothstep for a gradual change
  const ss = (a: number, b: number, x: number) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
  const dark = (t: number) => { const m = ((t % 1440) + 1440) % 1440; return (m < 720 ? 1 - ss(sky.dawn - 20, sky.sunrise + 10, m) : ss(sky.sunset - 10, sky.dusk + 20, m)); };
  const phase = (t: number) => { const m = ((t % 1440) + 1440) % 1440; return m < sky.dawn || m >= sky.dusk ? 'night' : m < sky.sunrise || m >= sky.sunset ? 'twilight' : 'day'; };
  // runner-dot size: slightly larger on desktop, noticeably larger on phones (DS = factor over the original 3.4 radius)
  const DS = matchMedia('(max-width:699px)').matches ? 1.9 : 1.25;
  const setTime = (t: number) => {
    tShown = t; updateSweeps(t); const z = (zoomOf(main) < 1 ? 0.6 : 1) / zoomOf(main); /* regional view: dots stay, a bit smaller (like the station markers) */ document.dispatchEvent(new CustomEvent('racetime', { detail: t }));
    if (!Object.keys(TM.courses).some(raceOn)) { badge.style.display = 'none'; setMapSky(null); } else { const ph = phase(t); badge.style.display = ''; badge.dataset.phase = ph; badge.textContent = `${ph === 'day' ? '☀' : ph === 'twilight' ? '◐' : '☾'} ${fmt(t)} · ${ph === 'day' ? 'daylight' : ph === 'twilight' ? ((((t % 1440) + 1440) % 1440) < 720 ? 'dawn' : 'dusk') : 'dark'}${Number.isFinite(tempAtJS(t)) ? ` · ${Math.round(tempAtJS(t))}°F` : ''}`; /* 5y avg hourly temperature at the animation time (same data as the timeline) */ setMapSky(dark(t)); }
    const ends: Record<string, { lead?: [number, any]; last?: [number, any] }> = {};
    for (const d of dots2) {
      const C = TM.courses[d.k], f = (t - C.start - d.o) / d.T; const mile = effAt(d.cv, f);
      if (!raceOn(d.k) || f < 0 || f > 1 || (d.stop >= 0 && mile >= d.stop) || dupLead.has(dots2.indexOf(d))) { d.c.style.display = 'none'; continue; } // not started / finished / dropped (DNF)
      // spread runners slightly so a crowd reads as a crowd, not one dot
      const p = ptAt(d.k, mile), j = d.j;
      d.c.style.display = ''; d.c.setAttribute('cx', String(p[2] + Math.cos(j) * 3)); d.c.setAttribute('cy', String(p[3] + Math.sin(j) * 3)); d.c.setAttribute('r', String(3.4 * DS * z)); d.c.setAttribute('fill', HD.courses[d.k].color); d.c.setAttribute('stroke', '#fff'); d.c.setAttribute('stroke-width', String(0.9 * DS * z));
      const E = (ends[d.k] ??= {}); if (!E.last || mile < E.last[0]) E.last = [mile, d];
    }
    for (const k in leadIdx) { const d = dots2[leadIdx[k]]; if (d && d.c.style.display !== 'none') (ends[k] ??= {}).lead = [0, d]; }
    for (const [k, g] of Object.entries(recDot)) {
      const C = TM.courses[k], f = (t - C.start) / C.rec.T; if (!raceOn(k) || f < 0 || f > 1) { g.style.display = 'none'; continue; }
      const p = ptAt(k, effAt(C.curves[C.rec.fit], f)), cs = g.querySelectorAll('circle'); g.style.display = ''; g.setAttribute('transform', `translate(${p[2]} ${p[3]})`);
      cs[0].setAttribute('r', String(8.4 * DS * z)); cs[0].setAttribute('stroke-width', String(1.6 * DS * z)); cs[1].setAttribute('r', String(6.2 * DS * z)); cs[1].setAttribute('stroke-width', String(2.6 * DS * z)); cs[2].setAttribute('r', String(3.4 * DS * z)); cs[2].setAttribute('stroke-width', String(0.9 * DS * z));
      g.parentNode!.appendChild(g);
    }
    for (const k in leadRing) leadRing[k].style.display = 'none';
    // leader = standard dot + course-colour ring with a small gap; last runner = hollow ring (white fill, course-colour stroke). Small, drawn on top.
    for (const [k, E] of Object.entries(ends)) for (const [q, lead] of [[E.last, false], [E.lead, true]] as const) {
      if (!q) continue; const c = q[1].c as SVGCircleElement, col = HD.courses[k].color;
      if (lead) { const R = leadRing[k]; R.setAttribute('cx', c.getAttribute('cx')!); R.setAttribute('cy', c.getAttribute('cy')!); R.setAttribute('r', String(6.6 * DS * z)); R.setAttribute('stroke-width', String(2.2 * DS * z)); R.style.display = ''; c.parentNode!.appendChild(c); c.parentNode!.appendChild(R); continue; }
      c.setAttribute('r', String(4.2 * DS * z)); c.setAttribute('fill', '#fff'); c.setAttribute('stroke', col); c.setAttribute('stroke-width', String(2 * DS * z));
      if (c.nextSibling) c.parentNode!.appendChild(c);
    }
    glide.clear(); // no median-runner markers during time play (profile distance-hover markers are separate)
    if (tl) {
      const t0 = +tl.dataset.t0!, t1 = +tl.dataset.t1!, lx = +tl.dataset.lx!, rx = +tl.dataset.rx!, x = lx + ((t - t0) / (t1 - t0)) * (rx - lx);
      const cur = tl.querySelector<SVGGElement>('g.tlcursor')!, txt = cur.querySelector('text')!, bx = cur.querySelector('rect')!, tg = cur.querySelector<SVGGElement>('g.tip')!;
      cur.style.display = ''; cur.querySelector('path')!.setAttribute('transform', `translate(${x} 0)`);
      const tc = Math.round(tempAtJS(t));
      txt.setAttribute('text-anchor', 'start'); txt.setAttribute('font-size', '15');
      rich(txt as SVGTextElement, [{ b: fmt(t), l: Number.isFinite(tc) ? `· ${tc}°F` : '' }, ...paceRows(t)], 20, 0, 17);
      const bb = (txt as SVGTextElement).getBBox(); bx.setAttribute('x', String(bb.x - 5)); bx.setAttribute('y', String(bb.y - 3)); bx.setAttribute('width', String(bb.width + 10)); bx.setAttribute('height', String(bb.height + 6));
      if (hovY >= 0) placeTip(tl, tg, x, hovY); else placeTip(tl, tg, x, 0);

      
    }
  };
  const clearTime = () => { tShown = -1; updateSweeps(-1); hovY = -1; badge.style.display = 'none'; setMapSky(null); Object.values(recDot).forEach((g) => (g.style.display = 'none')); Object.values(leadRing).forEach((g) => (g.style.display = 'none')); dots2.forEach((d) => (d.c.style.display = 'none')); glide.clear(); tl?.querySelectorAll<SVGGElement>('g.sun').forEach((g) => (g.style.opacity = '')); const cur = tl?.querySelector<SVGGElement>('g.tlcursor'); if (cur) cur.style.display = 'none'; };
  main.addEventListener('zoomchange', () => { glide.redraw(); if (tShown >= 0) setTime(tShown); });
  document.querySelectorAll('svg.mini').forEach((m) => m.addEventListener('zoomchange', () => glide.redraw()));
  // auto-play (web only): slow sweep of the race-day clock, looping; off for reduced motion; pause persisted
  // play window: first race start → last runner off course (latest finish across all courses); loops back to the first start
  // loop window: first start -> last runner off course of the VISIBLE races only (race filter), 10 min padding each side
  // loop window: earliest start → latest official finish cutoff of the visible races (all races if none/All selected)
  let PA = 0, PB = 1;
  const finishCutoff = (k: string, C: any) => {
    const cuts = (HD.courses as any)[k]?.cut as [number, number, string][] | undefined;
    if (cuts?.length) return C.start + cuts[cuts.length - 1][1];
    return C.start + 2 + Math.max(...C.T);
  };
  const span = () => {
    const entries = (Object.entries(TM.courses) as [string, any][]).filter(([k]) => raceOn(k));
    const S = entries.length ? entries : (Object.entries(TM.courses) as [string, any][]);
    PA = Math.min(...S.map(([, C]) => C.start));
    PB = Math.max(...S.map(([k, C]) => finishCutoff(k, C)));
    if (!(PB > PA)) PB = PA + 1;
  };
  span(); document.addEventListener('change', (e) => { if ((e.target as Element).matches?.('input[data-race], input[data-race-all]')) span(); });
  document.querySelector('svg.profile')?.addEventListener('click', () => setTimeout(span, 0));
  const LOOP_S = 90, KEY = 'bbu-autoplay-paused';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let paused = localStorage.getItem(KEY) === '1', user = false, t0 = 0, f0 = 0, raf = 0, last = 0;
  const running = () => !reduced && !paused && !user && !document.hidden && !matchMedia('print').matches;
  const clampClock = () => {
    if (tShown < 0) return;
    const t = Math.min(PB, Math.max(PA, tShown));
    f0 = (t - PA) / (PB - PA || 1); t0 = 0;
    if (t !== tShown) setTime(t);
  };
  document.addEventListener('racesel', () => { span(); clampClock(); });
  main.addEventListener('bbu-map-reset', (e) => { e.preventDefault(); span(); fitMapToSelection(); f0 = 0; t0 = 0; setTime(PA); });
  const tick = (t: number) => {
    raf = 0; if (!running()) return;
    if (!t0) t0 = t - f0 * LOOP_S * 1000;
    const f = (((t - t0) / 1000 / LOOP_S) % 1); f0 = f;
    setTime(PA + f * (PB - PA)); last = t; // every frame, continuous (fractional) clock
    raf = requestAnimationFrame(tick);
  };
  const start = () => { if (!raf && running()) { t0 = 0; raf = requestAnimationFrame(tick); } };
  const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'zplay'; btn.dataset.z = 'play'; // icon-only play / pause on the main map, beside its zoom reset (same control style)
  const label = () => { btn.innerHTML = paused ? icon('play') : icon('pause'); btn.setAttribute('aria-label', paused ? 'Play race-day animation' : 'Pause race-day animation'); btn.setAttribute('aria-pressed', String(!paused)); };
  if (!reduced) { label(); const zc = document.querySelector('svg.mainmap')?.parentElement?.querySelector('.zctl'); (zc ?? prof.parentElement!).appendChild(btn); }
  if (!reduced) setTimeout(() => { const zc = document.querySelector('svg.mainmap')?.parentElement?.querySelector('.zctl'); if (zc && btn.parentElement !== zc) zc.appendChild(btn); }); // zoom controls are created later (initZoom)
  btn.addEventListener('click', () => { paused = !paused; localStorage.setItem(KEY, paused ? '1' : '0'); label(); if (paused) { stop(); clearTime(); } else start(); });
  const suspend = () => { user = true; stop(); };
  const resume = () => { user = false; start(); };
  // profile: distance hover (unchanged)
  // Re-entering the embedded page may deliver pointermove without pointerenter.
  prof.addEventListener('pointermove', (e: PointerEvent) => {
    if (flowProf() && !user && (e.pointerType === 'mouse' || e.buttons)) { suspend(); clearTime(); }
    move(e);
  }); prof.addEventListener('pointerdown', (e) => { suspend(); clearTime(); move(e); });
  prof.addEventListener('pointerenter', () => { suspend(); clearTime(); });
  prof.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { if (!(flowPinned && flowProf())) { hide(); resume(); } } });
  let touchClear: ReturnType<typeof setTimeout> | undefined;
  const cancelTouchClear = () => { if (touchClear !== undefined) { clearTimeout(touchClear); touchClear = undefined; } };
  // A delayed touch cleanup must not erase a newer interaction on the profile.
  prof.addEventListener('pointermove', cancelTouchClear);
  prof.addEventListener('pointerdown', cancelTouchClear);
  prof.addEventListener('pointerup', (e) => { cancelTouchClear(); if (e.pointerType !== 'mouse') touchClear = setTimeout(() => { touchClear = undefined; if (!(flowPinned && flowProf())) { hide(); resume(); } }, 1500); });
  // timeline: hover scrubs the clock; a click seeks playback to that time and plays on from there (starting it if paused).
  // After a click, hover stays out of the way until the pointer leaves the chart so the playback is visible.
  if (tl) {
    let seek = false;
    const tAt = (e: PointerEvent | MouseEvent) => { const ctm = tl.getScreenCTM(); if (!ctm) return null; const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse()), lx = +tl.dataset.lx!, rx = +tl.dataset.rx!; const t = TM.t0 + ((p.x - lx) / (rx - lx)) * (TM.t1 - TM.t0); return t < TM.t0 || t > TM.t1 ? null : { t, y: p.y }; };
    const tmove = (e: PointerEvent) => { if (seek) return; const q = tAt(e); if (!q) return; hovY = q.y; hide(); setTime(q.t); };
    tl.style.cursor = 'crosshair';
    tl.addEventListener('pointerenter', () => { if (!seek) suspend(); }); tl.addEventListener('pointermove', tmove); tl.addEventListener('pointerdown', (e) => { if (!seek) { suspend(); tmove(e); } });
    tl.addEventListener('click', (e) => { const q = tAt(e); if (!q || reduced) return;
      seek = true; paused = false; localStorage.setItem(KEY, '0'); label(); hovY = -1;
      f0 = Math.min(0.9999, Math.max(0, (q.t - PA) / (PB - PA))); stop(); user = false; t0 = 0; setTime(PA + f0 * (PB - PA)); start(); });
    tl.addEventListener('pointerleave', (e) => { if (seek) { seek = false; return; } if (e.pointerType === 'mouse') { clearTime(); resume(); } });
    tl.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') setTimeout(() => { if (seek) return; clearTime(); resume(); }, 1500); });
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  addEventListener('beforeprint', () => { stop(); hide(); clearTime(); }); addEventListener('afterprint', start);
  start();
}

// keep the main-map logo exactly the rendered size of the header logo above the mini maps
const hdrLogo = document.querySelector<HTMLImageElement>('.hdr .logo img'), mapSvg = document.querySelector<SVGSVGElement>('svg.mainmap'), mapLogo = mapSvg?.querySelector<SVGImageElement>('image.maplogo');
const syncLogo = () => {
  if (!hdrLogo || !mapSvg || !mapLogo || matchMedia('print').matches) return;
  const k = mapSvg.getBoundingClientRect().width / mapSvg.viewBox.baseVal.width, w = hdrLogo.getBoundingClientRect().width / k;
  if (k > 0 && w > 0) { mapLogo.setAttribute('width', w.toFixed(1)); mapLogo.setAttribute('height', (w * 776 / 730).toFixed(1)); }
};
addEventListener('resize', syncLogo); hdrLogo?.addEventListener('load', syncLogo); syncLogo();
// logo stays the topmost map element even if anything is appended to the map later
const logoTop = () => { const a = mapLogo?.parentElement; if (a && mapSvg && mapSvg.lastElementChild !== a) mapSvg.appendChild(a); }; addEventListener('load', logoTop); new MutationObserver(logoTop).observe(mapSvg ?? document.createElement('svg'), { childList: true });
addEventListener('beforeprint', () => { if (mapLogo) { mapLogo.setAttribute('width', String(1.45 * 72)); mapLogo.setAttribute('height', String(1.45 * 72 * 776 / 730)); } });
addEventListener('afterprint', syncLogo);

initZoom();


// PDF downloads: keep the native download when supported; otherwise open a separate tab, never inside this page.
{ const prepare = (e: Event) => {
    const a = e.target instanceof Element ? e.target.closest('a') : null;
    if (!a) return;
    const href = a.getAttribute('href') || a.getAttribute('xlink:href');
    if (!href) return;
    try {
      if (!/\.pdf$/i.test(new URL(href, document.baseURI).pathname)) return;
    } catch { return; }
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener');
  };
  document.addEventListener('click', prepare, true);
  document.addEventListener('auxclick', prepare, true);
}


// ---- course pages: print one course only ----
// print = the generated PDFs (single source of truth): open them in a new tab to print from there
document.querySelectorAll<HTMLButtonElement>('button.printone').forEach((b) => b.addEventListener('click', () => { open(`course-${b.dataset.course}.pdf`, '_blank'); }));
addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'p') { e.preventDefault(); open('big-bend-ultra-2027-map.pdf', '_blank'); } });

// ---- floor plans: wheel zoom toward the cursor, drag / touch pan, pinch, double-click reset; web only (reset in print) ----
document.querySelectorAll<HTMLElement>('.fp-zoom:not(.fp-static)').forEach((box) => {
  const st = box.querySelector<HTMLElement>('.fp-stage')!; let k = 1, x = 0, y = 0;
  const clamp = () => { k = Math.min(8, Math.max(1, k)); const w = box.clientWidth, h = box.clientHeight; x = Math.min(0, Math.max(w - w * k, x)); y = Math.min(0, Math.max(h - h * k, y)); st.style.transform = k === 1 ? '' : `translate(${x}px,${y}px) scale(${k})`; };
  const zoomAt = (f: number, cx: number, cy: number) => { const nk = Math.min(8, Math.max(1, k * f)); x = cx - ((cx - x) * nk) / k; y = cy - ((cy - y) * nk) / k; k = nk; clamp(); };
  box.querySelectorAll<HTMLButtonElement>('.fp-zoomctl button').forEach((b) => { b.addEventListener('click', () => { if (b.dataset.z === 'reset') { k = 1; x = y = 0; clamp(); } else zoomAt(b.dataset.z === 'in' ? 1.5 : 1 / 1.5, box.clientWidth / 2, box.clientHeight / 2); }); b.addEventListener('dblclick', (e) => e.stopPropagation()); });
  box.addEventListener('dblclick', () => { k = 1; x = y = 0; clamp(); });
  box.addEventListener('wheel', (e) => { e.preventDefault(); const r = box.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  const pts = new Map<number, { x: number; y: number }>(); let last: { x: number; y: number; d: number } | null = null;
  const state = () => { const p = [...pts.values()], r = box.getBoundingClientRect(), cx = p.reduce((s, q) => s + q.x, 0) / p.length - r.left, cy = p.reduce((s, q) => s + q.y, 0) / p.length - r.top; return { x: cx, y: cy, d: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 }; };
  st.addEventListener('pointerdown', (e) => { st.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); last = state(); st.classList.add('drag'); });
  st.addEventListener('pointermove', (e) => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); const s = state(); if (last) { x += s.x - last.x; y += s.y - last.y; if (s.d && last.d) zoomAt(s.d / last.d, s.x, s.y); else clamp(); } last = s; });
  const up = (e: PointerEvent) => { pts.delete(e.pointerId); last = pts.size ? state() : null; if (!pts.size) st.classList.remove('drag'); };
  st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
  addEventListener('beforeprint', () => { k = 1; x = y = 0; clamp(); });
  // merged web viewer: Finish line / Full view jump buttons (instant); default view on load = Finish line; re-applied on resize until the user pans / zooms
  if (box.classList.contains('fp-viewer')) {
    const F = box.dataset.full!.split(',').map(Number), V = box.dataset.finish!.split(',').map(Number), bt = [...box.querySelectorAll<HTMLButtonElement>('.fp-vbtn')];
    let mode: string | null = 'finish';
    const go = (m: string) => { mode = m; const W = box.clientWidth, H = box.clientHeight; if (!W || !H) return;
      if (m === 'full') { k = 1; x = y = 0; } else { const s = W / F[2], fx = (V[0] - F[0]) * s, fy = (V[1] - F[1]) * s, fw = V[2] * s, fh = V[3] * s; k = Math.min(W / fw, H / fh); x = (W - fw * k) / 2 - fx * k; y = (H - fh * k) / 2 - fy * k; }
      clamp(); bt.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === m))); };
    bt.forEach((b) => { b.addEventListener('click', (e) => { e.stopPropagation(); go(b.dataset.view!); }); b.addEventListener('dblclick', (e) => e.stopPropagation()); b.addEventListener('pointerdown', (e) => e.stopPropagation()); });
    const free = () => { mode = null; bt.forEach((b) => b.setAttribute('aria-pressed', 'false')); };
    box.addEventListener('wheel', free, { passive: true }); st.addEventListener('pointermove', () => { if (pts.size) free(); }); box.querySelectorAll('.fp-zoomctl button').forEach((b) => b.addEventListener('click', free));
    box.addEventListener('dblclick', () => go('full'));
    go('finish'); addEventListener('load', () => mode && go(mode)); new ResizeObserver(() => mode && go(mode)).observe(box); }
});

// embed: a modal dialog's viewport is the whole auto-height iframe, so pin open lightboxes to the HOST viewport (embed.js sends the iframe top and
// the host window height); embed.js keeps the host scroll position while a lightbox is open and restores it on close
let hostTop = 0;
let hostNavPin = 0;
const inEmbed = document.documentElement.classList.contains('embed') && parent !== window;
let hostFull = false;
/** Scroll a target so it sits just below the host (Squarespace) bar and the map top nav. */
function scrollToTarget(target: HTMLElement, behavior: ScrollBehavior = 'smooth') {
  const nav = document.querySelector<HTMLElement>('.topnav');
  const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - (nav?.offsetHeight || 0));
  if (inEmbed) parent.postMessage({ type: 'bbu-scroll-to', top, behavior }, '*');
  else window.scrollTo({ top, behavior });
}
/** Top of the embed / map, sitting just below the host (Squarespace) header. */
function scrollToOverview(behavior: ScrollBehavior = 'smooth') {
  if (inEmbed) parent.postMessage({ type: 'bbu-scroll-to', top: 0, behavior }, '*');
  else window.scrollTo({ top: 0, behavior });
}
function syncNavToggles() {
  const flow = document.documentElement.classList.contains('sweepview');
  for (const [view, on] of [['calendar', !flow], ['flow', flow]] as const) {
    const el = document.querySelector<HTMLElement>('.topnav .navsegments a[href="#' + view + '"]');
    if (!el) continue;
    el.classList.toggle('nav-toggle-on', on);
    el.setAttribute('aria-checked', String(on));
    el.tabIndex = on ? 0 : -1;
  }
  positionNavPill();
}
let navPillActive: HTMLElement | null = null;
let navPillHidden = false;
function positionNavPill() {
  const group = document.querySelector<HTMLElement>('.topnav .navsegments');
  const pill = group?.querySelector<HTMLElement>(':scope > .nav-toggle-pill');
  const active = group?.querySelector<HTMLElement>(':scope > a.nav-toggle-on');
  if (!group || !pill || !active) return;
  const g = group.getBoundingClientRect(), a = active.getBoundingClientRect();
  if (!g.width || !g.height || !a.width) { navPillHidden = true; return; }
  const scale = group.offsetWidth && Math.abs(g.width - group.offsetWidth) > 1 ? g.width / group.offsetWidth : 1;
  const left = (a.left - g.left) / scale - group.clientLeft + (parseFloat(getComputedStyle(active).borderLeftWidth) || 0) + 2;
  const width = a.width / scale - (parseFloat(getComputedStyle(active).borderLeftWidth) || 0) - (parseFloat(getComputedStyle(active).borderRightWidth) || 0) - 4;
  const l = left + 'px', w = width + 'px';
  if (pill.style.left === l && pill.style.width === w) { navPillActive = active; navPillHidden = false; return; }
  const changed = navPillActive !== null && navPillActive !== active && !navPillHidden;
  const moving = !navPillHidden && pill.getAnimations().some(animation => animation.playState === 'running');
  navPillHidden = false;
  if (!changed && !moving) {
    pill.style.transition = 'none';
    pill.style.left = l;
    pill.style.width = w;
    void pill.offsetWidth;
    pill.style.removeProperty('transition');
  } else {
    pill.style.left = l;
    pill.style.width = w;
  }
  navPillActive = active;
}
{ const group = document.querySelector<HTMLElement>('.topnav .navsegments');
  if (group) {
    positionNavPill();
    const observer = new ResizeObserver(() => positionNavPill());
    observer.observe(group);
    group.querySelectorAll(':scope > a').forEach(a => observer.observe(a));
    // The current-page marker changes after the view switches and can change the toggle's width.
    new MutationObserver(() => positionNavPill()).observe(group, { subtree: true, attributes: true, attributeFilter: ['class', 'aria-current'] });
    const nav = document.querySelector('.topnav');
    if (nav) new MutationObserver(() => positionNavPill()).observe(nav, { attributes: true, attributeFilter: ['class'] });
  }
}
/** Flow view: the main map shows the volunteer sweep segments (same colours and codes as the PDF page). */
function setSweepView(on: boolean) {
  document.documentElement.classList.toggle('sweepview', on);
  applyFlowView(on && !matchMedia('print').matches);
  document.dispatchEvent(new Event('bbu-viewchange'));
  syncNavToggles();
}
function exitFlowForOverview() {
  if (document.documentElement.classList.contains('sweepview')) setSweepView(false);
  setRaceView('cal');
  for (const kind of ['race', 'cat']) {
    const selected = [...document.querySelectorAll<HTMLInputElement>('input[data-' + kind + ']')].filter((i) => i.checked);
    if (!selected.length) continue;
    selected.forEach((i) => { i.checked = false; });
    const all = document.querySelector<HTMLInputElement>('input[data-' + kind + '-all]');
    if (all) { all.checked = true; all.dispatchEvent(new Event('change', { bubbles: true })); }
  }
  document.querySelectorAll<SVGSVGElement>('svg.mainmap').forEach((svg) => zoomToBox(svg, null));
  syncNavToggles();
}
/** Scroll only as far as needed to bring the whole main map into view (never further down to the flow chart). */
function scrollToFitMainMap(behavior: ScrollBehavior = 'smooth') {
  const map = document.querySelector<SVGElement>('svg.mainmap'); if (!map) return;
  const nav = document.querySelector<HTMLElement>('.topnav');
  const navH = nav?.offsetHeight || 0;
  const mr = map.getBoundingClientRect();
  const mapTop = mr.top + window.scrollY, mapBot = mr.bottom + window.scrollY;
  let vh: number, visTop: number, visBottom: number;
  if (inEmbed) {
    vh = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--host-vh')) * 100 || innerHeight;
    visTop = Math.max(0, -hostTop);
    // the host viewport bottom, in iframe coordinates (the iframe starts below the host header)
    visBottom = inEmbed ? -hostTop + vh : 0;
  } else { vh = innerHeight; visTop = window.scrollY; visBottom = visTop + vh; }
  const gap = 8;
  let target = visTop;
  if (mapBot - mapTop + navH + gap <= visBottom - visTop) {
    const hi = mapTop - navH - gap;      // largest scroll that keeps the map top below the nav
    const lo = mapBot - visBottom + gap;        // smallest scroll that keeps the map bottom in view
    if (visTop > hi) target = hi; else if (visTop < lo) target = lo;
  } else target = mapTop - navH - gap;   // map taller than the view: align its top
  target = Math.max(0, target);
  if (Math.abs(target - visTop) < 2) {
    // Embed: visTop is an iframe coordinate. If the iframe still starts below the host viewport,
    // target can equal visTop even though the main map is off screen, so still ask the host to scroll.
    if (!inEmbed) return;
    const mapScreenTop = hostTop + mr.top;
    const mapScreenBot = hostTop + mr.bottom;
    if (mapScreenTop >= -1 && mapScreenBot <= vh + 1) return;
  }
  if (inEmbed) parent.postMessage({ type: 'bbu-scroll-to', top: target, behavior }, '*');
  else window.scrollTo({ top: target, behavior });
}
function setRaceView(k: 'cal' | 'tl') {
  const pg = document.querySelector<HTMLElement>('.vw'); if (!pg) return;
  pg.dataset.view = k;
  document.getElementById('vw-cal')?.classList.toggle('on', k === 'cal');
  document.getElementById('vw-tl')?.classList.toggle('on', k === 'tl');
  syncNavToggles();
  dispatchEvent(new Event('resize'));
}
function markSitenav(href: string | null) {
  document.querySelectorAll<HTMLAnchorElement>('.sitenav a, .topnav .navtoggles a').forEach((a) => {
    const on = !!href && a.getAttribute('href') === href;
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}
function fitModal(d: HTMLDialogElement) { if (!inEmbed) return; if (hostFull) { for (const k of ['position', 'inset', 'top', 'height', 'margin']) d.style.removeProperty(k); return; } const hv = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--host-vh')) * 100 || innerHeight;
  const y = Math.max(0, Math.min(-hostTop, document.documentElement.scrollHeight - hv)); Object.assign(d.style, { position: 'fixed', inset: 'auto 0 auto 0', top: y + 'px', height: hv + 'px', margin: '0' }); }
function embedModal(d: HTMLDialogElement, open: boolean) { if (!inEmbed) return; if (open) fitModal(d); parent.postMessage({ type: 'bbu-modal', open }, '*'); }
// embed.js answers bbu-modal with bbu-full: the iframe now covers the whole host window, so the dialog is an ordinary full-viewport modal;
// the page behind is scrolled to what the host showed, so the backdrop matches. On close the iframe returns to its slot, scrolled back to 0.
if (inEmbed) addEventListener('message', (e) => { const m = e.data; if (e.source !== parent || !m || m.type !== 'bbu-full') return; hostFull = !!m.on;
  const root = document.documentElement;
  if (hostFull) { root.style.setProperty('--host-vw', m.w / 100 + 'px'); root.style.setProperty('--host-vh', m.h / 100 + 'px'); root.classList.add('hostfull'); scrollTo(0, Math.max(0, -m.top)); }
  else { root.classList.remove('hostfull'); scrollTo(0, 0); document.querySelectorAll<HTMLDialogElement>('dialog.lightbox').forEach((d) => { if (!d.open) for (const k of ['position', 'inset', 'top', 'height', 'margin']) d.style.removeProperty(k); }); }
  document.querySelectorAll<HTMLDialogElement>('dialog.lightbox[open]').forEach(fitModal); dispatchEvent(new Event('resize')); });
// ---- ?view=embed inside an iframe (dist/embed.js): report the content height to the parent so it can size the iframe ----
if (document.documentElement.classList.contains('embed') && parent !== window) {
  let last = 0; const post = () => { const h = document.documentElement.scrollHeight; if (Math.abs(h - last) > 1) { last = h; parent.postMessage({ type: 'bbu-embed-height', height: h }, '*'); } };
  // host viewport from embed.js -> --host-vw/--host-vh (1% of the parent window), so vh/vw size limits follow the HOST screen, not the auto-height iframe
  let hv = '';
  addEventListener('message', (e) => { const d = e.data; if (e.source !== parent || !d || d.type !== 'bbu-host-viewport' || !(d.w > 0 && d.h > 0)) return;
    const v = d.w + 'x' + d.h; if (v === hv) return; hv = v; const s = document.documentElement.style; s.setProperty('--host-vw', d.w / 100 + 'px'); s.setProperty('--host-vh', d.h / 100 + 'px'); });
  // pinned navbar inside the auto-height iframe: embed.js sends the iframe's top edge in the host window; shift the navbar down by what scrolled out
  // Touch screens: the position arrives a frame or more after the host has already scrolled (the host scrolls on the compositor), so a
  // pinned navbar would ride along with the page and snap back ("droop"). There it hides as soon as the host scrolls (or a vertical swipe
  // starts) and fades back in, already in place, once the scroll has been still for ~180 ms. Mouse / trackpad desktops keep the live pin.
  const touchUI = matchMedia('(hover: none) and (pointer: coarse)');
  let navY = 0, navT = 0;
  const navEl = () => document.querySelector<HTMLElement>('.topnav');
  const reveal = () => { const nav = navEl(); if (!nav) return; nav.classList.remove('navhide'); nav.classList.add('navshow'); };
  const hideNav = () => { const nav = navEl(); if (!nav || hostNavReady || !touchUI.matches) return; clearTimeout(navT); navT = setTimeout(reveal, 180) as unknown as number;
    if (!nav.classList.contains('navhide')) { nav.classList.remove('navshow'); nav.classList.add('navhide'); document.dispatchEvent(new Event('bbu-nav-hide')); } };

  // Newer host scripts display a fixed copy of this navbar in the host window.
  let hostNavReady = false, hostNavShown = false, hostNavSnapshot = '';
  const publishHostNav = () => {
    const nav = navEl(); if (!nav) return;
    const clone = nav.cloneNode(true) as HTMLElement;
    clone.removeAttribute('style');
    clone.classList.remove('pinned', 'navhide', 'navshow','hostnav-away');
    const css = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"]');
    const top = nav.getBoundingClientRect().top + window.scrollY;
    const transform = nav.style.transform;
    const offset = transform ? top - navY : top;
    const root = document.documentElement;
    const data = { type: 'bbu-nav-content', html: clone.outerHTML, css: css?.href || new URL('styles.css', document.baseURI).href,
      htmlClass: root.className.replace(/\bhostfull\b/g, '').trim(), htmlStyle: '--host-vw:' + root.style.getPropertyValue('--host-vw') + ';--host-vh:' + root.style.getPropertyValue('--host-vh'),
      bodyClass: document.body.className, offset,
      hidden: !!document.querySelector('dialog[open]') || root.classList.contains('cal-fs') };
    const snap = JSON.stringify(data);
    if (snap !== hostNavSnapshot) { hostNavSnapshot = snap; parent.postMessage(data, '*'); }
  };
  let hostNavEnabled = false, hostNavQueued = false;
  const queueHostNav = () => {
    if (!hostNavEnabled || hostNavQueued) return;
    hostNavQueued = true;
    requestAnimationFrame(() => { hostNavQueued = false; publishHostNav(); });
  };
  addEventListener('message', (e) => {
    const d = e.data; if (e.source !== parent || !d) return;
    const nav = navEl(); if (!nav) return;
    if (d.type === 'bbu-nav-host' && !hostNavEnabled) {
      hostNavEnabled = true;
      publishHostNav();
      new MutationObserver(queueHostNav).observe(nav, { subtree: true, childList: true, attributes: true, characterData: true, attributeFilter: ['class','aria-current','aria-expanded','href','hidden'] });
      new MutationObserver(queueHostNav).observe(document.documentElement, { attributes: true, attributeFilter: ['class','style'] });
      document.querySelectorAll('dialog').forEach(dlg => new MutationObserver(queueHostNav).observe(dlg, { attributes: true, attributeFilter: ['open'] }));
      new ResizeObserver(queueHostNav).observe(nav);
    } else if (d.type === 'bbu-nav-ready') {
      hostNavReady = true;
      clearTimeout(navT);
      nav.style.transform = '';
      nav.classList.remove('pinned','navhide','navshow');
      document.documentElement.classList.add('hostnav');
      hostNavSnapshot = '';
      publishHostNav();
    } else if (d.type === 'bbu-nav-visible') {
      hostNavShown = !!d.visible;
      nav.classList.toggle('hostnav-away', hostNavShown);
    } else if (d.type === 'bbu-nav-click' && Number.isInteger(d.index)) {
      const el = nav.querySelectorAll<HTMLElement>('a,button')[d.index];
      if (el) {
        // The mirror represents the original navigation action; forward only internal actions.
        if (el.tagName !== 'A' || (el.getAttribute('href') || '').startsWith('#')) el.click();
      }
    } else if (d.type === 'bbu-nav-close' && nav.classList.contains('menu-open')) {
      document.dispatchEvent(new Event('bbu-nav-hide'));
    }
  });
  for (const type of ['wheel','touchstart','pointerdown']) addEventListener(type, () => parent.postMessage({ type: 'bbu-user-scroll' }, '*'), { passive: true });
  parent.postMessage({ type: 'bbu-nav-init' }, '*');

  addEventListener('message', (e) => { const d = e.data; if (e.source !== parent || !d || d.type !== 'bbu-host-scroll' || !Number.isFinite(d.top)) return;
    const nav = navEl(); if (!nav) return;
      const chrome = Number(d.chrome) > 0 ? +d.chrome : 0;
      const y = Math.max(0, Math.min(-d.top + chrome, document.documentElement.scrollHeight - nav.offsetHeight - nav.offsetTop));
    if (hostNavReady) {
      navY=y; hostNavPin=y; hostTop=d.top;
      document.querySelectorAll<HTMLDialogElement>('dialog.lightbox[open]').forEach(fitModal);
      return;
    }
    // pinned (or leaving / entering the pin) and moving: hide until the scroll settles; at rest in its natural slot (y = 0) it scrolls with the page as normal content
    if (Math.abs(y - navY) > 0.5 && (y > 0 || navY > 0) && !hostFull) hideNav();
    navY = y;
    nav.style.transform = y ? `translateY(${y}px)` : ''; nav.classList.toggle('pinned', y > 0); hostTop = d.top; document.querySelectorAll<HTMLDialogElement>('dialog.lightbox[open]').forEach(fitModal); });
  // a host-page swipe (embed.js forwards its first move) or a vertical swipe on our own page hides the pinned bar before the scroll even starts
  addEventListener('message', (e) => { if (e.source === parent && e.data?.type === 'bbu-host-touchmove' && navY > 0 && !hostFull) hideNav(); });
  { let x0 = 0, y0 = 0, pan = false;
    addEventListener('touchstart', (e: TouchEvent) => { const t = e.touches[0]; if (!t) return; x0 = t.clientX; y0 = t.clientY; pan = !!(e.target as Element)?.closest?.('.zhost, .fp-zoom, .cv-scroll, svg.mainmap, .navlayers .lpanel, .sitenav, dialog'); }, { passive: true });
    addEventListener('touchmove', (e: TouchEvent) => { const t = e.touches[0]; if (!t || pan || navY <= 0 || hostFull) return; const dx = t.clientX - x0, dy = t.clientY - y0; if (Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx)) hideNav(); }, { passive: true }); }
  // first report only after the web fonts are in (a fallback-font height would shrink, then grow, the reserved iframe)
  const go = () => { new ResizeObserver(post).observe(document.body); post(); }; (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => document.readyState === 'complete' ? go() : addEventListener('load', go, { once: true }));
}

// ---- race filter: checkboxes (all on initially) hide the unchecked races everywhere: map zoom boxes + labels + runner dots, elevation
// lines + markers, timeline bands (restacked), heat map (recomputed from per-race counts), cutoff marks and race cards ----
{
  const NSf = 'http://www.w3.org/2000/svg', root = document.documentElement;
  const tlsvg = document.querySelector<SVGSVGElement>('svg.timeline'), tld = tlsvg?.querySelector('script.tldata');
  const TL = tld ? JSON.parse(tld.textContent || '{}') : null;
  const HDt = JSON.parse(document.getElementById('hoverdata')?.textContent || '{}').time;
  const heatRamp = (v: number) => { const S = [[255, 244, 222], [247, 182, 92], [214, 72, 40], [140, 18, 18], [74, 8, 8]], x = Math.min(1, Math.max(0, v)) * (S.length - 1), i = Math.min(S.length - 2, Math.floor(x)), f = x - i; return 'rgb(' + S[i].map((a, j) => Math.round(a + (S[i + 1][j] - a) * f)).join(',') + ')'; };
  const HD0 = JSON.parse(document.getElementById('hoverdata')?.textContent || '{}'); let origProf: { s: string; x: number[]; y: number[]; t?: number } | null = null, profVariants: Promise<any> | null = null;
  const heatSrc = JSON.parse(document.getElementById('heatdata')?.textContent || 'null');
  // race filter: "All" checked + no individual race checked = every race; checking races shows only those; unchecking the last reverts to All
  // Distance checkboxes exist in Layers and on the calendar; unique race keys, and every copy stays in sync.
  const raceKeys = () => [...new Set([...document.querySelectorAll<HTMLInputElement>('input[data-race]')].map((i) => i.dataset.race!))];
  const picked = (all: string[]) => { const p = [...new Set([...document.querySelectorAll<HTMLInputElement>('input[data-race]')].filter((i) => i.checked).map((i) => i.dataset.race!))]; return p.length ? p : all; };
  const apply = (force?: string[]) => {
    const all = raceKeys(), on = force ?? picked(all);
    for (const k of all) { const key = 'off' + k.replace(/\W/g, ''); if (on.includes(k)) delete root.dataset[key]; else root.dataset[key] = '1'; }
    // main map + page 1 charts + race cards
    document.querySelectorAll<SVGElement | HTMLElement>('.mainmap [data-course], .tlcut [data-course]').forEach((e) => (e.style.display = on.includes(e.dataset.course!) ? '' : 'none'));
    // page-1 elevation chart: body for exactly the visible races, scaled to the longest visible route
    { const pb = document.querySelector<SVGGElement>('svg.profile g.pbody'), prof2 = pb?.ownerSVGElement; if (pb && prof2) { const key = on.join(',');
      origProf ??= { s: pb.innerHTML, x: HD0.profile.x, y: HD0.profile.y, t: +(prof2.dataset.t0 ??= prof2.dataset.trim || '0') };
      const put = (v: { s: string; x: number[]; y: number[]; t?: number }) => { pb.innerHTML = v.s; setProfTrim(v.t ?? 0); prof2.dispatchEvent(new CustomEvent('profilescale', { detail: v })); };
      if (on.length === all.length) put(origProf); else (profVariants ??= fetch('profiles.json').then((r) => r.json())).then((V) => { if (V[key] && picked(all).join(',') === key) put(V[key]); }); } }
    // main map: race routes in race colours when fewer than all races are shown, and zoom to fit them (reset for all / none)
    { const mm = document.querySelector<SVGSVGElement>('svg.mainmap'), sub = on.length > 0 && on.length < all.length, bb = [Infinity, Infinity, -Infinity, -Infinity];
      document.querySelectorAll<SVGGElement>('.mainmap g.raceroute').forEach((g) => { const vis = sub && on.includes(g.dataset.rc!); g.style.display = vis ? '' : 'none'; if (vis) { const b = g.dataset.bb!.split(',').map(Number); bb[0] = Math.min(bb[0], b[0]); bb[1] = Math.min(bb[1], b[1]); bb[2] = Math.max(bb[2], b[2]); bb[3] = Math.max(bb[3], b[3]); } });
      if (mm) zoomToBox(mm, sub && !force ? { x0: bb[0], y0: bb[1], x1: bb[2], y1: bb[3] } : null); }
    // heat-map cutoff marks shared by several races at one station + time: the row height is split evenly among the VISIBLE races (all heat maps)
    document.querySelectorAll<SVGGElement>('g.tlcut[data-r]').forEach((g) => { const [lo, hi] = g.dataset.r!.split(',').map(Number), vis = [...g.querySelectorAll<SVGElement>('[data-course]')].filter((r) => on.includes(r.dataset.course!)), n = vis.length, sh = (hi - lo) / Math.max(1, n);
      vis.forEach((r, j) => { const ya = lo + j * sh + (j ? 0.75 : 0), yb = lo + (j + 1) * sh - (j < n - 1 ? 0.75 : 0); r.setAttribute('y', ya.toFixed(1)); r.setAttribute('height', (yb - ya).toFixed(1)); }); });
    // zoom boxes default (Erik, Oct 21 2026): shown with all races, hidden when a subset of races is picked; a manual Layers toggle of
    // "Zoom boxes" overrides the default for the rest of the visit (race changes no longer touch it). Print (force = all races) shows them unless the user turned them off.
    show('.mainmap g.layer[data-layer="zoom"]', !!(force || on.length === all.length));
    // "All" / per-race checkboxes (Layers + calendar) stay in sync: All checked and individuals unchecked when every race is on
    if (!force) { const only = on.length !== all.length; document.querySelectorAll<HTMLInputElement>('input[data-race]').forEach((i) => { i.checked = only && on.includes(i.dataset.race!); });
      document.querySelectorAll<HTMLInputElement>('input[data-race-all]').forEach((i) => { i.checked = !only; }); }
    // timeline: restack the visible races
    if (TL && tlsvg) { const acc = TL.xs.map(() => 0), mx = Math.max(1, ...TL.xs.map((_: number, i: number) => on.reduce((s, k) => s + (TL.v[k]?.[i] ?? 0), 0)));
      const Y = (v: number) => TL.base - (v / mx) * TL.hgt;
      for (const k of Object.keys(TL.v)) { const band = tlsvg.querySelector<SVGPathElement>(`g.tlrow[data-course="${k}"] path`), top = tlsvg.querySelector<SVGPathElement>(`path.ln[data-course="${k}"]`); if (!band || !top) continue;
        const vis = on.includes(k); band.style.display = top.style.display = vis ? '' : 'none'; if (!vis) continue;
        const lo = acc.slice(); TL.xs.forEach((_: number, i: number) => (acc[i] += TL.v[k][i]));
        const up = TL.xs.map((x: number, i: number) => `${x},${Y(acc[i]).toFixed(1)}`), dn = TL.xs.map((x: number, i: number) => `${x},${Y(lo[i]).toFixed(1)}`).reverse();
        band.setAttribute('d', `M${up.join('L')}L${dn.join('L')}Z`); { let d = '', pen = false; for (let i = 0; i < TL.xs.length - 1; i++) { const th = (j: number) => Math.abs(TL.v[k][j] ?? 0) > 1e-6, on2 = th(i) || th(i + 1); if (on2) { if (!pen) d += `M${up[i]}`; d += `L${up[i + 1]}`; } pen = on2; } top.setAttribute('d', d || 'M0,0'); } } }
    // heat map: per-race counts summed over the visible races (same scales: S/F own, aid stations shared)
    if (heatSrc && tlsvg) { const sum = (st: string) => { const by = heatSrc[st] as Record<string, number[]>; const n = Math.max(...Object.values(by).map((a) => a.length)); return Array.from({ length: n }, (_, i) => on.reduce((s, k) => s + (by[k]?.[i] ?? 0), 0)); };
      const sums: Record<string, number[]> = Object.fromEntries(Object.keys(heatSrc).map((st) => [st, sum(st)])), G = Math.max(1, ...Object.entries(sums).filter(([st]) => st !== 'S/F').flatMap(([, a]) => a));
      tlsvg.querySelectorAll<SVGGElement>('g.tlst').forEach((g) => { const st = g.dataset.station!, a = sums[st]; if (!a) return; const m = Math.max(1, ...a); void G;
        g.querySelectorAll<SVGRectElement>('rect.hc').forEach((rc) => { const v = a[+rc.dataset.i!] || 0; rc.style.display = v ? '' : 'none'; rc.setAttribute('fill-opacity', (0.06 + 0.9 * Math.sqrt(Math.min(1, v / m))).toFixed(2)); }); }); }
    void NSf; void HDt; syncRaceChrome(); if (!force) document.dispatchEvent(new Event('racesel'));
  };
  document.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement; if (!(t instanceof HTMLInputElement)) return;
    if (t.matches('input[data-race-all]')) { document.querySelectorAll<HTMLInputElement>('input[data-race]').forEach((i) => (i.checked = false)); apply(); }
    else if (t.matches('input[data-race]')) { const k = t.dataset.race!, on = t.checked; document.querySelectorAll<HTMLInputElement>(`input[data-race="${k}"]`).forEach((i) => { i.checked = on; }); apply(); }
  });
  // elevation legend: click a race to toggle it (same as its checkbox)
  // toggle the shared race filter (all Layers / calendar copies); unchecking the last race reverts to All
  document.querySelector('svg.profile')?.addEventListener('click', (e) => { const g = (e.target as Element).closest<SVGGElement>('g.plegend'); if (!g) return; const cb = document.querySelector<HTMLInputElement>(`input[data-race="${g.dataset.legend}"]`); if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change', { bubbles: true })); } });
  // print always shows every race (the filter is a screen view only)
  addEventListener('beforeprint', () => apply(raceKeys())); addEventListener('afterprint', () => apply());
}

// ---- lightboxes: race card -> full (print-view) race page; aid station -> station details ----
{
  const rbox = document.getElementById('racebox') as HTMLDialogElement | null, sbox = document.getElementById('stationbox') as HTMLDialogElement | null;
  let moved: { el: HTMLElement; parent: Node; next: Node | null } | null = null;
  const restore = () => { if (moved) { moved.parent.insertBefore(moved.el, moved.next); moved = null; } };
  const openRace = (k: string) => { if (!rbox) return; const pg = document.getElementById(`course-${k}`); if (!pg) return; restore();
    moved = { el: pg, parent: pg.parentNode!, next: pg.nextSibling }; rbox.querySelector('.lb-body')!.appendChild(pg); if (!rbox.open) { embedModal(rbox, true); rbox.showModal(); } rbox.scrollTop = 0; };
  rbox?.addEventListener('close', () => { embedModal(rbox, false); restore(); if (/^#course-/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); });
  document.querySelectorAll<HTMLButtonElement>('.rc-open').forEach((b) => b.addEventListener('click', () => { openRace(b.dataset.course!); history.replaceState(null, '', `#course-${b.dataset.course}`); }));
  // print from inside a lightbox: put the page back first so print order is unchanged
  addEventListener('beforeprint', () => { if (rbox?.open) { const k = moved?.el.dataset.course; restore(); rbox.close(); /* put the race page back synchronously (the dialog close event is async) */ if (k && document.body.classList.contains('printone')) document.querySelectorAll('.coursepage').forEach((p) => p.classList.toggle('on', (p as HTMLElement).dataset.course === k)); } if (sbox?.open) sbox.close(); });
  let curSt = '';
  const openStation = (k: string) => { if (!sbox) return; curSt = k; const t = document.getElementById(`st-${k === 'S/F' ? 'SF' : k}`) as HTMLTemplateElement | null; if (!t) return;
    const body = sbox.querySelector('.lb-body')!; body.innerHTML = ''; body.appendChild(t.content.cloneNode(true));
    stMap(body.querySelector<HTMLElement>('.st-map'), k, 0.75);
    document.dispatchEvent(new Event('bbu-sync-race'));
    if (!sbox.open) { embedModal(sbox, true); sbox.showModal(); } };
  // zoomed map: a copy of the main map framed on station k (zoom transform reset); hh = half height / half width of the frame
  /* zf = main frame width / zoomed frame half-width: 6 = 3x the main map's base scale, where its scale bar reads 1 mi (zoom.ts rule: 1 mi from 2.625x up to 5.25x) */
  /* per-station framing overrides (Erik): station at the far left of the frame, route across the right */
  const ST_LEFT = new Set(['2']);
  function stMap(host: HTMLElement | null, k: string, hh: number, zf = 6) {
    const main = document.querySelector<SVGSVGElement>('svg.mainmap'), mk = main?.querySelector<SVGGElement>(`g.stpick[data-station="${CSS.escape(k)}"] g.marker`);
    if (main && host && mk) { const m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(mk.getAttribute('transform') || ''); if (m) { const x = +m[1], y = +m[2], R = main.viewBox.baseVal.width / zf;
      const cl = main.cloneNode(true) as SVGSVGElement; restoreStationMap(cl); cl.removeAttribute('id'); cl.classList.remove('mainmap'); cl.classList.add('stzoom'); cl.querySelectorAll('g.hov,.daynight,g.layer[data-layer="dots"] circle,g.layer[data-layer="dots"] rect,g.layer[data-layer="zoom"],g.layer[data-layer="topo"],g.layer[data-layer="park"],g.layer[data-layer="region"],image.maplogo,g.legend,g.scalebar').forEach((e) => e.remove()); cl.classList.remove('z1mi'); cl.querySelectorAll('[filter]').forEach((e) => e.removeAttribute('filter')); /* no filters: they make Chromium rasterize the whole PDF page */ cl.querySelectorAll<SVGGElement>('g.zv').forEach((g) => g.removeAttribute('transform'));
      const VB = main.viewBox.baseVal, fw = 2 * R, fh = 2 * hh * R;
      /* Erik: race-map treatment (no topo, park boundaries or zoom boxes; removed above) and a frame filled with the route(s) through this station:
         among frames (inside the map) that keep the station marker and its own label fully in, take the one showing the most route length (station may sit at the edge) */
      const lbox = (g: Element) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const add = (a: number, b: number, c: number, d: number) => { x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d); };
        g.querySelectorAll('text,tspan').forEach((t) => { if (t.tagName === 'text' && t.querySelector('tspan')) return; const tx = t.tagName === 'tspan' ? t.closest('text')! : t, fs = +(tx.getAttribute('font-size') || 20), X = +(t.getAttribute('x') ?? tx.getAttribute('x') ?? 0), Y = +(t.getAttribute('y') ?? tx.getAttribute('y') ?? 0), w = (t.textContent || '').length * fs * 0.62, an = tx.getAttribute('text-anchor'), xl = an === 'middle' ? X - w / 2 : an === 'end' ? X - w : X; add(xl, Y - fs * 0.6, xl + w, Y + fs * 0.6); });
        g.querySelectorAll('path').forEach((p) => { const n = (p.getAttribute('d') || '').match(/-?[\d.]+/g)?.map(Number) ?? []; for (let i = 0; i + 1 < n.length; i += 2) add(n[i], n[i + 1], n[i], n[i + 1]); });
        const ax = +(g.getAttribute('data-ax') || NaN), ay = +(g.getAttribute('data-ay') || NaN); if (!isNaN(ax)) add(ax - 22, ay - 22, ax + 22, ay + 22); return { x0, y0, x1, y1 }; };
      const own = cl.querySelector(`g.stlabel[data-station="${CSS.escape(k)}"]`);
      /* far-left stations: their own label goes just right of and below the marker (no leader), so the marker can sit at the left edge */
      if (own && ST_LEFT.has(k)) { own.querySelectorAll('path.leader').forEach((p) => p.remove()); const b0 = lbox(own); own.removeAttribute('data-ax'); const b1 = lbox(own); own.setAttribute('transform', `translate(${(x + 40 - b1.x0).toFixed(1)} ${(y + 2 - b1.y0).toFixed(1)})`); void b0; }
      const ob0 = own ? lbox(own) : { x0: x, y0: y, x1: x, y1: y }, sh = own && ST_LEFT.has(k) ? /translate\(([-\d.]+) ([-\d.]+)\)/.exec(own.getAttribute('transform') || '') : null, ob = sh ? { x0: ob0.x0 + +sh[1], x1: ob0.x1 + +sh[1], y0: ob0.y0 + +sh[2], y1: ob0.y1 + +sh[2] } : ob0, M = 3;
      const RM = k === 'S/F' ? 44 : 36, rx0 = Math.min(ob.x0, x - RM) - M, ry0 = Math.min(ob.y0, y - RM) - M, rx1 = Math.max(ob.x1, x + RM) + M, ry1 = Math.max(ob.y1, y + RM) + M; /* marker + its red-cross badge */
      const mi = +(main.querySelector<SVGGElement>('g.scalebar')?.dataset.ppmi || 80), rp: number[][] = [], seenQ = new Set<string>(); void mi; /* all route near enough to matter (shared stretches counted once) — no 1 mi limit */
      main.querySelectorAll('g.raceroute path').forEach((p) => { const n = (p.getAttribute('d') || '').match(/-?[\d.]+/g)?.map(Number) ?? []; for (let i = 2; i + 1 < n.length; i += 2) { const a = [n[i - 2], n[i - 1]], b = [n[i], n[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let t = 0; t < L; t += 3) { const q = [a[0] + (b[0] - a[0]) * t / L, a[1] + (b[1] - a[1]) * t / L]; const key = Math.round(q[0] / 3) + ',' + Math.round(q[1] / 3); if (!seenQ.has(key) && Math.abs(q[0] - x) < 2 * fw && Math.abs(q[1] - y) < 2 * fh) { seenQ.add(key); rp.push(q); } } } });
      const lo = (a: number, b: number) => [Math.max(a, b)], cx1 = Math.min(VB.x + VB.width - fw, rx0), cx0 = ST_LEFT.has(k) ? cx1 : Math.max(VB.x, rx1 - fw), cy0 = Math.max(VB.y, ry1 - fh), cy1 = Math.min(VB.y + VB.height - fh, ry0); void lo;
      let vx = Math.max(VB.x, Math.min(VB.x + VB.width - fw, x - R)), vy = Math.max(VB.y, Math.min(VB.y + VB.height - fh, y - R * hh));
      if (cx0 <= cx1 && cy0 <= cy1) { let best = -1; for (let X = cx0; X <= cx1 + 0.01; X += Math.max(2, (cx1 - cx0) / 40)) for (let Y = cy0; Y <= cy1 + 0.01; Y += Math.max(2, (cy1 - cy0) / 40)) {
          const n = rp.filter((q) => q[0] > X + 2 && q[0] < X + fw - 2 && q[1] > Y + 2 && q[1] < Y + fh - 2).length, sc = n - Math.hypot(X + R - x, Y + fh / 2 - y) * 1e-3; if (sc > best) { best = sc; vx = X; vy = Y; } } }
      else console.warn('[stmap] station + label do not fit the frame', k);
      /* every station map: a trail/road name the frame edge would cut is slid along its own line to a stretch fully inside, or dropped (curved and straight) */
      const placed: number[][] = [], mks: number[][] = [], obs = own ? [...own.querySelectorAll('text')].map((tx) => { const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.appendChild(tx.cloneNode(true)); const b = lbox(g), dx = sh ? +sh[1] : 0, dy = sh ? +sh[2] : 0; return { x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy }; }) : []; /* the station's own label, line by line */ cl.querySelectorAll('g.stpick g.marker').forEach((g) => { const t = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(g.getAttribute('transform') || ''); if (t && +t[1] > vx - 30 && +t[1] < vx + fw + 30 && +t[2] > vy - 30 && +t[2] < vy + fh + 30) mks.push([+t[1], +t[2]]); });
      cl.querySelectorAll<SVGTextElement>('g.layer[data-layer="labels"] text').forEach((t) => { const fs = +(t.getAttribute('font-size') || 24), mg = fs * 0.6 + 4, inF = (px: number, py: number) => px > vx + mg && px < vx + fw - mg && py > vy + mg && py < vy + fh - mg, tp = t.querySelector('textPath');
        if (!tp) { const xs: number[] = []; const ys: number[] = []; [t, ...t.querySelectorAll('tspan')].forEach((e) => { const X = e.getAttribute('x'), Y = e.getAttribute('y'); if (X != null && Y != null) { xs.push(+X); ys.push(+Y); } }); const w = Math.max(...[...t.querySelectorAll('tspan')].map((e) => (e.textContent || '').length), (t.textContent || '').length) * fs * 0.31;
          if (!xs.length || xs.some((X, n) => !inF(X - w, ys[n]) || !inF(X + w, ys[n]))) t.remove(); return; }
        const pa = cl.querySelector(`[id="${CSS.escape((tp.getAttribute('href') || '').slice(1))}"]`), n = (pa?.getAttribute('d') || '').match(/-?[\d.]+/g)?.map(Number) ?? [], P: number[][] = []; for (let q = 0; q + 1 < n.length; q += 2) { if (P.length) { const [ax, ay] = P[P.length - 1], sl = Math.hypot(n[q] - ax, n[q + 1] - ay), ns = Math.floor(sl / 4); for (let u = 1; u < ns; u++) P.push([ax + (n[q] - ax) * u / ns, ay + (n[q + 1] - ay) * u / ns]); } P.push([n[q], n[q + 1]]); } /* sampled every ~4 units */
        const cum = [0]; for (let q = 1; q < P.length; q++) cum.push(cum[q - 1] + Math.hypot(P[q][0] - P[q - 1][0], P[q][1] - P[q - 1][1])); const L = cum[cum.length - 1] || 0, tl = (tp.textContent || '').length * fs * 0.55 + 8;
        let bs = 0, be = -1, rs = -1; for (let q = 0; q <= P.length; q++) { const ok = q < P.length && inF(P[q][0], P[q][1]); if (ok && rs < 0) rs = q; if (!ok && rs >= 0) { if (cum[q - 1] - cum[rs] > be - bs) { bs = cum[rs]; be = cum[q - 1]; } rs = -1; } }
        /* keep clear of station markers in the frame, the station's own label and names already placed */
        const span = (c: number) => P.filter((_, q) => cum[q] >= c - tl / 2 && cum[q] <= c + tl / 2), rd = (pt: number[], b: { x0: number; y0: number; x1: number; y1: number }) => Math.hypot(Math.max(b.x0 - pt[0], 0, pt[0] - b.x1), Math.max(b.y0 - pt[1], 0, pt[1] - b.y1));
        const clear = (c: number) => { const sp = span(c); if (!sp.length) return -1; let d = Infinity; for (const pt of sp) { for (const m of mks) d = Math.min(d, Math.hypot(pt[0] - m[0], pt[1] - m[1]) - RM - fs * 0.6); for (const b of obs) d = Math.min(d, rd(pt, b) - fs * 0.6); for (const o of placed) d = Math.min(d, Math.hypot(pt[0] - o[0], pt[1] - o[1]) - fs * 1.3); } return d; };
        let bc = -1, bd = -Infinity; if (L / 2 - tl / 2 >= bs && L / 2 + tl / 2 <= be && clear(L / 2) > 0) bc = L / 2; else for (let c = bs + tl / 2; c <= be - tl / 2 + 0.01; c += 6) { const d = clear(c); if (d > bd) { bd = d; bc = c; } }
        if (bc >= 0 && (bc === L / 2 || bd > 0)) { if (bc !== L / 2) tp.setAttribute('startOffset', bc.toFixed(1)); placed.push(...span(bc)); } else { t.remove(); } });
      /* Remove new POI labels whose marker and position fall outside this station map before placing the others */
      cl.querySelectorAll<SVGGElement>('g.poilabel[data-poi="burnt-camp"], g.poilabel[data-poi="pila-montoya-3"]').forEach((g) => {
        const X = +g.dataset.ax!, Y = +g.dataset.ay!;
        if (!(X >= vx && X <= vx + fw && Y >= vy && Y <= vy + fh)) g.remove();
      });
      /* Burnt Camp Trailhead and Pila Montoya 3: fully visible on station maps, moved inside the frame or left out */
      cl.querySelectorAll<SVGGElement>('g.poilabel[data-poi="burnt-camp"], g.poilabel[data-poi="pila-montoya-3"]').forEach((g) => {
        type B = { x0: number; y0: number; x1: number; y1: number };
        const textBox = (t: SVGTextElement, src?: SVGTextElement | null): B => {
          const X = +(t.getAttribute('x') || 0), Y = +(t.getAttribute('y') || 0), fs = +(t.getAttribute('font-size') || 20);
          let w = (t.textContent || '').length * fs * 0.5;
          try { const m = src?.getComputedTextLength(); if (m) w = m; } catch {}
          const an = t.getAttribute('text-anchor'), x0 = an === 'middle' ? X - w / 2 : an === 'end' ? X - w : X;
          return { x0, y0: Y - fs * 0.55, x1: x0 + w, y1: Y + fs * 0.55 };
        };
        const source = main.querySelector<SVGGElement>(`g.poilabel[data-poi="${g.dataset.poi}"]`);
        const ts = [...g.querySelectorAll<SVGTextElement>('text')], sts = source ? [...source.querySelectorAll<SVGTextElement>('text')] : [];
        const bs = ts.map((t, i) => textBox(t, sts[i]));
        const shift = (b: B, dx: number, dy: number): B => ({ x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy });
        const inside = (b: B, pad = 0) => b.x0 >= vx + pad && b.y0 >= vy + pad && b.x1 <= vx + fw - pad && b.y1 <= vy + fh - pad;
        const overlap = (a: B, b: B, pad = 0) => Math.min(a.x1, b.x1 + pad) > Math.max(a.x0, b.x0 - pad) && Math.min(a.y1, b.y1 + pad) > Math.max(a.y0, b.y0 - pad);
        const ax = +g.dataset.ax!, ay = +g.dataset.ay!;
        if (bs.every((b) => inside(b))) return;
        if (!(ax >= vx && ax <= vx + fw && ay >= vy && ay <= vy + fh)) { g.remove(); return; }
        const obstacles: B[] = [{ x0: vx, y0: vy, x1: vx + 40, y1: vy + 40 }];
        cl.querySelectorAll<SVGGElement>('g.stlabel, g.poilabel').forEach((o) => {
          if (o === g) return;
          const tr = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(o.getAttribute('transform') || '');
          o.querySelectorAll<SVGTextElement>('text').forEach((t) => {
            if (t.querySelector('tspan')) {
              [...t.querySelectorAll<SVGTSpanElement>('tspan')].forEach((sp) => {
                const fs = +(sp.getAttribute('font-size') || t.getAttribute('font-size') || 20), X = +(sp.getAttribute('x') ?? t.getAttribute('x') ?? 0), Y = +(sp.getAttribute('y') ?? t.getAttribute('y') ?? 0), w = (sp.textContent || '').length * fs * 0.5;
                const an = sp.getAttribute('text-anchor') || t.getAttribute('text-anchor'), x0 = an === 'middle' ? X - w / 2 : an === 'end' ? X - w : X;
                obstacles.push(shift({ x0, y0: Y - fs * 0.55, x1: x0 + w, y1: Y + fs * 0.55 }, tr ? +tr[1] : 0, tr ? +tr[2] : 0));
              });
            } else obstacles.push(shift(textBox(t), tr ? +tr[1] : 0, tr ? +tr[2] : 0));
          });
        });
        mks.forEach((m) => obstacles.push({ x0: m[0] - 28, y0: m[1] - 28, x1: m[0] + 40, y1: m[1] + 28 }));
        placed.forEach((q) => obstacles.push({ x0: q[0] - 10, y0: q[1] - 10, x1: q[0] + 10, y1: q[1] + 10 }));
        cl.querySelectorAll<SVGGElement>('g.poilabel').forEach((o) => { const X = +o.dataset.ax!, Y = +o.dataset.ay!; if (o.dataset.ax && X >= vx && X <= vx + fw && Y >= vy && Y <= vy + fh) obstacles.push({ x0: X - 11, y0: Y - 11, x1: X + 11, y1: Y + 11 }); });
        let best: [number, number] | null = null, bestScore = Infinity;
        for (let dx = Math.ceil(vx - bs[0].x0); dx <= Math.floor(vx + fw - bs[0].x1); dx += 8) for (let dy = Math.ceil(vy - bs[0].y0); dy <= Math.floor(vy + fh - bs[bs.length - 1].y1); dy += 8) {
          const moved = bs.map((b) => shift(b, dx, dy));
          if (!moved.every((b) => inside(b, 5)) || moved.some((b) => obstacles.some((o) => overlap(b, o, 3)))) continue;
          const cx = (moved[0].x0 + moved[0].x1) / 2, cy = (moved[0].y0 + moved[moved.length - 1].y1) / 2;
          let score = Math.hypot(cx - ax, cy - ay);
          if (score >= bestScore) continue;
          for (const q of rp) if (moved.some((b) => q[0] > b.x0 - 5 && q[0] < b.x1 + 5 && q[1] > b.y0 - 5 && q[1] < b.y1 + 5)) score += 12;
          const title = moved[0], ex = Math.max(title.x0, Math.min(ax, title.x1)), ey = ax < title.x0 || ax > title.x1 ? (title.y0 + title.y1) / 2 : ay < title.y0 ? title.y0 : title.y1;
          for (let n = 1; n < 10; n++) {
            const X = ex + (ax - ex) * n / 10, Y = ey + (ay - ey) * n / 10;
            if (obstacles.some((o) => X > o.x0 && X < o.x1 && Y > o.y0 && Y < o.y1)) score += 8;
          }
          if (score < bestScore) { bestScore = score; best = [dx, dy]; }
        }
        if (!best) { g.remove(); return; }
        const [dx, dy] = best;
        ts.forEach((t) => { t.setAttribute('x', (+(t.getAttribute('x') || 0) + dx).toFixed(1)); t.setAttribute('y', (+(t.getAttribute('y') || 0) + dy).toFixed(1)); });
        const b = shift(bs[0], dx, dy), my = (b.y0 + b.y1) / 2;
        const sx = Math.max(b.x0, Math.min(ax, b.x1)), sy = ax < b.x0 || ax > b.x1 ? my : ay < b.y0 ? b.y0 : Math.max(...bs.map((q) => q.y1 + dy));
        const old = g.querySelector('path.leader'), holder = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        holder.innerHTML = leaderLine(sx, sy, ax, ay, 0, 10.2);
        old?.remove();
        if (holder.firstChild) g.insertBefore(holder.firstChild, g.firstChild);
      });
      /* other stations' labels: fully inside the frame or not drawn */
      /* other stations' markers: same rule (marker + its red cross badge, ~30 units around the centre) */ cl.querySelectorAll<SVGGElement>('g.stpick').forEach((g) => { if (g.dataset.station === k) return; const t = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(g.querySelector('g.marker')?.getAttribute('transform') || ''); if (t && (+t[1] - 30 < vx || +t[2] - 30 < vy || +t[1] + 30 > vx + fw || +t[2] + 30 > vy + fh)) g.remove(); });
      cl.querySelectorAll('g.stlabel').forEach((g) => { if (g === own) return; const b = lbox(g); if (b.x0 < vx || b.y0 < vy || b.x1 > vx + fw || b.y1 > vy + fh) g.remove(); }); cl.setAttribute('viewBox', `${vx} ${vy} ${2 * R} ${2 * hh * R}`); /* north arrow: top-left of the zoomed frame, same proportion as on the main map */ { const nG = cl.querySelector<SVGGElement>('g.north'), W0 = main.viewBox.baseVal.width, f = (2 * R) / W0, mt = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)\s*scale\(([-\d.]+)/.exec(nG?.getAttribute('transform') || ''); if (nG && mt) { nG.setAttribute('transform', `translate(${(vx + +mt[1] * f).toFixed(1)} ${(vy + +mt[2] * f).toFixed(1)}) scale(${(+mt[3] * f).toFixed(4)})`); nG.parentNode!.appendChild(nG); /* solid white backing so the needle never disappears over route / roads (e.g. S/F) */ const bk = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); bk.setAttribute('x', '-5'); bk.setAttribute('y', '-5'); bk.setAttribute('width', '38'); bk.setAttribute('height', '62'); bk.setAttribute('rx', '5'); bk.setAttribute('fill', '#fff'); nG.insertBefore(bk, nG.firstChild); } } /* no scale bar (same furniture as the race maps); at the main map's 1 mi bar the main map's zoom-dependent background trails (.bgtr) show here too (z1mi, same rule) */
      { const sg = main.querySelector<SVGGElement>('g.scalebar'); if (sg) { const W0 = VB.width, f = (2 * R) / W0, ppmi = +sg.dataset.ppmi! / f, max = +sg.dataset.max!, sx = +sg.dataset.sx!, sy = +sg.dataset.sy!, tick = +sg.dataset.tick!;
          const L = [50, 20, 10, 5, 2, 1, 0.5, 0.25, 0.1].find((m) => m * ppmi <= max * 1.05) ?? 0.1, w = L * ppmi; cl.classList.toggle('z1mi', L <= 1);
          } }
      cl.removeAttribute('width'); cl.removeAttribute('height'); cl.style.cssText = `width:100%;height:auto;aspect-ratio:2/${2 * hh}`; host.appendChild(cl); } }
  }
  // print-only aid-station pages: fill their zoomed maps once
  document.querySelectorAll<HTMLElement>('.sec-stpages .st-map, .stcards .st-map').forEach((h) => stMap(h, h.dataset.station!, 0.75));
  // print station pages: no link from a station's own page to itself (other stations' numbers keep their internal PDF links)
  document.querySelectorAll<HTMLElement>('.sec-stpages .stpage').forEach((pg) => { const own = '#station-' + encodeURIComponent(pg.dataset.st!);
    pg.querySelectorAll('a').forEach((a) => { if (a.getAttribute('href') === own) a.replaceWith(...a.childNodes); }); });
  sbox?.addEventListener('close', () => { embedModal(sbox, false); if (/^#station-/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); });
  // Mouse/pen drag-to-pan on a zoomed (or regional) main map calls setPointerCapture on the <svg>, which retargets the following click to the svg,
  // so a click on a station marker/label arrived as a click on svg.mainmap and did nothing. Remember where the press started and whether it moved,
  // and when the click lands on the svg itself, look up what is under the pointer (unless the press was a drag).
  let mapPress: { x: number; y: number; moved: boolean } | null = null;
  document.addEventListener('pointerdown', (e) => { mapPress = { x: e.clientX, y: e.clientY, moved: false }; }, true);
  document.addEventListener('pointermove', (e) => { if (mapPress && !mapPress.moved && Math.hypot(e.clientX - mapPress.x, e.clientY - mapPress.y) > 5) mapPress.moved = true; }, true);
  const STSEL = 'g.stpick[data-station], svg.mainmap g.stlabel[data-station]';
  const stationUnder = (e: MouseEvent): Element | null => { if (mapPress?.moved) return null; const svg = (e.target as Element).closest?.('svg.mainmap'); if (!svg) return null;
    for (const el of document.elementsFromPoint(e.clientX, e.clientY)) { if (!svg.contains(el)) continue; const s = el.closest(STSEL); if (s && svg.contains(s)) return s; } return null; };
  // clicks: station markers on the main map (instead of jumping to Google Maps; the lightbox links there), heat-map icons, race-table names, aid-station cards
  document.addEventListener('click', (e) => { const t = e.target as Element; if (!(t instanceof Element)) return;
    if (t.closest('a.am-cal, a[href="#drop-bags"]')) return; // drop-bag links go to the calendar (handled below)
    const card = t.closest<HTMLElement>('.stcard-brief'); if (card?.dataset.station && !(t as Element).closest('a, details.am-more, summary, .am-more-body')) { openStation(card.dataset.station); history.replaceState(null, '', `#station-${encodeURIComponent(card.dataset.station)}`); return; }
    const a = t.closest<Element>('g.stpick, a.stlink, g.marker[data-station], g.pcall[data-st], svg.mainmap g.stlabel[data-station]') ?? stationUnder(e as MouseEvent); if (!a) return; /* main-map station name labels open the station too */ const k = a.getAttribute('data-station') ?? a.getAttribute('data-st');
    const ms = a.closest<HTMLElement>('.msfig-here'); if (ms ? k === ms.dataset.here : a.closest('.lightbox.stbox, .sec-stpages, .st-badge')) return; /* never a station's own details; milestone strips there link to the OTHER stations */ if (!k) return;
    if (document.querySelector('svg.mainmap.panning')) return; e.preventDefault(); openStation(k); history.replaceState(null, '', `#station-${encodeURIComponent(k)}`); });
  // prev / next through the aid stations (S/F, 1..5) or the race pages (100K..10K), wrapping: buttons + Left / Right arrow keys
  { const ST = ['S/F', '1', '2', '3', '4', '5'], RC = [...document.querySelectorAll<HTMLElement>('.racecard')].map((c) => c.dataset.course!);
    const go = (box: HTMLDialogElement, d: number) => { if (box === sbox) { const i = ST.indexOf(curSt); if (i < 0) return; const k = ST[(i + d + ST.length) % ST.length]; openStation(k); sbox.scrollTop = 0; history.replaceState(null, '', '#station-' + encodeURIComponent(k)); }
      else { const i = RC.indexOf(moved?.el.dataset.course ?? ''); if (i < 0) return; const k = RC[(i + d + RC.length) % RC.length]; openRace(k); history.replaceState(null, '', '#course-' + k); } };
    for (const box of [rbox, sbox]) if (box) { const what = box === sbox ? 'aid station' : 'race', nav = document.createElement('div'); nav.className = 'lb-navs'; box.appendChild(nav);
      for (const [d, ic, lab] of [[-1, 'chevl', 'Previous ' + what], [1, 'chevr', 'Next ' + what]] as [number, string, string][]) { const b = document.createElement('button'); b.type = 'button'; b.className = 'lb-nav ' + (d < 0 ? 'lb-prev' : 'lb-next'); b.setAttribute('aria-label', lab); b.dataset.tip = lab + (d < 0 ? ' (←)' : ' (→)'); b.innerHTML = icon(ic); b.addEventListener('click', (e) => { e.stopPropagation(); go(box, d); }); nav.appendChild(b); }
      box.addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; const t = e.target as HTMLElement; if (t.closest('input,textarea,select,[contenteditable]')) return; e.preventDefault(); go(box, e.key === 'ArrowLeft' ? -1 : 1); }); } }
  for (const box of [rbox, sbox]) if (box) { box.querySelector('.lb-close')!.addEventListener('click', () => box.close()); box.addEventListener('click', (e) => { const t = e.target as Element; if (t === box || t.classList?.contains('lb-body')) box.close(); }); /* backdrop + the empty padding around the content close it; Esc closes natively */ }
  // Drop bags in the station lightbox: close the detail view (and any calendar fullscreen), filter the calendar, then scroll to it.
  // Do not depend on the URL hash. Dialog close and the embed host both restore the previous scroll, so scroll the real calendar
  // element after that restore, and in the auto-height embed ask the host to scroll (the iframe itself has no scrollbar).
  const goDropBags = (races: string[] = []) => {
    document.querySelector<HTMLButtonElement>('[data-cal-fs-close]')?.click();
    setRaceView('cal');
    markSitenav('#calendar');
    if (races.length) {
      const want = new Set(races);
      document.querySelectorAll<HTMLInputElement>('input[data-race]').forEach((i) => { i.checked = want.has(i.dataset.race!); });
      document.querySelectorAll<HTMLInputElement>('input[data-race-all]').forEach((i) => { i.checked = false; });
      document.querySelector<HTMLInputElement>('input[data-race]')?.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelectorAll<HTMLInputElement>('input[data-cat]').forEach((i) => { i.checked = i.dataset.cat === 'drop-bags'; });
    document.querySelectorAll<HTMLInputElement>('input[data-cat-all]').forEach((i) => { i.checked = false; });
    document.querySelector<HTMLInputElement>('input[data-cat]')?.dispatchEvent(new Event('change', { bubbles: true }));
    const evs = [...document.querySelectorAll<HTMLElement>('#pb-cal .cv-item[data-cal="drop-bags"]')].filter((e) => !e.hidden);
    // Keep rows compact so the clipped preview actually shows the filtered events
    // (expanding every detail block pushed them out of the short in-page window).
    const sc = document.querySelector<HTMLElement>('#pb-cal .cv-scroll');
    if (sc && !document.documentElement.classList.contains('cal-fs')) sc.scrollTop = 0;
    for (const ev of evs) ev.classList.add('cv-hilite');
    setTimeout(() => evs.forEach((ev) => ev.classList.remove('cv-hilite')), 2500);
    const cal = () => document.getElementById('pb-cal') || evs[0];
    if (rbox?.open) rbox.close(); if (sbox?.open) sbox.close();
    // Embed: do not measure or ask the host to scroll while the lightbox takeover is still
    // on (iframe is 100vh + internally scrolled, host overflow is locked). Wait until the
    // host has put the iframe back in flow and sent bbu-full off (iframe scroll back to 0),
    // then send the calendar's offset in the iframe document. The host places it just below
    // its own sticky header — do not subtract the map nav here.
    const postHostScroll = () => { const target = cal(); if (target) scrollToTarget(target); };
    if (inEmbed) {
      let sent = false;
      const send = () => { sent = true; postHostScroll(); };
      const onFull = (e: MessageEvent) => {
        if (e.source !== parent || !e.data || e.data.type !== 'bbu-full' || e.data.on) return;
        removeEventListener('message', onFull);
        requestAnimationFrame(() => requestAnimationFrame(send));
        setTimeout(send, 120);
      };
      addEventListener('message', onFull);
      // If the iframe was not in host-full mode, there will be no bbu-full off to wait for.
      if (!hostFull) setTimeout(send, 0);
      setTimeout(() => { if (!sent) send(); removeEventListener('message', onFull); }, 500);
    } else {
      const go = () => { const target = cal(); if (target) scrollToTarget(target); };
      requestAnimationFrame(() => requestAnimationFrame(go));
      setTimeout(go, 80);
    }
  };
  document.addEventListener('click', (e) => {
    const a = (e.target as Element).closest?.('a.am-cal, a[href="#drop-bags"]'); if (!a) return;
    e.preventDefault(); e.stopPropagation();
    const races = ((a as HTMLElement).dataset.races || '').trim().split(/\s+/).filter(Boolean);
    goDropBags(races);
  }, true);
  const fromHash = () => { const h = decodeURIComponent(location.hash); let m;
    if (h === '#drop-bags') goDropBags();
    else if (h === '#overview') { exitFlowForOverview(); markSitenav('#overview'); scrollToOverview(); }
    else if (h === '#calendar' || h === '#flow') { setRaceView(h === '#flow' ? 'tl' : 'cal'); setSweepView(h === '#flow'); markSitenav(h); scrollToFitMainMap(); }
    else if (h === '#distances' || h === '#stations') { setSweepView(false); const el = document.getElementById(h.slice(1)); if (el) { markSitenav(h); scrollToTarget(el); } }
    else if (h === '#venue-map') { setSweepView(false); markSitenav(h); document.dispatchEvent(new Event('bbu-open-plan')); }
    else if (!h || h === '#') { markSitenav('#overview'); }
    else if ((m = /^#course-(.+)$/.exec(h))) openRace(m[1]);
    else if ((m = /^#station-(.+)$/.exec(h))) {
    const go = () => openStation(m[1]);
    if (document.documentElement.classList.contains('cal-fs')) {
      document.querySelector<HTMLButtonElement>('[data-cal-fs-close]')?.click();
      if (inEmbed && hostFull) { const once = (e: MessageEvent) => { if (e.source !== parent || !e.data || e.data.type !== 'bbu-full' || e.data.on) return; removeEventListener('message', once); go(); }; addEventListener('message', once); }
      else setTimeout(go, 0);
    } else go();
  } };
  addEventListener('hashchange', fromHash); queueMicrotask(fromHash);
}


// ---- phones (< 740 px): the page sections live in a hamburger menu: the same .sitenav links (same scroll-to and active highlight), shown as a dropdown ----
{ const nav = document.querySelector<HTMLElement>('.topnav'), btn = nav?.querySelector<HTMLButtonElement>('.navmenu'), menu = document.getElementById('sitenav');
  if (nav && btn && menu) {
    const isOpen = () => nav.classList.contains('menu-open');
    const set = (open: boolean) => { nav.classList.toggle('menu-open', open); btn.setAttribute('aria-expanded', String(open)); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); const open = !isOpen(); if (open) nav.querySelector<HTMLDetailsElement>('.navlayers[open]')?.removeAttribute('open'); set(open); });
    menu.addEventListener('click', (e) => { if ((e.target as Element).closest?.('a') && isOpen()) set(false); });
    document.addEventListener('click', (e) => { if (isOpen() && !(e.target as Element).closest?.('.sitenav, .navmenu')) set(false); });
    addEventListener('keydown', (e: KeyboardEvent) => { if ((e.key === 'Escape' || e.key === 'Esc') && isOpen()) { set(false); btn.focus(); } });
    document.addEventListener('bbu-nav-hide', () => set(false));
    nav.querySelector('.navlayers')?.addEventListener('toggle', (e) => { if ((e.target as HTMLDetailsElement).open) set(false); });
    matchMedia('(min-width:740px)').addEventListener('change', (m) => { if (m.matches) set(false); });
  } }

// ---- Venue map lightbox: parking plan only, zoomable ----
{ const pb = document.getElementById('planbox') as HTMLDialogElement | null;
  if (pb) {
    const fit = () => { requestAnimationFrame(() => pb.querySelectorAll<HTMLButtonElement>('.fp-zoomctl button[data-z="reset"]').forEach((b) => b.click())); };
    const open = () => { if (!pb.open) { embedModal(pb, true); pb.showModal(); } pb.scrollTop = 0; fit(); markSitenav('#venue-map'); };
    const onOpen = (e: Event) => { e.preventDefault(); open(); history.replaceState(null, '', '#venue-map'); };
    document.querySelectorAll<HTMLElement>('[data-open-plan], .sitenav a[href="#venue-map"]').forEach((b) => b.addEventListener('click', onOpen));
    document.addEventListener('bbu-open-plan', () => open());
    pb.querySelector('.lb-close')!.addEventListener('click', () => pb.close()); pb.addEventListener('click', (e) => { const t = e.target as Element; if (t === pb || t.classList?.contains('lb-body')) pb.close(); });
    addEventListener('resize', () => { if (pb.open) fit(); });
    pb.addEventListener('close', () => { embedModal(pb, false); if (location.hash === '#venue-map') history.replaceState(null, '', location.pathname + location.search); });
    addEventListener('beforeprint', () => { if (pb.open) pb.close(); }); } }

// fixed navbar: reserve its height at the top of the page
{ const nav = document.querySelector<HTMLElement>('.topnav'); if (nav && !document.documentElement.classList.contains('embed')) { const set = () => document.documentElement.style.setProperty('--navh', nav.offsetHeight + 'px'); new ResizeObserver(set).observe(nav); set(); } }
// ---- race calendar (sections/10-map.ts, lib/calview.ts): web agenda from the current moment forward (same structure every day), custom tips ----
{ const cv = document.querySelector<HTMLElement>('#pb-cal .cv'), sc = cv?.querySelector<HTMLElement>('.cv-scroll');
  if (cv && sc) {
    const T0 = Date.UTC(2027, 0, 17, 6, 0); // midnight Jan 17 2027 CT (race day) = minute 0 of the calendar data
    // Categories work like distances: "All" checked + no group checked = every event; checking a group drills down to it; unchecking the last reverts to All.
    const catKeys = () => [...new Set([...document.querySelectorAll<HTMLInputElement>('input[data-cat]')].map((i) => i.dataset.cat!))];
    const pickedCats = (all: string[]) => { const p = [...new Set([...document.querySelectorAll<HTMLInputElement>('input[data-cat]')].filter((i) => i.checked).map((i) => i.dataset.cat!))]; return p.length ? p : all; };
    const syncCats = () => { const all = catKeys(), on = pickedCats(all), only = on.length !== all.length;
      document.querySelectorAll<HTMLInputElement>('input[data-cat]').forEach((i) => { i.checked = only && on.includes(i.dataset.cat!); });
      document.querySelectorAll<HTMLInputElement>('input[data-cat-all]').forEach((i) => { i.checked = !only; }); };
    const filter = () => { const now = (Date.now() - T0) / 60000; let n = 0;
      const offR = (k: string) => document.documentElement.dataset['off' + k.replace(/\W/g, '')] === '1'; // shared race selection (set by the race filter's apply())
      syncCats();
      const catsOn = pickedCats(catKeys());
      const catOn = (id?: string) => !id || catsOn.includes(id);
      sc.querySelectorAll<HTMLElement>('.cv-dgrp').forEach((g) => { let k = 0; g.querySelectorAll<HTMLElement>('.cv-item').forEach((e) => {
        const rs = (e.dataset.race || '').trim().split(/\s+/).filter(Boolean);
        const raceOk = !rs.length || rs.some((r) => !offR(r));
        const on = +e.dataset.b! >= now && raceOk && catOn(e.dataset.cat); e.hidden = !on; if (on) k++; }); g.hidden = !k; n += k; });
      sc.querySelector<HTMLElement>('.cv-empty')!.hidden = n > 0;
      if (!document.documentElement.classList.contains('cal-fs')) sc.scrollTop = 0;
      syncMore(); };
    const more = cv.querySelector<HTMLElement>('.cv-more');
    const moreBtn = cv.querySelector<HTMLButtonElement>('.cv-more-btn');
    const syncMore = () => {
      if (!more) return;
      const leftover = sc.scrollHeight - sc.scrollTop - sc.clientHeight;
      more.hidden = leftover <= 2;
      more.setAttribute('aria-hidden', String(more.hidden));
    };
    sc.addEventListener('scroll', syncMore, { passive: true });
    addEventListener('resize', syncMore);
    moreBtn?.addEventListener('click', () => { sc.scrollBy({ top: Math.max(80, sc.clientHeight * 0.6), behavior: 'smooth' }); });
    filter(); setInterval(filter, 60000);
    requestAnimationFrame(syncMore);
    if (typeof ResizeObserver !== 'undefined') {
      const moreObserver = new ResizeObserver(syncMore);
      moreObserver.observe(sc); moreObserver.observe(cv);
    }
    document.addEventListener('racesel', () => requestAnimationFrame(syncMore));
    // calendar shows the selected races' events + universal ones (title names no race); all races selected = every event
    document.addEventListener('racesel', filter); // one shared race selection: elevation legend, Layers / calendar distance checkboxes -> map, elevation, timeline, calendar
    document.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement; if (!(t instanceof HTMLInputElement)) return;
      if (t.matches('input[data-cat-all]')) { document.querySelectorAll<HTMLInputElement>('input[data-cat]').forEach((i) => { i.checked = false; }); filter(); }
      else if (t.matches('input[data-cat]')) filter();
    });
    const tip = document.createElement('div'); tip.className = 'cv-tip'; tip.hidden = true; document.body.appendChild(tip);
    let pinned: HTMLElement | null = null;
    const show = (e: HTMLElement) => { tip.textContent = e.dataset.tip!; tip.hidden = false; const r = e.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
      const x = Math.min(Math.max(6, r.left + r.width / 2 - tw / 2), innerWidth - tw - 6); let y = r.top - th - 6; if (y < 6) y = r.bottom + 6; tip.style.left = x + 'px'; tip.style.top = y + 'px'; };
    const hide = () => { tip.hidden = true; pinned = null; };
    for (const e of cv.querySelectorAll<HTMLElement>('.cv-scroll .cv-ev')) {
      e.addEventListener('mouseenter', () => { if (!pinned) show(e); }); e.addEventListener('mouseleave', () => { if (!pinned) tip.hidden = true; });
      e.addEventListener('focus', () => show(e)); e.addEventListener('blur', () => { if (!pinned) tip.hidden = true; });
      // click / Enter / Space: expand the event in place (full Google Calendar description + location); links inside open on their own
      const tog = () => { const o = e.getAttribute('aria-expanded') !== 'true'; e.setAttribute('aria-expanded', String(o)); const d = e.querySelector<HTMLElement>('.cv-det'); if (d) d.hidden = !o; hide(); };
      e.addEventListener('click', (ev) => { if ((ev.target as Element).closest('a')) { ev.stopPropagation(); return; } ev.stopPropagation(); tog(); });
      e.addEventListener('keydown', (ev) => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === e) { ev.preventDefault(); tog(); } }); }
    // location links: hover / focus tip with the Google Maps URL (text only, nothing loads; no card on touch: a tap just opens the map)
    { const card = document.createElement('div'); card.className = 'cv-mapcard'; card.hidden = true; document.body.appendChild(card); let cur: HTMLAnchorElement | null = null, t = 0;
      const hov = matchMedia('(hover: hover) and (pointer: fine)');
      const place = (a: HTMLElement) => { const r = a.getBoundingClientRect(), w = card.offsetWidth, h = card.offsetHeight; let y = r.bottom + 6; if (y + h > innerHeight - 6) y = r.top - h - 6; /* never over the link */
        card.style.left = Math.min(Math.max(6, r.left), innerWidth - w - 6) + 'px'; card.style.top = Math.max(6, y) + 'px'; };
      const show = (a: HTMLAnchorElement) => { if (cur === a && !card.hidden) return; cur = a; /* text only: nothing loads on hover */
        card.innerHTML = ''; const u = document.createElement('p'); u.className = 'cv-mc-url'; u.textContent = a.href;
        const note = document.createElement('p'); note.className = 'cv-mc-note'; note.textContent = 'Click to view map'; card.append(u, note);
        card.hidden = false; place(a); };
      const hide = () => { clearTimeout(t); t = setTimeout(() => { card.hidden = true; card.innerHTML = ''; cur = null; }, 150) as unknown as number; };
      card.addEventListener('mouseenter', () => clearTimeout(t)); card.addEventListener('mouseleave', hide);
      for (const a of cv.querySelectorAll<HTMLAnchorElement>('a.cv-maplink')) {
        a.addEventListener('mouseenter', (ev) => { ev.stopPropagation(); if (!hov.matches) return; clearTimeout(t); tip.hidden = true; show(a); }); a.addEventListener('mouseleave', hide);
        a.addEventListener('focus', (ev) => { ev.stopPropagation(); if (!hov.matches) return; clearTimeout(t); show(a); }); a.addEventListener('blur', hide); }
      addEventListener('scroll', () => { if (!card.hidden && cur) place(cur); }, { passive: true }); sc.addEventListener('scroll', () => { card.hidden = true; card.innerHTML = ''; cur = null; }, { passive: true });
      addEventListener('keydown', (k: KeyboardEvent) => { if (k.key === 'Escape') { card.hidden = true; card.innerHTML = ''; cur = null; } }); }
    sc.addEventListener('scroll', hide, { passive: true }); addEventListener('scroll', hide, { passive: true }); document.addEventListener('click', hide);
    addEventListener('keydown', (k: KeyboardEvent) => { if (k.key === 'Escape') hide(); });
  } }
// ---- top nav: Distances / Aid stations scroll to those sections; Race calendar / Flow switch the views box and scroll to it ----
{ const nav = document.querySelector<HTMLElement>('.topnav');
  const navToggles = nav?.querySelector<HTMLElement>('.navtoggles');
  const navLinks = nav?.querySelector<HTMLElement>('.sitenav');
  if (nav && navToggles && navLinks) {
    const mobile = matchMedia('(max-width:739px)');
    const placeToggles = () => {
      if (mobile.matches) {
        if (navToggles.parentElement !== navLinks) navLinks.prepend(navToggles);
      } else if (navToggles.parentElement !== nav) {
        navLinks.after(navToggles);
      }
    };
    placeToggles();
    mobile.addEventListener('change', placeToggles);
  }
  if (navToggles) {
    navToggles.addEventListener('keydown', (e: KeyboardEvent) => {
      const current = (e.target as Element).closest<HTMLAnchorElement>('.navsegments a');
      if (!current) return;
      if (e.key === ' ') {
        e.preventDefault();
        current.click();
      } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
        e.preventDefault();
        const items = [...navToggles.querySelectorAll<HTMLAnchorElement>('.navsegments a')];
        const index = items.indexOf(current);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 :
          (index + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
        items[next].focus();
        items[next].click();
        if (matchMedia('(min-width:740px)').matches) items[next].focus({ preventScroll: true });
      }
    });
  }
  if (nav) {
    let holdNav: string | null = null;
    nav.addEventListener('click', (e) => {
      const a = (e.target as Element).closest?.('a'); if (!(a instanceof HTMLAnchorElement) || !(a.closest('.sitenav') || a.closest('.navtoggles')) || !nav.contains(a)) return;
      const href = a.getAttribute('href') || '';
      if (a.target === '_blank') return; // Accommodations
      if (href === '#venue-map') return; // handled by the plan lightbox
      if (href === '#overview') {
        e.preventDefault();
        holdNav = '#overview';
        exitFlowForOverview();
        markSitenav('#overview');
        history.replaceState(null, '', href);
        scrollToOverview();
        return;
      }
      if (href === '#calendar' || href === '#flow' || href === '#distances' || href === '#stations') {
        e.preventDefault();
        if (href === '#calendar' || href === '#flow') {
          const flow = document.documentElement.classList.contains('sweepview');
          if ((href === '#flow') === flow && href !== '#calendar') return;
          setRaceView(href === '#flow' ? 'tl' : 'cal'); setSweepView(href === '#flow');
        }
        else setSweepView(false);
        const id = href === '#calendar' || href === '#flow' ? 'pb-cal' : href.slice(1);
        const el = document.getElementById(id);
        holdNav = href;
        markSitenav(href);
        history.replaceState(null, '', href);
        if (href === '#flow' || href === '#calendar') scrollToFitMainMap(); else if (el) scrollToTarget(el);
      }
    });
    const box = document.getElementById('pb-cal'), dist = document.getElementById('distances'), st = document.getElementById('stations');
    const pick = () => {
      // Venue stays active while the lightbox is open
      const pb = document.getElementById('planbox'); if (pb instanceof HTMLDialogElement && pb.open) { markSitenav('#venue-map'); return; }
      // In the trailroots.com embed the iframe is as tall as the whole page, so iframe innerHeight / scrollY are useless.
      // Use the sticky nav's bottom as the activation line: embed.js pins that nav just below the host header from bbu-host-scroll.
      const line = (document.querySelector<HTMLElement>('.topnav')?.getBoundingClientRect().bottom ?? 0) + hostNavPin;
      const reached = (el: HTMLElement | null) => !!el && el.getBoundingClientRect().top <= line + 12;
      const mainEl = document.getElementById('pb-main');
      const calBeside = !!(mainEl && box && Math.abs(mainEl.getBoundingClientRect().top - box.getBoundingClientRect().top) < 80);
      let href = '#overview';
      if (box && !calBeside && reached(box)) href = document.querySelector<HTMLElement>('.vw')?.dataset.view === 'tl' ? '#flow' : '#calendar';
      if (reached(dist)) href = '#distances';
      if (reached(st)) href = '#stations';
      // Calendar / Flow share the overview screen on desktop (beside the map): keep a click until a lower section reaches the line
      if (holdNav && holdNav !== href && (holdNav === '#calendar' || holdNav === '#flow') && href === '#overview') { markSitenav(holdNav); return; }
      holdNav = null;
      markSitenav(href);
    };
    addEventListener('scroll', pick, { passive: true });
    if (inEmbed) addEventListener('message', (e) => { if (e.source === parent && e.data?.type === 'bbu-host-scroll') pick(); });
    pick();
  } }
// desktop Full screen: the same calendar DOM fills the viewport (toggles stay in sync). Tries the Fullscreen API (works in the trailroots.com iframe because embed.js sets allow=fullscreen); if that is denied, a CSS overlay plus the existing host-window takeover (bbu-modal / bbu-full) is the fallback. Close button and Esc exit.
{ const cv = document.querySelector<HTMLElement>('#pb-cal .cv');
  if (cv) {
    let ph: HTMLElement | null = null, host = false;
    const reqFs = (el: HTMLElement) => { const fn = el.requestFullscreen || (el as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> }).webkitRequestFullscreen; return fn ? fn.call(el) : Promise.reject(); };
    const exitFs = () => { const d = document as Document & { webkitExitFullscreen?: () => void }; if (document.fullscreenElement || (d as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement) (document.exitFullscreen || d.webkitExitFullscreen)?.call(document); };
    const fsEl = () => document.fullscreenElement || (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement || null;
    const open = () => { if (document.documentElement.classList.contains('cal-fs')) return;
      ph = document.createElement('div'); ph.className = 'cv-fsph'; ph.style.height = cv.getBoundingClientRect().height + 'px'; ph.setAttribute('aria-hidden', 'true'); cv.parentNode!.insertBefore(ph, cv);
      document.documentElement.classList.add('cal-fs');
      const after = () => { document.querySelector<HTMLButtonElement>('[data-cal-fs-close]')?.focus(); dispatchEvent(new Event('resize')); };
      const fallback = () => { if (inEmbed) { host = true; parent.postMessage({ type: 'bbu-modal', open: true }, '*'); } after(); };
      reqFs(cv).then(() => { if (fsEl()) after(); else fallback(); }).catch(fallback); };
    const close = () => { if (!document.documentElement.classList.contains('cal-fs')) return;
      exitFs(); document.documentElement.classList.remove('cal-fs'); if (host) { host = false; if (inEmbed) parent.postMessage({ type: 'bbu-modal', open: false }, '*'); }
      ph?.remove(); ph = null; { const list = document.querySelector<HTMLElement>('#pb-cal .cv-scroll'); if (list) list.scrollTop = 0; } document.querySelector<HTMLButtonElement>('[data-cal-fs]')?.focus(); dispatchEvent(new Event('resize')); };
    document.querySelectorAll<HTMLButtonElement>('[data-cal-fs]').forEach((b) => b.addEventListener('click', open));
    document.querySelectorAll<HTMLButtonElement>('[data-cal-fs-close]').forEach((b) => b.addEventListener('click', close));
    addEventListener('keydown', (e) => { if ((e.key === 'Escape' || e.key === 'Esc') && document.documentElement.classList.contains('cal-fs')) { e.preventDefault(); close(); } });
    addEventListener('fullscreenchange', () => { if (!fsEl() && document.documentElement.classList.contains('cal-fs') && !host) close(); });
    addEventListener('webkitfullscreenchange', () => { if (!fsEl() && document.documentElement.classList.contains('cal-fs') && !host) close(); });
    addEventListener('beforeprint', () => close()); } }
// calendar: fit each event block's text without clipping (screen only; print is sized in CSS)
{ const blks = [...document.querySelectorAll<HTMLElement>('.cv-blk')];
  const over = (e: HTMLElement) => e.scrollHeight > e.clientHeight + 1 || [...e.children].some((x) => (x as HTMLElement).scrollWidth > (x as HTMLElement).clientWidth + 1 || (x as HTMLElement).scrollHeight > (x as HTMLElement).clientHeight + 1 || (x as HTMLElement).getBoundingClientRect().bottom > e.getBoundingClientRect().bottom + .5);
  const fit = () => { for (const e of blks) { e.classList.remove('fit-nt', 'fit-sm', 'fit-xs', 'fit-grow'); e.style.minHeight = '';
    for (const c of ['fit-nt', 'fit-sm', 'fit-xs']) { if (!over(e)) break; e.classList.add(c); }
    if (over(e)) { e.classList.add('fit-grow'); const s = e.querySelector<HTMLElement>('.cv-s'); e.style.minHeight = e.scrollHeight + Math.max(0, s ? s.scrollHeight - s.clientHeight : 0) + 4 + 'px'; } } };
  if (blks.length) { fit(); addEventListener('load', fit, { once: true }); let t = 0; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(fit, 120) as unknown as number; }); document.fonts?.ready.then(fit); } }

// print: Operations (race-day timeline) goes last, as in the PDF; put back after printing
{ const t = document.getElementById('timeline'), home = t?.nextSibling ?? null; if (t) { addEventListener('beforeprint', () => { t.parentElement!.appendChild(t); const r = document.getElementById('regional'); if (r) t.parentElement!.appendChild(r); const sw = document.getElementById("sweep"); if (sw && r) r.before(sw); }); /* regional map stays last, after Operations; Volunteer Sweep Segments prints right before the regional map */ addEventListener('afterprint', () => t.parentElement!.insertBefore(t, home)); } }


// Printing always uses the normal course map; restore Flow afterwards.
addEventListener('beforeprint', () => applyFlowView(false));
addEventListener('afterprint', () => { if (document.documentElement.classList.contains('sweepview')) applyFlowView(true); });

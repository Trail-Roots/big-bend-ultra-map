import { CAL_PRINT_LINKS } from '../lib/calview';
import { renderMain } from '../lib/mainmap';
import { renderProfile, profileBody, profileTrim } from '../lib/panels';
import { icon } from '../lib/icons';
import { esc, SHEET } from '../lib/util';
export const meta = { id: 'map', title: 'Course & Access Map' };
import type { Ctx } from '../lib/types';
import { hoverData } from '../lib/hover';
import { TEMP_AVG } from '../lib/timeline';
import { renderViews } from './20-timeline';
import { renderFlowSweepStyles } from '../lib/sweeppage';
import { renderFlowSegments } from '../lib/flow-segments';
import { renderFlowProfile } from '../lib/flow-profile';
// Print: page 1 = main map only; page 2 = header (course access notice) + elevation profile; page 3 = race-day calendar (portrait, full race day).
// The timeline / heat map is its own section (20-timeline.ts). Screen paper view keeps map | header, elevation, calendar on one landscape sheet.
// Panels keep their 36x24 in design-sheet geometry (inches) and each page is uniformly zoomed to fit the printable area.
/** live site; links in the PDF must be absolute */
export const SITE_URL = 'https://trail-roots.github.io/big-bend-ultra-map/';
export const LETTER = { w: 8.5, h: 11, margin: 0.28 };
type Box = [number, number, number, number]; // sheet fractions [x0, y0 (from bottom), w, h]
const inch = (b: Box) => ({ l: b[0] * 36, t: (1 - b[1] - b[3]) * 24, w: b[2] * 36, h: b[3] * 24 });
/** best letter orientation for a w x h in block: largest uniform zoom inside equal 0.28in margins, centred */
function place(w: number, h: number, force?: 'portrait' | 'landscape') {
  const opt = (pw: number, ph: number, orient: string) => { const W = pw - 2 * LETTER.margin, H = ph - 2 * LETTER.margin, z = Math.min(W / w, H / h); return { z, orient, mx: (W - w * z) / 2, my: (H - h * z) / 2 }; };
  const a = opt(LETTER.w, LETTER.h, 'portrait'), b = opt(LETTER.h, LETTER.w, 'landscape');
  return force ? (force === 'portrait' ? a : b) : a.z >= b.z ? a : b;
}
export function render(c: Ctx) {
  const mainSvg = renderMain(c);
  const L = c.layout, hdr = L.header, st = L.strips;
  const stripBox = [st.rx, st.top - 5 * st.rh, st.w, 5 * st.rh];
  const evb = L.elev, evBox = [evb[0], evb[1] - 40 / SHEET.h, evb[2], evb[3] + 40 / SHEET.h];
  const notice = hdr[2].text.split('\n');
  const mainIn = inch(L.views.main.fig);
  // one landscape letter page, split ~50/50: main map left half; right half = header, timeline / heat map, elevation (charts drawn larger: scale K)
  const strIn = inch(stripBox as Box), evIn = inch(evBox as Box), hdIn = inch([L.logo[0], L.logo[1], st.w, L.logo[3]] as Box);
  const GAPIN = 0.2, HALF = (LETTER.h - 2 * LETTER.margin - GAPIN) / 2, Z = Math.min(HALF / mainIn.w, (LETTER.w - 2 * LETTER.margin) / mainIn.h);
  const K = mainIn.w / strIn.w, cx0 = mainIn.w + GAPIN / Z, GS = 0.15;
  // Screen: Venue / Lodging / Calendar / Flow live in the top nav, so no button bar or subscribe band under the calendar.
  // Stretch the calendar so its bottom lines up with the map (print geometry is unchanged).
  const colH = K * (hdIn.h + 0.25 + evIn.h + GS + strIn.h), c0 = Math.max(0, (mainIn.h - colH) / 2);
  const p1: [string, { l: number; t: number; w: number; h: number }][] = [['pb-main', { l: 0, t: 0, w: mainIn.w, h: mainIn.h }],
    ['pb-hdr', { l: cx0, t: c0, w: K * hdIn.w, h: K * hdIn.h }],
    ['pb-prof', { l: cx0, t: c0 + K * (hdIn.h + 0.25), w: K * evIn.w, h: K * evIn.h }], ['pb-cal', { l: cx0, t: c0 + K * (hdIn.h + 0.25 + evIn.h + GS), w: K * strIn.w, h: K * strIn.h }]];
  // screen only: trim the empty band above the elevation chart (TR user units, legend moved down by TR) and give the freed height to the calendar
  const PB = profileBody(c), TR = profileTrim(PB), PH = PB.H + 40, dT = K * evIn.h * TR / PH;
  const p1s = p1.map(([id, q]) => {
    if (id === 'pb-prof') return [id, { ...q, h: q.h - dT }] as [string, typeof q];
    if (id === 'pb-cal') { const t = q.t - dT; return [id, { ...q, t, h: mainIn.h - t }] as [string, typeof q]; }
    return [id, q] as [string, typeof q];
  });
  const trimCss = `@media screen{html svg.profile .plgbg,html svg.profile .plegend{transform:translateY(var(--pt,0px))}}`; // viewBox trimmed by app.ts (screen only)
  const w1 = Math.max(...p1.map(([, q]) => q.l + q.w)), h1 = mainIn.h;
  const P1 = { ...place(w1, h1, 'landscape') }; // screen paper-view geometry (unchanged sheet)
  // print: map alone (best orientation), then header + elevation on their own page
  const PM = place(mainIn.w, mainIn.h), hq = p1[1][1], pq = p1[2][1], ox = hq.l, oy = hq.t;
  const q2: [string, typeof hq][] = [['pb-hdr', { ...hq, l: 0, t: 0 }], ['pb-prof', { ...pq, l: pq.l - ox, t: pq.t - oy }]];
  const w2 = Math.max(...q2.map(([, q]) => q.l + q.w)), h2 = Math.max(...q2.map(([, q]) => q.t + q.h)), P2 = place(w2, h2);
  // DRAFT watermark inside a zoomed page box: undo the zoom and the centring margins so it spans the printable area
  const wm = (sel: string, P: ReturnType<typeof place>) => { const pw = (P.orient === 'portrait' ? LETTER.w : LETTER.h) - 2 * LETTER.margin, ph = (P.orient === 'portrait' ? LETTER.h : LETTER.w) - 2 * LETTER.margin; return `html body ${sel}::after{left:${(-P.mx / P.z).toFixed(4)}in;top:${(-P.my / P.z).toFixed(4)}in;width:${(pw / P.z).toFixed(4)}in!important;height:${(ph / P.z).toFixed(4)}in!important}`; };
  const px = (b: { l: number; t: number; w: number; h: number }, x0 = 0, y0 = 0) => `{left:${(b.l - x0).toFixed(3)}in;top:${(b.t - y0).toFixed(3)}in;width:${b.w.toFixed(3)}in;height:${b.h.toFixed(3)}in}`;
  // the header is HTML laid out in sheet inches: zoom it by K (zoom also scales its own box, so its box is given unscaled)
  const hdrCss = (q: { l: number; t: number; w: number; h: number }) => `{left:${(q.l / K).toFixed(3)}in;top:${(q.t / K).toFixed(3)}in;width:${(q.w / K).toFixed(3)}in;height:${(q.h / K).toFixed(3)}in;zoom:${K.toFixed(4)}}`;
  // margins inside a zoomed box are zoomed too, so divide the centring offsets by z
  const pg = (sel: string, name: string, w: number, h: number, P: ReturnType<typeof place>) => `@page ${name}{size:letter ${P.orient};margin:${LETTER.margin}in}`
    + `@media print{${sel}{page:${name};width:${w.toFixed(3)}in;height:${h.toFixed(3)}in;zoom:${P.z.toFixed(4)};margin:${(P.my / P.z).toFixed(4)}in ${(P.mx / P.z).toFixed(4)}in!important}}`;
  // screen paper view: the same page-1 geometry in % of the 11 x 8.5 in sheet (margins included), so the screen sheet mirrors the PDF page
  const M = LETTER.margin, pct = (q: { l: number; t: number; w: number; h: number }) => `{left:${((M + P1.mx + q.l * P1.z) / LETTER.h * 100).toFixed(3)}%;top:${((M + P1.my + q.t * P1.z) / LETTER.w * 100).toFixed(3)}%;width:${(q.w * P1.z / LETTER.h * 100).toFixed(3)}%;height:${(q.h * P1.z / LETTER.w * 100).toFixed(3)}%}`;
  const css = pg('.sec-map #pb-main', 'pmain', mainIn.w, mainIn.h, PM) + pg('.sec-map .charts', 'pacc', w2, h2, P2) + `@media print{${q2.map(([id, q]) => `#${id}${id === 'pb-hdr' ? hdrCss(q) : px(q)}`).join('')}${wm('.sec-map #pb-main', PM)}${wm('.sec-map .charts', P2)}}`
    + trimCss + `@media screen and (min-width:1100px){${p1s.map(([id, q]) => `html #${id}${pct(q)}`).join('')}}`;
  // Screen: keep the original desktop positions, independent of the sheet's growing height.
  // The lower right-hand panel is in normal flow and grows with its content.
  const vertical = (n: number) => (n * LETTER.w / LETTER.h).toFixed(4) + 'cqw';
  const geom = (q: typeof flowProf) => {
    const s = pct(q);
    const get = (k: string) => parseFloat(s.match(new RegExp(k + ':(-?[0-9.]+)%'))![1]);
    return { left: get('left'), top: get('top'), width: get('width'), height: get('height') };
  };
  const D = 'html body .sec-map .pg1 ';
  const fixed = (q: typeof flowProf) => '{top:' + vertical(geom(q).top) + ';height:' + vertical(geom(q).height) + '}';
  const growing = (q: typeof flowProf) => {
    const g = geom(q);
    return '{position:relative;left:auto;top:auto;margin:' + vertical(g.top) + ' 0 ' + vertical(Math.max(0, 100 - g.top - g.height)) + ' ' + g.left + '%;height:auto;min-height:' + vertical(g.height) + ';max-height:none;overflow:visible}';
  };
  const calBox = p1s.find(([id]) => id === 'pb-cal')![1];
  const fullListCss = '@media screen and (min-width:1100px){'
    + D.replace(/ $/, '') + '{display:flow-root;aspect-ratio:auto;height:auto}'
    + p1s.map(([id, q]) => D + '#' + id + fixed(q)).join('')
    + 'html:not(.sweepview) body .sec-map .pg1 #pb-cal' + growing(calBox)
    + 'html.sweepview body .sec-map .pg1 #pb-prof' + fixed(p1s.find(([id]) => id === 'pb-prof')![1])
    + 'html.sweepview body .sec-map .pg1 #pb-cal' + growing(calBox)
    + '}';
  // Screen only: remove printed-paper margins and use the actual available window height.
  const gm = geom(p1s[0][1]);
  const contentRight = Math.max(...p1s.map(([, q]) => geom(q).left + geom(q).width));
  const contentWidth = contentRight - gm.left;
  const fitScale = 100 / contentWidth;
  const fx = (n: number) => ((n - gm.left) * fitScale).toFixed(4) + '%';
  const fy = (n: number) => ((n - gm.top) * LETTER.w / LETTER.h * fitScale).toFixed(4) + 'cqw';
  const fl = (n: number) => (n * fitScale).toFixed(4) + '%';
  const fh = (n: number) => (n * LETTER.w / LETTER.h * fitScale).toFixed(4) + 'cqw';
  const FD = 'html body .sec-map .sheet > .pg1 ';
  const fitRatio = gm.height * LETTER.w / LETTER.h / contentWidth;
  // Use the fitted map width: cqw units on .pg1 itself resolve against the outer viewport,
  // which previously reserved extra space below the map. Longer content can still grow the sheet.
  const fitCss = '@media screen and (min-width:1001px){'
    + 'html body .sec-map .sheet{display:flex;flex-direction:column;align-items:center;padding-top:6px;padding-left:8px;padding-right:8px;max-width:none}'
    + FD.trim() + '{display:flow-root;position:relative;flex:none;aspect-ratio:auto;height:auto;min-height:calc(var(--map-fit-width) * ' + fitRatio.toFixed(8) + ');container-type:inline-size;background:#fff;width:var(--map-fit-width,100%);max-width:100%}'
    + p1s.filter(([id]) => id !== 'pb-cal').map(([id, q]) => { const g = geom(q); return FD + '#' + id + '{position:absolute;margin:0;left:' + fx(g.left) + ';top:' + fy(g.top) + ';width:' + fl(g.width) + ';height:' + fh(g.height) + '}'; }).join('')
    + (() => { const g = geom(calBox); return 'html.sweepview body .sec-map .sheet > .pg1 #pb-cal{position:relative;left:auto;top:auto;width:' + fl(g.width) + ';margin:' + fy(g.top) + ' 0 0 ' + fx(g.left) + ';height:auto;max-height:none;min-height:' + fh(gm.top + gm.height - g.top) + ';overflow:visible}'; })()
    + (() => { const g = geom(calBox); return 'html:not(.sweepview) body .sec-map .sheet > .pg1 #pb-cal{position:absolute;left:' + fx(g.left) + ';top:' + fy(g.top) + ';width:' + fl(g.width) + ';margin:0;height:' + fh(gm.top + gm.height - g.top) + ';max-height:' + fh(gm.top + gm.height - g.top) + ';min-height:0;box-sizing:border-box}'; })()
    + FD + '#pb-hdr{display:flex;justify-content:space-between;align-items:flex-start;gap:1cqw}'
    + FD + '#pb-hdr h1{font-size:' + (1.6 * fitScale) + 'cqw}'
    + FD + '#pb-hdr .subtitle{font-size:' + fitScale + 'cqw}'
    + FD + '#pb-hdr .notice{font-size:' + (.78 * fitScale) + 'cqw;padding:.5cqw .7cqw;line-height:1.35}'
    + FD + '#pb-main svg.mainmap{width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;min-height:0!important;min-width:0;margin:0;box-shadow:none}'
    + FD + '#pb-prof > svg.profile{width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;min-height:0!important;min-width:0;margin:0;box-shadow:none}'
    + 'html.sweepview body .sec-map .sheet > .pg1 #pb-prof > svg.profile{height:auto!important;position:absolute;inset:0 auto auto 0}'
    + 'html.sweepview body .sec-map .sheet > .pg1 #pb-prof{height:auto;max-height:none;overflow:visible}'
    + 'html.sweepview body .sec-map .sheet > .pg1 #pb-prof > svg.profile{position:absolute;inset:0 auto auto 0}'
    + '}';
  return `<style>${css}${fullListCss}${fitCss}</style>

<div class="sheet">
  <div class="pg1" data-fit-ratio="${fitRatio.toFixed(8)}">
  <section class="main" id="pb-main">${mainSvg}</section>
  <div class="charts">
    <header class="hdr" id="pb-hdr">
      <a class="logo" href="https://trailroots.com/big-bend-ultra" target="_blank" rel="noopener"><img src="logo_ink_crop.png" alt="Trail Roots Running – Big Bend Ultra"></a>
      <div class="titles"><h1>${esc(hdr[0].text)}</h1><p class="subtitle">${esc(hdr[1].text)}</p><!--regprint-->${CAL_PRINT_LINKS('overview')}</div>
      <div class="notice"><strong>${esc(notice[0])}</strong>${notice.slice(1).map(l => `<br>${/^\(\d/.test(l) ? `<span class="dist">${esc(l)}</span>` : esc(l)}`).join('')}</div>
    </header>
    <div class="profilebox" id="pb-prof">${(() => { const prof = renderProfile(c).replace('<svg class="profile"', `<svg class="profile" data-trim="${TR}" data-h="${PH.toFixed(1)}"`); const fp = renderFlowProfile(c, mainSvg, prof); return prof.replace('</svg>', fp.svg + '</svg>') + `<script type="application/json" id="flowprofdata">${JSON.stringify(fp.data).replace(/</g, '\\u003c')}</script>`; })()}</div>
  </div>
    <div class="calbox" id="pb-cal">${renderViews(c)}${renderFlowSweepStyles()}${renderFlowSegments()}</div><script>/* hide already-ended calendar events before first paint (app.js repeats this every minute) */(function(){var n=(Date.now()-Date.UTC(2027,0,17,6,0))/6e4,c=0;document.querySelectorAll("#pb-cal .cv-scroll .cv-dgrp").forEach(function(g){var k=0;g.querySelectorAll(".cv-item").forEach(function(e){var on=+e.dataset.b>=n;e.hidden=!on;if(on)k++});g.hidden=!k;c+=k});var em=document.querySelector("#pb-cal .cv-empty");if(em)em.hidden=c>0})()</script>
  </div>
  <script type="application/json" id="hoverdata">${JSON.stringify(hoverData(c))}</script><script type="application/json" id="heatdata">${JSON.stringify(Object.fromEntries(c.stations.order.map((k) => [k, k === 'S/F' ? c.timeline.finish_crowd.by_course15 : c.timeline.stations[k].by_course15])))}</script><script type="application/json" id="tempdata">${JSON.stringify({ s: TEMP_AVG })}</script>
</div>`;
}


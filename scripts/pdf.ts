// Print the built site to dist/big-bend-ultra-2027-map.pdf (US Letter) with headless Chromium — same CSS as browser print.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { serveDist } from '../tools/serve';
import * as mupdf from 'mupdf'; // PDF -> JPEG print images + text checks (WASM; no poppler / apt in CI)
import { separateLinks } from './lib/separatelinks';
import { fitPrintedCalendar } from './lib/printcal';
import { fitPrintedFlow } from './lib/printflow';
import { placeSweepLabels, adjustSweepTaps, checkSweepLayout } from '../site/lib/sweepplace';
const orient = (f: string) => { const d = mupdf.Document.openDocument(fs.readFileSync(f), 'application/pdf'), o: string[] = []; for (let i = 0; i < d.countPages(); i++) { const [x0, y0, x1, y1] = d.loadPage(i).getBounds(); o.push(x1 - x0 > y1 - y0 ? 'L' : 'P'); } return o; };
const D = path.resolve(import.meta.dir, '..', 'dist'), OUT = path.join(D, 'big-bend-ultra-2027-map.pdf');
// PDF render is skipped when its inputs are unchanged (CI restores dist outputs from actions/cache; see .github/workflows/pages.yml)
const srv = serveDist(0), b = await chromium.launch();
try {
  const p = await b.newPage(); await p.goto(`http://localhost:${srv.port}/`, { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready); await p.emulateMedia({ media: 'print' });
  await p.evaluate(() => document.documentElement.classList.add('pdfgen'));
  // Flow page: the segment elevation profile prints above the (smaller) runner flow chart, on the same page
  await p.evaluate(() => { const src = document.querySelector('#pb-prof > svg.profile'); const box = document.querySelector('.sec-timeline .tlbox'); if (!src || !box || box.parentElement!.querySelector('.tl-flowprof')) return; const copy = src.cloneNode(true) as SVGElement; copy.removeAttribute('id'); const wrap = document.createElement('div'); wrap.className = 'tl-flowprof'; wrap.appendChild(copy); box.before(wrap); }); // full print layout (the live page prints only a pointer to this PDF)
  // Operations (race-day timeline) prints last: move its section to the end of the page before rendering
  await p.evaluate(() => { const t = document.getElementById('timeline'); if (t) t.parentElement!.appendChild(t); const r = document.getElementById('regional'); if (r) r.parentElement!.appendChild(r);
  const ix = document.querySelector('.ixsec'), sp = [...document.querySelectorAll('.stpage')].at(-1); if (ix && sp) { const h = document.createElement('div'); h.className = 'sec-courses ixhome'; (window as any).__ixBack = [ix.parentElement, ix.nextSibling]; ix.before(document.createComment('ix')); sp.after(h); h.appendChild(ix); } const sw = document.getElementById('sweep'); if (sw && r) r.before(sw); }); // Volunteer Sweep Segments prints right before the regional map // Erik: intersections print right after the aid-station pages // regional map prints after Operations (last page)
  // photos: re-encode every raster <img> at 300 dpi of its printed size (JPEG q80; the sources are 1600 px phone shots) so the PDF does not carry full-res files
  await p.evaluate(async () => { for (const im of [...document.querySelectorAll<HTMLImageElement>('img')]) { const r = im.getBoundingClientRect(); if (!r.width || !im.naturalWidth || /\.svg($|\?)/.test(im.currentSrc)) continue;
    const s = Math.min(1, (r.width / 96 * 300) / im.naturalWidth, (r.height / 96 * 300) / im.naturalHeight); if (s > 0.95) continue;
    const cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * s); cv.height = Math.round(im.naturalHeight * s); cv.getContext('2d')!.drawImage(im, 0, 0, cv.width, cv.height);
    const png = /\.png($|\?)/i.test(im.currentSrc); im.srcset = ''; im.src = cv.toDataURL(png ? 'image/png' : 'image/jpeg', 0.8); await im.decode().catch(() => {}); } });
  // Volunteer Sweep Segments: place the aid-station / POI labels and separate overlapping map tap areas (same layout pass as the approved proposal)
  { const placed = await p.evaluate(placeSweepLabels); await p.evaluate(adjustSweepTaps); const chk: any = await p.evaluate(checkSweepLayout); console.log('sweep page labels', (placed as any[]).length, 'layout', JSON.stringify(chk)); if (chk.hits.length || chk.wrapped.length) throw new Error('[pdf] sweep page layout problem'); }
  const flowLayout = await p.evaluate(fitPrintedFlow);
  console.log('pdf flow layout', JSON.stringify(flowLayout));
  if (flowLayout.overlaps.length || flowLayout.clipped.length) throw new Error('[pdf] Flow page label overlap or clipping');
  const clippedCalendar = await p.evaluate(fitPrintedCalendar);
  if (clippedCalendar.length) throw new Error('[pdf] clipped calendar events: ' + clippedCalendar.join('; '));
  await p.pdf({ path: OUT, preferCSSPageSize: true, printBackground: true });
  // duplex: every race map must be a front (odd) page with its route list on the back. Race maps are landscape pages 2..6; if the first
  // lands on an even page, show the "intentionally left blank" page before it and render again
  { const o = orient(OUT), l = o.map((x, i) => x === "L" ? i + 1 : 0).filter(Boolean); if (l[1] % 2 === 0) { await p.evaluate(() => document.documentElement.classList.add("padrace")); await p.pdf({ path: OUT, preferCSSPageSize: true, printBackground: true }); console.log("pdf blank page added before the first race map (duplex)"); } }
  // per-course PDFs: put the intersections back in the courses section (their print CSS is scoped there)
  await p.evaluate(() => { const ix = document.querySelector('.ixsec'), b = (window as any).__ixBack; if (ix && b) { b[0].insertBefore(ix, b[1]); document.querySelector('.ixhome')?.remove(); } });
  // one PDF per course page (same CSS as "Print this course")
  for (const k of await p.$$eval('.coursepage', (e) => e.map((x) => (x as HTMLElement).dataset.course!))) {
    await p.evaluate((k) => { document.body.classList.add('printone'); document.querySelectorAll('.coursepage, .routeseq').forEach((x) => x.classList.toggle('on', (x as HTMLElement).dataset.course === k)); document.querySelectorAll('.ixe').forEach((x) => x.classList.toggle('off', !(x as HTMLElement).dataset.r!.split(' ').includes(k))); document.querySelectorAll<HTMLElement>('.ixgh').forEach((h) => (h.style.display = 'none')); /* per-course: just its junctions, no distance groups */ }, k);
    await p.pdf({ path: path.join(D, `course-${k}.pdf`), preferCSSPageSize: true, printBackground: true });
    { const o = orient(path.join(D, `course-${k}.pdf`)).join(''); if (!/^LLP*$/.test(o)) throw new Error(`[pdf] course-${k}.pdf pages ${o}: want map, list (both landscape), then photo pages when that course has photos`); console.log(`pdf course-${k}: ${o.length} pages (map, list, ${o.length - 2} photo)`); }
  }
  await p.evaluate(() => document.body.classList.remove('printone'));
  // thumbnails for the limited cards embed (cards-embed.html): each race card map as a small JPEG (Playwright only, no ffmpeg on CI)
  { const C = path.join(D, 'cards'); fs.mkdirSync(C, { recursive: true }); await p.emulateMedia({ media: 'screen' }); const q = await b.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 }); await q.goto(`http://localhost:${srv.port}/`, { waitUntil: 'networkidle' }); await q.addStyleTag({ content: '.rc-full{display:none!important}' });
    for (const k of await q.$$eval('.racecard', (e) => e.map((x) => (x as HTMLElement).dataset.course!))) { const el = q.locator(`.racecard[data-course="${k}"] .rc-map`); await el.scrollIntoViewIfNeeded(); await el.screenshot({ path: path.join(C, k + '.jpg'), type: 'jpeg', quality: 72 }); }
    await q.close(); console.log('cards embed thumbnails', fs.readdirSync(C).length); }
  // static image for hosts that strip scripts/iframes (RunSignup hotlinks dist/cards-embed.png/.jpg): the combined elevation profile (all races), 1200 CSS px wide at 2x
  { const q = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 }); await q.goto(`http://localhost:${srv.port}/`, { waitUntil: 'networkidle' }); await q.evaluate(() => document.fonts.ready);
    // the profile alone on a blank white page (the live layout would overlap it at this size); hover layer off
    await q.evaluate(() => { const sv = document.querySelector('#pb-prof svg.profile')!.cloneNode(true) as SVGSVGElement, d = document.createElement('div'); d.id = 'solo';
      document.body.querySelectorAll(':scope > *').forEach((e) => (e as HTMLElement).style.display = 'none'); d.appendChild(sv); const ft = document.createElement('div'); ft.className = 'solofoot'; ft.innerHTML = '<span class="btn">Full race details at trailroots.com →</span>'; d.appendChild(ft); document.body.appendChild(d); window.scrollTo(0, 0); });
    await q.addStyleTag({ content: 'html,body{background:#fff!important;margin:0!important;padding:0!important}#solo{position:absolute;left:0;top:0;box-sizing:border-box;width:1200px;padding:12px;background:#fff}#solo svg.profile{display:block;width:1176px!important;height:auto!important;max-width:none!important;max-height:none!important;margin:0!important;box-shadow:none!important}#solo .solofoot{display:flex;justify-content:flex-end;align-items:center;margin-top:8px;font:400 15px/1.35 "Liberation Sans","Noto Sans",Arial,sans-serif;color:#666}#solo .solofoot .btn{display:inline-flex;align-items:center;gap:4px;padding:5px 11px;background:#f4f4f4;border:1px solid #d4d4d4;border-radius:6px;color:#2a2a2a;font-weight:600;font-size:15px}#solo .hover,#solo .hov,#solo [class*="tip"]{display:none!important}' }); await q.mouse.move(1500, 990); await q.waitForTimeout(300);
    const el = q.locator("#solo"), bb = (await el.boundingBox())!; if (Math.round(bb.width) !== 1200) throw new Error('[cards-embed image] profile width ' + bb.width);
    await el.screenshot({ path: path.join(D, 'cards-embed.png'), type: 'png' }); await el.screenshot({ path: path.join(D, 'cards-embed.jpg'), type: 'jpeg', quality: 85 });
    await q.close(); console.log('cards embed image (elevation profile)', (fs.statSync(path.join(D, 'cards-embed.png')).size / 1024).toFixed(0) + ' KB png', (fs.statSync(path.join(D, 'cards-embed.jpg')).size / 1024).toFixed(0) + ' KB jpg'); }
} finally { await b.close(); srv.stop(true); }
/** shrink: Chromium writes every dash / round cap as outline curves with 5-decimal coords; round path-op operands to 0.01 (at 300 dpi max pixel delta 24/255, AA only) and re-save compressed */
function slim(f: string) { const doc = mupdf.Document.openDocument(fs.readFileSync(f), 'application/pdf') as mupdf.PDFDocument;
  for (let i = 0; i < doc.countPages(); i++) { const c = doc.findPage(i).get('Contents'); for (const st of c.isArray() ? Array.from({ length: c.length }, (_, k) => c.get(k)) : [c])
    st.writeStream(st.readStream().asString().replace(/^([-\d. ]+) (m|l|c|v|y|re)$/gm, (_, n: string, op: string) => n.split(' ').map((x) => { const r = (+x).toFixed(2).replace(/\.?0+$/, ''); return r === '-0' ? '0' : r; }).join(' ') + ' ' + op)); }
  fs.writeFileSync(f, doc.saveToBuffer('garbage=4,compress').asUint8Array()); }
console.log('pdf', path.relative(process.cwd(), OUT), (fs.statSync(OUT).size / 1024 / 1024).toFixed(2) + ' MB');
const pdfText = (n?: number) => { const doc = mupdf.Document.openDocument(fs.readFileSync(OUT), 'application/pdf'); let t = ''; for (let i = 0; i < doc.countPages(); i++) if (!n || i === n - 1) t += doc.loadPage(i).toStructuredText('preserve-whitespace').asText() + '\n'; return t; };
// print images for embed.js: a host page can't print the cross-origin iframe (it comes out blank), so embed.js prints these page images instead
{ const P = path.join(D, 'print'); fs.rmSync(P, { recursive: true, force: true }); fs.mkdirSync(P);
  const doc = mupdf.Document.openDocument(fs.readFileSync(OUT), 'application/pdf'), pages: string[] = [], files: string[] = [];
  for (let i = 0; i < doc.countPages(); i++) { const pg = doc.loadPage(i), [x0, y0, x1, y1] = pg.getBounds(), f = `p-${String(i + 1).padStart(2, '0')}.jpg`; pages.push(x1 - x0 > y1 - y0 ? 'L' : 'P');
    fs.writeFileSync(path.join(P, f), pg.toPixmap(mupdf.Matrix.scale(150 / 72, 150 / 72), mupdf.ColorSpace.DeviceRGB, false, true).asJPEG(82)); files.push(f); }
  if (files.length !== pages.length) throw new Error(`print images ${files.length} != pages ${pages.length}`);
  fs.writeFileSync(path.join(P, 'pages.json'), JSON.stringify(files.map((f, i) => ({ src: 'print/' + f, o: pages[i] }))));
  // expected page sequence (README): map | access + elevation | calendar | [blank] | 5 x (race map on an odd page + 1 route list page) | 2 plans | 6 station pages | intersections (omitted when no photos) | operations | regional
  if (!/^PLPP?(LL){5}P{8,}[LP]LP$/.test(pages.join('')) || pages.map((x, i) => x === 'L' ? i + 1 : 0).filter(Boolean).slice(1, 11).filter((_, i) => i % 2 === 0).some((n) => n % 2 === 0)) throw new Error(`[pdf] page sequence ${pages.join('')} unexpected`);
  console.log('print images', files.length, pages.join('')); }
// PDF check: every aid-station print page carries its visible primary coordinates link text ("Map: lat, lng")
{ const st = JSON.parse(fs.readFileSync(path.join(import.meta.dir, '../content/stations.json'), 'utf8')), txt = pdfText();
  const miss = st.order.filter((k: string) => { const L = st.stations[k].link_lonlat ?? st.stations[k].lonlat; return !txt.includes(`Map: ${L[1].toFixed(5)}, ${L[0].toFixed(5)}`); });
  if (miss.length) throw new Error('[pdf] station pages without coordinates link: ' + miss.join(', '));
  console.log('pdf station coord links', st.order.length, 'ok'); }
// PDF check: the Race Page line prints only while the site is a DRAFT (same flag as the watermark)
{ const draft = JSON.parse(fs.readFileSync(path.join(import.meta.dir, '../content/site.json'), 'utf8')).draft === true, txt = pdfText(2);
  if (pdfText().includes('runsignup.com/Race/Register')) throw new Error('[pdf] old Register line still printed');
  if (txt.includes('Race Page: trailroots.com/big-bend-ultra') !== draft) throw new Error('[pdf] Race Page line on page 2 must be ' + (draft ? 'present (draft)' : 'absent (final)'));
  console.log('pdf race page line', draft ? 'present (draft)' : 'absent (final)'); }
// PDF check: every aid-station page is a named destination for the internal links from station number graphics
{ const raw = fs.readFileSync(OUT).toString('latin1'), st = JSON.parse(fs.readFileSync(path.join(import.meta.dir, '../content/stations.json'), 'utf8'));
  const name = (k: string) => '/station-' + encodeURIComponent(k).replace(/%/g, '#25');
  const miss = st.order.filter((k: string) => !new RegExp(name(k).replace(/[#/]/g, '\\$&') + ' ?\\[').test(raw)), links = (raw.match(/\/Dest \/station-/g) || []).length;
  if (miss.length || !links) throw new Error('[pdf] station page destinations missing: ' + miss.join(', ') + ' links ' + links);
  console.log('pdf internal station links', links, '-> 6 station pages'); }

// PDF check: intersection photo entries (only those with real photos) link to and from the route lists
{ const raw = fs.readFileSync(OUT).toString("latin1"), ix = new Set(raw.match(/\/ix-J[\w-]+(?= ?\[)/g) ?? []), rs = new Set(raw.match(/\/rs-\w+-\w+-\d+(?= ?\[)/g) ?? []), lk = (raw.match(/\/Dest \/(ix|rs)-/g) || []).length;
  const want = [...fs.readFileSync(path.join(D, "index.html"), "utf8").matchAll(/class="ixe" id="(ix-[^"]+)"/g)].map((m) => "/" + m[1]), miss = want.filter((x) => !ix.has(x));
  if (want.length) {
    if (miss.length || !rs.size || !lk) throw new Error("[pdf] intersection link targets missing: " + miss.join(", ") + " back " + rs.size + " links " + lk);
    console.log("pdf intersections", want.length, "entries,", rs.size, "back-link targets,", lk, "links");
  } else {
    if (ix.size || [...raw.matchAll(/\/Dest \/ix-/g)].length) throw new Error("[pdf] hidden empty intersection entries still present");
    console.log("pdf intersections none (no photos yet)");
  } }
// last, after all checks (they read the raw Chromium output)
// Volunteer Sweep Segments page: keep neighbouring map links (different places) from overlapping
{ const d = mupdf.Document.openDocument(fs.readFileSync(OUT), 'application/pdf'); let idx = -1; for (let i = 0; i < d.countPages(); i++) { const t = d.loadPage(i).toStructuredText().asText(); if (t.includes('Volunteer Sweep Segments')) idx = i; if (t.includes('Regional map') && idx >= 0 && i !== idx + 1) throw new Error('[pdf] sweep page is not right before the regional map'); } d.destroy(); if (idx < 0) throw new Error('[pdf] sweep page missing'); separateLinks(OUT, idx); console.log('pdf sweep page', idx + 1); }
for (const f of fs.readdirSync(D).filter((f) => f.endsWith('.pdf'))) slim(path.join(D, f));
console.log('pdf slimmed', (fs.statSync(OUT).size / 1024 / 1024).toFixed(2) + ' MB');

// Private, separate one-page park-access roster. Never part of the race PDF or the public site.
// bun run roster             -> content/roster.local.json if present, otherwise content/roster.template.json
// bun run roster --template  -> always build the blank committed template
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import * as mupdf from 'mupdf';
import { renderSweepPage } from '../site/lib/sweeppage';
import { compareSweepSegments, sweepCodePill } from '../site/lib/sweep-swatch';
import { esc, markerDefs, station } from '../site/lib/util';

const ROOT = path.resolve(import.meta.dir, '..');
const at = (p: string) => path.join(ROOT, p);
const LOCAL = 'content/roster.local.json';
const TEMPLATE = 'content/roster.template.json';
const OUT_DIR = at('roster-private');

type Contact = { name?: string; phone?: string; plate?: string; notes?: string; exclude?: boolean; [key: string]: any };
type Row = { title: string; detail?: string; badge?: string; contact: Contact };
type Section = { title: string; rows: Row[] };

function fail(message: string): never { throw new Error('[roster] ' + message); }
const isObject = (v: any): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);

function readJson(p: string): any {
  try { return JSON.parse(fs.readFileSync(at(p), 'utf8')); }
  catch { return fail('Could not read valid JSON from ' + p + '.'); }
}

function validate(c: any, where: string, extra: string[] = []): Contact {
  if (!isObject(c)) return fail(where + ' must be an object.');
  const allowed = ['name', 'phone', 'plate', 'notes', 'exclude', ...extra];
  for (const k of Object.keys(c)) {
    if (!allowed.includes(k)) fail(where + ' contains an unsupported field.');
    if (k === 'exclude') {
      if (typeof c[k] !== 'boolean') fail(where + '.exclude must be true or false.');
    } else if (typeof c[k] !== 'string') fail(where + '.' + k + ' must be a string.');
  }
  return c;
}

function list(v: any, where: string): any[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) return fail(where + ' must be an array.');
  return v;
}

const hasText = (c: Contact) => ['name', 'phone', 'plate', 'notes'].some(k => (c[k] ?? '').trim() !== '');

function buildSections(data: any): { sections: Section[]; codes: string[] } {
  if (!isObject(data)) return fail('Roster data must be an object.');
  for (const k of Object.keys(data)) {
    if (!['_instructions', 'sweeps', 'stations', 'venue', 'radio', 'admin', 'blankRows'].includes(k)) fail('Roster data contains an unsupported section.');
  }

  // Same source and ordering as the race PDF's Volunteer Sweep Segments table.
  const segs: any[] = [...readJson('content/segments.geojson').features].sort(compareSweepSegments).map((f: any) => f.properties);
  const codes = segs.map(s => String(s.code));
  if (new Set(codes).size !== codes.length) fail('Duplicate segment codes in content/segments.geojson.');

  const source = readJson('sources/curated/segments.json').segments;
  const signature = (items: any[]) => items.map(s => JSON.stringify([s.code, s.name])).sort().join('\n');
  if (signature(source) !== signature(segs)) {
    fail('Segment codes or names differ between sources/curated/segments.json and content/segments.geojson. Run bun scripts/segments.ts first.');
  }

  const assigned = new Map<string, Contact[]>();
  list(data.sweeps, 'sweeps').forEach((raw, i) => {
    const c = validate(raw, 'sweeps[' + i + ']', ['code', 'segment']);
    // Match by segment name so a renumbered segment keeps its assigned person.
    let matches = c.segment ? segs.filter(s => s.name === c.segment) : segs.filter(s => s.code === c.code);
    if (matches.length > 1) matches = matches.filter(s => s.code === c.code);
    if (matches.length !== 1) {
      if (hasText(c)) fail('Sweep entry ' + (i + 1) + ' no longer matches a segment. Update its code and segment in your local roster.');
      console.warn('[roster] Skipping an empty sweep entry that no longer matches the current segments.');
      return;
    }
    const key = matches[0].code;
    if (!assigned.has(key)) assigned.set(key, []);
    assigned.get(key)!.push(c);
  });

  const sweepRows: Row[] = [];
  for (const s of segs) {
    for (const c of assigned.get(s.code) ?? [{}]) {
      if (c.exclude) continue;
      if (s.sweep != null && typeof s.sweep !== 'string') fail('Unresolved sweep time for segment ' + s.code + '.');
      sweepRows.push({
        title: String(s.name),
        detail: s.sweep ? 'Sweep ' + s.sweep : 'Sweep time TBD',
        badge: sweepCodePill(s),
        contact: c
      });
    }
  }

  const stationData = readJson('content/stations.json');
  const given = data.stations ?? {};
  if (!isObject(given)) return fail('stations must be an object keyed by station ID.');
  const order: string[] = [...stationData.order];
  for (const k of Object.keys(given)) {
    if (!order.includes(k)) fail('Station data contains an ID missing from content/stations.json.');
  }

  const stationRows: Row[] = [];
  for (const k of order) {
    const s = stationData.stations[k];
    if (!s) return fail('Missing station definition for ' + k + '.');
    let title = String(s.name);
    let detail = String(s.long ?? '');
    if (detail === title) detail = '';
    if (k === '4' || k === '5') { title = String(s.long || s.name); detail = ''; }
    const badge = '<svg class="station-badge" viewBox="' + (k === 'S/F' ? '-42 -42 84 84' : '-35 -35 70 70') + '" role="img" aria-label="' + esc('Station ' + k) + '">' +
      station(0, 0, k, s.spectator, { s: k === 'S/F' ? 2900 : 2000, fs: k === 'S/F' ? 34 : 28, badge: false, colors: readJson('content/colors.json'), link: false }) +
      '</svg>';
    const value = Object.hasOwn(given, k) ? given[k] : {};
    const contacts = Array.isArray(value) ? value : [value];
    contacts.forEach((raw: any, i: number) => {
      const c = validate(raw, 'stations[' + k + '] entry ' + (i + 1));
      if (!c.exclude) stationRows.push({ title, detail, badge, contact: c });
    });
  }

  const template = readJson(TEMPLATE);
  if (data.venue !== undefined && data.radio !== undefined) fail('Use either venue or the legacy radio field, not both.');
  let venue: any[] = [...list(data.venue ?? data.radio ?? template.venue, 'venue')];
  let admin: any[] = [...list(data.admin ?? template.admin, 'admin')];
  const isOther = (c: any) => isObject(c) && String(c.role ?? '').trim().toLowerCase() === 'other';

  // Preserve entries copied from the previous template.
  if (data.venue === undefined && data.radio !== undefined) {
    const liaison = admin.filter(c => isObject(c) && c.role === 'Park liaison (TPWD)');
    if (liaison.length) {
      venue.push(...liaison);
      admin = admin.filter(c => !(isObject(c) && c.role === 'Park liaison (TPWD)'));
    }
    for (const entry of template.venue.slice(3)) {
      if (!venue.some(c => isObject(c) && c.role === entry.role)) venue.push(entry);
    }
  }
  let blankRows: any[];
  if (data.blankRows !== undefined) {
    blankRows = [...list(data.blankRows, 'blankRows')];
  } else {
    const legacy = admin.filter(isOther);
    blankRows = legacy.length ? legacy : [...template.blankRows];
    admin = admin.filter(c => !isOther(c));
  }

  const flexible = (value: any[], section: string): Row[] => value.flatMap((raw, i) => {
    const c = validate(raw, section + '[' + i + ']', ['role']);
    const title: string = isOther(c) ? '' : (c.role ?? '');
    return c.exclude ? [] : [{ title, contact: c }];
  });

  return {
    codes,
    sections: [
      { title: 'Sweep Segments', rows: sweepRows },
      { title: 'Aid Stations', rows: stationRows },
      { title: 'Venue / Jurisdiction', rows: flexible(venue, 'venue') },
      { title: 'Admin & Support', rows: flexible(admin, 'admin') },
      { title: '', rows: flexible(blankRows, 'blankRows') }
    ]
  };
}

function cell(value: string | undefined): string {
  const v = value ?? '';
  return v.trim()
    ? '<td class="contact">' + esc(v) + '</td>'
    : '<td class="contact blank"><span class="write-in"></span></td>';
}

function sectionHtml(section: Section, showColumns = true): string {
  if (!section.rows.length) return '';
  const blank = section.title === '';
  return '<section' + (blank ? ' class="write-section"' : '') + ' style="--rows:' + section.rows.length + '">' +
    (blank ? '' : '<h2>' + esc(section.title) + '</h2>') + '<table>' +
    '<colgroup><col class="role-col"><col class="name-col"><col class="phone-col"><col class="plate-col"><col class="notes-col"></colgroup>' +
    (showColumns ? '<thead><tr><th>Role/Assignment</th><th>Name</th><th>Phone</th><th>Vehicle plate</th><th>Notes</th></tr></thead>' : '') +
    '<tbody>' +
    section.rows.map((r, i) => {
      const cls = ' class="' + (i % 2 === 1 ? 'alt' : '') + '"';
      if (blank && !r.title.trim()) {
        const writeCell = (value: string | undefined) => (value ?? '').trim()
          ? '<td class="contact">' + esc(value) + '</td>'
          : '<td class="contact blank"></td>';
        return '<tr' + cls + '><td class="role"></td>' + writeCell(r.contact.name) + writeCell(r.contact.phone) +
          writeCell(r.contact.plate) + writeCell(r.contact.notes) + '</tr>';
      }
      return '<tr' + cls + '><td class="role"><div class="assignment">' +
        (r.badge ? '<span class="badge-holder">' + r.badge + '</span>' : '') + '<div class="assignment-text"><div class="sn">' +
        esc(r.title) + '</div>' +
        (r.detail ? '<div class="ep">' + esc(r.detail) + '</div>' : '') +
        '</div></div></td>' + cell(r.contact.name) + cell(r.contact.phone) + cell(r.contact.plate) + cell(r.contact.notes) + '</tr>';
    }).join('') + '</tbody></table></section>';
}

function fontCss(): string {
  return [['DejaVuSans.ttf', '400'], ['DejaVuSans-Bold.ttf', '700']].map(([file, weight]) =>
    '@font-face{font-family:"DejaVu Sans";font-weight:' + weight +
    ';src:url(data:font/ttf;base64,' + fs.readFileSync(at('site/public/fonts/' + file)).toString('base64') + ')}'
  ).join('\n');
}

const rosterCss = `
    @page { size: letter landscape; margin: .28in; }
    html, body { margin: 0; padding: 0; background: #fff; }
    .swpage.roster {
      width: 10.44in; height: 7.94in; display: flex; flex-direction: column;
      font-family: "DejaVu Sans", system-ui, sans-serif; color: #222; overflow: hidden;
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .swpage.roster .hdr { flex: none; margin-bottom: 7pt; padding-bottom: 5pt; }
    .swpage.roster .hdr-left h1 { font-size: 15pt; line-height: 1.2; letter-spacing: 0; color: #222; }
    .swpage.roster .hdr-left .sub { font-size: 8pt; color: #666; margin-top: 1pt; }
    .swpage.roster .private {
      font-size: 7pt; font-weight: 700; color: #9c2f1e; border: .75pt solid #9c2f1e;
      padding: 2pt 5pt; border-radius: 3pt; text-transform: uppercase; letter-spacing: .4pt;
    }
    .swpage.roster .columns { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 12pt; }
    .swpage.roster .column { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 8pt; }
    .swpage.roster section { min-width: 0; flex: var(--rows) 1 auto; display: flex; flex-direction: column; }
    .swpage.roster h2 {
      flex: none; background: #2a2a2a; color: #fff; font-size: 8.5pt; line-height: 1.2;
      padding: 3pt 5pt; font-weight: 700; letter-spacing: .2pt;
    }
    .swpage.vB.roster table { flex: 1; height: 100%; table-layout: fixed; font-size: 7.2pt; line-height: 1.15; }
    .swpage.roster .role-col { width: 39%; }
    .swpage.roster .name-col { width: 17%; }
    .swpage.roster .phone-col { width: 17.5%; }
    .swpage.roster .plate-col { width: 12.5%; }
    .swpage.roster .notes-col { width: 14%; }
    .swpage.vB.roster thead th {
      font-size: 6pt; letter-spacing: .1pt; padding: 3pt 3pt; white-space: normal;
      vertical-align: bottom; line-height: 1.15;
    }
    .swpage.vB.roster tbody td {
      height: 22pt; padding: 2.5pt 3pt;
      border-bottom: .5pt solid #ccc; vertical-align: middle;
      overflow-wrap: anywhere; white-space: pre-wrap;
    }
    .swpage.vB.roster tbody td.contact { border-left: .5pt solid #e1e1df; }
    .swpage.vB.roster tbody td:last-child { border-right: .5pt solid #e1e1df; }
    .swpage.vB.roster .sn { font-size: 7.3pt; line-height: 1.15; }
    .swpage.vB.roster .ep { font-size: 6.3pt; line-height: 1.15; white-space: normal; margin-top: 1pt; }
    .swpage.roster .assignment { display: flex; align-items: center; gap: 4pt; }
    .swpage.roster .badge-holder { flex: 0 0 23pt; display: inline-flex; align-items: center; justify-content: center; }
    .swpage.roster svg.station-badge { display: block; width: 23pt; height: 23pt; margin: -3pt 0; overflow: visible; }
    .swpage.roster svg .stnum { fill: #fff; font-weight: 700; }
    .swpage.roster .columns .column:last-child { gap: 4pt; }
    .swpage.vB.roster .columns .column:last-child tbody td { height: 19pt; padding-top: 1.5pt; padding-bottom: 1.5pt; }
    .swpage.roster .columns .column:last-child h2 { padding-top: 2pt; padding-bottom: 2pt; }
    .swpage.vB.roster .write-section tbody td { border: .5pt solid #ccc; }
    .swpage.roster .assignment-text { min-width: 0; flex: 1; }
    .swpage.roster .pill { flex: none; font-size: 6.5pt; padding: 1.2pt 3pt; min-width: 20pt; line-height: 1.2; }
    .swpage.roster .write-in { display: block; width: 100%; margin-top: 9pt; border-bottom: .5pt dotted #aaa; height: 1pt; }
    .swpage.vB.roster .foot { flex: none; margin-top: 6pt; padding: 4pt 0 0; font-size: 6.5pt; }
`;

async function main() {
  const args = process.argv.slice(2);
  if (args.some(a => a !== '--template')) fail('Usage: bun run roster [--template]');
  const blankOnly = args.includes('--template');
  const input = !blankOnly && fs.existsSync(at(LOCAL)) ? LOCAL : TEMPLATE;
  const { sections, codes } = buildSections(readJson(input));

  // Sweeps and two unlabeled write-in rows on the left; remaining sections on the right.
  const left = [sections[0], sections[4]];
  const right = [sections[1], sections[2], sections[3]];

  // Reuse the race PDF's sweep-table CSS without repeating its map-layout diagnostics.
  const originalLog = console.log;
  let css: string;
  try {
    console.log = (...items: any[]) => {
      const first = String(items[0] ?? '');
      if (first.startsWith('Badge overlap check:') || first.startsWith('Badge path clearance')) return;
      originalLog(...items);
    };
    css = renderSweepPage().css;
  } finally {
    console.log = originalLog;
  }

  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src ' + "'none'" + '; style-src ' + "'unsafe-inline'" + '; font-src data:; img-src data:">' +
    '<title>Big Bend Ultra 2027 — Park Access Roster</title><style>' + fontCss() + css + rosterCss +
    '</style></head><body><main class="swpage vB roster">' + markerDefs(readJson('content/colors.json')) +
    '<header class="hdr"><div class="hdr-left"><h1>Park Access Roster</h1>' +
    '<div class="sub"><b>Big Bend Ultra 2027</b> &middot; Sunday, January 17, 2027 &middot; Sweep times CT</div></div>' +
    '<div class="hdr-right"><span class="private">Private &mdash; park access only</span></div></header>' +
    '<div class="columns"><div class="column">' + left.map((section, i) => sectionHtml(section, i === 0)).join('') +
    '</div><div class="column">' + right.map((section, i) => sectionHtml(section, i === 0)).join('') + '</div></div>' +
    '<footer class="foot"><span>Only people with a designated role who enter the park and need a vehicle pass. Dotted lines are for writing in.</span>' +
    '<span>Barton Warnock Visitor Center &middot; FM 170</span></footer></main></body></html>';

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ offline: true });
    const page = await context.newPage();
    await page.route('**/*', route => route.abort());
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.emulateMedia({ media: 'print' });

    const ok = await page.evaluate(() => {
      const main = document.querySelector('.roster') as HTMLElement;
      const cols = [...document.querySelectorAll<HTMLElement>('.column')];
      if (main.scrollHeight > main.clientHeight + 1 || cols.some(c => c.scrollHeight > c.clientHeight + 1)) return false;
      for (const td of document.querySelectorAll<HTMLElement>('td, th')) {
        const r = td.getBoundingClientRect();
        const section = td.closest('section') as HTMLElement;
        const column = td.closest('.column') as HTMLElement;
        const sb = section.getBoundingClientRect(), cb = column.getBoundingClientRect();
        if (td.scrollWidth > td.clientWidth + 2 || td.scrollHeight > td.clientHeight + 2 ||
            r.top < sb.top - 1 || r.bottom > sb.bottom + 1 ||
            r.top < cb.top - 1 || r.bottom > cb.bottom + 1 ||
            r.left < cb.left - 1 || r.right > cb.right + 1) return false;
      }
      // Adjacent columns must not overlap, and the footer must remain inside the page.
      const footer = main.querySelector('.foot')!.getBoundingClientRect();
      return footer.bottom <= main.getBoundingClientRect().bottom + 1;
    });
    if (!ok) {
      console.error('[roster] Layout overflow details:', await page.evaluate(() => {
        const out: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>('.roster, .column, section, table, td, th')) {
          const r = el.getBoundingClientRect();
          const parent = el.parentElement!.getBoundingClientRect();
          if (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2 || r.bottom > parent.bottom + 1) {
            out.push(el.tagName + '.' + el.className + ' size=' + el.clientWidth + 'x' + el.clientHeight +
              ' scroll=' + el.scrollWidth + 'x' + el.scrollHeight + ' bottom=' + Math.round(r.bottom) + ' parent=' + Math.round(parent.bottom));
          }
        }
        return out.slice(0, 15).join('; ');
      }));
      fail('Roster content does not fit on one letter page. Shorten entries or exclude unneeded rows.');
    }

    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
    try {
      if (doc.countPages() !== 1) fail('Expected one page, but rendering produced ' + doc.countPages() + ' pages.');
      const [x0, y0, x1, y1] = doc.loadPage(0).getBounds();
      if (Math.abs((x1 - x0) - 792) > 2 || Math.abs((y1 - y0) - 612) > 2) fail('Generated PDF is not landscape US Letter.');
    } finally {
      doc.destroy();
    }

    fs.mkdirSync(OUT_DIR, { recursive: true, mode: 0o700 });
    if (fs.lstatSync(OUT_DIR).isSymbolicLink()) fail('roster-private must not be a symbolic link.');
    fs.chmodSync(OUT_DIR, 0o700);
    const name = blankOnly ? 'park-access-roster-blank.pdf' : 'park-access-roster.pdf';
    const out = path.join(OUT_DIR, name);
    const tempDir = fs.mkdtempSync(path.join(OUT_DIR, '.render-'));
    try {
      const temp = path.join(tempDir, name);
      fs.writeFileSync(temp, pdf, { mode: 0o600 });
      fs.renameSync(temp, out);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    console.log('[roster] ' + path.relative(ROOT, out) + ' from ' + input + ' (1 page)');
    console.log('[roster] Segment codes: ' + codes.join(', '));
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error(err instanceof Error && err.message.startsWith('[roster]')
    ? err.message
    : '[roster] Failed to generate the roster. Check that dependencies and Chromium are installed.');
  process.exitCode = 1;
});

// Race-day calendar viewer (our own; no third-party branding). Data: content/calendar.json, written by scripts/content.ts from the
// authoritative race calendar (sources/calendar.ics). Minutes are relative to midnight Jan 17 2027 Central (race day).
// ONE fixed structure, never dependent on today's date:
//  - web (site + embed): event-to-event AGENDA, grouped under a header per day (same structure every day); app.ts hides events that are
//    already over (from the current moment forward) and day headers left empty
//  - print / PDF: hour-by-hour TIME GRID from race day forward (race-day start → last event), day dividers at midnight
import type { Ctx } from './types';
import { esc } from './util';
import { icon } from './icons';
export const MINDUR = 30; // shortest drawn block (minutes) in the print grid
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** day index relative to race day (0 = Sat Jan 17 2027) → "Sat, Jan 17" */
const dayName = (d: number) => { const t = new Date(Date.UTC(2027, 0, 17 + d)); return `${DOW[t.getUTCDay()]}, ${MON[t.getUTCMonth()]} ${t.getUTCDate()}`; };
const dayOf = (m: number) => Math.floor(m / 1440);
export const hm = (m: number) => { const x = ((Math.round(m) % 1440) + 1440) % 1440, h = Math.floor(x / 60), mi = x % 60; return `${h % 12 || 12}:${String(mi).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const hr = (m: number) => { const h = Math.floor((((m % 1440) + 1440) % 1440) / 60); return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`; };
type E = { s: string; a: number; b: number | null; loc: string; d?: string };
/** Google Calendar description (HTML or plain text) -> safe HTML: only a[href http(s)/mailto] (new tab), br, p, b/strong/i/em/u, ul/ol/li; all other tags dropped (text kept), text escaped */
export function safeDesc(raw: string) {
  const ok = new Set(['br', 'p', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li']); let out = '', open: string[] = [];
  const src = /<[a-z!\/]/i.test(raw) ? raw : raw.replace(/\n/g, '<br>');
  for (const m of src.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+|<)/gi)) {
    if (m[4] != null) { out += esc(m[4].replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")); continue; }
    const cl = m[1] === '/', t = m[2].toLowerCase();
    if (t === 'a') { if (cl) { if (open.includes('a')) { out += '</a>'; open.splice(open.lastIndexOf('a'), 1); } continue; }
      const h = /href\s*=\s*"([^"]*)"|href\s*=\s*'([^']*)'/i.exec(m[3]), u = (h?.[1] ?? h?.[2] ?? '').replace(/&amp;/g, '&').trim();
      if (/^(https?:|mailto:)/i.test(u)) { out += `<a href="${esc(u)}" target="_blank" rel="noopener">`; open.push('a'); } continue; }
    if (!ok.has(t)) continue; if (t === 'br') { out += '<br>'; continue; }
    if (cl) { const i = open.lastIndexOf(t); if (i >= 0) { out += open.splice(i).reverse().map((x) => `</${x}>`).join(''); } } else { out += `<${t}>`; open.push(t); } }
  return out + open.reverse().map((x) => `</${x}>`).join('');
}
const mapsUrl = (l: string) => `https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(l)}`;
const allDay = (e: E) => e.b != null && e.b - e.a >= 1440;
const when = (e: E) => allDay(e) ? 'All day' : e.b != null && e.b > e.a ? `${hm(e.a)} – ${hm(e.b)}` : hm(e.a);
/** location text: coordinates or the first part of a street address */
const place = (l: string) => l ? (/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(l) ? l.split(',').map((v) => (+v).toFixed(5)).join(', ') : l.split(',').slice(0, 2).join(',')) : '';
const isDropBags = (s: string) => /drop bags?/i.test(s);
const VOLUNTEER_HREF = 'https://trailroots.com/volunteers';
/** Why last-call drop bags are so early: volunteer campers have a long drive to camp before nightfall (Erik, Nov 2026). */
const dropEarlyNote = (s: string) => /Last call for .+ drop bags/i.test(s)
  ? `<p class="cv-dropnote">Drop bags are due this early so volunteer campers can drive the long way to their remote camps before nightfall. <a href="${VOLUNTEER_HREF}" target="_blank" rel="noopener">Volunteer</a> at <a href="#station-1">Waterhole</a>, <a href="#station-3">Whit Roy</a>, <a href="#station-4">Righthand Shutup</a>, or <a href="#station-5">Paso al Solitario</a>.</p>`
  : '';
const DROP_NOTE_PRINT = '<p class="cv-dropnote-pr">Drop bags are due early so volunteer campers can drive the long way to their remote camps before nightfall.</p>';
/** Finish events in the calendar are the finish cutoffs (same times as cutoffs.json / RunSignup). */
// a trailing " (mm:ss/mi)" pace (Google Calendar titles, Dec 30 2026) stays at the end: "🛑 55K Finish (19:49/mi)" -> "🛑 55K Finish cutoff (19:49/mi)"
const evTitle = (s: string) => s.replace(/\bFinish(\s*\(\d+:\d\d\/mi\))?$/, (_m, p) => `Finish cutoff${p ?? ""}`);
/** Three category groups (Erik): Race day, Drop bags, Info (formerly Check-in & info). */
export const CAT_CHIPS = [
  { id: 'race-day', emoji: '🟢', lab: 'Race day' },
  { id: 'drop-bags', emoji: '🎒', lab: 'Drop bags' },
  { id: 'check-in', emoji: '🎫', lab: 'Info' },
] as const;
export function eventCat(s: string) {
  const m = /^\s*(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/u.exec(s);
  const rest = (m?.[2] ?? s).trim();
  if (/drop bags?/i.test(rest)) return CAT_CHIPS[1];
  if (/\bRace Start\b/i.test(rest) || /\bCutoff\b/i.test(rest) || /\bFinish\b/i.test(rest) || /^Race Over\b/i.test(rest) || /^(Sunrise|Sunset)\b/i.test(rest)) return CAT_CHIPS[0];
  if (/^Registration\b/i.test(rest) || /^Reminder\b/i.test(rest) || /Packet Pickup/i.test(rest) || /Race Briefing/i.test(rest) || /Event FAQ/i.test(rest) || /Shakeout/i.test(rest)) return CAT_CHIPS[2];
  throw new Error('[calview] calendar event is not in Race day, Drop bags, or Info: ' + s);
}
const GCAL_HREF = 'https://calendar.google.com/calendar/u/0?cid=Njc1ZWZhYmI1ZmY0MDE1OTZlNDk5Mzg5YWRiNzdiZTU4YTUxODhkMWFkOTc1MjE1MzgxZDUzNjI1OWVlMTU0NkBncm91cC5jYWxlbmRhci5nb29nbGUuY29t';
const ICAL_HREF = 'webcal://calendar.google.com/calendar/ical/675efabb5ff401596e499389adb77be58a5188d1ad975215381d536259ee1546%40group.calendar.google.com/public/basic.ics';
/** Subscribe row under the calendar (desktop / print of the web page). On phones the same links sit in the calendar heading as large tap targets. */
export const CAL_LINKS = `<div class="minilinks callinks"><span class="calnote">Save the race calendar to your phone (works offline):</span><a href="${GCAL_HREF}" target="_blank" rel="noopener" aria-label="Subscribe to the Race: Big Bend Ultra Google Calendar">${icon('calendar')}Google Calendar</a><a href="${ICAL_HREF}" aria-label="Subscribe in Apple Calendar (public calendar feed)">${icon('calendar')}Apple Calendar</a></div>`;
const SAVE_LINKS = `<div class="cv-savelinks"><p class="cv-savehint">Save for offline access</p><div class="cv-savebtns"><a class="cv-save" href="${GCAL_HREF}" target="_blank" rel="noopener">${icon('calendar')}Google Calendar</a><a class="cv-save" href="${ICAL_HREF}">${icon('calendar')}Apple Calendar</a></div></div>`;
const ICS_HREF = ICAL_HREF.replace(/^webcal:/, 'https:');
/** Print-only subscription buttons. Apple's webcal link subscribes to updates; the HTTPS feed is a fallback for PDF viewers that only open web links. */
export const CAL_PRINT_LINKS = (kind = '') => `<span class="pdfcal${kind ? ' pdfcal-' + kind : ''}"><a class="pdfcal-btn" href="${GCAL_HREF}" aria-label="Subscribe to the Race: Big Bend Ultra Google Calendar">${icon('calendar')}<span>Google Calendar</span></a><a class="pdfcal-btn" href="${ICAL_HREF}" aria-label="Subscribe in Apple Calendar (public calendar feed)">${icon('calendar')}<span>Apple Calendar</span></a><a class="pdfcal-ics" href="${ICS_HREF}" title="Download the calendar file over HTTPS">Download .ics</a></span>`;
export function renderCalendar(c: Ctx) {
  const ev = (c.calendar.events as E[]).slice().sort((x, y) => x.a - y.a || x.s.localeCompare(y.s));
  const race = (s: string) => c.courses.order.find((k) => new RegExp(`\\b${k}\\b`).test(s));
  const dropBagRaces = c.courses.order.filter((k) => ev.some((e) => new RegExp(`Last call for ${k} drop bags`, 'i').test(e.s)));
  const racesOf = (s: string) => { if (/Drop bag return pickup/i.test(s)) return dropBagRaces; const k = race(s); return k ? [k] : []; };
  const tip = (e: E) => esc([evTitle(e.s), dayName(dayOf(e.a)) + ' · ' + when(e) + (allDay(e) ? '' : ' CT'), place(e.loc)].filter(Boolean).join('\n'));
  const attrs = (e: E, sty = true) => { const k = race(e.s), cat = eventCat(e.s); return ` data-a="${e.a}" data-b="${e.b ?? e.a}" data-cat="${esc(cat.id)}" data-tip="${tip(e)}" tabindex="0"${isDropBags(e.s) ? ' data-cal="drop-bags"' : ''}${k && sty ? ` style="--rc:${c.courses.colors[k]}"` : ''}`; };
  // ---- web: agenda, one group per day ----
  const days = [...new Set(ev.map((e) => dayOf(e.a)))].sort((a, b) => a - b);
  const agenda = days.map((d) => `<section class="cv-dgrp" data-day="${d}"><h3 class="cv-day">${dayName(d)}${d === 0 ? ' · race day' : ''}</h3><ol>${ev.filter((e) => dayOf(e.a) === d).map((e) =>
    `<li class="cv-ev cv-item${race(e.s) ? ' cv-race' : ''}"${isDropBags(e.s) && !ev.slice(0, ev.indexOf(e)).some((x) => isDropBags(x.s)) ? ' id="drop-bags"' : ''} data-race="${esc(racesOf(e.s).join(' '))}" role="button" aria-expanded="false"${attrs(e)}><span class="cv-t">${when(e)}</span><span class="cv-s">${esc(evTitle(e.s))}</span>${e.loc ? `<span class="cv-l"><a class="cv-maplink" href="${mapsUrl(e.loc)}" target="_blank" rel="noopener">${esc(place(e.loc))}</a></span>` : ''}<div class="cv-det" hidden>${e.d ? `<div class="cv-desc">${safeDesc(e.d)}</div>` : ''}${dropEarlyNote(e.s)}${e.loc ? `<p class="cv-dloc"><b>Location</b> <a class="cv-maplink" href="${mapsUrl(e.loc)}" target="_blank" rel="noopener">${esc(e.loc)}</a></p>` : ''}${!e.d && !e.loc && !dropEarlyNote(e.s) ? '<p class="cv-dnone">No further details.</p>' : ''}</div></li>`).join('')}</ol></section>`).join('');
  // ---- print: hour-by-hour grid from race day forward ----
  const pe = ev.filter((e) => e.a >= 0 && e.a < 3000) /* print: race weekend only, as before */, timed = pe.filter((e) => !allDay(e)), alld = pe.filter(allDay);
  // one printed page per day (Erik): each page is that day's full 24 hours (12 AM - 12 AM) filling the page; overlap columns per day
  const end = (e: E) => Math.max(e.b ?? e.a, e.a + MINDUR);
  const pdays = [...new Set(pe.map((e) => dayOf(e.a)))].sort((x, y) => x - y);
  const dayPage = (d: number) => { const D0 = d * 1440, D1 = D0 + 1440, tm = timed.filter((e) => dayOf(e.a) === d), ad = alld.filter((e) => dayOf(e.a) === d), pos = new Map<E, { col: number; n: number }>();
    let cl: E[] = [], cend = -1e9; const cols: number[] = [];
    const flush = () => { const n = Math.max(1, ...cl.map((e) => pos.get(e)!.col + 1)); cl.forEach((e) => (pos.get(e)!.n = n)); cl = []; cols.length = 0; };
    for (const e of tm) { if (e.a >= cend && cl.length) flush(); let col = cols.findIndex((t) => t <= e.a); if (col < 0) { col = cols.length; cols.push(0); } cols[col] = end(e); pos.set(e, { col, n: 1 }); cl.push(e); cend = Math.max(cend, end(e)); }
    if (cl.length) flush();
    const Y = (m: number) => ((m - D0) / 60).toFixed(4), hours: number[] = []; for (let m = D0; m <= D1; m += 60) hours.push(m);
    const blocks = tm.map((e) => { const p = pos.get(e)!, dd = Math.min(end(e), D1) - e.a, k = race(e.s);
      return `<div class="cv-ev cv-blk${dd <= 45 ? ' cv-short' : ''}${k ? ' cv-race' : ''}"${attrs(e, false)} style="${k ? `--rc:${c.courses.colors[k]};` : ''}top:calc(${Y(e.a)} * var(--hh));height:calc(${(dd / 60).toFixed(4)} * var(--hh) - 2px);left:calc(${(p.col / p.n * 100).toFixed(3)}% + 1px);width:calc(${(100 / p.n).toFixed(3)}% - 3px)"><span class="cv-s">${esc(evTitle(e.s)).replace(/@/g, '@<wbr>')}</span><span class="cv-t">${when(e)}</span></div>`; }).join('');
    return `<div class="cv-dpage"><div class="cv-pday">${d !== pdays[0] ? "Race calendar (continued) · " : ""}${dayName(d)}${d === 0 ? ' · race day' : ''} · times CT${d !== pdays[0] ? CAL_PRINT_LINKS() : ''}</div>
    ${ad.map((e) => `<div class="cv-ev cv-allday"${attrs(e)}><span class="cv-t">All day</span><span class="cv-s">${esc(evTitle(e.s))}</span></div>`).join('')}
    <div class="cv-grid" style="height:calc(24 * var(--hh))">
      ${hours.map((m) => `<div class="cv-hr${m === D0 || m === D1 ? ' cv-mid' : ''}" style="top:calc(${Y(m)} * var(--hh))"><span>${hr(m)}</span></div>`).join('')}
      <div class="cv-col">${blocks}</div>
    </div></div>`; };
  const grid = `<div class="cv-print">${pdays.map(dayPage).join('')}</div>`;
  for (const e of ev) eventCat(e.s); // every event must belong to one of the three groups
  const dist = `<div class="cv-frow" role="group" aria-label="Distances"><span class="cv-flab">Distances</span><label class="cv-chip cv-chip-all"><input type="checkbox" data-race-all checked> All</label>${c.courses.order.map((k) => `<label class="cv-chip" style="--c:${c.courses.colors[k]}"><input type="checkbox" data-race="${esc(k)}"> ${esc(k)}</label>`).join('')}</div>`;
  const catsRow = `<div class="cv-frow" role="group" aria-label="Categories"><span class="cv-flab">Categories</span><label class="cv-chip cv-chip-all"><input type="checkbox" data-cat-all checked> All</label>${CAT_CHIPS.map((x) => `<label class="cv-chip"><input type="checkbox" data-cat="${esc(x.id)}"> <span class="cv-chip-ico" aria-hidden="true">${x.emoji}</span> ${esc(x.lab)}</label>`).join('')}</div>`;
  return `<div class="cv">
  <div class="cv-head">${SAVE_LINKS}<div class="cv-title-row"><div class="cv-title"><b>Race calendar</b><span class="cv-date cv-web">Upcoming events · times CT</span><span class="cv-date cv-pr">From race day forward · times CT</span></div>${CAL_PRINT_LINKS()}<button type="button" class="cv-fsbtn" data-cal-fs aria-label="Show all calendar events">${icon('expand')} <span class="cv-fsbtn-lab">Show all</span></button><button type="button" class="cv-fsclose" data-cal-fs-close aria-label="Close full screen calendar">${icon('x')} Close</button></div></div>
  <div class="cv-filters" aria-label="Filter the calendar">${dist}${catsRow}</div>
  <div class="cv-list">
  <div class="cv-scroll" tabindex="0" aria-label="Race calendar events">${agenda}<p class="cv-empty" hidden>No upcoming events.</p></div>
  <div class="cv-more" hidden aria-hidden="true"><div class="cv-more-fade"></div><button type="button" class="cv-more-btn" aria-label="More events below">${icon('chevd')}</button></div>
  </div>
  ${CAL_LINKS}
  ${grid}${DROP_NOTE_PRINT}
</div>`;
}

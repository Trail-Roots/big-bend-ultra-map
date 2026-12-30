import { icon } from './icons';
// Shared subscription button for every Google Calendar and Apple Calendar link (web and print).
const GCAL_HREF = 'https://calendar.google.com/calendar/u/0?cid=Njc1ZWZhYmI1ZmY0MDE1OTZlNDk5Mzg5YWRiNzdiZTU4YTUxODhkMWFkOTc1MjE1MzgxZDUzNjI1OWVlMTU0NkBncm91cC5jYWxlbmRhci5nb29nbGUuY29t';
const ICAL_HREF = 'webcal://calendar.google.com/calendar/ical/675efabb5ff401596e499389adb77be58a5188d1ad975215381d536259ee1546%40group.calendar.google.com/public/basic.ics';

export function calendarSubscribeButton(provider: 'google' | 'apple', openInNewTab = provider === 'google'): string {
  const google = provider === 'google';
  const href = google ? GCAL_HREF : ICAL_HREF;
  const label = google ? 'Google Calendar' : 'Apple Calendar';
  const aria = google ? 'Subscribe to the Race: Big Bend Ultra Google Calendar' : 'Subscribe in Apple Calendar (public calendar feed)';
  const target = openInNewTab ? ' target="_blank" rel="noopener"' : '';
  return '<a class="cal-sub" href="' + href + '"' + target + ' aria-label="' + aria + '">' + icon('calendar') + '<span class="cal-sub-label">' + label + '</span></a>';
}

export function calendarSubscribePair(web: boolean): string {
  return calendarSubscribeButton('google', web) + calendarSubscribeButton('apple', false);
}

export const CALENDAR_SUBSCRIBE_CSS = `html body a.cal-sub{display:inline-flex;flex-direction:row;align-items:center;justify-content:center;align-content:center;box-sizing:border-box;min-width:0;max-width:100%;height:auto;--cal-pad-y:.3em;--cal-pad-x:.55em;--cal-gap:.4em;min-height:2.3em;margin:0;padding:var(--cal-pad-y) var(--cal-pad-x);gap:var(--cal-gap);border:var(--cal-border,1px) solid #bdbdbd;border-radius:.4em;background:#fff;color:#2a2a2a;text-decoration:none;font-family:system-ui,sans-serif;font-weight:650;font-size:inherit;line-height:1.2;letter-spacing:normal;text-align:center;text-indent:0;white-space:normal;vertical-align:middle;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html body a.cal-sub>svg.ic{display:block!important;position:static;flex:0 0 auto;align-self:center;width:1.15em!important;height:1.15em!important;min-width:1.15em!important;min-height:1.15em!important;max-width:none!important;margin:0!important;padding:0;border:0;vertical-align:middle;transform:none;color:inherit;background:none!important;box-shadow:none!important}
html body a.cal-sub>.cal-sub-label{display:inline-flex;flex-wrap:wrap;align-items:center;justify-content:center;flex:0 1 auto;align-self:center;min-width:0;max-width:100%;margin:0;padding:0;line-height:1.2;text-align:center;white-space:normal;overflow-wrap:anywhere;word-break:normal}
@media (hover:hover){html body a.cal-sub:hover{border-color:#2a2a2a;background:#f4f4f4;color:#2a2a2a}}
html body a.cal-sub:focus-visible{border-color:#2a2a2a;background:#f4f4f4;outline:2px solid #2a2a2a;outline-offset:1px}
@media screen and (max-width:739px){
 html.cal-fs .cv-head > .cv-savelinks{align-self:stretch}
 html body .cv-savebtns{container-type:inline-size;container-name:cal-sub-row}
 html body .cv-savebtns a.cal-sub{flex:1 1 0;align-self:stretch;min-height:44px;font-size:14px;font-size:clamp(8px,calc((50cqw - 6px) / 10.78),14px)}
}
@media print{
 html body .pdfcal a.cal-sub{--cal-pad-y:.25em;--cal-pad-x:.45em;--cal-gap:.35em;--cal-border:.8pt;width:12.7em;min-height:2.1em;flex:0 1 auto;align-self:stretch;break-inside:avoid}
 html body .pdfcal a.cal-sub>.cal-sub-label{flex-wrap:nowrap;white-space:nowrap;overflow-wrap:normal}
 html body .cphead .pdfcal{height:auto;min-height:15.75px}
 html body .cphead .pdfcal a.cal-sub{min-height:2.1em}
}
`;
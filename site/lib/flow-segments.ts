import fs from 'node:fs';
import path from 'node:path';
import { esc } from './util';
import { readCanonicalPoints, googleMapsUrl } from '../../scripts/lib/canonical-points';

/** Canonical start/end of a sweep segment, shared by the segment list and the pinned profile tooltip. */
export function segmentEndpoint(f: any, side: 'from' | 'to', canonical: ReturnType<typeof readCanonicalPoints>): number[] {
  const p = f.properties, ref = side === 'from' ? p.fromPoint : p.toPoint;
  const point = ref ? canonical[ref] : null;
  if (ref && !point) throw new Error('Missing canonical endpoint ' + ref);
  return point ? point.coordinates : side === 'from' ? f.geometry.coordinates[0] : f.geometry.coordinates.at(-1);
}

/** Segment list shown in place of the elevation chart in Flow view. */
export function renderFlowSegments(): string {
  const root = path.join(import.meta.dir, '../..');
  const data = JSON.parse(fs.readFileSync(path.join(root, 'content', 'segments.geojson'), 'utf8'));
  const canonical = readCanonicalPoints(root);
  const tier = (f: any) => parseInt(f.properties.code);
  const segs = [...data.features].sort((a: any, b: any) => tier(b) - tier(a) || a.properties.code.localeCompare(b.properties.code));
  const pin = (f: any, side: 'from' | 'to') => {
    const p = f.properties, co = segmentEndpoint(f, side, canonical);
    const name = side === 'from' ? 'Start: ' + p.from : 'End: ' + p.to;
    return '<a class="endpoint-pin" data-endpoint="' + esc(p.code + ':' + side) + '" href="' + esc(googleMapsUrl(co)) + '" target="_blank" rel="noopener" data-tip="' + esc(name) + '" aria-label="' + esc(name) + ' (Google Maps)"><svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true" focusable="false"><path d="M8 15s5-5.1 5-9A5 5 0 0 0 3 6c0 3.9 5 9 5 9Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="8" cy="6" r="1.5" fill="currentColor"/></svg></a>';
  };
  const row = (f: any, i: number) => {
    const p = f.properties;
    return '<tr class="' + (i % 2 ? 'alt' : '') + '"><td class="c-id"><span class="pill" style="background:' + p.color + ';color:' + p.labelInk + '">' + esc(p.code) + '</span></td><td class="c-name"><div class="sn">' + esc(p.name) + '</div></td><td class="c-map"><span class="endpoint-pins">' + pin(f, 'from') + pin(f, 'to') + '</span></td><td class="c-mi">' + p.miles.toFixed(2) + '</td><td class="c-time">' + esc(p.sweep) + '</td></tr>';
  };
  const spacer = (extra = '') => '<tr class="tier-gap' + extra + '" aria-hidden="true"><td colspan="5"></td></tr>';
  const table = (items: any[]) => '<table><colgroup><col class="c-id"><col class="c-name"><col class="c-map"><col class="c-mi"><col class="c-time"></colgroup><thead><tr><th class="c-id">Code</th><th class="c-name">Segment</th><th class="c-map"><span class="sr-only" aria-label="Map links"></span></th><th class="c-mi">Mi</th><th class="c-time">Sweep</th></tr></thead><tbody>' + items.map((f, i) => (i > 0 && tier(items[i - 1]) !== tier(f) ? spacer() : '') + row(f, i)).join('') + '</tbody></table>';

  // Keep whole tiers together and choose the contiguous split with the smallest tallest column.
  const boundaries: number[] = [];
  for (let i = 1; i < segs.length; i++) if (tier(segs[i - 1]) !== tier(segs[i])) boundaries.push(i);
  const height = (items: any[]) => items.length + .5 * items.filter((f, i) => i > 0 && tier(items[i - 1]) !== tier(f)).length;
  let split = Math.ceil(segs.length / 2), best = Infinity;
  for (const b of boundaries) {
    const score = Math.max(height(segs.slice(0, b)), height(segs.slice(b)));
    if (score < best) { best = score; split = b; }
  }
  const tables = [table(segs.slice(0, split)), table(segs.slice(split))];
  // On narrow screens the tables stack; add the same gap between the two adjoining tiers.
  const mobileGap = '<tr class="tier-gap tier-gap-stacked" aria-hidden="true"><td colspan="5"></td></tr>';
  tables[1] = tables[1].replace('<tbody>', '<tbody>' + mobileGap);
  return '<div class="flow-segments" aria-label="Volunteer sweep segments">' + tables.join('') + '</div>';
}

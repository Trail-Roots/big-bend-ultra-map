import fs from 'node:fs';
import path from 'node:path';
import { esc } from './util';

/** Segment list shown in place of the elevation chart in Flow view. */
export function renderFlowSegments(): string {
  const data = JSON.parse(fs.readFileSync(path.join(import.meta.dir, '../..', 'content', 'segments.geojson'), 'utf8'));
  const segs = [...data.features].sort((a: any, b: any) => parseInt(b.properties.code) - parseInt(a.properties.code) || a.properties.code.localeCompare(b.properties.code));
  const row = (f: any, i: number) => {
    const p = f.properties;
    return '<tr class="' + (i % 2 ? 'alt' : '') + '"><td class="c-id"><span class="pill" style="background:' + p.color + ';color:' + p.labelInk + '">' + esc(p.code) + '</span></td><td class="c-name"><div class="sn">' + esc(p.name) + '</div></td><td class="c-mi">' + p.miles.toFixed(2) + '</td><td class="c-time">' + esc(p.sweep) + '</td></tr>';
  };
  const table = (items: any[]) => '<table><colgroup><col class="c-id"><col class="c-name"><col class="c-mi"><col class="c-time"></colgroup><thead><tr><th class="c-id">Code</th><th class="c-name">Segment</th><th class="c-mi">Mi</th><th class="c-time">Sweep</th></tr></thead><tbody>' + items.map(row).join('') + '</tbody></table>';
  const half = Math.ceil(segs.length / 2);
  return '<div class="flow-segments" aria-label="Volunteer sweep segments">' + table(segs.slice(0, half)) + table(segs.slice(half)) + '</div>';
}

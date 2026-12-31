// Shared ordering and segment-code swatches for the sweep table and the separate park-access roster.
import { esc } from './util';

export const compareSweepSegments = (a: any, b: any) =>
  parseInt(b.properties.code) - parseInt(a.properties.code) || a.properties.code.localeCompare(b.properties.code);

export const sweepCodePill = (p: any) =>
  `<span class="pill" style="background:${p.color};color:${p.labelInk}">${esc(p.code)}</span>`;

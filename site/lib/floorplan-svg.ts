import { northIcon } from './north';
import { icon } from './icons';
// Both floor plans show Erik's drawing (sources/floorplan.svg, copied byte-for-byte to dist/plans/floorplan.svg) as an
// <img> of the untouched file; the only difference between the plans is the zoom, set with an SVG view fragment.
// Nothing is drawn on top of the drawing. Display colours: parking is GREEN (Erik, Oct 19 2026). sources/floorplan.svg stays byte-identical;
// the build writes a recoloured copy (plans/floorplan-green.svg, greenParking below) and the plans show that copy.
export const PARK_GREEN = { fill: 'rgb(34,160,80)', stroke: 'rgb(21,128,61)' };
/** recolour ONLY the parking layer (zones + P badges) from blue to green; everything else (e.g. the blue lavatories) untouched */
export function greenParking(svg: string) {
  const a = svg.indexOf('<g id="layer-parking-zone"'), b = svg.indexOf('<g id="layer-dropoff-zone"');
  if (a < 0 || b < a) throw new Error('[floorplan] parking layer not found');
  const mid = svg.slice(a, b).replace(/rgb\(59,130,246\)/g, PARK_GREEN.fill).replace(/rgb\(29,78,216\)/g, PARK_GREEN.stroke);
  if (/59,130,246|29,78,216/.test(mid)) throw new Error('[floorplan] blue left in parking layer');
  let out = svg.slice(0, a) + mid + svg.slice(b), o = out.indexOf('>', out.indexOf('<svg')) + 1;
  // restricted-entry barricade drawn much thicker (Erik, Oct 23 2026): a stylesheet override in the display copy; the source drawing stays byte-identical
/** Display-copy edits (sources/floorplan.svg stays byte-identical):
 *  - drop-off zone label adds "No unattended vehicles"
 *  - "Saturday Packet Pick Up" label + leader move up/left so they are fully inside the finish-area view
 *  - no-parking signs on the parking shoulder, one parking space each side of where the race route crosses FM 170 */
function planEdits(svg: string) {
  const dropOld = '>drop-off zone only</text>';
  if (!svg.includes(dropOld)) throw new Error('[floorplan] drop-off label not found');
  svg = svg.replace(dropOld, '><tspan x="-69.766px" dy="-10px" font-size="13px">drop-off zone only</tspan><tspan x="-69.766px" dy="14px" font-size="12px">No unattended vehicles</tspan></text>');
  const leadOld = '<g transform="matrix(0.605289,-0.621022,0.782985,0.577188,-155.537591,1115.252563)">';
  if (!svg.includes(leadOld)) throw new Error('[floorplan] packet pickup leader not found');
  // leader in the parent frame (translate 650,1650): from the courtyard's lower-left edge to the moved label
  svg = svg.replace(leadOld, '<g data-packet-leader="1">');
  const li = svg.indexOf('<g data-packet-leader="1">');
  const lp = svg.indexOf('<path ', li);
  const lpe = svg.indexOf('/>', lp) + 2;
  svg = svg.slice(0, lp) + '<path d="M668,712L560,730" style="fill:none;fill-rule:nonzero;stroke:rgb(30,41,59);stroke-width:1.5px;"/>' + svg.slice(lpe);
  const txtOld = '<g transform="matrix(1,0,0,1,588,813)">';
  if (!svg.includes(txtOld)) throw new Error('[floorplan] packet pickup label not found');
  svg = svg.replace(txtOld, '<g transform="matrix(1,0,0,1,400,736)">');
  // no-parking signs: south parking shoulder of FM 170 beside the route crossing, one parking space (~16 units) each side of the route line
  const sign = (x: number, y: number) => '<g class="route-nopark" transform="translate(' + x + ' ' + y + ') scale(0.5)"><circle cx="0" cy="0" r="18" style="fill:white;stroke:rgb(220,38,38);stroke-width:3.6px;"/><g transform="matrix(1,0,0,1,0,6)"><text x="-6.003px" y="0px" style="font-family:Helvetica;font-weight:700;font-size:18px;fill:rgb(30,41,59);">P</text></g><path d="M-12.5,-12.5L12.5,12.5" style="fill:none;fill-rule:nonzero;stroke:rgb(220,38,38);stroke-width:3.6px;stroke-linecap:round;"/></g>';
  const close = svg.lastIndexOf('</svg>');
  svg = svg.slice(0, close) + '<g id="route-crossing-no-parking">' + sign(976, 1974) + sign(1058, 1961) + '</g>' + svg.slice(close);
  return svg;
}

  out = planEdits(out);
  return out.slice(0, o) + '<style>#Gate path{stroke-width:11px!important}#Gate path+path{stroke-width:7.5px!important;stroke-dasharray:8.5,8.5!important}#Gate path+path+path{stroke-dasharray:0,8.5,8.5,0!important}</style>' + out.slice(o);
}
type View = { x: number; y: number; w: number; h: number };
export const FINISH_VIEW: View = { x: 940, y: 1690, w: 970, h: 760 }; // lot, picnic area, S/F, building front, gate + drop-off at the Y
export const PARKING_VIEW: View = { x: 40, y: 560, w: 3800, h: 2240 }; // cropped to the parking: parking zones span x 109-3762, y 643-2663 (no unused space on the right)
// classic split-needle north arrow, an overlay layer fixed in a map corner (outside the zoom stage, so it never scales or pans)
const NORTH = (corner: 'tl' | 'tr') => northIcon(`fp-north fp-${corner}`); // SSOT site/lib/north.ts
const ZOOM = `<div class="fp-zoomctl"><button type="button" data-z="in" aria-label="Zoom in">${icon('plus')}</button><button type="button" data-z="out" aria-label="Zoom out">${icon('minus')}</button><button type="button" data-z="reset" aria-label="Reset zoom">${icon('reset')}</button></div>`;
const img = (v: View, alt: string, corner: 'tl' | 'tr', over = '', zoom = true) =>
  `<div class="fp-zoom${zoom ? '' : ' fp-static'}" style="--ar:${(v.w / v.h).toFixed(4)}" ><div class="fp-stage"><img class="floorplan-img" src="plans/floorplan-green.svg#svgView(viewBox(${v.x},${v.y},${v.w},${v.h}))" width="${v.w}" height="${v.h}" alt="${alt}" style="display:block;width:100%;height:auto;aspect-ratio:${v.w}/${v.h};background:#fff" draggable="false">${over}</div>${NORTH(corner)}${zoom ? ZOOM : ''}</div>`;
export const renderFinishPlan = () => img(FINISH_VIEW, 'Finish area floor plan', 'tl', '', false /* Visitor Center plan: static, no zoom / pan, no controls */) // north arrow top-left on every map (SSOT);
/** web view toggle (sections/20-timeline.ts): static fitted previews in the Race parking / Race finish views; the pan / zoom viewers live in the plan lightbox */
export const renderParkingViewer = (zoom = true) => img(PARKING_VIEW, 'Parking plan', 'tl', '', zoom);
export const renderFinishViewer = (zoom = true) => img(FINISH_VIEW, 'Finish area floor plan', 'tl', '', zoom);
export const renderParkingPlan = () => img(PARKING_VIEW, 'Parking plan', 'tl') // top-left is open ground (property line runs down the right);

// legend swatches drawn with the drawing's own fills/strokes (taken from sources/floorplan.svg)
const box = (fill: string, stroke: string, sw = 1.6, extra = '') => `<svg viewBox="0 0 30 20" width="30" height="20" aria-hidden="true"><rect x="2" y="2" width="26" height="16" rx="2" style="fill:${fill};stroke:${stroke};stroke-width:${sw}px"/>${extra}</svg>`;
const line = (inner: string) => `<svg viewBox="0 0 30 20" width="30" height="20" aria-hidden="true">${inner}</svg>`;
export const SW = {
  pavement: () => box('rgb(139,146,154)', 'rgb(71,82,94)', 1.8),
  trail: () => box('rgb(233,223,198)', 'rgb(194,178,147)', 1),
  sf: () => line(`<rect x="2" y="6" width="26" height="8" style="fill:rgb(15,23,42)"/>${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${3 + i * 3.6}" y="${i % 2 ? 6 : 10}" width="1.8" height="4" fill="#fff"/>`).join('')}`),
  island: () => box('rgb(228,218,196)', 'rgb(123,134,148)', 0.9),
  tree: () => line(`<circle cx="15" cy="10" r="6.8" style="fill:rgb(79,119,59);stroke:rgb(37,56,27);stroke-width:1.3px"/><circle cx="15" cy="10" r="3.1" style="fill:rgb(57,87,42)"/>`),
  picnic: () => box('rgba(105,90,70,.75)', 'rgb(74,55,40)'),
  shelter: () => box('rgb(158,27,27)', 'rgb(43,18,18)', 1),
  building: () => box('rgb(245,248,252)', 'rgb(62,74,89)', 1.4),
  band: () => box('rgb(145,61,34)', 'rgb(62,74,89)', 1.4),
  stalls: () => line(`<rect x="1" y="1" width="28" height="18" style="fill:rgb(139,146,154)"/>${[6, 13, 20].map((x) => `<path d="M${x},3V14" style="stroke:white;stroke-width:1.6px"/>`).join('')}<path d="M4,17H11M17,17H24" style="stroke:rgb(234,179,8);stroke-width:2.6px"/>`),
  restroom: () => box('rgb(219,234,254)', 'rgb(29,78,216)', 1.1),
  radio: () => line(`<rect x="2" y="5" width="26" height="10" rx="1.5" style="fill:rgb(248,250,252);stroke:rgb(30,41,59);stroke-width:1.5px"/><rect x="19" y="5" width="9" height="10" style="fill:rgb(148,163,184);stroke:rgb(30,41,59);stroke-width:1.2px"/><circle cx="8" cy="10" r="2" style="fill:rgb(239,68,68)"/>`),
  gate: () => line(`<path d="M3,10H27" style="stroke:rgb(30,41,59);stroke-width:4.4px;stroke-linecap:round"/><path d="M3,10H27" style="stroke:rgb(239,68,68);stroke-width:3px;stroke-dasharray:3.5,3.5"/><path d="M3,10H27" style="stroke:white;stroke-width:3px;stroke-dasharray:0,3.5,3.5,0"/>`),
  dropoff: () => box('rgba(228,211,42,.26)', 'rgba(228,211,42,.26)', 0),
  noParkZone: () => line(`<rect x="2" y="6" width="26" height="8" fill="#fff"/>${[0, 1, 2, 3].map((i) => `<rect x="${2 + i * 7}" y="6" width="3.5" height="8" style="fill:rgb(239,68,68)"/>`).join('')}`),
  noParkSign: () => line(`<circle cx="15" cy="10" r="7.5" style="fill:white;stroke:rgb(220,38,38);stroke-width:2px"/><path d="M10,5L20,15" style="stroke:rgb(220,38,38);stroke-width:2px"/><text x="15" y="13.5" font-size="9" font-weight="700" text-anchor="middle" style="fill:rgb(30,41,59)">P</text>`),
  parkZone: () => box('rgba(34,160,80,.26)', PARK_GREEN.stroke, 2),
  parkSign: () => line(`<rect x="7" y="2" width="16" height="16" rx="2" style="fill:${PARK_GREEN.stroke};stroke:white;stroke-width:1px"/><text x="15" y="14.5" font-size="11" font-weight="700" text-anchor="middle" fill="white">P</text>`),
  boundary: () => line(`<path d="M1,10H29" style="stroke:rgb(220,38,38);stroke-width:2.4px;stroke-dasharray:7,3,2,3"/>`),
  pillarFence: () => line(`<path d="M2,10H28" style="stroke:rgb(43,27,16);stroke-width:3px"/><path d="M2,10H28" style="stroke:rgb(184,155,122);stroke-width:1.2px;stroke-dasharray:4,3"/>${[4, 15, 26].map((x) => `<rect x="${x - 2.5}" y="7.5" width="5" height="5" style="fill:rgb(239,232,216);stroke:rgb(62,53,43);stroke-width:1.1px"/>`).join('')}`),
  wireFence: () => line(`<path d="M2,10H28" style="stroke:rgb(61,49,36);stroke-width:1.7px"/>${[5, 15, 25].map((x) => `<circle cx="${x}" cy="10" r="1.8" style="fill:rgb(74,63,49);stroke:rgb(244,239,225);stroke-width:.6px"/>`).join('')}`),
  terrain: () => box('rgb(214,201,174)', 'rgb(189,169,136)', 1),
};

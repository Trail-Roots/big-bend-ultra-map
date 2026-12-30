// Packet pickup walking route, drawn only in the display copy and derived from the building geometry.
type P = [number, number];
const f = (n: number) => String(+n.toFixed(2));
const get = (s: string, re: RegExp, what: string): RegExpMatchArray => {
  const m = s.match(re);
  if (!m) throw new Error('[floorplan] packet pickup ' + what + ' not found');
  return m;
};
const nums = (s: string) => (s.match(/[-+]?(?:\d*\.\d+|\d+)/g) || []).map(Number);

export function addPacketPickupRoute(svg: string): string {
  const building = get(svg, /<g id="main-building-assembly" transform="(matrix\(([^)]+)\))">([\s\S]*?)<g id="east-fenced-garden">/, 'building');
  const transform = building[1], m = nums(building[2]), body = building[3];
  const entrance = get(body, /<path d="(M[-\d.]+,-[\d.]+L[-\d.]+,[-\d.]+C[^"L]*L[^;"]*)"/, 'front entrance');
  // The front approach has two straight sides joined by a curve around the entrance.
  const curves = [...entrance[1].matchAll(/C([^CL]+)/g)].map(c => nums(c[1]));
  const right = curves[curves.length - 1][4];
  const left = nums(entrance[1])[2], top = curves[0][3];
  const entryX = (left + right) / 2;
  const outer = get(body, /<rect x="[\d.-]+" y="(-[\d.]+)" width="210" height="187"/, 'building outline');
  const oy = +outer[1];
  const courtyard = get(body, /<rect x="(-[\d.]+)" y="(-[\d.]+)" width="106" height="92"/, 'courtyard');
  const cy = +courtyard[2], ch = 92;
  const pathway = nums(get(body, /<g id="courtyard-contoured-pathways">\s*<path d="([^"]+)"/, 'courtyard pathway')[1].split('Z')[0]);
  // Front opening starts with M x,-46 L x,-46; find the rear opening where the same path reaches the rear edge.
  const frontY = cy, rearY = cy + ch;
  const frontX = (pathway[0] + pathway[2]) / 2;
  let rear: number[] = [];
  for (let i = 0; i + 1 < pathway.length; i += 2) if (Math.abs(pathway[i + 1] - rearY) < .01) rear.push(pathway[i]);
  if (rear.length < 2) throw new Error('[floorplan] rear courtyard opening not found');
  const rearX = (Math.min(...rear) + Math.max(...rear)) / 2;
  const center = get(body, /<g id="courtyard-contoured-pathways">[\s\S]*?<circle cx="([^"]+)" cy="([^"]+)"/, 'courtyard center');
  const cx = +center[1], cc = +center[2];

  const leader = nums(get(svg, /<g data-packet-leader="1">\s*<path d="([^"]+)"/, 'leader')[1]);
  const det = m[0] * m[3] - m[1] * m[2];
  const dx = leader[0] - m[4], dy = leader[1] - m[5];
  const target: P = [(m[3] * dx - m[2] * dy) / det, (-m[1] * dx + m[0] * dy) / det];
  // Continue across the rear band, stopping just short of the leader so the two lines remain distinct.
  const end: P = [target[0] + 16, target[1] + 4];
  const local = (p: P) => f(p[0]) + ',' + f(p[1]);
  const start: P = [entryX, top + 7];
  const pts = [
    'M' + local(start),
    'L' + local([entryX, oy]),
    'C' + local([entryX, oy + 25]) + ' ' + local([frontX, frontY - 22]) + ' ' + local([frontX, frontY]),
    'C' + local([frontX - 6, cc - 22]) + ' ' + local([cx + 11.5, cc - 14]) + ' ' + local([cx + 11.5, cc]),
    'C' + local([cx + 11.5, cc + 17]) + ' ' + local([rearX - 10, rearY - 18]) + ' ' + local([rearX, rearY]),
    'C' + local([rearX + 1, rearY + 15]) + ' ' + local([rearX - 5, end[1]]) + ' ' + local([rearX - 18, end[1]]),
    'L' + local(end),
  ].join(' ');
  const arrow = 'M' + local([end[0] + 7, end[1] - 4.5]) + 'L' + local(end) + 'L' + local([end[0] + 7, end[1] + 4.5]);
  const color = 'rgb(51,65,85)';
  const route = '<g id="packet-pickup-walk" transform="matrix(1,0,0,1,650,1650)"><g transform="' + transform + '">' +
    '<path d="' + pts + '" style="fill:none;stroke:#fff;stroke-width:3.6;stroke-opacity:.65;stroke-linecap:round;stroke-linejoin:round;"/>' +
    '<circle cx="' + f(start[0]) + '" cy="' + f(start[1]) + '" r="2.5" style="fill:' + color + ';"/>' +
    '<path class="packet-walk-line" d="' + pts + '" style="fill:none;stroke:' + color + ';stroke-width:1.8;stroke-dasharray:4.5,3.5;stroke-linecap:round;stroke-linejoin:round;"/>' +
    '<path d="' + arrow + '" style="fill:none;stroke:' + color + ';stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;"/>' +
    '</g></g>';

  if (!svg.includes('>Saturday Packet Pick Up</text>')) throw new Error('[floorplan] packet pickup label not found');
  svg = svg.replace('>Saturday Packet Pick Up</text>', '>Saturday Packet Pick Up<tspan x="0" dy="18" style="font-family:Helvetica;font-weight:400;font-size:13px;fill:rgb(51,65,85);">enter front, walk through courtyard</tspan></text>');
  const close = svg.lastIndexOf('</svg>');
  return svg.slice(0, close) + route + svg.slice(close);
}

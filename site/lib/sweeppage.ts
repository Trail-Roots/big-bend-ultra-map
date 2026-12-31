// Volunteer Sweep Segments page (approved Dec 30, 2026): PDF-only page printed right before the regional map.

import fs from 'node:fs';
import path from 'node:path';
import { applyCanonicalPoints, googleMapsUrl } from '../../scripts/lib/canonical-points';
import { STATION_TPL, POI_TPL, poiNotes } from './labels';
import { viewProjection, esc, f1, dash, station, poiDot, chaikin, simplifyPts, tireTrack, doubleTrack, STYLE } from './util';

const ROOT = path.resolve(import.meta.dir, '../..');
const C = path.join(ROOT, 'content');

const J = (p: string) => JSON.parse(fs.readFileSync(path.join(C, p), 'utf8'));

export function renderSweepPage(): { css: string; body: string } {
const layout = J('layout.json');
const colors = J('colors.json');
const stations = J('stations.json');
const park = J('park.geojson');
const net = J('network.geojson');
const pois = J('pois.geojson');
const VARIANT = 'B';
const segsFC = JSON.parse(fs.readFileSync(path.join(C, 'segments.geojson'), 'utf8'));
const PATTERNS: Record<string, any[]> = Object.fromEntries(segsFC.features.map((f: any) => [f.properties.code, f.properties.runs]));
// Every station and segment-related POI uses the shared canonical point.
const canonical=applyCanonicalPoints(ROOT,stations,pois);
for(const p of Object.values(canonical))if(p.kind==='station')stations.stations[p.key].link_lonlat=[...p.coordinates];
const segs = [...segsFC.features].sort((a:any,b:any)=>parseInt(b.properties.code)-parseInt(a.properties.code) || a.properties.code.localeCompare(b.properties.code));

// Use 100K hillshade (covers [-103.908, 29.252] to [-103.714, 29.537]) with a tight custom view around the entire course!
const h100 = layout.hillshade['100K'];
// Project lon/lat to EPSG:3857
const to3857 = (lon: number, lat: number): [number, number] => [
  lon * 20037508.34 / 180,
  Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 20037508.34 / Math.PI
];
// Course bbox with balanced padding (portrait aspect ~0.68 matching left half of 11x8.5 landscape page)
const swLon = -103.888, swLat = 29.258;
const neLon = -103.738, neLat = 29.532;
const [x0, y0] = to3857(swLon, swLat);
const [x1, y1] = to3857(neLon, neLat);

// Map SVG dimensions in pt (left side of 11" x 8.5" page with 0.28" margins: 792 x 612 pt total -> printable 752 x 572 pt)
// Left map box: 372 x 552 pt (aspect 0.674) -> match view aspect to 372/552!
const MAP_W = 342, MAP_H = 570;
const dx = x1 - x0, dy = y1 - y0;
const targetAspect = MAP_W / MAP_H;
let vx0 = x0, vx1 = x1, vy0 = y0, vy1 = y1;
if (dx / dy < targetAspect) {
  const wantDx = dy * targetAspect;
  const pad = (wantDx - dx) / 2;
  vx0 -= pad; vx1 += pad;
} else {
  const wantDy = dx / targetAspect;
  const pad = (wantDy - dy) / 2;
  vy0 -= pad; vy1 += pad;
}
const view = { x: [vx0, vx1], y: [vy0, vy1] };
const V = viewProjection(view, MAP_W, MAP_H);

// Embed hillshade & logo as data URIs so HTML is 100% self-contained

const hillImg = '';

// Park fill & boundary
let parkSvg = '';
for (const f of park.features) {
  if (f.properties.kind === 'park') parkSvg += `<path d="${V.path(f)}" fill="${colors.park}" fill-opacity=".06" fill-rule="evenodd"/>`;
}
for (const f of park.features) {
  if (f.properties.kind === 'boundary') parkSvg += `<path d="${V.path(f)}" fill="none" stroke="${colors.boundary}" stroke-opacity=".65" stroke-width="1.1" stroke-dasharray="1.2 3.2" stroke-linecap="round"/>`;
}

// Off-course roads (FM 170, Main Park Rd, Contrabando access road)
let roadsSvg = '';
for (const f of net.features) {
  if (f.properties.on_course || f.properties.bg) continue;
  const d = V.path(f);
  if (!d) continue;
  if (f.properties.cls === 'paved') {
    roadsSvg += `<path d="${d}" class="ln" stroke="#fff" stroke-width="4.2"/><path d="${d}" class="ln" stroke="#444" stroke-width="2.8"/><path d="${d}" class="ln" stroke="#fff" stroke-width="0.7" stroke-dasharray="4 3.5" stroke-linecap="butt"/>`;
  } else if (f.properties.cls === 'unpaved' || f.properties.cls === '4x4') {
    roadsSvg += `<path d="${d}" class="ln" stroke="#9e988e" stroke-width="0.9" stroke-dasharray="2.5 2" opacity="0.65"/>`;
  }
}

// Draw segments. Version A: solid color. Version B: PDF path-type patterns in the segment color.
let segLineSvg = '';
const segScreenPts: { id: string; color: string; pts: [number, number][] }[] = [];
const SC = 0.62; // proposal map is smaller than the PDF sheet
function screenLine(coords: number[][]): [number, number][] {
  const pts = coords.map(c => V.p(c) as [number, number]);
  return chaikin(simplifyPts(pts, 0.7), 1) as [number, number][];
}
function pathOf(pts: [number, number][]) { return 'M' + pts.map(q => f1(q[0]) + ',' + f1(q[1])).join('L'); }
for (const f of segs) {
  const pts = (f.geometry.coordinates as number[][]).map(c => V.p(c) as [number, number]);
  const sm = screenLine(f.geometry.coordinates);
  const d = pathOf(sm);
  if (VARIANT !== 'B') {
    segLineSvg += '<path d="' + d + '" class="ln" stroke="' + f.properties.color + '" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>';
  } else {
    const runs = PATTERNS[f.properties.code] as { cls: string; coordinates: number[][] }[];
    for (const run of runs) {
      const rp = screenLine(run.coordinates);
      if (rp.length < 2) continue;
      const rd = pathOf(rp);
      const col = f.properties.color;
      if (run.cls === '4x4') segLineSvg += tireTrack([rp], col, 8.5 * SC, 4.6 * SC);
      else if (run.cls === 'unpaved') segLineSvg += doubleTrack([rp], col, 6 * SC, 1.4 * SC, [7.3, 0.7]);
      else if (run.cls === 'foot') {
        const st = STYLE.on.foot;
        segLineSvg += '<path d="' + rd + '" class="ln" stroke="' + col + '" stroke-width="' + (st.lw * SC).toFixed(2) + '" stroke-dasharray="' + dash(st.pat, st.lw * SC) + '" stroke-linecap="butt"/>';
      } else {
        const st = STYLE.on.foot_bike;
        segLineSvg += '<path d="' + rd + '" class="ln" stroke="' + col + '" stroke-width="' + (st.lw * SC).toFixed(2) + '" stroke-dasharray="' + dash(st.pat, st.lw * SC) + '" stroke-linecap="butt"/>';
      }
    }
  }
  segScreenPts.push({ id: f.properties.code, color: f.properties.color, pts });
}

// Shared Google Maps coordinates for map markers and table endpoints.
const stationForEndpoint: Record<string,string> = {
 'Start/Finish':'S/F', 'Waterhole Aid':'1', 'Contrabando Aid':'2', 'Whit Roy Aid':'3',
 'Righthand Shutup Aid':'4', 'Paso al Solitario Aid':'5'
};
const stationCoord=(sk:string):number[]=>stations.stations[sk].link_lonlat ?? stations.stations[sk].lonlat;
const meters=(a:number[],b:number[])=>Math.hypot((a[0]-b[0])*111320*Math.cos(29.35*Math.PI/180),(a[1]-b[1])*110540);
type LocationLink={name:string;coordinates:number[];kind:'station'|'poi'|'junction';canonical?:string};
const locations:LocationLink[]=[];
for(const sk of stations.order)locations.push({name:stations.stations[sk].name,coordinates:stationCoord(sk),kind:'station'});
for(const p of Object.values(canonical))if(p.kind==='poi')locations.push({name:p.name,coordinates:[...p.coordinates],kind:'poi',canonical:p.id});
const endpointLinks=new Map<string,LocationLink>();
for(const f of segs){
 const p=f.properties,c=f.geometry.coordinates as number[][];
 for(const [side,name,co] of [['from',p.from,c[0]],['to',p.to,c[c.length-1]]] as [string,string,number[]][]){
  let loc:LocationLink|undefined;
  if(stationForEndpoint[name]){
   const sk=stationForEndpoint[name];
   loc=locations.find(l=>l.kind==='station'&&l.name===stations.stations[sk].name);
  }else{
   const ref=side==='from'?p.fromPoint:p.toPoint;
   if(ref)loc=locations.find(l=>l.canonical===ref);
   else loc=locations.find(l=>l.kind==='junction'&&(l.name===name&&meters(l.coordinates,co)<70||meters(l.coordinates,co)<1));
  }
  if(!loc){loc={name,coordinates:co,kind:'junction'};locations.push(loc);}
  endpointLinks.set(p.code+':'+side,loc);
 }
}
const mapsUrl=googleMapsUrl;
const mapLink=(co:number[],name:string,inner:string)=>'<a href="'+mapsUrl(co).replaceAll('&','&amp;')+'" aria-label="'+esc(name)+' on Google Maps" data-location="'+esc(name)+'"><title>'+esc(name)+'</title>'+inner+'</a>';
const taps: {x:number;y:number;size:number;key:string}[]=[];
let currentTap: {coordinates:number[];}= {coordinates:[]};
const tapSizes:number[]=[];
const tap=(x:number,y:number,size:number)=>{tapSizes.push(size);return '<rect data-tap="'+(tapSizes.length-1)+'" data-size="'+size+'" x="'+f1(x-size/2)+'" y="'+f1(y-size/2)+'" width="'+size+'" height="'+size+'" fill="#ffffff" fill-opacity="0" pointer-events="all"/>';};
let mapTapSvg='';

// Small, dark dots mark segment breaks. Aid stations already mark their own breaks.
for(const loc of locations){
 const [x,y]=V.p(loc.coordinates) as [number,number];
 if(loc.kind!=='station')mapTapSvg+=mapLink(loc.coordinates,loc.name,tap(x,y,14));
}
let jctSvg='', stationBreakSvg='', nearbyBreakSvg='';
for(const loc of locations){
 if(loc.kind==='station')continue;
 const [x,y]=V.p(loc.coordinates) as [number,number];
 const onStation=(stations.order as string[]).some(sk=>{
  const s=stations.stations[sk],[sx,sy]=V.p(s.lonlat);
  const radius=(sk==='S/F'?7.8:7)+(s.spectator?2.2:0);
  return Math.hypot(sx-x,sy-y)<=radius;
 });
 if(onStation)continue;
 if(loc.kind==='junction'&&locations.some(p=>p.kind==='poi'&&meters(p.coordinates,loc.coordinates)<1))continue;
 if(loc.kind==='poi'){
  jctSvg+='<circle class="segment-break place-marker poi-marker" data-map-link="'+esc(mapsUrl(loc.coordinates))+'" cx="'+f1(x)+'" cy="'+f1(y)+'" r="2.6" fill="#ffffff" stroke="#222222" stroke-width="1.1"/>';
 }else{
  const nearStation=locations.some(s=>s.kind==='station'&&Math.hypot((V.p(s.coordinates)[0]-x),(V.p(s.coordinates)[1]-y))<11);
  if(nearStation){
   // Keep a nearby break visible where an aid-station symbol covers part of it.
   nearbyBreakSvg+='<circle class="segment-break break-dot" data-map-link="'+esc(mapsUrl(loc.coordinates))+'" cx="'+f1(x)+'" cy="'+f1(y)+'" r="1.65" fill="#333333" stroke="#ffffff" stroke-width="1"/>';
  }else{
   jctSvg+='<circle class="segment-break break-dot" data-map-link="'+esc(mapsUrl(loc.coordinates))+'" cx="'+f1(x)+'" cy="'+f1(y)+'" r="1.65" fill="#333333"/>';
  }
 }
}

// Labels use the main map's templates and data, scaled to this smaller map.
const MAIN_CONTENT=C + path.sep;
const mainPois=JSON.parse(fs.readFileSync(MAIN_CONTENT+'poi_labels.geojson','utf8')).features;
const mainStations=JSON.parse(fs.readFileSync(MAIN_CONTENT+'station_labels.geojson','utf8')).features;
// Displayed map is slightly reduced; keep printed labels readable while preserving the main-map hierarchy.
const LS=0.33;
type LabelLine={text:string;size:number;serif:boolean;italic:boolean;weight:number;color:string;halo:number};
function labelBlock(lines:LabelLine[],x:number,y:number,radius:number,kind:string){
 const gap=kind==='poi'?1.8:1.1;
 const total=lines.reduce((s,l)=>s+l.size,0)+gap*(lines.length-1);
 let cy=-total/2;
 const texts=lines.map(l=>{
   const yy=cy+l.size/2;cy+=l.size+gap;
   return '<text x="0" y="'+f1(yy)+'" text-anchor="middle" dominant-baseline="central" font-family="'+(l.serif?'DejaVu Serif':'DejaVu Sans')+'" font-size="'+f1(l.size)+'" font-style="'+(l.italic?'italic':'normal')+'" font-weight="'+l.weight+'" fill="'+l.color+'" stroke="#ffffff" stroke-width="'+f1(l.halo)+'" stroke-linejoin="round" paint-order="stroke">'+esc(l.text)+'</text>';
 }).join('');
 return '<g class="place-label" data-kind="'+kind+'" data-x="'+f1(x)+'" data-y="'+f1(y)+'" data-radius="'+radius+'">'+
 '<line class="place-leader-halo" stroke="#ffffff" stroke-width="1.8" opacity="0.8" stroke-linecap="round"/>'+
 '<line class="place-leader" stroke="#666666" stroke-width="0.65" opacity="0.85" stroke-linecap="round"/>'+
 '<g class="place-text">'+texts+'</g></g>';
}
const rinconPoi = pois.features.find((f: any) => f.properties.kind === 'rincon');
let poiSvg = '';
if(rinconPoi){
 const [rx,ry]=V.p(rinconPoi.geometry.coordinates);
 mapTapSvg+=mapLink(rinconPoi.geometry.coordinates,'Rincon restroom',tap(rx,ry,14));
}
const proposalPois:{id:string;name:string;coordinates:number[]}[]=[
 ...(rinconPoi?[{id:'rincon',name:'Rincon',coordinates:rinconPoi.geometry.coordinates}]:[]),
 ...(segsFC.properties.pois as {name:string;coordinates:number[]}[]).map(p=>({...p,id:p.name==='Burnt Camp Trailhead'?'burnt-camp':'pila-montoya-3'}))
];
for(const poi of proposalPois){
 const [x,y]=V.p(poi.coordinates);
 const labelFeature=mainPois.find((f:any)=>f.properties.poi===poi.id); const data=labelFeature?.properties;
 if(!data)throw new Error('Missing POI label data: '+poi.id);
 const T=POI_TPL;
 const lines:LabelLine[]=[
  {text:data.title,size:T.title.size*LS,serif:true,italic:true,weight:600,color:T.title.color,halo:1.8},
  ...(poiNotes(labelFeature,pois)).map((n:any)=>({text:n.text,size:T.note.size*LS,serif:true,italic:true,weight:400,color:T.note.color,halo:1.6}))
 ];
 const rinconOnStation=(stations.order as string[]).some(sk=>{const s=stations.stations[sk],[sx,sy]=V.p(s.lonlat);return Math.hypot(sx-x,sy-y)<=(sk==='S/F'?7.8:7)+(s.spectator?2.2:0);});
 if(poi.id==='rincon'&&!rinconOnStation)jctSvg+='<circle class="place-marker poi-marker" cx="'+f1(x)+'" cy="'+f1(y)+'" r="2.6" fill="#ffffff" stroke="#222222" stroke-width="1.1"/>';
 const label=labelBlock(lines,x,y,3.15,'poi');
 poiSvg+=poi.id==='rincon'?label:mapLink(poi.coordinates,poi.name,label);
}

// Aid stations (scaled cleanly to MAP_W x MAP_H)
let stSvg = '';
for (const sk of stations.order) {
  const st = stations.stations[sk];
  const [sx, sy] = V.p(st.lonlat);
  mapTapSvg += mapLink(stationCoord(sk), st.name, tap(sx, sy, 18));
  const r = sk === 'S/F' ? 7.8 : 7.0;
  const fs = sk === 'S/F' ? 6.4 : 7.6;
  const fill = sk === 'S/F' ? '#222222' : '#111111';
  if (st.spectator) {
    stSvg += '<circle cx="'+f1(sx)+'" cy="'+f1(sy)+'" r="'+f1(r+2.2)+'" fill="none" stroke="#111" stroke-width="1.0" stroke-dasharray="2.2 1.4"/>';
  }
  stSvg += '<circle class="place-marker" cx="'+f1(sx)+'" cy="'+f1(sy)+'" r="'+f1(r)+'" fill="'+fill+'" stroke="#ffffff" stroke-width="1.5"/>';
  stSvg += '<text x="'+f1(sx)+'" y="'+f1(sy + 0.4)+'" text-anchor="middle" dominant-baseline="central" font-size="'+fs+'" font-weight="700" fill="#ffffff">'+esc(sk)+'</text>';
  const q=mainStations.find((f:any)=>f.properties.station===sk)?.properties??{};
  const names=String(q.name??st.name).split('\n');
  const loc:string|undefined=q.location??(st.long&&st.long!==st.name?st.long:undefined);
  const T=STATION_TPL;
  const lines:LabelLine[]=[
   ...names.map(text=>({text,size:T.name.size*LS,serif:true,italic:false,weight:700,color:T.name.color,halo:2.4})),
   ...[...(loc?[loc]:[]),...(st.hours?[st.hours]:[])].map(text=>({text:String(text),size:T.info.size*LS,serif:false,italic:false,weight:400,color:T.info.color,halo:1.8}))
  ];
  stSvg+=mapLink(stationCoord(sk),st.name,labelBlock(lines,sx,sy,r+(st.spectator?2.2:0),'station'));
}

// Segment badges (S1..S16): manually tuned offsets [frac along line, dx, dy, leader?] for crystal-clear zero-overlap readability!
const BADGE_POS: Record<string, { t: number; dx: number; dy: number; leader?: boolean }> = {
  '1A': { t: 0.48, dx: 18,  dy: -6,  leader: true },
  '3A': { t: 0.619828, dx: 23,  dy: -3,  leader: true },
  '2B': { t: 0.50, dx: -28, dy: -5,  leader: true },
  '4A': { t: 0.320194, dx: 23,  dy: -4,  leader: true },
  '4B': { t: 0.50, dx: 0,   dy: -23, leader: true },
  '4C': { t: 0.50, dx: -25, dy: 0,   leader: true },
  '5A': { t: 0.52, dx: 10,  dy: 14,  leader: true },
  '5B': { t: 0.45, dx: 27,  dy: 8,   leader: true },
  '6A': { t: 0.52, dx: 19,  dy: -5,  leader: true },
  '6B': { t: 0.756185, dx: 25, dy: 0,   leader: true },
  '6D': { t: 0.50, dx: -20, dy: 0,   leader: true },
  '6C': { t: 0.429012, dx: 25, dy: 0,   leader: true },
  '4D': { t: 0.66, dx: -21, dy: 4,   leader: true },
  '2A': { t: 0.62, dx: -22, dy: -3,  leader: true },
  '2C': { t: 0.42, dx: 6,   dy: 23,  leader: true },
};

function pointAtFrac(pts: [number, number][], frac: number): [number, number] {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const target = cum[cum.length - 1] * frac;
  for (let i = 1; i < cum.length; i++) {
    if (cum[i] >= target) {
      const r = (target - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * r, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * r];
    }
  }
  return pts[Math.floor(pts.length / 2)];
}

let badgeSvg = '';
let badgeLeaderSvg = '';
const placedBoxes: { id: string; x0: number; y0: number; x1: number; y1: number }[] = [];
for (const s of segScreenPts) {
  const cfg = BADGE_POS[s.id];
  const [ax, ay] = pointAtFrac(s.pts, cfg.t);
  const bx = ax + cfg.dx, by = ay + cfg.dy;
  const bw = 20, bh = 12.5;
  if (cfg.leader) {
    const len=Math.hypot(ax-bx,ay-by)||1;
    const ux=(ax-bx)/len,uy=(ay-by)/len;
    // Start at the edge of the code badge and stop at the edge of the dot on its segment.
    const edge=Math.min(Math.abs(ux)>1e-6?(bw/2)/Math.abs(ux):Infinity,Math.abs(uy)>1e-6?(bh/2)/Math.abs(uy):Infinity)+.8;
    const x0=bx+ux*edge,y0=by+uy*edge;
    if(len>edge){
      badgeLeaderSvg += `<line class="segment-leader" data-segment="${s.id}" x1="${f1(ax)}" y1="${f1(ay)}" x2="${f1(x0)}" y2="${f1(y0)}" stroke="#666666" stroke-width="0.65" stroke-linecap="round"/>`;
    }
  }
  badgeSvg += `<rect x="${f1(bx - bw / 2)}" y="${f1(by - bh / 2)}" width="${bw}" height="${bh}" rx="6.25" fill="${s.color}" stroke="#ffffff" stroke-width="1.3"/>`;
  badgeSvg += `<text x="${f1(bx)}" y="${f1(by + 0.4)}" text-anchor="middle" dominant-baseline="central" font-size="7.3" font-weight="700" fill="${(segs.find((f:any)=>f.properties.code===s.id)?.properties.labelInk) || '#ffffff'}">${s.id}</text>`;
  placedBoxes.push({ id: s.id, x0: bx - bw / 2, y0: by - bh / 2, x1: bx + bw / 2, y1: by + bh / 2 });
}

// Programmatic overlap check on badges
let badgeOverlaps = 0;
for (let i = 0; i < placedBoxes.length; i++) {
  for (let j = i + 1; j < placedBoxes.length; j++) {
    const a = placedBoxes[i], b = placedBoxes[j];
    if (a.x0 < b.x1 + 1 && a.x1 + 1 > b.x0 && a.y0 < b.y1 + 1 && a.y1 + 1 > b.y0) {
      console.log(`BADGE OVERLAP: ${a.id} <-> ${b.id}`);
      badgeOverlaps++;
    }
  }
}
console.log('Badge overlap check:', badgeOverlaps === 0 ? 'PASS (0 overlaps)' : badgeOverlaps + ' overlaps');


// Check every code badge against all course segments and visible off-course roads.
{
  type L = { name: string; pts: number[][] };
  const lines: L[] = segScreenPts.map(s => ({ name: s.id, pts: s.pts }));
  for (const f of net.features) {
    if (f.properties.on_course || f.properties.bg) continue;
    if (!['paved', 'unpaved', '4x4'].includes(f.properties.cls)) continue;
    for (const l of V.lines(f)) {
      // V.lines may return a line or a collection; normalize below.
      lines.push({ name: 'road ' + (f.properties.name || f.properties.cls), pts: l as any });
    }
  }
  function flatten(a: any): number[][] {
    if (!Array.isArray(a) || !a.length) return [];
    if (typeof a[0] === 'number') return [];
    if (typeof a[0][0] === 'number') return a;
    return a.flatMap(flatten);
  }
  const rectDist = (p: number[], b: {x0:number;y0:number;x1:number;y1:number}) =>
    Math.hypot(Math.max(b.x0-p[0],0,p[0]-b.x1), Math.max(b.y0-p[1],0,p[1]-b.y1));
  const clearance = (b: {x0:number;y0:number;x1:number;y1:number}) => {
    let best = Infinity, who = '';
    for (const l of lines) {
      const pts = flatten(l.pts);
      for (let i=1;i<pts.length;i++) {
        const a=pts[i-1], c=pts[i];
        if(Math.max(a[0],c[0])<b.x0-40 || Math.min(a[0],c[0])>b.x1+40 ||
           Math.max(a[1],c[1])<b.y0-40 || Math.min(a[1],c[1])>b.y1+40) continue;
        const n=Math.max(1,Math.ceil(Math.hypot(c[0]-a[0],c[1]-a[1])/0.8));
        for(let k=0;k<=n;k++){
          const d=rectDist([a[0]+(c[0]-a[0])*k/n,a[1]+(c[1]-a[1])*k/n],b);
          if(d<best){best=d;who=l.name;}
        }
      }
    }
    return {best,who};
  };
  for(const b of placedBoxes){
    const c=clearance(b);
    console.log('Badge path clearance',b.id,c.best.toFixed(1)+'pt',c.who,c.best<5?'TOO CLOSE':'OK');
  }
}

// Scale bar (5 miles) & North arrow in top-left / bottom-left of map
const [sb0] = V.p([swLon + 0.01, swLat + 0.01]);
const [sb1] = V.p([swLon + 0.01 + (5 / (69.172 * Math.cos(29.35 * Math.PI / 180))), swLat + 0.01]);
const scale5Px = Math.abs(sb1 - sb0);
const scaleSvg = `
  <g transform="translate(22, 24)">
    <circle cx="0" cy="0" r="11" fill="#ffffff" fill-opacity="0.86" stroke="#d4d4d4" stroke-width="0.7"/>
    <polygon points="0,-7.5 3.2,4.5 0,2 -3.2,4.5" fill="#222"/>
    <text x="0" y="-8.5" text-anchor="middle" font-size="5.5" font-weight="700" fill="#222" dy="18">N</text>
  </g>
`;

// FM 170 label at bottom
const [fmx, fmy] = V.p([-103.815, 29.277]);
const fmLbl = `<text x="${f1(fmx)}" y="${f1(fmy + 10)}" font-size="6.8" font-weight="700" fill="#444" stroke="#fff" stroke-width="2.2" paint-order="stroke" transform="rotate(-12 ${f1(fmx)} ${f1(fmy + 10)})">FM 170</text>`;

const mapSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${MAP_W} ${MAP_H}" width="${MAP_W}" height="${MAP_H}">
  <defs><clipPath id="mc"><rect x="0" y="0" width="${MAP_W}" height="${MAP_H}" rx="4"/></clipPath></defs>
  <g clip-path="url(#mc)">
    <rect x="0" y="0" width="${MAP_W}" height="${MAP_H}" fill="#ffffff"/>
    ${hillImg}
    ${parkSvg}
    ${roadsSvg}
    ${segLineSvg}
    ${poiSvg}
    ${fmLbl}
    ${stationBreakSvg}
    ${badgeLeaderSvg}
    ${stSvg}
    ${jctSvg}
    ${nearbyBreakSvg}
    ${badgeSvg}
    ${scaleSvg}
    ${mapTapSvg}
  </g>
  <rect x="0.5" y="0.5" width="${MAP_W - 1}" height="${MAP_H - 1}" rx="4" fill="none" stroke="#c8c8c8" stroke-width="1"/>
</svg>
<svg class="external-scale" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${MAP_W} 14" width="${MAP_W}" height="14" role="img" aria-label="Scale: 5 miles">
  <g transform="translate(0.5, 10)">
    <line x1="0" y1="0" x2="${f1(scale5Px)}" y2="0" stroke="#444" stroke-width="1"/>
    <line x1="0" y1="-2" x2="0" y2="2" stroke="#444" stroke-width="0.9"/>
    <line x1="${f1(scale5Px/2)}" y1="-1.5" x2="${f1(scale5Px/2)}" y2="1.5" stroke="#444" stroke-width="0.8"/>
    <line x1="${f1(scale5Px)}" y1="-2" x2="${f1(scale5Px)}" y2="2" stroke="#444" stroke-width="0.9"/>
    <text x="${f1(scale5Px + 5)}" y="2" font-size="6.4" fill="#555">5 miles</text>
  </g>
</svg>`;

const tableLink=(f:any,side:'from'|'to')=>{
 const loc=endpointLinks.get(f.properties.code+':'+side);
 if(!loc)throw new Error('Missing endpoint '+f.properties.code+' '+side);
 return '<a class="maplink" href="'+mapsUrl(loc.coordinates).replaceAll('&','&amp;')+'" data-endpoint="'+f.properties.code+':'+side+'">'+esc(f.properties[side])+'</a>';
};
const PATH_LABELS: Record<string, string> = {
  foot_bike: 'Foot + bike',
  foot: 'Foot only',
  unpaved: 'Unpaved road',
  '4x4': '4x4'
};
function pathLabel(p: any): string {
  const miles = new Map<string, number>();
  for (const run of p.runs as {cls: string; miles: number}[]) {
    if (!Object.hasOwn(PATH_LABELS, run.cls)) throw new Error('Unknown path type: ' + run.cls);
    miles.set(run.cls, (miles.get(run.cls) ?? 0) + run.miles);
  }
  // Show only the path type covering the most mileage.
  const ordered = [...miles.entries()].sort((a, b) => b[1] - a[1]);
  if (!ordered.length) throw new Error('No path types for segment ' + p.code);
  return PATH_LABELS[ordered[0][0]];
}

// Build legend table rows
const rowsHtml = segs.map((f: any, idx: number) => {
  const p = f.properties;
  
  
  return `<tr class="${idx % 2 === 1 ? 'alt' : ''}">
    <td class="c-id"><span class="pill" style="background:${p.color};color:${p.labelInk}">${esc(p.code)}</span></td>
    <td class="c-name">
      <div class="sn">${esc(p.name)}</div>
      <div class="ep">${tableLink(f, 'from')} &rarr; ${tableLink(f, 'to')}</div>
    </td>
    <td class="c-mi">${p.miles.toFixed(2)}</td>
    <td class="c-type">${esc(pathLabel(p))}</td>
    <td class="c-time">${esc(p.sweep)}</td>
  </tr>`;
}).join('\n');

const totalMi = segsFC.properties.total_unique_miles;


function swatch(kind: string) {
  const line: [number, number][] = [[2, 7], [46, 7]];
  let body = '';
  if (kind === '4x4') body = tireTrack([line], '#333', 7, 4.2);
  else if (kind === 'unpaved') body = doubleTrack([line], '#333', 6, 1.5, [7.3, 0.7]);
  else if (kind === 'foot') body = '<path d="M2,7 H46" fill="none" stroke="#333" stroke-width="3.2" stroke-dasharray="' + dash([0.58, 0.25], 3.2) + '"/>';
  else body = '<path d="M2,7 H46" fill="none" stroke="#333" stroke-width="3.2" stroke-dasharray="' + dash([4, 0.6, 1.6, 0.6], 3.2) + '"/>';
  return '<svg width="48" height="14" viewBox="0 0 48 14" aria-hidden="true">' + body + '</svg>';
}
const patternLegend = '<div class="patkey">' + Object.entries(PATH_LABELS).map(([kind, label]) => '<span class="pk">' + swatch(kind) + ' ' + esc(label) + '</span>').join('') + '</div>';

const css = `  .swpage, .swpage *{ box-sizing: border-box; margin: 0; padding: 0; }
  .swpage svg .ln{ fill: none; stroke-linejoin: round; }
  .swpage body{
    width: 11in; height: 8.5in;
    font-family: "DejaVu Sans", system-ui, sans-serif;
    color: #222; background: #fff;
    padding: 0.28in 0.30in;
    overflow: hidden;
  }
  .swpage .sheet{
    display: flex; gap: 14pt; width: 100%; height: 100%;
    align-items: stretch;
  }
  .swpage .map-col{
    flex: 0 0 342pt;
    display: flex; flex-direction: column;
  }
  .swpage .map-col svg{ width: 342pt; height: 570pt; display: block; }
    .swpage g.place-label[data-kind="poi"] g.place-text > text + text,.swpage g.place-label[data-kind="station"] g.place-text > text[font-family="DejaVu Sans"]{text-rendering:geometricPrecision;letter-spacing:normal;word-spacing:normal}
.swpage .map-col{ justify-content: flex-start; }
  .swpage .map-col{ flex: 0 0 321pt; }
  .swpage .map-col svg{ width: 321pt; height: 535pt; }
  .swpage .map-cap{
    margin-top: 4pt; font-size: 6.5pt; color: #666;
    display: flex; justify-content: space-between; align-items: center;
  }
  .swpage .right-col{
    flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0;
  }
  .swpage .hdr{
    display: flex; align-items: center; justify-content: space-between;
    border-bottom: 1.5pt solid #222; padding-bottom: 6pt; margin-bottom: 7pt;
  }
  .swpage .hdr-left h1{ font-size: 12.2pt; font-weight: 700; letter-spacing: -0.2pt; color: #1a1a1a; }
  .swpage .hdr-left .sub{ font-size: 7.4pt; color: #555; margin-top: 2pt; }
  .swpage .hdr-right{ display: flex; align-items: center; gap: 8pt; }
  .swpage .prop-tag{
    font-size: 6.6pt; font-weight: 700; letter-spacing: 0.5pt;
    color: #9a3412; background: #ffedd5; border: 0.75pt solid #fdba74;
    padding: 2pt 5.5pt; border-radius: 3pt; text-transform: uppercase;
  }
  .swpage .logo{ height: 22pt; width: auto; display: block; }
  .swpage table{
    width: 100%; border-collapse: collapse; font-size: 6.8pt; line-height: 1.24;
  }
  .swpage thead th{
    text-align: left; font-size: 6.3pt; text-transform: uppercase; letter-spacing: 0.35pt;
    color: #555; border-bottom: 1pt solid #bbb; padding: 2.5pt 3pt 3.5pt;
    font-weight: 700;
  }
  .swpage thead th.c-mi{ text-align: right; }
  .swpage tbody td{
    padding: 5pt 3pt; border-bottom: 0.5pt solid #e5e5e5; vertical-align: middle;
  }
  .swpage tbody tr.alt{ background: #f8f8f7; }
  .swpage .c-id{ width: 25pt; text-align: center; padding-left: 1pt; padding-right: 2pt; }
  .swpage .pill{
    display: inline-block; color: #fff; font-weight: 700; font-size: 6.5pt;
    padding: 1.2pt 4.5pt; border-radius: 7pt; min-width: 20pt; text-align: center;
  }
  .swpage .c-name{ width: 150pt; }
  .swpage .c-time{ width: 132pt; color: #222; font-size: 6.6pt; }
  .swpage .c-acc{ width: 48pt; color: #333; font-size: 6.2pt; }
  .swpage .sn{ font-weight: 700; color: #1a1a1a; font-size: 7.6pt; }
  .swpage .ep{ font-size: 6.4pt; color: #555; margin-top: 0.5pt; }
  .swpage .c-mi{ width: 28pt; text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; color: #1a1a1a; }
  .swpage .c-type{ width: 83pt; color: #333; font-size: 6.7pt; }
  .swpage .c-dist{ width: 85pt; color: #444; font-size: 6.5pt; }
  .swpage .foot{
    margin-top: auto; padding-top: 6pt; border-top: 0.75pt solid #ccc;
    font-size: 6.2pt; color: #555; line-height: 1.38;
  }
  .swpage .foot-row{ display: flex; justify-content: space-between; align-items: center; margin-bottom: 3pt; }
  .swpage .key-item{ display: inline-flex; align-items: center; gap: 3.5pt; margin-right: 9pt; }
  .swpage .k-dot{ width: 7pt; height: 7pt; border-radius: 50%; background: #111; color: #fff; font-size: 5pt; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
  .swpage .k-jct{ width: 5.5pt; height: 5.5pt; border-radius: 50%; background: #fff; border: 1.1pt solid #222; display: inline-block; }
  .swpage .k-ring{ width: 8.5pt; height: 8.5pt; border-radius: 50%; border: 0.9pt dashed #111; display: inline-flex; align-items: center; justify-content: center; }
  .swpage .tot{ font-weight: 700; color: #111; }
  .swpage .patkey{ margin-top: 2pt; }
  .swpage .pk{ display: inline-flex; align-items: center; gap: 2pt; margin-right: 6pt; }
  .swpage .pk svg{ display: inline-block; vertical-align: middle; }
.swpage.vB tbody td{ padding: 3.2pt 2.5pt; }
  .swpage.vB .sn{ font-size: 7.1pt; }
  .swpage.vB .ep{ font-size: 6.0pt; }
  .swpage.vB .foot{ font-size: 5.8pt; }

  .swpage.vB table{ table-layout: fixed; }
  .swpage.vB th, .swpage.vB td{ padding-left: 3pt; padding-right: 3pt; }
  .swpage.vB tbody td{ padding-top: 5pt; padding-bottom: 5pt; }
  .swpage.vB .c-id{ width: 28pt; padding-left: 0; padding-right: 1pt; white-space: nowrap; }
  .swpage.vB .pill{ border: .5pt solid rgba(0,0,0,.12); }
  .swpage.vB .c-name{ width: auto; }
  .swpage.vB .c-mi{ width: 29pt; white-space: nowrap; }
  .swpage.vB .c-type{ width: 102pt; color: #333; font-size: 6.7pt; padding-left: 6pt; }
  .swpage.vB .c-time{ width: 51pt; white-space: nowrap; font-weight: 700; font-size: 6.7pt; font-variant-numeric: tabular-nums; }
  .swpage.vB .sn{ font-size: 7.4pt; }
  .swpage.vB .ep{ font-size: 6.2pt; }
  .swpage.vB .foot{ font-size: 6.2pt; }
  .swpage.vB thead th{ white-space: nowrap; }

  .swpage.vB th, .swpage.vB td{ padding-left: 2pt; padding-right: 2pt; }
  .swpage.vB .c-id{ width: 26pt; padding-left: 0; padding-right: 1pt; }
  .swpage.vB .c-mi{ width: 25pt; padding-right: 2pt; }
  .swpage.vB .c-type{ width: 130pt; padding-left: 5pt; padding-right: 2pt; font-size: 6.7pt; white-space: nowrap; }
  .swpage.vB .c-time{ width: 61pt; padding-left: 4pt; padding-right: 5pt; white-space: nowrap; }
  .swpage.vB .ep{ white-space: nowrap; }
.swpage .map-cap{ flex-direction: column; align-items: flex-start; justify-content: flex-start; gap: 2pt; white-space: nowrap; }
.swpage .rule{ white-space: nowrap; }

  .swpage .foot{ margin-top: 10pt; padding-top: 8pt; }
  .swpage .foot-row{ margin-bottom: 5pt; }
  .swpage .patkey{ margin-top: 0; }
  .swpage.vB tbody td{ padding-top: 5.2pt; padding-bottom: 5.2pt; }
.swpage a.maplink{ color:#34566b; text-decoration:underline; text-decoration-color:#a8b8c1; text-underline-offset:1.2pt; padding-top:2.5pt; padding-bottom:2.5pt; }

  .swpage .sheet{ gap: 8pt; }
  .swpage .map-col svg.external-scale{ flex: none; width: 321pt; height: ${321 * 14 / MAP_W}pt; display: block; }
  .swpage .foot{ display: flex; align-items: center; justify-content: space-between; gap: 6pt; margin-top: 10pt; padding: 8pt 0 2pt; }
  .swpage .foot .patkey{ display: flex; align-items: center; gap: 6pt; margin: 0; white-space: nowrap; }
  .swpage .foot .pk{ margin-right: 0; white-space: nowrap; }
  .swpage .foot .pk svg{ width: 40px; height: 12px; flex: none; }
  .swpage .foot .tot{ white-space: nowrap; margin-left: auto; }`;
const body = `  <div class="sheet">
    <div class="map-col">
      ${mapSvg}
    </div>
    <div class="right-col">
      <div class="hdr">
        <div class="hdr-left">
          <h1>Volunteer Sweep Segments</h1>
          <div class="sub"><b>${totalMi.toFixed(2)} unique miles</b> &middot; sweep times CT</div>
        </div>
        <div class="hdr-right">
                            </div>
      </div>
      <table>
        <thead>
          <tr>
            <th class="c-id">Code</th>
            <th class="c-name">Segment &amp; Endpoints</th>
            <th class="c-mi">Mi</th>
            <th class="c-type">Path Type</th>
            <th class="c-time">Sweep</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
      <div class="foot">
        ${patternLegend}
        <div class="tot">Total: ${totalMi.toFixed(2)} unique mi (${segs.length} segments)</div>
      </div>
    </div>
  </div>`;
return { css, body };
}

export function renderFlowSweepStyles(): string {
  const { css } = renderSweepPage();
  const rules: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const kept = m[1].split(',').map(s => s.trim()).filter(s =>
      /^\.swpage(?:\.vB)? (?:table|th|td|thead th|tbody td|tbody tr\.alt|\.c-(?:id|name|mi|time)|thead th\.c-mi|\.pill|\.sn)$/.test(s));
    if (kept.length) rules.push(kept.flatMap(s => { const rest = s.replace(/^\.swpage(?:\.vB)?/, ''); return rest === ' .pill' ? ['#pb-cal .flow-segments' + rest, '.fj-tip.fp-tip .pill'] : ['#pb-cal .flow-segments' + rest]; }).join(',') + '{' + m[2] + '}');
  }
  return '<style>@media screen{' + rules.join('\n') + '}</style>';
}

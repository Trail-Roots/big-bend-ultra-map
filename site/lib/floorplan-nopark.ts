// Display-copy conversion of parking stalls where the race trail crosses the roadside parking.
// sources/floorplan.svg is never modified.
type P = [number, number];
type M = [number, number, number, number, number, number];
const I: M = [1, 0, 0, 1, 0, 0];
const mul = (a: M, b: M): M => [a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1], a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3], a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5]];
const apply = (m: M, p: P): P => [m[0]*p[0]+m[2]*p[1]+m[4], m[1]*p[0]+m[3]*p[1]+m[5]];
const mix = (a: P, b: P, t: number): P => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t];
const dist = (a: P, b: P) => Math.hypot(a[0]-b[0], a[1]-b[1]);
const f = (n: number) => String(+n.toFixed(3));
const pt = (p: P) => f(p[0]) + ',' + f(p[1]);

function parseTransform(s?: string): M {
  if (!s) return I;
  const m = s.match(/^(matrix|translate)\(([^)]+)\)$/);
  if (!m) throw new Error('[floorplan] unsupported transform ' + s);
  const v = m[2].split(/[ ,]+/).map(Number);
  return m[1] === 'matrix' ? v as M : [1, 0, 0, 1, v[0], v[1] || 0];
}
function parsePath(d: string): P[] {
  const t = d.match(/[A-Za-z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) || [];
  const out: P[] = [];
  let i = 0, cmd = '', cur: P = [0, 0];
  const n = () => +t[i++];
  while (i < t.length) {
    if (/[A-Za-z]/.test(t[i])) cmd = t[i++];
    if (cmd === 'M' || cmd === 'L') { cur = [n(), n()]; out.push(cur); if (cmd === 'M') cmd = 'L'; }
    else if (cmd === 'C') {
      const a = cur, b: P = [n(), n()], c: P = [n(), n()], e: P = [n(), n()];
      for (let k = 1; k <= 20; k++) {
        const u = k / 20, v = 1-u;
        out.push([v*v*v*a[0]+3*v*v*u*b[0]+3*v*u*u*c[0]+u*u*u*e[0], v*v*v*a[1]+3*v*v*u*b[1]+3*v*u*u*c[1]+u*u*u*e[1]]);
      }
      cur = e;
    } else if (cmd === 'Z' || cmd === 'z') { if (out.length) out.push(out[0]); cmd = ''; }
    else throw new Error('[floorplan] unsupported path command ' + cmd);
  }
  return out;
}
function along(line: P[]) {
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i-1]+dist(line[i-1], line[i]));
  const length = cum[cum.length-1];
  const at = (d: number): P => {
    let i = 1;
    while (i < cum.length-1 && cum[i] < d) i++;
    const seg = cum[i]-cum[i-1] || 1;
    return mix(line[i-1], line[i], (d-cum[i-1])/seg);
  };
  return { length, at };
}
// Intersect the line through p and p+dir with the boundary of the parking zone; return the two points nearest p.
function crossSection(zone: P[], p: P, normal: P): [P, P] {
  const hits: number[] = [];
  const cross = (a: P, b: P) => a[0]*b[1]-a[1]*b[0];
  for (let i = 0; i < zone.length-1; i++) {
    const a = zone[i], b = zone[i+1], e: P = [b[0]-a[0], b[1]-a[1]];
    const den = cross(normal, e);
    if (Math.abs(den) < 1e-9) continue;
    const w: P = [a[0]-p[0], a[1]-p[1]];
    const u = cross(w, normal)/den;
    if (u < -1e-7 || u > 1+1e-7) continue;
    const t = cross(w, e)/den;
    if (Math.abs(t) < 40) hits.push(t);
  }
  const neg = hits.filter(t => t <= 0).sort((a,b) => b-a)[0] ?? -16;
  const pos = hits.filter(t => t >= 0).sort((a,b) => a-b)[0] ?? 16;
  return [[p[0]+normal[0]*neg, p[1]+normal[1]*neg], [p[0]+normal[0]*pos, p[1]+normal[1]*pos]];
}
function inside(p: P, poly: P[]) {
  let c = false;
  for (let i = 0, j = poly.length-1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) c = !c;
  }
  return c;
}
function segPoint(p: P, a: P, b: P) {
  const dx=b[0]-a[0], dy=b[1]-a[1], l=dx*dx+dy*dy;
  const t=l ? Math.max(0, Math.min(1, ((p[0]-a[0])*dx+(p[1]-a[1])*dy)/l)) : 0;
  return dist(p, [a[0]+t*dx, a[1]+t*dy]);
}
function intersects(a: P, b: P, c: P, d: P) {
  const o=(p:P,q:P,r:P)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
  const a1=o(a,b,c),a2=o(a,b,d),b1=o(c,d,a),b2=o(c,d,b);
  return ((a1>0&&a2<0)||(a1<0&&a2>0)) && ((b1>0&&b2<0)||(b1<0&&b2>0));
}
function touches(poly: P[], trail: P[]) {
  if (poly.some(p => inside(p, trail)) || trail.some(p => inside(p, poly))) return true;
  const xs=poly.map(p=>p[0]),ys=poly.map(p=>p[1]);
  const minx=Math.min(...xs)-1,maxx=Math.max(...xs)+1,miny=Math.min(...ys)-1,maxy=Math.max(...ys)+1;
  for(let j=0;j<trail.length;j++){
    const c=trail[j],d=trail[(j+1)%trail.length];
    if(Math.max(c[0],d[0])<minx||Math.min(c[0],d[0])>maxx||Math.max(c[1],d[1])<miny||Math.min(c[1],d[1])>maxy)continue;
    for(let i=0;i<poly.length;i++){
      const a=poly[i],b=poly[(i+1)%poly.length];
      if(intersects(a,b,c,d))return true;
      // include the 1-unit trail outline and allow a small clearance for joint variation
      if(Math.min(segPoint(a,c,d),segPoint(c,a,b),segPoint(d,a,b))<=0.5)return true;
    }
  }
  return false;
}
export type Stall = { zone: string; index: number; poly: P[]; center: P; converted: boolean };
export function parkingStalls(svg: string): { stalls: Stall[]; trail: P[] } {
  const trailMatch=svg.match(/<g id="trail"[^>]*>\s*<path d="([^"]+)"/);
  if(!trailMatch)throw new Error('[floorplan] trail not found');
  const trail=parsePath(trailMatch[1]); // trail and event overlays share the same translation
  const a=svg.indexOf('<g id="layer-parking-zone"'),b=svg.indexOf('<g id="layer-dropoff-zone"');
  if(a<0||b<a)throw new Error('[floorplan] parking layer not found');
  const layer=svg.slice(a,b);
  const stalls:Stall[]=[];
  let stack:M[]=[I], zone='', polys:P[]|null=null;
  for(const m of layer.matchAll(/<g\b([^>]*)>|<\/g>|<path\b([^>]*)\/?>(?:<\/path>)?/g)){
    const token=m[0];
    if(token==='</g>'){stack.pop();continue;}
    if(token.startsWith('<g')){
      const attrs=m[1]||'';
      const id=attrs.match(/\bid="(parking-zone-[^"]+)"/);
      if(id){zone=id[1];polys=null;}
      stack.push(mul(stack[stack.length-1],parseTransform(attrs.match(/\btransform="([^"]+)"/)?.[1])));
      continue;
    }
    const attrs=m[2]||'', d=attrs.match(/\bd="([^"]+)"/)?.[1], style=attrs.match(/\bstyle="([^"]+)"/)?.[1]||'';
    if(!d||!zone)continue;
    const matrix=stack[stack.length-1], local=parsePath(d);
    if(style.includes('fill-opacity:0.26')){polys=local.map(p=>apply(matrix,p));continue;}
    const dash=style.match(/stroke-dasharray:([\d.]+),([\d.]+)/);
    if(!dash||!polys)continue;
    const on=+dash[1],period=on+(+dash[2]),line=along(local);
    const boundaries=[0];
    for(let s=on/2;s<line.length;s+=period)boundaries.push(s);
    boundaries.push(line.length);
    for(let k=0;k<boundaries.length-1;k++){
      const s0=boundaries[k],s1=boundaries[k+1];
      if(s1-s0<2)continue; // half-width fragments at the ends of a strip
      const section=(s:number):[P,P]=>{
        const p=line.at(s),l=line.at(Math.max(0,s-.1)),r=line.at(Math.min(line.length,s+.1));
        const pp=apply(matrix,p),ll=apply(matrix,l),rr=apply(matrix,r);
        const n=dist(ll,rr)||1;
        return crossSection(polys!,pp,[-(rr[1]-ll[1])/n,(rr[0]-ll[0])/n]);
      };
      const A=section(s0),B=section(s1),mid=(s0+s1)/2,C=section(mid);
      const poly:P[]=[A[0],B[0],B[1],A[1]];
      const crossing=touches(poly,trail);
      stalls.push({zone,index:k,poly,center:mix(C[0],C[1],.5),converted:crossing});
    }
  }
  // If the outermost affected stall on a side is mostly covered by the trail, also convert the
  // next full stall outward so each side of the crossing has a clearly visible no-parking space.
  const affected=stalls.map(s=>s.converted);
  for(let i=0;i<stalls.length;i++){
    if(!affected[i]||!inside(stalls[i].center,trail))continue;
    for(const dir of [-1,1]){
      const j=i+dir;
      if(j>=0&&j<stalls.length&&stalls[j].zone===stalls[i].zone&&!affected[j])stalls[j].converted=true;
    }
  }
  return {stalls,trail};
}
function expanded(poly:P[],by:number):P[]{
  // extend only across the parking strip, preserving the divider positions between neighboring spaces
  const ext=(a:P,b:P,t:number):P=>{const n=dist(a,b)||1;return [a[0]+(a[0]-b[0])/n*t,a[1]+(a[1]-b[1])/n*t];};
  return [ext(poly[0],poly[3],by),ext(poly[1],poly[2],by),ext(poly[2],poly[1],by),ext(poly[3],poly[0],by)];
}
export function convertRouteParking(svg:string):string{
  const {stalls,trail}=parkingStalls(svg);
  const converted=stalls.filter(s=>s.converted);
  if(!converted.length)throw new Error('[floorplan] no parking stalls found at the route crossing');
  let body='<defs><pattern id="route-nopark-hatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)"><rect width="5" height="5" fill="#fde8e8"/><path d="M0,0L0,5" style="fill:none;stroke:rgb(220,38,38);stroke-width:1.5;"/></pattern></defs>';
  for(const s of converted){
    const e=expanded(s.poly,1.5);
    body+='<g class="route-nopark-space" data-zone="'+s.zone+'" data-space="'+s.index+'"><polygon points="'+e.map(pt).join(' ')+'" style="fill:#fff;stroke:none;"/><polygon points="'+s.poly.map(pt).join(' ')+'" style="fill:url(#route-nopark-hatch);stroke:rgb(220,38,38);stroke-width:1.6;stroke-linejoin:miter;"/>';
    const outer=(p?:Stall)=>!p||p.zone!==s.zone||!p.converted;
    const idx=stalls.indexOf(s);
    if(outer(stalls[idx-1])||outer(stalls[idx+1])){
      // Signs sit on the south side of the parking strip so both remain readable on the full parking map.
      const upper=mix(s.poly[0],s.poly[1],.5),lower=mix(s.poly[3],s.poly[2],.5);
      const edge=lower[1]>=upper[1]?lower:upper, other=edge===lower?upper:lower;
      const n=dist(edge,other)||1;
      const side=outer(stalls[idx-1])?-1:1, p0=s.poly[0],p1=s.poly[1],pn=dist(p0,p1)||1;
      const c:P=[edge[0]+(edge[0]-other[0])/n*17+side*(p1[0]-p0[0])/pn*8,edge[1]+(edge[1]-other[1])/n*17+side*(p1[1]-p0[1])/pn*8];
      body+='<g class="route-nopark-sign" transform="translate('+f(c[0])+','+f(c[1])+')">'+
        '<circle r="11" style="fill:#fff;stroke:rgb(220,38,38);stroke-width:2.4;"/><text x="0" y="4.5" text-anchor="middle" style="font-family:Helvetica;font-weight:700;font-size:13px;fill:rgb(30,41,59);">P</text><path d="M-7.5,-7.5L7.5,7.5" style="fill:none;stroke:rgb(220,38,38);stroke-width:2.4;stroke-linecap:round;"/></g>';
    }
    body+='</g>';
  }
  // Recreate the outer red edges over the cleared outline, preserving a continuous strip.
  // Draw each converted cell's edges again after all white backgrounds have been drawn.
  for(const s of converted)body+='<polygon points="'+s.poly.map(pt).join(' ')+'" style="fill:none;stroke:rgb(220,38,38);stroke-width:1.6;stroke-linejoin:round;"/>';
  const b=svg.indexOf('<g id="layer-dropoff-zone"');
  const close=svg.lastIndexOf('</g>',b);
  if(close<0)throw new Error('[floorplan] parking layer end not found');
  console.log('[floorplan] converted parking spaces:',converted.length,converted.map(s=>s.zone+'#'+s.index).join(', '));
  if(stalls.some(s=>!s.converted&&touches(s.poly,trail)))throw new Error('[floorplan] normal parking space still touches the route');
  return svg.slice(0,close)+'<g id="route-crossing-no-parking" data-converted="'+converted.length+'">'+body+'</g>\n        '+svg.slice(close);
}

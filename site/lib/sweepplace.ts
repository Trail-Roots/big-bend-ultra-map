// Browser-side label placement, tap-area adjustment and layout check for the Volunteer Sweep Segments page
// (ported from the approved proposal renderer). scripts/pdf.ts evaluates these inside the page before printing.
export const placeSweepLabels = () => {
    // Preserve existing placements by measuring with the original text metrics.
    const subtitleTexts=[...document.querySelectorAll<SVGTextElement>('.map-col g.place-text text')];
    for(const t of subtitleTexts)t.style.setProperty('text-rendering','auto');
    const svg=document.querySelector<SVGSVGElement>('.map-col svg')!;
    const inv=svg.getScreenCTM()!.inverse();
    type B={x0:number;y0:number;x1:number;y1:number};
    const local=(el:Element):B=>{
      const q=el.getBoundingClientRect();
      const a=new DOMPoint(q.left,q.top).matrixTransform(inv),b=new DOMPoint(q.right,q.bottom).matrixTransform(inv);
      return {x0:a.x,y0:a.y,x1:b.x,y1:b.y};
    };
    const hit=(a:B,b:B,pad=0)=>a.x0<b.x1+pad&&a.x1>b.x0-pad&&a.y0<b.y1+pad&&a.y1>b.y0-pad;
    const W=svg.viewBox.baseVal.width,H=svg.viewBox.baseVal.height;
    const points:number[][]=[];
    const seen=new Set<string>();
    function addPoint(x:number,y:number,weight:number){
      const key=Math.round(x/1.5)+','+Math.round(y/1.5)+','+weight;
      if(!seen.has(key)){seen.add(key);points.push([x,y,weight]);}
    }
    for(const el of [...svg.querySelectorAll<SVGGeometryElement>('path,line,polyline,polygon')]){
      if(el.closest('a')||el.closest('.place-label')||el.closest('defs'))continue;
      const fill=el.getAttribute('fill');
      if(fill && fill!=='none' && !el.getAttribute('class')?.includes('ln')) {
        // Filled park and boundary polygons are treated as lighter background.
      }
      // The faint dotted park boundary is background; course paths, roads and leader lines remain obstacles.
      if(el.getAttribute('stroke')==='#8e8e8e'&&el.getAttribute('stroke-dasharray')==='1.2 3.2')continue;
      const isPark=!!fill&&fill!=='none'&&!el.classList.contains('ln');
      if(el.getAttribute('fill')==='#5f8a5a')continue;
      let L=0;try{L=el.getTotalLength();}catch{continue;}
      if(!L || L>20000)continue;
      const m=inv.multiply(el.getScreenCTM()!);
      for(let d=0;d<=L;d+=2){
        const p=el.getPointAtLength(d),v=new DOMPoint(p.x,p.y).matrixTransform(m);
        if(v.x>=-5&&v.x<=W+5&&v.y>=-5&&v.y<=H+5)addPoint(v.x,v.y,isPark?0.15:1);
      }
    }
    const grid=new Map<string,number[][]>();
    for(const p of points){const k=Math.floor(p[0]/10)+','+Math.floor(p[1]/10);if(!grid.has(k))grid.set(k,[]);grid.get(k)!.push(p);}
    function pathCost(b:B,pad=1.5){
      let cost=0;
      for(let gx=Math.floor((b.x0-pad)/10);gx<=Math.floor((b.x1+pad)/10);gx++)
       for(let gy=Math.floor((b.y0-pad)/10);gy<=Math.floor((b.y1+pad)/10);gy++)
        for(const p of grid.get(gx+','+gy)??[])
          if(p[0]>b.x0-pad&&p[0]<b.x1+pad&&p[1]>b.y0-pad&&p[1]<b.y1+pad)cost+=p[2];
      return cost;
    }
    const obstacles:B[]=[];
    for(const c of [...svg.querySelectorAll('circle')]){
      if(c.closest('a')&&!c.classList.contains('place-marker'))continue;
      const b=local(c);
      if(b.x1-b.x0>0)obstacles.push(b);
    }
    for(const t of [...svg.querySelectorAll('text')]){
      if(t.closest('.place-label'))continue;
      const b=local(t);if(b.x1>b.x0)obstacles.push(b);
    }
    for(const rect of [...svg.querySelectorAll('rect')]){
      if(rect.closest('a')||rect.closest('.place-label'))continue;
      const b=local(rect);
      if(b.x1-b.x0>0&&b.x1-b.x0<W*.8)obstacles.push(b);
    }
    for(const el of [...svg.querySelectorAll('.segment-break')])obstacles.push(local(el));
    const leaders:[number,number,number,number][]=[];
    // Existing segment-code leader lines are already included as path points.
    const groups=[...svg.querySelectorAll<SVGGElement>('g.place-label')];
    const priority=['Start','Waterhole','Whit Roy','Contrabando','Shutup','Solitario'];
    const rank=(g:SVGGElement)=>{if(g.dataset.kind!=='station')return 99;const i=priority.findIndex(n=>g.querySelector('g.place-text')?.textContent?.startsWith(n));return i<0?50:i;};
    groups.sort((a,b)=>rank(a)-rank(b));
    // Place the more constrained stations first; default order is fine after a few trials.
    const report:any[]=[];
    const distBox=(x:number,y:number,b:B)=>Math.hypot(Math.max(b.x0-x,0,x-b.x1),Math.max(b.y0-y,0,y-b.y1));

    function leaderFor(x:number,y:number,b:B,extra=0){
      const cx=(b.x0+b.x1)/2,cy=(b.y0+b.y1)/2;
      // Connect toward the nearest edge, using the label's horizontal or vertical side.
      let ex=Math.max(b.x0+2,Math.min(x,b.x1-2));
      let ey=Math.max(b.y0+2,Math.min(y,b.y1-2));
      const off=1.5+extra;
      if(x<b.x0)ex=b.x0-off;
      else if(x>b.x1)ex=b.x1+off;
      if(y<b.y0)ey=b.y0-off;
      else if(y>b.y1)ey=b.y1+off;
      if(x>=b.x0&&x<=b.x1)ex=x;
      if(y>=b.y0&&y<=b.y1)ey=y;
      void cx;void cy;
      return [ex,ey];
    }
    for(const g of groups){
      const x=+g.dataset.x!,y=+g.dataset.y!,rad=+g.dataset.radius!,kind=g.dataset.kind!;
      const tg=g.querySelector<SVGGElement>('g.place-text')!;
      const bb=local(tg),w=bb.x1-bb.x0,h=bb.y1-bb.y0;
      // Use per-line local boxes centered around the group's own origin.
      const own=tg.getBBox();
      const width=Math.max(w,own.width);
      const textLines=[...tg.querySelectorAll<SVGTextElement>('text')];
      const tops=textLines.map(t=>+t.getAttribute('y')! - +t.getAttribute('font-size')!*.5);
      const bottoms=textLines.map(t=>+t.getAttribute('y')! + +t.getAttribute('font-size')!*.5);
      const height=Math.max(...bottoms)-Math.min(...tops);
      void h;
      let best:{score:number;b:B;cost:number}|null=null;
      for(let cx=x-115;cx<=x+115;cx+=3)for(let cy=y-85;cy<=y+85;cy+=3){
        const b={x0:cx-width/2,y0:cy-height/2,x1:cx+width/2,y1:cy+height/2};
        if(b.x0<4||b.y0<4||b.x1>W-4||b.y1>H-4)continue;
        const gap=distBox(x,y,b);
        if(gap<rad+(kind==='poi'?12:5))continue;
        let score=gap+(kind==='poi'?0:gap*.25);
        if(best&&score>=best.score)continue;
        let blocked=false;
        for(const o of obstacles)if(hit(b,o,2)){blocked=true;break;}
        if(blocked)continue;
        const cost=pathCost(b,4.2);
        score+=cost*35;
        if(best&&score>=best.score)continue;
        const [ex,ey]=leaderFor(x,y,b);
        const len=Math.hypot(ex-x,ey-y);
        let crosses=0;
        for(let t=0.15;t<1;t+=0.1){
          const px=x+(ex-x)*t,py=y+(ey-y)*t;
          for(const o of obstacles){
            if(distBox(x,y,o)<1)continue;
            if(px>o.x0&&px<o.x1&&py>o.y0&&py<o.y1){crosses++;break;}
          }
        }
        score+=crosses*18;
        for(const l of leaders){
          // Penalize leaders crossing previously placed labels or leader lines.
          const ax=l[0],ay=l[1],bx=l[2],by=l[3];
          const cross=(x1:number,y1:number,x2:number,y2:number,x3:number,y3:number)=>(x2-x1)*(y3-y1)-(y2-y1)*(x3-x1);
          if(cross(x,y,ex,ey,ax,ay)*cross(x,y,ex,ey,bx,by)<0&&cross(ax,ay,bx,by,x,y)*cross(ax,ay,bx,by,ex,ey)<0)score+=30;
        }
        if(len>100)score+=30;
        if(!best||score<best.score)best={score,b,cost};
      }
      const name=tg.textContent?.trim();
      if(!best){report.push({name,error:'no placement'});continue;}
      const b=best.b,cx=(b.x0+b.x1)/2,cy=(b.y0+b.y1)/2;
      tg.setAttribute('transform','translate('+cx.toFixed(2)+' '+cy.toFixed(2)+')');
      obstacles.push(b);
      let [ex,ey]=leaderFor(x,y,b,2.2);
      // Use the actual text of each line to avoid leaders ending beside a shorter line.
      if(tg.textContent?.startsWith('Shutup')){
        const first=textLines[0].getBoundingClientRect();
        const inv=svg.getScreenCTM()!.inverse();
        const left=new DOMPoint(first.left,first.top+first.height*.5).matrixTransform(inv);
        ex=left.x-2.5;ey=left.y;
      }
      const d=Math.hypot(ex-x,ey-y);
      for(const line of [...g.querySelectorAll<SVGLineElement>('line')]){
        if(d<=rad+2.5){line.remove();continue;}
        line.setAttribute('x1',(x+(ex-x)*(rad+1)/d).toFixed(2));
        line.setAttribute('y1',(y+(ey-y)*(rad+1)/d).toFixed(2));
        line.setAttribute('x2',ex.toFixed(2));line.setAttribute('y2',ey.toFixed(2));
      }
      if(d>rad+5)leaders.push([x,y,ex,ey]);
      report.push({width:+width.toFixed(1),height:+height.toFixed(1),name,kind,center:[+cx.toFixed(1),+cy.toFixed(1)],pathCost:+best.cost.toFixed(2),gap:+distBox(x,y,b).toFixed(1)});
    }
    // Move only Pila Montoya 3 after the original placement, leaving every other label unchanged.
    const pila=groups.find(g=>g.dataset.kind==='poi'&&g.querySelector('g.place-text > text')?.textContent==='Pila Montoya 3');
    if(pila){
      const x=+pila.dataset.x!,y=+pila.dataset.y!,rad=+pila.dataset.radius!;
      const tg=pila.querySelector<SVGGElement>('g.place-text')!;
      const center=(code:string)=>{const r=[...svg.querySelectorAll('text')].find(t=>!t.closest('.place-label')&&t.textContent===code)!.previousElementSibling!;return +r.getAttribute('y')! + +r.getAttribute('height')!/2;};
      const textLines=[...tg.querySelectorAll<SVGTextElement>('text')];
      const width=Math.max(local(tg).x1-local(tg).x0,tg.getBBox().width);
      const height=Math.max(...textLines.map(t=>+t.getAttribute('y')! + +t.getAttribute('font-size')!*.5))-Math.min(...textLines.map(t=>+t.getAttribute('y')! - +t.getAttribute('font-size')!*.5));
      const cx=x+46.2,cy=(center('5B')+center('5C'))/2;
      const b={x0:cx-width/2,y0:cy-height/2,x1:cx+width/2,y1:cy+height/2};
      tg.setAttribute('transform','translate('+cx.toFixed(2)+' '+cy.toFixed(2)+')');
      const [ex,ey]=leaderFor(x,y,b,2.2),d=Math.hypot(ex-x,ey-y);
      for(const line of [...pila.querySelectorAll<SVGLineElement>('line')]){
        line.setAttribute('x1',(x+(ex-x)*(rad+1)/d).toFixed(2));
        line.setAttribute('y1',(y+(ey-y)*(rad+1)/d).toFixed(2));
        line.setAttribute('x2',ex.toFixed(2));line.setAttribute('y2',ey.toFixed(2));
      }
      const entry=report.find(r=>r.name===tg.textContent?.trim());
      if(entry){entry.center=[+cx.toFixed(1),+cy.toFixed(1)];entry.pathCost=+pathCost(b,4.2).toFixed(2);entry.gap=+distBox(x,y,b).toFixed(1);}
    }
    const layer=svg.querySelector('g[clip-path]')!;
    for(const g of groups){
      for(const line of [...g.querySelectorAll(':scope > line')])layer.insertBefore(line,g.closest('a')??g);
    }
    for(const t of subtitleTexts)t.style.removeProperty('text-rendering');
    return report;
  };

export const adjustSweepTaps = () => {
    const groups=[...document.querySelectorAll<SVGAElement>('.map-col svg a')];
    const entries=groups.flatMap(g=>{
      const t=g.querySelector<SVGRectElement>('rect[data-tap]');
      if(!t)return [];
      const x=+t.getAttribute('x')!,y=+t.getAttribute('y')!,s=+t.getAttribute('width')!;
      return [{t,g,href:g.getAttribute('href'),cx:x+s/2,cy:y+s/2,l:x,r:x+s,u:y,d:y+s}];
    });
    for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){
      const a=entries[i],b=entries[j];
      if(a.href===b.href)continue;
      const ox=Math.min(a.r,b.r)-Math.max(a.l,b.l),oy=Math.min(a.d,b.d)-Math.max(a.u,b.u);
      if(ox<=0||oy<=0)continue;
      if(Math.abs(a.cx-b.cx)>=Math.abs(a.cy-b.cy)){
        const mid=(a.cx+b.cx)/2;
        if(a.cx<b.cx){a.r=Math.min(a.r,mid-.25);b.l=Math.max(b.l,mid+.25);}
        else{b.r=Math.min(b.r,mid-.25);a.l=Math.max(a.l,mid+.25);}
      }else{
        const mid=(a.cy+b.cy)/2;
        if(a.cy<b.cy){a.d=Math.min(a.d,mid-.25);b.u=Math.max(b.u,mid+.25);}
        else{b.d=Math.min(b.d,mid-.25);a.u=Math.max(a.u,mid+.25);}
      }
    }
    const svg=document.querySelector<SVGSVGElement>('.map-col svg')!;
    for(const g of [...svg.querySelectorAll<SVGGElement>('g.place-label')]){
      const link=g.closest('a');if(!link)continue;
      const href=link.getAttribute('href');
      const tg=g.querySelector<SVGGElement>('g.place-text')!;
      const q=tg.getBBox(),m=tg.getCTM()!,base=svg.getCTM()!.inverse().multiply(m);
      const a=new DOMPoint(q.x,q.y).matrixTransform(base),z=new DOMPoint(q.x+q.width,q.y+q.height).matrixTransform(base);
      for(const e of entries){
        if(e.href===href)continue;
        const ox=Math.min(e.r,z.x)-Math.max(e.l,a.x),oy=Math.min(e.d,z.y)-Math.max(e.u,a.y);
        if(ox<=0||oy<=0)continue;
        const options=[
          {loss:(e.r-a.x)/(e.r-e.l),cut:()=>{e.r=a.x-.25;}},
          {loss:(z.x-e.l)/(e.r-e.l),cut:()=>{e.l=z.x+.25;}},
          {loss:(e.d-a.y)/(e.d-e.u),cut:()=>{e.d=a.y-.25;}},
          {loss:(z.y-e.u)/(e.d-e.u),cut:()=>{e.u=z.y+.25;}}
        ].filter(o=>o.loss<1);
        options.sort((a,b)=>a.loss-b.loss);
        options[0]?.cut();
      }
    }
    for(const e of entries){e.t.setAttribute('x',String(e.l));e.t.setAttribute('y',String(e.u));e.t.setAttribute('width',String(e.r-e.l));e.t.setAttribute('height',String(e.d-e.u));}
  };

export const checkSweepLayout = () => {
    const svg=document.querySelector('.map-col svg')!;
    const els=[...svg.querySelectorAll('text')].filter(t=>t.textContent?.trim());
    const boxes=els.map(t=>{
      let r=t.getBoundingClientRect();
      const prev=t.previousElementSibling;
      if(/^\d[A-Z]$/.test(t.textContent||'') && prev?.tagName.toLowerCase()==='rect') r=prev.getBoundingClientRect();
      return {name:t.textContent!.trim(),x:r.left,y:r.top,x2:r.right,y2:r.bottom};
    });
    const hits:string[]=[];
    for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){
      const a=boxes[i],b=boxes[j];
      const ix=Math.min(a.x2,b.x2)-Math.max(a.x,b.x),iy=Math.min(a.y2,b.y2)-Math.max(a.y,b.y);
      if(ix>1&&iy>1)hits.push(a.name+' <-> '+b.name);
    }
    const sr=svg.getBoundingClientRect();
    for(const a of boxes)if(a.x<sr.left||a.y<sr.top||a.x2>sr.right||a.y2>sr.bottom)hits.push('outside map: '+a.name);
    const right=document.querySelector('.right-col')!;
    const foot=document.querySelector('.foot')!.getBoundingClientRect();
    const table=document.querySelector('table')!.getBoundingClientRect();
    
    const wrapped:string[]=[];
    for(const el of [...document.querySelectorAll('table td.c-mi, table td.c-time, table td.c-type, table th, table .sn, table .ep')]){
      const range=document.createRange(); range.selectNodeContents(el);
      const rects=[...range.getClientRects()].filter(r=>r.width>0);
      const centers=rects.map(r=>(r.top+r.bottom)/2);
      const tops=new Set(centers.map(c=>Math.abs(c-centers[0])>5?'other':'first'));
      if(tops.size>1) wrapped.push((el.textContent||'').trim());
    }
    const clipped:string[]=[];
    const tb=document.querySelector('table')!.getBoundingClientRect();
    for(const el of [...document.querySelectorAll('table td.c-mi, table td.c-time, table td.c-type, table th, table .sn, table .ep, table .pill')]){
      const range=document.createRange();range.selectNodeContents(el);
      const r=range.getBoundingClientRect();
      const cell=(el.closest('td,th') as HTMLElement).getBoundingClientRect();
      if(r.left<cell.left-.5 || r.right>cell.right+.5 || r.right>tb.right+.5)
        clipped.push((el.textContent||'').trim()+' ('+Math.round(r.width)+'px text, '+Math.round(cell.width)+'px cell)');
    }
    let teardownMargin=Infinity;
    for(const el of [...document.querySelectorAll('table td.c-time')]){
      const range=document.createRange();range.selectNodeContents(el);
      teardownMargin=Math.min(teardownMargin,(tb.right-range.getBoundingClientRect().right)*.75);
    }
    return {footNoteFits:(()=>{const e=document.querySelector('.patkey') as HTMLElement;return e.scrollWidth<=e.clientWidth+1;})(),clipped,teardownMarginPt:+teardownMargin.toFixed(1),wrapped,hits,overflow:document.documentElement.scrollHeight>innerHeight||document.documentElement.scrollWidth>innerWidth||right.scrollHeight>right.clientHeight+1,
      tableToFooter:Math.round(foot.top-table.bottom),
      footerBottom:Math.round(foot.bottom),height:innerHeight};
  };

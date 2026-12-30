

function swapRoutes(svg: SVGSVGElement) {
  const access = svg.querySelector<SVGGElement>('g.layer[data-layer="access"]');
  const store = svg.querySelector<SVGGElement>('g.sweeproutes');
  if (!access || !store) return;
  const a = [...access.childNodes], b = [...store.childNodes];
  access.replaceChildren(...b);
  store.replaceChildren(...a);
  access.classList.toggle('flow-routes');
}

/** Remove web-only Flow artwork from station-map copies, restoring the normal course. */
export function restoreStationMap(svg: SVGSVGElement) {
  if (svg.querySelector('g.layer[data-layer="access"].flow-routes')) swapRoutes(svg);
  svg.querySelectorAll('[mask="url(#sweep-route-mask)"]').forEach(e => e.removeAttribute('mask'));
  svg.querySelectorAll('g.sweeproutes, g.sweeplayer, #sweep-route-mask, #sweep-course-data').forEach(e => e.remove());
}

function maskRoads(svg: SVGSVGElement, on: boolean) {
  svg.querySelectorAll('g.layer[data-layer="roads"], g.layer[data-layer="courses"], g.layer[data-layer="region"] g.rg-lines').forEach(e => {
    if (on) { if (e.getAttribute('mask') !== 'url(#sweep-route-mask)') e.setAttribute('mask', 'url(#sweep-route-mask)'); }
    else e.removeAttribute('mask');
  });
}

export function applyFlowView(on: boolean) {
  document.querySelectorAll<SVGSVGElement>('svg.mainmap').forEach(svg => {
    const access = svg.querySelector('g.layer[data-layer="access"]');
    if (access && access.classList.contains('flow-routes') !== on) swapRoutes(svg);
    maskRoads(svg, on);
    svg.querySelectorAll<SVGGElement>('g.sweeplayer').forEach(g => { g.style.display = on ? '' : 'none'; });
    if (!(svg as any).__flowBound) {
      (svg as any).__flowBound = true;
      svg.addEventListener('zoomchange', () => {
        const active = document.documentElement.classList.contains('sweepview') && !!svg.querySelector('g.layer[data-layer="access"].flow-routes');
        maskRoads(svg, active);
      });
    }
  });
}

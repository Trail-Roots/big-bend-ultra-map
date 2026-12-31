/** Fit the main map and right-hand panels to the visible window, including the parent window when embedded. */
{
  const root = document.documentElement;
  const pg = document.querySelector<HTMLElement>('.sec-map .pg1');
  const sheet = pg?.parentElement;
  const nav = document.querySelector<HTMLElement>('.topnav');
  if (pg && sheet && nav) {
    let chrome = 0, pending = 0;
    const fit = () => {
      pending = 0;
      if (!matchMedia('screen').matches) return;
      if (!matchMedia('(min-width:1001px)').matches) {
        pg.style.removeProperty('--map-fit-width'); root.style.removeProperty('--map-fit-width'); return;
      }
      const embedded = root.classList.contains('embed') && parent !== window;
      const hostH = parseFloat(root.style.getPropertyValue('--host-vh')) * 100;
      const vh = embedded && hostH > 0 ? hostH : window.innerHeight;
      const ss = getComputedStyle(sheet);
      const availableW = Math.max(1, sheet.getBoundingClientRect().width - (parseFloat(ss.paddingLeft) || 0) - (parseFloat(ss.paddingRight) || 0));
      const top = pg.getBoundingClientRect().top + window.scrollY;
      const above = Math.max(top, nav.getBoundingClientRect().height);
      const availableH = Math.max(180, vh - (embedded ? chrome : 0) - above - 8);
      const ratio = Number(pg.dataset.fitRatio);
      if (!(ratio > 0)) return;
      const width = (Math.floor(Math.min(availableW, availableH / ratio) * 100) / 100) + 'px';
      if (pg.style.getPropertyValue('--map-fit-width') !== width) {
        pg.style.setProperty('--map-fit-width', width); root.style.setProperty('--map-fit-width', width);
      }
    };
    const schedule = () => { if (!pending) pending = requestAnimationFrame(fit); };
    addEventListener('resize', schedule);
    addEventListener('message', e => {
      if (!root.classList.contains('embed') || e.source !== parent || !e.data) return;
      const d = e.data;
      if (d.type === 'bbu-host-scroll') {
        const next = Number(d.chrome) > 0 ? Number(d.chrome) : 0;
        if (next !== chrome) { chrome = next; schedule(); }
      } else if (d.type === 'bbu-host-viewport' || d.type === 'bbu-full') schedule();
    });
    if (typeof ResizeObserver !== 'undefined') { const ro = new ResizeObserver(schedule); ro.observe(nav); ro.observe(sheet); }
    matchMedia('print').addEventListener('change', schedule);
    document.fonts?.ready.then(schedule);
    fit();
  }
}
export {};

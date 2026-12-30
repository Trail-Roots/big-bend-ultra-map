// The screen calendar fits event text, but printed events previously used fixed heights.
// Grow only overflowing printed events, preserving their font size.
export function fitPrintedCalendar() {
  const blocks = [...document.querySelectorAll<HTMLElement>('.cv-print .cv-blk')];
  for (const e of blocks) {
    if (e.dataset.printFit !== '1') continue;
    const old = JSON.parse(e.dataset.printOriginal || '[]') as (string | null)[];
    [e, ...e.querySelectorAll<HTMLElement>('.cv-s,.cv-t')].forEach((x, i) => {
      if (old[i] == null) x.removeAttribute('style'); else x.setAttribute('style', old[i]!);
    });
    delete e.dataset.printFit;
    delete e.dataset.printOriginal;
  }

  type Box = { left: number; right: number; top: number; bottom: number };
  const contentBottom = (e: HTMLElement) => Math.max(...[...e.querySelectorAll<HTMLElement>('.cv-s,.cv-t')].map((c) => {
    const range = document.createRange();
    range.selectNodeContents(c);
    return Math.max(c.getBoundingClientRect().bottom, ...[...range.getClientRects()].map((r) => r.bottom));
  }));

  for (const e of blocks) {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const bottom = contentBottom(e);
    if (bottom <= r.bottom + .5) continue;
    const s = e.querySelector<HTMLElement>('.cv-s'), t = e.querySelector<HTMLElement>('.cv-t');
    if (!s || !t) continue;
    const elems = [e, s, t];
    e.dataset.printOriginal = JSON.stringify(elems.map((x) => x.getAttribute('style')));
    e.dataset.printFit = '1';

    const col = e.parentElement!, grid = e.closest<HTMLElement>('.cv-grid')!;
    const g = grid.getBoundingClientRect(), cr = col.getBoundingClientRect();
    const others = [...col.querySelectorAll<HTMLElement>('.cv-blk')].filter((x) => x !== e).map((x) => x.getBoundingClientRect());
    const free = (a: Box) => a.left >= cr.left - .5 && a.right <= cr.right + .5 && a.top >= g.top - .5 && a.bottom <= g.bottom + .5 &&
      !others.some((o) => Math.min(a.right, o.right) - Math.max(a.left, o.left) > .5 &&
        Math.min(a.bottom + 2.5, o.bottom) - Math.max(a.top - 2.5, o.top) > .5);
    const scale = e.offsetHeight / r.height;
    const height = bottom - r.top + 2;
    let done = false;
    // Keep the start aligned whenever there is room below; otherwise move up only as far as needed.
    for (let shift = 0; shift <= Math.ceil(Math.max(0, height - r.height)); shift++) {
      if (free({ left: r.left, right: r.right, top: r.top - shift, bottom: r.top - shift + height })) {
        if (shift) e.style.top = (parseFloat(getComputedStyle(e).top) - shift * scale) + 'px';
        e.style.height = height * scale + 'px';
        done = true;
        break;
      }
    }
    if (done) continue;

    // Both sides are occupied: put the title and its time on one line.
    const fs = parseFloat(getComputedStyle(s).fontSize), ft = parseFloat(getComputedStyle(t).fontSize);
    e.style.flexDirection = 'row';
    e.style.flexWrap = 'nowrap';
    e.style.alignItems = 'center';
    e.style.columnGap = '4px';
    e.style.paddingLeft = '2pt';
    e.style.paddingRight = '2pt';
    s.style.whiteSpace = 'nowrap';
    t.style.whiteSpace = 'nowrap';
    const width = (c: HTMLElement) => {
      const range = document.createRange();
      range.selectNodeContents(c);
      return range.getBoundingClientRect().width;
    };
    const cs = getComputedStyle(e);
    const available = r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) -
      parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth) - 6;
    const factor = Math.min(1, available / Math.max(1, width(s) + width(t)));
    s.style.fontSize = fs * factor + 'px';
    t.style.fontSize = ft * factor + 'px';
  }

  return blocks.filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && contentBottom(e) > r.bottom + .5;
  }).map((e) => e.textContent || '');
}

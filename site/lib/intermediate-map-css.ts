/** Extend the desktop main-map styles to laptop widths without changing other sections. */
export function intermediateMapCss(source: string): string {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: string[] = [];
  const re = /@media\s+screen\s+and\s+\(min-width:\s*1100px\)(?:\s+and\s+\(max-height:\s*(\d+)px\))?\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) {
    const start = re.lastIndex;
    let depth = 1, i = start;
    for (; i < css.length && depth; i++) { if (css[i] === '{') depth++; else if (css[i] === '}') depth--; }
    const body = css.slice(start, i - 1);
    const rules: string[] = [];
    for (const r of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selectors = r[1].split(',').map(s => s.trim()).filter(s => /\.sec-map|\.pg1/.test(s));
      if (selectors.length) rules.push(selectors.join(',') + '{' + r[2] + '}');
    }
    if (rules.length) out.push('@media screen and (min-width:1001px) and (max-width:1099px)' + (m[1] ? ' and (max-height:' + m[1] + 'px)' : '') + '{' + rules.join('\n') + '}');
  }
  return out.join('\n');
}

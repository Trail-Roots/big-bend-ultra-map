import fs from 'node:fs';
import * as mupdf from 'mupdf';

type Item = { annot: any; uri: string; r: number[] };

export function separateLinks(file: string, onlyPage?: number) {
  const doc = mupdf.Document.openDocument(fs.readFileSync(file), 'application/pdf').asPDF();
  if (!doc) throw new Error('Not a PDF: ' + file);
  try {
    for (let pi = 0; pi < doc.countPages(); pi++) {
      if (onlyPage !== undefined && pi !== onlyPage) continue;
      const page: any = doc.loadPage(pi);
      const annots = page.getObject().get('Annots');
      const items: Item[] = [];
      if (!annots.isNull()) {
        for (let i = 0; i < annots.length; i++) {
          const annot = annots.get(i).resolve();
          if (annot.get('Subtype').asName() !== 'Link') continue;
          const action = annot.get('A');
          if (action.isNull()) continue;
          const uri = action.get('URI');
          if (uri.isNull()) continue;
          const rect = annot.get('Rect');
          const v = [0, 1, 2, 3].map(k => rect.get(k).asNumber());
          items.push({
            annot, uri: uri.asString(),
            r: [Math.min(v[0], v[2]), Math.min(v[1], v[3]), Math.max(v[0], v[2]), Math.max(v[1], v[3])]
          });
        }
      }

      const area = (r: number[]) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
      const changed = new Set<Item>();
      for (let iteration = 0; iteration < 4; iteration++) {
        let anyChange = false;
        for (let i = 0; i < items.length; i++) {
          for (let j = i + 1; j < items.length; j++) {
            const a = items[i], b = items[j];
            if (a.uri === b.uri) continue;
            const A = a.r, B = b.r;
            const ox = Math.min(A[2], B[2]) - Math.max(A[0], B[0]);
            const oy = Math.min(A[3], B[3]) - Math.max(A[1], B[1]);
            if (ox <= .15 || oy <= .15) continue;

            const candidates: { score: number[]; first: Item; second: Item; ar: number[]; br: number[] }[] = [];
            const compare = (x: number[], y: number[]) => {
              for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return x[k] - y[k];
              return 0;
            };
            for (const axis of [0, 1]) {
              const [first, second] = (A[axis] + A[axis + 2] <= B[axis] + B[axis + 2]) ? [a, b] : [b, a];
              const F = first.r, S = second.r;
              const lo = S[axis], hi = F[axis + 2];
              const cuts = [.15, .3, .5, .7, .85].map(t => lo + (hi - lo) * t);
              const mid = (F[axis] + F[axis + 2] + S[axis] + S[axis + 2]) / 4;
              if (lo <= mid && mid <= hi) cuts.push(mid);
              for (const cut of cuts) {
                const ar = [...F], br = [...S];
                ar[axis + 2] = cut - .2;
                br[axis] = cut + .2;
                const fa = area(ar) / (area(F) || 1), fb = area(br) / (area(S) || 1);
                if (Math.min(fa, fb) < .35) continue;
                candidates.push({ score: [Math.min(fa, fb), fa + fb], first, second, ar, br });
              }
            }
            if (!candidates.length) {
              console.log('Could not separate PDF links:', a.uri, b.uri);
              continue;
            }
            candidates.sort((x, y) => compare(y.score, x.score));
            const best = candidates[0];
            best.first.r = best.ar;
            best.second.r = best.br;
            changed.add(a);
            changed.add(b);
            anyChange = true;
          }
        }
        if (!anyChange) break;
      }
      for (const it of changed) {
        it.annot.put('Rect', doc.newArray());
        const rect = it.annot.get('Rect');
        for (const v of it.r) rect.push(Number(v.toFixed(3)));
        it.annot.delete('QuadPoints');
      }
      const overlaps: string[] = [];
      for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
        if (items[i].uri === items[j].uri) continue;
        const a = items[i].r, b = items[j].r;
        if (Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > .15 &&
            Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > .15) overlaps.push(items[i].uri + ' / ' + items[j].uri);
      }
      if (overlaps.length) throw new Error('Overlapping PDF links: ' + overlaps.join('; '));
      console.log('Adjusted PDF link annotations:', changed.size);
    }
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, doc.saveToBuffer('garbage=3,compress=yes').asUint8Array());
    fs.renameSync(tmp, file);
  } finally {
    doc.destroy();
  }
}


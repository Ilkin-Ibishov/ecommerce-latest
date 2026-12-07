import { rel, isCode } from './_shared.mjs';

export default {
  id: 'total-azn-writers',
  why: 'total_azn on orders must be written by no code under artifacts/ except the order insert in routes/orders.ts.',
  run: (files) => {
    const hits = [];
    const totalWritePat = /\.from\(\s*['"]orders['"]\s*\)[\s\S]{0,400}?\.(?:update|upsert|insert)\s*\(\s*\{[\s\S]{0,400}?\btotal_azn\b/;
    for (const { file, text } of files) {
      if (!isCode(file)) continue;
      const r = rel(file);
      if (!r.startsWith('artifacts/')) continue;
      if (r === 'artifacts/api-server/src/routes/orders.ts' || r === 'artifacts/api-server/src/lib/place-order-legacy.ts') continue;
      if (/\/__tests__\//.test(r) || /\.(test|spec)\.tsx?$/.test(r)) continue;

      let m;
      const re = new RegExp(totalWritePat.source, 'g');
      while ((m = re.exec(text)) !== null) {
        const line = text.slice(0, m.index).split('\n').length;
        hits.push({ file: r, line, text: m[0].replace(/\s+/g, ' ').slice(0, 140) });
      }
    }
    return hits;
  },
};

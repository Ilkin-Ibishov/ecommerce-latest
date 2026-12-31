import path from 'node:path';
import { rel, isCode } from './_shared.mjs';

export default {
  id: 'orders-status-writers',
  why: 'orders.status must be written only by routes/admin/orders-status.ts and the cancel-restock path.',
  run: (files) => {
    const hits = [];
    const statusWritePat = /\.from\(\s*['"]orders['"]\s*\)[\s\S]{0,300}?\.(?:update|upsert)\s*\(\s*\{[\s\S]{0,300}?\bstatus\b/;
    for (const { file, text } of files) {
      if (!isCode(file)) continue;
      const r = rel(file);
      if (!r.startsWith('artifacts/api-server/src/') && !r.startsWith('artifacts/store/src/')) continue;
      if (r === 'artifacts/api-server/src/routes/admin/orders-status.ts') continue;
      if (/\/__tests__\//.test(r) || /\.(test|spec)\.tsx?$/.test(r)) continue;

      let m;
      const re = new RegExp(statusWritePat.source, 'g');
      while ((m = re.exec(text)) !== null) {
        const line = text.slice(0, m.index).split('\n').length;
        hits.push({ file: r, line, text: m[0].replace(/\s+/g, ' ').slice(0, 140) });
      }
    }
    return hits;
  },
};

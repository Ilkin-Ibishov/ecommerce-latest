import { rel } from './_shared.mjs';

export default {
  id: 'signals-have-one-derivation',
  why: 'Stock signals have exactly one derivation in SQL RPCs; no duplicate TypeScript engine and no swallowed RPC errors.',
  run: (files) => {
    const hits = [];
    for (const { file, text } of files) {
      const r = rel(file);
      if (r.startsWith('artifacts/api-server/src/lib/') && /inventory-signals/i.test(r)) {
        hits.push({ file: r, line: 0, text: 'Duplicate signals derivation file in lib/ is forbidden; SQL RPCs are the single source of truth' });
      }
      if (r === 'artifacts/api-server/src/routes/admin/inventory-signals.ts') {
        const emptyCatchRegex = /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
        if (emptyCatchRegex.test(text)) {
          hits.push({ file: r, line: 0, text: 'Empty catch block forbidden in inventory-signals.ts; RPC errors must return 500' });
        }
      }
    }
    return hits;
  },
};

import { rel, isCode } from './_shared.mjs';

// TR-2 FR-2.3 (2026-12-19): the browser never writes a table through Supabase. Every write goes through the API,
// which checks, sanitises and audits it; the database refuses client writes on the tables that hold orders, stock
// documents, coupons and page HTML. A supabase.from("table") chain in the store that calls insert, update, upsert
// or delete is reported. Reads (select) stay allowed.
const CHAIN_END = /;|\n\s*\n/;
const WRITE = /\.\s*(insert|update|upsert|delete)\s*\(/;

export default {
  id: 'no-client-table-writes',
  why: 'The store reads Supabase directly but never writes it: writes go through the API (TR-2 FR-2.3, security requirements 2026-12-19).',
  run: (files) => {
    const hits = [];
    for (const { file, text } of files) {
      if (!isCode(file)) continue;
      const r = rel(file);
      if (!r.startsWith('artifacts/store/src/')) continue;
      if (/(^|\/)__tests__\/|\.test\.tsx?$/.test(r)) continue;
      const code = text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/\/\/.*$/gm, '');
      for (const m of code.matchAll(/\.from\(\s*["'`][\w.]+["'`]\s*\)/g)) {
        const rest = code.slice(m.index, m.index + 800);
        const end = rest.search(CHAIN_END);
        const chain = end === -1 ? rest : rest.slice(0, end);
        const w = WRITE.exec(chain);
        if (!w) continue;
        const line = code.slice(0, m.index).split('\n').length;
        hits.push({ file: r, line, text: `${m[0]} … .${w[1]}(` });
      }
    }
    return hits;
  },
};

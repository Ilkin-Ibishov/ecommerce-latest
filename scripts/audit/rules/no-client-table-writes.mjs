import { rel, isCode } from './_shared.mjs';

// TR-2 FR-2.3 (2026-12-19): the browser never writes a table through Supabase. Every write goes through the API,
// which checks, sanitises and audits it; the database refuses client writes on the tables that hold orders, stock
// documents, coupons and page HTML. Reported in store code: a .from(...) chain that calls insert, update, upsert or
// delete, and the same call on a variable that was assigned a .from(...) query (`let q = supabase.from(t); q =
// q.update(...)`). Reads (select) stay allowed. Array.from, Buffer.from and the like are not Supabase calls.
const WRITE = /\.\s*(insert|update|upsert|delete)\s*\(/;
const FROM = /(\b[A-Za-z_$][\w$]*)?\s*\)?\s*\.\s*from\s*(?:<[^<>()]*>)?\s*\(\s*(?!\[)/g;
const NOT_SUPABASE = /^(Array|Buffer|\w*Array|Object|Promise|Set|Map)$/;

const statementAt = (code, start) => {
  const rest = code.slice(start, start + 800);
  const end = rest.search(/;|\n\s*\n/);
  return end === -1 ? rest : rest.slice(0, end);
};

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
      const code = text
        .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
        .replace(/(^|[^:])\/\/.*$/gm, '$1');
      const lineOf = (i) => code.slice(0, i).split('\n').length;
      const seen = new Set();
      const report = (i, what) => {
        const line = lineOf(i);
        if (seen.has(line)) return;
        seen.add(line);
        hits.push({ file: r, line, text: what });
      };
      for (const m of code.matchAll(FROM)) {
        if (m[1] && NOT_SUPABASE.test(m[1])) continue;
        const at = m.index + m[0].lastIndexOf('.');
        const w = WRITE.exec(statementAt(code, at));
        if (w) report(at, `.from(…) … .${w[1]}(`);
        // `const q = supabase.from(...)` or `q = (supabase as any).from(...)`: follow q into later statements.
        // Look back to the start of the statement, which may span lines (`const q = supabase\n  .from(...)`).
        const head = code.slice(Math.max(0, at - 400), at);
        const stmt = head.slice(Math.max(head.lastIndexOf(';'), head.lastIndexOf('{'), head.lastIndexOf('}'), head.search(/\n\s*\n(?![\s\S]*\n\s*\n)/)) + 1);
        const assign = /(?:\b(?:const|let|var)\s+)?([A-Za-z_$][\w$]*)\s*=(?![=>])/.exec(stmt);
        if (!assign) continue;
        const use = new RegExp(`(?<![\\w$.])${assign[1].replace(/\$/g, '\\$')}(?![\\w$])`, 'g');
        for (const u of code.slice(at).matchAll(use)) {
          const i = at + u.index;
          const w2 = WRITE.exec(statementAt(code, i));
          if (w2) report(i, `${assign[1]} (a .from(…) query) … .${w2[1]}(`);
        }
      }
    }
    return hits;
  },
};

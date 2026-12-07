import { rel, isSql } from './_shared.mjs';

export default {
  id: 'rls-on-new-tables',
  why: 'A table without RLS leaks across tenants in a multi-tenant product.',
  run: (files) => {
    const hits = [];
    for (const { file, text } of files) {
      if (!isSql(file)) continue;
      const lower = text.toLowerCase();
      const created = [...lower.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?([\w."]+)/g)]
        .map((m) => m[1].replace(/"/g, '').split('.').pop());
      if (!created.length) continue;
      for (const t of created) {
        const re = new RegExp(`alter\\s+table\\s+[\\w."]*${t}[\\w."]*\\s+enable\\s+row\\s+level\\s+security`);
        if (!re.test(lower)) hits.push({ file: rel(file), line: 0, text: `table "${t}" created without RLS in this file` });
      }
    }
    return hits;
  },
};

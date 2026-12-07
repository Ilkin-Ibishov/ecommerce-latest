import { rel, isCode, isSql, LEDGER_ALLOWLIST } from './_shared.mjs';

export default {
  id: 'ledger-only-stock-writes',
  why: 'Every quantity change must produce a movement row. A direct write bypasses the ledger.',
  run: (files) => {
    const pat = /(\.update\(\s*\{[^}]*\bstock\b)|(\bset\s+stock\s*=)|(\bstock\s*:\s*\w+\s*,?\s*\}\s*\)\s*\.eq\()/i;
    const hits = [];
    for (const { file, text } of files) {
      if (!isCode(file) && !isSql(file)) continue;
      const r = rel(file);
      if (LEDGER_ALLOWLIST.some((re) => re.test(r))) continue;
      text.split('\n').forEach((line, i) => {
        if (pat.test(line)) hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
      });
    }
    return hits;
  },
};

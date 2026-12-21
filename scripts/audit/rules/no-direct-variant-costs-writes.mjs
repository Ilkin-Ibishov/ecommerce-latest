import { rel, isCode, isSql } from './_shared.mjs';

export default {
  id: 'no-direct-variant-costs-writes',
  why: 'variant_costs is a cache and opening carrier managed by the inventory cost module, not arbitrary code.',
  run: (files) => {
    const ALLOWED = [
      /^artifacts\/api-server\/src\/lib\/inventory\//,
      /^artifacts\/api-server\/src\/routes\/inventory(-[a-z-]+)?\.ts$/,
      /^artifacts\/api-server\/src\/routes\/admin\/inventory\.ts$/,
      /^artifacts\/api-server\/src\/routes\/admin\/products\.ts$/,
      /^artifacts\/api-server\/src\/routes\/admin\/receipts\.ts$/,
      /^supabase\/migrations\//,
      // A rollback re-creates an earlier migration's function verbatim (#539: correct_variant_cost), so it is migration code.
      /^supabase\/rollbacks\/[0-9]+_[a-z0-9_]+\.down\.sql$/,
      /^scripts\/audit\//,
    ];
    const pat = /(from\(['"]variant_costs['"]\)\s*\.(insert|update|upsert|delete))|(insert\s+into\s+[\w."]*variant_costs|update\s+[\w."]*variant_costs)/i;
    const hits = [];
    for (const { file, text } of files) {
      if (!isCode(file) && !isSql(file)) continue;
      const r = rel(file);
      if (ALLOWED.some((re) => re.test(r))) continue;
      if (/\.test\.(ts|js|mjs|sql)$/.test(r) || /\/__tests__\//.test(r)) continue;
      text.split('\n').forEach((line, i) => {
        if (pat.test(line)) {
          hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
        }
      });
    }
    return hits;
  },
};

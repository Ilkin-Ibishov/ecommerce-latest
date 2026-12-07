import { rel, isSql } from './_shared.mjs';

export default {
  id: 'm4b-no-functions-on-stock-or-sales',
  why: 'No migration named *_m4b_* may contain FUNCTION together with stock_movements, counter_sales or counter_sale_payments.',
  run: (files) => {
    const hits = [];
    const migs = files.filter(
      ({ file }) => isSql(file) && /^supabase\/migrations\/.*_m4b_.*\.sql$/i.test(rel(file))
    );
    for (const { file, text } of migs) {
      const r = rel(file);
      const clean = text.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      if (/\bFUNCTION\b/i.test(clean) && /\b(stock_movements|counter_sales|counter_sale_payments)\b/i.test(clean)) {
        hits.push({
          file: r,
          line: 0,
          text: `M4b migration "${r}" contains FUNCTION together with stock_movements, counter_sales or counter_sale_payments`,
        });
      }
    }
    return hits;
  },
};

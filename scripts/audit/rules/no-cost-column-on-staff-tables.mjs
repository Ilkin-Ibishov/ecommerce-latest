import { rel, isSql, isPostM1Migration } from './_shared.mjs';

export default {
  id: 'no-cost-column-on-staff-tables',
  why: 'Staff tokens query PostgREST directly where RLS governs rows, not columns. Staff-accessible tables must not have cost columns.',
  run: (files) => {
    const STAFF_TABLES = new Set([
      'stock_movements',
      'goods_receipts',
      'goods_receipt_lines',
      'stocktakes',
      'stocktake_lines',
      'suppliers',
      'products',
      'product_variants',
      'orders',
      'order_items',
      'cart_items',
      'users',
      'counter_sales',
      'counter_sale_lines',
      'bundles',
      'bundle_lines',
    ]);
    const costColPat = /\b(unit_cost|cost_price|total_cost|additional_costs|cogs|supplier_price)\b/i;
    const hits = [];
    for (const { file, text } of files) {
      if (!isSql(file)) continue;
      const r = rel(file);
      // Only inspect current schema.sql and migrations starting from M2a
      if (!isPostM1Migration(r) && r !== 'supabase/schema.sql') continue;

      text.split('\n').forEach((line, i) => {
        if (/^\s*--/.test(line)) return;
        if (/\bdrop\s+column\b/i.test(line)) return;
        for (const tbl of STAFF_TABLES) {
          const tableRe = new RegExp(`\\b${tbl}\\b`, 'i');
          if (tableRe.test(line) && costColPat.test(line)) {
            hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
          }
        }
      });
    }
    return hits;
  },
};

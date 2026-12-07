import { rel, isCode, isSql } from './_shared.mjs';

export default {
  id: 'no-coalesce-delivery-fee',
  why: 'NULL delivery_fee_azn means fee not yet agreed; COALESCE or ?? 0 silently turns unknown fee into free delivery.',
  run: (files) => {
    const hits = [];
    const coalescePat = /\bCOALESCE\s*\(\s*delivery_fee_azn\b/i;
    const nullishZeroPat = /\bdelivery_fee_azn\s*\?\?\s*0\b/;
    for (const { file, text } of files) {
      if (!isCode(file) && !isSql(file)) continue;
      const r = rel(file);
      if (!r.startsWith('artifacts/') && !r.startsWith('supabase/migrations/')) continue;
      if (/\/__tests__\//.test(r) || /\.(test|spec)\.tsx?$/.test(r)) continue;

      text.split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\/\*|\*|--)/.test(line)) return;
        if (coalescePat.test(line) || nullishZeroPat.test(line)) {
          hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
        }
      });
    }
    return hits;
  },
};

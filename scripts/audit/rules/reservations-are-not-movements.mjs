import { rel, isCode, isSql } from './_shared.mjs';

export default {
  id: 'reservations-are-not-movements',
  why: 'A reservation does not change what is physically present; writing it to the ledger corrupts the sum.',
  run: (files) => {
    const hits = [];
    for (const { file, text } of files) {
      const r = rel(file);
      if (!/reserv/i.test(r)) continue;
      if (!isCode(file) && !isSql(file)) continue;
      text.split('\n').forEach((line, i) => {
        if (/insert\s+into\s+[\w."]*stock_movements|from\(['"]stock_movements['"]\)\s*\.insert/i.test(line))
          hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
      });
    }
    return hits;
  },
};

import { rel, isCode } from './_shared.mjs';

export default {
  id: 'no-column-hint-embeds',
  why: 'Foreign keys are composite (store_id, x_id), so PostgREST cannot resolve an embed hinted by column name (#198).',
  run: (files) => {
    const hits = [];
    for (const { file, text } of files) {
      if (!isCode(file) || /__tests__/.test(rel(file))) continue;
      text.split('\n').forEach((line, i) => {
        if (/\b[a-z_]+:[a-z_]+_id\s*\(/.test(line))
          hits.push({ file: rel(file), line: i + 1, text: line.trim().slice(0, 140) });
      });
    }
    return hits;
  },
};

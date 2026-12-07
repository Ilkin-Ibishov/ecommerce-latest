import { rel, isCode, isSql } from './_shared.mjs';

export default {
  id: 'no-has-variants-flag',
  why: 'Every product has variants; some have one. A flag reintroduces the branch it removes.',
  run: (files) => {
    const hits = [];
    for (const { file, text } of files) {
      if (!isCode(file) && !isSql(file)) continue;
      text.split('\n').forEach((line, i) => {
        if (/\bhas_?[Vv]ariants\b/.test(line))
          hits.push({ file: rel(file), line: i + 1, text: line.trim().slice(0, 140) });
      });
    }
    return hits;
  },
};

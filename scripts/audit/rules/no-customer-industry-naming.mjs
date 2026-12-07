import { rel, isSql } from './_shared.mjs';

export default {
  id: 'no-customer-industry-naming',
  why: 'A schema named after the first customer cannot be sold to the second.',
  run: (files) => {
    const banned = /\b(gift|hediyy[eə]|giftbox|flower|pharmac|restaurant)\w*/i;
    const hits = [];
    for (const { file, text } of files) {
      if (!isSql(file)) continue;
      text.split('\n').forEach((line, i) => {
        if (/^\s*(create\s+(table|type)|alter\s+table\s+\S+\s+add\s+column)/i.test(line) && banned.test(line))
          hits.push({ file: rel(file), line: i + 1, text: line.trim().slice(0, 140) });
      });
    }
    return hits;
  },
};
